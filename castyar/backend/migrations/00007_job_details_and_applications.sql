-- +goose Up
ALTER TABLE job_calls ADD COLUMN organizer varchar(240) NOT NULL DEFAULT '';
ALTER TABLE job_calls ADD COLUMN description text NOT NULL DEFAULT '';
ALTER TABLE job_calls ADD COLUMN requirements text NOT NULL DEFAULT '';

-- Only the supplied fictional fixtures receive illustrative copy.
UPDATE job_calls SET
 organizer='گروه هنری نمونه',
 description='این فراخوان نمونه برای «' || title || '» در شهر ' || city || ' است. اطلاعات و تصویر این فرصت برای نمایش امکانات کست‌یار درج شده‌اند و بیانگر یک پروژه یا پیشنهاد همکاری واقعی نیستند.',
 requirements='مشخصات، تخصص‌ها و نمونه‌کارهای مرتبط را در پروفایل خود تکمیل کنید. درخواست این فراخوان به صورت آزمایشی در حساب شما ثبت می‌شود و برای کارفرمایی ارسال نمی‌شود.'
WHERE source_key LIKE 'castyar-3-end:%' AND is_sample;

CREATE TABLE job_applications (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 call_id bigint NOT NULL REFERENCES job_calls(id) ON DELETE CASCADE,
 profile_id bigint NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(call_id,profile_id)
);
CREATE INDEX job_applications_profile_idx ON job_applications(profile_id,created_at DESC);

-- +goose Down
DROP TABLE job_applications;
ALTER TABLE job_calls DROP COLUMN requirements;
ALTER TABLE job_calls DROP COLUMN description;
ALTER TABLE job_calls DROP COLUMN organizer;
