-- +goose Up
CREATE TABLE admin_roles (
 profile_id bigint PRIMARY KEY REFERENCES profiles(id),
 role text NOT NULL CHECK(role IN ('owner','users','moderator','editor','support'))
);
CREATE TABLE admin_suspensions (
 profile_id bigint PRIMARY KEY REFERENCES profiles(id),
 suspended_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id bigint NOT NULL REFERENCES profiles(id),
 section text NOT NULL,
 target_id bigint NOT NULL,
 action text NOT NULL,
 reason varchar(500) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

-- +goose StatementBegin
CREATE FUNCTION castyar_admin_apply(actor bigint, section text, target bigint, action text, value jsonb, reason text, expected bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_role text; target_role text; changed bigint; requested text; parent bigint; parent_root bigint;
        offer_index integer; offer_path text[];
BEGIN
 -- Serialize grants, revocations and writes so a concurrent revocation cannot
 -- leave an already-authorized administrative write behind it.
 PERFORM pg_advisory_xact_lock(1742294201);
 SELECT r.role INTO actor_role FROM admin_roles r
 JOIN profiles p ON p.id=r.profile_id JOIN central_identity_links l ON l.local_identity_id=p.identity_user_id
 WHERE r.profile_id=actor AND p.owner_profile_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM admin_suspensions s WHERE s.profile_id=actor);
 IF actor_role IS NULL OR NOT (
  actor_role='owner'
  OR (actor_role='users' AND section='users' AND action IN ('plan','suspend','restore'))
  OR (actor_role IN ('moderator','users') AND section='profiles' AND action='hide')
  OR (actor_role='moderator' AND section IN ('specialties','groups','projects','calls','applications'))
  OR (actor_role='editor' AND section IN ('content','categories','registrations'))
  OR (actor_role='support' AND section='support')
 ) THEN RAISE EXCEPTION 'Administrative permission required' USING ERRCODE='42501'; END IF;
 IF length(btrim(reason)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Reason required' USING ERRCODE='22023'; END IF;
 requested:=value->>'status';

 CASE section || ':' || action
 WHEN 'users:role' THEN
  IF target=actor OR NOT EXISTS(SELECT 1 FROM profiles p JOIN central_identity_links l ON l.local_identity_id=p.identity_user_id
   WHERE p.id=target AND p.owner_profile_id IS NULL AND NOT EXISTS(SELECT 1 FROM admin_suspensions s WHERE s.profile_id=target))
  THEN RAISE EXCEPTION 'Target must be a different active login account' USING ERRCODE='22023'; END IF;
  SELECT r.role INTO target_role FROM admin_roles r WHERE r.profile_id=target;
  IF COALESCE(target_role,'none') IS DISTINCT FROM value->>'previousRole' THEN
   RAISE EXCEPTION 'Role changed' USING ERRCODE='40001';
  END IF;
  IF requested='none' THEN DELETE FROM admin_roles WHERE profile_id=target;
  ELSE INSERT INTO admin_roles(profile_id,role) VALUES(target,requested)
   ON CONFLICT(profile_id) DO UPDATE SET role=EXCLUDED.role;
  END IF;
  changed:=target;
 WHEN 'users:suspend' THEN
  IF target=actor OR EXISTS(SELECT 1 FROM admin_roles WHERE profile_id=target) THEN
   RAISE EXCEPTION 'Administrator cannot be suspended' USING ERRCODE='42501';
  END IF;
  INSERT INTO admin_suspensions(profile_id) SELECT id FROM profiles WHERE id=target AND owner_profile_id IS NULL
   ON CONFLICT DO NOTHING RETURNING profile_id INTO changed;
  IF changed IS NOT NULL THEN
   DELETE FROM central_browser_sessions s USING central_identity_links l,profiles p
    WHERE p.id=target AND l.local_identity_id=p.identity_user_id AND s.central_user_id=l.central_user_id;
  END IF;
 WHEN 'users:restore' THEN
  DELETE FROM admin_suspensions WHERE profile_id=target RETURNING profile_id INTO changed;
 WHEN 'users:plan' THEN
  IF actor_role<>'owner' AND EXISTS(SELECT 1 FROM admin_roles WHERE profile_id=target) THEN
   RAISE EXCEPTION 'Owner required for admin accounts' USING ERRCODE='42501';
  END IF;
  IF requested NOT IN ('free','silver','gold') OR (requested<>'free' AND (value->>'days')::integer NOT BETWEEN 1 AND 3650) THEN
   RAISE EXCEPTION 'Invalid plan' USING ERRCODE='22023';
  END IF;
  UPDATE profiles SET plan=requested, plan_expires_at=CASE WHEN requested='free' THEN NULL
    ELSE now()+make_interval(days=>(value->>'days')::integer) END,
   version=version+1,updated_at=now() WHERE id=target AND owner_profile_id IS NULL AND version=expected RETURNING id INTO changed;
 WHEN 'profiles:hide' THEN
  UPDATE site_publication SET profile_visible=false,group_visible=false,version=version+1,updated_at=now()
   WHERE profile_id=target AND version=expected RETURNING profile_id INTO changed;
 WHEN 'specialties:review' THEN
  UPDATE specialties SET review_status=requested,version=version+1,updated_at=now()
   WHERE id=target AND status='submitted' AND version=expected RETURNING id INTO changed;
 WHEN 'groups:review' THEN
  UPDATE art_groups SET status=requested,version=version+1,updated_at=now()
   WHERE profile_id=target AND version=expected RETURNING profile_id INTO changed;
 WHEN 'projects:archive' THEN
  UPDATE projects SET data=jsonb_set(data,'{status}','"archived"'),version=version+1,updated_at=now()
   WHERE id=target AND version=expected RETURNING id INTO changed;
 WHEN 'calls:close' THEN
  UPDATE job_calls SET published=false,casting_config=jsonb_set(casting_config,'{status}','"closed"'),
   version=version+1,updated_at=now() WHERE id=target AND version=expected RETURNING id INTO changed;
 WHEN 'applications:review' THEN
  UPDATE job_applications SET review_status=requested,
   status=CASE WHEN requested='rejected' THEN 'rejected' WHEN requested='accepted' THEN 'accepted'
    WHEN status IN ('rejected','accepted') THEN 'pending' ELSE status END
   WHERE id=target AND status NOT IN ('paid','payment') AND review_status=value->>'previousStatus' RETURNING id INTO changed;
 WHEN 'content:save' THEN
  IF target=0 THEN
   INSERT INTO site_content(kind,slug,title,summary,image,data,published,starts_at,capacity,price_toman)
   VALUES(value->>'kind',value->>'slug',value->>'title',value->>'summary',value->>'image',value->'data',
    (value->>'published')::boolean,(value->>'startsAt')::timestamptz,(value->>'capacity')::int,(value->>'price')::bigint)
   RETURNING id INTO changed;
  ELSE
   UPDATE site_content SET title=value->>'title',summary=value->>'summary',image=value->>'image',data=site_content.data||(value->'data'),
    published=(value->>'published')::boolean,starts_at=(value->>'startsAt')::timestamptz,
    capacity=(value->>'capacity')::int,price_toman=(value->>'price')::bigint,version=version+1,updated_at=now()
    WHERE id=target AND version=expected AND kind IN ('article','workshop','testimonial') AND NOT is_example RETURNING id INTO changed;
  END IF;
 WHEN 'categories:save' THEN
  IF target=0 THEN
   parent:=(value->>'parentId')::bigint;
   SELECT root_id INTO STRICT parent_root FROM specialty_categories WHERE id=parent;
   INSERT INTO specialty_categories(name_fa,name_en,slug,parent_id,root_id,sort_order,is_active)
   VALUES(value->>'name',value->>'nameEn',value->>'slug',parent,parent_root,(value->>'order')::int,(value->>'active')::boolean)
   RETURNING id INTO changed;
  ELSE
   UPDATE specialty_categories SET name_fa=value->>'name',name_en=value->>'nameEn',
    sort_order=(value->>'order')::int,is_active=(value->>'active')::boolean,
    needs_confirmation=CASE WHEN (value->>'active')::boolean THEN false ELSE needs_confirmation END
    WHERE id=target AND version=expected RETURNING id INTO changed;
  END IF;
 WHEN 'registrations:cancel' THEN
  UPDATE site_registrations SET status='cancelled' WHERE id=target AND status=value->>'previousStatus'
   RETURNING id INTO changed;
 WHEN 'support:review' THEN
  UPDATE site_support_messages SET status=requested WHERE id=target AND status=value->>'previousStatus' RETURNING id INTO changed;
 WHEN 'offers:pricing' THEN
  IF target NOT IN (2,3) OR (value->>'price')::bigint NOT BETWEEN 1 AND 1000000000
   OR (value->>'oldPrice')::bigint NOT BETWEEN 0 AND 1000000000 THEN
   RAISE EXCEPTION 'Invalid offer' USING ERRCODE='22023';
  END IF;
  SELECT (offer.ordinality-1)::integer INTO STRICT offer_index
  FROM site_settings s CROSS JOIN LATERAL jsonb_array_elements(s.data->'PLAN_DATA') WITH ORDINALITY AS offer(item,ordinality)
  WHERE s.key='public_design' AND offer.item->>'key'=CASE target WHEN 2 THEN 'silver' ELSE 'gold' END;
  offer_path:=ARRAY['PLAN_DATA',offer_index::text];
  UPDATE site_settings SET data=jsonb_set(data,offer_path,(data#>offer_path)||
   jsonb_build_object('price',(value->>'price')::bigint,'old',(value->>'oldPrice')::bigint)),updated_at=now()
   WHERE key='public_design' AND (data#>>array_append(offer_path,'price'))::bigint=(value->>'previousPrice')::bigint
    AND COALESCE((data#>>array_append(offer_path,'old'))::bigint,0)=(value->>'previousOldPrice')::bigint
   RETURNING target INTO changed;
 WHEN 'settings:links' THEN
  IF NOT EXISTS(SELECT 1 FROM site_content WHERE kind='config' AND slug='main') AND expected=0 THEN
   INSERT INTO site_content(kind,slug,title,data,published)
   VALUES('config','main','Public settings',value->'links',true) RETURNING id INTO changed;
  ELSE
   UPDATE site_content SET data=site_content.data||(value->'links'),version=version+1,updated_at=now()
    WHERE kind='config' AND slug='main' AND NOT is_example AND version=expected RETURNING id INTO changed;
  END IF;
 ELSE RAISE EXCEPTION 'Unknown action' USING ERRCODE='22023';
 END CASE;
 IF changed IS NULL THEN RAISE EXCEPTION 'Record missing or changed' USING ERRCODE='40001'; END IF;
 INSERT INTO admin_audit(actor_id,section,target_id,action,reason)
 VALUES(actor,section,changed,action||COALESCE(':'||requested,''),btrim(reason));
 RETURN changed;
END
$$;
REVOKE ALL ON FUNCTION castyar_admin_apply(bigint,text,bigint,text,jsonb,text,bigint) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='castyar_runtime') THEN
  REVOKE ALL ON admin_roles,admin_suspensions,admin_audit FROM castyar_runtime;
  GRANT SELECT ON admin_roles,admin_suspensions,admin_audit TO castyar_runtime;
  GRANT EXECUTE ON FUNCTION castyar_admin_apply(bigint,text,bigint,text,jsonb,text,bigint) TO castyar_runtime;
 END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION castyar_admin_apply(bigint,text,bigint,text,jsonb,text,bigint);
DROP TABLE admin_audit,admin_suspensions,admin_roles;
