import React,{useMemo,useState} from 'react';
import {supabase} from './supabase';
import {Plus,RefreshCw,ClipboardCheck,FileText,CheckCircle2,AlertTriangle,CalendarDays,CalendarRange,Zap} from 'lucide-react';
import {computeDueDate,describeDeadline,holidaySet,alertTier,TIER_LABEL,toISO} from './fiscalCalendar';

const todayMonth=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-01';};
const fmt=d=>d?new Date(d+'T12:00:00').toLocaleDateString('pt-BR'):'—';
const titleStatus={pendente_revisao:'Pendente de revisão',regra_nao_verificada:'Regra não verificada',pendente_dados:'Dados pendentes',aplicavel:'Aplicável — revisado',nao_aplicavel:'Não aplicável',tarefa_gerada:'Tarefa gerada'};
const digits=s=>String(s||'').replace(/\D/g,'');
const normalizePeriodicity=v=>String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
// Meses de encerramento em que cada periodicidade gera análise. Trimestral e
// semestral antes eram ignoradas em silêncio (auditoria, bug 5).
const PERIODICITY_MONTHS={mensal:[1,2,3,4,5,6,7,8,9,10,11,12],trimestral:[3,6,9,12],semestral:[6,12],anual:[12]};
const PERIODICITY_SPAN={mensal:1,trimestral:3,semestral:6,anual:12};
// Competências (AAAA-MM) cobertas pelo período que encerra na selecionada,
// para casar eventos de movimentação do trimestre/semestre/ano inteiro.
function periodMonths(periodicidade,competencia){
 const span=PERIODICITY_SPAN[periodicidade]||1;
 const [y,m]=competencia.slice(0,7).split('-').map(Number);
 const out=[];
 for(let i=span-1;i>=0;i--){const d=new Date(y,m-1-i,1);out.push(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'));}
 return out;
}
const eventsLabel={nota_emitida:'Nota fiscal emitida',nota_recebida:'Nota fiscal recebida',servico_prestado:'Serviço prestado',servico_tomado:'Serviço tomado',retencao:'Retenção',folha:'Movimentação de folha',sem_movimento_declarado:'Sem movimento declarado',outro:'Outro evento'};

export default function ObligationEngine({data,org,role,canWrite,session,reload,notify,showError}){
 const [competencia,SC]=useState(todayMonth),[busy,B]=useState(false),[filter,F]=useState(''),[review,R]=useState(null),[eventOpen,EO]=useState(false),[reviewStatus,RS]=useState('aplicavel'),[due,DU]=useState(''),[definitive,DF]=useState(false),[evidence,EV]=useState(''),[periodicityWarnings,PW]=useState([]);
 const canReview=role==='admin'||role==='revisor';
 const assessments=data.obligation_assessments||[];
 const events=data.company_activity_events||[];
 const rules=data.rules||[];
 const companies=(data.companies||[]).filter(c=>c.status==='ativa'&&!c.is_demo);
 const obligations=data.obligations||[];
 const obById=useMemo(()=>Object.fromEntries(obligations.map(o=>[o.id,o])),[obligations]);
 const companyById=useMemo(()=>Object.fromEntries(companies.map(c=>[c.id,c])),[companies]);
 // A fila mostra só a competência selecionada (antes misturava todas).
 const rows=assessments.filter(a=>String(a.competencia||'').slice(0,7)===competencia.slice(0,7)&&(!filter||a.status===filter)).sort((a,b)=>(a.competencia||'').localeCompare(b.competencia||'')||(a.status||'').localeCompare(b.status||''));
 const reviewedRows=rows.filter(a=>['aplicavel','nao_aplicavel','tarefa_gerada'].includes(a.status)).length;
 const rulesPending=rules.filter(r=>r.status!=='verificada'&&r.status!=='revogada').length;
 const asyncEventCount=events.filter(e=>e.competencia?.slice(0,7)===competencia.slice(0,7)).length;
 const exceptionRows=rows.filter(a=>['regra_nao_verificada','pendente_dados','pendente_revisao'].includes(a.status));
 const applicableRows=rows.filter(a=>a.status==='aplicavel'&&!a.generated_task_id);
 const generatedRows=rows.filter(a=>a.status==='tarefa_gerada'||a.generated_task_id);
 const visibleRows=filter==='excecoes'?exceptionRows:rows;
 const verifiedRules=rules.filter(r=>r.status==='verificada').length;

 // Condições do catálogo homologado: sem o fato cadastrado, vira exceção
 // para revisão humana em vez de presumir aplicável ou não aplicável.
 function conditionGap(rule,company,companyEvents){
  const c=rule.condicoes_aplicabilidade||{};
  if(c.exige_folha&&!company.possui_folha)return 'A regra exige folha/empregados e o cadastro não indica folha. Confirme se há empregados ou contribuintes.';
  if(c.exige_folha_ou_retencao&&!company.possui_folha&&!(company.retencoes||[]).length)return 'Sem folha nem retenções cadastradas. Confirme se houve pagamento com retenção no ano.';
  if((c.exige_retencao_ou_fato||c.exige_fato_gerador)&&!companyEvents.length&&!company.possui_folha&&!(company.retencoes||[]).length)return 'Sem fato gerador confirmado (folha, retenção ou evento) na competência. Ausência de registro não significa ausência de movimento.';
  if(c.exige_icms&&!company.inscricao_estadual)return 'A regra exige inscrição estadual/ICMS e o cadastro não tem inscrição estadual. Confirme o enquadramento.';
  if(c.exige_iss&&!company.inscricao_municipal)return 'A regra exige ISS municipal e o cadastro não tem inscrição municipal. Confirme se há prestação com ISS fora do DAS.';
  if(c.conferir_opcao_lr)return 'Confirmar se a empresa está no Lucro Real anual (estimativa) ou trimestral antes de aplicar.';
  if(c.conferir_dispensa_lp&&company.regime==='LP')return 'Lucro Presumido pode ser dispensado da ECD se mantiver Livro Caixa. Confirmar por empresa.';
  return null;
 }
 function scopeMatches(rule,company){
  if(rule.status==='revogada')return false;
  if(rule.vigencia_inicio&&String(rule.vigencia_inicio).slice(0,10)>competencia)return false;
  if(rule.vigencia_fim&&String(rule.vigencia_fim).slice(0,10)<competencia)return false;
  if(rule.uf&&rule.uf!==company.uf)return false;
  if(rule.municipio&&rule.municipio.toLocaleLowerCase('pt-BR')!==(company.municipio||'').toLocaleLowerCase('pt-BR'))return false;
  if((rule.regimes||[]).length&&!rule.regimes.includes(company.regime))return false;
  const cnaes=[company.cnae_principal,...(company.cnaes_secundarios||[])].map(digits).filter(Boolean);
  const ruleCnaes=(rule.cnaes||[]).map(digits).filter(Boolean);
  if(ruleCnaes.length&&(!cnaes.length||!cnaes.some(c=>ruleCnaes.includes(c))))return false;
  return true;
 }
 async function prepareQueue(){
  if(!canWrite||busy)return;
  B(true);
  try{
   const candidates=[],unknownPeriodicity=new Set();
   for(const company of companies){
    for(const rule of rules){
     if(!scopeMatches(rule,company))continue;
     const obligation=obById[rule.obligation_id];
     if(!obligation)continue;
     const periodicidade=normalizePeriodicity(obligation.periodicidade);
     const dueMonths=PERIODICITY_MONTHS[periodicidade];
     if(!dueMonths){unknownPeriodicity.add((obligation.codigo||obligation.nome||'Obrigação')+' (periodicidade '+(obligation.periodicidade?'"'+obligation.periodicidade+'"':'não cadastrada')+')');continue;}
     if(!dueMonths.includes(Number(competencia.slice(5,7))))continue;
     const comp=periodicidade==='anual'?competencia.slice(0,4)+'-12-31':competencia;
     const coveredMonths=periodMonths(periodicidade,competencia);
     const companyEvents=events.filter(e=>e.company_id===company.id&&coveredMonths.includes(String(e.competencia||'').slice(0,7))&&e.confirmado);
     let status='pendente_revisao',motivo='Compatibilidade cadastral preliminar. Confirme atividade, fatos geradores, dispensas e exceções.';
     let vencimento=null,prazoDefinitivo=false,evidencia=null;
     const dueCalc=rule.status==='verificada'?computeDueDate(rule,comp):null;
     const gap=conditionGap(rule,company,companyEvents);
     if(rule.status!=='verificada'){
      status='regra_nao_verificada';motivo='Regra em rascunho ou sem homologação. Não calcular vencimento nem gerar tarefa definitiva.';
     }else if(!(rule.regimes||[]).length){
      status='pendente_dados';motivo='A regra não delimita os regimes tributários. Aplicabilidade depende de análise técnica.';
     }else if(gap){
      status='pendente_dados';motivo=gap;vencimento=dueCalc?.date||null;
     }else if(rule.exige_movimentacao&&!companyEvents.length&&!(rule.condicoes_aplicabilidade||{}).exige_folha){
      status='pendente_dados';motivo='A regra depende de movimentação, mas não há evento confirmado para a competência. Ausência de registro não significa ausência de movimento.';vencimento=dueCalc?.date||null;
     }else if(!dueCalc){
      status='pendente_revisao';motivo='Regra verificada sem prazo parametrizado o bastante para calcular o vencimento ('+describeDeadline(rule)+'). Revise manualmente.';
     }else if(canReview){
      // Geração em lote: regra homologada + cadastro compatível + sem
      // exceção = aplicável com vencimento calculado; revisão humana fica
      // só para as exceções. Quem gera fica registrado como revisor.
      status='aplicavel';vencimento=dueCalc.date;prazoDefinitivo=true;
      evidencia='Gerado em lote pelo calendário homologado (regra v'+rule.versao+', fonte consultada em '+(rule.fonte_consultada_em||'data não registrada')+'). Vencimento: '+dueCalc.explicacao+'. '+(rule.referencia_normativa||'');
      motivo=evidencia;
     }else{
      status='pendente_revisao';vencimento=dueCalc.date;
      motivo='Vencimento calculado pelo calendário homologado ('+dueCalc.explicacao+'), aguardando revisão de admin/revisor para aplicar e gerar a tarefa.';
     }
     candidates.push({org_id:org,company_id:company.id,obligation_id:obligation.id,rule_id:rule.id,rule_version:rule.versao,rule_status_snapshot:rule.status,competencia:comp,status,motivo,vencimento_estimado:vencimento,prazo_definitivo:prazoDefinitivo,evidencia_revisao:evidencia,revisado_por:status==='aplicavel'?session?.user?.id||null:null,revisado_em:status==='aplicavel'?new Date().toISOString():null,fatos_snapshot:{periodicidade,regime:company.regime,cnae_principal:company.cnae_principal,cnaes_secundarios:company.cnaes_secundarios||[],uf:company.uf,municipio:company.municipio,possui_folha:company.possui_folha,retencoes:company.retencoes||[],eventos_confirmados:companyEvents.map(e=>({id:e.id,tipo:e.tipo_evento,origem:e.origem}))}});
    }
   }
   PW([...unknownPeriodicity]);
   if(!candidates.length){notify('Nenhuma regra corresponde à competência selecionada e aos filtros cadastrais. Confira empresas ativas, vigência, regime, CNAE e periodicidade (trimestral gera em mar/jun/set/dez; semestral em jun/dez; anual em dez).'+(unknownPeriodicity.size?' Atenção: '+unknownPeriodicity.size+' obrigação(ões) com periodicidade desconhecida/não cadastrada foram ignoradas — veja o aviso na tela.':''));return;}
   const compSet=[...new Set(candidates.map(x=>x.competencia))],existingRows=[];
   for(const comp of compSet){const {data:found,error}=await supabase.from('obligation_assessments').select('*').eq('org_id',org).eq('competencia',comp);if(error)throw error;existingRows.push(...(found||[]));}
   const byKey=new Map(existingRows.map(x=>[x.company_id+'|'+x.rule_id+'|'+x.competencia,x]));
   const fresh=candidates.filter(x=>!byKey.has(x.company_id+'|'+x.rule_id+'|'+x.competencia));
   const refreshable=['regra_nao_verificada','pendente_dados','pendente_revisao'];
   for(const item of candidates){
    const old=byKey.get(item.company_id+'|'+item.rule_id+'|'+item.competencia);
    if(!old||old.generated_task_id||old.status==='tarefa_gerada')continue;
    const ruleChanged=old.rule_version!==item.rule_version||old.rule_status_snapshot!==item.rule_status_snapshot;
    const canRefresh=refreshable.includes(old.status)||(old.status==='aplicavel'&&ruleChanged);
    if(!canRefresh)continue;
    if(ruleChanged||old.status!==item.status||(old.vencimento_estimado||null)!==(item.vencimento_estimado||null)){
     const {error}=await supabase.from('obligation_assessments').update({...item,generated_task_id:null}).eq('id',old.id);
     if(error)throw error;
    }
   }
   let inserted=[];
   if(fresh.length){const {data:created,error}=await supabase.from('obligation_assessments').upsert(fresh,{onConflict:'org_id,company_id,rule_id,competencia',ignoreDuplicates:true}).select('id');if(error)throw error;inserted=created||[];}
   await reload();
   notify(inserted.length+' análise(s) nova(s) na competência; aplicáveis pelo calendário homologado já vêm com vencimento, exceções ficam para revisão.'+(unknownPeriodicity.size?' Atenção: '+unknownPeriodicity.size+' obrigação(ões) com periodicidade desconhecida/não cadastrada foram ignoradas — veja o aviso na tela.':''));
  }catch(e){showError(e.message||'Não foi possível preparar a fila.');}finally{B(false);}
 }
 async function addEvent(e){
  e.preventDefault();if(busy)return;const f=new FormData(e.currentTarget);B(true);
  try{
   const payload={org_id:org,company_id:f.get('company_id'),competencia:f.get('competencia'),tipo_evento:f.get('tipo_evento'),origem:f.get('origem'),descricao:String(f.get('descricao')||'').trim(),referencia_externa:f.get('referencia_externa')||null,arquivo_nome:f.get('arquivo_nome')||null,confirmado:f.get('confirmado')==='on',confirmado_por:f.get('confirmado')==='on'?session?.user?.id:null,confirmado_em:f.get('confirmado')==='on'?new Date().toISOString():null,created_by:session?.user?.id||null};
   if(!payload.descricao)throw Error('Descreva o evento ou a origem da informação.');
   const {error}=await supabase.from('company_activity_events').insert(payload);if(error)throw error;
   EO(false);await reload();notify('Movimentação registrada. A confirmação foi gravada conforme a opção marcada.');
  }catch(e){showError(e.message||'Falha ao registrar movimentação.');}finally{B(false);}
 }
 function openReview(a){R(a);RS(a.status==='nao_aplicavel'?'nao_aplicavel':a.status==='pendente_dados'?'pendente_dados':'aplicavel');DU(a.vencimento_estimado||'');DF(!!a.prazo_definitivo);EV(a.evidencia_revisao||'');}
 async function saveReview(e){
  e.preventDefault();if(!review||!canReview||busy)return;B(true);
  try{
   const rule=rules.find(x=>x.id===review.rule_id);
   if(reviewStatus==='aplicavel'&&(!rule||rule.status!=='verificada'||rule.versao!==review.rule_version))throw Error('A regra não está verificada na versão usada nesta análise. Revise a regra antes.');
   if(!evidence.trim())throw Error('Registre a fundamentação da revisão e os fatos confirmados.');
   if(definitive&&(!due||!rule?.fonte_oficial_url||!rule?.fonte_consultada_em))throw Error('Prazo definitivo exige vencimento, fonte oficial e data de consulta cadastradas na regra.');
   if(reviewStatus==='aplicavel'&&review.rule_status_snapshot!=='verificada')throw Error('Esta análise foi criada com regra não verificada. Gere uma nova análise após a homologação da regra.');
   const payload={status:reviewStatus,motivo:evidence.trim(),evidencia_revisao:evidence.trim(),vencimento_estimado:due||null,prazo_definitivo:reviewStatus==='aplicavel'&&definitive,revisado_por:session?.user?.id||null,revisado_em:new Date().toISOString()};
   const {error}=await supabase.from('obligation_assessments').update(payload).eq('id',review.id);if(error)throw error;
   R(null);await reload();notify('Análise técnica registrada.');
  }catch(e){showError(e.message||'Falha ao salvar revisão.');}finally{B(false);}
 }
 async function generateTask(a){
  if(!canReview||busy||a.status!=='aplicavel'||a.generated_task_id)return;
  const rule=rules.find(x=>x.id===a.rule_id),ob=obById[a.obligation_id],company=companyById[a.company_id];
  if(!rule||rule.status!=='verificada'||rule.versao!==a.rule_version){showError('A regra mudou ou não está verificada. Atualize a análise antes de gerar tarefa.');return;}
  if(!a.evidencia_revisao?.trim()){showError('A revisão técnica precisa conter evidência.');return;}
  B(true);
  try{
   const task={org_id:org,company_id:a.company_id,obligation_id:a.obligation_id,rule_id:a.rule_id,assessment_id:a.id,titulo:(ob?.nome||'Obrigação fiscal')+' — '+(company?.razao_social||'Empresa'),competencia:a.competencia,vencimento:a.vencimento_estimado||null,prazo_definitivo:!!a.prazo_definitivo,status:'em_revisao',prioridade:'normal',evidencias:a.evidencia_revisao};
   const {data:created,error}=await supabase.from('tasks').insert(task).select('id').single();
   if(error){
    const {data:existing}=await supabase.from('tasks').select('id').eq('assessment_id',a.id).maybeSingle();
    if(existing?.id){await supabase.from('obligation_assessments').update({status:'tarefa_gerada',generated_task_id:existing.id}).eq('id',a.id);await reload();notify('A tarefa já existia; vínculo recuperado.');return;}
    throw error;
   }
   const {error:linkError}=await supabase.from('obligation_assessments').update({status:'tarefa_gerada',generated_task_id:created.id}).eq('id',a.id);if(linkError)throw linkError;
   await reload();notify('Tarefa criada em revisão. Prazo: '+(a.prazo_definitivo?'confirmado pela evidência registrada':'não definitivo / a confirmar')+'.');
  }catch(e){showError(e.message||'Não foi possível gerar a tarefa.');}finally{B(false);}
 }
 async function generateAllTasks(){
  if(!canReview||busy||!applicableRows.length)return;
  if(!window.confirm('Gerar '+applicableRows.length+' tarefa(s) da competência '+competencia.slice(0,7)+' para as análises aplicáveis, com os vencimentos calculados pelo calendário homologado? Exceções continuam na fila de revisão.'))return;
  B(true);
  try{
   let created=0,failed=0;
   for(const a of applicableRows){
    const ob=obById[a.obligation_id],company=companyById[a.company_id]||data.companies.find(x=>x.id===a.company_id);
    const days=a.vencimento_estimado?Math.round((new Date(a.vencimento_estimado+'T12:00:00')-new Date(new Date().toDateString()))/86400000):null;
    const tier=alertTier(days);
    const task={org_id:org,company_id:a.company_id,obligation_id:a.obligation_id,rule_id:a.rule_id,assessment_id:a.id,titulo:(ob?.nome||'Obrigação fiscal')+' — '+(company?.razao_social||'Empresa'),competencia:a.competencia,vencimento:a.vencimento_estimado||null,prazo_definitivo:!!a.prazo_definitivo,status:'pendente',prioridade:tier==='vencida'||tier==='d0'||tier==='d2'?'alta':'normal',responsavel_id:company?.responsavel_id||null,evidencias:a.evidencia_revisao};
    const {data:row,error}=await supabase.from('tasks').insert(task).select('id').single();
    if(error){
     const {data:existing}=await supabase.from('tasks').select('id').eq('assessment_id',a.id).maybeSingle();
     if(existing?.id){await supabase.from('obligation_assessments').update({status:'tarefa_gerada',generated_task_id:existing.id}).eq('id',a.id);created++;continue;}
     failed++;continue;
    }
    const {error:linkError}=await supabase.from('obligation_assessments').update({status:'tarefa_gerada',generated_task_id:row.id}).eq('id',a.id);
    if(linkError)failed++;else created++;
   }
   await reload();
   notify(created+' tarefa(s) gerada(s) em lote'+(failed?'; '+failed+' falharam e continuam aplicáveis para nova tentativa':'')+'. Alertas D-5/D-2/D-0 acompanham os vencimentos.');
  }catch(e){showError(e.message||'Não foi possível gerar as tarefas em lote.');}finally{B(false);}
 }
 // Calendário de vencimentos do mês da competência (tarefas + aplicáveis).
 const calMonth=competencia.slice(0,7);
 const calItems=useMemo(()=>{
  const items=[];
  for(const t of data.tasks||[]){if(t.vencimento&&t.vencimento.slice(0,7)===calMonth&&t.status!=='concluida'&&t.status!=='cancelada')items.push({date:t.vencimento,label:t.titulo,tier:alertTier(Math.round((new Date(t.vencimento+'T12:00:00')-new Date(new Date().toDateString()))/86400000))});}
  for(const a of applicableRows){if(a.vencimento_estimado&&a.vencimento_estimado.slice(0,7)===calMonth)items.push({date:a.vencimento_estimado,label:(obById[a.obligation_id]?.nome||'Obrigação')+' — '+(companyById[a.company_id]?.razao_social||''),tier:null});}
  return items;
 },[data.tasks,applicableRows,calMonth]);
 const calDays=useMemo(()=>{
  const [y,m]=calMonth.split('-').map(Number);
  const first=new Date(y,m-1,1),startOffset=first.getDay(),total=new Date(y,m,0).getDate();
  const holidays=holidaySet(y,'anapolis');
  const cells=[];
  for(let i=0;i<startOffset;i++)cells.push(null);
  for(let d=1;d<=total;d++){const iso=calMonth+'-'+String(d).padStart(2,'0');cells.push({day:d,iso,holiday:holidays.get(iso)||null,items:calItems.filter(x=>x.date===iso),today:iso===toISO(new Date())});}
  return cells;
 },[calMonth,calItems]);
 return <><div className="section-head"><div><span className="eyebrow">APLICABILIDADE · COMPETÊNCIAS · MOVIMENTAÇÃO</span><h2>Motor de obrigações</h2><p>Preparação automática da fila, com revisão humana obrigatória.</p></div></div>
 <div className="metrics"><div className="metric"><div className="metric-top">Empresas ativas</div><strong>{companies.length}</strong><small>Todas as empresas ativas, sem cadastros de demonstração</small></div><div className="metric"><div className="metric-top">Regras verificadas</div><strong>{verifiedRules}/{rules.length}</strong><small>{rulesPending} aguardando homologação</small></div><div className="metric"><div className="metric-top">Análises na competência</div><strong>{rows.length}</strong><small>{assessments.length} no total, todas as competências</small></div><div className="metric"><div className="metric-top">Exceções p/ revisão</div><strong>{exceptionRows.length}</strong><small>{applicableRows.length} aplicáveis · {generatedRows.length} com tarefa</small></div></div>
 <div className="panel"><div className="panel-title"><h3>Preparar análises por competência</h3><CalendarDays size={19}/></div><div className="form-grid"><label className="field">Competência<input type="month" value={competencia.slice(0,7)} onChange={e=>SC(e.target.value+'-01')}/></label><div className="field"><span>Escopo</span><p>Todas as empresas ativas × regras não revogadas, respeitando regime, CNAE e jurisdição cadastrados.</p></div></div><div className="inline-actions"><button className="primary" disabled={!canWrite||busy} onClick={prepareQueue}><Zap size={15}/> {busy?'Gerando...':'Gerar competência (carteira toda)'}</button>{canReview&&<button className="secondary" disabled={busy||!applicableRows.length} onClick={generateAllTasks}><ClipboardCheck size={15}/> Gerar tarefas das aplicáveis ({applicableRows.length})</button>}<button className="secondary" disabled={!canWrite} onClick={()=>EO(true)}><Plus size={15}/> Registrar movimentação</button></div><p className="note">Regra homologada + cadastro compatível gera análise aplicável já com vencimento calculado (feriados e prorrogação da regra); só as exceções pedem revisão humana. Sem homologação, nada vira prazo definitivo. Instale e verifique o calendário em Regras fiscais.  Mensais entram mês a mês; trimestrais no encerramento do trimestre (mar/jun/set/dez); semestrais em jun/dez; anuais em dezembro. A fila abaixo mostra só a competência selecionada. Regras em rascunho permanecem como “Regra não verificada”. Sem XML/relatório confirmado, o sistema não presume ausência de movimento.</p>{periodicityWarnings.length>0&&<p className="alert error" role="alert">Obrigações ignoradas por periodicidade desconhecida ou não cadastrada (corrija o cadastro para entrarem na fila): {periodicityWarnings.join('; ')}.</p>}</div>
 <div className="panel"><div className="list-controls multi"><strong>Fila de análises da competência ({rows.length})</strong><select value={filter} onChange={e=>F(e.target.value)}><option value="">Todos os status</option><option value="excecoes">Só exceções p/ revisão ({exceptionRows.length})</option>{Object.entries(titleStatus).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
 {rows.length>0&&<div style={{marginBottom:14}}><small className="muted">Revisão da competência: {reviewedRows} de {rows.length} análise(s) concluídas</small><div style={{height:8,borderRadius:100,background:'#e4eae6',overflow:'hidden',marginTop:6}} role="progressbar" aria-valuenow={Math.round(reviewedRows/rows.length*100)} aria-valuemin={0} aria-valuemax={100}><div style={{height:'100%',borderRadius:100,background:'#1d9c69',width:(reviewedRows/rows.length*100)+'%',transition:'width .45s ease'}}/></div></div>}
 <div className="table-scroll"><table><thead><tr><th>Empresa / obrigação</th><th>Competência</th><th>Regra</th><th>Status</th><th>Prazo</th><th>Ações</th></tr></thead><tbody>{visibleRows.map(a=>{const c=companyById[a.company_id]||data.companies.find(x=>x.id===a.company_id),o=obById[a.obligation_id],r=rules.find(x=>x.id===a.rule_id);return <tr key={a.id}><td><b>{c?.razao_social||'Empresa indisponível'}</b><small>{o?.codigo} · {o?.nome||'Obrigação'}</small></td><td>{fmt(a.competencia)}</td><td>v{a.rule_version} · {a.rule_status_snapshot}</td><td><span className="pill">{titleStatus[a.status]||a.status}</span></td><td>{a.prazo_definitivo?fmt(a.vencimento_estimado):a.vencimento_estimado?'Estimado: '+fmt(a.vencimento_estimado):'Não calculado'}</td><td><div className="inline-actions">{canReview&&<button onClick={()=>openReview(a)}>Revisar</button>}{canReview&&a.status==='aplicavel'&&!a.generated_task_id&&<button onClick={()=>generateTask(a)}>Gerar tarefa</button>}{a.generated_task_id&&<span className="verified">Tarefa vinculada</span>}</div></td></tr>})}</tbody></table></div>{!visibleRows.length&&<p className="muted">{rows.length?'Nenhuma análise neste filtro.':'Nenhuma análise nesta competência. Gere a competência para iniciar.'}</p>}</div>
 <div className="panel fiscal-calendar-panel"><div className="panel-title"><h3><CalendarRange size={17}/> Vencimentos de {calMonth.slice(5,7)}/{calMonth.slice(0,4)}</h3><small className="muted">{calItems.length} vencimento(s) · feriados de Anápolis marcados</small></div>
 <div className="fiscal-calendar" role="grid" aria-label="Calendário de vencimentos">{['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(d=><div key={d} className="fiscal-cal-head">{d}</div>)}{calDays.map((c,i)=>c?<div key={c.iso} className={'fiscal-cal-day'+(c.today?' today':'')+(c.holiday?' holiday':'')+(c.items.length?' has-items':'')} style={{animationDelay:Math.min(i*12,360)+'ms'}} title={[c.holiday,...c.items.map(x=>x.label)].filter(Boolean).join('\n')}><span className="fiscal-cal-num">{c.day}</span>{c.items.slice(0,3).map((x,j)=><span key={j} className={'fiscal-cal-dot'+(x.tier?' tier-'+x.tier:'')}/>)}{c.items.length>3&&<small>+{c.items.length-3}</small>}</div>:<div key={'empty-'+i} className="fiscal-cal-day empty"/>)}</div>
 <div className="fiscal-cal-legend"><span><i className="fiscal-cal-dot tier-d5"/> {TIER_LABEL.d5}</span><span><i className="fiscal-cal-dot tier-d2"/> {TIER_LABEL.d2}</span><span><i className="fiscal-cal-dot tier-d0"/> {TIER_LABEL.d0}</span><span><i className="fiscal-cal-dot tier-vencida"/> {TIER_LABEL.vencida}</span></div></div>
 {eventOpen&&<div className="modal-backdrop"><div className="modal"><header><h3>Registrar movimentação da empresa</h3><button className="close" onClick={()=>EO(false)}>×</button></header><form className="form" onSubmit={addEvent}><label className="field">Empresa<select name="company_id" required>{companies.map(c=><option key={c.id} value={c.id}>{c.razao_social}</option>)}</select></label><div className="form-grid"><label className="field">Competência<input name="competencia" type="date" defaultValue={competencia} required/></label><label className="field">Tipo de evento<select name="tipo_evento">{Object.entries(eventsLabel).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className="field">Origem<select name="origem"><option value="manual">Confirmação manual</option><option value="xml">XML fiscal</option><option value="relatorio">Relatório / ERP</option></select></label><label className="field">Referência externa<input name="referencia_externa" placeholder="Chave, protocolo ou arquivo"/></label></div><label className="field">Descrição<input name="descricao" required placeholder="Ex.: 12 NF-e emitidas; relatório de serviços recebido"/></label><label className="field">Nome do arquivo (se houver)<input name="arquivo_nome" placeholder="relatorio-2026-11.csv"/></label><label className="checklabel"><input type="checkbox" name="confirmado"/> Confirmo que conferi a informação e sua competência</label><p className="note">Nesta versão, XML e relatórios são registrados com origem e referência informadas pelo usuário. A leitura automática e conciliação de arquivos será uma etapa separada; não marque confirmação sem conferir o documento.</p><div className="modal-actions"><button type="button" className="secondary" onClick={()=>EO(false)}>Cancelar</button><button className="primary" disabled={busy}>Registrar evento</button></div></form></div></div>}
 {review&&<div className="modal-backdrop"><div className="modal"><header><h3>Revisão técnica — {obById[review.obligation_id]?.nome}</h3><button className="close" onClick={()=>R(null)}>×</button></header><form className="form" onSubmit={saveReview}><p className="note">Regra: {review.rule_status_snapshot}, versão {review.rule_version}. Uma regra não verificada não pode ser marcada como aplicável.</p><label className="field">Resultado da análise<select value={reviewStatus} onChange={e=>RS(e.target.value)}><option value="aplicavel">Aplicável</option><option value="nao_aplicavel">Não aplicável</option><option value="pendente_dados">Pendente de dados</option></select></label><div className="form-grid"><label className="field">Vencimento (opcional)<input type="date" value={due} onChange={e=>DU(e.target.value)}/></label><label className="field">Fundamentação / evidências<textarea rows="3" value={evidence} onChange={e=>EV(e.target.value)} placeholder="Fonte, fato gerador, dispensas, validação cadastral e responsável"/></label></div><label className="checklabel"><input type="checkbox" checked={definitive} onChange={e=>DF(e.target.checked)}/> Marcar prazo como definitivo (somente com regra verificada e fonte consultada)</label><p className="note">Apenas administrador/revisor pode revisar. A confirmação do prazo exige fonte oficial, data de consulta e evidência escrita.</p><div className="modal-actions"><button type="button" className="secondary" onClick={()=>R(null)}>Cancelar</button><button className="primary" disabled={busy}>Salvar revisão</button></div></form></div></div>}
 </>;
}
