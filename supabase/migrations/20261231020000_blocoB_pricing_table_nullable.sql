-- Bloco B fix (31/12/2026, aplicado em produção durante a promoção):
-- orçamento nasce sem tabela de preços; pricing_table_id era NOT NULL e
-- save_budget_proposal falhava. Regularização continua exigindo tabela.
begin;
alter table public.proposals alter column pricing_table_id drop not null;
alter table public.proposals drop constraint if exists proposals_kind_pricing_check;
alter table public.proposals add constraint proposals_kind_pricing_check
  check (kind = 'orcamento' or pricing_table_id is not null);
commit;
