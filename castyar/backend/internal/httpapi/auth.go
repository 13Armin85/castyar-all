package httpapi

import (
	"crypto/subtle"
	"net"
	"net/http"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	pb "castyar/backend/internal/identitypb"
)

type credentials struct {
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

func (a *Application) clientIP(r *http.Request) string {
	if a.proxyToken != "" && subtle.ConstantTimeCompare([]byte(a.proxyToken), []byte(r.Header.Get("X-Castyar-Proxy-Token"))) == 1 {
		if ip := net.ParseIP(r.Header.Get("X-Castyar-Client-IP")); ip != nil {
			return ip.String()
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func (a *Application) acceptSession(w http.ResponseWriter, r *http.Request, session *pb.Session) bool {
	if _, err := a.ensureProfile(r.Context(), session.User); err != nil {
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
	if a.phoneAuth {
		apiError(w, 403, "ثبت‌نام فقط با شماره تلفن و کد پیامکی انجام می‌شود")
		return
	}
	var c credentials
	if !decodeJSON(w, r, &c) {
		return
	}
	session, err := a.identity.API.Register(r.Context(), &pb.RegisterRequest{Email: c.Email, Password: c.Password, FirstName: c.First, LastName: c.Last, ClientIp: a.clientIP(r)})
	if err != nil {
		a.identityError(w, err)
		return
	}
	if !a.acceptSession(w, r, session) {
		return
	}
	writeJSON(w, 201, map[string]bool{"ok": true})
}
func (a *Application) login(w http.ResponseWriter, r *http.Request) {
	if a.phoneAuth {
		apiError(w, 403, "ورود فقط با شماره تلفن و کد پیامکی انجام می‌شود")
		return
	}
	var c credentials
	if !decodeJSON(w, r, &c) {
		return
	}
	session, err := a.identity.API.Authenticate(r.Context(), &pb.AuthenticateRequest{Email: c.Email, Password: c.Password, ClientIp: a.clientIP(r)})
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
	if a.central != nil {
		a.centralLogout(w, r)
		return
	}
	remoteRevoked := true
	if cookie, err := r.Cookie("castyar_session"); err == nil && opaquePattern.MatchString(cookie.Value) {
		_, err = a.identity.API.RevokeSession(r.Context(), &pb.RevokeSessionRequest{Token: cookie.Value})
		remoteRevoked = err == nil
	}
	http.SetCookie(w, a.sessionCookie("", -1))
	http.SetCookie(w, a.otpCookie("", -1))
	writeJSON(w, 200, map[string]bool{"ok": true, "remoteRevoked": remoteRevoked})
}

func (a *Application) sessionCookie(token string, maxAge int) *http.Cookie {
	cookie := &http.Cookie{Name: "castyar_session", Value: token, Path: "/", HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode, MaxAge: maxAge} // #nosec G124 -- Secure is mandatory in production; explicit local HTTP mode is covered by TestSessionCookieSecurity.
	// Production is wired from validated APP_ENV; local development uses HTTP.
	if !a.secure {
		cookie.Secure = false
	}
	return cookie
}
