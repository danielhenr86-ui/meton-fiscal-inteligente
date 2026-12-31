-- Bloco B (31/12/2026) — orçamentos de abertura/alteração/baixa no funil.
-- PREPARADA, NÃO APLICADA nesta etapa. Preview não aplica migration.
--
-- O que ela faz:
--   1. proposals ganha kind ('regularizacao' | 'orcamento'). Orçamento é
--      proposta de verdade na MESMA tabela: mesmo funil, status, trilha
--      (proposal_events), link de aceite simples, follow-up D+7/D+9 e
--      conversão idempotente do Bloco 7 — sem sistema paralelo.
--   2. Orçamento pode nascer sem empresa cadastrada (abertura: o CNPJ
--      ainda não existe): company_id vira anulável SÓ para kind='orcamento'
--      (check garante regularização sempre com empresa). Prospecto fica em
--      prospect_name/document/contact; retrato completo do formulário em
--      budget_payload (form/costs/extras), totais recalculados no banco.
--   3. client_key (uuid gerado no navegador por rascunho) com índice único
--      parcial por org: clique duplo/reenvio do mesmo rascunho atualiza a
--      mesma proposta, nunca duplica.
--   4. RPC save_budget_proposal (security definer, private.can_write):
--      cria/atualiza orçamento em rascunho/revisão. Emitida em diante, o
--      conteúdo trava (guard_proposal_lock estendido aos campos novos).
--   5. transition_proposal_status: emitir orçamento não exige itens de
--      composição; validade usa validadeDias do formulário (1–90) ou 10.
--   6. convert_proposal ganha _company_id opcional: orçamento aceito
--      converte vinculando empresa cadastrada (selecionada na conversão
--      ou já vinculada), cria serviço do orçamento + mensalidade contábil
--      quando informada + checklist de entrada, idempotente pelo índice
--      único (proposal_id, declaration_code). NÃO cria empresa
--      automaticamente (CNPJ fictício poluiria o cadastro) e NÃO gera
--      cobrança.
--
-- Ordem segura de promoção (tudo com aprovação específica de Daniel):
--   1. Aplicar esta migration (aditiva; front atual ignora as colunas).
--   2. Publicar a edge function proposta-aceite atualizada
--      (verify_jwt = false, como já está) — ela passa a resumir orçamento.
--   3. Promover o front do Bloco B.
--   4. Conferir: salvar orçamento aparece no funil; salvar de novo não
--      duplica; emitir gera validade e follow-ups; link de aceite abre com
--      o resumo do orçamento, aceita uma vez e depois responde 410;
--      converter duas vezes cria serviço/checklist uma vez só; revisor lê
--      e não salva (can_write barra).
-- Rollback: voltar front e função; colunas podem ficar. Não dropar sem
-- exportar orçamentos aceitos (são a prova do aceite).

begin;

-- ---------------------------------------------------------------------------
-- 1. proposals: kind + campos do orçamento
-- ---------------------------------------------------------------------------
alter table public.proposals
  add column if not exists kind text not null default 'regularizacao'
    check (kind in ('regularizacao', 'orcamento')),
  add column if not exists budget_type text
    check (budget_type is null or budget_type in ('abertura', 'alteracao', 'baixa')),
  add column if not exists budget_payload jsonb,
  add column if not exists prospect_name text,
  add column if not exists prospect_document text,
  add column if not exists prospect_contact text,
  add column if not exists budget_total_inicial numeric(14,2)
    check (budget_total_inicial is null or budget_total_inicial >= 0),
  add column if not exists budget_mensalidade numeric(14,2)
    check (budget_mensalidade is null or budget_mensalidade >= 0),
  add column if not exists client_key uuid;

alter table public.proposals alter column company_id drop not null;

alter table public.proposals
  drop constraint if exists proposals_kind_company_check;
alter table public.proposals
  add constraint proposals_kind_company_check check (
    (kind = 'regularizacao' and company_id is not null)
    or (kind = 'orcamento' and budget_type is not null)
  );

comment on column public.proposals.kind is
  'regularizacao = proposta por competência (empresa obrigatória); orcamento = abertura/alteração/baixa (prospecto, empresa opcional até a conversão).';
comment on column public.proposals.budget_payload is
  'Retrato do formulário do orçamento (form/costs/extras). Totais são recalculados no banco em save_budget_proposal.';
comment on column public.proposals.client_key is
  'Chave de idempotência gerada no navegador por rascunho: reenvio atualiza a mesma proposta.';

