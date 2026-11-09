package httpapi

import (
	"bytes"
	"io"
	"net/http"
	"path/filepath"
	"time"

	"github.com/go-chi/chi/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	pb "castyar/backend/internal/identitypb"
)

func avatarURL(avatar *pb.Avatar) string {
	if avatar == nil {
		return ""
	}
	return "/api/v1/avatar/" + avatar.Id
}

func (a *Application) avatarError(w http.ResponseWriter, err error) {
	switch status.Code(err) {
	case codes.InvalidArgument:
		apiError(w, 422, "آواتار باید تصویر معتبر JPG یا PNG با حجم حداکثر ۲ مگابایت باشد")
	case codes.NotFound:
		apiError(w, 404, "آواتار یافت نشد")
	case codes.Aborted:
		apiError(w, 409, "آواتار تغییر کرده؛ صفحه را تازه کنید")
	default:
		a.identityError(w, err)
	}
}

func (a *Application) uploadAvatar(w http.ResponseWriter, r *http.Request) {
	const limit = 2 * 1024 * 1024
	r.Body = http.MaxBytesReader(w, r.Body, limit+1024*1024)
	reader, err := r.MultipartReader()
	if err != nil {
		apiError(w, 400, "فایل را به صورت multipart ارسال کنید")
		return
	}
	part, err := reader.NextPart()
	if err != nil {
		apiError(w, 400, "فایل ارسال نشده است")
		return
	}
	defer part.Close()
	if part.FormName() != "file" || part.FileName() == "" {
		apiError(w, 400, "فیلد file لازم است")
		return
	}
	data, err := io.ReadAll(io.LimitReader(part, limit+1))
	if err != nil {
		apiError(w, 400, "خواندن فایل ممکن نیست")
		return
	}
	if len(data) == 0 || len(data) > limit {
		apiError(w, 413, "حجم آواتار باید حداکثر ۲ مگابایت باشد")
		return
	}
	expected := r.URL.Query().Get("expected")
	cookie, _ := r.Cookie("castyar_session")
	avatar, err := a.identity.Avatar.SetAvatar(r.Context(), &pb.SetAvatarRequest{SessionToken: cookie.Value, Data: data, Name: filepath.Base(part.FileName()), ExpectedAvatarId: expected})
	if err != nil {
		a.avatarError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"name": avatar.Name, "url": avatarURL(avatar), "done": true})
}

func (a *Application) getAvatar(w http.ResponseWriter, r *http.Request) {
	u := r.Context().Value(identityKey{}).(*pb.User)
	if u.Avatar == nil || u.Avatar.Id != chi.URLParam(r, "id") {
		apiError(w, 404, "آواتار یافت نشد")
		return
	}
	content, err := a.identity.Avatar.GetAvatar(r.Context(), &pb.GetAvatarRequest{UserId: u.Id, AvatarId: u.Avatar.Id})
	if err != nil {
		a.avatarError(w, err)
		return
	}
	w.Header().Set("Content-Type", content.Avatar.ContentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("ETag", `"`+content.Avatar.Sha256+`"`)
	http.ServeContent(w, r, content.Avatar.Name, time.Unix(content.Avatar.UpdatedAtUnix, 0), bytes.NewReader(content.Data))
}

func (a *Application) deleteAvatar(w http.ResponseWriter, r *http.Request) {
	u := r.Context().Value(identityKey{}).(*pb.User)
	if u.Avatar == nil || u.Avatar.Id != chi.URLParam(r, "id") {
		apiError(w, 404, "آواتار یافت نشد")
		return
	}
	cookie, _ := r.Cookie("castyar_session")
	if _, err := a.identity.Avatar.DeleteAvatar(r.Context(), &pb.DeleteAvatarRequest{SessionToken: cookie.Value, AvatarId: u.Avatar.Id}); err != nil {
		a.avatarError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
