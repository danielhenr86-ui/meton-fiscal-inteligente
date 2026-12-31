-- MetOn Fiscal Inteligente — Módulo 1: base compartilhada de propostas e preços.
-- Migração estritamente aditiva. Não altera nem exclui linhas existentes.
ALTER TABLE public.companies ADD CONSTRAINT companies_id_org_id_key UNIQUE (id, org_id);

CREATE TABLE public.pricing_tables (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 name text NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK (version > 0),
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
 valid_from date NOT NULL DEFAULT CURRENT_DATE,
 valid_until date,
 urgency_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (urgency_fee >= 0),
 created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT pricing_tables_validity_check CHECK (valid_until IS NULL OR valid_until >= valid_from),
 CONSTRAINT pricing_tables_org_name_version_key UNIQUE (org_id,name,version),
 CONSTRAINT pricing_tables_id_org_id_key UNIQUE (id,org_id)
);
CREATE UNIQUE INDEX pricing_tables_one_active_per_org_idx ON public.pricing_tables(org_id) WHERE status='active';

CREATE TABLE public.pricing_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 pricing_table_id uuid NOT NULL,
 declaration_code text NOT NULL CHECK (declaration_code ~ '^[a-z0-9_]+$'),
 declaration_name text NOT NULL,
 price_per_competence numeric(14,2) NOT NULL CHECK (price_per_competence >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT pricing_items_table_org_fkey FOREIGN KEY (pricing_table_id,org_id)
  REFERENCES public.pricing_tables(id,org_id) ON DELETE RESTRICT,
 CONSTRAINT pricing_items_table_code_key UNIQUE (pricing_table_id,declaration_code)
);

CREATE TABLE public.proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 company_id uuid NOT NULL,
 pricing_table_id uuid,
 created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','issued','accepted','rejected','cancelled')),
 subtotal numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
 urgency_applied boolean NOT NULL DEFAULT false,
 urgency_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (urgency_fee >= 0),
 honorarios_total numeric(14,2) GENERATED ALWAYS AS (subtotal + urgency_fee) STORED,
 official_penalties_total numeric(14,2) CHECK (official_penalties_total IS NULL OR official_penalties_total >= 0),
 calculation_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
 issued_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT proposals_company_org_fkey FOREIGN KEY (company_id,org_id)
  REFERENCES public.companies(id,org_id) ON DELETE RESTRICT,
 CONSTRAINT proposals_pricing_table_org_fkey FOREIGN KEY (pricing_table_id,org_id)
  REFERENCES public.pricing_tables(id,org_id) ON DELETE RESTRICT,
 CONSTRAINT proposals_id_org_id_key UNIQUE (id,org_id)
);

CREATE TABLE public.proposal_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 proposal_id uuid NOT NULL,
 declaration_code text NOT NULL,
 declaration_name text NOT NULL,
 competence text NOT NULL CHECK (competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
 subtotal numeric(14,2) NOT NULL CHECK (subtotal >= 0),
 official_penalty_amount numeric(14,2) CHECK (official_penalty_amount IS NULL OR official_penalty_amount >= 0),
 penalty_source text NOT NULL DEFAULT 'not_identified',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT proposal_items_proposal_org_fkey FOREIGN KEY (proposal_id,org_id)
  REFERENCES public.proposals(id,org_id) ON DELETE CASCADE,
 CONSTRAINT proposal_items_no_duplicate_competence UNIQUE (proposal_id,declaration_code,competence),
 CONSTRAINT proposal_items_penalty_source_check CHECK (
  (official_penalty_amount IS NULL AND penalty_source='not_identified')
  OR (official_penalty_amount IS NOT NULL AND penalty_source IN ('document','manual'))
 ),
 CONSTRAINT proposal_items_penalty_source_values_check
  CHECK (penalty_source IN ('document','manual','not_identified'))
);

