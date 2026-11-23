package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// This command uses the operator DB role. Serving roles cannot publish content.
func siteCommand(ctx context.Context, rt deps, args []string, out io.Writer) error {
	if len(args) == 0 {
		return fmt.Errorf("%w: site import <file.json> | list | messages | registrations | review <specialty|group> <id> <active|revision|approved>", errUsage)
	}
	switch args[0] {
	case "import":
		if len(args) != 2 {
			return errUsage
		}
		f, err := os.Open(args[1])
		if err != nil {
			return err
		}
		defer f.Close()
		var records []struct {
			Kind      string          `json:"kind"`
			Slug      string          `json:"slug"`
			Title     string          `json:"title"`
			Summary   string          `json:"summary"`
			Image     string          `json:"image"`
			Data      json.RawMessage `json:"data"`
			Published bool            `json:"published"`
			StartsAt  *time.Time      `json:"startsAt"`
			Capacity  int             `json:"capacity"`
			Price     int64           `json:"price"`
			Version   int64           `json:"version"`
		}
		decoder := json.NewDecoder(io.LimitReader(f, 2<<20))
		decoder.DisallowUnknownFields()
		if err = decoder.Decode(&records); err != nil {
			return err
		}
		if len(records) == 0 || len(records) > 100 {
			return fmt.Errorf("1..100 records required")
		}
		tx, err := rt.infra.DB.Begin(ctx)
		if err != nil {
			return err
		}
		defer tx.Rollback(ctx)
		for _, c := range records {
			if !regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,99}$`).MatchString(c.Slug) || !strings.Contains("|config|article|workshop|testimonial|", "|"+c.Kind+"|") || c.Title == "" || utf8.RuneCountInString(c.Title) > 200 || len(c.Summary) > 16000 || c.Capacity < 0 || c.Capacity > 10000 || c.Price < 0 || c.Price > 1000000000 {
				return fmt.Errorf("invalid content: %s", c.Slug)
			}
			// Assets remain same-origin; no arbitrary remote tracking images or scripts.
			if c.Image != "" && (!strings.HasPrefix(c.Image, "/site/") || strings.Contains(c.Image, "..")) {
				return fmt.Errorf("image must be a /site/ asset")
			}
			if len(c.Data) == 0 {
				c.Data = json.RawMessage(`{}`)
			}
			var object map[string]any
			if json.Unmarshal(c.Data, &object) != nil || object == nil {
				return fmt.Errorf("data must be an object")
			}
			if c.Kind == "workshop" && c.Published && (c.StartsAt == nil || c.Capacity == 0) {
				return fmt.Errorf("published workshops need startsAt and capacity")
			}
			tag, err := tx.Exec(ctx, `INSERT INTO site_content(kind,slug,title,summary,image,data,published,starts_at,capacity,price_toman) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10 WHERE $11::bigint=0 OR EXISTS(SELECT 1 FROM site_content WHERE kind=$1 AND slug=$2) ON CONFLICT(kind,slug) DO UPDATE SET title=EXCLUDED.title,summary=EXCLUDED.summary,image=EXCLUDED.image,data=EXCLUDED.data,published=EXCLUDED.published,starts_at=EXCLUDED.starts_at,capacity=EXCLUDED.capacity,price_toman=EXCLUDED.price_toman,version=site_content.version+1,updated_at=now() WHERE site_content.version=$11`, c.Kind, c.Slug, c.Title, c.Summary, c.Image, []byte(c.Data), c.Published, c.StartsAt, c.Capacity, c.Price, c.Version)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return fmt.Errorf("version conflict: %s; run site list", c.Slug)
			}
		}
		if err = tx.Commit(ctx); err != nil {
			return err
		}
		_, err = fmt.Fprintf(out, "Saved %d real content records.\n", len(records))
		return err
	case "list", "messages", "registrations":
		if len(args) != 1 {
			return errUsage
		}
		query := `SELECT jsonb_build_object('id',id,'kind',kind,'slug',slug,'title',title,'published',published,'version',version) FROM site_content ORDER BY id DESC LIMIT 200`
		if args[0] == "messages" {
			query = `SELECT to_jsonb(m) FROM site_support_messages m ORDER BY id DESC LIMIT 200`
		}
		if args[0] == "registrations" {
			query = `SELECT jsonb_build_object('id',r.id,'profileId',r.profile_id,'title',c.title,'status',r.status,'createdAt',r.created_at) FROM site_registrations r JOIN site_content c ON c.id=r.content_id ORDER BY r.id DESC LIMIT 200`
		}
		rows, err := rt.infra.DB.Query(ctx, query)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var raw []byte
			if err = rows.Scan(&raw); err != nil {
				return err
			}
			fmt.Fprintln(out, string(raw))
		}
		return rows.Err()
	case "review":
		if len(args) != 4 {
			return errUsage
		}
		id, err := strconv.ParseInt(args[2], 10, 64)
		if err != nil || id < 1 {
			return errUsage
		}
		var query string
		if args[1] == "specialty" && (args[3] == "active" || args[3] == "revision") {
			query = `UPDATE specialties SET review_status=$2,updated_at=now() WHERE id=$1 AND status='submitted'`
		}
		if args[1] == "group" && (args[3] == "approved" || args[3] == "revision") {
			query = `UPDATE art_groups SET status=$2,version=version+1,updated_at=now() WHERE profile_id=$1`
		}
		if query == "" {
			return errUsage
		}
		tag, err := rt.infra.DB.Exec(ctx, query, id, args[3])
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return fmt.Errorf("submitted record not found")
		}
		fmt.Fprintln(out, "Review saved. Owner publication consent is still required.")
		return nil
	}
	return errUsage
}
