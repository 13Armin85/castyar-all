package httpapi

import (
	"castyar/backend/internal/profilecatalog"
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	pb "castyar/backend/internal/identitypb"
)

type queryer interface {
	QueryRow(context.Context, string, ...any) pgx.Row
	Query(context.Context, string, ...any) (pgx.Rows, error)
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

func (a *Application) ensureProfile(ctx context.Context, user *pb.User, typeIDs ...int64) (int64, error) {
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	result, err := tx.Exec(ctx, "INSERT INTO profiles(identity_user_id) VALUES($1) ON CONFLICT(identity_user_id) DO NOTHING", user.Id)
	if err != nil {
		return 0, err
	}
	var id int64
	if err := tx.QueryRow(ctx, "SELECT id FROM profiles WHERE identity_user_id=$1", user.Id).Scan(&id); err != nil {
		return 0, err
	}
	if result.RowsAffected() > 0 {
		typeID := int64(1)
		if len(typeIDs) > 0 {
			typeID = typeIDs[0]
		}
		if typeID == 0 {
			typeID = 1
		}
		p := &profilecatalog.Profile{TypeID: typeID, Status: "draft", SubtypeIDs: []int64{}, Fields: map[string]json.RawMessage{}}
		if typeID == 2 {
			p.Fields["first_name"], _ = json.Marshal(user.FirstName)
			p.Fields["last_name"], _ = json.Marshal(user.LastName)
		}
		if err := writeProfessional(ctx, tx, id, p); err != nil {
			return 0, err
		}

		if _, err := tx.Exec(ctx, "INSERT INTO profile_accounts(profile_id,first_name,last_name,contact_email) VALUES($1,$2,$3,$4)", id, user.FirstName, user.LastName, user.Email); err != nil {
			return 0, err
		}
		for _, query := range []string{"INSERT INTO profile_details(profile_id) VALUES($1)", "INSERT INTO profile_appearance(profile_id) VALUES($1)", "INSERT INTO profile_preferences(profile_id) VALUES($1)", "INSERT INTO profile_languages(profile_id,value,position) VALUES($1,'فارسی',0)"} {
			if _, err := tx.Exec(ctx, query, id); err != nil {
				return 0, err
			}
		}
	}
	return id, tx.Commit(ctx)
}

// Every collection has a concrete table and fixed parameterized statements.
type collectionQueries struct{ selectSQL, deleteSQL, insertSQL string }

var collections = map[string]collectionQueries{
	"profile_languages":         {"SELECT value FROM profile_languages WHERE profile_id=$1 ORDER BY position,value", "DELETE FROM profile_languages WHERE profile_id=$1", "INSERT INTO profile_languages(profile_id,value,position) SELECT $1,value,min(position)::integer-1 FROM unnest($2::text[]) WITH ORDINALITY AS t(value,position) GROUP BY value"},
	"profile_personal_skills":   {"SELECT value FROM profile_personal_skills WHERE profile_id=$1 ORDER BY position,value", "DELETE FROM profile_personal_skills WHERE profile_id=$1", "INSERT INTO profile_personal_skills(profile_id,value,position) SELECT $1,value,min(position)::integer-1 FROM unnest($2::text[]) WITH ORDINALITY AS t(value,position) GROUP BY value"},
	"specialty_languages":       {"SELECT value FROM specialty_languages WHERE specialty_id=$1 ORDER BY position,value", "DELETE FROM specialty_languages WHERE specialty_id=$1", "INSERT INTO specialty_languages(specialty_id,value,position) SELECT $1,value,min(position)::integer-1 FROM unnest($2::text[]) WITH ORDINALITY AS t(value,position) GROUP BY value"},
	"specialty_personal_skills": {"SELECT value FROM specialty_personal_skills WHERE specialty_id=$1 ORDER BY position,value", "DELETE FROM specialty_personal_skills WHERE specialty_id=$1", "INSERT INTO specialty_personal_skills(specialty_id,value,position) SELECT $1,value,min(position)::integer-1 FROM unnest($2::text[]) WITH ORDINALITY AS t(value,position) GROUP BY value"},
	"specialty_roles":           {"SELECT value FROM specialty_roles WHERE specialty_id=$1 ORDER BY position,value", "DELETE FROM specialty_roles WHERE specialty_id=$1", "INSERT INTO specialty_roles(specialty_id,value,position) SELECT $1,value,min(position)::integer-1 FROM unnest($2::text[]) WITH ORDINALITY AS t(value,position) GROUP BY value"},
	"specialty_abilities":       {"SELECT value FROM specialty_abilities WHERE specialty_id=$1 ORDER BY position,value", "DELETE FROM specialty_abilities WHERE specialty_id=$1", "INSERT INTO specialty_abilities(specialty_id,value,position) SELECT $1,value,min(position)::integer-1 FROM unnest($2::text[]) WITH ORDINALITY AS t(value,position) GROUP BY value"},
	"specialty_experiences":     {"SELECT value FROM specialty_experiences WHERE specialty_id=$1 ORDER BY position,value", "DELETE FROM specialty_experiences WHERE specialty_id=$1", "INSERT INTO specialty_experiences(specialty_id,value,position) SELECT $1,value,min(position)::integer-1 FROM unnest($2::text[]) WITH ORDINALITY AS t(value,position) GROUP BY value"},
}

func readStrings(ctx context.Context, q queryer, key string, id int64) ([]string, error) {
	rows, err := q.Query(ctx, collections[key].selectSQL, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	values := []string{}
	for rows.Next() {
		var value string
		if err := rows.Scan(&value); err != nil {
			return nil, err
		}
		values = append(values, value)
	}
	return values, rows.Err()
}
func writeStrings(ctx context.Context, q queryer, key string, id int64, values []string) error {
	queries := collections[key]
	if _, err := q.Exec(ctx, queries.deleteSQL, id); err != nil {
		return err
	}
	if len(values) == 0 {
		return nil
	}
	_, err := q.Exec(ctx, queries.insertSQL, id, values)
	return err
}

func readAccount(ctx context.Context, q queryer, id int64) (Account, error) {
	var a Account
	var y, m, d *int
	err := q.QueryRow(ctx, `SELECT first_name,last_name,gender,birth_year,birth_month,birth_day,province,city,contact_email,instagram,imdb FROM profile_accounts WHERE profile_id=$1`, id).Scan(&a.First, &a.Last, &a.Gender, &y, &m, &d, &a.Province, &a.City, &a.Email, &a.Instagram, &a.IMDB)
	if y != nil && m != nil && d != nil {
		a.Birth = &Birth{Y: *y, M: *m, D: *d}
	}
	return a, err
}
func writeAccount(ctx context.Context, q queryer, id int64, a Account) error {
	var y, m, d *int
	if a.Birth != nil {
		y = &a.Birth.Y
		m = &a.Birth.M
		d = &a.Birth.D
	}
	_, err := q.Exec(ctx, `UPDATE profile_accounts SET first_name=$2,last_name=$3,gender=$4,birth_year=$5,birth_month=$6,birth_day=$7,province=$8,city=$9,contact_email=$10,instagram=$11,imdb=$12 WHERE profile_id=$1`, id, a.First, a.Last, a.Gender, y, m, d, a.Province, a.City, a.Email, a.Instagram, a.IMDB)
	return err
}

func mediaURL(id int64) string { return fmt.Sprintf("/api/v1/media/%d", id) }

func readProfile(ctx context.Context, q queryer, id int64, specialty bool) (Profile, error) {
	var p Profile
	query := `SELECT d.biography,d.other_language,d.special_appearance_status,d.special_appearance,d.national_id,d.biography_saved,d.other_language_saved,d.special_appearance_saved,a.height,a.weight,a.hair,a.eyes FROM profile_details d JOIN profile_appearance a ON a.profile_id=d.profile_id WHERE d.profile_id=$1`
	prefix := "profile_"
	if specialty {
		prefix = "specialty_"
		query = `SELECT d.biography,d.other_language,d.special_appearance_status,d.special_appearance,d.national_id,d.biography_saved,d.other_language_saved,d.special_appearance_saved,a.height,a.weight,a.hair,a.eyes FROM specialty_details d JOIN specialty_appearance a ON a.specialty_id=d.specialty_id WHERE d.specialty_id=$1`
	}
	err := q.QueryRow(ctx, query, id).Scan(&p.Biography, &p.OtherLang, &p.SpecialAppearanceStatus, &p.SpecialAppearance, &p.NID, &p.ProfileSaved.Biography, &p.ProfileSaved.OtherLang, &p.ProfileSaved.SpecialAppearance, &p.Appearance.Height, &p.Appearance.Weight, &p.Appearance.Hair, &p.Appearance.Eyes)
	if err != nil {
		return p, err
	}
	if p.Langs, err = readStrings(ctx, q, prefix+"languages", id); err != nil {
		return p, err
	}
	if p.PersonalSkills, err = readStrings(ctx, q, prefix+"personal_skills", id); err != nil {
		return p, err
	}
	p.Awards = []Media{}
	p.Gallery = []Media{}
	if !specialty {
		items, err := readMedia(ctx, q, id, false)
		if err != nil {
			return p, err
		}
		p.Awards = items["awards"]
		p.Gallery = items["gallery"]
		if p.Professional, err = readProfessional(ctx, q, id); err != nil {
			return p, err
		}
	}
	return p, nil
}

func writeProfile(ctx context.Context, q queryer, id int64, p Profile, specialty bool) error {
	query := `INSERT INTO profile_details(profile_id,biography,other_language,special_appearance_status,special_appearance,national_id,biography_saved,other_language_saved,special_appearance_saved) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(profile_id) DO UPDATE SET biography=EXCLUDED.biography,other_language=EXCLUDED.other_language,special_appearance_status=EXCLUDED.special_appearance_status,special_appearance=EXCLUDED.special_appearance,national_id=EXCLUDED.national_id,biography_saved=EXCLUDED.biography_saved,other_language_saved=EXCLUDED.other_language_saved,special_appearance_saved=EXCLUDED.special_appearance_saved`
	args := []any{id, p.Biography, p.OtherLang, p.SpecialAppearanceStatus, p.SpecialAppearance, p.NID, p.ProfileSaved.Biography, p.ProfileSaved.OtherLang, p.ProfileSaved.SpecialAppearance}
	prefix := "profile_"
	appearance := `INSERT INTO profile_appearance(profile_id,height,weight,hair,eyes) VALUES($1,$2,$3,$4,$5) ON CONFLICT(profile_id) DO UPDATE SET height=EXCLUDED.height,weight=EXCLUDED.weight,hair=EXCLUDED.hair,eyes=EXCLUDED.eyes`
	if specialty {
		prefix = "specialty_"
		query = `INSERT INTO specialty_details(specialty_id,biography,other_language,special_appearance_status,special_appearance,national_id,biography_saved,other_language_saved,special_appearance_saved) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(specialty_id) DO UPDATE SET biography=EXCLUDED.biography,other_language=EXCLUDED.other_language,special_appearance_status=EXCLUDED.special_appearance_status,special_appearance=EXCLUDED.special_appearance,national_id=EXCLUDED.national_id,biography_saved=EXCLUDED.biography_saved,other_language_saved=EXCLUDED.other_language_saved,special_appearance_saved=EXCLUDED.special_appearance_saved`
		appearance = `INSERT INTO specialty_appearance(specialty_id,height,weight,hair,eyes) VALUES($1,$2,$3,$4,$5) ON CONFLICT(specialty_id) DO UPDATE SET height=EXCLUDED.height,weight=EXCLUDED.weight,hair=EXCLUDED.hair,eyes=EXCLUDED.eyes`
	}
	if _, err := q.Exec(ctx, query, args...); err != nil {
		return err
	}
	if _, err := q.Exec(ctx, appearance, id, p.Appearance.Height, p.Appearance.Weight, p.Appearance.Hair, p.Appearance.Eyes); err != nil {
		return err
	}
	if err := writeStrings(ctx, q, prefix+"languages", id, p.Langs); err != nil {
		return err
	}
	if err := writeStrings(ctx, q, prefix+"personal_skills", id, p.PersonalSkills); err != nil {
		return err
	}
	if !specialty {
		if err := writeProfessional(ctx, q, id, p.Professional); err != nil {
			return err
		}
		if _, err := q.Exec(ctx, "DELETE FROM profile_media WHERE profile_id=$1", id); err != nil {
			return err
		}
		for kind, items := range map[string][]Media{"gallery": p.Gallery, "awards": p.Awards} {
			for position, item := range items {
				if _, err := q.Exec(ctx, "INSERT INTO profile_media(profile_id,media_id,kind,position) VALUES($1,$2,$3,$4)", id, item.ID, kind, position); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func readMedia(ctx context.Context, q queryer, id int64, specialty bool) (map[string][]Media, error) {
	result := map[string][]Media{"gallery": {}, "awards": {}, "images": {}, "videos": {}, "actor_gallery": {}, "actor_awards": {}}
	query := `SELECT m.id,m.name,r.kind FROM profile_media r JOIN media m ON m.id=r.media_id AND m.profile_id=r.profile_id WHERE r.profile_id=$1 ORDER BY r.kind,r.position,m.id`
	if specialty {
		query = `SELECT m.id,m.name,r.kind FROM specialty_media r JOIN media m ON m.id=r.media_id AND m.profile_id=r.profile_id WHERE r.specialty_id=$1 ORDER BY r.kind,r.position,m.id`
	}
	rows, err := q.Query(ctx, query, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var item Media
		var kind string
		if err := rows.Scan(&item.ID, &item.Name, &kind); err != nil {
			return nil, err
		}
		item.URL = mediaURL(item.ID)
		item.Done = true
		result[kind] = append(result[kind], item)
	}
	return result, rows.Err()
}

func writeSpecialtyChildren(ctx context.Context, q queryer, owner int64, s Specialty) error {
	if s.SchemaAnswers != nil {
		if err := writeAnswers(ctx, q, s); err != nil {
			return err
		}
	}

	if err := writeProfile(ctx, q, s.ID, s.Actor, true); err != nil {
		return err
	}
	for key, values := range map[string][]string{"specialty_roles": s.Roles, "specialty_abilities": s.Abilities, "specialty_experiences": s.Experiences} {
		if err := writeStrings(ctx, q, key, s.ID, values); err != nil {
			return err
		}
	}
	if _, err := q.Exec(ctx, "DELETE FROM specialty_media WHERE specialty_id=$1", s.ID); err != nil {
		return err
	}
	itemsByKind := map[string][]Media{"images": s.Images, "videos": s.Videos, "actor_gallery": s.Actor.Gallery, "actor_awards": s.Actor.Awards}
	for kind, items := range itemsByKind {
		for position, item := range items {
			if _, err := q.Exec(ctx, "INSERT INTO specialty_media(specialty_id,profile_id,media_id,kind,position) VALUES($1,$2,$3,$4,$5)", s.ID, owner, item.ID, kind, position); err != nil {
				return err
			}
		}
	}
	return nil
}

func readSpecialtyChildren(ctx context.Context, q queryer, s *Specialty) error {
	var err error
	if s.Actor, err = readProfile(ctx, q, s.ID, true); err != nil {
		return err
	}
	for key, target := range map[string]*[]string{"specialty_roles": &s.Roles, "specialty_abilities": &s.Abilities, "specialty_experiences": &s.Experiences} {
		*target, err = readStrings(ctx, q, key, s.ID)
		if err != nil {
			return err
		}
	}
	items, err := readMedia(ctx, q, s.ID, true)
	if err != nil {
		return err
	}
	s.Images = items["images"]
	s.Videos = items["videos"]
	s.Actor.Gallery = items["actor_gallery"]
	s.Actor.Awards = items["actor_awards"]
	s.Saved = true
	return readAnswers(ctx, q, s)
}
