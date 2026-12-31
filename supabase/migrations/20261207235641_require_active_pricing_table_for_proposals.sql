-- Require a valid active pricing table for proposals and freeze child items after review.
ALTER TABLE public.proposals
  ALTER COLUMN pricing_table_id SET NOT NULL;

DROP POLICY proposals_editor_insert ON public.proposals;
CREATE POLICY proposals_editor_insert ON public.proposals
  FOR INSERT TO authenticated
  WITH CHECK (
    private.can_write(org_id)
    AND created_by=(SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.pricing_tables pt
      WHERE pt.id=pricing_table_id
        AND pt.org_id=proposals.org_id
        AND pt.status='active'
    )
  );

DROP POLICY proposal_items_editor_insert ON public.proposal_items;
CREATE POLICY proposal_items_editor_insert ON public.proposal_items
  FOR INSERT TO authenticated
  WITH CHECK (
    private.can_write(org_id)
    AND EXISTS (
      SELECT 1 FROM public.proposals p
      WHERE p.id=proposal_id
        AND p.org_id=proposal_items.org_id
        AND p.status IN ('draft','review')
    )
  );

DROP POLICY proposal_items_editor_update ON public.proposal_items;
CREATE POLICY proposal_items_editor_update ON public.proposal_items
  FOR UPDATE TO authenticated
  USING (
    private.can_write(org_id)
    AND EXISTS (
      SELECT 1 FROM public.proposals p
      WHERE p.id=proposal_id
        AND p.org_id=proposal_items.org_id
        AND p.status IN ('draft','review')
    )
  )
  WITH CHECK (
    private.can_write(org_id)
    AND EXISTS (
      SELECT 1 FROM public.proposals p
      WHERE p.id=proposal_id
        AND p.org_id=proposal_items.org_id
        AND p.status IN ('draft','review')
    )
  );

DROP POLICY proposal_items_editor_delete ON public.proposal_items;
CREATE POLICY proposal_items_editor_delete ON public.proposal_items
  FOR DELETE TO authenticated
  USING (
    private.can_write(org_id)
    AND EXISTS (
      SELECT 1 FROM public.proposals p
      WHERE p.id=proposal_id
        AND p.org_id=proposal_items.org_id
        AND p.status IN ('draft','review')
    )
  );

DROP POLICY proposal_documents_editor_insert ON public.proposal_documents;
CREATE POLICY proposal_documents_editor_insert ON public.proposal_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    private.can_write(org_id)
    AND uploaded_by=(SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.proposals p
      WHERE p.id=proposal_id
        AND p.org_id=proposal_documents.org_id
        AND p.status IN ('draft','review')
    )
  );

DROP POLICY proposal_calculation_logs_editor_insert ON public.proposal_calculation_logs;
CREATE POLICY proposal_calculation_logs_editor_insert ON public.proposal_calculation_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    private.can_write(org_id)
    AND performed_by=(SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.proposals p
      WHERE p.id=proposal_id
        AND p.org_id=proposal_calculation_logs.org_id
        AND p.status IN ('draft','review')
    )
  );
