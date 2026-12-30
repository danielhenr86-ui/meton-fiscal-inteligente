// Orçamento de abertura / alteração / baixa — regras simples e editáveis.
// Valores são referências estimadas: a guia do órgão é o valor final.
export const SERVICE_TYPES={
 abertura:{label:'Abertura de empresa',verb:'abertura'},
 alteracao:{label:'Alteração cadastral / contratual',verb:'alteração'},
 baixa:{label:'Baixa de empresa',verb:'baixa'},
};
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
  'Consulta de viabilidade de nome e endereço e definição de natureza jurídica, porte, CNAEs e regime tributário',
  'Elaboração/registro do contrato social ou ato constitutivo na Junta Comercial',
  'Inscrição no CNPJ e opção pelo regime tributário pretendido, com contador responsável declarado quando exigido',
  'Cadastro municipal, inscrição municipal, alvará e liberação para emissão de nota fiscal',
  ...(seg.segment==='comercio'||seg.segment==='industria'?['Inscrição estadual e parametrização fiscal para circulação de mercadorias, quando aplicável']:[]),
  ...(['saude','alimentacao','beleza'].includes(seg.segment)?['Licença sanitária e adequações documentais exigidas pela vigilância']:[]),
  ...(council?['Inscrição da empresa no conselho de classe e indicação do responsável técnico']:[]),
  'Certificado digital, conta PJ orientada, emissor de notas e início da rotina contábil',
 ]:alteracao?[
  'Análise do cadastro atual e do impacto tributário/societário da alteração',
  'Alteração contratual e registro na Junta Comercial',
  'Atualização de CNPJ, cadastros municipal/estadual e licenças afetadas',
  ...(council?['Atualização no conselho de classe e do responsável técnico, se houver mudança']:[]),
  'Reparametrização de notas, regime e obrigações após o deferimento',
 ]:[
  'Levantamento de pendências fiscais, trabalhistas e cadastrais antes da baixa',
  'Distrato/ato de extinção e registro na Junta Comercial',
  'Baixa do CNPJ e dos cadastros municipal/estadual',
  ...(council?['Baixa/cancelamento no conselho de classe, quando aplicável']:[]),
  'Encerramento de licenças, certificado, obrigações finais e guarda de documentos pelo prazo legal',
 ];
 const obrigatoriedades=[
  `CNAE principal ${form.cnaePrincipal||'a informar'} — segmento: ${seg.label}`,
  ...(form.cnaesSecundarios?.trim()?[`CNAEs secundários informados: ${form.cnaesSecundarios.trim()} — cada atividade pode atrair licença própria`]:[]),
  ...(council?[`Conselho de classe: ${council}`]:['Conselho de classe: não identificado automaticamente para o CNAE informado — confirmar antes do protocolo']),
  ...(['saude','alimentacao','beleza'].includes(seg.segment)?['Licença sanitária, responsável técnico e rotinas de biossegurança/resíduos conforme a atividade']:[]),
  ...(seg.segment==='comercio'||seg.segment==='industria'?['Inscrição estadual, NF-e/NFC-e e controle de estoque quando houver mercadorias']:[]),
  ...(seg.segment==='construcao'?['Cadastro de obra (CNO) e retenções de INSS quando houver obra/serviço de construção']:[]),
  ...(seg.segment==='transporte'?['Registros e licenças de transporte conforme carga/passageiros e abrangência']:[]),
  'Alvará municipal e compatibilidade do endereço com a atividade (zoneamento)',
 ];
 const regime=String(form.regime||'').toLowerCase();
 const cliente=[
  seg.segment==='comercio'||seg.segment==='industria'?'Emitir NF-e/NFC-e de cada venda e manter controle de estoque':'Emitir NFS-e de cada atendimento/serviço (recibo eletrônico); recibo avulso não substitui a nota',
  'Enviar mensalmente notas, extratos, comprovantes e contratos; pagar guias pela conta da empresa',
  'Manter licenças, conselho de classe e dados cadastrais atualizados e comunicar mudanças',
  ...(form.funcionarios==='sim'?['Informar admissões, demissões, férias e ponto para folha e eSocial']:['Sem funcionários: informar se contratar, para ativar folha/eSocial completo']),
 ];
 const contabilidade=[
  regime.includes('simples')?'Apuração mensal no PGDAS-D e DAS até o dia 20; controle do Fator R quando aplicável':'Apuração mensal dos tributos do regime escolhido e guias nos prazos legais',
  form.funcionarios==='sim'?'Folha, eSocial, DCTFWeb/FGTS Digital e obrigações trabalhistas mensais':'eSocial/DCTFWeb do pró-labore dos sócios, quando houver retirada',
  'Escrituração contábil, conciliação e guarda organizada dos documentos',
  regime.includes('simples')?'DEFIS anual do Simples Nacional':'ECD/ECF e demais declarações anuais do regime, quando aplicáveis',
  ...(seg.segment==='saude'?['Dmed anual (pagamentos de pacientes pessoa física), quando aplicável']:[]),
  'Acompanhamento de prazos, certidões e orientação sobre mudanças de regra que afetem a empresa',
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
