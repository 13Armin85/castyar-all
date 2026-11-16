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
	RequiresPlan bool            `json:"requiresPlan"`
	Workflow     callWorkflow    `json:"workflow"`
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
 FROM job_calls j WHERE j.id=$1 AND NOT j.is_sample AND (EXISTS(SELECT 1 FROM job_applications own WHERE own.call_id=j.id AND own.profile_id=$2) OR (j.published AND j.closes_on >= (now() AT TIME ZONE 'Asia/Tehran')::date AND (j.visibility<>'invite' OR EXISTS(SELECT 1 FROM job_invitations inv WHERE inv.call_id=j.id AND inv.profile_id=$2)) AND (j.project_id IS NULL OR EXISTS(SELECT 1 FROM projects p JOIN profiles u ON u.id=p.profile_id WHERE p.id=j.project_id AND p.data->>'status'='active' AND castyar_effective_plan(u.plan,u.plan_expires_at)='gold'))))`, id, userID(r)).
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
	var applicationID *int64
	var createdAt *time.Time
	err = tx.QueryRow(r.Context(), `SELECT a.id,a.created_at
 FROM profiles p LEFT JOIN job_applications a ON a.profile_id=p.id AND a.call_id=$1
 WHERE p.id=$2`, id, userID(r)).Scan(&applicationID, &createdAt)
	if err != nil {
		a.failure(w, err)
		return
	}
	if applicationID != nil && createdAt != nil {
		j.Application = &jobApplication{ID: *applicationID, CreatedAt: *createdAt}
	}
	j.Workflow, err = a.readWorkflow(r.Context(), tx, id, userID(r))
	if err != nil {
		a.failure(w, err)
		return
	}
	j.RequiresPlan = !j.Workflow.CanSend
	j.Attendance = j.Workflow.Schema.Attendance
	if err = tx.Commit(r.Context()); err != nil {
		a.failure(w, err)
		return
	}
	if a.cache != nil {
		unique, e := a.cache.SetNX(r.Context(), "castyar:view:"+strconv.FormatInt(id, 10)+":"+strconv.FormatInt(userID(r), 10), "1", 24*time.Hour).Result()
		if e == nil && unique {
			if _, e = a.db.Exec(r.Context(), "UPDATE job_calls j SET views=views+1 WHERE id=$1 AND project_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM projects p WHERE p.id=j.project_id AND p.profile_id=$2)", id, userID(r)); e != nil {
				a.logger.Warn("record call view", "error", e)
			}
		}
	}
	writeJSON(w, http.StatusOK, j)
}
