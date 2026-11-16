package httpapi

import (
	"fmt"
	"net/http"
	"strconv"
	"time"
)

type notification struct {
	ID          int64     `json:"id"`
	Title       string    `json:"t"`
	Unread      bool      `json:"u"`
	CreatedAt   time.Time `json:"createdAt"`
	Description string    `json:"s"`
	Icon        string    `json:"i"`
	Tone        string    `json:"tone"`
	Href        string    `json:"href"`
}

func (a *Application) notificationInbox(w http.ResponseWriter, r *http.Request) {
	owner := userID(r)
	_, err := a.db.Exec(r.Context(), `SELECT castyar_notify(id,CASE WHEN plan_expires_at<=now() THEN 'اعتبار پلن پایان یافت' ELSE 'یادآوری تمدید پلن' END,'برای ادامه استفاده از امکانات، پلن خود را تمدید کنید.','crown','/plans','expiry:'||plan_expires_at::text||CASE WHEN plan_expires_at<=now() THEN ':expired' ELSE ':soon' END) FROM profiles WHERE id=$1 AND plan<>'free' AND plan_expires_at<=now()+interval '3 days'`, owner)
	if err != nil {
		a.failure(w, err)
		return
	}
	before := int64(9223372036854775807)
	if value := r.URL.Query().Get("before"); value != "" {
		n, e := strconv.ParseInt(value, 10, 64)
		if e != nil || n < 1 {
			apiError(w, 422, "شناسه صفحه معتبر نیست")
			return
		}
		before = n
	}
	rows, err := a.db.Query(r.Context(), "SELECT id,title,unread,created_at,description,icon,tone,href FROM notifications WHERE profile_id=$1 AND id<$2 ORDER BY id DESC LIMIT 51", owner, before)
	if err != nil {
		a.failure(w, err)
		return
	}
	items := []notification{}
	for rows.Next() {
		var n notification
		if err = rows.Scan(&n.ID, &n.Title, &n.Unread, &n.CreatedAt, &n.Description, &n.Icon, &n.Tone, &n.Href); err != nil {
			rows.Close()
			a.failure(w, err)
			return
		}
		items = append(items, n)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		a.failure(w, err)
		return
	}
	var unread int
	if err = a.db.QueryRow(r.Context(), "SELECT count(*) FROM notifications WHERE profile_id=$1 AND unread", owner).Scan(&unread); err != nil {
		a.failure(w, err)
		return
	}
	next := ""
	if len(items) > 50 {
		items = items[:50]
		next = fmt.Sprint(items[len(items)-1].ID)
	}
	writeJSON(w, 200, map[string]any{"items": items, "unread": unread, "next": next})
}
