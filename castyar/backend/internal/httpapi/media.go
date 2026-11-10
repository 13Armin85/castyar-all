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
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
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
		if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > 25000000 {
			return "", errors.New("ابعاد یا محتوای تصویر معتبر نیست")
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
	if kind == "avatar" {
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
	if kind != "gallery" && kind != "awards" && kind != "images" && kind != "videos" && kind != "profile_images" && kind != "profile_videos" && kind != "profile_documents" && kind != "profile_audio" {
		apiError(w, 422, "نوع فایل نامعتبر است")
		return
	}
	limit := int64(2 * 1024 * 1024)
	if kind == "videos" || kind == "profile_videos" || kind == "profile_audio" {
		limit = 50 * 1024 * 1024
	}
	if kind == "profile_documents" {
		limit = 20 * 1024 * 1024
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
	contentType, err := mediaType(data, kind == "videos" || kind == "profile_videos")
	if kind == "profile_documents" {
		contentType = http.DetectContentType(data)
		err = nil
		if contentType != "application/pdf" {
			err = errors.New("فقط فایل واقعی PDF مجاز است")
		}
	}
	if kind == "profile_audio" {
		contentType, err = audioType(data)
	}
	if err != nil {
		apiError(w, 422, err.Error())
		return
	}
	name := filepath.Base(part.FileName())
	if len(name) > 240 {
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
	if err := tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	committed = true
	writeJSON(w, 201, Media{ID: id, Name: name, URL: fmt.Sprintf("/api/v1/media/%d", id), Done: true})
}

func (a *Application) getMedia(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id < 1 {
		apiError(w, 404, "فایل یافت نشد")
		return
	}
	var key, contentType string
	err = a.db.QueryRow(r.Context(), "SELECT object_key,content_type FROM media WHERE id=$1 AND profile_id=$2", id, userID(r)).Scan(&key, &contentType)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 404, "فایل یافت نشد")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	input := &s3.GetObjectInput{Bucket: aws.String(a.storage.Bucket()), Key: aws.String(key)}
	if value := r.Header.Get("Range"); strings.HasPrefix(value, "bytes=") {
		input.Range = aws.String(value)
	}
	object, err := a.storage.S3().GetObject(r.Context(), input)
	if err != nil {
		a.failure(w, err)
		return
	}
	defer object.Body.Close()
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=300")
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
	err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM profile_media WHERE profile_id=$1 AND media_id=$2) OR EXISTS(SELECT 1 FROM specialty_media WHERE profile_id=$1 AND media_id=$2) OR EXISTS(SELECT 1 FROM profile_field_media WHERE profile_id=$1 AND media_id=$2)`, owner, id).Scan(&referenced)
	if err != nil {
		a.failure(w, err)
		return
	}
	if referenced {
		apiError(w, 409, "فایل هنوز به پروفایل یا تخصص متصل است")
		return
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

// Validate audio signatures rather than trusting the browser's MIME type.
func audioType(data []byte) (string, error) {
	t := http.DetectContentType(data)
	if len(data) > 12 && string(data[4:8]) == "ftyp" && strings.HasPrefix(string(data[8:12]), "M4") {
		return "audio/mp4", nil
	}
	if len(data) > 4 && string(data[:4]) == "fLaC" {
		return "audio/flac", nil
	}
	if strings.HasPrefix(t, "audio/") || t == "application/ogg" {
		if t == "application/ogg" {
			t = "audio/ogg"
		}
		return t, nil
	}
	if len(data) > 2 && data[0] == 0xff && data[1]&0xf6 == 0xf0 {
		return "audio/aac", nil
	}
	return "", errors.New("فایل صوتی معتبر MP3، WAV، OGG، FLAC، AAC یا M4A انتخاب کنید")
}
