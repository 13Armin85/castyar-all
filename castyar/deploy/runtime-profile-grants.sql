-- Billing is an operator operation, never a serving API database privilege.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.profiles FROM "__RUNTIME__";
GRANT INSERT (identity_user_id) ON TABLE public.profiles TO "__RUNTIME__";
GRANT UPDATE (version, updated_at, handle) ON TABLE public.profiles TO "__RUNTIME__";
DO $$ BEGIN
 IF to_regclass('public.site_content') IS NOT NULL THEN
  REVOKE INSERT, UPDATE, DELETE ON public.site_content FROM "__RUNTIME__";
 END IF;
 IF to_regclass('public.admin_roles') IS NOT NULL THEN
  REVOKE ALL ON public.admin_roles, public.admin_suspensions, public.admin_audit FROM "__RUNTIME__";
  GRANT SELECT ON public.admin_roles, public.admin_suspensions, public.admin_audit TO "__RUNTIME__";
  GRANT EXECUTE ON FUNCTION public.castyar_admin_apply(bigint,text,bigint,text,jsonb,text,bigint) TO "__RUNTIME__";
 END IF;
END $$;
