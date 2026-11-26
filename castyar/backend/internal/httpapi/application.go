package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"castyar/backend/internal/catalog"
	"castyar/backend/internal/identity"
	pb "castyar/backend/internal/identitypb"
	"castyar/backend/internal/membership"
	"castyar/backend/internal/platform/storage"
)

type Application struct {
	db          *pgxpool.Pool
	cache       *redis.Client
	storage     *storage.Client
	secure      bool
	logger      *slog.Logger
	identity    *identity.Client
	proxyToken  string
	uploadSlots chan struct{}
	phoneAuth   bool
	phoneUI     bool
	central     *centralAuth
}

func (a *Application) EnablePhoneAuth() { a.phoneAuth = true }

// EnablePhoneUI shows phone entry while retaining working password access until
// a real SMS provider has been configured and verified.
func (a *Application) EnablePhoneUI() { a.phoneUI = true }

func NewApplication(db *pgxpool.Pool, cache *redis.Client, objects *storage.Client, secure bool, logger *slog.Logger, users *identity.Client, proxyToken ...string) *Application {
	a := &Application{db: db, cache: cache, storage: objects, secure: secure, logger: logger, identity: users, uploadSlots: make(chan struct{}, 2)}
	if len(proxyToken) > 0 {
		a.proxyToken = proxyToken[0]
	}
	return a
}

