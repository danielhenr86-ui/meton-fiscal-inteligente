-- Baseline reconstruída no Bloco 2 (27/12/2026) a partir do schema real de
-- produção. Esta migration foi aplicada em produção em 02/12/2026, mas o
-- arquivo não estava no repositório. O conteúdo abaixo reproduz o estado
-- final dos objetos (policies com helpers public.* da época; as migrations
-- de 03/12 convertem para private.*). Grants são mais restritos que os de
-- produção (sem anon): a RLS já barrava, aqui o grant também barra.

alter table public.profiles add column if not exists telefone text;
alter table public.profiles add column if not exists cargo text;
alter table public.profiles add column if not exists avatar_path text;
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

create table if not exists public.company_partners (
  id uuid default gen_random_uuid() not null,
  org_id uuid not null,
  company_id uuid not null,
  nome text not null,
  tipo text default 'socio'::text not null,
  documento text,
  participacao numeric(5,2),
  cargo text,
  email text,
  telefone text,
  observacoes text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint company_partners_participacao_check check (((participacao is null) or ((participacao >= (0)::numeric) and (participacao <= (100)::numeric)))),
  constraint company_partners_tipo_check check ((tipo = any (array['socio'::text, 'administrador'::text, 'representante'::text, 'procurador'::text]))),
  constraint company_partners_company_id_fkey foreign key (company_id) references public.companies(id) on delete cascade,
  constraint company_partners_org_id_fkey foreign key (org_id) references public.organizations(id) on delete cascade,
  constraint company_partners_pkey primary key (id)
);
create index if not exists company_partners_org_company_idx on public.company_partners using btree (org_id, company_id);
alter table public.company_partners enable row level security;

drop policy if exists "membros leem quadro societario" on public.company_partners;
create policy "membros leem quadro societario" on public.company_partners for select to authenticated
  using (public.is_member(org_id));
drop policy if exists "editores inserem quadro societario" on public.company_partners;
create policy "editores inserem quadro societario" on public.company_partners for insert to authenticated
  with check (public.can_write(org_id));
drop policy if exists "editores atualizam quadro societario" on public.company_partners;
create policy "editores atualizam quadro societario" on public.company_partners for update to authenticated
  using (public.can_write(org_id))
  with check (public.can_write(org_id));
drop policy if exists "editores removem quadro societario" on public.company_partners;
create policy "editores removem quadro societario" on public.company_partners for delete to authenticated
  using (public.can_write(org_id));

revoke all on public.company_partners from public, anon;
grant select, insert, update, delete on public.company_partners to authenticated;
grant all on public.company_partners to service_role;
