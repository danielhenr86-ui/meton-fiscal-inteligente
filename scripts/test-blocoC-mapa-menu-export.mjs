// Bloco C — mapa de obrigações, menu automático, exportação com data/hora
// e relógio/tempo. Testes puros + presença no código das telas.
import assert from 'node:assert';
import {readFileSync} from 'node:fs';
import {buildObligationMap,mapWhatsAppSummary,regulatedHint} from '../src/obligationMap.js';
import {exportStamp,issuedLine} from '../src/exportStamp.js';
import {weatherSymbol,parseWeather,weatherUrl,clockLabel} from '../src/clockWeather.js';

let n=0;const ok=(c,m)=>{assert.ok(c,m);n++;};
const today=new Date(2027,0,5);

// Empresa Simples, sem folha, sem IE/IM (perfil JR/Lima).
const sn={id:'c1',razao_social:'JR Consórcios',cnpj:'12345678000190',regime:'SN',
 cnae_principal:'6619-3/02',cnaes_secundarios:[],possui_folha:false,municipio:'Anápolis',uf:'GO'};
const map=buildObligationMap(sn,{tasks:[],obligations:[],obligation_assessments:[]},today);
const byCode=Object.fromEntries(map.items.map(i=>[i.codigo,i]));
ok(byCode['PGDAS-D'].estado==='aplicavel','PGDAS-D aplicável no Simples');
ok(byCode['DAS'].proximoVencimento>='2027-01-05','DAS com próximo vencimento futuro');
ok(byCode['ESOCIAL'].estado==='nao_aplicavel'&&/folha/i.test(byCode['ESOCIAL'].motivo),'eSocial não aplicável sem folha, com motivo');
ok(byCode['DAS-MEI'].estado==='nao_aplicavel','DAS-MEI fora do Simples');
ok(byCode['DESTDA'].estado==='confirmar','DeSTDA confirmar sem IE');
ok(byCode['CNPJ'].estado==='aplicavel'&&byCode['IE'].estado==='confirmar','cadastros derivados sem inventar');
ok(map.warnings.some(w=>/inscrição estadual/i.test(w)),'aviso de cadastro incompleto');
ok(map.groups.length===4&&map.groups.every(g=>g.items.length>0),'4 grupos povoados');
ok(map.items.every(i=>i.responsavel&&i.fundamento&&i.periodicidade),'responsável/fundamento/periodicidade em todos');

// MEI com folha e CNAE de saúde: trabalhistas entram, conselho como confirmar.
const mei={id:'c2',razao_social:'Clínica MEI',cnpj:'1',regime:'MEI',cnae_principal:'8630-5/04',
 cnaes_secundarios:[],possui_folha:true,inscricao_municipal:'123',municipio:'Anápolis',uf:'GO'};
const map2=buildObligationMap(mei,{},today);
const b2=Object.fromEntries(map2.items.map(i=>[i.codigo,i]));
ok(b2['DAS-MEI'].estado==='aplicavel'&&b2['DASN-SIMEI'].estado==='aplicavel','MEI: DAS-MEI e DASN aplicáveis');
ok(b2['FGTS-DIGITAL'].estado==='aplicavel','com folha, FGTS aplicável');
ok(b2['CONSELHO']?.estado==='confirmar','CNAE saúde gera conselho como confirmar');
ok(regulatedHint(['6201-5/01'])===null,'CNAE comum não inventa conselho');

// Sem regime: nada conclui aplicável no catálogo.
const map3=buildObligationMap({id:'c3',razao_social:'X'},{} ,today);
ok(map3.items.filter(i=>i.grupo!=='cadastros').every(i=>i.estado==='confirmar'),'sem regime, catálogo só confirmar');

// Resumo WhatsApp com carimbo.
const summary=mapWhatsAppSummary(sn,map,'05/01/2027 às 09:30');
ok(summary.includes('Mapa de obrigações')&&summary.includes('Emitido em 05/01/2027 às 09:30'),'resumo com data/hora');
ok(!summary.includes('eSocial'),'resumo omite não aplicáveis');

// Data/hora de exportação.
ok(exportStamp(new Date(2026,11,31,19,4))==='31/12/2026 às 19:04','formato dd/mm/aaaa às hh:mm');
ok(issuedLine(new Date(2027,0,5,9,5)).includes('05/01/2027 às 09:05'),'linha de emissão');

// Tempo: símbolos, parse e degradação.
ok(weatherSymbol(0).icon==='sun'&&weatherSymbol(61).icon==='cloud-rain'&&weatherSymbol(95).icon==='cloud-lightning','símbolos WMO');
const w=parseWeather({current:{temperature_2m:29.6,weather_code:2},daily:{temperature_2m_max:[33.2],temperature_2m_min:[21.4]}});
ok(w.temp===30&&w.max===33&&w.min===21&&w.icon==='cloud-sun','parse Open-Meteo');
ok(parseWeather(null)===null&&parseWeather({})===null,'parse inválido degrada');
ok(weatherUrl().includes('api.open-meteo.com')&&weatherUrl().includes('America'),'URL pública sem chave');
ok(clockLabel(new Date(2026,11,31,19,4))==='19:04','relógio hh:mm');

// Presença nas telas/código.
const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
ok(app.includes('ClockWeather')&&app.includes('60000'),'relógio/tempo e menu 1 minuto no App');
ok(app.includes("querySelector('.sidebar')"),'timer ligado à interação com o menu');
const views=readFileSync(new URL('../src/views.jsx',import.meta.url),'utf8');
ok(views.includes("'mapa','Mapa de obrigações'")&&views.includes('<ObligationMap'),'aba Mapa na página da empresa');
const print=readFileSync(new URL('../src/ProposalPrint.jsx',import.meta.url),'utf8');
const budget=readFileSync(new URL('../src/BudgetProposal.jsx',import.meta.url),'utf8');
ok(print.includes('exportStamp')&&budget.includes('issuedLine')&&budget.includes('emitido_em'),'data/hora nos dois exportados');
const vercel=readFileSync(new URL('../vercel.json',import.meta.url),'utf8');
ok(vercel.includes('https://api.open-meteo.com'),'CSP libera Open-Meteo');
const css=readFileSync(new URL('../src/styles.css',import.meta.url),'utf8');
ok(css.includes('body.printing-map')&&css.includes('grayscale(1)'),'impressão do mapa sem cores');

console.log('test-blocoC: '+n+' verificações OK');