func (a *Application) Routes() http.Handler {
	r := chi.NewRouter()
	r.Use(browserRequests)
	r.Use(a.centralCSRF)
	r.Get("/catalog/profile-types", serveCatalog(catalog.ProfileTypesJSON))
	r.Get("/catalog/specialty-groups", serveCatalog(catalog.SpecialtyGroupsJSON))
	r.Get("/plans", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, membership.All())
	})
	r.Get("/auth/config", a.authConfig)
	r.Route("/public", func(public chi.Router) {
		public.Use(a.limitPublicSite)
		public.Get("/config", a.publicSiteConfig)
		public.Get("/cities", a.publicCities)
		public.Get("/home", a.publicHome)
		public.Get("/stats", a.publicSiteStats)
		public.Get("/sitemap", a.publicSitemap)
		public.Get("/talents", a.publicTalents)
		public.Get("/talents/{handle}", a.publicTalent)
		public.Get("/producers", a.publicProducers)
		public.Get("/calls", a.publicCalls)
		public.Get("/calls/{id}", a.publicCall)
		public.Get("/groups", a.publicGroups)
		public.Get("/groups/{handle}", a.publicGroup)
		public.Get("/content/{kind}", a.publicContent)
		public.Get("/content/{kind}/{slug}", a.publicContentDetail)
		public.Get("/search", a.publicSearch)
		public.Get("/media/{id}", a.publicSiteMedia)
		public.Post("/support", a.siteSupport)
		public.Put("/preferences", a.siteGuestPreferences)
	})
	r.Post("/auth/phone/start", a.startPhoneAuth)
	r.Post("/auth/phone/verify", a.verifyPhoneAuth)
	r.Post("/auth/register", a.register)
	r.Post("/auth/login", a.login)
	r.Post("/auth/logout", a.logout)
	r.Get("/auth/session", a.centralSession)
	r.Post("/auth/refresh", a.centralRefresh)
	r.Group(func(r chi.Router) {
		r.Use(a.authenticate)
		r.Use(a.limitMutations)
		r.Use(a.limitUploads)
		r.Get("/site/publication", a.sitePublication)
		r.Put("/site/publication", a.saveSitePublication)
		r.Get("/site/bookmarks", a.siteBookmarks)
		r.Post("/site/bookmarks/status", a.siteBookmarkStatus)
		r.Put("/site/bookmarks", a.saveSiteBookmark)
		r.Get("/site/registrations", a.siteRegistrations)
		r.Post("/site/workshops/{slug}/register", a.registerSiteWorkshop)
		r.Post("/site/checkout", a.siteCheckout)
		r.Get("/site/talents/{handle}/contact", a.publicTalentContact)
		r.Get("/site/talents/{handle}/reel", a.siteTalentReel)
		r.Post("/auth/sessions/list", a.centralSessions)
		r.Post("/auth/sessions/revoke", a.centralRevoke)
		r.Post("/auth/sessions/revoke-many", a.centralRevokeOthers)
		r.Post("/auth/phone/link/start", a.startPhoneAuth)
		r.Get("/me", a.me)
		r.Post("/me/profiles/select", a.selectOwnedProfile)
		r.Get("/dashboard", a.dashboard)
		r.Get("/projects/config", a.projectConfiguration)
		r.Get("/projects", a.listProjects)
		r.Get("/projects/{id}", a.listProjects)
		r.Post("/projects", a.saveProject)
		r.Put("/projects/{id}", a.saveProject)
		r.Get("/calls", a.listManagedCalls)
		r.Get("/calls/{id}", a.listManagedCalls)
		r.Post("/calls", a.saveManagedCall)
		r.Put("/calls/{id}", a.saveManagedCall)
		r.Patch("/calls/{id}/status", a.changeCallStatus)
		r.Get("/calls/{id}/applications", a.managedApplications)
		r.Get("/calls/{id}/applications/{application}", a.managedApplications)
		r.Put("/applications/{id}/review", a.reviewApplication)
		r.Post("/applications/{id}/requests", a.requestApplication)
		r.Post("/calls/{id}/invitations", a.inviteApplicant)
		r.Get("/history", a.accountHistory)
		r.Get("/groups", a.getArtGroup)
		r.Put("/groups", a.saveArtGroup)
		r.With(a.limitMemberLookups).Get("/members/{handle}", a.lookupMember)
		r.Put("/me/handle", a.updateHandle)
		r.Put("/me", a.updateMe)
		r.Put("/me/account", a.updateAccount)
		r.Put("/me/profile", a.updatePublicProfile)
		r.Get("/me/preferences", a.preferences)
		r.Put("/me/preferences", a.updatePreferences)
		r.Post("/me/identity", a.verifyNationalIdentity)
		r.Get("/jobs", a.listJobs)
		r.Get("/jobs/{id}", a.getJob)
		r.Post("/jobs/{id}/applications", a.saveCallWorkflow)
		r.Put("/jobs/{id}/draft", a.saveCallWorkflow)
		r.Get("/specialties", a.listSpecialties)
		r.Post("/specialties", a.saveSpecialty)
		r.Put("/specialties/{id}", a.saveSpecialty)
		r.Post("/avatar", a.uploadAvatar)
		r.Get("/avatar/{id}", a.getAvatar)
		r.Delete("/avatar/{id}", a.deleteAvatar)
		r.Post("/media", a.uploadMedia)
		r.Get("/media/{id}", a.getMedia)
		r.Delete("/media/{id}", a.deleteMedia)
		r.Get("/notifications", a.notifications)
		r.Get("/notifications/inbox", a.notificationInbox)
		r.Post("/notifications/read", a.readNotifications)
	})
	return r
}

// A custom header and same-origin check protect cookie-authenticated writes.
// CORS is deliberately absent: the frontend reverse proxy shares the origin.
func browserRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
			origin := r.Header.Get("Origin")
			if origin != "" {
				u, err := url.Parse(origin)
				if err != nil || u.Host != r.Host {
					apiError(w, 403, "مبدأ درخواست مجاز نیست")
					return
				}
			}
			if r.Header.Get("X-Requested-With") != "Castyar" {
				apiError(w, 403, "هدر درخواست نامعتبر است")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func decodeJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 256*1024)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		apiError(w, 400, "ساختار درخواست نامعتبر است")
		return false
	}
	if err := d.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		apiError(w, 400, "درخواست باید یک شیء JSON باشد")
		return false
	}
	return true
}

func apiError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}
func (a *Application) failure(w http.ResponseWriter, err error) {
	a.logger.Error("application request failed", "error", err)
	apiError(w, 503, "سرویس در دسترس نیست؛ دوباره تلاش کنید")
}

