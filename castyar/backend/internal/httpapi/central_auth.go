package httpapi

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"castyar/backend/internal/config"
	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/sharedauth"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"
)

type centralAuth struct {
	client    *sharedauth.Client
	vault     cipher.AEAD
	appID     string
	budgetKey []byte
}
type centralSessionKey struct{}
type centralSessionState struct {
	Hash, User, Session string
	Pair                sharedauth.TokenPair
	Expiry              time.Time
	Version             int64
}
type centralFlow struct {
	Challenge, Purpose string
	Expires, Resend    int64
}

func (a *Application) EnableCentralAuth(client *sharedauth.Client, appID string, secret config.Secret) error {
	key, err := hex.DecodeString(secret.Reveal())
	if err != nil || len(key) != 32 {
		return errors.New("identity token vault key must be 32 random bytes encoded as hex")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return errors.New("cannot initialize identity vault")
	}
	vault, err := cipher.NewGCM(block)
	if err != nil {
		return errors.New("cannot initialize identity vault")
	}
	a.central = &centralAuth{client: client, vault: vault, appID: appID, budgetKey: key}
	a.EnablePhoneAuth()
	return nil
}
func (a *Application) sealPair(pair sharedauth.TokenPair, binding string) ([]byte, error) {
	raw, err := json.Marshal(pair)
	if err != nil {
		return nil, errors.New("cannot encode identity session")
	}
	nonce := make([]byte, a.central.vault.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return nil, err
	}
	return a.central.vault.Seal(nonce, nonce, raw, []byte(a.central.appID+":"+binding)), nil
}
func (a *Application) openPair(raw []byte, binding string) (sharedauth.TokenPair, error) {
	var pair sharedauth.TokenPair
	n := a.central.vault.NonceSize()
	if len(raw) < n {
		return pair, errors.New("invalid identity vault record")
	}
	plain, err := a.central.vault.Open(nil, raw[:n], raw[n:], []byte(a.central.appID+":"+binding))
	if err != nil {
		return pair, errors.New("invalid identity vault record")
	}
	if json.Unmarshal(plain, &pair) != nil {
		return pair, errors.New("invalid identity vault record")
	}
	return pair, nil
}
func (a *Application) centralError(w http.ResponseWriter, err error) {
	code := sharedauth.Status(err)
	switch code {
	case 400, 422:
		apiError(w, 422, "اطلاعات واردشده معتبر نیست")
	case 401:
		apiError(w, 401, "ورود تأیید نشد؛ کد یا نشست معتبر نیست")
	case 403:
		apiError(w, 403, "دسترسی مجاز نیست")
	case 409:
		apiError(w, 409, "این عملیات اکنون قابل انجام نیست؛ ورود یا ثبت‌نام را بررسی کنید")
	case 429:
		w.Header().Set("Retry-After", "60")
		apiError(w, 429, "تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره تلاش کنید")
	case 504:
		apiError(w, 504, "پاسخ سرویس ورود در زمان مجاز دریافت نشد")
	default:
		apiError(w, 503, "سرویس ورود در دسترس نیست؛ کمی بعد دوباره تلاش کنید")
	}
}
func (a *Application) centralConfig(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	c, err := r.Cookie("castyar_otp")
	if err != nil || !opaquePattern.MatchString(c.Value) {
		token, e := randomBrowserToken()
		if e != nil {
			a.failure(w, e)
			return
		}
		c = a.otpCookie(token, 86400)
		http.SetCookie(w, c)
	}
	writeJSON(w, 200, map[string]any{"mode": "phone", "allowPassword": false, "provider": "central", "csrfToken": browserBinding(c.Value), "phoneLinkSupported": false})
}
func (a *Application) centralCSRF(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if a.central != nil {
			w.Header().Set("Cache-Control", "no-store")
			if r.Method != "GET" && r.Method != "HEAD" && r.Method != "OPTIONS" {
				c, err := r.Cookie("castyar_otp")
				origin, e := url.Parse(r.Header.Get("Origin"))
				expectedScheme := "http"
				if a.secure {
					expectedScheme = "https"
				}
				// Next validates PUBLIC_ORIGIN and translates Origin to its HTTP
				// upstream. Accept that translation only from the authenticated proxy.
				if a.proxyToken != "" && subtle.ConstantTimeCompare([]byte(a.proxyToken), []byte(r.Header.Get("X-Castyar-Proxy-Token"))) == 1 && origin != nil && origin.Scheme == "http" {
					expectedScheme = "http"
				}
				if err != nil || !opaquePattern.MatchString(c.Value) || e != nil || origin.Scheme != expectedScheme || origin.Host != r.Host || origin.Path != "" || subtle.ConstantTimeCompare([]byte(browserBinding(c.Value)), []byte(r.Header.Get("X-Castyar-CSRF"))) != 1 {
					apiError(w, 403, "صفحه را تازه کنید و دوباره تلاش کنید")
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

var centralBudget = redis.NewScript(`local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end;return n`)

func (a *Application) centralRate(r *http.Request, kind, value string, limit int64) error {
	mac := hmac.New(sha256.New, a.central.budgetKey)
	mac.Write([]byte(value))
	key := "castyar:central:budget:" + kind + ":" + hex.EncodeToString(mac.Sum(nil))
	count, err := centralBudget.Run(r.Context(), a.cache, []string{key}, 600).Int64()
	if err != nil {
		return &sharedauth.Error{Status: 503}
	}
	if count > limit {
		return &sharedauth.Error{Status: 429}
	}
	return nil
}
func (a *Application) centralStart(w http.ResponseWriter, r *http.Request) {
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
	if !decodeJSON(w, r, &in) {
		return
	}
	if in.Purpose != "login" && in.Purpose != "registration" {
		apiError(w, 422, "ورود یا ثبت‌نام را انتخاب کنید")
		return
	}
	phone, err := sharedauth.NormalizePhone(in.Phone)
	if err != nil {
		apiError(w, 422, "شماره موبایل معتبر وارد کنید")
		return
	}
	if len(in.First) > 100 || len(in.Last) > 100 {
		apiError(w, 422, "نام بیش از حد طولانی است")
		return
	}
	if err = a.centralRate(r, "start-ip", a.clientIP(r), 30); err != nil {
		a.centralError(w, err)
		return
	}
	if err = a.centralRate(r, "start-phone", phone, 5); err != nil {
		a.centralError(w, err)
		return
	}
	key := "castyar:central:flow:" + binding
	raw, err := a.cache.Get(ctx, key).Bytes()
	if err != nil && !errors.Is(err, redis.Nil) {
		a.centralError(w, err)
		return
	}
	if err == nil {
		var old centralFlow
		if json.Unmarshal(raw, &old) != nil {
			a.centralError(w, errors.New("invalid pending flow"))
			return
		}
		if old.Resend > time.Now().Unix() {
			a.centralError(w, &sharedauth.Error{Status: 429})
			return
		}
	}
	// Invalidate the preceding flow before sending a non-retryable mutation.
	if err = a.cache.Del(ctx, key).Err(); err != nil {
		a.centralError(w, err)
		return
	}
	challenge, err := a.central.client.Start(ctx, in.Purpose, phone, strings.TrimSpace(in.First+" "+in.Last), "Castyar web")
	if err != nil {
		a.centralError(w, err)
		return
	}
	flow := centralFlow{Challenge: challenge.ID, Purpose: in.Purpose, Expires: challenge.ExpiresAt.Unix(), Resend: time.Now().Unix() + int64(challenge.ResendAfterSeconds)}
	raw, _ = json.Marshal(flow)
	if err = a.cache.Set(ctx, key, raw, time.Until(challenge.ExpiresAt)).Err(); err != nil {
		a.centralError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"expiresAt": challenge.ExpiresAt.UTC().Format(time.RFC3339), "resendAfterSeconds": challenge.ResendAfterSeconds})
}
func (a *Application) centralProfile(ctx context.Context, user sharedauth.User) (*pb.User, int64, error) {
	local := uuid.NewString()
	imported, importErr := a.importedCentralIdentity(ctx, user)
	if importErr != nil {
		return nil, 0, importErr
	}
	if imported != "" {
		local = imported
	}
	_, err := a.db.Exec(ctx, "INSERT INTO central_identity_links(central_user_id,local_identity_id) VALUES($1,$2) ON CONFLICT(central_user_id) DO NOTHING", user.ID, local)
	if err != nil {
		return nil, 0, err
	}
	if err = a.db.QueryRow(ctx, "SELECT local_identity_id::text FROM central_identity_links WHERE central_user_id=$1", user.ID).Scan(&local); err != nil {
		return nil, 0, err
	}
	first, last, _ := strings.Cut(user.Name, " ")
	u := &pb.User{Id: local, FirstName: first, LastName: last, Phone: user.Phone}
	id, err := a.ensureProfile(ctx, u)
	if err != nil {
		return nil, 0, err
	}
	var avatarID int64
	err = a.db.QueryRow(ctx, "SELECT media_id FROM central_profile_avatars WHERE profile_id=$1", id).Scan(&avatarID)
	if err == nil {
		u.Avatar = &pb.Avatar{Id: localAvatarID(avatarID)}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return nil, 0, err
	}
	return u, id, nil
}
func (a *Application) centralVerify(w http.ResponseWriter, r *http.Request) {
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
	if !decodeJSON(w, r, &in) {
		return
	}
	if err := a.centralRate(r, "verify-ip", a.clientIP(r), 60); err != nil {
		a.centralError(w, err)
		return
	}
	key := "castyar:central:flow:" + binding
	raw, err := a.cache.Get(ctx, key).Bytes()
	if errors.Is(err, redis.Nil) {
		a.centralError(w, &sharedauth.Error{Status: 401})
		return
	}
	if err != nil {
		a.centralError(w, err)
		return
	}
	var flow centralFlow
	if json.Unmarshal(raw, &flow) != nil || flow.Expires <= time.Now().Unix() {
		a.centralError(w, &sharedauth.Error{Status: 401})
		return
	}
	if err = a.centralRate(r, "verify-flow", binding+flow.Challenge, 8); err != nil {
		a.centralError(w, err)
		return
	}
	pair, err := a.central.client.Verify(ctx, flow.Purpose, flow.Challenge, strings.TrimSpace(in.Code))
	if err != nil {
		a.centralError(w, err)
		return
	}
	accepted := false
	defer func() {
		if !accepted {
			cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 4*time.Second)
			defer cancel()
			_ = a.central.client.Logout(cleanup, pair.RefreshToken)
		}
	}()
	// The upstream challenge was consumed: never reuse it even if persistence fails.
	_ = a.cache.Del(ctx, key).Err()
	validation, err := a.central.client.Validate(ctx, pair.AccessToken, pair.User.ID, pair.SessionID)
	if err != nil {
		a.centralError(w, err)
		return
	}
	_, ownerID, err := a.centralProfile(ctx, validation.User)
	if err != nil {
		a.centralError(w, err)
		return
	}
	if !a.adminAccountAllowed(w, r, ownerID) {
		return
	}
	token, err := randomBrowserToken()
	if err != nil {
		a.centralError(w, err)
		return
	}
	hash := browserBinding(token)
	encrypted, err := a.sealPair(pair, hash)
	if err != nil {
		a.centralError(w, err)
		return
	}
	_, err = a.db.Exec(ctx, "INSERT INTO central_browser_sessions(token_hash,central_user_id,session_id,application_id,encrypted_tokens,expires_at) VALUES($1,$2,$3,$4,$5,$6)", hash, pair.User.ID, pair.SessionID, a.central.appID, encrypted, validation.Session.ExpiresAt)
	if err != nil {
		a.centralError(w, err)
		return
	}
	if old, e := r.Cookie("castyar_session"); e == nil && opaquePattern.MatchString(old.Value) {
		_, _ = a.db.Exec(ctx, "DELETE FROM central_browser_sessions WHERE token_hash=$1", browserBinding(old.Value))
	}
	cookie := a.sessionCookie(token, int(time.Until(validation.Session.ExpiresAt).Seconds()))
	cookie.Expires = validation.Session.ExpiresAt
	http.SetCookie(w, cookie)
	accepted = true
	_, _ = a.db.Exec(ctx, "DELETE FROM central_browser_sessions WHERE expires_at<now()")
	writeJSON(w, 200, map[string]bool{"ok": true, "registered": flow.Purpose == "registration"})
}
func (a *Application) loadCentralSession(ctx context.Context, r *http.Request) (*centralSessionState, error) {
	c, err := r.Cookie("castyar_session")
	if err != nil || !opaquePattern.MatchString(c.Value) {
		return nil, &sharedauth.Error{Status: 401}
	}
	s := &centralSessionState{Hash: browserBinding(c.Value)}
	_, err = a.db.Exec(ctx, "UPDATE central_browser_sessions SET refresh_state='uncertain' WHERE token_hash=$1 AND refresh_state='running' AND refresh_started_at<now()-interval '40 seconds'", s.Hash)
	if err != nil {
		return nil, err
	}
	var encrypted []byte
	var state, app string
	err = a.db.QueryRow(ctx, "SELECT central_user_id::text,session_id::text,application_id,encrypted_tokens,expires_at,refresh_state,version FROM central_browser_sessions WHERE token_hash=$1 AND expires_at>now()", s.Hash).Scan(&s.User, &s.Session, &app, &encrypted, &s.Expiry, &state, &s.Version)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, &sharedauth.Error{Status: 401}
	}
	if err != nil {
		return nil, err
	}
	if app != a.central.appID || state == "uncertain" {
		return nil, &sharedauth.Error{Status: 401}
	}
	if state == "running" {
		return nil, &sharedauth.Error{Status: 409}
	}
	s.Pair, err = a.openPair(encrypted, s.Hash)
	if err != nil {
		return nil, err
	}
	if s.Pair.AppID != app || s.Pair.User.ID != s.User || s.Pair.SessionID != s.Session {
		return nil, &sharedauth.Error{Status: 401}
	}
	return s, nil
}
func (a *Application) rotateCentral(ctx context.Context, s *centralSessionState) error {
	result, err := a.db.Exec(ctx, "UPDATE central_browser_sessions SET refresh_state='running',refresh_started_at=now(),version=version+1 WHERE token_hash=$1 AND version=$2 AND refresh_state='ready'", s.Hash, s.Version)
	if err != nil {
		return err
	}
	if result.RowsAffected() != 1 {
		return &sharedauth.Error{Status: 409}
	}
	// An ambiguous refresh is never replayed, including after a process crash.
	pair, err := a.central.client.Refresh(ctx, s.Pair.RefreshToken, s.User, s.Session)
	if err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		_, _ = a.db.Exec(cleanup, "UPDATE central_browser_sessions SET refresh_state='uncertain' WHERE token_hash=$1", s.Hash)
		return err
	}
	encrypted, err := a.sealPair(pair, s.Hash)
	if err != nil {
		return err
	}
	result, err = a.db.Exec(ctx, "UPDATE central_browser_sessions SET encrypted_tokens=$2,refresh_state='ready' WHERE token_hash=$1 AND version=$3 AND refresh_state='running'", s.Hash, encrypted, s.Version+1)
	if err != nil {
		return err
	}
	if result.RowsAffected() != 1 {
		return &sharedauth.Error{Status: 401}
	}
	s.Pair = pair
	s.Version++
	return nil
}
func (a *Application) centralAuthenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s, err := a.loadCentralSession(r.Context(), r)
		if err != nil {
			a.centralError(w, err)
			return
		}
		if !s.Pair.ExpiresAt.After(time.Now().Add(5 * time.Second)) {
			if err = a.rotateCentral(r.Context(), s); err != nil {
				a.centralError(w, err)
				return
			}
		}
		valid, err := a.central.client.Validate(r.Context(), s.Pair.AccessToken, s.User, s.Session)
		if err != nil {
			if sharedauth.Status(err) == 401 {
				_, _ = a.db.Exec(r.Context(), "DELETE FROM central_browser_sessions WHERE token_hash=$1", s.Hash)
				http.SetCookie(w, a.sessionCookie("", -1))
			}
			a.centralError(w, err)
			return
		}
		user, id, err := a.centralProfile(r.Context(), valid.User)
		if err != nil {
			a.centralError(w, err)
			return
		}
		if !a.adminAccountAllowed(w, r, id) {
			return
		}
		selected, err := a.selectedProfile(r.Context(), r, id)
		if err != nil {
			a.failure(w, err)
			return
		}
		if selected != id {
			var avatarID int64
			avatarErr := a.db.QueryRow(r.Context(), "SELECT media_id FROM central_profile_avatars WHERE profile_id=$1", selected).Scan(&avatarID)
			if avatarErr != nil && !errors.Is(avatarErr, pgx.ErrNoRows) {
				a.failure(w, avatarErr)
				return
			}
			user.Avatar = nil
			if avatarErr == nil {
				user.Avatar = &pb.Avatar{Id: localAvatarID(avatarID)}
			}
		}
		ctx := context.WithValue(r.Context(), userKey{}, selected)
		ctx = context.WithValue(ctx, ownerProfileKey{}, id)
		ctx = context.WithValue(ctx, identityKey{}, user)
		ctx = context.WithValue(ctx, centralSessionKey{}, s)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}
