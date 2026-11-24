package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"regexp"
)

// Operator-imported ZIP portfolios belong only to synthetic accounts. A normal
// user's profile/verification state can never be replaced by reference data.
type referencePortfolio struct {
	ID                 string   `json:"id"`
	Name               string   `json:"name"`
	Joined             string   `json:"joined"`
	Group              string   `json:"group"`
	Image              string   `json:"img"`
	Languages          []string `json:"langs"`
	Height             int      `json:"height"`
	Hair               string   `json:"hair"`
	Eyes               string   `json:"eyes"`
	Awards             []string `json:"awards"`
	ReelImage          string   `json:"reelImage"`
	Voice              string   `json:"voiceDemo"`
	VoiceDurationLabel string   `json:"voiceDurationLabel"`
	Metrics            *struct {
		Views       int `json:"views"`
		WeeklyViews int `json:"weeklyViews"`
		Invites     int `json:"invites"`
	} `json:"metrics"`
	Reel struct {
		DurationSeconds int    `json:"durationSeconds"`
		DurationLabel   string `json:"durationLabel"`
		HeadingDuration string `json:"headingDuration"`
		PreviewSeconds  int    `json:"previewSeconds"`
	} `json:"reel"`
	Galleries []struct {
		Name   string   `json:"name"`
		Images []string `json:"images"`
	} `json:"galleries"`
	Specialties []struct {
		Group          string     `json:"group"`
		Role           string     `json:"role"`
		Level          string     `json:"level"`
		Years          int        `json:"years"`
		Bio            string     `json:"bio"`
		Skills         []string   `json:"skills"`
		Interests      []string   `json:"interests"`
		Languages      []string   `json:"langs"`
		Credits        [][]string `json:"credits"`
		Specifications [][]string `json:"specifications"`
	} `json:"specialties"`
}

const siteArtistReference = `(SELECT c.data->'portfolio' FROM site_content c WHERE c.kind='config' AND c.slug='mock-profile-'||p.handle AND c.published AND NOT c.is_example AND p.handle LIKE 'mock_artist_%' AND c.data->>'identityId'=p.identity_user_id::text)`
const siteGroupReference = `(SELECT c.data->'group' FROM site_content c WHERE c.kind='config' AND c.slug='mock-group-'||p.handle AND c.published AND NOT c.is_example AND p.handle LIKE 'mock_group_%' AND c.data->>'identityId'=p.identity_user_id::text)`

var referenceSlugPattern = regexp.MustCompile(`^[a-z][a-z0-9-]{2,63}$`)

// Public source slugs are aliases only. Account handles, ownership and all
// publication checks continue to use the original immutable account binding.
func (a *Application) siteReferenceHandle(ctx context.Context, kind, raw string) (string, error) {
	handle := normalizeHandle(raw)
	if !referenceSlugPattern.MatchString(handle) {
		return handle, nil
	}
	var existing bool
	if err := a.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM profiles WHERE handle=$1)`, handle).Scan(&existing); err != nil {
		return "", err
	}
	if existing {
		return handle, nil
	}
	var resolved string
	err := a.db.QueryRow(ctx, `SELECT p.handle FROM profiles p JOIN site_content c ON c.data->>'identityId'=p.identity_user_id::text WHERE c.kind='config' AND c.published AND NOT c.is_example AND (($2='talent' AND p.handle LIKE 'mock_artist_%' AND c.slug='mock-profile-'||p.handle AND c.data->'portfolio'->>'id'=$1) OR ($2='group' AND p.handle LIKE 'mock_group_%' AND c.slug='mock-group-'||p.handle AND c.data->'group'->>'id'=$1)) ORDER BY p.id LIMIT 1`, handle, kind).Scan(&resolved)
	if errors.Is(err, pgx.ErrNoRows) {
		return handle, nil
	}
	return resolved, err
}

func (a *Application) siteReferenceGroupGallery(ctx context.Context, handle string) ([]map[string]any, error) {
	var raw []byte
	err := a.db.QueryRow(ctx, `SELECT `+siteGroupReference+` FROM profiles p WHERE p.handle=$1`, handle).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && len(raw) == 0 {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var group struct {
		Gallery []int `json:"gallery"`
	}
	if err := json.Unmarshal(raw, &group); err != nil {
		return nil, err
	}
	images := []map[string]any{}
	for i, number := range group.Gallery {
		if number < 1 || number > 99 {
			continue
		}
		images = append(images, map[string]any{"id": -(i + 1), "name": "", "url": fmt.Sprintf("/site/img/jobs/call-%02d.webp", number), "type": "image/webp"})
	}
	return images, nil
}

func (a *Application) siteReferencePortfolio(ctx context.Context, handle string) (*referencePortfolio, error) {
	var raw []byte
	err := a.db.QueryRow(ctx, `SELECT c.data->'portfolio' FROM site_content c JOIN profiles p ON c.slug='mock-profile-'||p.handle WHERE p.handle=$1 AND p.handle LIKE 'mock_artist_%' AND c.kind='config' AND c.published AND NOT c.is_example AND c.data->>'identityId'=p.identity_user_id::text`, handle).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var portfolio referencePortfolio
	if err = json.Unmarshal(raw, &portfolio); err != nil {
		return nil, err
	}
	portfolio.Image = siteAsset(portfolio.Image)
	portfolio.ReelImage = siteAsset(portfolio.ReelImage)
	if portfolio.Voice != "" {
		portfolio.Voice = siteAsset(portfolio.Voice)
	}
	for i := range portfolio.Galleries {
		for j := range portfolio.Galleries[i].Images {
			portfolio.Galleries[i].Images[j] = siteAsset(portfolio.Galleries[i].Images[j])
		}
	}
	return &portfolio, nil
}