type userKey struct{}
type identityKey struct{}

func userID(r *http.Request) int64 { return r.Context().Value(userKey{}).(int64) }

func (a *Application) authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if a.central != nil {
			a.centralAuthenticate(next).ServeHTTP(w, r)
			return
		}
		cookie, err := r.Cookie("castyar_session")
		if err != nil || len(cookie.Value) != 64 {
			apiError(w, 401, "ابتدا وارد حساب شوید")
			return
		}
		user, err := a.identity.API.ValidateSession(r.Context(), &pb.ValidateSessionRequest{Token: cookie.Value})
		if err != nil {
			a.identityError(w, err)
			return
		}
		id, err := a.ensureProfile(r.Context(), user)
		if err != nil {
			a.failure(w, err)
			return
		}
		selected, err := a.selectedProfile(r.Context(), r, id)
		if err != nil {
			a.failure(w, err)
			return
		}
		ctx := context.WithValue(r.Context(), userKey{}, selected)
		ctx = context.WithValue(ctx, ownerProfileKey{}, id)
		ctx = context.WithValue(ctx, identityKey{}, user)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (a *Application) me(w http.ResponseWriter, r *http.Request) {
	tx, err := a.db.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	var plan string
	var version int64
	var expiresAt *time.Time
	var previousPlan string
	var handle string
	if err := tx.QueryRow(r.Context(), "SELECT castyar_effective_plan(plan,plan_expires_at),version,plan_expires_at,plan,handle FROM profiles WHERE id=$1", userID(r)).Scan(&plan, &version, &expiresAt, &previousPlan, &handle); err != nil {
		a.failure(w, err)
		return
	}
	account, err := readAccount(r.Context(), tx, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	profile, err := readProfile(r.Context(), tx, userID(r), false)
	if err != nil {
		a.failure(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	user := r.Context().Value(identityKey{}).(*pb.User)
	var preferences Preferences
	if err := a.db.QueryRow(r.Context(), "SELECT theme FROM profile_preferences WHERE profile_id=$1", userID(r)).Scan(&preferences.Theme); err != nil {
		a.failure(w, err)
		return
	}
	profile.Avatar = avatarURL(user.Avatar)
	var remainingDays *int
	if expiresAt != nil {
		days := max(0, int(math.Ceil(time.Until(*expiresAt).Hours()/24)))
		remainingDays = &days
	}
	var nidOK bool
	if err := a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM profile_identity_verifications WHERE profile_id=$1 AND national_id=$2 AND phone=$3)", userID(r), profile.NID, identityPhone(user.Phone)).Scan(&nidOK); err != nil {
		a.failure(w, err)
		return
	}
	owned, err := a.ownedProfiles(r.Context(), ownerProfileID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"profileId": userID(r), "ownerProfileId": ownerProfileID(r), "profiles": owned, "handle": handle, "account": account, "profile": profile, "plan": plan, "planExpiresAt": expiresAt, "planRemainingDays": remainingDays, "previousPlan": previousPlan, "entitlements": membership.For(plan), "version": version, "loginEmail": user.Email, "loginPhone": user.Phone, "userId": user.Id, "nidOk": nidOK, "preferences": preferences})
}

