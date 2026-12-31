-- Bloco 7 (27/12/2026) — fechar o ciclo comercial da proposta.
-- PREPARADA, NÃO APLICADA nesta etapa.
--
-- O que ela faz:
--   1. proposals ganha o registro do ciclo: aceite (quando, por quem, via
--      manual ou link), recusa/cancelamento com motivo e conversão
--      (quando, para qual empresa, retrato do que foi criado).
--   2. proposal_events: trilha imutável de status/follow-up/aceite/
--      conversão. authenticated só lê; quem escreve são os RPCs abaixo e a
--      edge function proposta-aceite (service_role). Sem insert direto,
--      ninguém forja a trilha.
--   3. proposal_acceptance_links: link público de aceite simples. No banco
--      fica SÓ o SHA-256 do token (mesmo padrão da coleta do Bloco 5);
--      validade curta (nunca passa da validade da proposta), revogável,
--      uso único, com registro de nome/IP/navegador de quem aceitou.
--      Aceite simples NÃO é assinatura eletrônica qualificada (ICP-Brasil):
--      é o registro de que quem tinha o link confirmou nome e ciência.
--   4. client_services ganha vínculo com a proposta de origem
--      (proposal_id + declaration_code, único parcial): converter de novo
--      não duplica serviço.
--   5. onboarding_items: checklist de entrada criado na conversão, único
--      por proposta+ordem (idempotente), editável por quem pode escrever.
--   6. RPCs security definer (private.can_write = admin/analista aprovado
--      com sessão ativa): transition_proposal_status,
--      create/revoke_proposal_acceptance_link e convert_proposal.
--      Respeita o Bloco 1: authenticated continua SEM insert/update/delete
--      direto em proposals/proposal_items; status só muda por RPC e a
--      trava private.guard_proposal_lock continua valendo por baixo.
--
-- Conversão: a empresa já existe (proposta só nasce vinculada a empresa
-- cadastrada, único org+CNPJ), então converter reutiliza o vínculo e não
-- cria empresa. Cria um serviço por tipo de declaração (valor somado das
-- competências, periodicidade avulsa por padrão) e o checklist de entrada.
-- NÃO gera cobrança: fee_charges continua nascendo só em Honorários, com o
-- usuário vendo o plano de geração (Bloco 6).
--
-- Ordem segura de aplicação (tudo com aprovação específica de Daniel):
--   1. Aplicar esta migration. É aditiva: colunas novas anuláveis, tabelas
--      novas vazias, índice único parcial sobre coluna nova (sem linhas
--      existentes com proposal_id). O front atual não lê nada disso;
--      aplicar antes da promoção do front do Bloco 7 não quebra nada.
--   2. Publicar a edge function proposta-aceite com verify_jwt = false
--      (o cliente não tem login; quem autentica é o token do link).
--      Sem a migration antes, a função responde erro genérico.
--   3. Promover o front do Bloco 7 (funil, status, follow-up, aceite,
--      conversão, onboarding e o gate de papel sem organização fixa).
--   4. Conferir: emitir uma proposta de teste grava issued_at e
--      expires_on = emissão + 10; link de aceite abre, aceita uma vez e
--      depois responde 410; converter duas vezes cria serviço/checklist
--      uma vez só; anon sem select nas tabelas novas; revisor lê e não
--      escreve; membro pendente não entra no módulo.
-- Rollback: voltar o front e desligar a função; colunas/tabelas podem
-- ficar sem afetar o restante. Não dropar sem exportar proposal_events e
-- proposal_acceptance_links antes (são a prova do aceite).

begin;

-- ---------------------------------------------------------------------------
-- 1. Proposta: registro do ciclo comercial
-- ---------------------------------------------------------------------------
alter table public.proposals
  add column if not exists accepted_at timestamptz,
  add column if not exists accepted_by_name text,
  add column if not exists accepted_via text
    check (accepted_via is null or accepted_via in ('manual', 'link')),
  add column if not exists rejected_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists status_reason text,
  add column if not exists converted_at timestamptz,
  add column if not exists converted_company_id uuid
    references public.companies(id) on delete set null,
  add column if not exists conversion_snapshot jsonb;

