ALTER TABLE public.financial_history
  ADD COLUMN IF NOT EXISTS client_service_id uuid
  REFERENCES public.client_services(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS financial_history_service_idx ON public.financial_history(client_service_id);
CREATE OR REPLACE FUNCTION private.capture_client_service_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE current_row jsonb; previous_row jsonb; old_status text; new_status text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    current_row := to_jsonb(NEW);
    new_status := CASE WHEN NEW.ativo THEN 'ativo' ELSE 'inativo' END;
    INSERT INTO public.financial_history
      (org_id,company_id,client_service_id,event_type,descricao,valor,status_anterior,status_novo,actor_id,details)
    VALUES (NEW.org_id,NEW.company_id,NEW.id,'created',coalesce(nullif(NEW.descricao,''),NEW.servico),NEW.valor,NULL,new_status,auth.uid(),jsonb_build_object('new',current_row));
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    current_row := to_jsonb(NEW); previous_row := to_jsonb(OLD);
    old_status := CASE WHEN OLD.ativo THEN 'ativo' ELSE 'inativo' END;
    new_status := CASE WHEN NEW.ativo THEN 'ativo' ELSE 'inativo' END;
    IF NEW IS DISTINCT FROM OLD THEN
      INSERT INTO public.financial_history
        (org_id,company_id,client_service_id,event_type,descricao,valor,status_anterior,status_novo,actor_id,details)
      VALUES (NEW.org_id,NEW.company_id,NEW.id,'updated',coalesce(nullif(NEW.descricao,''),NEW.servico),NEW.valor,old_status,new_status,auth.uid(),jsonb_build_object('old',previous_row,'new',current_row));
    END IF;
    RETURN NEW;
  ELSE
    previous_row := to_jsonb(OLD);
    old_status := CASE WHEN OLD.ativo THEN 'ativo' ELSE 'inativo' END;
    INSERT INTO public.financial_history
      (org_id,company_id,client_service_id,event_type,descricao,valor,status_anterior,status_novo,actor_id,details)
    VALUES (OLD.org_id,OLD.company_id,OLD.id,'deleted',coalesce(nullif(OLD.descricao,''),OLD.servico),OLD.valor,old_status,NULL,auth.uid(),jsonb_build_object('old',previous_row));
    RETURN OLD;
  END IF;
END
$function$;
REVOKE ALL ON FUNCTION private.capture_client_service_history() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS client_services_financial_history ON public.client_services;
CREATE TRIGGER client_services_financial_history
AFTER INSERT OR UPDATE OR DELETE ON public.client_services
FOR EACH ROW EXECUTE FUNCTION private.capture_client_service_history();
