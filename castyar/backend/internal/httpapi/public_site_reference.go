package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
)

// Operator-imported ZIP portfolios belong only to synthetic accounts. A normal
// user's profile/verification state can never be replaced by reference data.
type referencePortfolio struct {
	Joined    string   `json:"joined"`
	Group     string   `json:"group"`
	Image     string   `json:"img"`
	Languages []string `json:"langs"`
	Height    int      `json:"height"`
	Hair      string   `json:"hair"`
	Eyes      string   `json:"eyes"`
	Awards    []string `json:"awards"`
	ReelImage string   `json:"reelImage"`
	Voice     string   `json:"voiceDemo"`
	Galleries []struct {
		Name   string   `json:"name"`
		Images []string `json:"images"`
	} `json:"galleries"`
	Specialties []struct {
		Group     string     `json:"group"`
		Role      string     `json:"role"`
		Level     string     `json:"level"`
		Years     int        `json:"years"`
		Bio       string     `json:"bio"`
		Skills    []string   `json:"skills"`
		Interests []string   `json:"interests"`
		Languages []string   `json:"langs"`
		Credits   [][]string `json:"credits"`
	} `json:"specialties"`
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