comment on column public.proposals.accepted_via is
  'manual = aceite registrado pela equipe; link = aceite simples pelo link público (não é assinatura qualificada ICP-Brasil).';
comment on column public.proposals.converted_company_id is
  'Empresa resultante da conversão. É a mesma empresa já vinculada à proposta (único org+CNPJ); conversão nunca cria empresa duplicada.';

create index if not exists proposals_org_status_expires_idx
  on public.proposals (org_id, status, expires_on);

-- ---------------------------------------------------------------------------
-- 2. Trilha imutável do ciclo
-- ---------------------------------------------------------------------------
create table if not exists public.proposal_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  proposal_id uuid not null,
  event_type text not null check (event_type in
    ('status', 'followup', 'aceite_link_gerado', 'aceite_link_revogado',
     'aceite', 'conversao', 'onboarding')),
  from_status text,
  to_status text,
  note text,
  metadata jsonb not null default '{}'::jsonb,
  actor_id uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint proposal_events_proposal_org_fkey
    foreign key (proposal_id, org_id)
    references public.proposals(id, org_id) on delete cascade
);

comment on table public.proposal_events is
  'Trilha imutável do ciclo comercial. authenticated só lê; escrita só pelos RPCs do Bloco 7 e pela edge function proposta-aceite.';

create index if not exists proposal_events_proposal_created_idx
  on public.proposal_events (proposal_id, created_at);
create index if not exists proposal_events_org_created_idx
  on public.proposal_events (org_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Link público de aceite simples (só o hash do token)
-- ---------------------------------------------------------------------------
create table if not exists public.proposal_acceptance_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  proposal_id uuid not null,
  contact_id uuid references public.contacts(id) on delete set null,
  token_hash text not null unique
    check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  used_at timestamptz,
  accepted_name text,
  accepted_ip inet,
  accepted_user_agent text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint proposal_acceptance_links_proposal_org_fkey
    foreign key (proposal_id, org_id)
    references public.proposals(id, org_id) on delete cascade
);

comment on table public.proposal_acceptance_links is
  'Link de aceite simples da proposta. Token puro nunca é gravado (só SHA-256). Aceite simples não é assinatura eletrônica qualificada.';
comment on column public.proposal_acceptance_links.accepted_ip is
  'IP de quem confirmou o aceite pelo link, registrado pela edge function.';

