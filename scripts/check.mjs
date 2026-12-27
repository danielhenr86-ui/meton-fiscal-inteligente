import{readFileSync}from'node:fs';
const s=readFileSync('src/App.jsx','utf8'),f=readFileSync('src/supabase.js','utf8'),p=readFileSync('src/ProposalBuilder.jsx','utf8'),d=readFileSync('src/ProposalPrint.jsx','utf8'),a=readFileSync('src/proposal-print-abnt.css','utf8'),c=readFileSync('src/styles.css','utf8');
const bad=['service_role','SUPABASE_SECRET','VITE_SERVICE_ROLE'];
for(const value of bad){if(s.includes(value)||f.includes(value)){console.error('Potential secret usage:',value);process.exit(1)}}
for(const token of ['Dashboard','Empresas','Pendências','Obrigações','Auditoria','Certidões','Legislação','Documentos','Regras','Academia','Precificação de propostas','Compor proposta']){if(!s.includes(token)){console.error('Missing CRM module:',token);process.exit(1)}}
if(!p.includes("import ProposalPrint from './ProposalPrint'")){console.error('Missing proposal print integration');process.exit(1)}
if(!p.includes("document.title='Proposta '+safeName+' '+datePart")){console.error('Missing proposal filename convention');process.exit(1)}
if(!p.includes('current.expires_on')){console.error('Missing persisted proposal expiration');process.exit(1)}
if(!d.includes('10 (dez) dias corridos')||!d.includes('Válida até')){console.error('Missing commercial proposal validity terms');process.exit(1)}
if(!d.includes('ACEITE DA PROPOSTA')||!d.includes('INVESTIMENTO TOTAL')){console.error('Missing commercial proposal sections');process.exit(1)}
if(!d.includes("import './proposal-print-abnt.css'")){console.error('Missing A4 proposal print stylesheet');process.exit(1)}
for(const token of ['size: A4 portrait','margin: 30mm 20mm 20mm 30mm','line-height: 1.5','orphans: 3','widows: 3']){if(!a.includes(token)){console.error('Missing print standard:',token);process.exit(1)}}
for(const token of ['size: A4 portrait','margin: 15mm 16mm','.proposal-print-sheet','position: static !important','padding: 0 !important']){if(!c.includes(token)){console.error('Missing consistent pagination rule:',token);process.exit(1)}}
console.log('MetOn CRM and M1 commercial proposal checks passed.');

// Bloco 2: varredura de segredos em todo o código e artefatos de reprodução.
import{readdirSync,existsSync}from'node:fs';import{join}from'node:path';
const walk=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);
const secretPatterns=[/sb_secret_[A-Za-z0-9_-]{10,}/,/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/];
for(const file of[...walk('src'),...walk('supabase/functions'),...walk('scripts')]){
  if(file.endsWith('check.mjs'))continue;
  const content=readFileSync(file,'utf8');
  if(file.startsWith('src/')){for(const value of bad){if(content.includes(value)){console.error('Potential secret usage:',value,'in',file);process.exit(1)}}}
  for(const pattern of secretPatterns){if(pattern.test(content)){console.error('Potential secret format in',file);process.exit(1)}}
}
if(!existsSync('package-lock.json')){console.error('Missing package-lock.json');process.exit(1)}
const supaConfig=readFileSync('supabase/config.toml','utf8');
for(const fn of['invite-team-member','validate-and-upload-proposal-pdf','sync-simples-news','sync-receita-agenda','expire-proposal-documents']){if(!supaConfig.includes('[functions.'+fn+']')){console.error('Missing function in supabase/config.toml:',fn);process.exit(1)}}
const vercel=readFileSync('vercel.json','utf8');
for(const header of['Content-Security-Policy','Strict-Transport-Security','X-Content-Type-Options']){if(!vercel.includes(header)){console.error('Missing security header in vercel.json:',header);process.exit(1)}}
const gitignore=readFileSync('.gitignore','utf8');
for(const pattern of['*.pem','*.p12','*.key']){if(!gitignore.includes(pattern)){console.error('Missing certificate pattern in .gitignore:',pattern);process.exit(1)}}
console.log('Bloco 2 reproduction checks passed.');

