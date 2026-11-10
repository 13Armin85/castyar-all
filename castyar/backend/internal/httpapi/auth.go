package httpapi

import (
	"castyar/backend/internal/profilecatalog"
	"net"
	"net/http"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	pb "castyar/backend/internal/identitypb"
)

type credentials struct {
	ProfileTypeID int64 `json:"profileTypeId"`

	Email    string `json:"email"`
	Password string `json:"password"`
	First    string `json:"first"`
	Last     string `json:"last"`
}

func (a *Application) identityError(w http.ResponseWriter, err error) {
	switch status.Code(err) {
	case codes.Unauthenticated:
		apiError(w, 401, "ایمیل یا رمز عبور نادرست است یا نشست شما منقضی شده است")
	case codes.AlreadyExists:
		apiError(w, 409, "این ایمیل قبلاً ثبت شده است")
	case codes.InvalidArgument:
		apiError(w, 422, "ایمیل و نام معتبر و رمز عبور ۱۰ تا ۷۲ بایتی وارد کنید")
	case codes.ResourceExhausted:
		w.Header().Set("Retry-After", "300")
		apiError(w, 429, "تعداد تلاش\u200cها زیاد است؛ چند دقیقه بعد دوباره تلاش کنید")
	case codes.PermissionDenied:
		apiError(w, 403, "دسترسی به سرویس کاربران مجاز نیست")
	default:
		a.failure(w, err)
	}
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func (a *Application) acceptSession(w http.ResponseWriter, r *http.Request, session *pb.Session, typeIDs ...int64) bool {
	if _, err := a.ensureProfile(r.Context(), session.User, typeIDs...); err != nil {
		_, _ = a.identity.API.RevokeSession(r.Context(), &pb.RevokeSessionRequest{Token: session.Token})
		a.failure(w, err)
		return false
	}
	if old, err := r.Cookie("castyar_session"); err == nil && len(old.Value) == 64 {
		_, _ = a.identity.API.RevokeSession(r.Context(), &pb.RevokeSessionRequest{Token: old.Value})
	}
	maxAge := int(time.Until(time.Unix(session.ExpiresAtUnix, 0)).Seconds())
	if maxAge < 1 {
		maxAge = 1
	}
	http.SetCookie(w, a.sessionCookie(session.Token, maxAge))
	return true
}

func (a *Application) register(w http.ResponseWriter, r *http.Request) {
	var c credentials
	if !decodeJSON(w, r, &c) {
		return
	}
	if c.ProfileTypeID == 0 {
		c.ProfileTypeID = 1
	}
	if profilecatalog.FindType(c.ProfileTypeID) == nil {
		apiError(w, 422, "نوع پروفایل نامعتبر است")
		return
	}
	session, err := a.identity.API.Register(r.Context(), &pb.RegisterRequest{Email: c.Email, Password: c.Password, FirstName: c.First, LastName: c.Last, ClientIp: clientIP(r)})
	if err != nil {
		a.identityError(w, err)
		return
	}
	if !a.acceptSession(w, r, session, c.ProfileTypeID) {
		return
	}
	writeJSON(w, 201, map[string]bool{"ok": true})
}
func (a *Application) login(w http.ResponseWriter, r *http.Request) {
	var c credentials
	if !decodeJSON(w, r, &c) {
		return
	}
	session, err := a.identity.API.Authenticate(r.Context(), &pb.AuthenticateRequest{Email: c.Email, Password: c.Password, ClientIp: clientIP(r)})
	if err != nil {
		a.identityError(w, err)
		return
	}
	if !a.acceptSession(w, r, session) {
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}
func (a *Application) logout(w http.ResponseWriter, r *http.Request) {
	cookie, _ := r.Cookie("castyar_session")
	if _, err := a.identity.API.RevokeSession(r.Context(), &pb.RevokeSessionRequest{Token: cookie.Value}); err != nil {
		a.identityError(w, err)
		return
	}
	http.SetCookie(w, a.sessionCookie("", -1))
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *Application) sessionCookie(token string, maxAge int) *http.Cookie {
	cookie := &http.Cookie{Name: "castyar_session", Value: token, Path: "/", HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode, MaxAge: maxAge} // #nosec G124 -- Secure is mandatory in production; explicit local HTTP mode is covered by TestSessionCookieSecurity.
	// Production is wired from validated APP_ENV; local development uses HTTP.
	if !a.secure {
		cookie.Secure = false
	}
	return cookie
}
