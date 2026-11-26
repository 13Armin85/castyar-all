package httpapi

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type invalidGroupMember struct{ message string }

func (e *invalidGroupMember) Error() string { return e.message }

func resolveGroupMembers(ctx context.Context, tx pgx.Tx, owner int64, members []groupMember) error {
	seen := map[int64]bool{}
	for i := range members {
		m := &members[i]
		if m.ProfileID == owner {
			return &invalidGroupMember{"سرپرست گروه از قبل عضو است"}
		}
		if seen[m.ProfileID] {
			return &invalidGroupMember{"یک فرد نمی‌تواند دو بار به گروه اضافه شود"}
		}
		seen[m.ProfileID] = true
		handle := normalizeHandle(m.PID)
		err := tx.QueryRow(ctx, `SELECT p.handle,COALESCE((SELECT NULLIF(vp.display_name,'') FROM site_publication vp WHERE vp.profile_id=p.id),NULLIF(btrim(a.first_name || ' ' || a.last_name),''),'کاربر کست‌یار') FROM profiles p LEFT JOIN profile_accounts a ON a.profile_id=p.id WHERE p.id=$1 AND p.handle=$2`, m.ProfileID, handle).Scan(&m.PID, &m.Name)
		if errors.Is(err, pgx.ErrNoRows) {
			return &invalidGroupMember{"آیدی یکی از اعضا تغییر کرده یا معتبر نیست؛ عضو را دوباره جست‌وجو کنید"}
		}
		if err != nil {
			return err
		}
	}
	return nil
}

var handlePattern = regexp.MustCompile(`^[a-z][a-z0-9_]{3,29}$`)

func normalizeHandle(raw string) string {
	return strings.ToLower(strings.TrimPrefix(strings.TrimSpace(raw), "@"))
}

type memberIdentity struct {
	ProfileID int64  `json:"profileId"`
	Name      string `json:"name"`
	Handle    string `json:"handle"`
}

func (a *Application) lookupMember(w http.ResponseWriter, r *http.Request) {
	handle := normalizeHandle(chi.URLParam(r, "handle"))
	if !handlePattern.MatchString(handle) {
		apiError(w, 422, "آیدی باید ۴ تا ۳۰ کاراکتر و شامل حروف لاتین، عدد یا زیرخط باشد و با حرف شروع شود")
		return
	}
	var result memberIdentity
	err := a.db.QueryRow(r.Context(), `SELECT p.id,p.handle,COALESCE((SELECT NULLIF(vp.display_name,'') FROM site_publication vp WHERE vp.profile_id=p.id),NULLIF(btrim(a.first_name || ' ' || a.last_name),''),'کاربر کست‌یار') FROM profiles p LEFT JOIN profile_accounts a ON a.profile_id=p.id WHERE p.handle=$1`, handle).Scan(&result.ProfileID, &result.Handle, &result.Name)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "کاربری با این آیدی پیدا نشد")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, result)
}

func (a *Application) updateHandle(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Handle         string `json:"handle"`
		ExpectedHandle string `json:"expectedHandle"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	handle := normalizeHandle(in.Handle)
	if !handlePattern.MatchString(handle) {
		apiError(w, 422, "آیدی باید ۴ تا ۳۰ کاراکتر و شامل حروف لاتین، عدد یا زیرخط باشد و با حرف شروع شود")
		return
	}
	// Generated handles stay reserved for their own account, including after rename.
	if strings.HasPrefix(handle, "castyar_") && handle != "castyar_"+strconv.FormatInt(userID(r), 10) {
		apiError(w, 422, "پیشوند castyar_ برای آیدی‌های خودکار رزرو شده است")
		return
	}
	var saved string
	err := a.db.QueryRow(r.Context(), "UPDATE profiles SET handle=$2,updated_at=now() WHERE id=$1 AND handle=$3 RETURNING handle", userID(r), handle, in.ExpectedHandle).Scan(&saved)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		apiError(w, 409, "این آیدی قبلاً انتخاب شده است؛ آیدی دیگری وارد کنید")
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 409, "آیدی شما در پنجره دیگری تغییر کرده است؛ صفحه را تازه کنید")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]string{"handle": saved})
}