func (a *Application) updateMe(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Account Account `json:"account"`
		Profile Profile `json:"profile"`
		Version int64   `json:"version"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	a.saveMe(w, r, &request.Account, &request.Profile, &request.Profile.NID, request.Version)
}

func (a *Application) saveMe(w http.ResponseWriter, r *http.Request, account *Account, profile *Profile, nid *string, expectedVersion int64) {
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	var plan string
	if err := tx.QueryRow(r.Context(), "SELECT castyar_effective_plan(plan,plan_expires_at) FROM profiles WHERE id=$1 FOR UPDATE", userID(r)).Scan(&plan); err != nil {
		a.failure(w, err)
		return
	}
	if account != nil {
		if err := validateAccount(*account); err != nil {
			apiError(w, 422, err.Error())
			return
		}
	}
	if profile != nil {
		if nid == nil {
			if err := tx.QueryRow(r.Context(), "SELECT national_id FROM profile_details WHERE profile_id=$1", userID(r)).Scan(&profile.NID); err != nil {
				a.failure(w, err)
				return
			}
		}
		if err := validateProfile(*profile, plan); err != nil {
			apiError(w, 422, err.Error())
			return
		}
		if err := a.checkProfileMedia(r.Context(), tx, userID(r), *profile); err != nil {
			apiError(w, 422, err.Error())
			return
		}
		if profile.Catalog != nil {
			if err := catalog.ValidateProfile(*profile.Catalog); err != nil {
				apiError(w, 422, err.Error())
				return
			}
			if err := a.checkCatalogMedia(r.Context(), tx, userID(r), profile.Catalog); err != nil {
				apiError(w, 422, err.Error())
				return
			}
		}
	}
	var version int64
	err = tx.QueryRow(r.Context(), "UPDATE profiles SET version=version+1,updated_at=now() WHERE id=$1 AND version=$2 RETURNING version", userID(r), expectedVersion).Scan(&version)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, 409, "اطلاعات در پنجره دیگری تغییر کرده؛ صفحه را تازه\u200cسازی کنید")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if account != nil {
		if err := writeAccount(r.Context(), tx, userID(r), *account); err != nil {
			a.failure(w, err)
			return
		}
	}
	if profile != nil {
		if err := writeProfile(r.Context(), tx, userID(r), *profile, false); err != nil {
			a.failure(w, err)
			return
		}
	}
	if nid != nil {
		if _, err := tx.Exec(r.Context(), "UPDATE profile_details SET national_id=$2 WHERE profile_id=$1", userID(r), *nid); err != nil {
			a.failure(w, err)
			return
		}
	}
	if _, err = tx.Exec(r.Context(), "SELECT castyar_notify($1,$2,$3,'save',$4,$5)", userID(r), "اطلاعات شما ذخیره شد", map[bool]string{true: "اطلاعات حساب کاربری به‌روزرسانی شد.", false: "پروفایل عمومی به‌روزرسانی شد."}[account != nil], map[bool]string{true: "/account", false: "/profile"}[account != nil], fmt.Sprintf("profile:%d", version)); err != nil {
		a.failure(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]int64{"version": version})
}

func (a *Application) listSpecialties(w http.ResponseWriter, r *http.Request) {
	tx, err := a.db.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	rows, err := tx.Query(r.Context(), "SELECT id,status,group_key,step,experience,resume,resume_saved,travel_available,filters,review_status,catalog FROM specialties WHERE profile_id=$1 ORDER BY id", userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	defer rows.Close()
	items := []Specialty{}
	for rows.Next() {
		var s Specialty
		var travel *bool
		var filters []byte
		var answers []byte
		if err := rows.Scan(&s.ID, &s.Status, &s.Group, &s.Step, &s.Experience, &s.Resume, &s.ResumeSaved, &travel, &filters, &s.ReviewStatus, &answers); err != nil {
			a.failure(w, err)
			return
		}
		if err := json.Unmarshal(filters, &s.Filters); err != nil {
			a.failure(w, err)
			return
		}
		if len(answers) > 0 {
			if err := json.Unmarshal(answers, &s.Catalog); err != nil {
				a.failure(w, err)
				return
			}
		}
		if travel != nil {
			if *travel {
				s.Travel = "yes"
			} else {
				s.Travel = "no"
			}
		}
		items = append(items, s)
	}
	if err := rows.Err(); err != nil {
		a.failure(w, err)
		return
	}
	rows.Close()
	for i := range items {
		if err := readSpecialtyChildren(r.Context(), tx, &items[i]); err != nil {
			a.failure(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	for i := range items {
		items[i].Actor.Avatar = avatarURL(r.Context().Value(identityKey{}).(*pb.User).Avatar)
	}
	writeJSON(w, 200, items)
}

func (a *Application) saveSpecialty(w http.ResponseWriter, r *http.Request) {
	var s Specialty
	if !decodeJSON(w, r, &s) {
		return
	}
	submit := r.URL.Query().Get("submit") == "true"
	var id int64
	if raw := chi.URLParam(r, "id"); raw != "" {
		var err error
		id, err = strconv.ParseInt(raw, 10, 64)
		if err != nil || id < 1 {
			apiError(w, 400, "شناسه نامعتبر است")
			return
		}
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	var plan string
	if err := tx.QueryRow(r.Context(), "SELECT castyar_effective_plan(plan,plan_expires_at) FROM profiles WHERE id=$1 FOR UPDATE", userID(r)).Scan(&plan); err != nil {
		a.failure(w, err)
		return
	}
	var oldStatus string
	if id != 0 {
		var storedCatalog []byte
		err = tx.QueryRow(r.Context(), "SELECT status,catalog FROM specialties WHERE id=$1 AND profile_id=$2", id, userID(r)).Scan(&oldStatus, &storedCatalog)
		if errors.Is(err, pgx.ErrNoRows) {
			apiError(w, 404, "تخصص یافت نشد")
			return
		}
		if err != nil {
			a.failure(w, err)
			return
		}
		// Older clients cannot silently remove API answers or bypass their validation.
		if s.Catalog == nil && len(storedCatalog) > 0 {
			if err := json.Unmarshal(storedCatalog, &s.Catalog); err != nil {
				a.failure(w, err)
				return
			}
		}
		if !submit && oldStatus == "submitted" {
			apiError(w, 409, "برای ویرایش تخصص ثبت\u200cشده، همه مراحل را تکمیل و ارسال کنید")
			return
		}
	}
	if id != 0 && !membership.For(plan).CanApply {
		var first int64
		if err := tx.QueryRow(r.Context(), "SELECT id FROM specialties WHERE profile_id=$1 ORDER BY (status='submitted') DESC,id LIMIT 1", userID(r)).Scan(&first); err != nil {
			a.failure(w, err)
			return
		}
		if id != first {
			apiError(w, 403, "این تخصص تا تمدید پلن قفل است")
			return
		}
	}
	if s.Catalog != nil {
		s.Catalog.GroupID, s.Catalog.Jobs, s.Catalog.Filters = s.Group, s.Roles, s.Filters
	}
	if err := validateSpecialty(s, submit, plan); err != nil {
		apiError(w, 422, err.Error())
		return
	}
	// Titles must come from the group's catalog jobs; titles already saved on
	// this specialty stay valid so older records remain editable.
	allowedRoles := append([]string{}, catalog.FindGroup(s.Group).Jobs...)
	if id != 0 {
		oldRoles, e := readStrings(r.Context(), tx, "specialty_roles", id)
		if e != nil {
			a.failure(w, e)
			return
		}
		allowedRoles = append(allowedRoles, oldRoles...)
	}
	for _, role := range s.Roles {
		if !catalog.Contains(allowedRoles, role) {
			apiError(w, 422, "عنوان «"+role+"» برای این گروه شغلی معتبر نیست")
			return
		}
	}
	if s.Filters == nil {
		s.Filters = map[string][]string{}
	}
	filtersJSON, err := json.Marshal(s.Filters)
	if err != nil {
		a.failure(w, err)
		return
	}
	if err := a.checkProfileMedia(r.Context(), tx, userID(r), s.Actor); err != nil {
		apiError(w, 422, err.Error())
		return
	}
	if s.Catalog != nil {
		if err := a.checkCatalogMedia(r.Context(), tx, userID(r), s.Catalog); err != nil {
			apiError(w, 422, err.Error())
			return
		}
	}
	for kind, items := range map[string][]Media{"images": s.Images, "videos": s.Videos} {
		for _, m := range items {
			if err := a.checkMedia(r.Context(), tx, userID(r), m, kind); err != nil {
				apiError(w, 422, err.Error())
				return
			}
		}
	}
	status := "draft"
	if submit {
		status = "submitted"
	}
	s.ID = id
	s.Status = status
	s.Saved = true
	s.ReviewStatus = "review"
	var travel *bool
	if s.Travel != "" {
		value := s.Travel == "yes"
		travel = &value
	}
	if id == 0 {
		var count int
		if err := tx.QueryRow(r.Context(), "SELECT count(*) FROM specialties WHERE profile_id=$1", userID(r)).Scan(&count); err != nil {
			a.failure(w, err)
			return
		}
		if membership.Exceeded(membership.For(plan).Specialties, count+1) {
			apiError(w, 403, "سقف تخصص\u200cهای پلن شما پر شده است")
			return
		}
		err = tx.QueryRow(r.Context(), "INSERT INTO specialties(profile_id,status,group_key,step,experience,resume,resume_saved,travel_available,filters) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id", userID(r), status, s.Group, s.Step, s.Experience, s.Resume, s.ResumeSaved, travel, filtersJSON).Scan(&s.ID)
	} else {
		_, err = tx.Exec(r.Context(), "UPDATE specialties SET status=$1,group_key=$2,step=$3,experience=$4,resume=$5,resume_saved=$6,travel_available=$7,filters=$10,review_status='review',updated_at=now() WHERE id=$8 AND profile_id=$9", status, s.Group, s.Step, s.Experience, s.Resume, s.ResumeSaved, travel, id, userID(r), filtersJSON)
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if err := writeSpecialtyChildren(r.Context(), tx, userID(r), s); err != nil {
		a.failure(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	s.Actor.Avatar = avatarURL(r.Context().Value(identityKey{}).(*pb.User).Avatar)
	writeJSON(w, 200, s)
}

func (a *Application) notifications(w http.ResponseWriter, r *http.Request) {
	rows, err := a.db.Query(r.Context(), "SELECT id,title,unread,created_at FROM notifications WHERE profile_id=$1 ORDER BY created_at DESC LIMIT 100", userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id int64
		var title string
		var unread bool
		var created time.Time
		if err := rows.Scan(&id, &title, &unread, &created); err != nil {
			a.failure(w, err)
			return
		}
		items = append(items, map[string]any{"id": id, "t": title, "u": unread, "s": created.Format(time.RFC3339), "i": "bell", "tone": "accent"})
	}
	if err := rows.Err(); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, items)
}

func (a *Application) readNotifications(w http.ResponseWriter, r *http.Request) {
	var request struct {
		ID int64 `json:"id"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	_, err := a.db.Exec(r.Context(), "UPDATE notifications SET unread=false WHERE profile_id=$1 AND ($2::bigint=0 OR id=$2)", userID(r), request.ID)
	if err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

type rowQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (a *Application) checkMedia(ctx context.Context, query rowQuerier, user int64, m Media, kind string) error {
	if !m.Done || m.ID < 1 || m.URL != fmt.Sprintf("/api/v1/media/%d", m.ID) {
		return errors.New("فایل باید ابتدا بارگذاری شود")
	}
	var exists bool
	if err := query.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM media WHERE id=$1 AND profile_id=$2 AND kind=$3)", m.ID, user, kind).Scan(&exists); err != nil {
		a.logger.Error("check media ownership", "error", err)
		return errors.New("بررسی فایل ممکن نیست؛ دوباره تلاش کنید")
	}
	if !exists {
		return errors.New("فایل معتبر یا متعلق به حساب شما نیست")
	}
	return nil
}

func (a *Application) checkProfileMedia(ctx context.Context, query rowQuerier, user int64, p Profile) error {
	for kind, items := range map[string][]Media{"gallery": p.Gallery, "awards": p.Awards} {
		seen := map[int64]bool{}
		for _, m := range items {
			if seen[m.ID] {
				return errors.New("فایل تکراری است")
			}
			seen[m.ID] = true
			if err := a.checkMedia(ctx, query, user, m, kind); err != nil {
				return err
			}
		}
	}
	if p.Avatar != "" && p.Avatar != avatarURL(ctx.Value(identityKey{}).(*pb.User).Avatar) {
		return errors.New("آواتار را از مسیر مستقل آن تغییر دهید")
	}
	return nil
}
