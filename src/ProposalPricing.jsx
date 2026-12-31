import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {supabase} from './supabase';
import {BadgeDollarSign,CalendarDays,CheckCircle2,Plus,RefreshCw,Trash2,FileText,LockKeyhole} from 'lucide-react';

const money=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const today=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const codeFor=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
const statusLabel={draft:'Rascunho',active:'Vigente',archived:'Arquivada'};

export default function ProposalPricing({org,role,approved,notify,showError}){
 const [tables,setTables]=useState([]);
 const [items,setItems]=useState([]);
 const [selectedId,setSelectedId]=useState('');
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [editing,setEditing]=useState(null);
 const [metaOpen,setMetaOpen]=useState(false);
 const admin=role==='admin'&&approved!==false;
 const selected=useMemo(()=>tables.find(t=>t.id===selectedId)||null,[tables,selectedId]);
 const selectedItems=useMemo(()=>items.filter(i=>i.pricing_table_id===selectedId).sort((a,b)=>a.declaration_name.localeCompare(b.declaration_name,'pt-BR')),[items,selectedId]);
 const canEdit=admin&&selected?.status==='draft';

 const load=useCallback(async()=>{
  if(!org)return;
  setLoading(true);
  const {data:tableRows,error:tableError}=await supabase.from('pricing_tables').select('*').eq('org_id',org).order('version',{ascending:false});
  if(tableError){showError('Não foi possível carregar as tabelas de preços: '+tableError.message);setLoading(false);return;}
  const {data:itemRows,error:itemError}=await supabase.from('pricing_items').select('*').eq('org_id',org);
  if(itemError){showError('Não foi possível carregar os itens de preços: '+itemError.message);setLoading(false);return;}
  const nextTables=tableRows||[],nextItems=itemRows||[];
  setTables(nextTables);setItems(nextItems);
  setSelectedId(old=>nextTables.some(t=>t.id===old)?old:(nextTables.find(t=>t.status==='active')||nextTables[0])?.id||'');
  setLoading(false);
 },[org,showError]);

 useEffect(()=>{load()},[load]);

 async function createDraft(){
  if(!admin||saving)return;
  setSaving(true);
  try{
   const latest=[...tables].sort((a,b)=>b.version-a.version)[0];
   const source=tables.find(t=>t.status==='active')||latest;
   const payload={org_id:org,name:source?.name||'Tabela padrão MetOn',version:(latest?.version||0)+1,status:'draft',valid_from:today(),urgency_fee:Number(source?.urgency_fee||0)};
   const {data:created,error}=await supabase.from('pricing_tables').insert(payload).select('*').single();
   if(error)throw error;
   if(source){
    const sourceItems=items.filter(i=>i.pricing_table_id===source.id);
    if(sourceItems.length){
     const copies=sourceItems.map(i=>({org_id:org,pricing_table_id:created.id,declaration_code:i.declaration_code,declaration_name:i.declaration_name,price_per_competence:i.price_per_competence}));
     const {error:copyError}=await supabase.from('pricing_items').insert(copies);
     if(copyError)throw new Error('Rascunho criado, mas a cópia dos preços falhou: '+copyError.message);
    }
   }
   await load();setSelectedId(created.id);notify(source?'Nova versão criada com cópia dos preços anteriores.':'Rascunho inicial criado.');
  }catch(error){showError(error.message||'Não foi possível criar a tabela de preços.');await load();}
  finally{setSaving(false);}
 }

 async function saveItem(event){
  event.preventDefault();
  if(!canEdit||saving)return;
  const form=new FormData(event.currentTarget);
  const name=String(form.get('declaration_name')||'').trim();
  const code=codeFor(form.get('declaration_code')||name);
  const price=Number(String(form.get('price_per_competence')||'').replace(',','.'));
  if(!name||!code){showError('Informe a descrição e o código do tipo de declaração.');return;}
  if(!Number.isFinite(price)||price<0){showError('Informe um preço válido, igual ou maior que zero.');return;}
  setSaving(true);
  const payload={org_id:org,pricing_table_id:selectedId,declaration_code:code,declaration_name:name,price_per_competence:price};
  const query=editing?.id
   ?supabase.from('pricing_items').update(payload).eq('id',editing.id).eq('org_id',org)
   :supabase.from('pricing_items').upsert(payload,{onConflict:'pricing_table_id,declaration_code'});
  const {error}=await query;
  setSaving(false);
  if(error){showError(error.message);return;}
  setEditing(null);notify(editing?.id?'Preço atualizado.':'Tipo de declaração cadastrado.');await load();
 }

 async function removeItem(item){
  if(!canEdit||!window.confirm('Remover este tipo de declaração do rascunho?'))return;
  const {error}=await supabase.from('pricing_items').delete().eq('id',item.id).eq('org_id',org);
  if(error)showError(error.message);else{notify('Item removido.');await load();}
 }

 async function saveMetadata(event){
  event.preventDefault();
  if(!canEdit)return;
  const form=new FormData(event.currentTarget);
  const name=String(form.get('name')||'').trim();
  const validFrom=String(form.get('valid_from')||'');
  const validUntil=String(form.get('valid_until')||'')||null;
  const urgencyFee=Number(String(form.get('urgency_fee')||'0').replace(',','.'));
  if(!name||!validFrom||!Number.isFinite(urgencyFee)||urgencyFee<0){showError('Revise nome, vigência e taxa de urgência.');return;}
  if(validUntil&&validUntil<validFrom){showError('A validade final não pode ser anterior à inicial.');return;}
  setSaving(true);
  const {error}=await supabase.from('pricing_tables').update({name,valid_from:validFrom,valid_until:validUntil,urgency_fee:urgencyFee}).eq('id',selectedId).eq('org_id',org);
  setSaving(false);
  if(error){showError(error.message);return;}
  setMetaOpen(false);notify('Dados da tabela atualizados.');await load();
 }

 async function activate(){
  if(!canEdit||!selectedItems.length||saving)return;
  if(!window.confirm('Ativar esta versão? A tabela vigente será arquivada e ficará imutável.'))return;
  setSaving(true);
  const {error}=await supabase.rpc('activate_pricing_table',{_pricing_table_id:selectedId});
  setSaving(false);
  if(error){showError('Não foi possível ativar a tabela: '+error.message);return;}
  notify('Tabela de preços ativada. A versão anterior foi arquivada.');await load();
 }

 if(loading)return <div className="panel"><p>Carregando tabelas de preços...</p></div>;
 return <>
  <div className="section-head"><div><span className="eyebrow">MÓDULO 1 · PROPOSTAS</span><h2>Precificação de propostas</h2><p>Gerencie versões de preços por tipo de declaração e competência mensal.</p></div><div className="section-action"><button className="primary" onClick={createDraft} disabled={!admin||saving}><Plus size={16}/> {tables.length?'Criar nova versão':'Criar tabela inicial'}</button></div></div>
  {!admin&&<div className="note"><LockKeyhole size={15}/> Acesso de consulta. Somente administradores podem cadastrar ou alterar preços.</div>}
  <div className="proposal-pricing-layout">
   <section className="panel">
    <div className="panel-title"><h3>Versões cadastradas</h3><button className="icon-button" title="Atualizar" onClick={load}><RefreshCw size={16}/></button></div>
    {!tables.length?<div className="empty"><BadgeDollarSign size={30}/><strong>Nenhuma tabela cadastrada</strong><span>Crie a primeira tabela para definir os honorários por declaração.</span></div>:<div className="pricing-version-list">{tables.map(table=><button type="button" key={table.id} className={'pricing-version '+(selectedId===table.id?'active':'')} onClick={()=>setSelectedId(table.id)}><span><b>{table.name}</b><small>Versão {table.version} · {new Date(table.valid_from+'T12:00:00').toLocaleDateString('pt-BR')}</small></span><span className={'pricing-status '+table.status}>{statusLabel[table.status]}</span></button>)}</div>}
   </section>
   <section className="panel pricing-detail">
    {!selected?<div className="empty"><FileText size={30}/><strong>Selecione uma tabela</strong><span>Os preços e a vigência serão exibidos aqui.</span></div>:<>
     <div className="panel-title"><div><span className="eyebrow">VERSÃO {selected.version}</span><h3>{selected.name}</h3><p className="muted">Vigência a partir de {new Date(selected.valid_from+'T12:00:00').toLocaleDateString('pt-BR')}{selected.valid_until?' até '+new Date(selected.valid_until+'T12:00:00').toLocaleDateString('pt-BR'):''}</p></div><span className={'pricing-status '+selected.status}>{statusLabel[selected.status]}</span></div>
     <div className="pricing-summary"><div><small>Taxa fixa de urgência</small><strong>{money(selected.urgency_fee)}</strong></div><div><small>Tipos de declaração</small><strong>{selectedItems.length}</strong></div><div><small>Preço por competência</small><strong>Mensal</strong></div></div>
     {canEdit&&<div className="inline-actions pricing-toolbar"><button className="secondary" onClick={()=>setMetaOpen(true)}><CalendarDays size={15}/> Editar vigência e urgência</button><button className="primary" onClick={activate} disabled={!selectedItems.length||saving}><CheckCircle2 size={15}/> Ativar versão</button></div>}
     <div className="panel-title pricing-items-head"><h3>Preços por declaração</h3>{canEdit&&<button className="secondary" onClick={()=>setEditing({})}><Plus size={15}/> Adicionar tipo</button>}</div>
     {selectedItems.length?<div className="table-scroll"><table><thead><tr><th>Tipo de declaração</th><th>Código interno</th><th>Preço por competência</th>{canEdit&&<th>Ações</th>}</tr></thead><tbody>{selectedItems.map(item=><tr key={item.id}><td><b>{item.declaration_name}</b></td><td><code>{item.declaration_code}</code></td><td>{money(item.price_per_competence)}</td>{canEdit&&<td><div className="inline-actions"><button onClick={()=>setEditing(item)}>Editar</button><button onClick={()=>removeItem(item)} title="Remover"><Trash2 size={15}/></button></div></td>}</tr>)}</tbody></table></div>:<p className="muted">Nenhum preço cadastrado nesta versão.</p>}
     {selected.status==='active'&&<p className="note">Esta é a tabela vigente. Para alterar preços, crie uma nova versão; a versão ativada permanece imutável.</p>}
     {selected.status==='archived'&&<p className="note">Versão arquivada e imutável para preservar o histórico das propostas.</p>}
    </>}
   </section>
  </div>
  {editing&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setEditing(null)}}><section className="modal" role="dialog" aria-modal="true" aria-label="Tipo de declaração"><header><h3>{editing.id?'Editar preço':'Adicionar tipo de declaração'}</h3><button className="close" onClick={()=>setEditing(null)}>×</button></header><form className="form" onSubmit={saveItem}><label className="field">Descrição da declaração<input name="declaration_name" required defaultValue={editing.declaration_name||''} placeholder="Ex.: DCTFWeb"/></label><label className="field">Código interno<input name="declaration_code" defaultValue={editing.declaration_code||''} placeholder="Ex.: dctfweb"/><small>Use letras, números e separadores; o código será normalizado.</small></label><label className="field">Preço por competência (R$)<input name="price_per_competence" required type="number" min="0" step="0.01" defaultValue={editing.price_per_competence??''}/></label><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setEditing(null)}>Cancelar</button><button className="primary" disabled={saving}>{saving?'Salvando...':'Salvar preço'}</button></div></form></section></div>}
  {metaOpen&&selected&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setMetaOpen(false)}}><section className="modal" role="dialog" aria-modal="true" aria-label="Dados da tabela"><header><h3>Dados da tabela de preços</h3><button className="close" onClick={()=>setMetaOpen(false)}>×</button></header><form className="form" onSubmit={saveMetadata}><label className="field">Nome da tabela<input name="name" required defaultValue={selected.name}/></label><div className="form-grid"><label className="field">Início da vigência<input name="valid_from" type="date" required defaultValue={selected.valid_from}/></label><label className="field">Fim da vigência<input name="valid_until" type="date" defaultValue={selected.valid_until||''}/></label></div><label className="field">Taxa fixa de urgência (R$)<input name="urgency_fee" type="number" min="0" step="0.01" defaultValue={selected.urgency_fee}/></label><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setMetaOpen(false)}>Cancelar</button><button className="primary" disabled={saving}>{saving?'Salvando...':'Salvar tabela'}</button></div></form></section></div>}
  <p className="proposal-pricing-disclaimer">A tabela define honorários comerciais por competência. Multas e encargos oficiais não integram os honorários e serão apresentados separadamente na proposta.</p>
 </>;
}
