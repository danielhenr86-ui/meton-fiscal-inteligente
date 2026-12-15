create or replace function public.save_proposal_composition(
  _proposal_id uuid,
  _items jsonb,
  _urgency_applied boolean default false
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  target_org uuid; target_pricing_table uuid; fixed_urgency_fee numeric(14,2);
  applied_urgency_fee numeric(14,2); calculated_subtotal numeric(14,2):=0;
  item_count integer:=0; item_record jsonb; item_code text; item_competence text;
  item_label text; item_price numeric(14,2); result_snapshot jsonb;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if _items is null or pg_catalog.jsonb_typeof(_items) is distinct from 'array' then
    raise exception 'A composição deve ser enviada como uma lista de itens';
  end if;
  if pg_catalog.jsonb_array_length(_items)<1 or pg_catalog.jsonb_array_length(_items)>300 then
    raise exception 'Informe de 1 a 300 itens para a composição';
  end if;
  select p.org_id,p.pricing_table_id,pt.urgency_fee into target_org,target_pricing_table,fixed_urgency_fee
  from public.proposals p join public.pricing_tables pt on pt.id=p.pricing_table_id and pt.org_id=p.org_id
  where p.id=_proposal_id and p.status in ('draft','review') for update of p;
  if not found then raise exception 'Proposta não encontrada ou não está em edição'; end if;
  if not private.can_write(target_org) then raise exception 'Seu perfil não pode editar propostas neste escritório'; end if;
  delete from public.proposal_items where proposal_id=_proposal_id and org_id=target_org;
  for item_record in select value from pg_catalog.jsonb_array_elements(_items) loop
    item_code:=item_record->>'declaration_code'; item_competence:=item_record->>'competence';
    if item_code is null or item_code !~ '^[a-z0-9_]+$' then raise exception 'Código de declaração inválido'; end if;
    if item_competence is null or item_competence !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
      raise exception 'Competência inválida: %',coalesce(item_competence,'vazia');
    end if;
    select pi.declaration_name,pi.price_per_competence into item_label,item_price
    from public.pricing_items pi where pi.org_id=target_org and pi.pricing_table_id=target_pricing_table and pi.declaration_code=item_code;
    if not found then raise exception 'Tipo de declaração % não existe na tabela vinculada',item_code; end if;
    insert into public.proposal_items(org_id,proposal_id,declaration_code,declaration_name,competence,unit_price,subtotal,official_penalty_amount,penalty_source)
    values(target_org,_proposal_id,item_code,item_label,item_competence,item_price,item_price,null,'not_identified');
    calculated_subtotal:=calculated_subtotal+item_price; item_count:=item_count+1;
  end loop;
  applied_urgency_fee:=case when coalesce(_urgency_applied,false) then fixed_urgency_fee else 0 end;
  result_snapshot:=pg_catalog.jsonb_build_object('subtotal',calculated_subtotal,'urgency_applied',coalesce(_urgency_applied,false),'urgency_fee',applied_urgency_fee,'honorarios_total',calculated_subtotal+applied_urgency_fee,'official_penalties_total',null,'item_count',item_count);
  update public.proposals set subtotal=calculated_subtotal,urgency_applied=coalesce(_urgency_applied,false),urgency_fee=applied_urgency_fee,official_penalties_total=null,
    calculation_snapshot=pg_catalog.jsonb_build_object('version','proposal-composition-v1','pricing_table_id',target_pricing_table,'items',_items,'result',result_snapshot,'notice','Valores sujeitos à conferência do contador responsável.')
  where id=_proposal_id and org_id=target_org;
  insert into public.proposal_calculation_logs(org_id,proposal_id,performed_by,calculation_version,input_snapshot,result_snapshot)
  values(target_org,_proposal_id,auth.uid(),'proposal-composition-v1',pg_catalog.jsonb_build_object('pricing_table_id',target_pricing_table,'items',_items,'urgency_applied',coalesce(_urgency_applied,false)),result_snapshot);
  return result_snapshot;
end;
$$;
revoke all on function public.save_proposal_composition(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_proposal_composition(uuid,jsonb,boolean) to authenticated;