create index if not exists proposal_acceptance_links_proposal_idx
  on public.proposal_acceptance_links (proposal_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 4. Serviço originado de proposta (idempotência da conversão)
-- ---------------------------------------------------------------------------
alter table public.client_services
  add column if not exists proposal_id uuid
    references public.proposals(id) on delete set null,
  add column if not exists declaration_code text;

comment on column public.client_services.proposal_id is
  'Proposta que originou o serviço na conversão (Bloco 7). Nulo = serviço cadastrado manualmente.';

create unique index if not exists client_services_proposal_declaration_idx
  on public.client_services (proposal_id, declaration_code)
  where proposal_id is not null and declaration_code is not null;

-- ---------------------------------------------------------------------------
-- 5. Checklist de entrada (onboarding)
-- ---------------------------------------------------------------------------
create table if not exists public.onboarding_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  proposal_id uuid references public.proposals(id) on delete set null,
  ordem integer not null check (ordem > 0),
  titulo text not null check (length(trim(titulo)) > 0),
  descricao text,
  prazo date,
  status text not null default 'pendente'
    check (status in ('pendente', 'concluida', 'dispensada')),
  concluida_em timestamptz,
  concluida_por uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.onboarding_items is
  'Checklist de entrada do cliente criado na conversão da proposta. Único por proposta+ordem: converter de novo não duplica.';

create unique index if not exists onboarding_items_proposal_ordem_idx
  on public.onboarding_items (proposal_id, ordem)
  where proposal_id is not null;
create index if not exists onboarding_items_org_status_prazo_idx
  on public.onboarding_items (org_id, status, prazo);
create index if not exists onboarding_items_company_idx
  on public.onboarding_items (company_id, ordem);

drop trigger if exists onboarding_items_touch_updated_at on public.onboarding_items;
create trigger onboarding_items_touch_updated_at
  before update on public.onboarding_items
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 6. RLS e grants das tabelas novas
-- ---------------------------------------------------------------------------
alter table public.proposal_events enable row level security;
alter table public.proposal_acceptance_links enable row level security;
alter table public.onboarding_items enable row level security;

revoke all on table public.proposal_events from public, anon, authenticated;
revoke all on table public.proposal_acceptance_links from public, anon, authenticated;
revoke all on table public.onboarding_items from public, anon, authenticated;
-- Trilha e links: membro lê, ninguém escreve direto (RPC/edge function).
grant select on table public.proposal_events to authenticated;
grant select on table public.proposal_acceptance_links to authenticated;
-- Checklist: membro lê, editor marca/dispensa (sem delete).
grant select, insert, update on table public.onboarding_items to authenticated;
grant all on table public.proposal_events to service_role;
grant all on table public.proposal_acceptance_links to service_role;
grant all on table public.onboarding_items to service_role;

drop policy if exists proposal_events_member_read on public.proposal_events;
create policy proposal_events_member_read on public.proposal_events
  for select to authenticated using (private.is_member(org_id));

drop policy if exists proposal_acceptance_links_member_read on public.proposal_acceptance_links;
create policy proposal_acceptance_links_member_read on public.proposal_acceptance_links
  for select to authenticated using (private.is_member(org_id));

drop policy if exists onboarding_items_member_read on public.onboarding_items;
create policy onboarding_items_member_read on public.onboarding_items
  for select to authenticated using (private.is_member(org_id));

drop policy if exists onboarding_items_editor_insert on public.onboarding_items;
create policy onboarding_items_editor_insert on public.onboarding_items
  for insert to authenticated
  with check (
    private.can_write(org_id)
    and exists (select 1 from public.companies c
                where c.id = company_id and c.org_id = onboarding_items.org_id)
  );

drop policy if exists onboarding_items_editor_update on public.onboarding_items;
create policy onboarding_items_editor_update on public.onboarding_items
  for update to authenticated
  using (private.can_write(org_id))
  with check (
    private.can_write(org_id)
    and exists (select 1 from public.companies c
                where c.id = company_id and c.org_id = onboarding_items.org_id)
  );

-- ---------------------------------------------------------------------------
-- 7. RPC: transição de status auditável
-- ---------------------------------------------------------------------------
create or replace function public.transition_proposal_status(
  _proposal_id uuid,
  _to_status text,
  _reason text default null,
  _accepted_by_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proposals%rowtype;
  item_count integer;
  today_sp date := (now() at time zone 'America/Sao_Paulo')::date;
  allowed boolean;
  old_status text;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if _to_status not in ('draft','review','issued','accepted','rejected','cancelled') then
    raise exception 'Status inválido: %', coalesce(_to_status, 'vazio');
  end if;
  select * into p from public.proposals where id = _proposal_id for update;
  if not found then raise exception 'Proposta não encontrada'; end if;
  if not private.can_write(p.org_id) then
    raise exception 'Seu perfil não pode alterar propostas neste escritório (exige admin ou analista aprovado)';
  end if;
  allowed := case p.status
    when 'draft' then _to_status in ('review','issued','cancelled')
    when 'review' then _to_status in ('draft','issued','cancelled')
    when 'issued' then _to_status in ('accepted','rejected','cancelled')
    when 'accepted' then _to_status = 'cancelled'
    else false
  end;
  old_status := p.status;
  if not allowed then
    raise exception 'Mudança de status de % para % não é permitida', p.status, _to_status;
  end if;
  if _to_status = 'issued' then
    select count(*) into item_count from public.proposal_items
     where proposal_id = p.id and org_id = p.org_id;
    if item_count < 1 then
      raise exception 'Salve a composição (ao menos uma declaração/competência) antes de emitir';
    end if;
  end if;
  if _to_status = 'accepted' and p.expires_on < today_sp then
    raise exception 'Proposta vencida em %: emita uma nova proposta em vez de registrar aceite fora da validade',
      to_char(p.expires_on, 'DD/MM/YYYY');
  end if;
  if _to_status = 'cancelled' and p.converted_at is not null then
    raise exception 'Proposta já convertida em empresa/serviços: cancele os serviços em Honorários antes de cancelar a proposta';
  end if;

  update public.proposals set
    status = _to_status,
    issued_at = case when _to_status = 'issued' then now() else issued_at end,
    expires_on = case when _to_status = 'issued' then today_sp + 10 else expires_on end,
    accepted_at = case when _to_status = 'accepted' then now() else accepted_at end,
    accepted_by_name = case when _to_status = 'accepted'
      then nullif(trim(coalesce(_accepted_by_name, '')), '') else accepted_by_name end,
    accepted_via = case when _to_status = 'accepted' then 'manual' else accepted_via end,
    rejected_at = case when _to_status = 'rejected' then now() else rejected_at end,
    cancelled_at = case when _to_status = 'cancelled' then now() else cancelled_at end,
    status_reason = case when _to_status in ('rejected','cancelled')
      then nullif(trim(coalesce(_reason, '')), '') else status_reason end
  where id = p.id and org_id = p.org_id
  returning * into p;

  insert into public.proposal_events(org_id, proposal_id, event_type, from_status, to_status, note, metadata)
  values (p.org_id, p.id,
          case when _to_status = 'accepted' then 'aceite' else 'status' end,
          old_status, _to_status,
          nullif(trim(coalesce(_reason, '')), ''),
          pg_catalog.jsonb_build_object(
            'accepted_by_name', p.accepted_by_name,
            'accepted_via', p.accepted_via,
            'expires_on', p.expires_on));

  return pg_catalog.to_jsonb(p);
end;
$$;
revoke all on function public.transition_proposal_status(uuid, text, text, text) from public, anon;
grant execute on function public.transition_proposal_status(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. RPCs: link de aceite (gerar/revogar). O token puro nasce no front,
--    aparece uma vez e nunca é gravado; aqui chega só o SHA-256.
-- ---------------------------------------------------------------------------
create or replace function public.create_proposal_acceptance_link(
  _proposal_id uuid,
  _token_hash text,
  _contact_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proposals%rowtype;
  link public.proposal_acceptance_links%rowtype;
  today_sp date := (now() at time zone 'America/Sao_Paulo')::date;
  link_expires timestamptz;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if _token_hash is null or _token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Hash do link inválido';
  end if;
  select * into p from public.proposals where id = _proposal_id for update;
  if not found then raise exception 'Proposta não encontrada'; end if;
  if not private.can_write(p.org_id) then
    raise exception 'Seu perfil não pode gerar link de aceite neste escritório (exige admin ou analista aprovado)';
  end if;
  if p.status <> 'issued' then
    raise exception 'Só proposta emitida tem link de aceite (status atual: %)', p.status;
  end if;
  if p.expires_on < today_sp then
    raise exception 'Proposta vencida em %: emita uma nova proposta antes de gerar link de aceite',
      to_char(p.expires_on, 'DD/MM/YYYY');
  end if;
  if _contact_id is not null and not exists (
    select 1 from public.contacts c
     where c.id = _contact_id and c.org_id = p.org_id and c.company_id = p.company_id
  ) then
    raise exception 'Contato não pertence à empresa da proposta';
  end if;
  -- Validade curta: no máximo 7 dias e nunca além do fim da validade da
  -- proposta (23:59:59 em São Paulo do expires_on).
  link_expires := least(
    now() + interval '7 days',
    ((p.expires_on + 1)::timestamp at time zone 'America/Sao_Paulo') - interval '1 second'
  );
  -- Um link ativo por proposta: gerar outro revoga o anterior.
  update public.proposal_acceptance_links
     set revoked_at = now()
   where proposal_id = p.id and org_id = p.org_id
     and revoked_at is null and used_at is null;
  insert into public.proposal_acceptance_links(org_id, proposal_id, contact_id, token_hash, expires_at)
  values (p.org_id, p.id, _contact_id, _token_hash, link_expires)
  returning * into link;
  insert into public.proposal_events(org_id, proposal_id, event_type, note, metadata)
  values (p.org_id, p.id, 'aceite_link_gerado', null,
          pg_catalog.jsonb_build_object('link_id', link.id, 'expires_at', link.expires_at, 'contact_id', _contact_id));
  return pg_catalog.to_jsonb(link) - 'token_hash';
end;
$$;
revoke all on function public.create_proposal_acceptance_link(uuid, text, uuid) from public, anon;
grant execute on function public.create_proposal_acceptance_link(uuid, text, uuid) to authenticated;

create or replace function public.revoke_proposal_acceptance_link(_link_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.proposal_acceptance_links%rowtype;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  select * into link from public.proposal_acceptance_links where id = _link_id for update;
  if not found then raise exception 'Link não encontrado'; end if;
  if not private.can_write(link.org_id) then
    raise exception 'Seu perfil não pode revogar link de aceite neste escritório';
  end if;
  if link.used_at is not null then
    raise exception 'Link já utilizado no aceite; não há o que revogar';
  end if;
  if link.revoked_at is null then
    update public.proposal_acceptance_links set revoked_at = now()
     where id = link.id returning * into link;
    insert into public.proposal_events(org_id, proposal_id, event_type, metadata)
    values (link.org_id, link.proposal_id, 'aceite_link_revogado',
            pg_catalog.jsonb_build_object('link_id', link.id));
  end if;
  return pg_catalog.to_jsonb(link) - 'token_hash';
end;
$$;
revoke all on function public.revoke_proposal_acceptance_link(uuid) from public, anon;
grant execute on function public.revoke_proposal_acceptance_link(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. RPC: conversão proposta aceita -> empresa (reuso) + serviços +
--    onboarding. Idempotente e sem gerar cobrança.
-- ---------------------------------------------------------------------------
create or replace function public.convert_proposal(
  _proposal_id uuid,
  _periodicidade text default 'avulso',
  _dia_vencimento integer default 10
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proposals%rowtype;
  comp public.companies%rowtype;
  today_sp date := (now() at time zone 'America/Sao_Paulo')::date;
  services_created integer := 0;
  services_existing integer := 0;
  onboarding_created integer := 0;
  onboarding_existing integer := 0;
  first_conversion boolean;
  snapshot jsonb;
  step record;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if _periodicidade not in ('mensal','trimestral','anual','avulso') then
    raise exception 'Periodicidade inválida: %', coalesce(_periodicidade, 'vazia');
  end if;
  if _dia_vencimento is null or _dia_vencimento < 1 or _dia_vencimento > 31 then
    raise exception 'Dia de vencimento deve ficar entre 1 e 31';
  end if;
  select * into p from public.proposals where id = _proposal_id for update;
  if not found then raise exception 'Proposta não encontrada'; end if;
  if not private.can_write(p.org_id) then
    raise exception 'Seu perfil não pode converter propostas neste escritório (exige admin ou analista aprovado)';
  end if;
  if p.status <> 'accepted' then
    raise exception 'Só proposta aceita pode ser convertida (status atual: %)', p.status;
  end if;
  select * into comp from public.companies
   where id = p.company_id and org_id = p.org_id;
  if not found then raise exception 'Empresa da proposta não encontrada no cadastro'; end if;
  if comp.is_demo then raise exception 'Empresa de demonstração não pode ser convertida'; end if;
  if comp.status <> 'ativa' then
    raise exception 'Empresa %: reative em Empresas antes de converter', comp.status;
  end if;
  if not exists (select 1 from public.proposal_items
                  where proposal_id = p.id and org_id = p.org_id) then
    raise exception 'Proposta sem itens de composição';
  end if;

  first_conversion := p.converted_at is null;

  -- Serviços: um por tipo de declaração, valor somado das competências.
  -- O índice único parcial (proposal_id, declaration_code) torna a
  -- repetição um no-op, mesmo com cliques simultâneos.
  with grouped as (
    select declaration_code,
           max(declaration_name) as declaration_name,
           count(*) as competencias,
           string_agg(competence, ', ' order by competence) as lista,
           sum(subtotal) as valor
      from public.proposal_items
     where proposal_id = p.id and org_id = p.org_id
     group by declaration_code
  ), inserted as (
    insert into public.client_services(
      org_id, company_id, servico, descricao, valor, periodicidade, ativo,
      dia_vencimento, mes_referencia, proposal_id, declaration_code)
    select p.org_id, comp.id, 'Regularização fiscal',
           g.declaration_name || ' — proposta ' || upper(left(p.id::text, 8))
             || ' (' || g.competencias || ' competência(s): ' || g.lista || ')',
           g.valor, _periodicidade, true, _dia_vencimento,
           case when _periodicidade in ('trimestral','anual')
                then extract(month from today_sp)::integer else null end,
           p.id, g.declaration_code
      from grouped g
    on conflict (proposal_id, declaration_code)
      where proposal_id is not null and declaration_code is not null
      do nothing
    returning id
  )
  select (select count(*) from inserted),
         (select count(*) from grouped) - (select count(*) from inserted)
    into services_created, services_existing;

  -- Checklist de entrada (mesmos passos de ONBOARDING_TEMPLATE no front).
  for step in
    select * from (values
      (1, 'Confirmar contato principal e canais',
       'Quem recebe documento, cobrança e aviso na empresa; cadastrar em Coleta de documentos > Contatos.', 1),
      (2, 'Solicitar documentos de entrada',
       'Contrato social e alterações, cartão CNPJ, documentos dos sócios e última declaração entregue. Usar o link de coleta.', 2),
      (3, 'Conferir certificado digital e procurações',
       'Validade do certificado e procurações no e-CAC/prefeitura. Nunca pedir senha ou arquivo do certificado por WhatsApp/e-mail.', 3),
      (4, 'Validar regime tributário, CNAE e cadastro',
       'Conferir regime vigente, CNAE principal/secundários, inscrições estadual e municipal no cadastro da empresa.', 5),
      (5, 'Configurar serviços e vencimento',
       'Revisar os serviços criados da proposta em Honorários (valor, periodicidade e dia de vencimento) antes de gerar a primeira cobrança.', 5),
      (6, 'Agendar reunião de início',
       'Alinhar escopo contratado, prazos de envio de documentos e canal oficial de atendimento.', 7),
      (7, 'Definir responsável interno e primeira entrega',
       'Responsável pela empresa, primeira competência acompanhada e primeira entrega combinada com o cliente.', 10)
    ) as t(ordem, titulo, descricao, prazo_dias)
  loop
    insert into public.onboarding_items(
      org_id, company_id, proposal_id, ordem, titulo, descricao, prazo)
    values (p.org_id, comp.id, p.id, step.ordem, step.titulo, step.descricao,
            today_sp + step.prazo_dias)
    on conflict (proposal_id, ordem) where proposal_id is not null do nothing;
    if found then onboarding_created := onboarding_created + 1;
    else onboarding_existing := onboarding_existing + 1; end if;
  end loop;

  snapshot := pg_catalog.jsonb_build_object(
    'company_id', comp.id,
    'company_action', 'reutilizar',
    'periodicidade', _periodicidade,
    'dia_vencimento', _dia_vencimento,
    'services_created', services_created,
    'services_existing', services_existing,
    'onboarding_created', onboarding_created,
    'onboarding_existing', onboarding_existing,
    'gera_cobranca', false,
    'converted_on', today_sp);

  update public.proposals set
    converted_at = coalesce(converted_at, now()),
    converted_company_id = comp.id,
    conversion_snapshot = snapshot
  where id = p.id and org_id = p.org_id
  returning * into p;

  if first_conversion or services_created > 0 or onboarding_created > 0 then
    insert into public.proposal_events(org_id, proposal_id, event_type, note, metadata)
    values (p.org_id, p.id, 'conversao',
            case when first_conversion then null else 'Conversão repetida (idempotente)' end,
            snapshot);
  end if;

  return snapshot || pg_catalog.jsonb_build_object(
    'proposal_id', p.id,
    'already_converted', not first_conversion,
    'converted_at', p.converted_at);
end;
$$;
revoke all on function public.convert_proposal(uuid, text, integer) from public, anon;
grant execute on function public.convert_proposal(uuid, text, integer) to authenticated;

commit;
