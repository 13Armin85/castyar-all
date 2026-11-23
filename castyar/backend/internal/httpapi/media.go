package httpapi

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg" // Register supported image decoders.
	_ "image/png"
	"io"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	smithyhttp "github.com/aws/smithy-go/transport/http"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	pb "castyar/backend/internal/identitypb"
)

func mediaType(data []byte, video bool) (string, error) {
	kind := http.DetectContentType(data)
	if !video {
		if kind != "image/jpeg" && kind != "image/png" {
			return "", errors.New("فقط تصویر واقعی JPG یا PNG مجاز است")
		}
		cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil || !safeImageDimensions(cfg) {
			return "", errors.New("ابعاد یا محتوای تصویر معتبر نیست")
		}
		if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
			return "", errors.New("محتوای تصویر ناقص یا نامعتبر است")
		}
	} else {
		if len(data) >= 12 && string(data[4:8]) == "ftyp" {
			kind = "video/mp4"
			if string(data[8:12]) == "qt  " {
				kind = "video/quicktime"
			}
		}
		if kind != "video/mp4" && kind != "video/webm" && kind != "video/quicktime" {
			return "", errors.New("فقط ویدئوی MP4، WebM یا MOV مجاز است")
		}
	}
	return kind, nil
}

func (a *Application) uploadMedia(w http.ResponseWriter, r *http.Request) {
	kind := r.URL.Query().Get("kind")
	if kind == "avatar" && a.central == nil {
		if !r.URL.Query().Has("expected") {
			query := r.URL.Query()
			user := r.Context().Value(identityKey{}).(*pb.User)
			if user.Avatar != nil {
				query.Set("expected", user.Avatar.Id)
			}
			r.URL.RawQuery = query.Encode()
		}
		a.uploadAvatar(w, r)
		return
	}
	if kind != "gallery" && kind != "awards" && kind != "images" && kind != "videos" && kind != "catalog" && !(kind == "avatar" && a.central != nil) {
		apiError(w, 422, "نوع فایل نامعتبر است")
		return
	}
	limit := int64(2 * 1024 * 1024)
	if kind == "videos" || kind == "catalog" {
		limit = 50 * 1024 * 1024
	}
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
	if len(data) == 0 || int64(len(data)) > limit {
		apiError(w, 413, "حجم فایل از حد مجاز بیشتر است یا فایل خالی است")
		return
	}
	contentType, err := mediaType(data, kind == "videos")
	if kind == "catalog" {
		contentType, err = catalogMediaType(data)
	}
	if err != nil {
		apiError(w, 422, err.Error())
		return
	}
	name := path.Base(strings.ReplaceAll(part.FileName(), "\\", "/"))
	if len(name) > 240 || name == "." || name == "/" || strings.ContainsAny(name, "\x00\r\n") {
		name = "upload"
	}
	var random [16]byte
	if _, err := rand.Read(random[:]); err != nil {
		a.failure(w, err)
		return
	}
	key := fmt.Sprintf("profiles/%d/%s/%s", userID(r), kind, hex.EncodeToString(random[:]))
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	var owner int64
	if err := tx.QueryRow(r.Context(), "SELECT id FROM profiles WHERE id=$1 FOR UPDATE", userID(r)).Scan(&owner); err != nil {
		a.failure(w, err)
		return
	}
	var count int
	var total int64
	if err := tx.QueryRow(r.Context(), "SELECT count(*),COALESCE(sum(size),0) FROM media WHERE profile_id=$1", owner).Scan(&count, &total); err != nil {
		a.failure(w, err)
		return
	}
	if count >= 200 || total+int64(len(data)) > 1024*1024*1024 {
		apiError(w, 403, "فضای فایل\u200cهای حساب پر شده است")
		return
	}
	if kind == "avatar" {
		var current int64
		err := tx.QueryRow(r.Context(), "SELECT media_id FROM central_profile_avatars WHERE profile_id=$1", owner).Scan(&current)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			a.failure(w, err)
			return
		}
		expected := ""
		if current > 0 {
			expected = localAvatarID(current)
		}
		if r.URL.Query().Get("expected") != expected {
			apiError(w, 409, "آواتار تغییر کرده است؛ صفحه را تازه کنید")
			return
		}
	}
	_, err = a.storage.S3().PutObject(r.Context(), &s3.PutObjectInput{Bucket: aws.String(a.storage.Bucket()), Key: aws.String(key), Body: bytes.NewReader(data), ContentType: aws.String(contentType)})
	if err != nil {
		a.failure(w, err)
		return
	}
	committed := false
	defer func() {
		if !committed {
			ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
			defer cancel()
			_, cleanupErr := a.storage.S3().DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(a.storage.Bucket()), Key: aws.String(key)})
			if cleanupErr != nil {
				a.logger.Error("clean up upload", "error", cleanupErr)
			}
		}
	}()
	var id int64
	err = tx.QueryRow(r.Context(), "INSERT INTO media(profile_id,kind,object_key,name,content_type,size) VALUES($1,$2,$3,$4,$5,$6) RETURNING id", owner, kind, key, name, contentType, len(data)).Scan(&id)
	if err != nil {
		a.failure(w, err)
		return
	}
	if kind == "avatar" {
		if _, err = tx.Exec(r.Context(), "INSERT INTO central_profile_avatars(profile_id,media_id) VALUES($1,$2) ON CONFLICT(profile_id) DO UPDATE SET media_id=excluded.media_id", owner, id); err != nil {
			a.failure(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	committed = true
	if kind == "avatar" {
		writeJSON(w, 201, Media{ID: id, Name: name, URL: "/api/v1/avatar/" + localAvatarID(id), Done: true})
		return
	}
	writeJSON(w, 201, Media{ID: id, Name: name, URL: fmt.Sprintf("/api/v1/media/%d", id), Done: true})
}

func (a *Application) getMedia(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id < 1 {
		apiError(w, 404, "فایل یافت نشد")
		return
	}
	var key, contentType, name string
	var size int64
	err = a.db.QueryRow(r.Context(), `SELECT m.object_key,m.content_type,m.name,m.size FROM media m WHERE m.id=$1 AND (
 m.profile_id=$2 OR EXISTS(SELECT 1 FROM projects p JOIN profiles u ON u.id=p.profile_id JOIN job_calls j ON j.project_id=p.id WHERE (p.data->>'coverId')::bigint=m.id AND p.data->>'status'='active' AND castyar_effective_plan(u.plan,u.plan_expires_at)='gold' AND NOT j.is_sample AND ((j.published AND j.closes_on >= (now() AT TIME ZONE 'Asia/Tehran')::date AND (j.visibility<>'invite' OR EXISTS(SELECT 1 FROM job_invitations i WHERE i.call_id=j.id AND i.profile_id=$2))) OR EXISTS(SELECT 1 FROM job_applications own WHERE own.call_id=j.id AND own.profile_id=$2))) OR
 EXISTS(SELECT 1 FROM job_applications x JOIN job_calls j ON j.id=x.call_id JOIN projects p ON p.id=j.project_id JOIN profiles u ON u.id=p.profile_id, LATERAL jsonb_each(x.payload->'files') f,LATERAL jsonb_array_elements(f.value) item WHERE p.profile_id=$2 AND castyar_effective_plan(u.plan,u.plan_expires_at)='gold' AND x.profile_id=m.profile_id AND (item->>'id')::bigint=m.id))`, id, userID(r)).Scan(&key, &contentType, &name, &size)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "فایل یافت نشد")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	a.streamStoredMedia(w, r, key, contentType, name, size)
}

func (a *Application) streamStoredMedia(w http.ResponseWriter, r *http.Request, key, contentType, name string, size int64) {
	input := &s3.GetObjectInput{Bucket: aws.String(a.storage.Bucket()), Key: aws.String(key)}
	allowRange := true
	if ifRange := r.Header.Get("If-Range"); ifRange != "" && r.Header.Get("Range") != "" {
		meta, e := a.storage.S3().HeadObject(r.Context(), &s3.HeadObjectInput{Bucket: input.Bucket, Key: input.Key})
		if e != nil {
			a.failure(w, e)
			return
		}
		allowRange = meta.ETag != nil && ifRange == *meta.ETag
		if date, e := http.ParseTime(ifRange); e == nil && meta.LastModified != nil {
			allowRange = !meta.LastModified.Truncate(time.Second).After(date)
		}
	}
	// Every cache revalidation first passes authentication and ownership checks.
	w.Header().Set("Cache-Control", "private, no-cache")
	w.Header().Set("Vary", "Cookie")
	w.Header().Set("Accept-Ranges", "bytes")
	if contentType == "application/pdf" {
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	}
	if value := r.Header.Get("Range"); value != "" && allowRange {
		if !validMediaRange(value, size) {
			w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", size))
			w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
			return
		}
		input.Range = aws.String(value)
	}
	if value := r.Header.Get("If-None-Match"); value != "" {
		input.IfNoneMatch = aws.String(value)
	}
	object, err := a.storage.S3().GetObject(r.Context(), input)
	if err != nil {
		var response *smithyhttp.ResponseError
		if errors.As(err, &response) {
			switch response.HTTPStatusCode() {
			case http.StatusNotFound:
				apiError(w, http.StatusNotFound, "فایل یافت نشد")
				return
			case http.StatusNotModified:
				if etag := response.Response.Header.Get("ETag"); etag != "" {
					w.Header().Set("ETag", etag)
				}
				w.WriteHeader(http.StatusNotModified)
				return
			case http.StatusRequestedRangeNotSatisfiable:
				w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", size))
				w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
				return
			}
		}
		a.failure(w, err)
		return
	}
	defer object.Body.Close()
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if object.ETag != nil {
		w.Header().Set("ETag", *object.ETag)
	}
	w.Header().Set("Accept-Ranges", "bytes")
	if object.ContentLength != nil {
		w.Header().Set("Content-Length", strconv.FormatInt(*object.ContentLength, 10))
	}
	if object.ContentRange != nil {
		w.Header().Set("Content-Range", *object.ContentRange)
		w.WriteHeader(http.StatusPartialContent)
	}
	if _, err := io.Copy(w, object.Body); err != nil {
		a.logger.Warn("stream media", "error", err)
	}
}

func validMediaRange(value string, size int64) bool {
	if !strings.HasPrefix(value, "bytes=") || strings.Contains(value, ",") || strings.ContainsAny(value, "+ \t\r\n") {
		return false
	}
	start, end, ok := strings.Cut(strings.TrimPrefix(value, "bytes="), "-")
	if !ok || size <= 0 {
		return false
	}
	if start == "" {
		n, err := strconv.ParseInt(end, 10, 64)
		return err == nil && n > 0
	}
	first, err := strconv.ParseInt(start, 10, 64)
	if err != nil || first < 0 || first >= size {
		return false
	}
	if end == "" {
		return true
	}
	last, err := strconv.ParseInt(end, 10, 64)
	return err == nil && last >= first
}

// Lock the owner just like profile/specialty writes so a file cannot be
// attached between the reference check and deletion.
func (a *Application) deleteMedia(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id < 1 {
		apiError(w, 404, "فایل یافت نشد")
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	var owner int64
	if err := tx.QueryRow(r.Context(), "SELECT id FROM profiles WHERE id=$1 FOR UPDATE", userID(r)).Scan(&owner); err != nil {
		a.failure(w, err)
		return
	}
	var key string
	err = tx.QueryRow(r.Context(), "SELECT object_key FROM media WHERE id=$1 AND profile_id=$2", id, owner).Scan(&key)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "فایل یافت نشد")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	var referenced bool
	err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM profile_media WHERE profile_id=$1 AND media_id=$2) OR EXISTS(SELECT 1 FROM specialty_media WHERE profile_id=$1 AND media_id=$2) OR EXISTS(SELECT 1 FROM profile_catalog_media WHERE profile_id=$1 AND media_id=$2) OR EXISTS(SELECT 1 FROM specialty_catalog_media WHERE profile_id=$1 AND media_id=$2) OR EXISTS(SELECT 1 FROM job_application_media WHERE profile_id=$1 AND media_id=$2) OR EXISTS(SELECT 1 FROM art_group_media WHERE profile_id=$1 AND media_id=$2)`, owner, id).Scan(&referenced)
	if err != nil {
		a.failure(w, err)
		return
	}
	if referenced {
		apiError(w, 409, "فایل هنوز به پروفایل یا تخصص متصل است")
		return
	}
	if err = tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM projects WHERE profile_id=$1 AND ((data->>'coverId')::bigint=$2 OR (data->>'documentId')::bigint=$2))", owner, id).Scan(&referenced); err != nil {
		a.failure(w, err)
		return
	}
	if referenced {
		apiError(w, 409, "فایل هنوز به پروژه متصل است")
		return
	}
	if a.central != nil {
		if err = tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM central_profile_avatars WHERE profile_id=$1 AND media_id=$2)", owner, id).Scan(&referenced); err != nil {
			a.failure(w, err)
			return
		}
		if referenced {
			apiError(w, 409, "آواتار فعلی را از بخش آواتار حذف کنید")
			return
		}
	}
	_, err = a.storage.S3().DeleteObject(r.Context(), &s3.DeleteObjectInput{Bucket: aws.String(a.storage.Bucket()), Key: aws.String(key)})
	if err != nil {
		a.failure(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(), "DELETE FROM media WHERE id=$1 AND profile_id=$2", id, owner); err != nil {
		a.failure(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// audioType validates audio signatures rather than trusting the browser's MIME type.
func audioType(data []byte) (string, error) {
	if len(data) > 12 && string(data[4:8]) == "ftyp" && strings.HasPrefix(string(data[8:12]), "M4A") {
		return "audio/mp4", nil
	}
	if len(data) > 4 && string(data[:4]) == "fLaC" {
		return "audio/flac", nil
	}
	t := http.DetectContentType(data)
	if t == "application/ogg" {
		return "audio/ogg", nil
	}
	if strings.HasPrefix(t, "audio/") {
		return t, nil
	}
	if len(data) > 2 && data[0] == 0xff && data[1]&0xf6 == 0xf0 {
		return "audio/aac", nil
	}
	return "", errors.New("فایل صوتی معتبر MP3، WAV، OGG، FLAC، AAC یا M4A انتخاب کنید")
}
