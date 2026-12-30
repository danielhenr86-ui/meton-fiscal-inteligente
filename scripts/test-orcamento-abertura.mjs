import assert from 'node:assert';
import {blankCosts,blankForm,buildContent,buildTimeline,classifyCnae,referenceCosts,totals} from '../src/budgetProposal.js';
let n=0;const ok=(name,fn)=>{fn();n++;console.log('ok',n,'-',name)};
// Caso Camila Romero: odontologia SLU sem funcionários
const camila={tipo:'abertura',cliente:'Camila Romero',cnaePrincipal:'8630-5/04',uf:'GO',municipio:'Anápolis',
 regime:'Simples Nacional',funcionarios:'nao',conselho:'CRO-GO',honorarioServico:800,mensalidade:450};
ok('odontologia classifica como saúde',()=>assert.equal(classifyCnae(camila.cnaePrincipal).segment,'saude'));
const cc=buildContent(camila),costs=referenceCosts(camila);
ok('escopo inclui CRO e licença sanitária',()=>{
 assert.ok(cc.escopo.some(i=>i.includes('conselho de classe')));
 assert.ok(cc.obrigatoriedades.some(i=>i.includes('CRO-GO')));
 assert.ok(cc.obrigatoriedades.some(i=>i.toLowerCase().includes('sanitária')));});
ok('acessórias: NFS-e, PGDAS-D e Dmed',()=>{
 assert.ok(cc.cliente.some(i=>i.includes('NFS-e')));
 assert.ok(cc.contabilidade.some(i=>i.includes('PGDAS-D')));
 assert.ok(cc.contabilidade.some(i=>i.includes('Dmed')));});
