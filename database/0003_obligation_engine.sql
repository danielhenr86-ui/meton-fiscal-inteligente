-- MetOn Fiscal Inteligente — Motor de obrigações (fila de revisão)
-- Aplicado no Supabase exclusivo do MetOn Fiscal Inteligente.
-- Nenhuma regra pré-existente é homologada por esta migração.

alter table public.rules
  add column if not exists tipo_prazo text not null default 'dia_fixo',
  add column if not exists exige_movimentacao boolean not null default false,
  add column if not exists condicoes_aplicabilidade jsonb not null default '{}'::jsonb,
  add column if not exists fonte_consultada_em date,
  add column if not exists referencia_normativa text;
alter table public.rules drop constraint if exists rules_tipo_prazo_check;
alter table public.rules add constraint rules_tipo_prazo_check
  check (tipo_prazo in ('dia_fixo','ultimo_dia_util','data_fixa','sem_prazo_cadastrado'));

create table if not exists public.obligation_assessments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete restrict,
  obligation_id uuid not null references public.obligations(id) on delete restrict,
  rule_id uuid not null references public.rules(id) on delete restrict,
  rule_version integer not null,
  rule_status_snapshot text not null,
  competencia date not null,
  status text not null default 'pendente_revisao'
    check (status in ('pendente_revisao','regra_nao_verificada','pendente_dados','aplicavel','nao_aplicavel','tarefa_gerada')),
  motivo text not null default '',
  fatos_snapshot jsonb not null default '{}'::jsonb,
  vencimento_estimado date,
  prazo_definitivo boolean not null default false,
  evidencia_revisao text,
  revisado_por uuid references auth.users(id) on delete set null,
  revisado_em timestamptz,
  generated_task_id uuid references public.tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint obligation_assessments_no_unverified_deadline
    check (prazo_definitivo = false or (status in ('aplicavel','tarefa_gerada') and vencimento_estimado is not null and nullif(btrim(evidencia_revisao),'') is not null))
);
create unique index if not exists obligation_assessments_dedupe
  on public.obligation_assessments(org_id,company_id,rule_id,competencia);
create index if not exists obligation_assessments_queue
  on public.obligation_assessments(org_id,status,competencia);
create index if not exists obligation_assessments_company
  on public.obligation_assessments(org_id,company_id,competencia desc);

create table if not exists public.company_activity_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete restrict,
  competencia date not null,
  tipo_evento text not null check (tipo_evento in ('nota_emitida','nota_recebida','servico_prestado','servico_tomado','retencao','folha','sem_movimento_declarado','outro')),
  origem text not null check (origem in ('manual','xml','relatorio')),
  descricao text not null,
  referencia_externa text,
  arquivo_nome text,
  dados_extraidos jsonb not null default '{}'::jsonb,
  confirmado boolean not null default false,
  confirmado_por uuid references auth.users(id) on delete set null,
  confirmado_em timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists company_activity_events_company_competencia
  on public.company_activity_events(org_id,company_id,competencia desc);
create index if not exists company_activity_events_confirmed
  on public.company_activity_events(org_id,confirmado,competencia);

alter table public.obligation_assessments enable row level security;
revoke all on public.obligation_assessments, public.company_activity_events from anon, public;
grant select,insert,update on public.obligation_assessments, public.company_activity_events to authenticated;
alter table public.company_activity_events enable row level security;
create policy "membros leem avaliações de obrigações" on public.obligation_assessments
  for select to authenticated using (is_member(org_id));
create policy "editores criam avaliações de obrigações" on public.obligation_assessments
  for insert to authenticated with check (can_write(org_id));
create policy "revisores atualizam avaliações de obrigações" on public.obligation_assessments
  for update to authenticated
  using (has_org_role(org_id, ARRAY['admin','revisor']::public.org_role[]))
  with check (has_org_role(org_id, ARRAY['admin','revisor']::public.org_role[]));
create policy "membros leem eventos da empresa" on public.company_activity_events
  for select to authenticated using (is_member(org_id));
create policy "editores registram eventos da empresa" on public.company_activity_events
  for insert to authenticated with check (can_write(org_id));
create policy "editores atualizam eventos da empresa" on public.company_activity_events
  for update to authenticated using (can_write(org_id)) with check (can_write(org_id));

