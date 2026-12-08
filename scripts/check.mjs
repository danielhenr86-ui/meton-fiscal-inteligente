import{readFileSync}from'node:fs';
const s=readFileSync('src/App.jsx','utf8'),f=readFileSync('src/supabase.js','utf8');
const bad=['service_role','SUPABASE_SECRET','VITE_SERVICE_ROLE'];
for(const value of bad){if(s.includes(value)||f.includes(value)){console.error('Potential secret usage:',value);process.exit(1)}}
for(const token of ['Dashboard','Empresas','Pendências','Obrigações','Auditoria','Certidões','Legislação','Documentos','Regras','Academia','Precificação de propostas','Compor proposta','ProposalPrint']){if(!s.includes(token)){console.error('Missing CRM module:',token);process.exit(1)}}
console.log('MetOn CRM source checks passed.');
