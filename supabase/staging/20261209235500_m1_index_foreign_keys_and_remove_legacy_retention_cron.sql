-- Staging-only M1 hardening.
-- Add child-side indexes for foreign keys and remove the obsolete unauthenticated
-- GET-based retention cron. The current Vault-authenticated POST cron remains active.

create index if not exists companies_responsavel_id_idx
  on public.companies (responsavel_id);

create index if not exists memberships_user_id_idx
  on public.memberships (user_id);

create index if not exists pricing_items_table_org_fk_idx
  on public.pricing_items (pricing_table_id, org_id);

create index if not exists pricing_tables_created_by_idx
  on public.pricing_tables (created_by);

create index if not exists proposal_calculation_logs_performed_by_idx
  on public.proposal_calculation_logs (performed_by);

create index if not exists proposal_calculation_logs_proposal_org_fk_idx
  on public.proposal_calculation_logs (proposal_id, org_id);

create index if not exists proposal_documents_proposal_org_fk_idx
  on public.proposal_documents (proposal_id, org_id);

create index if not exists proposal_documents_uploaded_by_idx
  on public.proposal_documents (uploaded_by);

create index if not exists proposal_items_proposal_org_fk_idx
  on public.proposal_items (proposal_id, org_id);

create index if not exists proposals_company_org_fk_idx
  on public.proposals (company_id, org_id);

create index if not exists proposals_created_by_idx
  on public.proposals (created_by);

create index if not exists proposals_pricing_table_org_fk_idx
  on public.proposals (pricing_table_id, org_id);

do $$
begin
  if exists (
    select 1 from cron.job
    where jobid = 1 and jobname = 'expire-proposal-documents'
  ) then
    perform cron.unschedule(1);
  end if;
end
$$;
