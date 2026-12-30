// Orçamento de abertura / alteração / baixa — regras simples e editáveis.
// Valores são referências estimadas: a guia do órgão é o valor final.
export const SERVICE_TYPES={
 abertura:{label:'Abertura de empresa',verb:'abertura'},
 alteracao:{label:'Alteração cadastral / contratual',verb:'alteração'},
 baixa:{label:'Baixa de empresa',verb:'baixa'},
};
export const METON_CONTACT={whatsapp:'62 99473-8787',email:'contato@metongestao.com.br',site:'www.metongestao.com.br'};
export const METON_CONTACT_LINE='WhatsApp '+METON_CONTACT.whatsapp+' · '+METON_CONTACT.email+' · '+METON_CONTACT.site;
export const onlyDigits=v=>String(v||'').replace(/\D/g,'');
export function cnaeDivision(cnae){const d=onlyDigits(cnae);return d.length>=2?Number(d.slice(0,2)):null}
export function classifyCnae(cnae){
 const code=onlyDigits(cnae),div=cnaeDivision(cnae);
 if(!div)return{segment:'geral',label:'Atividade a classificar'};
 if([86,87,88].includes(div))return{segment:'saude',label:'Saúde'};
 if([45,46,47].includes(div))return{segment:'comercio',label:'Comércio'};
 if(div===56)return{segment:'alimentacao',label:'Alimentação'};
 if([41,42,43].includes(div))return{segment:'construcao',label:'Construção'};
 if(div>=49&&div<=53)return{segment:'transporte',label:'Transporte e logística'};
 if(div===85)return{segment:'educacao',label:'Educação'};
 if(div>=10&&div<=33)return{segment:'industria',label:'Indústria'};
 if(code.startsWith('9602'))return{segment:'beleza',label:'Beleza e estética'};
 return{segment:'servicos',label:'Serviços'};
}
const COUNCILS=[
 [/^8630/,'Conselho Regional de Odontologia/Medicina conforme a atividade (ex.: CRO-GO para odontologia), com responsável técnico'],
 [/^86/,'Conselho de classe da área da saúde correspondente, com responsável técnico quando exigido'],
 [/^6911/,'OAB — inscrição/registro conforme a forma de atuação'],
 [/^6920/,'CRC — registro da empresa e do responsável técnico contábil'],
 [/^7111/,'CAU — registro da empresa e do responsável técnico'],
 [/^7112/,'CREA — registro da empresa e do responsável técnico'],
 [/^75/,'CRMV — registro da empresa e do responsável técnico'],
 [/^85/,'Órgão de educação competente, conforme nível/modalidade de ensino'],
];
export function councilFor(cnae,manual){
 if(manual?.trim())return manual.trim();
 const code=onlyDigits(cnae);
 for(const[re,text]of COUNCILS)if(re.test(code))return text;
 return '';
}
export function defaultCosts(form){
 const seg=classifyCnae(form.cnaePrincipal).segment;
 const council=councilFor(form.cnaePrincipal,form.conselho);
 const go=String(form.uf||'').toUpperCase()==='GO';
 const juntaNote=go?'Referência JUCEG 2026 p/ ME: R$ 192 contrato padrão a R$ 352 contrato próprio':'Tabela da Junta do estado — confirmar na guia';
 const rows=[
  {id:'junta',label:form.tipo==='abertura'?'Junta Comercial — registro do contrato/ato':form.tipo==='alteracao'?'Junta Comercial — registro da alteração':'Junta Comercial — registro do distrato/baixa',amount:go?192:0,note:juntaNote,confirm:!go},
  {id:'receita',label:'Receita Federal — CNPJ e opção de regime',amount:0,note:'Sem taxa federal de inscrição',confirm:false},
  {id:'prefeitura',label:'Prefeitura — cadastro municipal / alvará',amount:345,note:'Estimativa média; varia por município, metragem e atividade — confirmar',confirm:true},
 ];
 if(['saude','alimentacao','beleza'].includes(seg))rows.push({id:'sanitaria',label:'Licença sanitária / vigilância',amount:0,note:'Valor municipal a confirmar conforme atividade e local',confirm:true});
 if(council)rows.push({id:'conselho',label:'Conselho de classe — inscrição da empresa',amount:seg==='saude'?655:0,note:seg==='saude'?'Referência: inscrição + certificado; anuidade e isenções conforme o conselho':'Taxa e anuidade conforme o conselho — confirmar',confirm:true});
 if(seg==='comercio'||seg==='industria')rows.push({id:'estadual',label:'Inscrição estadual (ICMS), se houver circulação de mercadorias',amount:0,note:'Sem taxa presumida; confirmar exigência pela operação',confirm:true});
 rows.push({id:'certificado',label:'Certificado digital e-CNPJ (anual)',amount:300,note:'Referência de mercado R$ 180–500/ano conforme certificadora',confirm:true});
 return rows;
}
export function buildContent(form){
 const seg=classifyCnae(form.cnaePrincipal);
 const council=councilFor(form.cnaePrincipal,form.conselho);
 const abertura=form.tipo==='abertura',alteracao=form.tipo==='alteracao';
 const escopo=abertura?[
  'Viabilidade de nome/endereço e definição de natureza, porte, CNAEs e regime',
  'Contrato social/ato constitutivo registrado na Junta Comercial',
  'CNPJ e opção de regime, com contador responsável declarado',
  'Cadastro/inscrição municipal, alvará e liberação de nota fiscal',
  ...(seg.segment==='comercio'||seg.segment==='industria'?['Inscrição estadual e parametrização fiscal, quando aplicável']:[]),
  ...(['saude','alimentacao','beleza'].includes(seg.segment)?['Licença sanitária junto à vigilância']:[]),
  ...(council?['Inscrição da empresa no conselho de classe, com responsável técnico']:[]),
  'Certificado digital, orientação de conta PJ, emissor de notas e início da rotina contábil',
 ]:alteracao?[
  'Análise do cadastro atual e do impacto da alteração',
  'Alteração contratual e registro na Junta Comercial',
  'Atualização de CNPJ, cadastros e licenças afetadas',
  ...(council?['Atualização no conselho de classe/responsável técnico, se mudar']:[]),
  'Reparametrização de notas, regime e obrigações',
 ]:[
  'Levantamento de pendências fiscais, trabalhistas e cadastrais',
  'Distrato/ato de extinção e registro na Junta Comercial',
  'Baixa do CNPJ e dos cadastros municipal/estadual',
  ...(council?['Baixa/cancelamento no conselho de classe, quando aplicável']:[]),
  'Encerramento de licenças/certificado, obrigações finais e guarda de documentos',
 ];
 const obrigatoriedades=[
  `CNAE principal ${form.cnaePrincipal||'a informar'} — segmento: ${seg.label}`,
  ...(form.cnaesSecundarios?.trim()?[`CNAEs secundários: ${form.cnaesSecundarios.trim()} (licença própria quando exigida)`]:[]),
  ...(council?[`Conselho de classe: ${council}`]:['Conselho de classe: não identificado para o CNAE — confirmar antes do protocolo']),
  ...(['saude','alimentacao','beleza'].includes(seg.segment)?['Licença sanitária, responsável técnico e rotinas de biossegurança/resíduos']:[]),
  ...(seg.segment==='comercio'||seg.segment==='industria'?['Inscrição estadual, NF-e/NFC-e e controle de estoque']:[]),
  ...(seg.segment==='construcao'?['Cadastro de obra (CNO) e retenções de INSS, quando houver obra']:[]),
  ...(seg.segment==='transporte'?['Registros/licenças de transporte conforme a operação']:[]),
  'Alvará municipal e endereço compatível com a atividade',
 ];
 const regime=String(form.regime||'').toLowerCase();
 const cliente=[
  seg.segment==='comercio'||seg.segment==='industria'?'Emitir NF-e/NFC-e de cada venda; controlar estoque':'Emitir NFS-e de cada atendimento (recibo eletrônico)',
  'Enviar notas, extratos e comprovantes; pagar guias pela conta PJ',
  'Manter licenças/conselho/cadastro atualizados e comunicar mudanças',
  ...(form.funcionarios==='sim'?['Informar admissões, demissões, férias e ponto (folha/eSocial)']:['Sem funcionários: avisar se contratar (ativa folha/eSocial)']),
 ];
 const contabilidade=[
  regime.includes('simples')?'PGDAS-D e DAS até o dia 20; controle do Fator R':'Apuração mensal do regime e guias nos prazos legais',
  form.funcionarios==='sim'?'Folha, eSocial, DCTFWeb/FGTS Digital e obrigações trabalhistas':'eSocial/DCTFWeb do pró-labore dos sócios',
  'Escrituração, conciliação e guarda de documentos',
  regime.includes('simples')?'DEFIS anual do Simples Nacional':'ECD/ECF e declarações anuais do regime, quando aplicáveis',
  ...(seg.segment==='saude'?['Dmed anual, quando aplicável']:[]),
  'Acompanhamento de prazos, certidões e mudanças de regra',
 ];
 return{segment:seg,escopo,obrigatoriedades,cliente,contabilidade};
}
export function totals(form,costs,extras){
 const num=v=>Math.max(0,Number(String(v??'').replace(',','.'))||0);
 const custas=costs.reduce((s,r)=>s+num(r.amount),0);
 const honorarios=num(form.honorarioServico)+extras.reduce((s,r)=>s+num(r.amount),0);
 const mensalidade=num(form.mensalidade);
 return{custas,honorarios,mensalidade,totalInicial:custas+honorarios,primeiroMes:custas+honorarios+mensalidade,
  aConfirmar:costs.filter(r=>r.confirm).length};
}