create unique index if not exists proposals_org_client_key_idx
  on public.proposals (org_id, client_key)
  where client_key is not null;
create index if not exists proposals_org_kind_status_idx
  on public.proposals (org_id, kind, status, expires_on);

-- ---------------------------------------------------------------------------
-- 2. Trava de conteúdo estendida aos campos do orçamento
-- ---------------------------------------------------------------------------
create or replace function private.guard_proposal_lock()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if new.org_id is distinct from old.org_id then
    raise exception 'O escritório (org_id) de uma proposta não pode mudar' using errcode = 'check_violation';
  end if;

  if old.status in ('draft', 'review') then
    if new.status not in ('draft', 'review', 'issued', 'cancelled') then
      raise exception 'Proposta em % só pode ir para rascunho, revisão, emitida ou cancelada', old.status using errcode = 'check_violation';
    end if;
    return new;
  end if;

  -- honorarios_total é coluna gerada (subtotal + urgency_fee): fica travada pelos dois campos abaixo.
  -- company_id só pode mudar na conversão de orçamento ainda sem empresa
  -- (accepted -> converted_company_id); fora isso, travado como antes.
  if (new.company_id is distinct from old.company_id
      and not (old.kind = 'orcamento' and old.company_id is null
               and old.status = 'accepted' and new.converted_company_id is not null
               and new.company_id = new.converted_company_id))
     or new.pricing_table_id is distinct from old.pricing_table_id
     or new.created_by is distinct from old.created_by
     or new.subtotal is distinct from old.subtotal
     or new.urgency_applied is distinct from old.urgency_applied
     or new.urgency_fee is distinct from old.urgency_fee
     or new.official_penalties_total is distinct from old.official_penalties_total
     or new.calculation_snapshot is distinct from old.calculation_snapshot
     or new.issued_at is distinct from old.issued_at
     or new.kind is distinct from old.kind
     or new.budget_type is distinct from old.budget_type
     or new.budget_payload is distinct from old.budget_payload
     or new.prospect_name is distinct from old.prospect_name
     or new.budget_total_inicial is distinct from old.budget_total_inicial
     or new.budget_mensalidade is distinct from old.budget_mensalidade
     or new.client_key is distinct from old.client_key then
    raise exception 'Proposta % está travada: cliente e valores não podem mudar', old.status using errcode = 'check_violation';
  end if;

  if new.status is distinct from old.status then
    if not ((old.status = 'issued' and new.status in ('accepted', 'rejected', 'cancelled'))
         or (old.status = 'accepted' and new.status = 'cancelled')) then
      raise exception 'Mudança de status de % para % não é permitida', old.status, new.status using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$function$;
