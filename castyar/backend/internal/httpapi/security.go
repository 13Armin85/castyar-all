package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// Handles are intentionally searchable for group membership, but sequentially
// probing generated handles must not provide an unlimited account directory.
func (a *Application) limitMemberLookups(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if a.cache == nil {
			apiError(w, 503, "سرویس در دسترس نیست؛ دوباره تلاش کنید")
			return
		}
		key := fmt.Sprintf("castyar:member-lookups:%d", ownerProfileID(r))
		count, err := a.cache.Eval(r.Context(), `local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],60) end;return n`, []string{key}).Int64()
		if err != nil {
			a.failure(w, err)
			return
		}
		if count > 30 {
			w.Header().Set("Retry-After", "60")
			apiError(w, 429, "تعداد جست‌وجوها زیاد است؛ یک دقیقه بعد دوباره تلاش کنید")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// Redis bounds authenticated writes across tabs and API replicas. A failed
// limiter never silently grants an unlimited write budget.
func (a *Application) limitMutations(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet || r.Method == http.MethodHead {
			next.ServeHTTP(w, r)
			return
		}
		if a.cache == nil {
			apiError(w, 503, "سرویس در دسترس نیست؛ دوباره تلاش کنید")
			return
		}
		ctx := r.Context()
		count, err := a.cache.Eval(ctx, `local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],60) end;return n`, []string{fmt.Sprintf("castyar:writes:%d", ownerProfileID(r))}).Int64()
		if err != nil {
			a.failure(w, err)
			return
		}
		if count > 120 {
			w.Header().Set("Retry-After", "60")
			apiError(w, 429, "تعداد درخواست‌ها زیاد است؛ یک دقیقه بعد دوباره تلاش کنید")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// A socket write timeout does not cancel SQL or an upstream call. Every API
// request carries a deadline shared by the pool, Redis and external clients.
func requestDeadline(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		budget := 30 * time.Second
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			budget = 45 * time.Second
		}
		if r.URL.Path == "/media" || r.URL.Path == "/avatar" || r.URL.Path == "/api/v1/media" || r.URL.Path == "/api/v1/avatar" || strings.Contains(r.URL.Path, "/media/") || strings.Contains(r.URL.Path, "/avatar/") {
			budget = 90 * time.Second
		}
		ctx, cancel := context.WithTimeout(r.Context(), budget)
		defer cancel()
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// Bound buffered upload memory before reading multipart bytes. Waiting requests
// are rejected rather than accumulating large bodies or blocked goroutines.
func (a *Application) limitUploads(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || (r.URL.Path != "/media" && r.URL.Path != "/avatar" && r.URL.Path != "/api/v1/media" && r.URL.Path != "/api/v1/avatar") {
			next.ServeHTTP(w, r)
			return
		}
		select {
		case a.uploadSlots <- struct{}{}:
			defer func() { <-a.uploadSlots }()
			next.ServeHTTP(w, r)
		default:
			w.Header().Set("Retry-After", "2")
			apiError(w, http.StatusTooManyRequests, "سرور در حال دریافت فایل است؛ چند لحظه بعد دوباره تلاش کنید")
		}
	})
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}