// ---------- Fator R, comparativo, condições, validações ----------
export const num=v=>Math.max(0,Number(String(v??'').replace(/\./g,'').replace(',','.'))||0);
const FATOR_R_SEGMENTS=['saude','servicos','educacao','beleza'];
export function fatorRAplica(form){
 if(form.incluirFatorR==='nao')return false;
 if(form.incluirFatorR==='sim')return true;
 return String(form.regime||'').toLowerCase().includes('simples')&&FATOR_R_SEGMENTS.includes(classifyCnae(form.cnaePrincipal).segment);
}
export function fatorR(form){
 const faturamento=num(form.faturamentoEstimado);
 const proLaboreInformado=num(form.proLabore);
 const minimo=Math.round(faturamento*0.28*100)/100;
 const percentual=faturamento>0?proLaboreInformado/faturamento:null;
 return{aplica:fatorRAplica(form),faturamento,proLaboreInformado,proLaboreMinimo:minimo,percentual,
  anexo:percentual===null?null:percentual>=0.28?'III':'V',
  alerta:faturamento<=0?'Informe o faturamento estimado para calcular o pró-labore mínimo de 28%.'
   :proLaboreInformado<=0?'Pró-labore não informado: para segurar o Anexo III, planeje pelo menos 28% do faturamento.'
   :percentual>=0.28?'Pró-labore informado atinge 28% do faturamento: tendência ao Anexo III, se mantido na janela de 12 meses.'
   :'Pró-labore abaixo de 28% do faturamento: risco de Anexo V, bem mais caro. Ajuste antes de fechar.'};
}
// Tabelas do Simples (2026) — mesmas faixas do comparador tributário do app.
const BANDS=[180000,360000,720000,1800000,3600000,4800000];
const SIMPLES={
 I:[[.04,0],[.073,5940],[.095,13860],[.107,22500],[.143,87300],[.19,378000]],
 III:[[.06,0],[.112,9360],[.135,17640],[.16,35640],[.21,125640],[.33,648000]],
 V:[[.155,0],[.18,4500],[.195,9900],[.205,17100],[.23,62100],[.305,540000]],
};
export function simplesRate(annex,monthly){
 const rbt12=monthly*12;if(rbt12<=0)return 0;
 const idx=Math.max(0,BANDS.findIndex(b=>rbt12<=b));
 const[nominal,deduction]=SIMPLES[annex][idx<0?5:idx];
 return Math.max(0,(rbt12*nominal-deduction)/rbt12);
}
function irpfMonthly(base){
 const table=[[2428.80,0,0],[2826.65,.075,182.16],[3751.05,.15,394.16],[4664.68,.225,675.49],[Infinity,.275,908.73]];
 const[,rate,deduction]=table.find(([limit])=>base<=limit);
 let tax=Math.max(0,base*rate-deduction);
 // Lei 15.270/2025: redução até zerar o IR de rendimentos até R$ 5.000/mês,
 // decrescente até R$ 7.350. Aproximação linear declarada na proposta.
 if(base<=5000)tax=0;
 else if(base<7350)tax=tax*(base-5000)/2350;
 return tax;
}
export function regimeComparison(form){
 const base=num(form.faturamentoEstimado);
 if(base<=0)return{rows:[],premissas:[]};
 const seg=classifyCnae(form.cnaePrincipal).segment;
 const comercio=seg==='comercio'||seg==='industria';
 const iss=num(form.aliquotaIss||2)/100;
 const scenarios=[['Metade do estimado',base/2],['Faturamento estimado',base],['Dobro do estimado',base*2]];
 const rows=scenarios.map(([label,monthly])=>{
  const simplesIII=monthly*simplesRate(comercio?'I':'III',monthly);
  const simplesV=comercio?null:monthly*simplesRate('V',monthly);
  const irpjBase=monthly*(comercio?.08:.32),csllBase=monthly*(comercio?.12:.32);
  const presumido=irpjBase*.15+Math.max(0,irpjBase-20000)*.10+csllBase*.09+monthly*.0365+(comercio?0:monthly*iss);
  const inssAutonomo=Math.min(monthly*.20,8475.55*.20);
  const autonomo=comercio?null:inssAutonomo+monthly*iss+monthly*.042+irpfMonthly(Math.max(0,monthly*.70-inssAutonomo));
  return{label,monthly,simplesIII,simplesV,presumido,autonomo};
 });
 const premissas=[
  'Simulação ilustrativa com faturamento estável; RBT12 = faturamento mensal × 12, tabelas do Simples de 2026.',
  comercio?'Lucro Presumido: presunções IRPJ 8% / CSLL 12%, PIS/Cofins 3,65%; ICMS não incluído (depende de produto/estado).'
   :'Lucro Presumido: presunções IRPJ/CSLL 32%, PIS/Cofins 3,65% e ISS estimado de '+(form.aliquotaIss||2)+'% (confirmar no município).',
  ...(comercio?[]:['Autônomo/CNPJ técnico: INSS 20% até o teto, ISS estimado, CBS/IBS 4,20% (redução de 60% p/ saúde) e IRPF com livro-caixa de 30% e redução da Lei 15.270/2025 aproximada.']),
  'Não inclui honorários contábeis, anuidades, folha de funcionários nem créditos tributários. Conferir no estudo de enquadramento antes de decidir.',
 ];
 return{rows,premissas,comercio};
}
export function commercialTerms(form){
 const tipo=form.tipo;
 const incluido=tipo==='abertura'?[
   'Viabilidade, contrato e registro na Junta Comercial',
   'CNPJ, regime e cadastros aplicáveis',
   'Licenças e conselho previstos nesta proposta',
   'Orientação de certificado, conta PJ e notas',
   'Início da rotina contábil e obrigações descritas',
 ]:tipo==='alteracao'?[
   'Análise de impacto e alteração registrada',
   'Atualização de CNPJ, cadastros e licenças afetadas',
   'Reparametrização fiscal e de notas',
 ]:[
   'Levantamento de pendências antes da baixa',
   'Distrato, baixa na Junta, CNPJ e cadastros',
   'Encerramento de licenças/conselho e obrigações finais',
   'Orientação de guarda de documentos',
 ];
 const naoIncluido=[
   'Custas acima do estimado, multas e débitos anteriores',
   'Certificado digital, aluguel e adequações do local',
   'Jurídico/contencioso e regularização de períodos passados',
   'Tributos mensais da empresa (DAS/guias)',
 ];
 const documentos=tipo==='baixa'?[
   'Contrato/alterações, cartão CNPJ e inscrições',
   'Certidões e pendências conhecidas',
   'Documento/CPF dos sócios e certificado vigente',
 ]:[
   'Identidade, CPF e comprovante de endereço dos sócios',
   'Endereço do estabelecimento e IPTU/locação, se houver',
   'Nome fantasia e atividades exercidas de fato',
   ...(classifyCnae(form.cnaePrincipal).segment==='saude'?['Registro no conselho e dados do responsável técnico']:[]),
   'Conta gov.br prata/ouro dos sócios',
 ];
 const proximosPassos=[
   'Aprovar a proposta dentro da validade',
   'Enviar os documentos; conferência pela MetOn',
   'Pagar na forma escolhida; protocolo do serviço',
   'Acompanhar deferimentos e entregar cadastros liberados',
 ];
 const parcelas=Math.max(1,Math.round(num(form.parcelas)||1));
 const entrada=num(form.entradaPercentual);
 let pagamento='Honorários à vista na aprovação da proposta; custas de órgãos pagas nas guias, nas datas de cada protocolo.';
 if(form.formaPagamento==='parcelado')pagamento='Honorários em '+parcelas+' parcela(s) mensais, primeira na aprovação; custas de órgãos pagas nas guias, nas datas de cada protocolo.';
 if(form.formaPagamento==='entrada')pagamento='Honorários com entrada de '+entrada+'% na aprovação e saldo em '+parcelas+' parcela(s) mensais; custas de órgãos pagas nas guias, nas datas de cada protocolo.';
 return{incluido,naoIncluido,documentos,proximosPassos,pagamento};
}
export function validateBudget(form,costs){
 const warnings=[];
 if(!String(form.cliente||'').trim())warnings.push('Cliente/prospect não informado: a proposta sai sem destinatário.');
 if(!onlyDigits(form.cnaePrincipal))warnings.push('CNAE principal não informado: obrigatoriedades e conselho ficam genéricos.');
 if(!String(form.municipio||'').trim()||!String(form.uf||'').trim())warnings.push('Município/UF não informados: custas municipais e de Junta ficam sem referência.');
 if(num(form.honorarioServico)<=0)warnings.push('Honorários MetOn zerados: confira se é cortesia ou falta preencher.');
 const semValor=costs.filter(r=>r.confirm&&num(r.amount)<=0);
 if(semValor.length)warnings.push(semValor.length+' custa(s) “a confirmar” sem valor ('+semValor.map(r=>r.label.split(' — ')[0]).join(', ')+'): total inicial pode ficar abaixo do real.');
 if(fatorRAplica(form)&&num(form.faturamentoEstimado)<=0)warnings.push('Atividade sujeita ao Fator R sem faturamento estimado: pró-labore mínimo não calculado.');
 if(String(form.regime||'').toLowerCase().includes('mei')&&classifyCnae(form.cnaePrincipal).segment==='saude')
  warnings.push('Regime MEI com atividade de saúde: profissões regulamentadas em geral não cabem no MEI — conferir.');
 return warnings;
}
export function upsertDraft(list,draft){
 const rest=(list||[]).filter(d=>d.id!==draft.id);
 return[draft,...rest].sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0,30);
}
export function duplicateDraft(draft,newId,now){
 return{...JSON.parse(JSON.stringify(draft)),id:newId,name:(draft.name||'Orçamento')+' (cópia)',updatedAt:now};
}