CREATE TABLE public.proposal_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 proposal_id uuid NOT NULL,
 storage_path text NOT NULL UNIQUE,
 file_sha256 text CHECK (file_sha256 IS NULL OR file_sha256 ~ '^[0-9a-fA-F]{64}$'),
 file_size_bytes bigint CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
 mime_type text NOT NULL DEFAULT 'application/pdf' CHECK (mime_type='application/pdf'),
 extraction_status text NOT NULL DEFAULT 'pending'
  CHECK (extraction_status IN ('pending','extracted','needs_review','failed','expired')),
 expires_at timestamptz NOT NULL,
 uploaded_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT proposal_documents_proposal_org_fkey FOREIGN KEY (proposal_id,org_id)
  REFERENCES public.proposals(id,org_id) ON DELETE CASCADE
);

CREATE TABLE public.proposal_calculation_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 proposal_id uuid NOT NULL,
 performed_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 calculation_version text NOT NULL,
 input_snapshot jsonb NOT NULL,
 result_snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT proposal_calculation_logs_proposal_org_fkey FOREIGN KEY (proposal_id,org_id)
  REFERENCES public.proposals(id,org_id) ON DELETE CASCADE
);

CREATE OR REPLACE FUNCTION private.guard_pricing_table_version()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.status='archived' AND NEW IS DISTINCT FROM OLD THEN
   RAISE EXCEPTION 'Tabela de preços arquivada é imutável';
  END IF;
  IF OLD.status='active' AND (
   NEW.name IS DISTINCT FROM OLD.name OR NEW.version IS DISTINCT FROM OLD.version
   OR NEW.valid_from IS DISTINCT FROM OLD.valid_from OR NEW.valid_until IS DISTINCT FROM OLD.valid_until
   OR NEW.urgency_fee IS DISTINCT FROM OLD.urgency_fee OR NEW.created_by IS DISTINCT FROM OLD.created_by
  ) THEN RAISE EXCEPTION 'Tabela ativa é imutável; crie uma nova versão'; END IF;
  IF OLD.status='active' AND NEW.status NOT IN ('active','archived') THEN
   RAISE EXCEPTION 'Transição de status inválida para tabela ativa';
  END IF;
  IF OLD.status='draft' AND NEW.status NOT IN ('draft','active') THEN
   RAISE EXCEPTION 'Rascunho só pode permanecer em rascunho ou ser ativado';
  END IF;
 END IF;
 RETURN NEW;
END;
$function$;
CREATE TRIGGER pricing_tables_guard_version BEFORE UPDATE ON public.pricing_tables
 FOR EACH ROW EXECUTE FUNCTION private.guard_pricing_table_version();

CREATE OR REPLACE FUNCTION private.guard_pricing_item_draft()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE target_table uuid; target_org uuid; table_status text;
BEGIN
 IF TG_OP='DELETE' THEN target_table:=OLD.pricing_table_id; target_org:=OLD.org_id;
 ELSE target_table:=NEW.pricing_table_id; target_org:=NEW.org_id; END IF;
 SELECT status INTO table_status FROM public.pricing_tables
  WHERE id=target_table AND org_id=target_org;
 IF table_status IS DISTINCT FROM 'draft' THEN
  RAISE EXCEPTION 'Itens só podem ser alterados em tabela de preços em rascunho';
 END IF;
 IF TG_OP='UPDATE' AND (
  NEW.pricing_table_id IS DISTINCT FROM OLD.pricing_table_id OR NEW.org_id IS DISTINCT FROM OLD.org_id
 ) THEN RAISE EXCEPTION 'Não é permitido mover item entre tabelas ou organizações'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END;
$function$;
CREATE TRIGGER pricing_items_guard_draft BEFORE INSERT OR UPDATE OR DELETE ON public.pricing_items
 FOR EACH ROW EXECUTE FUNCTION private.guard_pricing_item_draft();

CREATE TRIGGER pricing_tables_touch_updated BEFORE UPDATE ON public.pricing_tables
 FOR EACH ROW EXECUTE FUNCTION public.touch_updated();
