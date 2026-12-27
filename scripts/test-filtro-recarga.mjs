import assert from 'node:assert/strict';
import {competenceAssessments,exceptionAssessments,visibleAssessments} from '../src/obligationQueue.js';
import {mergeReloadResults,reloadFailureMessage} from '../src/reloadData.js';

let n=0; const ok=(name,fn)=>{fn();n++;console.log('ok',n,'-',name);};

// Cenário real de 27/12/2026: jan/2027 com 9 aplicáveis e 32 exceções.
const jan=[
 ...Array.from({length:9},(_,i)=>({id:'a'+i,competencia:'2027-01-01',status:'aplicavel'})),
 ...Array.from({length:32},(_,i)=>({id:'e'+i,competencia:'2027-01-01',status:'pendente_dados'})),
 {id:'dez',competencia:'2026-12-01',status:'regra_nao_verificada'},
];
ok('competência inteira ignora outras competências',()=>{
 assert.equal(competenceAssessments(jan,'2027-01-01').length,41);
});
ok("filtro 'excecoes' mostra só exceções, sem zerar a competência",()=>{
 const rows=competenceAssessments(jan,'2027-01-01');
 assert.equal(rows.length,41); // métricas/calendário
 assert.equal(exceptionAssessments(rows).length,32);
 assert.equal(visibleAssessments(rows,'excecoes').length,32);
 assert.ok(visibleAssessments(rows,'excecoes').every(a=>a.status==='pendente_dados'));
});
ok('filtro por status recorta só a lista',()=>{
 const rows=competenceAssessments(jan,'2027-01-01');
 assert.equal(visibleAssessments(rows,'aplicavel').length,9);
 assert.equal(visibleAssessments(rows,'').length,41);
 assert.equal(visibleAssessments(rows,'tarefa_gerada').length,0);
 assert.equal(rows.length,41);
});
ok('exceções incluem os três status de revisão',()=>{
 const rows=competenceAssessments([
  {competencia:'2027-01-01',status:'regra_nao_verificada'},
  {competencia:'2027-01-01',status:'pendente_revisao'},
  {competencia:'2027-01-01',status:'nao_aplicavel'},
 ],'2027-01-01');
 assert.equal(visibleAssessments(rows,'excecoes').length,2);
});

const initialData={companies:[],obligation_assessments:[],reform_client_plans:[]};
const previous={companies:[{id:'c1'}],obligation_assessments:jan.slice(0,41),reform_client_plans:[{id:'r1'}],profiles:[{id:'p1'}]};
ok('falha de entidade preserva última carga boa',()=>{
 const {next,failures,preserved}=mergeReloadResults({initialData,previous,optionalEntities:['reform_client_plans'],results:[
  ['companies',[{id:'c2'}],null,false],
  ['obligation_assessments',[],new Error('network timeout'),false],
  ['reform_client_plans',[{id:'r2'}],null,false],
 ]});
 assert.equal(next.companies[0].id,'c2');
 assert.equal(next.obligation_assessments.length,41);
 assert.deepEqual(preserved,['obligation_assessments']);
 assert.equal(failures.length,1);
 assert.match(reloadFailureMessage(failures,preserved),/última carga boa de: obligation_assessments/);
});
ok('falha na primeira carga não inventa dado',()=>{
 const {next,preserved}=mergeReloadResults({initialData,previous:initialData,optionalEntities:[],results:[
  ['companies',[],new Error('offline'),false],
 ]});
 assert.deepEqual(next.companies,[]);
 assert.deepEqual(preserved,[]);
});
ok('troca de escritório: previous vazio não mistura organizações',()=>{
 const {next}=mergeReloadResults({initialData,previous:initialData,optionalEntities:[],results:[
  ['obligation_assessments',[],new Error('offline'),false],
 ]});
 assert.deepEqual(next.obligation_assessments,[]);
});
ok('tabela opcional inexistente não preserva dado velho',()=>{
 const err=new Error('Could not find the table'); err.code='PGRST205';
 const {next,missingTables,failures}=mergeReloadResults({initialData,previous,optionalEntities:['reform_client_plans'],results:[
  ['reform_client_plans',[],err,false],
 ]});
 assert.deepEqual(next.reform_client_plans,[]);
 assert.deepEqual(missingTables,['reform_client_plans']);
 assert.deepEqual(failures,[]);
});
ok('linhas parciais com erro são descartadas em favor da carga boa',()=>{
 const {next}=mergeReloadResults({initialData,previous,optionalEntities:[],results:[
  ['obligation_assessments',jan.slice(0,5),new Error('page 2 failed'),false],
 ]});
 assert.equal(next.obligation_assessments.length,41);
});

console.log(`\n${n}/${n} testes filtro+recarga passaram.`);
