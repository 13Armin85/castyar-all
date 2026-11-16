-- +goose Up
CREATE TABLE projects (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 profile_id bigint NOT NULL REFERENCES profiles(id),
 data jsonb NOT NULL,
 version bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX projects_owner_idx ON projects(profile_id,id DESC);
ALTER TABLE job_calls ADD COLUMN project_id bigint REFERENCES projects(id);
ALTER TABLE job_calls ADD COLUMN casting_role text NOT NULL DEFAULT '';
ALTER TABLE job_calls ADD COLUMN casting_config jsonb NOT NULL DEFAULT '{}';
ALTER TABLE job_calls ADD COLUMN visibility text NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','link','invite'));
ALTER TABLE job_calls ADD COLUMN version bigint NOT NULL DEFAULT 1;
ALTER TABLE job_calls ADD COLUMN views bigint NOT NULL DEFAULT 0;
CREATE INDEX job_calls_project_idx ON job_calls(project_id,id DESC);
ALTER TABLE job_applications ADD COLUMN review_status text NOT NULL DEFAULT 'new' CHECK(review_status IN ('new','review','pending','short','rejected','accepted'));
ALTER TABLE job_applications ADD COLUMN rating integer NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5);
ALTER TABLE job_applications ADD COLUMN internal_note text NOT NULL DEFAULT '';
ALTER TABLE job_applications DROP CONSTRAINT job_applications_status_check;
ALTER TABLE job_applications ADD CONSTRAINT job_applications_status_check CHECK(status IN ('pending','revision','accepted','payment','paid','rejected'));
CREATE TABLE application_requests (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 application_id bigint NOT NULL REFERENCES job_applications(id),
 request_type text NOT NULL,
 message text NOT NULL,
 field_key text NOT NULL DEFAULT '',
 deadline timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz
);
CREATE INDEX application_requests_parent_idx ON application_requests(application_id,id);
ALTER TABLE notifications ADD COLUMN description text NOT NULL DEFAULT '';
ALTER TABLE notifications ADD COLUMN icon text NOT NULL DEFAULT 'bell';
ALTER TABLE notifications ADD COLUMN tone text NOT NULL DEFAULT 'accent';
ALTER TABLE notifications ADD COLUMN href text NOT NULL DEFAULT '/history';
ALTER TABLE notifications ADD COLUMN event_key text;
CREATE UNIQUE INDEX notifications_dedup_idx ON notifications(profile_id,event_key) WHERE event_key IS NOT NULL;
CREATE INDEX notifications_unread_idx ON notifications(profile_id,id DESC) WHERE unread;

-- Notifications are written in the same transaction as their source event.
-- +goose StatementBegin
CREATE FUNCTION castyar_notify(p bigint,t text,d text,i text,h text,k text) RETURNS void LANGUAGE sql AS $$
 INSERT INTO notifications(profile_id,title,description,icon,href,event_key) VALUES(p,t,d,i,h,k)
 ON CONFLICT(profile_id,event_key) WHERE event_key IS NOT NULL DO NOTHING
$$;
CREATE FUNCTION castyar_event_notification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM castyar_notify(NEW.profile_id,NEW.title,NEW.description,NEW.icon,'/history','account:'||NEW.id);
 RETURN NEW;
END $$;
CREATE TRIGGER account_event_notification AFTER INSERT ON account_events FOR EACH ROW EXECUTE FUNCTION castyar_event_notification();
CREATE FUNCTION castyar_specialty_notification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='submitted' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.review_status IS DISTINCT FROM NEW.review_status) THEN
  PERFORM castyar_notify(NEW.profile_id,'وضعیت تخصص',CASE NEW.review_status WHEN 'active' THEN 'تخصص شما تأیید شد.' WHEN 'revision' THEN 'تخصص شما نیاز به اصلاح دارد.' ELSE 'تخصص شما برای بررسی ثبت شد.' END,'sparkles','/skills',NULL);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER specialty_notification AFTER INSERT OR UPDATE ON specialties FOR EACH ROW EXECUTE FUNCTION castyar_specialty_notification();