CREATE TRIGGER pricing_items_touch_updated BEFORE UPDATE ON public.pricing_items
 FOR EACH ROW EXECUTE FUNCTION public.touch_updated();
CREATE TRIGGER proposals_touch_updated BEFORE UPDATE ON public.proposals
 FOR EACH ROW EXECUTE FUNCTION public.touch_updated();
CREATE TRIGGER proposal_items_touch_updated BEFORE UPDATE ON public.proposal_items
 FOR EACH ROW EXECUTE FUNCTION public.touch_updated();

CREATE INDEX pricing_tables_org_status_idx ON public.pricing_tables(org_id,status,valid_from DESC);
CREATE INDEX pricing_items_org_table_idx ON public.pricing_items(org_id,pricing_table_id);
CREATE INDEX proposals_org_created_idx ON public.proposals(org_id,created_at DESC);
CREATE INDEX proposals_org_company_idx ON public.proposals(org_id,company_id,created_at DESC);
CREATE INDEX proposals_org_status_idx ON public.proposals(org_id,status,created_at DESC);
CREATE INDEX proposal_items_org_proposal_idx ON public.proposal_items(org_id,proposal_id);
CREATE INDEX proposal_documents_org_expiry_idx ON public.proposal_documents(org_id,expires_at);
CREATE INDEX proposal_calculation_logs_org_proposal_idx
 ON public.proposal_calculation_logs(org_id,proposal_id,created_at DESC);

ALTER TABLE public.pricing_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_calculation_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY pricing_tables_member_read ON public.pricing_tables
 FOR SELECT TO authenticated USING (private.is_member(org_id));
CREATE POLICY pricing_tables_admin_insert ON public.pricing_tables
 FOR INSERT TO authenticated WITH CHECK (
  private.has_org_role(org_id,ARRAY['admin']::public.org_role[])
  AND created_by=(SELECT auth.uid()) AND status='draft'
 );
CREATE POLICY pricing_tables_admin_update ON public.pricing_tables
 FOR UPDATE TO authenticated
 USING (private.has_org_role(org_id,ARRAY['admin']::public.org_role[]))
 WITH CHECK (private.has_org_role(org_id,ARRAY['admin']::public.org_role[]));

CREATE POLICY pricing_items_member_read ON public.pricing_items
 FOR SELECT TO authenticated USING (private.is_member(org_id));
CREATE POLICY pricing_items_admin_insert_draft ON public.pricing_items
 FOR INSERT TO authenticated WITH CHECK (
  private.has_org_role(org_id,ARRAY['admin']::public.org_role[])
  AND EXISTS (SELECT 1 FROM public.pricing_tables pt
   WHERE pt.id=pricing_table_id AND pt.org_id=pricing_items.org_id AND pt.status='draft')
 );
CREATE POLICY pricing_items_admin_update_draft ON public.pricing_items
 FOR UPDATE TO authenticated
 USING (
  private.has_org_role(org_id,ARRAY['admin']::public.org_role[])
  AND EXISTS (SELECT 1 FROM public.pricing_tables pt
   WHERE pt.id=pricing_table_id AND pt.org_id=pricing_items.org_id AND pt.status='draft')
 )
 WITH CHECK (
  private.has_org_role(org_id,ARRAY['admin']::public.org_role[])
  AND EXISTS (SELECT 1 FROM public.pricing_tables pt
   WHERE pt.id=pricing_table_id AND pt.org_id=pricing_items.org_id AND pt.status='draft')
 );
CREATE POLICY pricing_items_admin_delete_draft ON public.pricing_items
 FOR DELETE TO authenticated USING (
  private.has_org_role(org_id,ARRAY['admin']::public.org_role[])
  AND EXISTS (SELECT 1 FROM public.pricing_tables pt
   WHERE pt.id=pricing_table_id AND pt.org_id=pricing_items.org_id AND pt.status='draft')
 );

