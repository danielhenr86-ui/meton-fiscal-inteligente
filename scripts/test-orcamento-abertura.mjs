import assert from 'node:assert';
import {buildContent,classifyCnae,defaultCosts,totals} from '../src/budgetProposal.js';
let n=0;const ok=(name,fn)=>{fn();n++;console.log('ok',n,'-',name)};
// Caso Camila Romero: odontologia SLU sem funcionários
const camila={tipo:'abertura',cliente:'Camila Romero',cnaePrincipal:'8630-5/04',uf:'GO',municipio:'Anápolis',
 regime:'Simples Nacional',funcionarios:'nao',conselho:'CRO-GO',honorarioServico:800,mensalidade:450};
ok('odontologia classifica como saúde',()=>assert.equal(classifyCnae(camila.cnaePrincipal).segment,'saude'));
const cc=buildContent(camila),costs=defaultCosts(camila);
ok('escopo inclui CRO e licença sanitária',()=>{
 assert.ok(cc.escopo.some(i=>i.includes('conselho de classe')));
 assert.ok(cc.obrigatoriedades.some(i=>i.includes('CRO-GO')));
 assert.ok(cc.obrigatoriedades.some(i=>i.toLowerCase().includes('sanitária')));});
ok('acessórias: NFS-e, PGDAS-D e Dmed',()=>{
 assert.ok(cc.cliente.some(i=>i.includes('NFS-e')));
 assert.ok(cc.contabilidade.some(i=>i.includes('PGDAS-D')));
 assert.ok(cc.contabilidade.some(i=>i.includes('Dmed')));});
ok('custas GO: junta 192, receita 0, conselho 655',()=>{
 assert.equal(costs.find(r=>r.id==='junta').amount,192);
 assert.equal(costs.find(r=>r.id==='receita').amount,0);
 assert.equal(costs.find(r=>r.id==='conselho').amount,655);});
ok('totais somam custas+honorários e primeiro mês',()=>{
 const t=totals(camila,costs,[{amount:100}]);
 assert.equal(t.custas,192+345+0+655+300);
 assert.equal(t.honorarios,900);
 assert.equal(t.totalInicial,t.custas+900);
 assert.equal(t.primeiroMes,t.totalInicial+450);});
// Comércio simples + alteração + baixa
const loja={tipo:'alteracao',cnaePrincipal:'4712-1/00',uf:'GO',regime:'Simples Nacional',funcionarios:'sim',honorarioServico:500,mensalidade:0};
ok('comércio gera inscrição estadual e NF-e',()=>{
 const c=buildContent(loja);
 assert.ok(c.obrigatoriedades.some(i=>i.includes('Inscrição estadual')));
 assert.ok(c.cliente.some(i=>i.includes('NF-e')));
 assert.ok(c.contabilidade.some(i=>i.includes('Folha')));});
ok('baixa gera distrato e encerramento',()=>{
 const c=buildContent({...loja,tipo:'baixa'});
 assert.ok(c.escopo.some(i=>i.toLowerCase().includes('distrato')));
 assert.ok(c.escopo.some(i=>i.toLowerCase().includes('baixa do cnpj')));});
ok('CNAE desconhecido não inventa conselho',()=>{
 const c=buildContent({tipo:'abertura',cnaePrincipal:'9999-9/99',regime:'A definir',funcionarios:'nao'});
 assert.ok(c.obrigatoriedades.some(i=>i.includes('confirmar')));});
console.log(n+'/'+n+' testes orçamento abertura/alteração/baixa passaram.');
