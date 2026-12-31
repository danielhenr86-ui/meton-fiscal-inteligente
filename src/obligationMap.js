// Bloco C — Mapa de obrigações por empresa (somente leitura).
// Deriva do cadastro qualificado + catálogo fiscal homologável (21 itens)
// + regras/tarefas já existentes. Nada inventado: perfil incompleto vira
// aviso "confirmar", obrigação sem fundamento no cadastro não entra como
// aplicável e não aplicável aparece com o motivo.
import {FISCAL_CATALOG} from './fiscalCatalog.js';
import {computeDueDate,describeDeadline,toISO,addMonths} from './fiscalCalendar.js';

export const MAP_GROUPS=[
 ['fiscais','Obrigações fiscais principais'],
 ['acessorias','Obrigações acessórias'],
 ['trabalhistas','Trabalhistas e previdenciárias'],
 ['cadastros','Cadastros e inscrições'],
];
const GROUP_OF={
 'DAS-MEI':'fiscais','PGDAS-D':'fiscais','DAS':'fiscais','PIS-COFINS':'fiscais',
 'IRPJ-CSLL':'fiscais','IRPJ-CSLL-EST':'fiscais','EST-GO':'fiscais','MUN-ISS':'fiscais',
 'DEFIS':'acessorias','DASN-SIMEI':'acessorias','DCTFWEB':'acessorias','EFD-REINF':'acessorias',
 'EFD-CONTRIB':'acessorias','ECD':'acessorias','ECF':'acessorias','INFORME-REND':'acessorias',
 'EFD-ICMS-IPI':'acessorias','DESTDA':'acessorias',
 'ESOCIAL':'trabalhistas','FGTS-DIGITAL':'trabalhistas','INSS-DARF':'trabalhistas','IRRF-CSRF':'trabalhistas',
};
// Responsável padrão: contabilidade executa apuração/entrega; cliente paga
// guia e fornece documentos. Pagamento é sempre do cliente.
const PAYMENT_CODES=new Set(['DAS-MEI','DAS','PIS-COFINS','IRPJ-CSLL','IRPJ-CSLL-EST','EST-GO','MUN-ISS','FGTS-DIGITAL','INSS-DARF','IRRF-CSRF']);
export const responsibleFor=code=>PAYMENT_CODES.has(code)?'Contabilidade emite · cliente paga':'Contabilidade';

// CNAEs de profissões regulamentadas mais comuns na carteira (divisões).
// Só gera aviso de conferência, nunca obrigação afirmada.
const REGULATED=[
 [/^86/,'saúde (conselho profissional da área, ex.: CRM/CRO/CRF/CREFITO)'],
 [/^69/,'jurídico/contábil (OAB/CRC, conforme atividade)'],
 [/^71/,'arquitetura/engenharia (CAU/CREA)'],
 [/^75/,'veterinária (CRMV)'],
 [/^85/,'educação (secretaria de educação, conforme nível)'],
];
export function regulatedHint(cnaes){
 const list=(cnaes||[]).map(c=>String(c).replace(/\D/g,''));
 for(const c of list)for(const [re,label] of REGULATED)if(re.test(c))return label;
 return null;
}

const digits=s=>String(s||'').replace(/\D/g,'');
export function companyProfile(company={}){
 const cnaes=[company.cnae_principal,...(company.cnaes_secundarios||[])].filter(Boolean);
 return {
  regime:company.regime||null,
  cnaes,
  folha:company.possui_folha===true?true:company.possui_folha===false?false:null,
  ie:company.inscricao_estadual||null,
  im:company.inscricao_municipal||null,
  uf:company.uf||null,municipio:company.municipio||null,
 };
}

// Próximo vencimento a partir de hoje: tenta competências recentes/futuras
// e pega a primeira data >= hoje. Sem prazo parametrizado, retorna null.
export function nextDueFor(rule,periodicidade,today=new Date()){
 const base={year:today.getFullYear(),month:today.getMonth()+1};
 const todayISO=toISO(today);
 for(let back=14;back>=-2;back--){
  const {year,month}=addMonths(base.year,base.month,-back);
  const comp=year+'-'+String(month).padStart(2,'0')+'-01';
  const due=computeDueDate(rule,comp);
  if(due&&due.date>=todayISO)return due;
 }
 return null;
}

