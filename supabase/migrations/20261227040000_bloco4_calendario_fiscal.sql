-- Bloco 4 — calendário fiscal homologado: colunas próprias de prazo.
--
-- PREPARADA, NÃO APLICADA. O front do Bloco 4 funciona sem esta migration:
-- os parâmetros de prazo vivem em rules.condicoes_aplicabilidade (jsonb).
-- Aplicar exige aprovação específica de Daniel. Ordem segura: aplicar a
-- migration e depois, numa etapa futura, o front passa a ler as colunas
-- (fiscalCalendar.ruleDeadlineParams já aceita os dois formatos).
--
-- O que ela faz:
-- 1. Colunas prorrogacao / dia_util_numero / mes_vencimento em rules, com
--    backfill a partir de condicoes_aplicabilidade.
-- 2. tipo_prazo passa a aceitar 'dia_util' (ex.: EFD-Contribuições, 10º dia
--    útil), hoje representado por condicoes.tipo_prazo_detalhe.
-- 3. guard_rules deixa de exigir dia_vencimento para regra verificada cujo
--    prazo é último dia útil / dia útil numerado (ECD, ECF, DCTFWeb...),
--    que hoje carregam dia_vencimento sentinela só para passar na trava.

alter table public.rules
  add column if not exists prorrogacao text
    check (prorrogacao is null or prorrogacao in ('posterga','antecipa','nenhuma')),
  add column if not exists dia_util_numero int
    check (dia_util_numero is null or dia_util_numero between 1 and 23),
  add column if not exists mes_vencimento int
    check (mes_vencimento is null or mes_vencimento between 1 and 12);

update public.rules set
  prorrogacao = coalesce(prorrogacao, condicoes_aplicabilidade->>'prorrogacao'),
  dia_util_numero = coalesce(dia_util_numero, nullif(condicoes_aplicabilidade->>'dia_util','')::int),
  mes_vencimento = coalesce(mes_vencimento, nullif(condicoes_aplicabilidade->>'mes_vencimento','')::int),
  tipo_prazo = case when condicoes_aplicabilidade->>'tipo_prazo_detalhe' = 'dia_util'
                    then 'dia_util' else tipo_prazo end
where condicoes_aplicabilidade is not null and condicoes_aplicabilidade <> '{}'::jsonb;

alter table public.rules drop constraint if exists rules_tipo_prazo_check;
alter table public.rules add constraint rules_tipo_prazo_check
  check (tipo_prazo in ('dia_fixo','dia_util','ultimo_dia_util','data_fixa','sem_prazo_cadastrado'));

-- Trava de verificação coerente com o tipo de prazo (substitui a exigência
-- genérica de dia_vencimento de database/0001_lovable_schema.sql).
create or replace function public.guard_rules() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if new.status = 'verificada' and (tg_op = 'INSERT' or old.status is distinct from 'verificada') then
    if not public.has_org_role(new.org_id, array['admin','revisor']::public.org_role[]) then
      raise exception 'Somente administradores ou revisores podem verificar regras';
    end if;
    if new.fonte_oficial_url is null or length(trim(new.fonte_oficial_url)) = 0 then
      raise exception 'Regra verificada exige fonte oficial';
    end if;
    if new.tipo_prazo in ('dia_fixo','data_fixa') and new.dia_vencimento is null then
      raise exception 'Regra verificada de dia fixo/data fixa exige dia de vencimento';
    end if;
    if new.tipo_prazo = 'dia_util' and coalesce(new.dia_util_numero,
        nullif(new.condicoes_aplicabilidade->>'dia_util','')::int) is null then
      raise exception 'Regra verificada de dia útil numerado exige o número do dia útil';
    end if;
    if new.tipo_prazo = 'data_fixa' and coalesce(new.mes_vencimento,
        nullif(new.condicoes_aplicabilidade->>'mes_vencimento','')::int) is null then
      raise exception 'Regra verificada de data fixa exige o mês do vencimento';
    end if;
    new.verificado_por := auth.uid();
    new.verificado_em := now();
  end if;
  if tg_op = 'UPDATE' and not public.can_write(new.org_id) then
    if (to_jsonb(new) - 'status' - 'verificado_por' - 'verificado_em' - 'updated_at')
       <> (to_jsonb(old) - 'status' - 'verificado_por' - 'verificado_em' - 'updated_at') then
      raise exception 'Revisores só podem alterar o status da regra';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_rules() from public, anon, authenticated;
