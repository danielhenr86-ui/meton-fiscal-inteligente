-- Remove default table privileges from authenticated and grant only the operations needed by the Módulo 1.
REVOKE ALL ON TABLE
 public.pricing_tables, public.pricing_items, public.proposals,
 public.proposal_items, public.proposal_documents, public.proposal_calculation_logs
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE public.pricing_tables TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pricing_items TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.proposals TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.proposal_items TO authenticated;
GRANT SELECT, INSERT ON TABLE public.proposal_documents TO authenticated;
GRANT SELECT, INSERT ON TABLE public.proposal_calculation_logs TO authenticated;

GRANT ALL ON TABLE
 public.pricing_tables, public.pricing_items, public.proposals,
 public.proposal_items, public.proposal_documents, public.proposal_calculation_logs
TO service_role;
