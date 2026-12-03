CREATE OR REPLACE FUNCTION public.guard_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  allowed text[];
BEGIN
  IF TG_TABLE_NAME = 'tasks' THEN
    NEW.updated_at := now();
  END IF;

  IF NOT public.can_write(NEW.org_id) THEN
    IF TG_TABLE_NAME = 'tasks' THEN
      allowed := ARRAY['status','evidencias','updated_at'];
      IF NEW.status IS DISTINCT FROM OLD.status
         AND NEW.status <> 'concluida' THEN
        RAISE EXCEPTION 'Revisores só podem concluir tarefas';
      END IF;
    ELSIF TG_TABLE_NAME = 'audit_items' THEN
      allowed := ARRAY['status'];
      IF NEW.status IS DISTINCT FROM OLD.status
         AND NEW.status NOT IN ('pendente','ok','divergencia','nao_aplicavel') THEN
        RAISE EXCEPTION 'Situação de auditoria inválida';
      END IF;
    ELSE
      RAISE EXCEPTION 'Tabela não autorizada para revisão';
    END IF;

    IF (to_jsonb(NEW) - allowed) <> (to_jsonb(OLD) - allowed) THEN
      RAISE EXCEPTION 'Revisores só podem registrar revisão';
    END IF;
  END IF;

  IF (TG_TABLE_NAME = 'tasks'
      AND NEW.status = 'concluida'
      AND OLD.status IS DISTINCT FROM 'concluida')
     OR (TG_TABLE_NAME = 'audit_items'
      AND NEW.status IS DISTINCT FROM OLD.status
      AND NEW.status <> 'pendente') THEN
    NEW.revisado_por := auth.uid();
    NEW.revisado_em := now();
  END IF;

  RETURN NEW;
END;
$function$;