function applicability(item,profile){
 const c=item.rule.condicoes||{};
 if(profile.regime&&!item.rule.regimes.includes(profile.regime))
  return {state:'nao_aplicavel',reason:'Regime '+profile.regime+' fora do alcance desta obrigação'};
 if(!profile.regime)
  return {state:'confirmar',reason:'Regime não informado no cadastro — confirmar antes de concluir'};
 if(c.exige_folha){
  if(profile.folha===false)return {state:'nao_aplicavel',reason:'Sem folha de pagamento no cadastro'};
  if(profile.folha===null)return {state:'confirmar',reason:'Confirmar se possui folha de pagamento'};
 }
 if(c.exige_icms){
  if(!profile.ie)return {state:'confirmar',reason:'Sem inscrição estadual no cadastro — confirmar se opera com ICMS'};
 }
 if(c.exige_iss){
  if(!profile.im)return {state:'confirmar',reason:'Sem inscrição municipal no cadastro — confirmar ISS no município'};
 }
 if(c.exige_retencao_ou_fato||c.exige_fato_gerador||c.exige_folha_ou_retencao){
  if(profile.folha===false)return {state:'confirmar',reason:'Depende de fato gerador/retenção no mês — sem folha, só se houver retenção'};
  return {state:'aplicavel',reason:'Aplicável quando houver fato gerador no mês'};
 }
 return {state:'aplicavel',reason:'Perfil cadastrado dentro do alcance da regra'};
}

