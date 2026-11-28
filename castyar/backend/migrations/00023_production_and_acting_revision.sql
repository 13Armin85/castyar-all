-- +goose Up
-- Revise the existing groups in place; never remap or delete saved selections.
-- +goose StatementBegin
DO $$ BEGIN
 IF (SELECT count(*) FROM specialty_categories WHERE
  (id BETWEEN 10137 AND 10153 AND root_id=10136) OR
  (id BETWEEN 10155 AND 10166 AND root_id=10154))<>29 THEN
  RAISE EXCEPTION 'The existing production and acting categories are missing';
 END IF;
END $$;
-- +goose StatementEnd

UPDATE specialty_categories c SET name_fa=requested.name_fa,sort_order=requested.position,is_active=requested.active
FROM (VALUES
 (10137,'تهیه کننده',0,true),
 (10138,'سینمایی',0,true),
 (10139,'تلویزیونی',1,true),
 (10140,'تئاتر',2,true),
 (10141,'فیلم کوتاه',3,true),
 (10142,'پلتفرم',4,true),
 (10143,'رئالیتی شو',5,true),
 (10144,'سرمایه گذار',1,true),
 (10145,'شرکت‌های سرمایه‌گذار',2,false),
 (10146,'مدیر تولید',3,true),
 (10147,'مدیر مالی',0,true),
 (10148,'مدیر پخش و اجرا',1,true),
 (10149,'مدیر امور بین‌المللی',2,true),
 (10150,'مجری طراح',4,true),
 (10151,'دستیار و جانشین',5,true),
 (10152,'تدارکات',6,true),
 (10153,'حمل و نقل',7,true),
 (10155,'صدا پیشه',0,true),
 (10156,'بازیگر سینما',1,true),
 (10157,'بازیگر تئاتر',2,true),
 (10158,'بازیگر سریال',3,false),
 (10159,'مجری بازیگر',3,true),
 (10160,'بازیگر کودک',4,true),
 (10161,'بازیگر نوجوان',5,true),
 (10162,'بازیگر تبلیغاتی',6,true),
 (10163,'هنرور',7,true),
 (10164,'مدل',8,true),
 (10165,'پرفورمر',10,false),
 (10166,'بدلکار',11,false)
) AS requested(id,name_fa,position,active)
WHERE c.id=requested.id AND
 (c.name_fa,c.sort_order,c.is_active) IS DISTINCT FROM (requested.name_fa,requested.position,requested.active);

-- These are distinct roles: do not reuse the former company/performer/stunt IDs.
INSERT INTO specialty_categories(name_fa,name_en,slug,parent_id,root_id,sort_order)
SELECT requested.name_fa,requested.name_en,requested.slug,r.id,r.id,requested.position
FROM specialty_categories r CROSS JOIN (VALUES
 ('production','تهیه کننده و سرمایه گذار','Producer and Investor','producer-investor',2),
 ('acting','پرفورمر بدلکار','Performer and Stunt Performer','performer-stunt',9)
) AS requested(group_slug,name_fa,name_en,slug,position)
WHERE r.parent_id IS NULL AND r.slug=requested.group_slug AND r.group_key=requested.group_slug
 AND NOT EXISTS(SELECT 1 FROM specialty_categories c WHERE c.parent_id=r.id AND c.slug=requested.slug)
ON CONFLICT(parent_id,slug) WHERE parent_id IS NOT NULL DO NOTHING;

-- +goose Down
-- References prevent rollback from dropping either newly selected role.
DELETE FROM specialty_categories c USING specialty_categories r
WHERE c.parent_id=r.id AND r.parent_id IS NULL AND (
 (r.slug='production' AND c.slug='producer-investor') OR
 (r.slug='acting' AND c.slug='performer-stunt')
);
UPDATE specialty_categories c SET name_fa=original.name_fa,sort_order=original.position,is_active=true
FROM (VALUES
 (10137,'تهیه‌کننده',0),
 (10138,'تهیه‌کننده سینمایی',0),
 (10139,'تهیه‌کننده تلویزیونی',1),
 (10140,'تهیه‌کننده تئاتر',2),
 (10141,'تهیه‌کننده فیلم کوتاه',3),
 (10142,'تهیه‌کننده پلتفرم',4),
 (10143,'تهیه‌کننده رئالیتی شو',5),
 (10144,'سرمایه‌گذار',1),
 (10145,'شرکت‌های سرمایه‌گذار',2),
 (10146,'مدیر تولید',3),
 (10147,'مدیر مالی',0),
 (10148,'مدیر پخش داخلی',1),
 (10149,'مدیر پخش بین‌المللی',2),
 (10150,'مجری طرح',4),
 (10151,'دستیار و جانشین',5),
 (10152,'تدارکات',6),
 (10153,'حمل‌ونقل',7),
 (10155,'صداپیشه',0),
 (10156,'بازیگر سینما',1),
 (10157,'بازیگر تئاتر',2),
 (10158,'بازیگر سریال',3),
 (10159,'مجری بازیگر',4),
 (10160,'بازیگر کودک',5),
 (10161,'بازیگر نوجوان',6),
 (10162,'بازیگر تبلیغاتی',7),
 (10163,'هنرور',8),
 (10164,'مدل',9),
 (10165,'پرفورمر',10),
 (10166,'بدلکار',11)
) AS original(id,name_fa,position)
WHERE c.id=original.id AND
 (c.name_fa,c.sort_order,c.is_active) IS DISTINCT FROM (original.name_fa,original.position,true);
