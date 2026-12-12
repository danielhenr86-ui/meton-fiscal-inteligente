import{readFileSync}from'node:fs';
const s=readFileSync('src/App.jsx','utf8'),f=readFileSync('src/supabase.js','utf8'),p=readFileSync('src/ProposalBuilder.jsx','utf8'),d=readFileSync('src/ProposalPrint.jsx','utf8');
const bad=['service_role','SUPABASE_SECRET','VITE_SERVICE_ROLE'];
for(const value of bad){if(s.includes(value)||f.includes(value)){console.error('Potential secret usage:',value);process.exit(1)}}
for(const token of ['Dashboard','Empresas','Pendências','Obrigações','Auditoria','Certidões','Legislação','Documentos','Regras','Academia','Precificação de propostas','Compor proposta']){if(!s.includes(token)){console.error('Missing CRM module:',token);process.exit(1)}}
if(!p.includes("import ProposalPrint from './ProposalPrint'")){console.error('Missing proposal print integration');process.exit(1)}
if(!p.includes("document.title='Proposta '+safeName+' '+datePart")){console.error('Missing proposal filename convention');process.exit(1)}
if(!p.includes('current.expires_on')){console.error('Missing persisted proposal expiration');process.exit(1)}
if(!d.includes('10 (dez) dias corridos')||!d.includes('Válida até')){console.error('Missing commercial proposal validity terms');process.exit(1)}
if(!d.includes('ACEITE DA PROPOSTA')||!d.includes('INVESTIMENTO TOTAL')){console.error('Missing commercial proposal sections');process.exit(1)}
console.log('MetOn CRM and M1 commercial proposal checks passed.');
