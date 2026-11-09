package httpapi

import (
	"net/http"
	"strings"
)

type Preferences struct {
	Theme string `json:"theme"`
}

func (a *Application) preferences(w http.ResponseWriter, r *http.Request) {
	var p Preferences
	if err := a.db.QueryRow(r.Context(), "SELECT theme FROM profile_preferences WHERE profile_id=$1", userID(r)).Scan(&p.Theme); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (a *Application) updatePreferences(w http.ResponseWriter, r *http.Request) {
	var p Preferences
	if !decodeJSON(w, r, &p) {
		return
	}
	if p.Theme != "light" && p.Theme != "dark" {
		apiError(w, 422, "حالت نمایش باید روشن یا تاریک باشد")
		return
	}
	if _, err := a.db.Exec(r.Context(), "UPDATE profile_preferences SET theme=$2 WHERE profile_id=$1", userID(r), p.Theme); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (a *Application) updateAccount(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Account Account `json:"account"`
		NID     string  `json:"nid"`
		Version int64   `json:"version"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.NID != "" && (len(request.NID) != 10 || strings.Trim(request.NID, "0123456789") != "") {
		apiError(w, 422, "کد ملی باید ۱۰ رقم باشد")
		return
	}
	a.saveMe(w, r, &request.Account, nil, &request.NID, request.Version)
}

func (a *Application) updatePublicProfile(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Profile Profile `json:"profile"`
		Version int64   `json:"version"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	// National ID is maintained by the account endpoint, independently of a public draft.
	a.saveMe(w, r, nil, &request.Profile, nil, request.Version)
}
