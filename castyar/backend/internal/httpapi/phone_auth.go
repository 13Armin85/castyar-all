package httpapi

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	pb "castyar/backend/internal/identitypb"
	"github.com/redis/go-redis/v9"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

var opaquePattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

type phoneFlow struct {
	Challenge string `json:"challenge"`
	Purpose   string `json:"purpose"`
	Expires   int64  `json:"expires"`
}

func randomBrowserToken() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}
func browserBinding(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
func (a *Application) otpCookie(token string, maxAge int) *http.Cookie {
	c := a.sessionCookie(token, maxAge)
	c.Name = "castyar_otp"
	return c
}
func (a *Application) authConfig(w http.ResponseWriter, r *http.Request) {
	if a.central != nil {
		a.centralConfig(w, r)
		return
	}
	mode := "password"
	if a.phoneUI || a.phoneAuth {
		mode = "phone"
	}
	if a.phoneUI || a.phoneAuth {
		c, err := r.Cookie("castyar_otp")
		if err != nil || !opaquePattern.MatchString(c.Value) {
			token, err := randomBrowserToken()
			if err != nil {
				a.failure(w, err)
				return
			}
			http.SetCookie(w, a.otpCookie(token, 600))
		}
	}
	writeJSON(w, 200, map[string]any{"mode": mode, "allowPassword": !a.phoneAuth})
}

// Serialize start/resend/verify per browser across every API replica. Tokens are
// never keys in Redis: only their SHA-256 browser binding appears there.
func (a *Application) lockPhoneFlow(w http.ResponseWriter, r *http.Request) (string, func(), bool) {
	if !a.phoneUI && !a.phoneAuth {
		apiError(w, 404, "ورود پیامکی فعال نیست")
		return "", nil, false
	}
	c, err := r.Cookie("castyar_otp")
	if err != nil || !opaquePattern.MatchString(c.Value) {
		apiError(w, 409, "صفحهٔ ورود را تازه کنید و دوباره تلاش کنید")
		return "", nil, false
	}
	binding := browserBinding(c.Value)
	lease, err := randomBrowserToken()
	if err != nil {
		a.failure(w, err)
		return "", nil, false
	}
	key := "castyar:otp:lock:" + binding
	acquired, err := a.cache.SetNX(r.Context(), key, lease, 20*time.Second).Result()
	if err != nil {
		a.failure(w, err)
		return "", nil, false
	}
	if !acquired {
		w.Header().Set("Retry-After", "2")
		apiError(w, 429, "درخواست قبلی در حال انجام است؛ کمی صبر کنید")
		return "", nil, false
	}
	release := func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		_ = a.cache.Eval(ctx, `if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end;return 0`, []string{key}, lease).Err()
	}
	return binding, release, true
}
func (a *Application) phoneError(w http.ResponseWriter, err error) {
	switch status.Code(err) {
	case codes.InvalidArgument, codes.FailedPrecondition:
		apiError(w, 422, "شماره موبایل و اطلاعات واردشده را بررسی کنید")
	case codes.Unauthenticated:
		apiError(w, 401, "کد پذیرفته نشد یا منقضی شده است؛ آخرین کد دریافتی را وارد کنید")
	case codes.ResourceExhausted:
		w.Header().Set("Retry-After", "60")
		apiError(w, 429, "تعداد درخواست‌ها زیاد است؛ بعداً دوباره تلاش کنید")
	default:
		apiError(w, 503, "ارسال یا بررسی پیامک در دسترس نیست؛ کمی بعد دوباره تلاش کنید")
	}
}
func (a *Application) startPhoneAuth(w http.ResponseWriter, r *http.Request) {
	if a.central != nil {
		a.centralStart(w, r)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	r = r.WithContext(ctx)
	binding, release, ok := a.lockPhoneFlow(w, r)
	if !ok {
		return
	}
	defer release()
	var in struct {
		Phone   string `json:"phone"`
		Purpose string `json:"purpose"`
		First   string `json:"first"`
		Last    string `json:"last"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if !decodeJSON(w, r, &in) {
		return
	}
	proof := ""
	if r.Context().Value(identityKey{}) != nil {
		in.Purpose = "link"
		if c, err := r.Cookie("castyar_session"); err == nil {
			proof = c.Value
		}
	} else if in.Purpose == "link" {
		apiError(w, 403, "ابتدا به حساب قبلی وارد شوید")
		return
	}
	previous := ""
	key := "castyar:otp:flow:" + binding
	raw, err := a.cache.Get(r.Context(), key).Bytes()
	if err != nil && !errors.Is(err, redis.Nil) {
		a.failure(w, err)
		return
	}
	if err == nil {
		var old phoneFlow
		if json.Unmarshal(raw, &old) != nil {
			apiError(w, 503, "نشست ورود معتبر نیست؛ صفحه را تازه کنید")
			return
		}
		previous = old.Challenge
	}
	result, err := a.identity.API.StartPhoneAuth(r.Context(), &pb.StartPhoneAuthRequest{Phone: in.Phone, Purpose: in.Purpose, FirstName: in.First, LastName: in.Last, BrowserBinding: binding, ClientIp: a.clientIP(r), PreviousChallengeId: previous, SessionToken: proof})
	if err != nil {
		a.phoneError(w, err)
		return
	}
	// The request deadline is shorter than the 20-second serialization lease.
	if result.ExpiresAtUnix <= time.Now().Unix() || result.ResendAfterSeconds < 0 {
		apiError(w, 503, "پاسخ سرویس ورود معتبر نیست")
		return
	}
	flow, _ := json.Marshal(phoneFlow{Challenge: result.ChallengeId, Purpose: in.Purpose, Expires: result.ExpiresAtUnix})
	if err = a.cache.Set(r.Context(), key, flow, time.Until(time.Unix(result.ExpiresAtUnix, 0))).Err(); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"expiresAt": time.Unix(result.ExpiresAtUnix, 0).UTC().Format(time.RFC3339), "resendAfterSeconds": result.ResendAfterSeconds})
}
func (a *Application) verifyPhoneAuth(w http.ResponseWriter, r *http.Request) {
	if a.central != nil {
		a.centralVerify(w, r)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	r = r.WithContext(ctx)
	binding, release, ok := a.lockPhoneFlow(w, r)
	if !ok {
		return
	}
	defer release()
	var in struct {
		Code string `json:"code"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if !decodeJSON(w, r, &in) {
		return
	}
	key := "castyar:otp:flow:" + binding
	raw, err := a.cache.Get(r.Context(), key).Bytes()
	if errors.Is(err, redis.Nil) {
		apiError(w, 401, "کد منقضی شده است؛ دوباره کد بگیرید")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	var flow phoneFlow
	if json.Unmarshal(raw, &flow) != nil || flow.Expires <= time.Now().Unix() {
		apiError(w, 401, "کد منقضی شده است؛ دوباره کد بگیرید")
		return
	}
	proof := ""
	if flow.Purpose == "link" {
		if c, err := r.Cookie("castyar_session"); err == nil {
			proof = c.Value
		}
	}
	session, err := a.identity.API.VerifyPhoneAuth(r.Context(), &pb.VerifyPhoneAuthRequest{ChallengeId: flow.Challenge, Code: strings.TrimSpace(in.Code), BrowserBinding: binding, ClientIp: a.clientIP(r), SessionToken: proof})
	if err != nil {
		a.phoneError(w, err)
		return
	}
	if !a.acceptSession(w, r, session) {
		return
	}
	_ = a.cache.Del(r.Context(), key).Err()
	http.SetCookie(w, a.otpCookie("", -1))
	writeJSON(w, 200, map[string]bool{"ok": true, "registered": flow.Purpose == "registration"})
}
