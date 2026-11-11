package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type jobApplication struct {
	ID        int64     `json:"id"`
	CreatedAt time.Time `json:"createdAt"`
}

type jobDetail struct {
	jobCall
	Organizer    string          `json:"organizer"`
	Description  string          `json:"description"`
	Requirements string          `json:"requirements"`
	Application  *jobApplication `json:"application"`
}

func jobID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id < 1 {
		apiError(w, http.StatusNotFound, "فراخوان پیدا نشد")
		return 0, false
	}
	return id, true
}

func (a *Application) getJob(w http.ResponseWriter, r *http.Request) {
	id, ok := jobID(w, r)
	if !ok {
		return
	}
	tx, err := a.db.BeginTx(r.Context(), pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	var j jobDetail
	err = tx.QueryRow(r.Context(), `SELECT j.id,j.title,j.group_key,j.call_type,j.city,j.gender,j.experience,j.image_path,
 j.closes_on::text,(j.closes_on-(now() AT TIME ZONE 'Asia/Tehran')::date)+1,j.is_sample,
 ARRAY(SELECT age_group FROM job_call_age_groups WHERE call_id=j.id ORDER BY age_group),
 j.organizer,j.description,j.requirements
 FROM job_calls j WHERE j.id=$1 AND j.published AND j.closes_on >= (now() AT TIME ZONE 'Asia/Tehran')::date`, id).
		Scan(&j.ID, &j.Title, &j.Group, &j.Type, &j.City, &j.Gender, &j.Experience, &j.Image,
			&j.ClosesOn, &j.RemainingDays, &j.Sample, &j.Ages, &j.Organizer, &j.Description, &j.Requirements)
	if errors.Is(err, pgx.ErrNoRows) {
		apiError(w, http.StatusNotFound, "این فراخوان در دسترس نیست یا مهلت آن تمام شده است")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	personal, err := personalJobFilters(r.Context(), tx, userID(r), time.Now())
	if err != nil {
		a.failure(w, err)
		return
	}
	j.Recommended = recommendedJob(j.jobCall, personal)
	var application jobApplication
	err = tx.QueryRow(r.Context(), "SELECT id,created_at FROM job_applications WHERE call_id=$1 AND profile_id=$2", id, userID(r)).Scan(&application.ID, &application.CreatedAt)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		a.failure(w, err)
		return
	}
	if err == nil {
		j.Application = &application
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, http.StatusOK, j)
}

func (a *Application) applyForJob(w http.ResponseWriter, r *http.Request) {
	id, ok := jobID(w, r)
	if !ok {
		return
	}
	tx, err := a.db.Begin(r.Context())
	if err != nil {
		a.failure(w, err)
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()
	// Lock the call while checking availability and inserting the application.
	// Concurrent publication/deadline edits cannot invalidate that decision.
	var available bool
	err = tx.QueryRow(r.Context(), `SELECT published AND closes_on >= (clock_timestamp() AT TIME ZONE 'Asia/Tehran')::date
 FROM job_calls WHERE id=$1 FOR SHARE`, id).Scan(&available)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && !available {
		apiError(w, http.StatusNotFound, "این فراخوان در دسترس نیست یا مهلت آن تمام شده است")
		return
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	var application jobApplication
	err = tx.QueryRow(r.Context(), `INSERT INTO job_applications(call_id,profile_id) VALUES($1,$2)
 ON CONFLICT(call_id,profile_id) DO NOTHING RETURNING id,created_at`, id, userID(r)).Scan(&application.ID, &application.CreatedAt)
	status := http.StatusCreated
	if errors.Is(err, pgx.ErrNoRows) {
		status = http.StatusOK
		err = tx.QueryRow(r.Context(), "SELECT id,created_at FROM job_applications WHERE call_id=$1 AND profile_id=$2", id, userID(r)).Scan(&application.ID, &application.CreatedAt)
	}
	if err != nil {
		a.failure(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	writeJSON(w, status, application)
}