create or replace function public.guard_obligation_engine_org()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare company_org uuid; rule_org uuid; rule_obligation uuid; rule_status text; rule_version integer;
begin
  select org_id into company_org from public.companies where id = new.company_id;
  if company_org is distinct from new.org_id then raise exception 'Empresa não pertence ao escritório informado'; end if;
  if tg_table_name = 'obligation_assessments' then
    select org_id,obligation_id,status,versao into rule_org,rule_obligation,rule_status,rule_version
      from public.rules where id = new.rule_id;
    if rule_org is distinct from new.org_id or rule_obligation is distinct from new.obligation_id then
      raise exception 'Regra ou obrigação não pertence ao mesmo escritório';
    end if;
    if new.status in ('aplicavel','tarefa_gerada') and (rule_status <> 'verificada' or rule_version <> new.rule_version) then
      raise exception 'Aplicabilidade exige regra verificada na mesma versão';
    end if;
    if new.prazo_definitivo and not exists (select 1 from public.rules r
      where r.id = new.rule_id and r.status = 'verificada' and r.versao = new.rule_version) then
      raise exception 'Prazo definitivo exige regra verificada na mesma versão';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_obligation_engine_org() from public,anon;
create trigger trg_guard_obligation_assessment_org before insert or update on public.obligation_assessments
  for each row execute function public.guard_obligation_engine_org();
create trigger trg_guard_company_activity_event_org before insert or update on public.company_activity_events
  for each row execute function public.guard_obligation_engine_org();

alter table public.tasks add column if not exists assessment_id uuid
  references public.obligation_assessments(id) on delete set null;
create unique index if not exists tasks_one_per_obligation_assessment
  on public.tasks(assessment_id) where assessment_id is not null;
create index if not exists tasks_org_rule_competencia
  on public.tasks(org_id,rule_id,competencia) where rule_id is not null;
create policy "revisores criam tarefas de obrigação" on public.tasks
  for insert to authenticated with check (
    has_org_role(org_id, ARRAY['admin','revisor']::public.org_role[])
    and assessment_id is not null and status = 'em_revisao' and prazo_definitivo = false
  );

-- Qualquer alteração material cria nova versão e retira a homologação anterior.
create or replace function public.invalidate_changed_rule()
returns trigger language plpgsql set search_path=public as $$
begin
  if row(
    new.obligation_id,new.vigencia_inicio,new.vigencia_fim,new.regimes,new.cnaes,
    new.fatos_geradores,new.uf,new.municipio,new.excecoes,new.dia_vencimento,
    new.meses_apos_competencia,new.fonte_oficial_url,new.notas,new.tipo_prazo,
    new.exige_movimentacao,new.condicoes_aplicabilidade,new.fonte_consultada_em,
    new.referencia_normativa
  ) is distinct from row(
    old.obligation_id,old.vigencia_inicio,old.vigencia_fim,old.regimes,old.cnaes,
    old.fatos_geradores,old.uf,old.municipio,old.excecoes,old.dia_vencimento,
    old.meses_apos_competencia,old.fonte_oficial_url,old.notas,old.tipo_prazo,
    old.exige_movimentacao,old.condicoes_aplicabilidade,old.fonte_consultada_em,
    old.referencia_normativa
  ) then
    new.versao := old.versao + 1;
    new.status := 'rascunho';
    new.verificado_por := null;
    new.verificado_em := null;
  end if;
  return new;
end $$;

-- Camada final de proteção: prazo definitivo exige metadados da fonte na versão vigente.
create or replace function public.guard_obligation_engine_org()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare company_org uuid; rule_org uuid; rule_obligation uuid; rule_status text; rule_version integer;
  rule_source text; source_date date; legal_reference text;
begin
  select org_id into company_org from public.companies where id = new.company_id;
  if company_org is distinct from new.org_id then raise exception 'Empresa não pertence ao escritório informado'; end if;
  if tg_table_name = 'obligation_assessments' then
    select org_id,obligation_id,status,versao,fonte_oficial_url,fonte_consultada_em,referencia_normativa
      into rule_org,rule_obligation,rule_status,rule_version,rule_source,source_date,legal_reference
      from public.rules where id = new.rule_id;
    if rule_org is distinct from new.org_id or rule_obligation is distinct from new.obligation_id then
      raise exception 'Regra ou obrigação não pertence ao mesmo escritório';
    end if;
    if new.status in ('aplicavel','tarefa_gerada') and (rule_status <> 'verificada' or rule_version <> new.rule_version) then
      raise exception 'Aplicabilidade exige regra verificada na mesma versão';
    end if;
    if new.prazo_definitivo and (
      rule_status <> 'verificada' or rule_version <> new.rule_version
      or nullif(btrim(rule_source),'') is null or source_date is null
      or nullif(btrim(legal_reference),'') is null
    ) then
      raise exception 'Prazo definitivo exige regra verificada, fonte oficial, data de consulta e referência normativa na mesma versão';
    end if;
  end if;
  return new;
end $$;
