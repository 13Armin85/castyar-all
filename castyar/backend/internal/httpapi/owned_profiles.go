package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"castyar/backend/internal/sharedauth"
	"github.com/jackc/pgx/v5"
)

type ownerProfileKey struct{}

func ownerProfileID(r *http.Request) int64 {
	if id, ok := r.Context().Value(ownerProfileKey{}).(int64); ok {
		return id
	}
	return userID(r)
}

// An untrusted cookie can select only a profile owned by this authenticated
// principal. It never changes the authenticated identity or the session.
func (a *Application) selectedProfile(ctx context.Context, r *http.Request, owner int64) (int64, error) {
	cookie, err := r.Cookie("castyar_active_profile")
	if err != nil {
		var preferred int64
		lookup := a.db.QueryRow(ctx, `SELECT p.id FROM profiles p JOIN profile_import_records ir ON ir.profile_id=p.id WHERE p.id=$1 OR p.owner_profile_id=$1 ORDER BY (ir.original_status='تایید شده') DESC,ir.registered_at DESC,ir.source_profile_id LIMIT 1`, owner).Scan(&preferred)
		if lookup == nil {
			return preferred, nil
		}
		if !errors.Is(lookup, pgx.ErrNoRows) {
			return 0, lookup
		}
		return owner, nil
	}
	selected, err := strconv.ParseInt(cookie.Value, 10, 64)
	if err != nil || selected <= 0 || selected == owner {
		return owner, nil
	}
	var allowed bool
	err = a.db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM profiles WHERE id=$1 AND owner_profile_id=$2)", selected, owner).Scan(&allowed)
	if err != nil {
		return 0, err
	}
	if !allowed {
		return owner, nil
	}
	return selected, nil
}

func (a *Application) ownedProfiles(ctx context.Context, owner int64) ([]map[string]any, error) {
	return siteJSONRows(ctx, a.db, `SELECT jsonb_build_object('id',p.id,'handle',p.handle,'name',COALESCE(NULLIF((SELECT display_name FROM site_publication v WHERE v.profile_id=p.id),''),NULLIF(btrim(pa.first_name||' '||pa.last_name),''),p.handle),'primary',p.id=$1,'profileType',COALESCE((SELECT profile_type FROM site_publication v WHERE v.profile_id=p.id),''),'status',COALESCE(i.original_status,'')) FROM profiles p JOIN profile_accounts pa ON pa.profile_id=p.id LEFT JOIN profile_import_records i ON i.profile_id=p.id WHERE p.id=$1 OR p.owner_profile_id=$1 ORDER BY (p.id=$1) DESC,p.id`, owner)
}

func (a *Application) selectOwnedProfile(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID int64 `json:"id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	owner := ownerProfileID(r)
	var allowed bool
	if err := a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM profiles WHERE id=$1 AND (id=$2 OR owner_profile_id=$2))", in.ID, owner).Scan(&allowed); err != nil {
		a.failure(w, err)
		return
	}
	if !allowed {
		apiError(w, 404, "پروفایل در دسترس نیست")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: "castyar_active_profile", Value: strconv.FormatInt(in.ID, 10), Path: "/", HttpOnly: true, Secure: a.secure, SameSite: http.SameSiteLaxMode, MaxAge: 365 * 86400, Expires: time.Now().Add(365 * 24 * time.Hour)})
	writeJSON(w, 200, map[string]bool{"ok": true})
}

// Claim imported records only after the shared provider proves possession of
// the phone by SMS. No session is minted and no OTP check is bypassed here.
func (a *Application) importedCentralIdentity(ctx context.Context, user sharedauth.User) (string, error) {
	var bound string
	lookup := a.db.QueryRow(ctx, `SELECT p.identity_user_id::text FROM profile_import_accounts i JOIN profiles p ON p.id=i.primary_profile_id WHERE i.phone=$1 AND i.claimed_central_user_id=$2`, user.Phone, user.ID).Scan(&bound)
	if lookup == nil {
		return bound, nil
	}
	if !errors.Is(lookup, pgx.ErrNoRows) {
		return "", lookup
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	var account string
	var importedOwner int64
	var claimed *string
	var importedIdentity string
	err = tx.QueryRow(ctx, `SELECT i.id,i.primary_profile_id,i.claimed_central_user_id::text,p.identity_user_id::text FROM profile_import_accounts i JOIN profiles p ON p.id=i.primary_profile_id WHERE i.phone=$1 FOR UPDATE OF i`, user.Phone).Scan(&account, &importedOwner, &claimed, &importedIdentity)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if claimed != nil && *claimed != user.ID {
		return "", errors.New("imported account is already bound to another verified identity")
	}
	var existingIdentity string
	var existingOwner int64
	err = tx.QueryRow(ctx, `SELECT l.local_identity_id::text,p.id FROM central_identity_links l JOIN profiles p ON p.identity_user_id=l.local_identity_id WHERE l.central_user_id=$1`, user.ID).Scan(&existingIdentity, &existingOwner)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	if err == nil && existingOwner != importedOwner {
		// Lock roots before their children, matching plan-update lock order.
		if _, err = tx.Exec(ctx, "SELECT id FROM profiles WHERE id IN($1,$2) ORDER BY id FOR UPDATE", existingOwner, importedOwner); err != nil {
			return "", err
		}
		if _, err = tx.Exec(ctx, "UPDATE profiles SET owner_profile_id=$1 WHERE owner_profile_id=$2", existingOwner, importedOwner); err != nil {
			return "", err
		}
		if _, err = tx.Exec(ctx, "UPDATE profiles SET owner_profile_id=$1,identity_user_id=NULL WHERE id=$2", existingOwner, importedOwner); err != nil {
			return "", err
		}
		if _, err = tx.Exec(ctx, "UPDATE profile_import_accounts SET primary_profile_id=$1 WHERE id=$2", existingOwner, account); err != nil {
			return "", err
		}
		importedIdentity = existingIdentity
	}
	if _, err = tx.Exec(ctx, "UPDATE profile_import_accounts SET claimed_central_user_id=$1 WHERE id=$2", user.ID, account); err != nil {
		return "", err
	}
	if err = tx.Commit(ctx); err != nil {
		return "", err
	}
	return importedIdentity, nil
}