ok('custas nascem em branco; referência opcional GO: junta 192, receita 0, conselho 655',()=>{
 assert.ok(blankCosts(camila).every(r=>r.amount===''));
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

// ---------- Melhorias v2 ----------
const {METON_CONTACT,METON_CONTACT_LINE,MOTIVATIONAL_PHRASES,accountantText,benefitText,commercialTerms,duplicateDraft,fatorR,nextMotivationalPhrase,regimeComparison,simplesRate,upsertDraft,validateBudget,...budgetModule}=await import('../src/budgetProposal.js');
const camila2={...camila,faturamentoEstimado:20000,proLabore:5600,incluirFatorR:'auto',incluirComparativo:'sim',aliquotaIss:2,formaPagamento:'avista'};
ok('sem modelos prontos; contato MetOn padrão na proposta',()=>{
 assert.equal(budgetModule.PRESETS,undefined);
 assert.equal(METON_CONTACT.whatsapp,'62 99473-8787');
 assert.equal(METON_CONTACT.email,'contato@metongestao.com.br');
 assert.equal(METON_CONTACT.site,'www.metongestao.com.br');
 assert.ok(METON_CONTACT_LINE.includes('www.metongestao.com.br'));});
ok('Fator R Camila: 28% de 20 mil = 5.600, Anexo III',()=>{
 const fr=fatorR(camila2);
 assert.equal(fr.aplica,true);assert.equal(fr.proLaboreMinimo,5600);
 assert.equal(fr.percentual,0.28);assert.equal(fr.anexo,'III');});
ok('Fator R abaixo de 28% alerta Anexo V',()=>{
 const fr=fatorR({...camila2,proLabore:2000});
 assert.equal(fr.anexo,'V');assert.ok(fr.alerta.includes('Anexo V'));});
ok('comparativo: Simples III vence autônomo a 20 mil, premissas declaradas',()=>{
 const c=regimeComparison(camila2);
 assert.equal(c.rows.length,3);
 const mid=c.rows[1];
 assert.ok(mid.simplesIII<mid.autonomo);
 assert.ok(mid.simplesV>mid.simplesIII);
 assert.ok(c.premissas.some(p=>p.includes('ilustrativa')));});
ok('alíquota Simples III a 20 mil/mês ≈ 7,3%',()=>{
 assert.ok(Math.abs(simplesRate('III',20000)-0.073)<0.001);});
ok('comércio com funcionários: comparativo Anexo I, sem autônomo',()=>{
 const c=regimeComparison({cnaePrincipal:'4712-1/00',faturamentoEstimado:50000,funcionarios:'sim'});
 assert.equal(c.comercio,true);assert.equal(c.rows[1].autonomo,null);
 assert.ok(c.premissas.some(p=>p.includes('ICMS')));});
ok('condições: incluído/não incluído/documentos/pagamento parcelado',()=>{
 const t=commercialTerms({...camila2,formaPagamento:'entrada',entradaPercentual:50,parcelas:2});
 assert.ok(t.incluido.length>=4&&t.naoIncluido.length>=3&&t.documentos.length>=4);
 assert.ok(t.pagamento.includes('50%'));});
ok('validações avisam sem bloquear: honorário zerado e custa sem valor',()=>{
 const w=validateBudget({tipo:'abertura',cliente:'',cnaePrincipal:'',municipio:'',uf:'',honorarioServico:0,regime:'Simples Nacional'},
   [{id:'sanitaria',label:'Licença sanitária',amount:0,confirm:true}]);
 assert.ok(w.length>=4);assert.ok(w.some(x=>x.includes('Honorários')));});
ok('rascunhos: upsert ordena, duplicar gera cópia nomeada',()=>{
 const d={id:'1',name:'Camila',updatedAt:'2026-12-29T10:00:00Z',form:{cliente:'Camila'}};
 const list=upsertDraft([d],{id:'2',name:'Loja',updatedAt:'2026-12-29T11:00:00Z',form:{}});
 assert.equal(list[0].id,'2');
 const copy=duplicateDraft(d,'3','2026-12-29T12:00:00Z');
 assert.equal(copy.name,'Camila (cópia)');assert.equal(copy.form.cliente,'Camila');});
console.log('total com melhorias v2: '+n+' testes passaram.');

// ---------- v3: neutralidade, linha do tempo, contador, frase ----------
ok('formulário nasce limpo e neutro, sem atividade nem valores',()=>{
 const f=blankForm();
 for(const k of ['cliente','natureza','porte','regime','cnaePrincipal','cnaeDescricao','municipio','uf','socios','funcionarios','conselho','honorarioServico','mensalidade','faturamentoEstimado','proLabore','aliquotaIss','contadorNome','contadorCrc'])
  assert.equal(f[k],'',k+' deveria nascer vazio');
 assert.equal(f.incluirComparativo,'nao');
 assert.ok(!JSON.stringify(f).toLowerCase().includes('odontol'));
 assert.ok(MOTIVATIONAL_PHRASES.includes(f.fraseMotivadora));});
ok('linha do tempo por tipo, com responsáveis separados',()=>{
 const ab=buildTimeline(camila);
 assert.ok(ab.length>=7);
 assert.ok(ab.some(e=>e.titulo.includes('Junta Comercial')&&e.responsavel==='contabilidade'));
 assert.ok(ab.some(e=>e.responsavel==='cliente'));
 assert.ok(ab.some(e=>e.titulo.toLowerCase().includes('conselho')));
 const bx=buildTimeline({...camila,tipo:'baixa'});
 assert.ok(bx.some(e=>e.titulo.toLowerCase().includes('distrato')));
 const al=buildTimeline({tipo:'alteracao',cnaePrincipal:'4712-1/00'});
 assert.ok(al.some(e=>e.titulo.toLowerCase().includes('alteração')));
 const generica=buildTimeline({tipo:'abertura',cnaePrincipal:''});
 assert.ok(!generica.some(e=>e.titulo.toLowerCase().includes('conselho')));});
ok('benefício antes do preço: texto por tipo e editável',()=>{
 assert.ok(benefitText({tipo:'abertura'}).length>40);
 assert.notEqual(benefitText({tipo:'abertura'}),benefitText({tipo:'baixa'}));
 assert.equal(benefitText({tipo:'abertura',beneficio:'Texto meu'}),'Texto meu');});
ok('contador responsável descrito, sem inventar nome/CRC',()=>{
 const vazio=accountantText({});
 assert.equal(vazio.completo,false);assert.ok(vazio.papel.includes('Responsável técnico'));
 const cheio=accountantText({contadorNome:'Fulano',contadorCrc:'CRC-GO 1'});
 assert.equal(cheio.completo,true);assert.equal(cheio.nome,'Fulano');
 const w=validateBudget({tipo:'abertura',cliente:'X',cnaePrincipal:'1',municipio:'Y',uf:'GO',honorarioServico:10},[]);
 assert.ok(w.some(x=>x.includes('Contador responsável')));});
ok('frase motivadora rotativa, sem repetir a anterior',()=>{
 assert.ok(MOTIVATIONAL_PHRASES.length>=12);
 for(let i=0;i<50;i++){
  const atual=MOTIVATIONAL_PHRASES[i%MOTIVATIONAL_PHRASES.length];
  assert.notEqual(nextMotivationalPhrase(atual),atual);}
 assert.ok(MOTIVATIONAL_PHRASES.every(f=>f.length<=90));});
console.log('total com v3: '+n+' testes passaram.');

// ---------- v4: descrição automática por CNAE + secundárias dinâmicas ----------
const {applyCnaeLookup,formatCnae,lookupCnae,normalizeSecondaryList,secondaryLine}=await import('../src/budgetProposal.js');
ok('CNAE só pelo número: com/sem pontuação preenche descrição oficial',()=>{
 for(const codigo of ['8630-5/04','8630504','8630-5-04','8630 5 04']){
  const r=lookupCnae(codigo);
  assert.equal(r.found,true,codigo);
  assert.equal(r.formatted,'8630-5/04');
  assert.equal(r.descricao,'Atividade Odontológica');}
 assert.equal(formatCnae('0111301'),'0111-3/01');
 assert.equal(lookupCnae('4712100').descricao,'Comércio Varejista de Mercadorias em Geral, com Predominância de Produtos Alimentícios — Minimercados, Mercearias e Armazéns'.replace(' — ',' - '));});
ok('CNAE inexistente/incompleto não inventa descrição',()=>{
 const nf=lookupCnae('9999-9/99');
 assert.equal(nf.found,false);assert.equal(nf.descricao,'');
 assert.equal(lookupCnae('8630').incomplete,true);
 assert.equal(lookupCnae('').descricao,'');
 const w=validateBudget({tipo:'abertura',cliente:'X',cnaePrincipal:'9999-9/99',municipio:'Y',uf:'GO',honorarioServico:10,contadorNome:'A',contadorCrc:'B'},[]);
 assert.ok(w.some(x=>x.includes('não encontrado na tabela oficial')));});
ok('edição manual da descrição é preservada ao trocar o número',()=>{
 const auto=applyCnaeLookup('','','8630504');
 assert.equal(auto.descricao,'Atividade Odontológica');
 const manual=applyCnaeLookup('Odontologia estética (texto meu)',auto.descricaoAuto,'8650003');
 assert.equal(manual.descricao,'Odontologia estética (texto meu)');
 assert.equal(manual.manual,true);
 const trocou=applyCnaeLookup(auto.descricao,auto.descricaoAuto,'8650003');
 assert.equal(trocou.descricao,'Atividades de Psicologia e Psicanálise');
 const apagou=applyCnaeLookup(auto.descricao,auto.descricaoAuto,'9999999');
 assert.equal(apagou.descricao,'');});
ok('secundárias dinâmicas: lista, formato antigo e linha da proposta',()=>{
 assert.deepEqual(blankForm().cnaesSecundarios,[]);
 const lista=normalizeSecondaryList([{codigo:'8650003',descricao:'Atividades de Psicologia e Psicanálise',descricaoAuto:'Atividades de Psicologia e Psicanálise'}]);
 assert.equal(secondaryLine(lista),'8650-0/03 — Atividades de Psicologia e Psicanálise');
 const antiga=normalizeSecondaryList('8630-5/04, 4712-1/00');
 assert.equal(antiga.length,2);
 assert.equal(antiga[0].descricao,'Atividade Odontológica');
 assert.ok(antiga[1].descricao.startsWith('Comércio Varejista'));
 const c=buildContent({tipo:'abertura',cnaePrincipal:'8630-5/04',cnaeDescricao:'Atividade Odontológica',cnaesSecundarios:lista,regime:'Simples Nacional',funcionarios:'nao'});
 assert.ok(c.obrigatoriedades.some(i=>i.includes('CNAEs secundários: 8650-0/03')));
 assert.ok(c.obrigatoriedades.some(i=>i.includes('8630-5/04 — Atividade Odontológica')));});
ok('formulário neutro: nenhuma descrição pré-definida',()=>{
 const f=blankForm();
 assert.equal(f.cnaeDescricao,'');assert.equal(f.cnaeDescricaoAuto,'');
 assert.equal(secondaryLine(f.cnaesSecundarios),'');});
console.log('total com v4: '+n+' testes passaram.');
