CREATE OR REPLACE FUNCTION private.is_member(_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.is_active_session() AND EXISTS (
    SELECT 1 FROM public.memberships
    WHERE org_id = _org AND user_id = auth.uid() AND approved
  );
$function$;

CREATE OR REPLACE FUNCTION private.has_org_role(_org uuid, _roles public.org_role[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.is_active_session() AND EXISTS (
    SELECT 1 FROM public.memberships
    WHERE org_id = _org AND user_id = auth.uid()
      AND approved AND role = ANY(_roles)
  );
$function$;

GRANT USAGE ON SCHEMA private TO authenticated;
REVOKE ALL ON FUNCTION private.is_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_org_role(uuid, public.org_role[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_org_role(uuid, public.org_role[]) TO authenticated;

DO $migration$
DECLARE
  p record;
  new_qual text;
  new_check text;
  stmt text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        coalesce(qual, '') LIKE '%is_member(%'
        OR coalesce(qual, '') LIKE '%has_org_role(%'
        OR coalesce(with_check, '') LIKE '%is_member(%'
        OR coalesce(with_check, '') LIKE '%has_org_role(%'
      )
  LOOP
    new_qual := p.qual;
    new_check := p.with_check;
    IF new_qual IS NOT NULL THEN
      new_qual := replace(replace(new_qual, 'is_member(', 'private.is_member('), 'has_org_role(', 'private.has_org_role(');
    END IF;
    IF new_check IS NOT NULL THEN
      new_check := replace(replace(new_check, 'is_member(', 'private.is_member('), 'has_org_role(', 'private.has_org_role(');
    END IF;
    stmt := format('ALTER POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
    IF new_qual IS NOT NULL THEN stmt := stmt || format(' USING (%s)', new_qual); END IF;
    IF new_check IS NOT NULL THEN stmt := stmt || format(' WITH CHECK (%s)', new_check); END IF;
    EXECUTE stmt;
  END LOOP;
END;
$migration$;

REVOKE EXECUTE ON FUNCTION public.is_member(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.has_org_role(uuid, public.org_role[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_write(_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT private.has_org_role(_org, ARRAY['admin','analista']::public.org_role[]);
$function$;