revoke all on function private.guard_proposal_lock() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. RPC: salvar orçamento no funil (cria ou atualiza rascunho, idempotente)
-- ---------------------------------------------------------------------------
create or replace function public.save_budget_proposal(
  _org_id uuid,
  _client_key uuid,
  _payload jsonb,
  _company_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  form jsonb := coalesce(_payload -> 'form', '{}'::jsonb);
  tipo text := form ->> 'tipo';
  cliente text := nullif(trim(coalesce(form ->> 'cliente', '')), '');
  honorarios numeric;
  custas numeric;
  mensalidade numeric;
  p public.proposals%rowtype;
  created boolean := false;
  today_sp date := (now() at time zone 'America/Sao_Paulo')::date;
  validade integer;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if _org_id is null or not private.can_write(_org_id) then
    raise exception 'Seu perfil não pode salvar orçamentos neste escritório (exige admin ou analista aprovado)';
  end if;
  if _client_key is null then raise exception 'Chave do rascunho ausente'; end if;
  if tipo not in ('abertura', 'alteracao', 'baixa') then
    raise exception 'Tipo de orçamento inválido: %', coalesce(tipo, 'vazio');
  end if;
  if cliente is null then
    raise exception 'Informe o cliente/prospecto antes de salvar o orçamento no funil';
  end if;
  if _company_id is not null and not exists (
    select 1 from public.companies c where c.id = _company_id and c.org_id = _org_id
  ) then
    raise exception 'Empresa vinculada não pertence a este escritório';
  end if;

  -- Totais recalculados no banco a partir do payload (nunca confiar no
  -- total que veio do navegador). Valores aceitam número ou texto pt-BR.
  select coalesce(sum(greatest(0, private.budget_num(x ->> 'amount'))), 0)
    into custas
    from pg_catalog.jsonb_array_elements(coalesce(_payload -> 'costs', '[]'::jsonb)) x;
  select greatest(0, private.budget_num(form ->> 'honorarioServico'))
       + coalesce(sum(greatest(0, private.budget_num(x ->> 'amount'))), 0)
    into honorarios
    from pg_catalog.jsonb_array_elements(coalesce(_payload -> 'extras', '[]'::jsonb)) x;
  mensalidade := greatest(0, private.budget_num(form ->> 'mensalidade'));
  validade := least(90, greatest(1,
    coalesce(nullif(form ->> 'validadeDias', '')::integer, 10)));

  insert into public.proposals(
    org_id, company_id, kind, budget_type, budget_payload,
    prospect_name, prospect_document, prospect_contact,
    subtotal, urgency_applied, urgency_fee,
    budget_total_inicial, budget_mensalidade, client_key,
    status, expires_on, calculation_snapshot)
  values (
    _org_id, _company_id, 'orcamento', tipo, _payload,
    cliente,
    nullif(trim(coalesce(form ->> 'documento', '')), ''),
    nullif(trim(coalesce(form ->> 'contato', '')), ''),
    honorarios, false, 0,
    custas + honorarios, mensalidade, _client_key,
    'draft', today_sp + validade,
    pg_catalog.jsonb_build_object('origem', 'orcamento_abertura_alteracao_baixa',
      'custas_estimadas', custas, 'honorarios', honorarios,
      'mensalidade', mensalidade))
  on conflict (org_id, client_key) where client_key is not null do nothing
  returning * into p;

  if p.id is null then
    -- Reenvio do mesmo rascunho: atualiza a mesma proposta se ainda
    -- editável; emitida em diante, devolve a existente sem tocar.
    select * into p from public.proposals
     where org_id = _org_id and client_key = _client_key for update;
    if p.kind <> 'orcamento' then
      raise exception 'Chave de rascunho já usada por outra proposta';
    end if;
    if p.status in ('draft', 'review') then
      update public.proposals set
        company_id = _company_id,
        budget_type = tipo,
        budget_payload = _payload,
        prospect_name = cliente,
        prospect_document = nullif(trim(coalesce(form ->> 'documento', '')), ''),
        prospect_contact = nullif(trim(coalesce(form ->> 'contato', '')), ''),
        subtotal = honorarios,
        budget_total_inicial = custas + honorarios,
        budget_mensalidade = mensalidade,
        expires_on = today_sp + validade,
        calculation_snapshot = pg_catalog.jsonb_build_object(
          'origem', 'orcamento_abertura_alteracao_baixa',
          'custas_estimadas', custas, 'honorarios', honorarios,
          'mensalidade', mensalidade),
        updated_at = now()
      where id = p.id and org_id = p.org_id
      returning * into p;
    end if;
  else
    created := true;
    insert into public.proposal_events(org_id, proposal_id, event_type, to_status, note, metadata)
    values (p.org_id, p.id, 'status', 'draft',
            'Orçamento de ' || tipo || ' salvo no funil',
            pg_catalog.jsonb_build_object('kind', 'orcamento', 'budget_type', tipo,
              'total_inicial', p.budget_total_inicial));
  end if;

  return pg_catalog.to_jsonb(p) || pg_catalog.jsonb_build_object('created', created);
end;
$$;
revoke all on function public.save_budget_proposal(uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function public.save_budget_proposal(uuid, uuid, jsonb, uuid) to authenticated;

-- Número do formulário (texto pt-BR ou número JSON) -> numeric seguro.
create or replace function private.budget_num(value text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when value is null or trim(value) = '' then 0
    when trim(value) ~ '^-?[0-9]+(\.[0-9]+)?$' then trim(value)::numeric
    when replace(replace(trim(value), '.', ''), ',', '.') ~ '^-?[0-9]+(\.[0-9]+)?$'
      then replace(replace(trim(value), '.', ''), ',', '.')::numeric
    else 0
  end;
$$;
revoke all on function private.budget_num(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Transição: emitir orçamento sem itens; validade do formulário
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
  validade integer := 10;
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
  if _to_status = 'issued' and p.kind = 'regularizacao' then
    select count(*) into item_count from public.proposal_items
     where proposal_id = p.id and org_id = p.org_id;
    if item_count < 1 then
      raise exception 'Salve a composição (ao menos uma declaração/competência) antes de emitir';
    end if;
  end if;
  if _to_status = 'issued' and p.kind = 'orcamento' then
    if p.budget_payload is null or p.prospect_name is null then
      raise exception 'Salve o orçamento no funil antes de emitir';
    end if;
    validade := least(90, greatest(1, coalesce(
      nullif(p.budget_payload -> 'form' ->> 'validadeDias', '')::integer, 10)));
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
    expires_on = case when _to_status = 'issued' then today_sp + validade else expires_on end,
    accepted_at = case when _to_status = 'accepted' then now() else accepted_at end,
    accepted_by_name = case when _to_status = 'accepted'
      then nullif(trim(coalesce(_accepted_by_name, '')), '') else accepted_by_name end,
    accepted_via = case when _to_status = 'accepted' then 'manual' else accepted_via end,
    rejected_at = case when _to_status = 'rejected' then now() else rejected_at end,
    cancelled_at = case when _to_status = 'cancelled' then now() else cancelled_at end,
    status_reason = case when _to_status in ('rejected','cancelled')
      then nullif(trim(coalesce(_reason, '')), '') else status_reason end,
    updated_at = now()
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
-- 5. Conversão com empresa selecionável (orçamento) — idempotente
-- ---------------------------------------------------------------------------
drop function if exists public.convert_proposal(uuid, text, integer);

create or replace function public.convert_proposal(
  _proposal_id uuid,
  _periodicidade text default 'avulso',
  _dia_vencimento integer default 10,
  _company_id uuid default null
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
  target_company uuid;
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

  target_company := coalesce(p.company_id, _company_id);
  if p.kind = 'regularizacao' and _company_id is not null
     and _company_id <> p.company_id then
    raise exception 'Proposta de regularização converte para a empresa já vinculada';
  end if;
  if target_company is null then
    raise exception 'Vincule uma empresa cadastrada para converter o orçamento (cadastre a empresa após a abertura e selecione na conversão). Nenhuma empresa é criada automaticamente.';
  end if;
  select * into comp from public.companies
   where id = target_company and org_id = p.org_id;
  if not found then raise exception 'Empresa da proposta não encontrada no cadastro'; end if;
  if comp.is_demo then raise exception 'Empresa de demonstração não pode ser convertida'; end if;
  if comp.status <> 'ativa' then
    raise exception 'Empresa %: reative em Empresas antes de converter', comp.status;
  end if;
  if p.kind = 'regularizacao' and not exists (
    select 1 from public.proposal_items
     where proposal_id = p.id and org_id = p.org_id) then
    raise exception 'Proposta sem itens de composição';
  end if;

  first_conversion := p.converted_at is null;

  if p.kind = 'orcamento' then
    -- Serviço do orçamento + mensalidade contábil (se informada).
    with wanted as (
      select 'orcamento_' || p.budget_type as declaration_code,
             case p.budget_type
               when 'abertura' then 'Abertura de empresa'
               when 'alteracao' then 'Alteração cadastral / contratual'
               else 'Baixa de empresa' end as servico,
             p.honorarios_total as valor,
             _periodicidade as periodicidade
      union all
      select 'mensalidade_contabil', 'Contabilidade mensal',
             p.budget_mensalidade, 'mensal'
       where coalesce(p.budget_mensalidade, 0) > 0
    ), inserted as (
      insert into public.client_services(
        org_id, company_id, servico, descricao, valor, periodicidade, ativo,
        dia_vencimento, mes_referencia, proposal_id, declaration_code)
      select p.org_id, comp.id, w.servico,
             w.servico || ' — proposta ' || upper(left(p.id::text, 8)),
             w.valor, w.periodicidade, true, _dia_vencimento,
             case when w.periodicidade in ('trimestral','anual')
                  then extract(month from today_sp)::integer else null end,
             p.id, w.declaration_code
        from wanted w
      on conflict (proposal_id, declaration_code)
        where proposal_id is not null and declaration_code is not null
        do nothing
      returning id
    )
    select (select count(*) from inserted),
           (select count(*) from wanted) - (select count(*) from inserted)
      into services_created, services_existing;
  else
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
  end if;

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
    'kind', p.kind,
    'periodicidade', _periodicidade,
    'dia_vencimento', _dia_vencimento,
    'services_created', services_created,
    'services_existing', services_existing,
    'onboarding_created', onboarding_created,
    'onboarding_existing', onboarding_existing,
    'gera_cobranca', false,
    'converted_on', today_sp);

  update public.proposals set
    company_id = comp.id,
    converted_at = coalesce(converted_at, now()),
    converted_company_id = comp.id,
    conversion_snapshot = snapshot,
    updated_at = now()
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
revoke all on function public.convert_proposal(uuid, text, integer, uuid) from public, anon;
grant execute on function public.convert_proposal(uuid, text, integer, uuid) to authenticated;

commit;
