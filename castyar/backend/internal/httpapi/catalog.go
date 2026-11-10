package httpapi

import (
	"castyar/backend/internal/profilecatalog"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"net/http"
	"strconv"
)

func (a *Application) profileCatalog(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, profilecatalog.Data)
}
func readProfessional(ctx context.Context, q queryer, owner int64) (*profilecatalog.Profile, error) {
	p := &profilecatalog.Profile{TypeID: 1, SubtypeIDs: []int64{}, Fields: map[string]json.RawMessage{}, Status: "draft"}
	err := q.QueryRow(ctx, "SELECT type_id,status FROM profile_professional WHERE profile_id=$1", owner).Scan(&p.TypeID, &p.Status)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	rows, err := q.Query(ctx, "SELECT subtype_id FROM profile_subtype_selections WHERE profile_id=$1 ORDER BY position", owner)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id int64
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		p.SubtypeIDs = append(p.SubtypeIDs, id)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	rows, err = q.Query(ctx, "SELECT field_key,value FROM profile_field_values WHERE profile_id=$1 ORDER BY field_key", owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var key string
		var value []byte
		if err = rows.Scan(&key, &value); err != nil {
			return nil, err
		}
		p.Fields[key] = json.RawMessage(value)
	}
	return p, rows.Err()
}
func writeProfessional(ctx context.Context, q queryer, owner int64, p *profilecatalog.Profile) error {
	if p == nil {
		return nil
	}
	if _, err := q.Exec(ctx, "DELETE FROM profile_professional WHERE profile_id=$1", owner); err != nil {
		return err
	}
	if _, err := q.Exec(ctx, "INSERT INTO profile_professional(profile_id,type_id,status) VALUES($1,$2,$3)", owner, p.TypeID, p.Status); err != nil {
		return err
	}
	for i, id := range p.SubtypeIDs {
		if _, err := q.Exec(ctx, "INSERT INTO profile_subtype_selections(profile_id,type_id,subtype_id,position) VALUES($1,$2,$3,$4)", owner, p.TypeID, id, i); err != nil {
			return err
		}
	}
	for key, value := range p.Fields {
		if profilecatalog.Empty(value) {
			continue
		}
		if _, err := q.Exec(ctx, "INSERT INTO profile_field_values(profile_id,type_id,field_key,value) VALUES($1,$2,$3,$4)", owner, p.TypeID, key, []byte(value)); err != nil {
			return err
		}
		for _, f := range profilecatalog.FindType(p.TypeID).Fields {
			if f.Key == key && (f.Type == "gallery" || f.Type == "video_gallery" || f.Type == "file") {
				var items []Media
				if err := json.Unmarshal(value, &items); err != nil {
					return err
				}
				for i, m := range items {
					if _, err := q.Exec(ctx, "INSERT INTO profile_field_media(profile_id,type_id,field_key,media_id,position) VALUES($1,$2,$3,$4,$5)", owner, p.TypeID, key, m.ID, i); err != nil {
						return err
					}
				}
			}
		}
	}
	return nil
}
func (a *Application) checkProfessionalMedia(ctx context.Context, q rowQuerier, owner int64, p *profilecatalog.Profile) error {
	if p == nil {
		return nil
	}
	t := profilecatalog.FindType(p.TypeID)
	if t == nil {
		return errors.New("نوع پروفایل نامعتبر است")
	}
	for _, f := range t.Fields {
		if f.Type != "gallery" && f.Type != "video_gallery" && f.Type != "file" {
			continue
		}
		v := p.Fields[f.Key]
		if profilecatalog.Empty(v) {
			continue
		}
		var items []Media
		if json.Unmarshal(v, &items) != nil {
			return fmt.Errorf("فایل «%s» نامعتبر است", f.Label)
		}
		seen := map[int64]bool{}
		for _, m := range items {
			if seen[m.ID] || !m.Done || m.ID < 1 || m.URL != mediaURL(m.ID) {
				return errors.New("فایل نامعتبر یا تکراری است")
			}
			seen[m.ID] = true
			var contentType, kind string
			if err := q.QueryRow(ctx, "SELECT content_type,kind FROM media WHERE id=$1 AND profile_id=$2", m.ID, owner).Scan(&contentType, &kind); err != nil {
				return errors.New("فایل متعلق به حساب شما نیست")
			}
			if !profilecatalog.Allows(f, contentType) || len(kind) < 8 || kind[:8] != "profile_" {
				return fmt.Errorf("فرمت فایل «%s» مجاز نیست", f.Label)
			}
		}
	}
	return nil
}
func writeAnswers(ctx context.Context, q queryer, s Specialty) error {
	if _, err := q.Exec(ctx, "DELETE FROM specialty_schema_answers WHERE specialty_id=$1", s.ID); err != nil {
		return err
	}
	g := profilecatalog.FindGroup(s.Group)
	for key, values := range s.SchemaAnswers {
		section, _ := strconv.Atoi(key)
		for _, value := range values {
			for i, item := range g.Schema[section].Items {
				if value == item {
					if _, err := q.Exec(ctx, "INSERT INTO specialty_schema_answers(specialty_id,group_id,section_position,item_position) VALUES($1,$2,$3,$4)", s.ID, s.Group, section, i); err != nil {
						return err
					}
					break
				}
			}
		}
	}
	return nil
}
func readAnswers(ctx context.Context, q queryer, s *Specialty) error {
	s.SchemaAnswers = map[string][]string{}
	rows, err := q.Query(ctx, "SELECT a.section_position,i.value FROM specialty_schema_answers a JOIN catalog_schema_items i ON i.group_id=a.group_id AND i.section_position=a.section_position AND i.position=a.item_position WHERE a.specialty_id=$1 ORDER BY a.section_position,a.item_position", s.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var i int
		var v string
		if err = rows.Scan(&i, &v); err != nil {
			return err
		}
		key := strconv.Itoa(i)
		s.SchemaAnswers[key] = append(s.SchemaAnswers[key], v)
	}
	return rows.Err()
}
