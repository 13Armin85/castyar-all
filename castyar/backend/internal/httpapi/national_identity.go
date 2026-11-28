package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	pb "castyar/backend/internal/identitypb"
)

func identityPhone(phone string) string {
	phone = strings.TrimSpace(phone)
	if strings.HasPrefix(phone, "+98") {
		return "0" + strings.TrimPrefix(phone, "+98")
	}
	if strings.HasPrefix(phone, "0098") {
		return "0" + strings.TrimPrefix(phone, "0098")
	}
	return phone
}

func validNationalID(n string) bool {
	if len(n) != 10 || strings.Trim(n, "0123456789") != "" || n == strings.Repeat(n[:1], 10) {
		return false
	}
	sum := 0
	for i := 0; i < 9; i++ {
		sum += int(n[i]-'0') * (10 - i)
	}
	remainder := sum % 11
	if remainder >= 2 {
		remainder = 11 - remainder
	}
	return int(n[9]-'0') == remainder
}

// A missing/null data field or a failed provider request never verifies identity.
func shahkarResult(body io.Reader) (matched bool, valid bool) {
	var result struct {
		Success *bool `json:"success"`
		Data    *bool `json:"data"`
	}
	decoder := json.NewDecoder(io.LimitReader(body, 65537))
	if decoder.Decode(&result) != nil || result.Success == nil || !*result.Success || result.Data == nil {
		return false, false
	}
	var extra any
	if decoder.Decode(&extra) != io.EOF {
		return false, false
	}
	return *result.Data, true
}

func (a *Application) verifyNationalIdentity(w http.ResponseWriter, r *http.Request) {
	var input struct {
		NID string `json:"nid"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	if !validNationalID(input.NID) {
		apiError(w, 422, "کد ملی معتبر نیست؛ ۱۰ رقم کد ملی خود را بررسی کنید.")
		return
	}
	user := r.Context().Value(identityKey{}).(*pb.User)
	phone := identityPhone(user.Phone)
	if len(phone) != 11 || !strings.HasPrefix(phone, "09") || strings.Trim(phone, "0123456789") != "" {
		apiError(w, 422, "ابتدا با شماره موبایل تأییدشده وارد شوید.")
		return
	}
	var saved string
	if err := a.db.QueryRow(r.Context(), "SELECT national_id FROM profile_details WHERE profile_id=$1", userID(r)).Scan(&saved); err != nil {
		a.failure(w, err)
		return
	}
	if saved != input.NID {
		apiError(w, 409, "ابتدا کد ملی را در اطلاعات حساب ذخیره کنید.")
		return
	}
	var verified bool
	if err := a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM profile_identity_verifications WHERE profile_id=$1 AND national_id=$2 AND phone=$3)", userID(r), input.NID, phone).Scan(&verified); err != nil {
		a.failure(w, err)
		return
	}
	if verified {
		writeJSON(w, 200, map[string]bool{"nidOk": true})
		return
	}
	token := strings.TrimSpace(os.Getenv("APIIR_TOKEN"))
	if token == "" {
		apiError(w, 503, "سرویس استعلام هویت هنوز فعال نشده است؛ کمی بعد دوباره تلاش کنید.")
		return
	}
	allowed, err := a.cache.SetNX(r.Context(), "castyar:identity-check:"+strconv.FormatInt(ownerProfileID(r), 10), "1", time.Minute).Result()
	if err != nil {
		a.failure(w, err)
		return
	}
	if !allowed {
		w.Header().Set("Retry-After", "60")
		apiError(w, 429, "برای استعلام دوباره یک دقیقه صبر کنید.")
		return
	}
	body, _ := json.Marshal(map[string]any{"nationalCode": input.NID, "mobile": phone, "isCompany": false})
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://s.api.ir/api/sw1/Shahkar", bytes.NewReader(body))
	if err != nil {
		a.failure(w, err)
		return
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Do(req)
	if err != nil {
		apiError(w, 503, "ارتباط با سرویس استعلام برقرار نشد؛ کمی بعد دوباره تلاش کنید.")
		return
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		apiError(w, 503, "سرویس استعلام در دسترس نیست؛ کمی بعد دوباره تلاش کنید.")
		return
	}
	matched, valid := shahkarResult(response.Body)
	if !valid {
		apiError(w, 503, "استعلام تکمیل نشد؛ کمی بعد دوباره تلاش کنید.")
		return
	}
	if !matched {
		apiError(w, 422, "کد ملی با مالک شماره موبایل ورود مطابقت ندارد.")
		return
	}
	// Save only if the national ID has not changed while awaiting the provider.
	tag, err := a.db.Exec(r.Context(), `INSERT INTO profile_identity_verifications(profile_id,national_id,phone)
 SELECT profile_id,national_id,$3 FROM profile_details WHERE profile_id=$1 AND national_id=$2
 ON CONFLICT(profile_id) DO UPDATE SET national_id=EXCLUDED.national_id,phone=EXCLUDED.phone,verified_at=now()`, userID(r), input.NID, phone)
	if err != nil {
		a.failure(w, err)
		return
	}
	if tag.RowsAffected() != 1 {
		apiError(w, 409, "کد ملی تغییر کرده است؛ دوباره استعلام بگیرید.")
		return
	}
	writeJSON(w, 200, map[string]bool{"nidOk": true})
}
