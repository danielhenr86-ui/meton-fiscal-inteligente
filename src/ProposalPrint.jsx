import React from 'react';
import './proposal-print-abnt.css';
import BrandMark from './BrandMark';
import {exportStamp} from './exportStamp';

const money=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const asDate=value=>{if(!value)return new Date();if(/^\d{4}-\d{2}-\d{2}$/.test(String(value)))return new Date(String(value)+'T12:00:00');return new Date(value);};
const date=value=>asDate(value).toLocaleDateString('pt-BR');
const cnpj=value=>String(value||'').replace(/\D/g,'').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5');

export default function ProposalPrint({proposal,company,pricingTable,rows,priceItems,result,urgency}){
 if(!proposal||!company||!result||!rows?.length)return null;
 const issued=proposal.created_at||new Date().toISOString();
 const issueDate=asDate(issued);
 const fallbackExpiry=new Date(issueDate.getFullYear(),issueDate.getMonth(),issueDate.getDate()+10,12);
 const expires=proposal.expires_on||fallbackExpiry.toISOString().slice(0,10);
 const items=rows.map((row,index)=>{const price=priceItems.find(item=>item.declaration_code===row.declaration_code);return {index:index+1,name:row.declaration_name||price?.declaration_name||row.declaration_code,competence:row.competence?row.competence.slice(5)+'/'+row.competence.slice(0,4):'Não informada',amount:Number(row.unit_price??price?.price_per_competence??0)};});
 const subtotal=Number(result.subtotal||0),urgencyFee=Number(result.urgency_fee||0),total=Number(result.honorarios_total??subtotal+urgencyFee);
 return <article className="proposal-print-sheet" aria-label="Proposta comercial para impressão ou salvamento em PDF">
  <header className="proposal-print-header"><div className="proposal-print-brand"><BrandMark className="brand-mark-print"/><span>MetOn</span><small>INTELIGÊNCIA CONTÁBIL</small></div><div className="proposal-print-kind"><strong>PROPOSTA COMERCIAL</strong><span>Serviços contábeis e regularização fiscal</span></div></header>
  <div className="proposal-print-title-row"><div><small>PROPOSTA Nº</small><b>{proposal.id.slice(0,8).toUpperCase()}</b></div><div><small>DATA DA PROPOSTA</small><b>{exportStamp(new Date())}</b></div><div className="proposal-print-validity"><small>VALIDADE</small><b>10 dias corridos</b><span>Válida até {date(expires)}</span></div></div>
  <section className="proposal-print-section"><h2>01 · CONTRATANTE</h2><p className="proposal-print-company-name">{company.razao_social}</p><div className="proposal-print-company-grid"><p><b>CNPJ:</b> {cnpj(company.cnpj)}</p>{company.nome_fantasia&&<p><b>Nome fantasia:</b> {company.nome_fantasia}</p>}{(company.municipio||company.uf)&&<p><b>Localidade:</b> {[company.municipio,company.uf].filter(Boolean).join(' / ')}</p>}</div></section>
  <section className="proposal-print-section"><h2>02 · OBJETO DA PROPOSTA</h2><p>A MetOn Inteligência Contábil apresenta a seguinte composição de honorários para execução dos serviços e obrigações relacionados abaixo, conforme documentos e informações disponibilizados pelo contratante.</p></section>
  <section className="proposal-print-section"><h2>03 · SERVIÇOS E HONORÁRIOS</h2><table className="proposal-print-table"><thead><tr><th>#</th><th>Serviço / obrigação</th><th>Competência</th><th>Honorários</th></tr></thead><tbody>{items.map(item=><tr key={item.index}><td>{String(item.index).padStart(2,'0')}</td><td>{item.name}</td><td>{item.competence}</td><td>{money(item.amount)}</td></tr>)}</tbody></table></section>
  <section className="proposal-print-financial"><div className="proposal-print-totals"><div><span>Honorários dos serviços</span><b>{money(subtotal)}</b></div>{urgencyFee>0&&<div><span>Taxa fixa de urgência {urgency?'(aplicada)':'(não aplicada)'}</span><b>{money(urgency?urgencyFee:0)}</b></div>}<div className="grand"><span>INVESTIMENTO TOTAL</span><strong>{money(total)}</strong></div></div></section>
  <section className="proposal-print-section proposal-print-conditions"><h2>04 · CONDIÇÕES COMERCIAIS</h2><ul><li><b>Validade:</b> esta proposta permanece válida por 10 (dez) dias corridos, contados da data de emissão indicada neste documento.</li><li><b>Escopo:</b> os honorários abrangem exclusivamente os serviços e competências discriminados nesta proposta. Atividades adicionais dependerão de orçamento e aprovação específicos.</li><li><b>Encargos oficiais:</b> multas, juros, tributos, taxas públicas e demais valores cobrados por órgãos oficiais não estão incluídos nos honorários e serão apurados separadamente, quando aplicáveis.</li><li><b>Execução:</b> o início dos serviços depende do aceite desta proposta, da disponibilização integral dos documentos e das informações necessárias e da confirmação das condições de pagamento entre as partes.</li><li><b>Conferência:</b> a composição considera as informações recebidas e está sujeita à validação documental e técnica antes do início da execução.</li></ul></section>
  <section className="proposal-print-acceptance"><h2>05 · ACEITE DA PROPOSTA</h2><p>Declaro que li e estou de acordo com o escopo, os valores e as condições comerciais apresentados.</p><div className="proposal-print-signature-grid"><div><span>Empresa / representante</span></div><div><span>CPF</span></div><div><span>Data do aceite</span></div></div><div className="proposal-print-signature-line"><span>Assinatura do contratante</span></div></section>
  <footer className="proposal-print-footer"><b>MetOn Inteligência Contábil</b><span>Proposta comercial · Documento emitido em {exportStamp(new Date())}</span></footer>
 </article>;
}