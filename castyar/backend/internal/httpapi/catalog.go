package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"

	"castyar/backend/internal/catalog"
)

// Both definitions are returned exactly as the catalog API supplies them.
func serveCatalog(body []byte) http.HandlerFunc {
	etag := fmt.Sprintf(`"%x"`, sha256.Sum256(body))
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "public, max-age=300")
		w.Header().Set("ETag", etag)
		if r.Header.Get("If-None-Match") == etag {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		_, _ = w.Write(body)
	}
}

func emptyCatalog() *catalog.Profile {
	return &catalog.Profile{SubtypeIDs: []int64{}, Fields: map[string]json.RawMessage{}, Jobs: []string{}, Filters: map[string][]string{}}
}

func readCatalog(ctx context.Context, q queryer, owner int64) (*catalog.Profile, error) {
	p := emptyCatalog()
	var fields, filters []byte
	err := q.QueryRow(ctx, "SELECT type_id,subtype_ids,fields,group_id,jobs,filters FROM profile_catalog WHERE profile_id=$1", owner).Scan(&p.TypeID, &p.SubtypeIDs, &fields, &p.GroupID, &p.Jobs, &filters)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(fields, &p.Fields); err != nil {
		return nil, err
	}
	if err := json.Unmarshal(filters, &p.Filters); err != nil {
		return nil, err
	}
	if p.SubtypeIDs == nil {
		p.SubtypeIDs = []int64{}
	}
	if p.Jobs == nil {
		p.Jobs = []string{}
	}
	return p, nil
}

func writeCatalog(ctx context.Context, q queryer, owner int64, p *catalog.Profile) error {
	fields := map[string]json.RawMessage{}
	for key, value := range p.Fields {
		if !catalog.Empty(value) {
			fields[key] = value
		}
	}
	filters := map[string][]string{}
	for key, values := range p.Filters {
		if len(values) > 0 {
			filters[key] = values
		}
	}
	fieldsJSON, err := json.Marshal(fields)
	if err != nil {
		return err
	}
	filtersJSON, err := json.Marshal(filters)
	if err != nil {
		return err
	}
	subtypes, jobs := p.SubtypeIDs, p.Jobs
	if subtypes == nil {
		subtypes = []int64{}
	}
	if jobs == nil {
		jobs = []string{}
	}
	if _, err := q.Exec(ctx, `INSERT INTO profile_catalog(profile_id,type_id,subtype_ids,fields,group_id,jobs,filters) VALUES($1,$2,$3,$4,$5,$6,$7)
		ON CONFLICT(profile_id) DO UPDATE SET type_id=EXCLUDED.type_id,subtype_ids=EXCLUDED.subtype_ids,fields=EXCLUDED.fields,group_id=EXCLUDED.group_id,jobs=EXCLUDED.jobs,filters=EXCLUDED.filters,updated_at=now()`,
		owner, p.TypeID, subtypes, fieldsJSON, p.GroupID, jobs, filtersJSON); err != nil {
		return err
	}
	if _, err := q.Exec(ctx, "DELETE FROM profile_catalog_media WHERE profile_id=$1", owner); err != nil {
		return err
	}
	t := catalog.FindType(p.TypeID)
	if t == nil {
		return nil
	}
	for _, f := range t.AllFields(p.SubtypeIDs) {
		raw, ok := fields[f.Key]
		if !ok || !catalog.IsMedia(f) {
			continue
		}
		var items []catalog.Media
		if err := json.Unmarshal(raw, &items); err != nil {
			return err
		}
		for position, m := range items {
			if _, err := q.Exec(ctx, "INSERT INTO profile_catalog_media(profile_id,field_key,media_id,position) VALUES($1,$2,$3,$4)", owner, f.Key, m.ID, position); err != nil {
				return err
			}
		}
	}
	return nil
}

// checkCatalogMedia verifies each file belongs to the user and matches the
// formats the field definition accepts.
func (a *Application) checkCatalogMedia(ctx context.Context, q rowQuerier, owner int64, p *catalog.Profile) error {
	t := catalog.FindType(p.TypeID)
	if t == nil {
		return nil
	}
	seen := map[int64]bool{}
	for _, f := range t.AllFields(p.SubtypeIDs) {
		raw, ok := p.Fields[f.Key]
		if !ok || !catalog.IsMedia(f) || catalog.Empty(raw) {
			continue
		}
		var items []catalog.Media
		if err := json.Unmarshal(raw, &items); err != nil {
			return fmt.Errorf("فایل‌های «%s» نامعتبر است", f.Label)
		}
		for _, m := range items {
			if seen[m.ID] {
				return errors.New("فایل تکراری است")
			}
			seen[m.ID] = true
			if !m.Done || m.ID < 1 || m.URL != mediaURL(m.ID) {
				return errors.New("فایل باید ابتدا بارگذاری شود")
			}
			var contentType string
			err := q.QueryRow(ctx, "SELECT content_type FROM media WHERE id=$1 AND profile_id=$2 AND kind='catalog'", m.ID, owner).Scan(&contentType)
			if errors.Is(err, pgx.ErrNoRows) {
				return errors.New("فایل معتبر یا متعلق به حساب شما نیست")
			}
			if err != nil {
				a.logger.Error("check catalog media", "error", err)
				return errors.New("بررسی فایل ممکن نیست؛ دوباره تلاش کنید")
			}
			if !catalog.Allows(f, contentType) {
				return fmt.Errorf("فرمت فایل برای «%s» مجاز نیست", f.Label)
			}
		}
	}
	return nil
}

// catalogMediaType sniffs the real format of a catalog upload and applies a
// per-format size limit.
func catalogMediaType(data []byte) (string, error) {
	detected := http.DetectContentType(data)
	switch {
	case detected == "image/jpeg" || detected == "image/png":
		if len(data) > 2*1024*1024 {
			return "", errors.New("حجم هر تصویر حداکثر ۲ مگابایت است")
		}
		return mediaType(data, false)
	case detected == "application/pdf":
		if len(data) > 20*1024*1024 {
			return "", errors.New("حجم هر فایل PDF حداکثر ۲۰ مگابایت است")
		}
		return detected, nil
	}
	if kind, err := audioType(data); err == nil {
		return kind, nil
	}
	if kind, err := mediaType(data, true); err == nil {
		return kind, nil
	}
	return "", errors.New("فقط تصویر JPG/PNG، فایل PDF، ویدئو یا فایل صوتی معتبر مجاز است")
}
