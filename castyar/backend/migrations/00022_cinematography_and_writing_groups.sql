-- +goose Up
-- Add two peer groups using generated identities; existing selections stay intact.
-- +goose StatementBegin
DO $$
DECLARE item record; parent bigint; root bigint;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('گروه تصویربرداری','Cinematography','cinematography',0),
  ('گروه نویسندگی','Writing','writing',1)
 ) AS requested(name_fa,name_en,slug,position) LOOP
  INSERT INTO specialty_categories(name_fa,name_en,slug,root_id,sort_order,group_key)
  SELECT item.name_fa,item.name_en,item.slug,0,
   COALESCE((SELECT max(sort_order) FROM specialty_categories WHERE parent_id IS NULL),-1)+1,item.slug
  WHERE NOT EXISTS(SELECT 1 FROM specialty_categories WHERE parent_id IS NULL AND slug=item.slug)
  ON CONFLICT(slug) WHERE parent_id IS NULL DO NOTHING;
 END LOOP;

 FOR item IN SELECT * FROM (VALUES
  ('cinematography','مدیر فیلم برداری','Director of Photography','director-of-photography',0),
  ('cinematography','اپراتور دوربین','Camera Operator','camera-operator',1),
  ('cinematography','فکوس پولر','Focus Puller','focus-puller',2),
  ('cinematography','مدیر نورپردازی','Gaffer','gaffer',3),
  ('cinematography','کی گریپ','Key Grip','key-grip',4),
  ('cinematography','دالی گریپ','Dolly Grip','dolly-grip',5),
  ('cinematography','گریپ','Grip','grip',6),
  ('writing','فیلم نامه نویس','Screenwriter','screenwriter',0),
  ('writing','نمایشنامه نویس','Playwright','playwright',1),
  ('writing','نویسنده تیزر تبلیغاتی و سوشال مدیا','Advertising and Social Media Writer','advertising-social-media-writer',2),
  ('writing','بازنویس و ادیت','Rewriter and Editor','rewriter-editor',3),
  ('writing','دیالوگ نویس','Dialogue Writer','dialogue-writer',4),
  ('writing','طراح اولیه پژوهشگر','Concept Developer and Researcher','concept-researcher',5)
 ) AS requested(group_slug,name_fa,name_en,slug,position) LOOP
  SELECT id INTO STRICT root FROM specialty_categories
   WHERE parent_id IS NULL AND slug=item.group_slug AND group_key=item.group_slug;
  INSERT INTO specialty_categories(name_fa,name_en,slug,parent_id,root_id,sort_order)
  SELECT item.name_fa,item.name_en,item.slug,root,root,item.position
  WHERE NOT EXISTS(SELECT 1 FROM specialty_categories WHERE parent_id=root AND slug=item.slug)
  ON CONFLICT(parent_id,slug) WHERE parent_id IS NOT NULL DO NOTHING;
 END LOOP;

 SELECT c.id,c.root_id INTO STRICT parent,root FROM specialty_categories c
 JOIN specialty_categories r ON r.id=c.parent_id
 WHERE r.parent_id IS NULL AND r.slug='cinematography' AND r.group_key='cinematography' AND c.slug='gaffer';
 INSERT INTO specialty_categories(name_fa,name_en,slug,parent_id,root_id,sort_order)
 SELECT requested.name_fa,requested.name_en,requested.slug,parent,root,requested.position
 FROM (VALUES
  ('دستیار اول نور','First Lighting Assistant','first-lighting-assistant',0),
  ('دستیار فنی نور','Technical Lighting Assistant','technical-lighting-assistant',1)
 ) AS requested(name_fa,name_en,slug,position)
 WHERE NOT EXISTS(SELECT 1 FROM specialty_categories WHERE parent_id=parent AND slug=requested.slug)
 ON CONFLICT(parent_id,slug) WHERE parent_id IS NOT NULL DO NOTHING;
END $$;
-- +goose StatementEnd

-- +goose Down
-- FK constraints prevent rollback from discarding saved user choices.
DELETE FROM specialty_categories c USING specialty_categories p,specialty_categories r
WHERE c.parent_id=p.id AND p.parent_id=r.id AND r.parent_id IS NULL
 AND r.slug='cinematography' AND p.slug='gaffer'
 AND c.slug IN('first-lighting-assistant','technical-lighting-assistant');
DELETE FROM specialty_categories c USING specialty_categories r
WHERE c.parent_id=r.id AND r.parent_id IS NULL AND (
 (r.slug='cinematography' AND c.slug IN('director-of-photography','camera-operator','focus-puller','gaffer','key-grip','dolly-grip','grip')) OR
 (r.slug='writing' AND c.slug IN('screenwriter','playwright','advertising-social-media-writer','rewriter-editor','dialogue-writer','concept-researcher'))
);
DELETE FROM specialty_categories WHERE parent_id IS NULL AND slug IN('cinematography','writing');
