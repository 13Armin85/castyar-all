-- Billing is an operator operation, never a serving API database privilege.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.profiles FROM "__RUNTIME__";
GRANT INSERT (identity_user_id) ON TABLE public.profiles TO "__RUNTIME__";
GRANT UPDATE (version, updated_at, handle) ON TABLE public.profiles TO "__RUNTIME__";
DO $$ BEGIN
 IF to_regclass('public.site_content') IS NOT NULL THEN
  REVOKE INSERT, UPDATE, DELETE ON public.site_content FROM "__RUNTIME__";
 END IF;
END $$;