// Bloco 4: calendário fiscal presente e catálogo com fontes oficiais.
const cal=readFileSync('src/fiscalCalendar.js','utf8'),cat=readFileSync('src/fiscalCatalog.js','utf8');
for(const token of ['computeDueDate','alertTier','nationalHolidays','bankNonBusinessDays']){if(!cal.includes(token)){console.error('Missing fiscal calendar piece:',token);process.exit(1)}}
for(const code of ['DAS-MEI','PGDAS-D','DCTFWEB','EFD-REINF','ESOCIAL','FGTS-DIGITAL','EFD-CONTRIB','ECD','ECF','MUN-ISS']){if(!cat.includes("codigo: '"+code+"'")){console.error('Missing catalog obligation:',code);process.exit(1)}}
if((cat.match(/fonte_oficial_url: 'https:\/\//g)||[]).length<20){console.error('Catalog rules must carry official sources');process.exit(1)}
console.log('Bloco 4 fiscal calendar checks passed.');

// Bloco 5: contatos, coleta com link público e log de envios.
const coleta=readFileSync('src/ColetaDocumentos.jsx','utf8'),coletaPublica=readFileSync('src/ColetaPublica.jsx','utf8'),comunicacao=readFileSync('src/communication.js','utf8');
for(const token of ['document_requests','document_request_items','communication_log','newCollectionToken','hashToken']){if(!coleta.includes(token)&&!comunicacao.includes(token)){console.error('Missing Bloco 5 piece:',token);process.exit(1)}}
if(!coletaPublica.includes('/functions/v1/coleta-documentos')){console.error('Public collection page must call the edge function');process.exit(1)}
if(coletaPublica.includes("from('documents')")||coletaPublica.includes("from('documentos')")){console.error('Public collection page must not touch tables/storage directly');process.exit(1)}
if(!s.includes('coleta')){console.error('Missing public collection route in App.jsx');process.exit(1)}
if(!supaConfig.includes('[functions.coleta-documentos]')){console.error('Missing coleta-documentos in supabase/config.toml');process.exit(1)}
const migracao5=readFileSync('supabase/migrations/20261227050000_bloco5_contatos_coleta.sql','utf8');
for(const token of ['document_requests','document_request_items','communication_log','token_hash']){if(!migracao5.includes(token)){console.error('Missing Bloco 5 migration piece:',token);process.exit(1)}}
console.log('Bloco 5 contacts and document collection checks passed.');

// Bloco 6: honorários — geração, PIX copia-e-cola, régua, baixa e gateway
// preparado, com a chave PIX fora do código.
const billing=readFileSync('src/billing.js','utf8'),fees=readFileSync('src/ClientFees.jsx','utf8');
for(const token of ['planGeneration','pixPayload','lateAmount','dunningStage','parseStatement','matchStatement']){if(!billing.includes(token)){console.error('Missing Bloco 6 billing piece:',token);process.exit(1)}}
if(!billing.includes('br.gov.bcb.pix')){console.error('PIX payload must use the BCB arrangement GUI');process.exit(1)}
for(const token of ['billing_settings','Gerar cobranças da competência','Régua de cobrança','Baixa semi-automática','emitir-cobranca']){if(!fees.includes(token)){console.error('Missing Bloco 6 fees piece:',token);process.exit(1)}}
if(/60136008000101|60\.136\.008/.test(fees)||/60136008000101/.test(billing)){console.error('PIX key must not be hardcoded in the front');process.exit(1)}
const migracao6=readFileSync('supabase/migrations/20261227060000_bloco6_honorarios.sql','utf8');
for(const token of ['billing_settings','fee_charges_servico_competencia_idx','pago_em','dia_vencimento']){if(!migracao6.includes(token)){console.error('Missing Bloco 6 migration piece:',token);process.exit(1)}}
for(const fn of['emitir-cobranca','billing-webhook']){if(!supaConfig.includes('[functions.'+fn+']')){console.error('Missing function in supabase/config.toml:',fn);process.exit(1)}}
console.log('Bloco 6 billing checks passed.');

// Bloco 7: ciclo comercial — status/follow-up/aceite/conversão por RPC,
// gate de papel sem organização fixa e design system por tokens.
const ciclo=readFileSync('src/ProposalCycle.jsx','utf8'),cicloLogica=readFileSync('src/proposalCycle.js','utf8'),
  aceitePublico=readFileSync('src/ProposalAcceptancePublic.jsx','utf8');
for(const token of ['transition_proposal_status','create_proposal_acceptance_link','revoke_proposal_acceptance_link','convert_proposal','proposal_events','onboarding_items']){
  if(!ciclo.includes(token)){console.error('Missing Bloco 7 cycle piece:',token);process.exit(1)}
}
for(const token of ['PROPOSAL_TRANSITIONS','followUpPlan','conversionPlan','ONBOARDING_TEMPLATE','funnelCounts']){
  if(!cicloLogica.includes(token)){console.error('Missing Bloco 7 logic piece:',token);process.exit(1)}
}
if(/259227ed-aa52-472e-a30d-f76a35719e6d/.test(s)){console.error('Hardcoded organization gate must be gone from App.jsx');process.exit(1)}
if(!s.includes('proposalsEnabled')||!s.includes("canWrite=approved&&(role==='admin'||role==='analista')")){
  console.error('Proposal gate must be role/approved based');process.exit(1)
}
if(!s.includes('aceite\\/')||!aceitePublico.includes('/functions/v1/proposta-aceite')){
  console.error('Public acceptance route/function missing');process.exit(1)
}
if(aceitePublico.includes("from('proposals')")||aceitePublico.includes("from('proposal_acceptance_links')")){
  console.error('Public acceptance page must not touch tables directly');process.exit(1)
}
if(!aceitePublico.includes('não é assinatura eletrônica qualificada')){
  console.error('Acceptance page must state the simple-acceptance limit');process.exit(1)
}
const migracao7=readFileSync('supabase/migrations/20261227070000_bloco7_ciclo_comercial.sql','utf8');
for(const token of ['proposal_events','proposal_acceptance_links','onboarding_items','transition_proposal_status','convert_proposal','token_hash','client_services_proposal_declaration_idx']){
  if(!migracao7.includes(token)){console.error('Missing Bloco 7 migration piece:',token);process.exit(1)}
}
if(/grant\s+(insert|update|delete)[^;]*on table public\.proposals\s+to authenticated/i.test(migracao7)){
  console.error('Bloco 7 must not reopen direct writes on proposals');process.exit(1)
}
if(!supaConfig.includes('[functions.proposta-aceite]')){console.error('Missing proposta-aceite in supabase/config.toml');process.exit(1)}
for(const token of ['--ds-primary','--ds-surface','--ds-nav','[role=tablist]','.funnel-card','.followup-card',':focus-visible','prefers-reduced-motion']){
  if(!c.includes(token)){console.error('Missing design system piece:',token);process.exit(1)}
}
console.log('Bloco 7 commercial cycle and design system checks passed.');

// Bloco 8: painel gerencial + reforma 2027 por cliente.
const painel=readFileSync('src/ManagementPanel.jsx','utf8'),gestao=readFileSync('src/management.js','utf8');
for(const token of ['managementSummary','feeVsEffort','reformExposure','reformSimulation','reformClientSummary','reform_client_plans']){
  if(!painel.includes(token)){console.error('Missing Bloco 8 panel piece:',token);process.exit(1)}
}
for(const token of ['monthlyEquivalent','receivedByMonth','overdueByOwner','REFORM_CHECKLIST','inventoryCredit','0.0925']){
  if(!gestao.includes(token)){console.error('Missing Bloco 8 logic piece:',token);process.exit(1)}
}
if(!s.includes('reports:ManagementPanel')||!s.includes("'reform_client_plans'")){
  console.error('Management panel must be wired as reports with optional entity');process.exit(1)
}
const migracao8=readFileSync('supabase/migrations/20261227080000_bloco8_painel_reforma.sql','utf8');
for(const token of ['reform_client_plans','unique (org_id, company_id)','private.can_write','private.is_member']){
  if(!migracao8.includes(token)){console.error('Missing Bloco 8 migration piece:',token);process.exit(1)}
}
if(/grant[^;]*on table public\.reform_client_plans to anon/i.test(migracao8)
  ||/create policy[^;]*to anon/i.test(migracao8)){
  console.error('Bloco 8 must not grant anon on reform_client_plans');process.exit(1)
}
for(const token of ['.mgmt-bar','.mgmt-progress','.mgmt-check']){
  if(!c.includes(token)){console.error('Missing Bloco 8 style piece:',token);process.exit(1)}
}
console.log('Bloco 8 management panel and reform checks passed.');

// Bloco 9: UX e acabamento — fila do dia, página da empresa com abas,
// calendário de tarefas, URLs por tela, terminologia, acessibilidade,
// Error Boundary, lazy loading, skeleton e módulos congelados.
const fila=readFileSync('src/dayQueue.js','utf8'),filaUI=readFileSync('src/DayQueue.jsx','utf8'),
  telas=readFileSync('src/views.jsx','utf8'),utils=readFileSync('src/utils.js','utf8'),
  pacote=readFileSync('package.json','utf8');
for(const token of ['buildDayQueue','calendarMonth','shiftISODate','filterDayQueue','aConfirmar','fee_charges','certidoes','document_requests']){
  if(!fila.includes(token)){console.error('Missing Bloco 9 day queue piece:',token);process.exit(1)}
}
for(const token of ['FilaDoDia','TaskCalendar','QueueSkeleton','Agrupar por cliente','Prazo a confirmar']){
  if(!filaUI.includes(token)){console.error('Missing Bloco 9 queue UI piece:',token);process.exit(1)}
}
for(const token of ['PAGE_SLUGS','parseRoute','popstate','pushState','document.title','ErrorBoundary','React.lazy','Suspense','FROZEN_PAGES','FrozenBanner','aria-current','aria-expanded','alertdialog','initialCompanyId','firstLoad']){
  if(!s.includes(token)){console.error('Missing Bloco 9 App piece:',token);process.exit(1)}
}
for(const slug of ['painel','notificacoes','empresas','certidoes','honorarios','precificacao','propostas','pendencias','motor-obrigacoes','obrigacoes','cnae','comparar-regimes','auditoria','legislacao','documentos','compliance','regras-fiscais','academia','painel-gerencial','equipe','perfil']){
  if(!s.includes("'"+slug+"'")){console.error('Missing Bloco 9 route slug:',slug);process.exit(1)}
}
for(const lazy of ['ProposalBuilder','TaxRegimeComparator','ManagementPanel','ColetaDocumentos','ClientFees']){
  if(!s.includes("React.lazy(()=>import('./"+lazy+"'))")){console.error('Missing Bloco 9 lazy screen:',lazy);process.exit(1)}
}
for(const token of ['role="tablist"','role="tabpanel"','aria-selected','ArrowRight','initialCompanyId','TaskCalendar','FilaDoDia','metric-button','status-pop','Escape']){
  if(!telas.includes(token)){console.error('Missing Bloco 9 views piece:',token);process.exit(1)}
}
for(const token of ['ativa','suspensa','inativa','rascunho','verificada','positiva_com_efeitos','negativa','vencida','paga','aberta','aguardando','parcial','recebida','statusLabel']){
  if(!utils.includes(token)){console.error('Missing Bloco 9 terminology piece:',token);process.exit(1)}
}
for(const cru of ['<Badge status={x.status}>{x.status}</Badge>','<Badge status={t.prioridade}>{t.prioridade}</Badge>','<Badge status={x.situacao}>{x.situacao}</Badge>']){
  if(telas.includes(cru)){console.error('Raw status display must be gone:',cru);process.exit(1)}
}
for(const token of ['.dq-item','.task-cal-cell','.skeleton-line','.nav-frozen','.frozen-banner','.status-pop','prefers-reduced-motion']){
  if(!c.includes(token)){console.error('Missing Bloco 9 style piece:',token);process.exit(1)}
}
if(!pacote.includes('node scripts/test-bloco9.mjs')||!existsSync('scripts/test-bloco9.mjs')){
  console.error('Missing Bloco 9 automated tests wiring');process.exit(1)
}
console.log('Bloco 9 UX and finishing checks passed.');

// Correção 27/12/2026: filtro "Só exceções" do Motor e robustez da recarga.
const filaMotor=readFileSync('src/obligationQueue.js','utf8'),
  motor=readFileSync('src/ObligationEngine.jsx','utf8'),
  recarga=readFileSync('src/reloadData.js','utf8');
for(const token of ['EXCEPTION_STATUSES','competenceAssessments','exceptionAssessments','visibleAssessments']){
  if(!filaMotor.includes(token)){console.error('Missing obligation queue piece:',token);process.exit(1)}
}
if(!motor.includes('competenceAssessments(assessments,competencia)')||!motor.includes('visibleAssessments(rows,filter)')){
  console.error('ObligationEngine must derive metrics from whole competence and filter only the list');process.exit(1)
}
if(motor.includes("(!filter||a.status===filter)")){
  console.error("Filter 'excecoes' must not be treated as a status in rows");process.exit(1)
}
for(const token of ['mergeReloadResults','reloadFailureMessage','última carga boa','preserved']){
  if(!recarga.includes(token)){console.error('Missing reload robustness piece:',token);process.exit(1)}
}
for(const token of ['mergeReloadResults','reloadFailureMessage','dataRef','dataOrgRef']){
  if(!s.includes(token)){console.error('Missing App reload piece:',token);process.exit(1)
  }
}
if(!existsSync('scripts/test-filtro-recarga.mjs')){
  console.error('Missing filtro+recarga automated tests');process.exit(1)
}
console.log('Filtro de exceções e recarga robusta checks passed.');
