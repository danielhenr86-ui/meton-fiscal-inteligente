import React,{useMemo,useState} from 'react';
import {buildObligationMap,mapWhatsAppSummary} from './obligationMap';
import {exportStamp,issuedLine} from './exportStamp';
import {fmtCnpj,regimeNome} from './utils';
import BrandMark from './BrandMark';

const STATE_LABEL={aplicavel:'Aplicável',confirmar:'Confirmar',nao_aplicavel:'Não aplicável'};
const dateBR=iso=>iso?iso.split('-').reverse().join('/'):'—';

export default function ObligationMap({company,data,notify,showError}){
 const [stamp,setStamp]=useState(()=>exportStamp());
 const map=useMemo(()=>buildObligationMap(company,data),[company,data]);
 const p=map.profile;
 function print(){
  setStamp(exportStamp());
  const original=document.title;
  document.title='Mapa de obrigações — '+(company.razao_social||'Empresa');
  document.body.classList.add('printing-map');
  const restore=()=>{document.title=original;document.body.classList.remove('printing-map');window.removeEventListener('afterprint',restore)};
  window.addEventListener('afterprint',restore,{once:true});
  setTimeout(()=>{window.print();setTimeout(restore,60000)},50);
 }
 async function copySummary(){
  const text=mapWhatsAppSummary(company,map,exportStamp());
  try{await navigator.clipboard.writeText(text);notify?.('Resumo copiado. Cole no WhatsApp do cliente.');}
  catch{showError?.('Não foi possível copiar. Selecione o texto manualmente.');}
 }
 return <div className="obligation-map">
  <div className="inline-actions map-actions">
   <button type="button" className="secondary" onClick={copySummary}>Copiar resumo p/ WhatsApp</button>
   <button type="button" className="primary" onClick={print}>Imprimir / salvar mapa em PDF</button>
  </div>
  <article className="panel map-print" aria-label="Mapa de obrigações da empresa">
   <header className="map-print-head">
    <div className="budget-print-brand"><BrandMark className="brand-mark-print"/><div>
     <span className="eyebrow">METON INTELIGÊNCIA CONTÁBIL</span>
     <h3>Mapa de obrigações — {company.razao_social}</h3>
     <p>{fmtCnpj(company.cnpj)} · {regimeNome[p.regime]||p.regime||'Regime a confirmar'} · {company.municipio||''}/{company.uf||''}</p>
    </div></div>
    <p className="map-stamp">{issuedLine()}</p>
   </header>
   <section className="map-profile" aria-label="Perfil qualificado">
    <p><b>Regime:</b> {regimeNome[p.regime]||p.regime||'Não informado'}</p>
    <p><b>CNAEs:</b> {p.cnaes.join(', ')||'Não informados'}</p>
    <p><b>Folha:</b> {p.folha===true?'Sim':p.folha===false?'Não':'A confirmar'}</p>
    <p><b>IE/ICMS:</b> {p.ie||'Não informada'}</p>
    <p><b>IM/ISS:</b> {p.im||'Não informada'}</p>
    <p><b>Resumo:</b> {map.counts.aplicaveis} aplicáveis · {map.counts.confirmar} a confirmar · {map.counts.naoAplicaveis} não aplicáveis</p>
   </section>
   {map.warnings.length>0&&<div className="alert" role="note">
    <b>Cadastro a completar:</b>
    <ul>{map.warnings.map(w=><li key={w}>{w}</li>)}</ul>
   </div>}
   {map.groups.map(g=><section key={g.key} className="map-group">
    <h4>{g.label}</h4>
    <div className="table-scroll"><table className="map-table">
     <thead><tr><th>Obrigação</th><th>Periodicidade</th><th>Próximo vencimento</th><th>Responsável</th><th>Situação</th><th>Fundamento / motivo</th></tr></thead>
     <tbody>{g.items.map(i=><tr key={i.codigo} className={'map-row-'+i.estado}>
      <td><b>{i.nome}</b><br/><small>{i.statusCompetencia}</small></td>
      <td>{i.periodicidade}</td>
      <td>{dateBR(i.proximoVencimento)}<br/><small>{i.prazo}</small></td>
      <td>{i.responsavel}</td>
      <td><span className={'pill '+i.estado}>{STATE_LABEL[i.estado]}</span></td>
      <td><small>{i.fundamento}<br/>{i.motivo}</small></td>
     </tr>)}</tbody>
    </table></div>
   </section>)}
   <footer className="map-print-foot">
    MetOn Inteligência Contábil · Mapa derivado do cadastro qualificado e do catálogo fiscal homologável.
    Itens “confirmar” dependem de conferência no cadastro/fonte oficial. {issuedLine()}
   </footer>
  </article>
 </div>;
}
