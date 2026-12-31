-- Baseline reconstruída no Bloco 2 (27/12/2026) a partir do schema real de
-- produção. Aplicada em produção em 09/12/2026 sem arquivo no repositório.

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

  -- honorarios_total é coluna gerada (subtotal + urgency_fee): fica travada pelos dois campos abaixo
  if new.company_id is distinct from old.company_id
     or new.pricing_table_id is distinct from old.pricing_table_id
     or new.created_by is distinct from old.created_by
     or new.subtotal is distinct from old.subtotal
     or new.urgency_applied is distinct from old.urgency_applied
     or new.urgency_fee is distinct from old.urgency_fee
     or new.official_penalties_total is distinct from old.official_penalties_total
     or new.calculation_snapshot is distinct from old.calculation_snapshot
     or new.issued_at is distinct from old.issued_at then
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

drop trigger if exists proposals_guard_lock on public.proposals;
create trigger proposals_guard_lock before update on public.proposals
  for each row execute function private.guard_proposal_lock();
