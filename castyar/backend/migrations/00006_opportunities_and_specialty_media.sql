-- +goose Up
-- New prototype features are additive. Existing profiles and specialties stay intact.
CREATE TABLE job_calls (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 source_key text UNIQUE,
 title varchar(240) NOT NULL,
 group_key varchar(100) NOT NULL,
 call_type text NOT NULL CHECK(call_type IN ('job','invitation','competition','experience')),
 city varchar(200) NOT NULL,
 gender text NOT NULL CHECK(gender IN ('any','male','female')),
 experience text NOT NULL CHECK(experience IN ('beginner','experienced')),
 image_path text NOT NULL,
 closes_on date NOT NULL,
 is_sample boolean NOT NULL DEFAULT false,
 published boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE job_call_age_groups (
 call_id bigint NOT NULL REFERENCES job_calls(id) ON DELETE CASCADE,
 age_group text NOT NULL CHECK(age_group IN ('child','teen','young','middle','senior')),
 PRIMARY KEY(call_id,age_group)
);
CREATE INDEX job_calls_discovery_idx ON job_calls(published,closes_on,group_key,city,id);
ALTER TABLE specialties ADD COLUMN review_status text NOT NULL DEFAULT 'review' CHECK(review_status IN ('review','active','revision'));
ALTER TABLE specialty_media ADD COLUMN project_title varchar(80) NOT NULL DEFAULT '';
-- The ZIP contains illustrative calls. They are explicitly marked as samples in the UI.
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:1','بازیگر نقش اصلی مرد برای فیلم کوتاه','acting','job','تهران','male','experienced','/images/jobs/call-02.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+19,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:1';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:2','جذب بازیگر کودک ۳ ساله','acting','job','تهران','any','beginner','/images/jobs/call-01.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+2,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'child' FROM job_calls WHERE source_key='castyar-3-end:2';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:3','بازیگر نقش اصلی مرد (اصفهان)','acting','job','اصفهان','male','experienced','/images/jobs/call-30.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+59,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:3';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:4','تماشاچی برای فصل سوم مسابقه گل یا پوچ سال 1406','acting','invitation','تهران','any','beginner','/images/jobs/call-03.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+0,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:4';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:4';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:5','دعوت به تست بازیگری بانوان','acting','invitation','شیراز','female','beginner','/images/jobs/call-04.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+13,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:5';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:6','بازیگر نوجوان برای نمایش مدرسه','acting','job','اصفهان','male','beginner','/images/jobs/call-05.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+6,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'teen' FROM job_calls WHERE source_key='castyar-3-end:6';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:7','نقش پدربزرگ در یک فیلم داستانی','acting','job','رشت','male','experienced','/images/jobs/call-06.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+0,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'senior' FROM job_calls WHERE source_key='castyar-3-end:7';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:8','بازیگر دختر برای فیلم کودک','acting','job','مشهد','female','beginner','/images/jobs/call-07.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+29,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'child' FROM job_calls WHERE source_key='castyar-3-end:8';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:9','کسب تجربه در تمرین‌های تئاتر','acting','experience','تهران','male','beginner','/images/jobs/call-08.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+9,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:9';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:10','بازیگر زن برای نقش مکمل سریال','acting','job','تهران','female','experienced','/images/jobs/call-09.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+24,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:10';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:11','بازیگر مرد برای نقش اصلی سریال','acting','job','تهران','male','experienced','/images/jobs/call-10.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+2,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:11';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:12','مسابقه مونولوگ نوجوانان','acting','competition','شیراز','female','beginner','/images/jobs/call-11.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+44,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'teen' FROM job_calls WHERE source_key='castyar-3-end:12';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:13','بازیگر زن مسن برای فیلم کوتاه','acting','job','اصفهان','female','experienced','/images/jobs/call-12.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+0,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'senior' FROM job_calls WHERE source_key='castyar-3-end:13';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:14','مسابقه مونولوگ بازیگران جوان','acting','competition','تهران','male','beginner','/images/jobs/call-13.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+11,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:14';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:15','دعوت از هنروران برای پروژه سینمایی','acting','invitation','مشهد','any','beginner','/images/jobs/call-14.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+19,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:15';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:15';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:16','جذب کودک ۷ تا ۹ سال برای نمایش','acting','job','رشت','male','beginner','/images/jobs/call-15.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+59,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'child' FROM job_calls WHERE source_key='castyar-3-end:16';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:17','مجری مرد برای برنامه استودیویی','acting','job','تهران','male','experienced','/images/jobs/call-16.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+0,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:17';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:17';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:18','همکاری در فیلم کوتاه دانشجویی','acting','experience','تهران','any','beginner','/images/jobs/call-30.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+6,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:18';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:19','بازیگر مرد میانسال برای تئاتر','acting','job','شیراز','male','experienced','/images/jobs/call-31.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+29,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:19';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:20','دعوت به کارگاه اجرای مقابل دوربین','acting','invitation','تهران','male','beginner','/images/jobs/call-10.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+14,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:20';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:21','بازیگر زن برای فیلم کوتاه مستقل','acting','experience','رشت','female','beginner','/images/jobs/call-32.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+2,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:21';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:22','مسابقه اجرای صحنه برای بزرگسالان','acting','competition','مشهد','any','experienced','/images/jobs/call-08.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+13,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:22';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'senior' FROM job_calls WHERE source_key='castyar-3-end:22';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:23','نویسنده فیلمنامه برای فیلم کوتاه','writing','job','تهران','any','experienced','/images/jobs/call-17.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+19,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:23';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:23';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:24','مسابقه داستان و فیلمنامه کوتاه','writing','competition','اصفهان','any','beginner','/images/jobs/call-18.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+0,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:24';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:24';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'senior' FROM job_calls WHERE source_key='castyar-3-end:24';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:25','کسب تجربه در اتاق نویسندگان','writing','experience','شیراز','any','beginner','/images/jobs/call-19.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+29,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:25';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:26','دستیار کارگردان برای پروژه مستقل','directing','job','تهران','any','experienced','/images/jobs/call-20.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+9,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:26';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:26';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:27','همکاری با گروه تولید فیلم کوتاه','production','experience','اصفهان','any','beginner','/images/jobs/call-21.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+13,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:27';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:28','فیلمبردار برای پروژه داستانی','image','job','رشت','any','experienced','/images/jobs/call-22.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+2,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:28';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:28';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:29','تدوینگر برای مجموعه مستند','editing','job','تهران','any','experienced','/images/jobs/call-23.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+59,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:29';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:29';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:30','صدابردار برای فیلم کوتاه','sound','job','مشهد','any','experienced','/images/jobs/call-24.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+6,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:30';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:30';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:31','دعوت از هنرمندان جلوه‌های بصری','vfx','invitation','تهران','any','experienced','/images/jobs/call-25.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+0,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:31';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:31';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:32','طراح لباس برای اجرای تئاتر','costume','job','شیراز','any','experienced','/images/jobs/call-26.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+19,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:32';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:32';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:33','مسابقه آهنگسازی فیلم کوتاه','music','competition','تهران','any','beginner','/images/jobs/call-27.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+29,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:33';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:33';
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'senior' FROM job_calls WHERE source_key='castyar-3-end:33';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:34','کسب تجربه در گروه گریم','makeup','experience','اصفهان','any','beginner','/images/jobs/call-28.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+2,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'young' FROM job_calls WHERE source_key='castyar-3-end:34';
INSERT INTO job_calls(source_key,title,group_key,call_type,city,gender,experience,image_path,closes_on,is_sample,published) VALUES('castyar-3-end:35','مدیر برنامه برای گروه هنری','talent_agent','job','تهران','any','experienced','/images/jobs/call-29.webp',(now() AT TIME ZONE 'Asia/Tehran')::date+14,true,true);
INSERT INTO job_call_age_groups(call_id,age_group) SELECT id,'middle' FROM job_calls WHERE source_key='castyar-3-end:35';
-- +goose Down
ALTER TABLE specialty_media DROP COLUMN project_title;
ALTER TABLE specialties DROP COLUMN review_status;
DROP TABLE job_call_age_groups;
DROP TABLE job_calls;
