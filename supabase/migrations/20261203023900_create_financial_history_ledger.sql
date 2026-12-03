CREATE TABLE IF NOT EXISTS public.financial_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  fee_charge_id uuid REFERENCES public.fee_charges(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('created','updated','deleted')),
  descricao text NOT NULL,
  valor numeric(14,2),
  vencimento date,
  status_anterior text,
  status_novo text,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS financial_history_org_company_date_idx
  ON public.financial_history(org_id, company_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS financial_history_fee_charge_idx
  ON public.financial_history(fee_charge_id);
ALTER TABLE public.financial_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_history_read_members ON public.financial_history;
CREATE POLICY financial_history_read_members ON public.financial_history
  FOR SELECT TO authenticated USING (private.is_member(org_id));
REVOKE ALL ON public.financial_history FROM anon, authenticated;
GRANT SELECT ON public.financial_history TO authenticated;
CREATE OR REPLACE FUNCTION private.capture_fee_charge_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE current_row jsonb; previous_row jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    current_row := to_jsonb(NEW);
    INSERT INTO public.financial_history
      (org_id,company_id,fee_charge_id,event_type,descricao,valor,vencimento,status_anterior,status_novo,actor_id,details)
    VALUES (NEW.org_id,NEW.company_id,NEW.id,'created',NEW.descricao,NEW.valor,NEW.vencimento,NULL,NEW.status,auth.uid(),jsonb_build_object('new',current_row));
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    current_row := to_jsonb(NEW); previous_row := to_jsonb(OLD);
    IF NEW IS DISTINCT FROM OLD THEN
      INSERT INTO public.financial_history
        (org_id,company_id,fee_charge_id,event_type,descricao,valor,vencimento,status_anterior,status_novo,actor_id,details)
      VALUES (NEW.org_id,NEW.company_id,NEW.id,'updated',NEW.descricao,NEW.valor,NEW.vencimento,OLD.status,NEW.status,auth.uid(),jsonb_build_object('old',previous_row,'new',current_row));
    END IF;
    RETURN NEW;
  ELSE
    previous_row := to_jsonb(OLD);
    INSERT INTO public.financial_history
      (org_id,company_id,fee_charge_id,event_type,descricao,valor,vencimento,status_anterior,status_novo,actor_id,details)
    VALUES (OLD.org_id,OLD.company_id,OLD.id,'deleted',OLD.descricao,OLD.valor,OLD.vencimento,OLD.status,NULL,auth.uid(),jsonb_build_object('old',previous_row));
    RETURN OLD;
  END IF;
END
$function$;
REVOKE ALL ON FUNCTION private.capture_fee_charge_history() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS fee_charges_financial_history ON public.fee_charges;
CREATE TRIGGER fee_charges_financial_history
AFTER INSERT OR UPDATE OR DELETE ON public.fee_charges
FOR EACH ROW EXECUTE FUNCTION private.capture_fee_charge_history();
