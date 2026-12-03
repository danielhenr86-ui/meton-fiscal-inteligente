import React,{useEffect,useMemo,useState} from 'react';
import {Search,RefreshCw,ExternalLink,AlertTriangle,CheckCircle2,Info,Calculator,Building2} from 'lucide-react';

const IBGE_URL='https://servicodados.ibge.gov.br/api/v2/cnae/subclasses';
const SOURCES=[
 ['IBGE / CONCLA — consulta oficial da CNAE','https://cnae.ibge.gov.br/'],
 ['Resolução CGSN nº 140/2018 — texto consolidado','https://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=92278'],
 ['Anexo VI — CNAEs impeditivos ao Simples Nacional','https://www.gov.br/empresas-e-negocios/pt-br/drei/arquivos/AnexoVI.pdf'],
 ['Anexo VII — CNAEs ambíguos do Simples Nacional','https://www.gov.br/empresas-e-negocios/pt-br/drei/arquivos/AnexoVII.pdf'],
 ['Receita Federal — Perguntas e Respostas do Simples Nacional','https://www8.receita.fazenda.gov.br/SimplesNacional/Arquivos/manual/PerguntaoSN.pdf']
];
const ANEXO_VI=new Set([
 '1220-4/01','1220-4/02','1220-4/03','2092-4/01','2550-1/01','2550-1/02','2910-7/01','3091-1/01',
 '3511-5/01','3511-5/02','3512-3/00','3513-1/00','3514-0/00','4110-7/00','4636-2/02','4912-4/01',
 '4922-1/01','4922-1/02','5310-5/01','6410-7/00','6421-2/00','6422-1/00','6423-9/00','6424-7/01',
 '6424-7/02','6424-7/03','6424-7/04','6431-0/00','6432-8/00','6433-6/00','6434-4/00','6435-2/01',
 '6435-2/02','6435-2/03','6436-1/00','6437-9/00','6438-7/01','6438-7/99','6440-9/00','6450-6/00',
 '6461-1/00','6462-0/00','6463-8/00','6470-1/01','6470-1/02','6470-1/03','6491-3/00','6492-1/00',
 '6499-9/01','6499-9/02','6499-9/03','6499-9/04','6499-9/05','6499-9/99','6511-1/01','6511-1/02',
 '6512-0/00','6520-1/00','6530-8/00','6541-3/00','6542-1/00','6611-8/01','6611-8/02','6611-8/03',
 '6611-8/04','6612-6/01','6612-6/02','6612-6/03','6612-6/04','6612-6/05','6619-3/01','6619-3/03',
 '6619-3/04','6810-2/02','6810-2/03','6911-7/02','6912-5/00','7820-5/00','7830-2/00','8112-5/00',
 '8299-7/04','8411-6/00','8412-4/00','8413-2/00','8421-3/00','8422-1/00','8423-0/00','8424-8/00',
 '8425-6/00','8430-2/00','8550-3/01','9411-1/00','9412-0/01','9412-0/99','9420-1/00','9430-8/00',
 '9491-0/00','9492-8/00','9493-6/00','9499-5/00','9900-8/00'
]);
const ANEXO_VII=new Set([
 '1113-5/02','4635-4/02','4635-4/03','4635-4/99','4684-2/99','4924-8/00','4929-9/02','4929-9/04',
 '4929-9/99','4950-7/00','5011-4/02','5091-2/02','5099-8/01','5099-8/99','5111-1/00','5112-9/01',
 '5112-9/99','5229-0/01','5229-0/99','6619-3/02','6619-3/99','8299-7/99'
]);
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const digits=s=>String(s||'').replace(/\D/g,'');
const formatCode=s=>{const d=digits(s);return d.length===7?d.slice(0,4)+'-'+d.slice(4,5)+'/'+d.slice(5):String(s||'').trim()};
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const parseMoney=v=>Number(String(v||'').replace(/\./g,'').replace(',','.'))||0;
function Pill({tone='neutral',children}){return <span className={'cnae-pill '+tone}>{children}</span>}
export default function CnaeIntelligence({data}){
 const [catalog,C]=useState([]),[loading,L]=useState(true),[loadError,LE]=useState(''),[query,Q]=useState(''),[selected,S]=useState(null),[company,Company]=useState(''),[subjectToR,R]=useState(false),[fs,FS]=useState(''),[rbt,RBT]=useState('');
 useEffect(()=>{let live=true;(async()=>{try{L(true);LE('');const response=await fetch(IBGE_URL,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('IBGE respondeu HTTP '+response.status);const json=await response.json();const flat=[];const walk=items=>{for(const item of items||[]){if(item.id&&item.descricao)flat.push({id:formatCode(item.id),descricao:item.descricao,observacoes:item.observacoes||''});if(item.subclasses)walk(item.subclasses);}};walk(json);const unique=[...new Map(flat.map(x=>[x.id,x])).values()];if(!unique.length)throw Error('A API do IBGE retornou estrutura não reconhecida.');if(live)C(unique);}catch(e){if(live)LE(e.message||'Não foi possível consultar a base oficial do IBGE.');}finally{if(live)L(false)}})();return()=>{live=false}},[]);
 const results=useMemo(()=>{const q=norm(query.trim()),d=digits(query);if(!q)return[];return catalog.filter(x=>(d.length>=3&&digits(x.id).includes(d))||norm(x.descricao).includes(q)||norm(x.id).includes(q)).slice(0,30)},[catalog,query]);
 const linkedCompany=data?.companies?.find(x=>x.id===company);
 const selectedCode=selected?.id||'';
 const legal=ANEXO_VI.has(selectedCode)?'impeditivo':ANEXO_VII.has(selectedCode)?'ambiguo':'nao_listado';
 const rbtValue=parseMoney(rbt),fsValue=parseMoney(fs);
 const factor=fsValue===0&&rbtValue===0?0.01:fsValue===0?0.01:rbtValue===0?0.28:fsValue/rbtValue;
 const factorReady=subjectToR&&Boolean(fs.trim())&&Boolean(rbt.trim());
 const activities=(linkedCompany?[linkedCompany.cnae_principal,...(linkedCompany.cnaes_secundarios||[])].filter(Boolean):[]);
 return <><div className="section-head"><div><span className="eyebrow">INTELIGÊNCIA TRIBUTÁRIA</span><h2>Consulta e cruzamento por CNAE</h2><p>Pesquisa oficial da classificação econômica e triagem de regras tributárias relacionadas.</p></div></div>
 <section className="panel cnae-search-panel"><div className="cnae-search-input"><Search size={19}/><input value={query} onChange={e=>Q(e.target.value)} placeholder="Digite o código CNAE ou a descrição da atividade" aria-label="Pesquisar CNAE"/></div><div className="inline-actions"><Pill tone={loading?'neutral':'success'}>{loading?'Carregando base IBGE':'Base IBGE consultada'}</Pill><span className="muted">{catalog.length.toLocaleString('pt-BR')} subclasses carregadas</span><button className="secondary" onClick={()=>{C([]);L(true);fetch(IBGE_URL).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json()}).then(json=>{const flat=[];const walk=items=>{for(const x of items||[]){if(x.id&&x.descricao)flat.push({id:formatCode(x.id),descricao:x.descricao});if(x.subclasses)walk(x.subclasses)}};walk(json);C([...new Map(flat.map(x=>[x.id,x])).values()]);LE('')}).catch(e=>LE(e.message)).finally(()=>L(false))}} disabled={loading}><RefreshCw size={15}/> Atualizar base</button></div>{loadError&&<p className="alert error">{loadError} Consulte também a <a href="https://cnae.ibge.gov.br/" target="_blank" rel="noreferrer">busca oficial da CONCLA</a>.</p>}
 {results.length>0&&<div className="cnae-results">{results.map(x=><button key={x.id} className={'cnae-result '+(selected?.id===x.id?'active':'')} onClick={()=>S(x)}><b>{x.id}</b><span>{x.descricao}</span></button>)}</div>}{query&&results.length===0&&!loading&&!loadError&&<p className="muted">Nenhuma subclasse encontrada. Tente outro termo ou parte do código.</p>}</section>
 {linkedCompany&&<section className="panel"><div className="panel-title"><h3>Empresa selecionada: {linkedCompany.razao_social}</h3><button className="secondary" onClick={()=>Company('')}>Limpar</button></div><p className="muted">CNAE principal e secundários cadastrados: {activities.join(' · ')||'não informados'}</p></section>}
 {data?.companies?.length>0&&<section className="panel"><label className="field"><span>Vincular consulta a uma empresa da carteira (opcional)</span><select value={company} onChange={e=>Company(e.target.value)}><option value="">Consulta avulsa</option>{data.companies.map(x=><option key={x.id} value={x.id}>{x.razao_social}</option>)}</select></label></section>}
 {selected&&<><section className="panel cnae-selected"><div className="panel-title"><div><span className="eyebrow">SUBCLASSE CNAE SELECIONADA</span><h2>{selected.id}</h2><p>{selected.descricao}</p></div><Pill tone="success">IBGE / CONCLA</Pill></div><div className="cnae-assessment-grid">
 <article className="cnae-assessment"><h3>Simples Nacional</h3>{legal==='impeditivo'?<><Pill tone="danger">CNAE no Anexo VI</Pill><p>Este código consta na relação de atividades impeditivas ao ingresso no Simples Nacional. A vedação precisa ser conferida com a atividade efetivamente exercida e a redação vigente da norma.</p></>:legal==='ambiguo'?<><Pill tone="warning">CNAE ambíguo — Anexo VII</Pill><p>O código abrange atividades permitidas e impeditivas. A opção depende de a empresa exercer exclusivamente a atividade permitida e prestar a declaração exigida pelo CGSN.</p></>:<><Pill tone="success">Não listado nos Anexos VI e VII desta base</Pill><p>Não foi localizado impedimento específico pelo código. Isso não confirma a elegibilidade: outras vedações da LC 123/2006, sócios, receita, débitos e atividades efetivamente exercidas também precisam ser analisados.</p></>}</article>
 <article className="cnae-assessment"><h3>Fator R e anexos</h3><p>O CNAE sozinho não confirma sujeição ao Fator R. A regra depende da natureza real do serviço previsto no art. 25, § 1º, V, da Resolução CGSN 140/2018.</p><label className="checklabel"><input type="checkbox" checked={subjectToR} onChange={e=>R(e.target.checked)}/> Confirmo que a atividade efetivamente prestada está sujeita ao Fator R</label>{subjectToR&&<><div className="form-grid"><label className="field"><span>Folha FS12 (R$)</span><input inputMode="decimal" placeholder="Ex.: 12.000,00" value={fs} onChange={e=>FS(e.target.value)}/></label><label className="field"><span>Receita bruta RBT12 (R$)</span><input inputMode="decimal" placeholder="Ex.: 40.000,00" value={rbt} onChange={e=>RBT(e.target.value)}/></label></div>{factorReady&&<div className="cnae-factor-result"><b>Fator R calculado: {(factor*100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}%</b><Pill tone={factor>=0.28?'success':'warning'}>{factor>=0.28?'Anexo III — fator R ≥ 28%':'Anexo V — fator R abaixo de 28%'}</Pill><small>Fórmula: FS12 ÷ RBT12. A folha considerada deve incluir remunerações, pró-labore, CPP efetivamente recolhida e FGTS, conforme regras legais. Confirme os valores e a competência antes de usar o resultado.</small></div>}</>}</article>
 <article className="cnae-assessment"><h3>Lucro Presumido e Lucro Real</h3><p>Não há conversão automática de CNAE em Lucro Presumido ou Lucro Real. A escolha/obrigatoriedade depende de receita bruta, atividade, natureza jurídica, participação societária, receitas e hipóteses legais de obrigatoriedade do Lucro Real.</p><Pill tone="warning">Análise econômico-tributária necessária</Pill></article>
 <article className="cnae-assessment"><h3>MEI, licenças e permissões</h3><p>MEI exige conferência da ocupação permitida no Anexo XI, além de limite de receita, natureza empresarial e demais condições. Licenças sanitárias, ambientais, bombeiros, prefeitura, conselho profissional e inscrições dependem da atividade concreta e da localidade.</p><Pill tone="neutral">Não conclusivo apenas pelo CNAE</Pill></article>
 </div><div className="cnae-disclaimer"><AlertTriangle size={17}/><span>Triagem automatizada para apoio técnico. Não substitui consulta à legislação consolidada, análise do objeto social, contratos, receitas segregadas, cadastro fiscal e atividade efetivamente exercida.</span></div></section></>}
 <section className="panel"><h3>Fontes oficiais e fundamento</h3><div className="news-stack">{SOURCES.map(([name,url])=><a className="news-card" href={url} key={url} target="_blank" rel="noreferrer"><b>{name}</b><ExternalLink size={15}/></a>)}</div><p className="note">Base de impedimentos consultada nos Anexos VI e VII da Resolução CGSN nº 140/2018. A classificação CNAE é carregada diretamente da API pública do IBGE. Atualize e valide a legislação antes de emitir parecer.</p></section>
 </>;
}
