CREATE OR REPLACE FUNCTION public.is_member(_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.is_active_session() AND EXISTS (
    SELECT 1
    FROM public.memberships
    WHERE org_id = _org
      AND user_id = auth.uid()
      AND approved
  );
$function$;

CREATE OR REPLACE FUNCTION public.has_org_role(_org uuid, _roles public.org_role[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.is_active_session() AND EXISTS (
    SELECT 1
    FROM public.memberships
    WHERE org_id = _org
      AND user_id = auth.uid()
      AND approved
      AND role = ANY(_roles)
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_write(_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.has_org_role(_org, ARRAY['admin','analista']::public.org_role[]);
$function$;

CREATE OR REPLACE FUNCTION public.add_member_by_email(_org uuid, _email text, _role public.org_role)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _uid uuid;
BEGIN
  IF NOT public.has_org_role(_org, ARRAY['admin']::public.org_role[]) THEN
    RAISE EXCEPTION 'Apenas administradores';
  END IF;

  IF _email IS NULL OR length(trim(_email)) = 0 THEN
    RAISE EXCEPTION 'E-mail obrigatório';
  END IF;

  SELECT u.id INTO _uid
  FROM auth.users AS u
  WHERE lower(u.email) = lower(trim(_email));

  IF _uid IS NULL THEN
    RETURN 'nao_encontrado';
  END IF;

  INSERT INTO public.memberships(org_id, user_id, role, approved)
  VALUES (_org, _uid, _role, false)
  ON CONFLICT (org_id, user_id)
  DO UPDATE SET role = EXCLUDED.role;

  RETURN 'ok';
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.can_write(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_write(uuid) TO service_role;