export function buildObligationMap(company={},data={},today=new Date()){
 const profile=companyProfile(company);
 const warnings=[];
 if(!profile.regime)warnings.push('Regime tributário não informado: o mapa não conclui aplicabilidade sem ele.');
 if(!profile.cnaes.length)warnings.push('CNAE não informado: confira atividade principal e secundárias.');
 if(profile.folha===null)warnings.push('Folha de pagamento não confirmada no cadastro.');
 if(!profile.ie)warnings.push('Inscrição estadual não informada: obrigações de ICMS ficam como "confirmar".');
 if(!profile.im)warnings.push('Inscrição municipal não informada: ISS/alvará ficam como "confirmar".');
 const tasks=(data.tasks||[]).filter(t=>t.company_id===company.id);
 const assessments=(data.obligation_assessments||[]).filter(a=>a.company_id===company.id);
 const obligationsByCode=new Map((data.obligations||[]).map(o=>[o.codigo,o]));
 const items=FISCAL_CATALOG.map(item=>{
  const app=applicability(item,profile);
  const rule={...item.rule,condicoes_aplicabilidade:item.rule.condicoes};
  const due=app.state==='nao_aplicavel'?null:nextDueFor(rule,item.periodicidade,today);
  const ob=obligationsByCode.get(item.codigo);
  const task=ob?tasks.filter(t=>t.obligation_id===ob.id&&!['concluida','cancelada'].includes(t.status))
    .sort((a,b)=>String(a.vencimento||'9999').localeCompare(String(b.vencimento||'9999')))[0]:null;
  const assessment=ob?assessments.filter(a=>a.obligation_id===ob.id)
    .sort((a,b)=>String(b.competencia||'').localeCompare(String(a.competencia||'')))[0]:null;
  return {
   codigo:item.codigo,nome:item.nome,grupo:GROUP_OF[item.codigo]||'acessorias',
   periodicidade:item.periodicidade,esfera:item.esfera,
   estado:app.state,motivo:app.reason,
   responsavel:responsibleFor(item.codigo),
   fundamento:item.rule.referencia_normativa||'Referência a conferir na fonte oficial',
   prazo:describeDeadline(rule),
   proximoVencimento:due?.date||null,
   statusCompetencia:task?('Tarefa aberta'+(task.vencimento?' · vence '+task.vencimento.split('-').reverse().join('/'):''))
     :assessment?('Análise: '+(assessment.status||assessment.resultado||'registrada'))
     :'Sem tarefa/análise registrada na competência',
  };
 });
 // Cadastros e inscrições derivados do perfil (sem inventar número).
 const cadastros=[
  {codigo:'CNPJ',nome:'CNPJ — cadastro federal',grupo:'cadastros',periodicidade:'permanente',esfera:'federal',
   estado:company.cnpj?'aplicavel':'confirmar',motivo:company.cnpj?'CNPJ informado no cadastro':'CNPJ não informado',
   responsavel:'Contabilidade',fundamento:'IN RFB 2.119/2022 (CNPJ)',prazo:'Manter atualizado',
   proximoVencimento:null,statusCompetencia:company.situacao_cadastral||'Situação não informada'},
  {codigo:'IE',nome:'Inscrição estadual (ICMS)',grupo:'cadastros',periodicidade:'permanente',esfera:'estadual',
   estado:profile.ie?'aplicavel':'confirmar',motivo:profile.ie?'IE informada: '+profile.ie:'Sem IE no cadastro — confirmar se a atividade exige',
   responsavel:'Contabilidade',fundamento:'Cadastro de contribuintes estadual (GO: RCTE)',prazo:'Manter atualizado',
   proximoVencimento:null,statusCompetencia:profile.ie?'Informada':'A confirmar'},
  {codigo:'IM',nome:'Inscrição municipal (ISS)',grupo:'cadastros',periodicidade:'permanente',esfera:'municipal',
   estado:profile.im?'aplicavel':'confirmar',motivo:profile.im?'IM informada: '+profile.im:'Sem IM no cadastro — conferência manual no município',
   responsavel:'Contabilidade',fundamento:'Código Tributário Municipal de '+(profile.municipio||'município da empresa'),prazo:'Manter atualizado',
   proximoVencimento:null,statusCompetencia:profile.im?'Informada':'A confirmar'},
  {codigo:'ALVARA',nome:'Alvará de funcionamento / licença municipal',grupo:'cadastros',periodicidade:'anual',esfera:'municipal',
   estado:'confirmar',motivo:'Renovação e exigências variam por município/atividade — confirmar validade vigente',
   responsavel:'Cliente providencia · contabilidade orienta',fundamento:'Legislação municipal de '+(profile.municipio||'município da empresa'),
   prazo:'Conforme município',proximoVencimento:null,statusCompetencia:'Validade não registrada no cadastro'},
 ];
 const hint=regulatedHint(profile.cnaes);
 if(hint)cadastros.push({codigo:'CONSELHO',nome:'Registro em conselho de classe',grupo:'cadastros',
  periodicidade:'anual',esfera:'profissional',estado:'confirmar',
  motivo:'CNAE sugere atividade regulamentada: '+hint+' — confirmar registro da empresa e responsável técnico',
  responsavel:'Cliente providencia · contabilidade orienta',fundamento:'Lei do conselho profissional da atividade',
  prazo:'Anuidade conforme conselho',proximoVencimento:null,statusCompetencia:'Não registrado no cadastro'});
 const all=[...items,...cadastros];
 return {profile,warnings,items:all,
  groups:MAP_GROUPS.map(([key,label])=>({key,label,items:all.filter(i=>i.grupo===key)})),
  counts:{aplicaveis:all.filter(i=>i.estado==='aplicavel').length,
   confirmar:all.filter(i=>i.estado==='confirmar').length,
   naoAplicaveis:all.filter(i=>i.estado==='nao_aplicavel').length}};
}

export function mapWhatsAppSummary(company,map,stamp){
 const lines=['Mapa de obrigações — '+(company.razao_social||'Empresa'),
  'Regime: '+(map.profile.regime||'a confirmar')+' · Folha: '+(map.profile.folha===true?'sim':map.profile.folha===false?'não':'a confirmar'),
  'Aplicáveis: '+map.counts.aplicaveis+' · A confirmar: '+map.counts.confirmar+' · Não aplicáveis: '+map.counts.naoAplicaveis,''];
 for(const g of map.groups){
  const rows=g.items.filter(i=>i.estado!=='nao_aplicavel');
  if(!rows.length)continue;
  lines.push(g.label+':');
  for(const i of rows)lines.push('• '+i.nome.split(' — ')[0]+' ('+i.periodicidade+')'+
   (i.proximoVencimento?' · próx. '+i.proximoVencimento.split('-').reverse().join('/'):'')+
   (i.estado==='confirmar'?' · confirmar':''));
  lines.push('');
 }
 if(stamp)lines.push('Emitido em '+stamp+' · MetOn Inteligência Contábil');
 return lines.join('\n').trim();
}
