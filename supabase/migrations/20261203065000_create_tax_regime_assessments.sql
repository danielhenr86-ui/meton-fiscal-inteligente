-- Histórico auditável de estudos comparativos de regimes tributários.
create table if not exists public.tax_regime_assessments (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations(id) on delete cascade,
 company_id uuid references public.companies(id) on delete set null,
 created_by uuid not null references auth.users(id) on delete restrict,
 reference_year integer not null check (reference_year between 2024 and 2035),
 ruleset_version text not null,
 input_data jsonb not null,
 result_data jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.tax_regime_assessments enable row level security;
drop policy if exists "membros consultam comparativos tributarios" on public.tax_regime_assessments;
create policy "membros consultam comparativos tributarios" on public.tax_regime_assessments
 for select to authenticated using ((select private.is_member(org_id)));
drop policy if exists "membros gravam comparativos tributarios" on public.tax_regime_assessments;
create policy "membros gravam comparativos tributarios" on public.tax_regime_assessments
 for insert to authenticated with check (
  created_by=(select auth.uid()) and (select private.is_member(org_id))
 );
create index if not exists tax_regime_assessments_org_company_date_idx
 on public.tax_regime_assessments(org_id,company_id,created_at desc);
grant select,insert on public.tax_regime_assessments to authenticated;