func (a *Application) centralSession(w http.ResponseWriter, r *http.Request) {
	if a.central == nil {
		apiError(w, 404, "یافت نشد")
		return
	}
	a.centralAuthenticate(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s := r.Context().Value(centralSessionKey{}).(*centralSessionState)
		writeJSON(w, 200, map[string]any{"user": map[string]string{"id": s.User, "phone": s.Pair.User.Phone, "name": s.Pair.User.Name}, "permissions": []string{"profile:own", "media:own", "applications:own"}, "sessionId": s.Session, "expiresAt": s.Expiry})
	})).ServeHTTP(w, r)
}
func (a *Application) centralRefresh(w http.ResponseWriter, r *http.Request) {
	if a.central == nil {
		apiError(w, 404, "یافت نشد")
		return
	}
	s, err := a.loadCentralSession(r.Context(), r)
	if err == nil {
		err = a.rotateCentral(r.Context(), s)
	}
	if err != nil {
		a.centralError(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}
func (a *Application) centralLogout(w http.ResponseWriter, r *http.Request) {
	s, err := a.loadCentralSession(r.Context(), r)
	revoked := false
	if err == nil {
		revoked = a.central.client.Logout(r.Context(), s.Pair.RefreshToken) == nil
	}
	if c, e := r.Cookie("castyar_session"); e == nil && opaquePattern.MatchString(c.Value) {
		if _, err = a.db.Exec(r.Context(), "DELETE FROM central_browser_sessions WHERE token_hash=$1", browserBinding(c.Value)); err != nil {
			a.centralError(w, err)
			return
		}
	}
	http.SetCookie(w, a.sessionCookie("", -1))
	writeJSON(w, 200, map[string]bool{"ok": true, "remoteRevoked": revoked})
}
func (a *Application) centralSessions(w http.ResponseWriter, r *http.Request) {
	if a.central == nil {
		apiError(w, 404, "یافت نشد")
		return
	}
	s := r.Context().Value(centralSessionKey{}).(*centralSessionState)
	var in struct {
		PageToken string `json:"page_token"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	result, err := a.central.client.Sessions(r.Context(), s.Pair.AccessToken, in.PageToken)
	if err != nil {
		a.centralError(w, err)
		return
	}
	writeJSON(w, 200, result)
}
func (a *Application) centralRevoke(w http.ResponseWriter, r *http.Request) {
	if a.central == nil {
		apiError(w, 404, "یافت نشد")
		return
	}
	s := r.Context().Value(centralSessionKey{}).(*centralSessionState)
	var in struct {
		SessionID string `json:"session_id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if err := a.central.client.Revoke(r.Context(), s.Pair.AccessToken, in.SessionID); err != nil {
		a.centralError(w, err)
		return
	}
	_, err := a.db.Exec(r.Context(), "DELETE FROM central_browser_sessions WHERE central_user_id=$1 AND session_id=$2", s.User, in.SessionID)
	if err != nil {
		a.centralError(w, err)
		return
	}
	if in.SessionID == s.Session {
		http.SetCookie(w, a.sessionCookie("", -1))
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}
func (a *Application) centralRevokeOthers(w http.ResponseWriter, r *http.Request) {
	if a.central == nil {
		apiError(w, 404, "یافت نشد")
		return
	}
	s := r.Context().Value(centralSessionKey{}).(*centralSessionState)
	if err := a.central.client.RevokeOthers(r.Context(), s.Pair.AccessToken); err != nil {
		a.centralError(w, err)
		return
	}
	_, err := a.db.Exec(r.Context(), "DELETE FROM central_browser_sessions WHERE central_user_id=$1 AND session_id<>$2", s.User, s.Session)
	if err != nil {
		a.centralError(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}
