package httpapi

import "net/http"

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
