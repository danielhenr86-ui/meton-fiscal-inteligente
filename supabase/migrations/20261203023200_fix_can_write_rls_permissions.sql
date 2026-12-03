-- Keep can_write private while allowing authenticated RLS policies to invoke it.
-- The previous hardening revoked EXECUTE on public.can_write(uuid), but existing
-- policies still referenced that public function, causing permission-denied errors
-- on inserts/updates (including certificate registration).

CREATE OR REPLACE FUNCTION private.can_write(_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT private.has_org_role(_org, ARRAY['admin','analista']::public.org_role[]);
$function$;

REVOKE ALL ON FUNCTION private.can_write(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_write(uuid) TO authenticated;

DO $migration$
DECLARE
  pol record;
  new_qual text;
  new_check text;
  stmt text;
BEGIN
  FOR pol IN
    SELECT
      n.nspname AS schema_name,
      c.relname AS table_name,
      p.polname AS policy_name,
      pg_get_expr(p.polqual, p.polrelid) AS qual_expr,
      pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND (
        strpos(coalesce(pg_get_expr(p.polqual, p.polrelid), ''), 'can_write(') > 0
        OR strpos(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), 'can_write(') > 0
      )
  LOOP
    new_qual := CASE WHEN pol.qual_expr IS NULL THEN NULL
      ELSE replace(pol.qual_expr, 'can_write(', 'private.can_write(') END;
    new_check := CASE WHEN pol.check_expr IS NULL THEN NULL
      ELSE replace(pol.check_expr, 'can_write(', 'private.can_write(') END;

    stmt := format('ALTER POLICY %I ON %I.%I', pol.policy_name, pol.schema_name, pol.table_name);
    IF new_qual IS NOT NULL THEN
      stmt := stmt || format(' USING (%s)', new_qual);
    END IF;
    IF new_check IS NOT NULL THEN
      stmt := stmt || format(' WITH CHECK (%s)', new_check);
    END IF;
    EXECUTE stmt;
  END LOOP;
END
$migration$;
