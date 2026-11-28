-- +goose Up
-- Extend the existing directing root without changing any saved category IDs.
-- +goose StatementBegin
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM specialty_categories WHERE parent_id IS NULL AND slug='directing' AND group_key='directing') THEN
  RAISE EXCEPTION 'The directing category root is missing';
 END IF;
END $$;
-- +goose StatementEnd

INSERT INTO specialty_categories(name_fa,name_en,slug,parent_id,root_id,sort_order)
SELECT requested.name_fa,requested.name_en,requested.slug,root.id,root.id,
 COALESCE((SELECT max(c.sort_order) FROM specialty_categories c WHERE c.parent_id=root.id),-1)+requested.position
FROM specialty_categories root
CROSS JOIN (VALUES
 ('عکاس پشت صحنه','Behind-the-scenes Photographer','behind-the-scenes-photographer',1),
 ('بازیگردان','Acting Coach','acting-coach',2)
) AS requested(name_fa,name_en,slug,position)
WHERE root.parent_id IS NULL AND root.slug='directing' AND root.group_key='directing'
 AND NOT EXISTS(SELECT 1 FROM specialty_categories c WHERE c.parent_id=root.id AND c.slug=requested.slug)
ON CONFLICT(parent_id,slug) WHERE parent_id IS NOT NULL DO NOTHING;

-- +goose Down
-- Foreign keys refuse rollback if a user has selected either role, or if a
-- category has gained children; saved choices cannot be silently discarded.
DELETE FROM specialty_categories child USING specialty_categories root
WHERE child.parent_id=root.id AND root.parent_id IS NULL AND root.slug='directing'
 AND root.group_key='directing'
 AND child.slug IN('behind-the-scenes-photographer','acting-coach');
