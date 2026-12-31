-- Bloco 6 (27/12/2026) — honorários de verdade. PREPARADA, NÃO APLICADA
-- nesta etapa.
--
-- O que ela faz:
--   1. client_services ganha dia_vencimento (1-31, limitado ao fim do mês
--      na geração) e mes_referencia (mês âncora de trimestral/anual).
--   2. fee_charges ganha vínculo com o serviço e a competência
--      (client_service_id + competencia 'AAAA-MM'), origem, baixa completa
--      (pago_em, valor_pago, forma_pagamento) e campos de gateway
--      (gateway_provedor, gateway_charge_id, link_boleto, pix_copia_cola).
--      Índice único parcial (client_service_id, competencia) torna a
--      geração mensal idempotente: gerar de novo não duplica, e cobrança
--      cancelada bloqueia a recriação automática.
--   3. billing_settings: configuração de cobrança por escritório — chave
--      PIX, nome/cidade do recebedor (BR Code), multa e juros de atraso e
--      provedor de gateway. A chave PIX sai do código do front. Credencial
--      de gateway NÃO fica nesta tabela nem no front: vai como secret da
--      edge function (Supabase Vault/secrets), nunca em coluna legível.
--   4. Fecha grants de anon nas tabelas financeiras (a RLS já barrava).
--
-- Segurança: membros leem; editores (private.can_write) escrevem cobranças
-- e serviços (policies existentes); billing_settings só admin escreve,
-- porque muda para onde o dinheiro do cliente vai.
--
-- Ordem segura de aplicação (tudo com aprovação específica de Daniel):
--   1. Aplicar esta migration. É aditiva: colunas novas têm default ou são
--      anuláveis, tabela nova nasce vazia e o front atual não a lê;
--      aplicar antes da promoção do front do Bloco 6 não quebra nada.
--   2. Publicar as edge functions emitir-cobranca (verify_jwt = true) e
--      billing-webhook (verify_jwt = false, autenticada pelo token do
--      provedor) SOMENTE se Daniel for usar gateway; sem secret
--      ASAAS_API_KEY a emissão responde 501 claro e nada é cobrado.
--   3. Promover o front do Bloco 6 e, em Honorários, preencher a
--      configuração de cobrança (chave PIX etc.) — sem ela, o front não
--      inventa chave: mostra o aviso de configuração pendente.
--   4. Conferir: gerar a competência duas vezes cria uma cobrança só por
--      serviço; PIX copia-e-cola abre no app do banco com valor exato;
--      baixa em lote grava pago_em/valor_pago; anon sem select nas
--      tabelas financeiras.
-- Rollback: voltar o front; colunas/tabela podem ficar sem afetar o
-- restante. Não dropar sem exportar fee_charges/billing_settings antes.

begin;

-- ---------------------------------------------------------------------------
-- 1. Serviços: dia de vencimento e mês de referência
-- ---------------------------------------------------------------------------
alter table public.client_services
  add column if not exists dia_vencimento integer not null default 10
    check (dia_vencimento between 1 and 31),
  add column if not exists mes_referencia integer
    check (mes_referencia between 1 and 12);

comment on column public.client_services.dia_vencimento is
  'Dia do mês em que a cobrança gerada vence (limitado ao último dia do mês).';
comment on column public.client_services.mes_referencia is
  'Mês âncora (1-12) de serviço trimestral/anual; nulo equivale a janeiro.';

-- ---------------------------------------------------------------------------
-- 2. Cobranças: competência, origem, baixa e gateway
-- ---------------------------------------------------------------------------
alter table public.fee_charges
  add column if not exists client_service_id uuid
    references public.client_services(id) on delete set null,
  add column if not exists competencia text
    check (competencia ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  add column if not exists origem text not null default 'manual'
    check (origem in ('manual', 'geracao_automatica', 'gateway')),
  add column if not exists pago_em date,
  add column if not exists valor_pago numeric(14,2)
    check (valor_pago is null or valor_pago >= 0),
  add column if not exists forma_pagamento text
    check (forma_pagamento is null or forma_pagamento in
      ('pix', 'boleto', 'transferencia', 'cartao', 'dinheiro', 'outro')),
  add column if not exists gateway_provedor text,
  add column if not exists gateway_charge_id text,
  add column if not exists link_boleto text,
  add column if not exists pix_copia_cola text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

comment on column public.fee_charges.competencia is
  'Competência AAAA-MM da cobrança gerada a partir do serviço.';
comment on column public.fee_charges.pago_em is
  'Data do recebimento (baixa), distinta do vencimento.';
comment on column public.fee_charges.valor_pago is
  'Valor efetivamente recebido, pode diferir do valor cobrado (multa/juros/desconto).';

-- Geração idempotente: um serviço gera no máximo uma cobrança por
-- competência, inclusive se a primeira foi cancelada.
create unique index if not exists fee_charges_servico_competencia_idx
  on public.fee_charges (client_service_id, competencia)
  where client_service_id is not null and competencia is not null;

create index if not exists fee_charges_org_status_vencimento_idx
  on public.fee_charges (org_id, status, vencimento);

create index if not exists fee_charges_gateway_charge_idx
  on public.fee_charges (gateway_provedor, gateway_charge_id)
  where gateway_charge_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Configuração de cobrança do escritório (chave PIX fora do código)
-- ---------------------------------------------------------------------------
create table if not exists public.billing_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  pix_chave text,
  pix_nome text,
  pix_cidade text,
  multa_percentual numeric(5,2) not null default 2
    check (multa_percentual between 0 and 20),
  juros_mensal_percentual numeric(5,2) not null default 1
    check (juros_mensal_percentual between 0 and 20),
  gateway_provedor text not null default 'nenhum'
    check (gateway_provedor in ('nenhum', 'asaas', 'outro')),
  gateway_ativo boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

comment on table public.billing_settings is
  'Configuração de cobrança por escritório. Sem credencial de gateway: a chave da API vive como secret da edge function.';
comment on column public.billing_settings.pix_chave is
  'Chave PIX do escritório usada no copia-e-cola e nas mensagens de cobrança.';

alter table public.billing_settings enable row level security;

drop policy if exists billing_settings_read on public.billing_settings;
create policy billing_settings_read on public.billing_settings
  for select to authenticated
  using (private.is_member(org_id));

-- Só admin muda para onde o dinheiro vai.
drop policy if exists billing_settings_admin_write on public.billing_settings;
create policy billing_settings_admin_write on public.billing_settings
  for all to authenticated
  using (
    exists (
      select 1 from public.memberships m
      where m.org_id = billing_settings.org_id
        and m.user_id = auth.uid()
        and m.approved
        and m.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.memberships m
      where m.org_id = billing_settings.org_id
        and m.user_id = auth.uid()
        and m.approved
        and m.role = 'admin'
    )
  );

revoke all on public.billing_settings from anon, public;
grant select, insert, update, delete on public.billing_settings to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Grants de anon nas tabelas financeiras (RLS já barrava)
-- ---------------------------------------------------------------------------
revoke all on public.client_services from anon, public;
revoke all on public.fee_charges from anon, public;
revoke all on public.financial_history from anon, public;

commit;