CREATE FUNCTION castyar_group_notification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status THEN
  PERFORM castyar_notify(NEW.profile_id,'وضعیت گروه هنری',NEW.name||'؛ وضعیت: '||NEW.status,'users-round','/groups',NULL);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER group_notification AFTER UPDATE ON art_groups FOR EACH ROW EXECUTE FUNCTION castyar_group_notification();
CREATE FUNCTION castyar_application_notification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id bigint; call_title text; automatic text;
BEGIN
 SELECT p.profile_id,j.title,COALESCE(j.casting_config->>'autoMsg','') INTO owner_id,call_title,automatic FROM job_calls j LEFT JOIN projects p ON p.id=j.project_id WHERE j.id=NEW.call_id;
 IF TG_OP='INSERT' OR NEW.payload IS DISTINCT FROM OLD.payload OR (OLD.status='revision' AND NEW.status='pending') THEN
  PERFORM castyar_notify(NEW.profile_id,'درخواست شما دریافت شد',call_title||CASE WHEN automatic<>'' THEN '؛ '||automatic ELSE '' END,'send','/my-jobs','application:'||NEW.id||':'||NEW.version);
  IF owner_id IS NOT NULL THEN
   PERFORM castyar_notify(owner_id,'درخواست جدید برای فراخوان',call_title,'inbox','/calls/'||NEW.call_id||'?app='||NEW.id,'received:'||NEW.id||':'||NEW.version);
  END IF;
 ELSIF NEW.review_status IS DISTINCT FROM OLD.review_status THEN
  PERFORM castyar_notify(NEW.profile_id,'وضعیت درخواست تغییر کرد',call_title||'؛ '||CASE NEW.review_status WHEN 'accepted' THEN 'پذیرفته شدید' WHEN 'rejected' THEN 'درخواست رد شد' WHEN 'short' THEN 'به لیست کوتاه اضافه شدید' WHEN 'pending' THEN 'منتظر تکمیل مدارک' ELSE 'در حال بررسی' END,'clipboard-check','/my-jobs',NULL);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER application_notification AFTER INSERT OR UPDATE ON job_applications FOR EACH ROW EXECUTE FUNCTION castyar_application_notification();
CREATE FUNCTION castyar_invitation_notification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM castyar_notify(NEW.profile_id,'دعوت به فراخوان',(SELECT title FROM job_calls WHERE id=NEW.call_id),'mail','/my-jobs','invite:'||NEW.call_id);
 RETURN NEW;
END $$;
CREATE TRIGGER invitation_notification AFTER INSERT ON job_invitations FOR EACH ROW EXECUTE FUNCTION castyar_invitation_notification();
-- +goose StatementEnd

-- +goose Down
DROP TRIGGER invitation_notification ON job_invitations;
DROP TRIGGER application_notification ON job_applications;
DROP TRIGGER group_notification ON art_groups;
DROP TRIGGER specialty_notification ON specialties;
DROP TRIGGER account_event_notification ON account_events;
DROP FUNCTION castyar_invitation_notification(),castyar_application_notification(),castyar_group_notification(),castyar_specialty_notification(),castyar_event_notification();
DROP FUNCTION castyar_notify(bigint,text,text,text,text,text);
DROP INDEX notifications_dedup_idx,notifications_unread_idx;
ALTER TABLE notifications DROP COLUMN description,DROP COLUMN icon,DROP COLUMN tone,DROP COLUMN href,DROP COLUMN event_key;
DROP TABLE application_requests;
ALTER TABLE job_applications DROP COLUMN review_status,DROP COLUMN rating,DROP COLUMN internal_note;
ALTER TABLE job_calls DROP COLUMN project_id,DROP COLUMN casting_role,DROP COLUMN casting_config,DROP COLUMN visibility,DROP COLUMN version,DROP COLUMN views;
DROP TABLE projects;
