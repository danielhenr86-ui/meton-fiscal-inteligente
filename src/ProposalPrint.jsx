import React from 'react';

const money=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=value=>new Date(value||Date.now()).toLocaleDateString('pt-BR');
const cnpj=value=>String(value||'').replace(/\D/g,'').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5');

export default function ProposalPrint({proposal,company,pricingTable,rows,priceItems,result,urgency}){
 if(!proposal||!company||!result||!rows?.length)return null;
 const items=rows.map((row,index)=>{
  const price=priceItems.find(item=>item.declaration_code===row.declaration_code);
  return {index:index+1,name:row.declaration_name||price?.declaration_name||row.declaration_code,competence:row.competence?row.competence.slice(5)+'/'+row.competence.slice(0,4):'Não informada',amount:Number(row.unit_price??price?.price_per_competence??0)};
 });
 const subtotal=Number(result.subtotal||0);
 const urgencyFee=Number(result.urgency_fee||0);
 return <article className="proposal-print-sheet" aria-label="Proposta para impressão ou salvamento em PDF">
  <header className="proposal-print-header">
   <div className="proposal-print-brand"><span>MetOn</span><small>INTELIGÊNCIA CONTÁBIL</small></div>
   <div className="proposal-print-kind">PROPOSTA DE HONORÁRIOS</div>
  </header>
  <div className="proposal-print-meta"><div><small>Proposta</small><b>{proposal.id.slice(0,8).toUpperCase()}</b></div><div><small>Emissão</small><b>{date(proposal.created_at)}</b></div><div><small>Tabela comercial</small><b>{pricingTable?.name||'Tabela vinculada'} · v{pricingTable?.version||'—'}</b></div></div>
  <section className="proposal-print-section">
   <h2>Identificação do contratante</h2>
   <p><b>{company.razao_social}</b></p>
   <p>CNPJ: {cnpj(company.cnpj)}</p>
   {company.nome_fantasia&&<p>Nome fantasia: {company.nome_fantasia}</p>}
   {company.municipio&&<p>Município/UF: {company.municipio}{company.uf?'/'+company.uf:''}</p>}
  </section>
  <section className="proposal-print-section">
   <h2>Serviços e competências</h2>
   <table className="proposal-print-table"><thead><tr><th>#</th><th>Declaração / serviço</th><th>Competência</th><th>Honorários</th></tr></thead><tbody>
    {items.map(item=><tr key={item.index}><td>{item.index}</td><td>{item.name}</td><td>{item.competence}</td><td>{money(item.amount)}</td></tr>)}
   </tbody></table>
  </section>
  <section className="proposal-print-totals">
   <div><span>Subtotal dos honorários</span><b>{money(subtotal)}</b></div>
   <div><span>Taxa fixa de urgência {urgency?'(aplicada)':'(não aplicada)'}</span><b>{money(urgencyFee)}</b></div>
   <div className="grand"><span>Total de honorários</span><strong>{money(result.honorarios_total)}</strong></div>
  </section>
  <section className="proposal-print-notice">
   <b>Observações importantes</b>
   <p>Multas, juros e demais encargos oficiais não estão incluídos neste total. Quando aplicáveis, deverão ser apurados separadamente nos sistemas oficiais e apresentados ao contratante antes do pagamento.</p>
   <p>Esta proposta foi composta com base nas informações e documentos disponibilizados. A identificação automática de declarações e competências é sugestiva e depende de conferência documental e validação do contador responsável.</p>
   <p><b>Valores sujeitos à conferência do contador responsável.</b></p>
  </section>
  <footer className="proposal-print-footer"><span>MetOn Inteligência Contábil</span><span>Documento preliminar para conferência e negociação</span></footer>
 </article>;
}
