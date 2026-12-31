-- Bloco 8 (27/12/2026) — painel gerencial mínimo + reforma 2027 por cliente.
-- PREPARADA, NÃO APLICADA nesta etapa.
--
-- O painel gerencial não precisa de tabela nova: MRR, inadimplência,
-- atrasos, entregas no prazo e honorário × esforço saem de
-- client_services/fee_charges/tasks/document_requests já existentes.
--
-- O que ela faz:
--   reform_client_plans: um plano de transição por empresa (único
--   org+empresa) com estoque confirmado ou não, valor do estoque
--   doméstico, premissas da simulação ilustrativa, checklist de
--   preparação (jsonb de chaves booleanas) e observações.
--   Membros leem; editores (private.can_write = admin/analista aprovado
--   com sessão ativa) escrevem, sempre com empresa da mesma organização.
--   Nenhuma policy anon e nenhum grant para anon/PUBLIC.
--
-- Honestidade: exposição e simulação são triagem/cenário no front
-- (src/management.js), não apuração. O crédito presumido de 9,25% sobre
-- estoque doméstico em 31/12/2026 (art. 381 da LC 214/2025) é estimado
-- na tela a partir do valor informado; esta tabela só guarda a premissa.
--
-- Ordem segura de aplicação (tudo com aprovação específica de Daniel):
--   1. Aplicar esta migration. É aditiva: tabela nova vazia. O front
--      atual não lê nada disso; aplicar antes da promoção não quebra.
--   2. Promover o front do Bloco 8 (painel gerencial + reforma).
--      Sem a migration, o painel funciona e a reforma degrada com aviso:
--      exposição e simulação aparecem, checklist não salva.
--   3. Conferir: salvar plano de um cliente, recarregar e ver checklist
--      persistido; revisor lê e não escreve; anon sem select.
-- Rollback: voltar o front; a tabela pode ficar sem afetar o restante.
-- Não dropar sem exportar os planos antes (são o registro consultivo).

begin;

create table if not exists public.reform_client_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  tem_estoque boolean,
  valor_estoque numeric(14,2) check (valor_estoque is null or valor_estoque >= 0),
  receita_mensal numeric(14,2) check (receita_mensal is null or receita_mensal >= 0),
  compras_creditaveis_pct numeric(6,2)
    check (compras_creditaveis_pct is null or compras_creditaveis_pct between 0 and 100),
  aliquota_cenario_pct numeric(6,2)
    check (aliquota_cenario_pct is null or aliquota_cenario_pct >= 0),
  carga_atual_pct numeric(6,2)
    check (carga_atual_pct is null or carga_atual_pct >= 0),
  checklist jsonb not null default '{}'::jsonb,
  observacoes text,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, company_id)
);

comment on table public.reform_client_plans is
  'Plano de transição da reforma 2027 por cliente: estoque, premissas de simulação ilustrativa e checklist. Não é apuração tributária.';
comment on column public.reform_client_plans.tem_estoque is
  'null = ainda não confirmado com o cliente; inventário de 31/12/2026 depende dessa resposta.';
comment on column public.reform_client_plans.checklist is
  'Chaves booleanas do checklist de preparação (src/management.js REFORM_CHECKLIST).';

create index if not exists reform_client_plans_org_idx
  on public.reform_client_plans (org_id);

alter table public.reform_client_plans enable row level security;

revoke all on table public.reform_client_plans from public, anon, authenticated;
grant select, insert, update, delete on table public.reform_client_plans to authenticated;
grant all on table public.reform_client_plans to service_role;

drop policy if exists reform_client_plans_member_read on public.reform_client_plans;
create policy reform_client_plans_member_read on public.reform_client_plans
  for select to authenticated
  using (private.is_member(org_id));

drop policy if exists reform_client_plans_editor_insert on public.reform_client_plans;
create policy reform_client_plans_editor_insert on public.reform_client_plans
  for insert to authenticated
  with check (
    private.can_write(org_id)
    and exists (
      select 1 from public.companies c
      where c.id = company_id and c.org_id = reform_client_plans.org_id
    )
  );

drop policy if exists reform_client_plans_editor_update on public.reform_client_plans;
create policy reform_client_plans_editor_update on public.reform_client_plans
  for update to authenticated
  using (private.can_write(org_id))
  with check (
    private.can_write(org_id)
    and exists (
      select 1 from public.companies c
      where c.id = company_id and c.org_id = reform_client_plans.org_id
    )
  );

drop policy if exists reform_client_plans_editor_delete on public.reform_client_plans;
create policy reform_client_plans_editor_delete on public.reform_client_plans
  for delete to authenticated
  using (private.can_write(org_id));

commit;