CREATE POLICY proposals_member_read ON public.proposals
 FOR SELECT TO authenticated USING (private.is_member(org_id));
CREATE POLICY proposals_editor_insert ON public.proposals
 FOR INSERT TO authenticated WITH CHECK (
  private.can_write(org_id) AND created_by=(SELECT auth.uid())
 );
CREATE POLICY proposals_editor_update ON public.proposals
 FOR UPDATE TO authenticated USING (private.can_write(org_id))
 WITH CHECK (private.can_write(org_id));

CREATE POLICY proposal_items_member_read ON public.proposal_items
 FOR SELECT TO authenticated USING (private.is_member(org_id));
CREATE POLICY proposal_items_editor_insert ON public.proposal_items
 FOR INSERT TO authenticated WITH CHECK (
  private.can_write(org_id)
  AND EXISTS (SELECT 1 FROM public.proposals p
   WHERE p.id=proposal_id AND p.org_id=proposal_items.org_id)
 );
CREATE POLICY proposal_items_editor_update ON public.proposal_items
 FOR UPDATE TO authenticated
 USING (private.can_write(org_id))
 WITH CHECK (
  private.can_write(org_id)
  AND EXISTS (SELECT 1 FROM public.proposals p
   WHERE p.id=proposal_id AND p.org_id=proposal_items.org_id)
 );
CREATE POLICY proposal_items_editor_delete ON public.proposal_items
 FOR DELETE TO authenticated USING (private.can_write(org_id));

CREATE POLICY proposal_documents_member_read ON public.proposal_documents
 FOR SELECT TO authenticated USING (private.is_member(org_id));
CREATE POLICY proposal_documents_editor_insert ON public.proposal_documents
 FOR INSERT TO authenticated WITH CHECK (
  private.can_write(org_id) AND uploaded_by=(SELECT auth.uid())
 );

CREATE POLICY proposal_calculation_logs_member_read ON public.proposal_calculation_logs
 FOR SELECT TO authenticated USING (private.is_member(org_id));
CREATE POLICY proposal_calculation_logs_editor_insert ON public.proposal_calculation_logs
 FOR INSERT TO authenticated WITH CHECK (
  private.can_write(org_id) AND performed_by=(SELECT auth.uid())
 );

REVOKE ALL ON TABLE public.pricing_tables,public.pricing_items,public.proposals,
 public.proposal_items,public.proposal_documents,public.proposal_calculation_logs FROM PUBLIC,anon;
GRANT SELECT,INSERT,UPDATE ON TABLE public.pricing_tables TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.pricing_items TO authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.proposals TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.proposal_items TO authenticated;
GRANT SELECT,INSERT ON TABLE public.proposal_documents TO authenticated;
GRANT SELECT,INSERT ON TABLE public.proposal_calculation_logs TO authenticated;
GRANT ALL ON TABLE public.pricing_tables,public.pricing_items,public.proposals,
 public.proposal_items,public.proposal_documents,public.proposal_calculation_logs TO service_role;

REVOKE ALL ON FUNCTION private.guard_pricing_table_version() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.guard_pricing_item_draft() FROM PUBLIC,anon,authenticated;

COMMENT ON TABLE public.pricing_tables IS 'Versões das tabelas comerciais do escritório; versões ativadas são imutáveis.';
COMMENT ON TABLE public.pricing_items IS 'Preços por tipo de declaração e competência, vinculados a uma versão de tabela.';
COMMENT ON TABLE public.proposals IS 'Propostas de regularização fiscal; multas oficiais ficam separadas dos honorários.';
COMMENT ON TABLE public.proposal_items IS 'Declarações e competências individualizadas em uma proposta.';
COMMENT ON TABLE public.proposal_documents IS 'Metadados de documentos temporários usados no processamento de propostas.';
COMMENT ON TABLE public.proposal_calculation_logs IS 'Trilha imutável das entradas e resultados dos cálculos de propostas.';
