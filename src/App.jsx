import DocumentCompliance from './DocumentCompliance';
import ColetaPublica from './ColetaPublica';
import BrandMark from './BrandMark';
import ProposalAcceptancePublic from './ProposalAcceptancePublic';
import TeamChat from './TeamChat';
import ObligationEngine from './ObligationEngine';
import CnaeIntelligence from './CnaeIntelligence';
import ProposalPricing from './ProposalPricing';
import React,{Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {supabase,configured} from './supabase';
import {dateISO,daysUntil} from './utils';
import {alertTier,TIER_LABEL} from './fiscalCalendar';
import {mergeReloadResults,reloadFailureMessage} from './reloadData';
import {LayoutDashboard,Building2,CalendarDays,ClipboardCheck,ShieldCheck,FileBadge,Newspaper,FolderClosed,BookOpenCheck,SlidersHorizontal,Users,LogOut,Menu,RefreshCw,TriangleAlert,Bell,MessageCircle,Sun,Moon,Search,Calculator,FileText,Wallet,Tag,ListChecks,Scale,FolderOpen,BarChart3,UserRound,Home,Briefcase,FileSignature,Cog,ChevronDown,PanelLeftClose,PanelLeftOpen,Sun as SunIcon,CloudSun,Cloud,CloudFog,CloudDrizzle,CloudRain,CloudSnow,CloudLightning} from 'lucide-react';
import {Dashboard,Companies,Tasks,Obligations,Audits,Certificates,News,Documents,Rules,Academy,Team,UserProfile} from './views';
import {fetchWeather,clockLabel,WEATHER_PLACE} from './clockWeather';
// Bloco 9: telas pesadas sob demanda. ProposalBuilder importa pdfjs/tesseract,
// entao o lazy nele e o maior ganho de carga inicial.
const ColetaDocumentos=React.lazy(()=>import('./ColetaDocumentos'));
const ClientFees=React.lazy(()=>import('./ClientFees'));
const TaxRegimeComparator=React.lazy(()=>import('./TaxRegimeComparator'));
const ProposalBuilder=React.lazy(()=>import('./ProposalBuilder'));
const ManagementPanel=React.lazy(()=>import('./ManagementPanel'));

// UX 30/12/2026: ícone próprio por módulo e por seção do menu. Recolhido,
// o menu mostra só o ícone e o nome aparece em tooltip (mouse, foco ou toque).
const nav=[
['dashboard','Painel',LayoutDashboard],['notifications','Notificações',Bell],['chat','Chat interno',MessageCircle],['companies','Empresas',Building2],['coleta','Coleta de documentos',FolderOpen],['certificates','Certidões',FileBadge],['fees','Honorários e serviços',Wallet],['proposal-pricing','Precificação de propostas',Tag],['proposals','Compor proposta',FileSignature],['tasks','Pendências e agenda',CalendarDays],['obligation-engine','Motor de obrigações',Cog],['obligations','Obrigações',ListChecks],['cnae-intelligence','Consulta CNAE',Search],['tax-comparator','Comparar regimes',Scale],['audits','Auditoria',ShieldCheck],['news','Legislação',Newspaper],['documents','Documentos',FolderClosed],['compliance','Compliance documental',ClipboardCheck],['rules','Regras fiscais',SlidersHorizontal],['academy','Academia',BookOpenCheck],['reports','Painel gerencial',BarChart3],['team','Equipe',Users],['profile','Meu perfil',UserRound]
];
const navGroups=[['INÍCIO',Home,['dashboard','notifications','chat']],['CLIENTES',Briefcase,['companies','coleta','certificates','fees']],['PROPOSTAS',FileSignature,['proposal-pricing','proposals']],['FISCAL E OPERAÇÃO',Scale,['tasks','obligation-engine','obligations','cnae-intelligence','tax-comparator','audits','news','documents','compliance','rules']],['GESTÃO',BarChart3,['academy','reports']],['ADMINISTRAÇÃO',Users,['team','profile']]];
const entities=['companies','tasks','obligations','rules','audit_checklists','audit_items','certidoes','legislative_news','documents','memberships','client_services','fee_charges','client_contact_agenda','financial_history','obligation_assessments','company_activity_events','company_partners','contacts','document_requests','document_request_items','communication_log','billing_settings','proposal_events','proposal_acceptance_links','onboarding_items','reform_client_plans'];
const initialData=Object.fromEntries(entities.map(k=>[k,[]]));
const sections={'tax-comparator':TaxRegimeComparator,'cnae-intelligence':CnaeIntelligence,'obligation-engine':ObligationEngine,compliance:DocumentCompliance,coleta:ColetaDocumentos,chat:TeamChat,fees:ClientFees,'proposal-pricing':ProposalPricing,proposals:ProposalBuilder,dashboard:Dashboard,companies:Companies,tasks:Tasks,obligations:Obligations,audits:Audits,certificates:Certificates,news:News,documents:Documents,rules:Rules,academy:Academy,reports:ManagementPanel,team:Team,profile:UserProfile};

// Bloco 9: URLs por tela em portugues. As paginas publicas /coleta/<token>
// e /aceite/<token> sao tratadas antes, em App(), e nao passam por aqui.
const PAGE_SLUGS={dashboard:'painel',notifications:'notificacoes',chat:'chat',companies:'empresas',coleta:'coleta',certificates:'certidoes',fees:'honorarios','proposal-pricing':'precificacao',proposals:'propostas',tasks:'pendencias','obligation-engine':'motor-obrigacoes',obligations:'obrigacoes','cnae-intelligence':'cnae','tax-comparator':'comparar-regimes',audits:'auditoria',news:'legislacao',documents:'documentos',compliance:'compliance',rules:'regras-fiscais',academy:'academia',reports:'painel-gerencial',team:'equipe',profile:'perfil'};
const SLUG_PAGES=Object.fromEntries(Object.entries(PAGE_SLUGS).map(([page,slug])=>[slug,page]));
// Bloco 9: Academia, Chat e Auditoria generica congelados ate a carteira
// justificar. Continuam acessiveis, com selo no menu e aviso na tela.
const FROZEN_PAGES=['academy','chat','audits'];
function parseRoute(){
 try{
  const slug=window.location.pathname.replace(/^\/+|\/+$/g,'');
  const page=SLUG_PAGES[slug]||'dashboard';
  const empresa=new URLSearchParams(window.location.search).get('empresa');
  return {page,companyId:page==='companies'&&empresa?empresa:null,known:slug===''||Boolean(SLUG_PAGES[slug])};
 }catch{return {page:'dashboard',companyId:null,known:true};}
}
function routePath(page,companyId){
 const slug=PAGE_SLUGS[page]||PAGE_SLUGS.dashboard;
 return '/'+slug+(page==='companies'&&companyId?'?empresa='+encodeURIComponent(companyId):'');
}
function PageSkeleton(){
 return <div className="panel dq-skeleton" aria-busy="true" aria-label="Carregando tela">
  <div className="skeleton-line skeleton-title"/><div className="skeleton-line"/>
  <div className="skeleton-line"/><div className="skeleton-line skeleton-short"/>
  <span className="sr-only">Carregando…</span>
 </div>;
}
function FrozenBanner(){
 return <div className="frozen-banner" role="note">
  <b>Módulo congelado.</b> Mantido acessível com os dados atuais, sem evolução
  até a carteira justificar retomar. Nada foi apagado.
 </div>;
}
// Bloco 9: fronteira de erro da area de conteudo, com recuperacao sem
// derrubar a sessao nem o menu.
class ErrorBoundary extends React.Component{
 constructor(props){super(props);this.state={error:null};}
 static getDerivedStateFromError(error){return {error};}
 componentDidCatch(error,info){console.error('Erro de tela capturado pela fronteira:',error,info);}
 componentDidUpdate(prevProps){
  if(prevProps.resetKey!==this.props.resetKey&&this.state.error)this.setState({error:null});
 }
 render(){
  if(!this.state.error)return this.props.children;
  return <section className="panel error-boundary" role="alert">
   <span className="eyebrow">ALGO QUEBROU NESTA TELA</span>
   <h2>Não foi possível mostrar esta tela</h2>
   <p className="muted">Seus dados e sua sessão estão intactos. Recarregue a página
   ou volte ao painel e tente de novo. Se repetir, anote a tela e o horário.</p>
   <div className="inline-actions">
    <button type="button" className="primary" onClick={()=>window.location.reload()}>Recarregar</button>
    <button type="button" className="secondary" onClick={()=>{this.setState({error:null});this.props.onHome&&this.props.onHome();}}>Voltar ao painel</button>
   </div>
  </section>;
 }
}
// Bloco 9: modal critico de alertas com Esc, rotulo acessivel e foco inicial.
function CriticalAlertsModal({critical,data,onOpenNotifications,onClose}){
 const closeRef=useRef(null),onCloseRef=useRef(onClose);
 onCloseRef.current=onClose;
 useEffect(()=>{
  if(closeRef.current)closeRef.current.focus();
  function onKeyDown(e){if(e.key==='Escape'){e.preventDefault();onCloseRef.current();}}
  document.addEventListener('keydown',onKeyDown,true);
  return()=>document.removeEventListener('keydown',onKeyDown,true);
 },[]);
 return <div className="modal-backdrop">
  <section className="modal" role="alertdialog" aria-modal="true" aria-labelledby="critical-alerts-title">
   <header><h3 id="critical-alerts-title">Alertas prioritários · {critical.length}</h3></header>
   <div className="knowledge">
    {critical.slice(0,10).map(t=><div className="alert error" key={t.key}><b>{t.label}</b>
     <p>{t.titulo} — {data.companies.find(c=>c.id===t.company_id)?.razao_social||'Escritório'}</p></div>)}
    <button type="button" className="primary" onClick={onOpenNotifications}>Ver central de notificações</button>
    {' '}<button type="button" className="secondary" ref={closeRef} onClick={onClose}>Fechar aviso</button>
   </div>
  </section>
 </div>;
}

// Bloco 3 (bug 8): a trava de sessão única só encerra a sessão quando o
// servidor confirma sessão inválida/substituída. Erro de rede, timeout ou
// falha do servidor é transitório: mantém a sessão e tenta de novo no
// próximo ciclo de verificação, sem mostrar "sessão substituída".
function isInvalidSessionError(error){
 if(!error)return false;
 const code=String(error.code||''),message=String(error.message||'').toLowerCase();
 return code==='PGRST301'||code==='401'||message.includes('jwt expired')||message.includes('invalid jwt')||message.includes('jwt is invalid')||message.includes('invalid claim')||message.includes('session not found')||message.includes('refresh token');
}
async function claimActiveSession(current){
 if(!current)return{status:'invalid',session:null};
 let clientId='';
 try{clientId=localStorage.getItem('meton-client-instance')||'';if(!clientId){clientId=crypto.randomUUID();localStorage.setItem('meton-client-instance',clientId);}}catch{clientId=crypto.randomUUID();}
 try{
  const {data,error}=await supabase.rpc('claim_active_session',{_client_id:clientId});
  if(error)return{status:isInvalidSessionError(error)?'invalid':'transient',session:current,error};
  // data!==true: servidor respondeu que não há usuário/sessão válida no token.
  if(data!==true)return{status:'invalid',session:current};
  return{status:'ok',session:current};
 }catch(error){
  return{status:isInvalidSessionError(error)?'invalid':'transient',session:current,error};
 }
}
function ThemeToggle({theme,toggle}){return <button type="button" className="theme-toggle icon-button" onClick={toggle} aria-label={theme==='dark'?'Ativar tema claro':'Ativar tema escuro'} title={theme==='dark'?'Tema claro':'Tema escuro'}>{theme==='dark'?<Sun size={19}/>:<Moon size={19}/>}</button>}
function Auth({onDone,theme,toggle}){
 const [mode,changeMode]=useState('login'),[email,E]=useState(''),[password,P]=useState(''),[name,N]=useState(''),[office,O]=useState('Meu escritório'),[busy,B]=useState(false),[error,X]=useState(''),[info,I]=useState('');
 async function submit(e){
  e.preventDefault();B(true);X('');I('');
  try{
   if(mode==='reset'){const{error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin});if(error)throw error;I('Se o e-mail estiver cadastrado, você receberá as instruções.');}
   else if(mode==='signup'){const{data,error}=await supabase.auth.signUp({email,password,options:{data:{nome:name,escritorio:office}}});if(error)throw error;if(!data.session)I('Cadastro recebido. Confirme o e-mail enviado para ativar o acesso.');else onDone();}
   else{const{error}=await supabase.auth.signInWithPassword({email,password});if(error)throw error;onDone();}
  }catch(err){X(err.message||'Não foi possível autenticar.')}finally{B(false);}
 }
 return <main className="login-shell"><div className="login-aside"><div className="brand"><BrandMark/><span>METON <b>FISCAL</b></span></div><h1>Controle contábil com rastreabilidade.</h1><p>Carteira de clientes, conformidade, prazos e trabalho técnico em uma única central.</p><div className="login-features"><span>Gestão de empresas</span><span>Revisão e evidências</span><span>Regras tributárias verificadas</span></div></div><div className="login-card"><div className="login-theme"><ThemeToggle theme={theme} toggle={toggle}/></div><span className="eyebrow">ACESSO RESTRITO</span><h2>{mode==='login'?'Entrar na plataforma':mode==='signup'?'Cadastro de colaborador':'Recuperar acesso'}</h2><p>Dados protegidos por autenticação e isolamento entre organizações.</p><form onSubmit={submit}>
 {mode==='signup'&&<><label>Seu nome<input required value={name} onChange={e=>N(e.target.value)} placeholder="Nome completo"/></label><p>{'Seu cadastro será vinculado ao Meu escritório Meton e aguardará aprovação.'}</p></>}
 <label>E-mail profissional<input required type="email" value={email} onChange={e=>E(e.target.value)} autoComplete="email"/></label>
 {mode!=='reset'&&<label>Senha<input required minLength={6} type="password" value={password} onChange={e=>P(e.target.value)} autoComplete={mode==='signup'?'new-password':'current-password'}/></label>}
 {error&&<p className="alert error" role="alert">{error}</p>}{info&&<p className="alert good" role="status">{info}</p>}
 <button className="primary" disabled={busy}>{busy?'Processando...':mode==='login'?'Entrar':mode==='signup'?'Criar conta':'Enviar instruções'}</button></form>
 <div className="auth-switch"><button onClick={()=>{changeMode(mode==='login'?'signup':'login');X('')}}>{mode==='login'?'Criar conta':'Voltar ao login'}</button><button onClick={()=>{changeMode('reset');X('')}}>Esqueci a senha</button></div></div></main>;
}
// Bloco 3 (bug 7): tela de definir nova senha ao voltar do link de recuperação.
function PasswordReset({theme,toggle,ready,onDone,onCancel}){
 const [password,P]=useState(''),[confirm,C]=useState(''),[busy,B]=useState(false),[error,X]=useState(''),[done,Done]=useState(false);
 async function submit(e){
  e.preventDefault();X('');
  if(password.length<10){X('A nova senha precisa ter pelo menos 10 caracteres.');return;}
  if(password!==confirm){X('As senhas não coincidem. Confira e tente novamente.');return;}
  B(true);
  try{
   const{error}=await supabase.auth.updateUser({password});
   if(error)throw error;
   Done(true);
  }catch(err){X(err.message||'Não foi possível definir a nova senha. O link pode ter expirado; solicite um novo na tela de login.');}
  finally{B(false);}
 }
 return <main className="login-shell"><div className="login-aside"><div className="brand"><BrandMark/><span>METON <b>FISCAL</b></span></div><h1>Controle contábil com rastreabilidade.</h1><p>Carteira de clientes, conformidade, prazos e trabalho técnico em uma única central.</p><div className="login-features"><span>Gestão de empresas</span><span>Revisão e evidências</span><span>Regras tributárias verificadas</span></div></div><div className="login-card"><div className="login-theme"><ThemeToggle theme={theme} toggle={toggle}/></div><span className="eyebrow">RECUPERAÇÃO DE ACESSO</span><h2>Definir nova senha</h2><p>Você chegou pelo link de recuperação enviado ao seu e-mail. Defina a nova senha para entrar na plataforma.</p>
 {done?<><p className="alert good" role="status">Senha alterada com sucesso.</p><form onSubmit={e=>{e.preventDefault();onDone();}}><button className="primary">Entrar na plataforma</button></form></>
 :!ready?<><p className="alert error" role="alert">Este link de recuperação é inválido ou já expirou. Volte ao login e solicite um novo link em “Esqueci a senha”.</p><form onSubmit={e=>{e.preventDefault();onCancel();}}><button className="primary">Voltar ao login</button></form></>
 :<form onSubmit={submit}>
 <label>Nova senha<input required minLength={10} type="password" value={password} onChange={e=>P(e.target.value)} autoComplete="new-password"/></label>
 <label>Confirmar nova senha<input required minLength={10} type="password" value={confirm} onChange={e=>C(e.target.value)} autoComplete="new-password"/></label>
 <p>A senha precisa ter pelo menos 10 caracteres, o mesmo mínimo exigido na troca em “Meu perfil”.</p>
 {error&&<p className="alert error" role="alert">{error}</p>}
 <button className="primary" disabled={busy}>{busy?'Salvando...':'Salvar nova senha'}</button></form>}
 {!done&&ready&&<div className="auth-switch"><button type="button" onClick={onCancel}>Cancelar e voltar ao login</button></div>}
 </div></main>;
}
export default function App(){
 const coletaToken=(()=>{try{const m=/^\/coleta\/([A-Za-z0-9_-]{20,})$/.exec(window.location.pathname);return m?m[1]:null;}catch{return null;}})();
 if(coletaToken)return <ColetaPublica token={coletaToken}/>;
 const aceiteToken=(()=>{try{const m=/^\/aceite\/([A-Za-z0-9_-]{20,})$/.exec(window.location.pathname);return m?m[1]:null;}catch{return null;}})();
 if(aceiteToken)return <ProposalAcceptancePublic token={aceiteToken}/>;
 return <InternalApp/>;
}

// Bloco C: relogio + temperatura/previsao de Anapolis-GO no topo, discreto.
// Open-Meteo sem chave, sem pedir localizacao; offline some em silencio.
const WEATHER_ICONS={sun:SunIcon,'cloud-sun':CloudSun,cloud:Cloud,'cloud-fog':CloudFog,'cloud-drizzle':CloudDrizzle,'cloud-rain':CloudRain,'cloud-snow':CloudSnow,'cloud-lightning':CloudLightning};
function ClockWeather(){
 const [now,setNow]=useState(()=>new Date());
 const [weather,setWeather]=useState(null);
 useEffect(()=>{const t=setInterval(()=>setNow(new Date()),20000);return()=>clearInterval(t)},[]);
 useEffect(()=>{let live=true;const load=()=>fetchWeather().then(w=>{if(live&&w)setWeather(w)});
  load();const t=setInterval(load,30*60*1000);return()=>{live=false;clearInterval(t)}},[]);
 const Icon=weather?WEATHER_ICONS[weather.icon]||Cloud:null;
 return <span className="clock-weather" aria-label={'Horário atual '+clockLabel(now)+(weather?'. '+WEATHER_PLACE.nome+': '+weather.label+', '+weather.temp+' graus':'')}>
  <b>{clockLabel(now)}</b>
  {weather&&Icon&&<span className="clock-weather-temp" title={WEATHER_PLACE.nome+' · '+weather.label+(weather.max!==null?' · máx '+weather.max+'° mín '+weather.min+'°':'')}>
   <Icon size={16} aria-hidden="true"/> {weather.temp}°C
   {weather.max!==null&&<small>{weather.min}°/{weather.max}°</small>}
  </span>}
 </span>;
}
function InternalApp(){
 const [theme,SetTheme]=useState(()=>{try{return localStorage.getItem('meton-theme')==='dark'?'dark':'light'}catch{return 'light'}});const toggle=()=>SetTheme(t=>t==='dark'?'light':'dark');useEffect(()=>{document.documentElement.dataset.theme=theme;try{localStorage.setItem('meton-theme',theme)}catch{}},[theme]);
 const [taskNotifications,TN]=useState([]),[legislativeNotifications,LN]=useState([]),[navTip,NavTip]=useState(null);const [sidebarCollapsed,SC]=useState(()=>{try{return localStorage.getItem('meton-sidebar-collapsed')==='1'}catch{return false}});const [session,S]=useState(null),[authLoading,AL]=useState(true),[memberships,M]=useState([]),[org,Org]=useState(''),[orgs,Orgs]=useState([]),[data,D]=useState(initialData),[page,Page]=useState(()=>parseRoute().page),[companyId,CompanyId]=useState(()=>parseRoute().companyId),[loadedOnce,LoadedOnce]=useState(false),[loading,L]=useState(false),[error,X]=useState(''),[notice,N]=useState(''),[mobile,Mobile]=useState(false),[revision,R]=useState(0),[dismissed,DS]=useState(''),[seen,Seen]=useState({}),[notificationTab,NT]=useState('unread'),[truncated,TR]=useState([]),[recovery,Recovery]=useState(()=>{try{return /[#&](type=recovery|error_code=otp_expired)(&|$)/.test(window.location.hash)}catch{return false}});const recoveryRef=useRef(recovery),claimPendingRef=useRef(false),sessionNoticeRef=useRef(false),reloadSeqRef=useRef(0),dataRef=useRef(initialData),dataOrgRef=useRef('');function setRecovery(value){recoveryRef.current=value;Recovery(value);}
 // Bloco 9: navegacao com URL. setPage das telas passa por aqui.
 function navigate(nextPage,options={}){
  const target=PAGE_SLUGS[nextPage]?nextPage:'dashboard';
  const nextCompany=target==='companies'?(options.companyId!==undefined?options.companyId:null):null;
  const url=routePath(target,nextCompany);
  try{
   if(options.replace)window.history.replaceState(null,'',url);
   else if(url!==window.location.pathname+window.location.search)window.history.pushState(null,'',url);
  }catch{}
  Page(target);CompanyId(nextCompany);Mobile(false);
 }
 // Tooltip do menu recolhido: nome do módulo/seção ao passar o mouse,
 // focar pelo teclado ou tocar. Posição fixa para não ser cortado pela
 // rolagem da barra lateral.
 function showNavTip(e,label){
  if(!sidebarCollapsed)return;
  const r=e.currentTarget.getBoundingClientRect();
  NavTip({label,top:r.top+r.height/2});
 }
 function hideNavTip(){NavTip(null);}

 // Bloco C: menu lateral recolhe sozinho apos 1 minuto sem interacao com
 // ele (mouse/teclado/toque no menu reiniciam o prazo). Expandir pelo botao
 // ou interagir com o menu recolhido volta a contar. Gaveta mobile intacta.
 const sidebarTimerRef=useRef(null);
 useEffect(()=>{
  if(!session)return;
  function arm(){
   clearTimeout(sidebarTimerRef.current);
   sidebarTimerRef.current=setTimeout(()=>{SC(true);NavTip(null);},60000);
  }
  arm();
  const aside=document.querySelector('.sidebar');
  const events=['pointermove','pointerdown','keydown','focusin','touchstart'];
  events.forEach(ev=>aside?.addEventListener(ev,arm,{passive:true}));
  return()=>{clearTimeout(sidebarTimerRef.current);events.forEach(ev=>aside?.removeEventListener(ev,arm));};
 },[session?.user.id]);
 useEffect(()=>{
  function onPopState(){const route=parseRoute();Page(route.page);CompanyId(route.companyId);Mobile(false);}
  window.addEventListener('popstate',onPopState);
  return()=>window.removeEventListener('popstate',onPopState);
 },[]);
 useEffect(()=>{
  const label=nav.find(x=>x[0]===page)?.[1]||'MetOn Fiscal';
  document.title=label+' · MetOn Fiscal Inteligente';
 },[page]);
 useEffect(()=>{
  // Raiz ou slug desconhecido viram /painel sem criar entrada no historico.
  // Hash de recuperacao de senha e preservado.
  try{
   const route=parseRoute();
   if(window.location.pathname==='/'||!route.known){
    window.history.replaceState(null,'',routePath(route.page,route.companyId)+window.location.hash);
   }
  }catch{}
 },[]);
 useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>N(current=>current===notice?'':current),10000);return()=>clearTimeout(timer)},[notice]);
 useEffect(()=>{if(!error)return;const timer=setTimeout(()=>X(current=>current===error?'':current),10000);return()=>clearTimeout(timer)},[error]);
 useEffect(()=>{
  if(!configured){AL(false);return;}
  async function applySession(current){
   if(!current){S(null);AL(false);return;}
   // Recuperação de senha: não reivindica a trava nem entra no app antes de
   // definir a nova senha (a tela de redefinição bloqueia a renderização).
   if(recoveryRef.current){S(current);AL(false);return;}
   const result=await claimActiveSession(current);
   if(result.status==='invalid'){claimPendingRef.current=false;await supabase.auth.signOut({scope:'local'});S(null);AL(false);X('Sua sessão foi substituída por outro navegador ou dispositivo. Entre novamente se necessário.');return;}
   claimPendingRef.current=result.status==='transient';
   if(result.status==='transient'&&!sessionNoticeRef.current){sessionNoticeRef.current=true;N('Não foi possível confirmar a trava de sessão única (rede ou servidor). Você continua conectado; tentaremos de novo automaticamente.');}
   if(result.status==='ok')sessionNoticeRef.current=false;
   S(current);AL(false);
  }
  supabase.auth.getSession().then(({data,error})=>{if(error&&!data?.session){AL(false);if(!recoveryRef.current)X('Falha ao verificar a sessão: '+(error.message||'erro desconhecido')+'. Recarregue a página.');return;}applySession(data.session);}).catch(e=>{AL(false);X((e&&e.message)||'Falha ao verificar a sessão. Recarregue a página.');});
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,current)=>{
   if(event==='PASSWORD_RECOVERY'){setRecovery(true);S(current);AL(false);return;}
   if(event==='SIGNED_OUT'){claimPendingRef.current=false;sessionNoticeRef.current=false;S(null);AL(false);return;}
   if(event==='SIGNED_IN'||event==='INITIAL_SESSION'){setTimeout(()=>applySession(current),0);}
   else if(current){S(current);AL(false);}
  });
  return()=>subscription.unsubscribe();
 },[]);
 function clearRecoveryHash(){try{window.history.replaceState(null,'',window.location.pathname+window.location.search);}catch{}}
 async function finishRecovery(){
  clearRecoveryHash();setRecovery(false);
  if(!session)return;
  const result=await claimActiveSession(session);
  if(result.status==='invalid'){claimPendingRef.current=false;await supabase.auth.signOut({scope:'local'});S(null);X('Sua sessão foi substituída por outro navegador ou dispositivo. Entre novamente se necessário.');return;}
  claimPendingRef.current=result.status==='transient';
  if(result.status==='transient'&&!sessionNoticeRef.current){sessionNoticeRef.current=true;N('Não foi possível confirmar a trava de sessão única (rede ou servidor). Você continua conectado; tentaremos de novo automaticamente.');}
  if(result.status==='ok')sessionNoticeRef.current=false;
 }
 async function cancelRecovery(){
  clearRecoveryHash();setRecovery(false);
  await supabase.auth.signOut({scope:'local'});S(null);
 }
 useEffect(()=>{
  if(recovery)return;
  if(!session){M([]);Org('');D(initialData);dataRef.current=initialData;dataOrgRef.current='';DS('');Seen({});LoadedOnce(false);return;}
  let cancelled=false;
  (async()=>{
   const{data:ms,error}=await supabase.from('memberships').select('id,org_id,role,approved').eq('user_id',session.user.id);
   if(cancelled)return;if(error){X('Falha ao carregar vínculo com escritório: '+error.message);return;}
   M(ms||[]);
   if(ms?.length){const ids=ms.map(x=>x.org_id);const {data:organizations,error:e}=await supabase.from('organizations').select('id,nome').in('id',ids);if(!cancelled){if(e)X(e.message);Orgs((organizations||[]).map(o=>({...o,approved:ms.some(m=>m.org_id===o.id&&m.approved)})));Org(old=>ids.includes(old)&&ms.some(m=>m.org_id===old&&m.approved)?old:(ms.find(m=>m.approved)?.org_id||ids[0]));}}
  })();return()=>{cancelled=true};
 },[session?.user.id,recovery]);
 async function fetchEntity(t){
  // Bloco 1: paginação completa (antes .limit(1000) truncava a carteira em silêncio).
  // Ordena por id para páginas estáveis; se a tabela não tiver id, repete sem ordenação.
  // Teto de segurança por entidade: ao atingir, marca truncamento para aviso na tela.
  const PAGE=1000,MAX=20000;
  async function pages(ordered){
   const rows=[];
   for(let from=0;from<MAX;from+=PAGE){
    let q=supabase.from(t).select('*').eq('org_id',org);
    if(ordered)q=q.order('id',{ascending:true});
    const{data,error}=await q.range(from,from+PAGE-1);
    if(error)return{rows,error};
    rows.push(...(data||[]));
    if(!data||data.length<PAGE)return{rows,error:null,truncated:false};
   }
   let q=supabase.from(t).select('*').eq('org_id',org);
   if(ordered)q=q.order('id',{ascending:true});
   const{data:probe,error}=await q.range(MAX,MAX);
   return{rows,error,truncated:!error&&!!(probe&&probe.length)};
  }
  let r=await pages(true);
  if(r.error&&/id/.test(r.error.message||''))r=await pages(false);
  return[t,r.rows,r.error,r.truncated];
 }
 async function reload(){
  if(!session||!org)return;
  const seq=++reloadSeqRef.current;
  const reloadOrg=org;
  // Última carga boa DESTE escritório: entidade que falhar preserva essas
  // linhas em vez de zerar a tela. Troca de escritório limpa os refs antes.
  const previous=dataOrgRef.current===reloadOrg?dataRef.current:initialData;
  L(true);X('');
  const results=await Promise.all(entities.map(t=>fetchEntity(t).catch(error=>[t,[],error,false])));
  if(seq!==reloadSeqRef.current)return; // resposta de carga anterior (ex.: outro escritório)
  const optionalEntities=['document_requests','document_request_items','communication_log','billing_settings','proposal_events','proposal_acceptance_links','onboarding_items','reform_client_plans'];
  const {next,failures,preserved,cut}=mergeReloadResults({initialData,previous,results,optionalEntities});
  TR(cut);
  const ids=memberships.map(m=>m.user_id);if(ids.length){const {data:profiles}=await supabase.from('profiles').select('id,nome,email,telefone,cargo,avatar_path').in('id',ids);next.profiles=profiles||previous.profiles||[];}else next.profiles=previous.profiles||[];next.currentUserId=session.user.id;if(seq!==reloadSeqRef.current)return;dataRef.current=next;dataOrgRef.current=reloadOrg;D(next);L(false);LoadedOnce(true);if(failures.length)X(reloadFailureMessage(failures,preserved));R(x=>x+1);
 }
 useEffect(()=>{if(org)reload()},[org]);useEffect(()=>{if(!session||recovery)return;const timer=setInterval(async()=>{
  // Bug 8: erro transitório (rede/timeout/servidor) não desloga nem mostra
  // "sessão substituída"; só resposta explícita de sessão inválida encerra.
  if(claimPendingRef.current){
   const result=await claimActiveSession(session);
   if(result.status==='ok'){claimPendingRef.current=false;sessionNoticeRef.current=false;return;}
   if(result.status==='invalid'){claimPendingRef.current=false;await supabase.auth.signOut({scope:'local'});X('Sua sessão foi substituída por outro navegador ou dispositivo. Entre novamente se necessário.');}
   return;
  }
  const {data:valid,error}=await supabase.rpc('is_active_session').then(r=>r).catch(e=>({data:null,error:e}));
  if(error){
   if(isInvalidSessionError(error)){await supabase.auth.signOut({scope:'local'});X('Sua sessão expirou ou foi substituída. Entre novamente.');}
   else if(!sessionNoticeRef.current){sessionNoticeRef.current=true;N('Falha temporária ao verificar a sessão única (rede ou servidor). Você continua conectado; tentaremos de novo automaticamente.');}
   return;
  }
  sessionNoticeRef.current=false;
  if(valid===false){await supabase.auth.signOut({scope:'local'});X('Sessão encerrada porque sua conta foi acessada em outro navegador ou dispositivo.');}
 },15000);return()=>clearInterval(timer)},[session?.user.id,recovery]);useEffect(()=>{if(!org||!session)return;const id=setInterval(()=>{if(!document.hidden)reload()},60000);return()=>clearInterval(id)},[org,session?.user.id]);
 const [chatNotice,CN]=useState({scope:'',count:0}),[chatAudio,CA]=useState(null); async function enableChatSound(){try{if('Notification' in window){const permission=await Notification.requestPermission();if(permission==='granted'){N('Notificações do sistema ativadas.');}else N('Permita notificações nas configurações do dispositivo.');}const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Áudio indisponível');const ctx=chatAudio||new C();await ctx.resume();CA(ctx);N('Som do chat ativado.');}catch(e){X(e.message)}}const chatScope=org+':'+session?.user.id;const approved=memberships.some(m=>m.org_id===org&&m.approved);useEffect(()=>{if(!session||!org||!approved)return;let live=true;async function fetchTaskNotifications(){const {data,error}=await supabase.from('task_notifications').select('*').eq('org_id',org).order('created_at',{ascending:false}).limit(100);const {data:leg,error:legError}=await supabase.from('legislative_notifications').select('*').eq('org_id',org).eq('recipient_id',session.user.id).order('created_at',{ascending:false}).limit(100);if(!live)return;if(!error)TN(data||[]);else if(error.code!=='42P01')X('Falha ao carregar notificações de tarefas: '+error.message);if(!legError)LN(leg||[]);else if(legError.code!=='42P01')X('Falha ao carregar alertas normativos: '+legError.message);}fetchTaskNotifications();const timer=setInterval(()=>{if(!document.hidden)fetchTaskNotifications()},10000);const channel=supabase.channel('task-notifications:'+org+':'+session.user.id).on('postgres_changes',{event:'*',schema:'public',table:'task_notifications',filter:'recipient_id=eq.'+session.user.id},fetchTaskNotifications).subscribe();return()=>{live=false;clearInterval(timer);supabase.removeChannel(channel)}},[session?.user.id,org,approved]);
 useEffect(()=>{CN({scope:chatScope,count:0});if(!org||!session||!approved)return;let live=true,running=false;const key='meton-chat-seen:'+chatScope;let seenAt='',soundAt='';const soundKey='meton-chat-sound:'+chatScope;try{seenAt=localStorage.getItem(key)||'';soundAt=localStorage.getItem(soundKey)||seenAt}catch{};async function check(){if(running)return;running=true;try{let q=supabase.from('team_chat').select('id,created_at',{count:'exact'}).eq('org_id',org).neq('sender_id',session.user.id).order('created_at',{ascending:false}).limit(1);if(seenAt)q=q.gt('created_at',seenAt);const {data:messages,count,error}=await q;if(!live||error)return;if(messages?.length&&messages[0].created_at>soundAt&&'Notification' in window&&Notification.permission==='granted'&&'serviceWorker' in navigator){try{const reg=await navigator.serviceWorker.getRegistration();if(reg){await reg.showNotification('MetOn Fiscal — nova mensagem',{body:'Você recebeu uma mensagem no chat interno.',tag:'chat-'+messages[0].id,icon:'/icon.svg',silent:false});soundAt=messages[0].created_at;try{localStorage.setItem(soundKey,soundAt)}catch{}}}catch{}}if(messages?.length&&chatAudio?.state==='running'&&messages[0].created_at>soundAt){try{const t=chatAudio.currentTime,o=chatAudio.createOscillator(),g=chatAudio.createGain();o.type='sine';o.frequency.setValueAtTime(880,t);o.frequency.setValueAtTime(1175,t+.12);g.gain.setValueAtTime(.12,t);g.gain.exponentialRampToValueAtTime(.001,t+.28);o.connect(g);g.connect(chatAudio.destination);o.start(t);o.stop(t+.3);soundAt=messages[0].created_at;try{localStorage.setItem(soundKey,soundAt)}catch{}}catch{}}if(page==='chat'&&messages?.length){seenAt=messages[0].created_at;try{localStorage.setItem(key,seenAt)}catch{}CN({scope:chatScope,count:0});}else CN({scope:chatScope,count:count||0});}finally{running=false}}check();const timer=setInterval(check,5000);return()=>{live=false;clearInterval(timer)}},[chatScope,page,approved,chatAudio]);const chatUnread=chatNotice.scope===chatScope?chatNotice.count:0;
 function switchOrg(nextOrg){
  if(!nextOrg||nextOrg===org)return;
  // Bug 9: troca de escritório sem misturar estado do anterior. Limpa dados,
  // notificações, alertas derivados/modal e avisos; a área de conteúdo
  // remonta pela key org+page, zerando filtros/seleções locais das telas.
  reloadSeqRef.current++;
  dataRef.current=initialData;dataOrgRef.current='';
  D(initialData);TN([]);LN([]);DS('');Seen({});NT('unread');TR([]);X('');N('');Mobile(false);CN({scope:'',count:0});LoadedOnce(false);
  Org(nextOrg);
 }
 const membership=memberships.find(m=>m.org_id===org);
 const role=membership?.role||'revisor';
 // Bloco 7: gate do módulo de propostas sem organização fixa no código.
 // Vale o vínculo do próprio escritório: membro aprovado consulta
 // (revisor incluído, somente leitura); escrever exige admin ou analista
 // aprovado, como diz o texto do módulo e como o banco já exige
 // (private.can_write). Membro pendente não entra nem escreve.
 const canWrite=approved&&(role==='admin'||role==='analista');
 const proposalsEnabled=approved&&['admin','analista','revisor'].includes(role);
 useEffect(()=>{if(!proposalsEnabled&&['proposal-pricing','proposals'].includes(page))navigate('dashboard',{replace:true})},[proposalsEnabled,page]);
 const content={data,org,session,role,approved,canWrite,proposalsEnabled,revision,loading,reload,notify:N,showError:X,page,setPage:navigate,firstLoad:!loadedOnce,initialCompanyId:companyId,onCompanyChange:id=>navigate('companies',{companyId:id})};
 const View=!proposalsEnabled&&['proposal-pricing','proposals'].includes(page)?Dashboard:(sections[page]||Dashboard);
 const now=dateISO(),pending=data.tasks.filter(x=>x.status!=='concluida'&&x.status!=='cancelada'),overdue=pending.filter(t=>t.vencimento&&daysUntil(t.vencimento)<0&&t.prazo_definitivo).length;
 // Alertas escalonados D-5/D-2/D-0 (Bloco 4): a faixa entra na chave, então
 // marcar como lido no D-5 não silencia o D-2 nem o D-0. Crítico (modal) só
 // vencida, D-0, D-2 ou prioridade alta; D-5 fica na central de notificações.
 const alerts=pending.filter(t=>t.org_id===org&&(t.responsavel_id===session?.user.id||(!t.responsavel_id&&role==='admin'))).map(t=>{const days=t.vencimento?daysUntil(t.vencimento):null;const tier=alertTier(days);const urgent=t.prioridade==='alta'||tier==='vencida'||tier==='d0'||tier==='d2';return {...t,urgent,days,tier,key:t.id+':'+t.responsavel_id+':'+(tier||'atribuida')+':'+(t.vencimento||''),label:tier?TIER_LABEL[tier]+(days>0?' — em '+days+' dia(s)':'')+(t.prazo_definitivo?'':' — prazo a confirmar'):t.prioridade==='alta'?'Prioridade alta':'Tarefa atribuída'};});if(role==='admin'&&approved){for(const fee of data.fee_charges.filter(f=>f.org_id===org&&f.status==='pendente'&&f.vencimento)){const days=daysUntil(fee.vencimento);if(days<=7)alerts.push({...fee,kind:'fee',titulo:fee.descricao+' · '+Number(fee.valor).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),urgent:days<=3,days,key:'fee:'+fee.id+':'+fee.vencimento+':'+(days<0?'overdue':days===0?'today':days<=3?'urgent':'preventive'),label:days<0?'Honorário vencido':days===0?'Honorário vence hoje':'Honorário vence em '+days+' dias'});}}const scope=org+':'+session?.user.id;const storageKey='meton-notification-history:'+scope;
 useEffect(()=>{let saved={};try{saved=JSON.parse(localStorage.getItem(storageKey)||'{}')||{}}catch{}Seen(saved);NT('unread')},[storageKey]);
 function markRead(t){const k=scope+':'+t.key;Seen(old=>{const next={...old,[k]:{scope,key:t.key,label:t.label,titulo:t.titulo,kind:t.kind||'task',company:data.companies.find(c=>c.id===t.company_id)?.razao_social||'Escritório',readAt:new Date().toISOString()}};try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{}return next})}
 const pendingTaskNotifications=taskNotifications.filter(n=>!n.read_at);const pendingLegislativeNotifications=legislativeNotifications.filter(n=>!n.read_at);const activeAlerts=alerts.filter(t=>!seen[scope+':'+t.key]);const critical=activeAlerts.filter(t=>t.urgent);const unread=activeAlerts.length+pendingTaskNotifications.length+pendingLegislativeNotifications.length;const history=Object.values(seen).filter(t=>t?.scope===scope&&(t.kind!=='fee'||(role==='admin'&&approved))).sort((a,b)=>b.readAt.localeCompare(a.readAt));
 const [feeAudio,FA]=useState(null);const feeSoundKey=alerts.filter(t=>t.kind==='fee'&&t.urgent&&!seen[scope+':'+t.key]).map(t=>t.key).sort().join('|');
 async function enableFeeSound(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Áudio indisponível neste navegador');const ctx=feeAudio||new C();await ctx.resume();FA(ctx);N('Som de honorários ativado nesta sessão.');}catch(e){X(e.message)}}
 useEffect(()=>{if(role!=='admin'||!approved||!feeAudio||!feeSoundKey||document.hidden)return;const key='meton-fee-sound:'+scope+':'+now;try{if(localStorage.getItem(key)===feeSoundKey)return;}catch{};if(feeAudio.state!=='running')return;try{const t=feeAudio.currentTime;for(let i=0;i<2;i++){const o=feeAudio.createOscillator(),g=feeAudio.createGain();o.frequency.value=660+i*220;g.gain.setValueAtTime(0.12,t+i*.25);g.gain.exponentialRampToValueAtTime(.001,t+i*.25+.18);o.connect(g);g.connect(feeAudio.destination);o.start(t+i*.25);o.stop(t+i*.25+.2);}try{localStorage.setItem(key,feeSoundKey)}catch{}}catch{}},[feeAudio,feeSoundKey,scope,now,role,approved]);
 if(!configured)return <div className="setup"><div className="brand"><BrandMark/> METON FISCAL</div><h1>Configuração do banco pendente</h1><p>O código foi migrado, mas ainda não existe um Supabase independente configurado para este ambiente.</p><p>Configure <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> na Vercel para habilitar a autenticação.</p></div>;
 if(authLoading)return <div className="loading-screen">Iniciando MetOn Fiscal...</div>;
 if(recovery)return <PasswordReset theme={theme} toggle={toggle} ready={Boolean(session)} onDone={finishRecovery} onCancel={cancelRecovery}/>;
 if(!session)return <Auth onDone={()=>{}} theme={theme} toggle={toggle}/>;
 if(memberships.length&&memberships.every(m=>!m.approved))return <div className="setup"><h2>Cadastro aguardando aprovação</h2><p>Você já está vinculado ao Meu escritório Meton. Aguarde a liberação do administrador.</p><button onClick={()=>window.location.reload()}>Verificar liberação</button><button onClick={()=>supabase.auth.signOut()}>Sair</button></div>;
 if(!org)return <div className="setup"><h2>Escritório não encontrado</h2><p>A autenticação foi concluída, mas seu usuário não possui organização vinculada. Confira se a migração e o gatilho de criação de conta foram instalados no banco.</p>{error&&<p className="alert error">{error}</p>}<button onClick={()=>supabase.auth.signOut()}>Sair</button></div>;
 return <div className={'shell meton-v2 '+(sidebarCollapsed?'sidebar-collapsed':'')}>
  <aside className={'sidebar '+(mobile?'opened':'')} aria-label="Navegação principal">
   <div className="brand" role="img" aria-label="MetOn Fiscal Inteligente" onMouseEnter={e=>showNavTip(e,'MetOn Fiscal Inteligente')} onMouseLeave={hideNavTip}><BrandMark/><span className="brand-name">METON <b>FISCAL</b><small>INTELIGENTE</small></span></div>
   <div className="workspace"><span>ESCRITÓRIO</span><select aria-label="Escritório atual" value={org} onChange={e=>switchOrg(e.target.value)}>{orgs.map(o=><option key={o.id} value={o.id}>{o.nome}{o.approved?'':' (aguardando aprovação)'}</option>)}</select><span className="workspace-icon" aria-hidden="true" onMouseEnter={e=>showNavTip(e,'Escritório: '+(orgs.find(o=>o.id===org)?.nome||''))} onMouseLeave={hideNavTip}><Building2 size={19}/></span></div>
   <nav className="sidebar-nav">{navGroups.filter(([group])=>group!=='PROPOSTAS'||proposalsEnabled).map(([group,GroupIcon,ids])=><details className="nav-group" key={group} open={ids.includes(page)}><summary aria-label={'Seção '+group} onMouseEnter={e=>showNavTip(e,group)} onMouseLeave={hideNavTip} onFocus={e=>showNavTip(e,group)} onBlur={hideNavTip}><GroupIcon size={17} aria-hidden="true"/><span className="nav-group-label">{group}</span><ChevronDown size={14} className="nav-group-chevron" aria-hidden="true"/></summary>{ids.map(id=>{const item=nav.find(x=>x[0]===id);if(!item)return null;const [key,label,Icon]=item;return <button key={key} className={'nav-link '+(page===key?'selected':'')} aria-label={label+(FROZEN_PAGES.includes(key)?' (congelado)':'')} aria-current={page===key?'page':undefined} onMouseEnter={e=>showNavTip(e,label)} onMouseLeave={hideNavTip} onFocus={e=>showNavTip(e,label)} onBlur={hideNavTip} onClick={()=>{hideNavTip();navigate(key);}}><Icon size={18} aria-hidden="true"/><span>{label}</span>{FROZEN_PAGES.includes(key)&&<small className="nav-frozen">congelado</small>}{key==='chat'&&chatUnread>0&&<small className="nav-counter">{chatUnread>99?'99+':chatUnread}</small>}{key==='notifications'&&unread>0&&<small className="nav-counter">{unread}</small>}{key==='tasks'&&overdue>0&&<small className="nav-counter">{overdue}</small>}</button>})}</details>)}</nav>
   <div className="sidebar-footer"><span className="role">{role.toUpperCase()}</span><span className="sidebar-email">{session.user.email}</span><button aria-label="Encerrar sessão" onMouseEnter={e=>showNavTip(e,'Encerrar sessão')} onMouseLeave={hideNavTip} onFocus={e=>showNavTip(e,'Encerrar sessão')} onBlur={hideNavTip} onClick={()=>supabase.auth.signOut()}><LogOut size={16} aria-hidden="true"/><span>Encerrar sessão</span></button></div>
   {sidebarCollapsed&&navTip&&<span className="nav-tooltip" role="tooltip" style={{top:navTip.top}}>{navTip.label}</span>}
  </aside>
  {mobile&&<button className="menu-backdrop" aria-label="Fechar menu" onClick={()=>Mobile(false)}/>}
  <main className="workspace-main">
   <header className="topbar"><button className="icon-button desktop-menu-toggle" aria-label={sidebarCollapsed?'Expandir menu':'Recolher menu'} aria-expanded={!sidebarCollapsed} title={sidebarCollapsed?'Expandir menu':'Recolher menu'} onClick={()=>{hideNavTip();SC(v=>{try{localStorage.setItem('meton-sidebar-collapsed',v?'0':'1')}catch{}return !v});}}>{sidebarCollapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</button><button className="mobile-toggle" aria-label="Abrir navegação" aria-expanded={mobile} onClick={()=>Mobile(true)}><Menu/></button><div><span className="eyebrow">CENTRAL DE GESTÃO CONTÁBIL</span><h1>{nav.find(x=>x[0]===page)?.[1]||'MetOn Fiscal'}</h1></div><div className="top-actions"><ClockWeather/><ThemeToggle theme={theme} toggle={toggle}/><span className="today">{new Date(now+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'long',year:'numeric'})}</span><button title="Atualizar dados" className="icon-button" onClick={reload}><RefreshCw size={18} className={loading?'rotating':''}/></button><button className="icon-button" title="Notificações" onClick={()=>navigate("notifications")}><Bell size={18}/>{unread>0&&<small>{unread>99?"99+":unread}</small>}</button><button className="user-initial profile-shortcut" title="Meu perfil" onClick={()=>navigate('profile')}>{(session.user.email||'U')[0].toUpperCase()}</button></div></header>
   {error&&<div className="alert error withclose" role="alert"><TriangleAlert size={17}/>{error}<button aria-label="Fechar erro" onClick={()=>X('')}>×</button></div>}
   {truncated.length>0&&<div className="alert error" role="alert"><TriangleAlert size={17}/>Carga parcial: {truncated.join(', ')} passaram do teto de 20.000 registros por módulo. Painel, alertas e relatórios podem não mostrar tudo. Avise o administrador.</div>}
   {notice&&<div className="alert good withclose" role="status">{notice}<button aria-label="Fechar aviso" onClick={()=>N('')}>×</button></div>}
   {chatUnread>0&&page!=='chat'&&<div className="chat-notice" role="status"><button className="secondary" onClick={()=>navigate('chat')}><MessageCircle size={17}/> {chatUnread===1?'Nova mensagem no chat':chatUnread+' novas mensagens'}</button></div>}
   {page==='chat'&&approved&&<div className="chat-notice"><button className="secondary" onClick={enableChatSound}><Bell size={16}/> {chatAudio?'Configurar notificações do chat':'Ativar notificações do chat'}</button></div>}
   <div className="content page-enter" key={org+':'+page}>{FROZEN_PAGES.includes(page)&&<FrozenBanner/>}<ErrorBoundary resetKey={page} onHome={()=>navigate('dashboard')}><Suspense fallback={<PageSkeleton/>}>{page==='notifications'?<div className="panel"><h2>Central de notificações</h2>{role==='admin'&&approved&&<button className="secondary" onClick={enableFeeSound}><Bell size={16}/> {feeAudio?'Reativar som de honorários':'Ativar som de honorários'}</button>}<div className="inline-actions"><button className={notificationTab==='unread'?'primary':'secondary'} onClick={()=>NT('unread')}>Não lidas ({unread})</button><button className={notificationTab==='history'?'primary':'secondary'} onClick={()=>NT('history')}>Histórico ({history.length})</button></div>{notificationTab==='unread'&&pendingLegislativeNotifications.map(n=><div key={'leg-'+n.id} className={'alert '+(n.importance==='critica'?'error':'good')}><b>{n.title}</b><p>{n.message}</p><small>Fonte: {n.source_url||'Publicação normativa'} · {new Date(n.created_at).toLocaleString('pt-BR')}</small>{n.source_url&&<a href={n.source_url} target="_blank" rel="noreferrer">Abrir publicação</a>}<button onClick={async()=>{const stamp=new Date().toISOString();await supabase.from('legislative_notifications').update({read_at:stamp}).eq('id',n.id);LN(old=>old.map(x=>x.id===n.id?{...x,read_at:stamp}:x))}}>Marcar como lida</button></div>)}{notificationTab==='unread'&&pendingTaskNotifications.map(n=><div key={n.id} className={'alert '+(n.priority==='alta'?'error':'good')}><b>{n.title}</b><p>{n.message}</p><small>Recebida em {new Date(n.created_at).toLocaleString('pt-BR')}</small><button onClick={async()=>{await supabase.from('task_notifications').update({read_at:new Date().toISOString()}).eq('id',n.id);TN(old=>old.map(x=>x.id===n.id?{...x,read_at:new Date().toISOString()}:x));navigate('tasks')}}>Abrir tarefa</button><button onClick={async()=>{const stamp=new Date().toISOString();await supabase.from('task_notifications').update({read_at:stamp}).eq('id',n.id);TN(old=>old.map(x=>x.id===n.id?{...x,read_at:stamp}:x))}}>Marcar como lida</button></div>)}{notificationTab==='unread'&&activeAlerts.map(t=><div key={t.key} className={'alert '+(t.urgent?'error':'good')}><b>{t.label}</b> — {t.titulo} · {data.companies.find(c=>c.id===t.company_id)?.razao_social||'Escritório'} <button onClick={()=>{markRead(t);navigate(t.kind==='fee'?'fees':'tasks')}}>{t.kind==='fee'?'Abrir honorários':'Abrir agenda'}</button><button onClick={()=>markRead(t)}>Marcar como lida</button></div>)}{notificationTab==='unread'&&!activeAlerts.length&&!pendingTaskNotifications.length&&!pendingLegislativeNotifications.length&&<p>Nenhuma notificação pendente.</p>}{notificationTab==='history'&&legislativeNotifications.filter(n=>n.read_at).map(n=><div className="panel" key={'leg-h-'+n.id}><b>{n.title}</b><p>{n.message}</p><small>Lida em {new Date(n.read_at).toLocaleString('pt-BR')}</small>{n.source_url&&<a href={n.source_url} target="_blank" rel="noreferrer">Abrir publicação</a>}</div>)}{notificationTab==='history'&&taskNotifications.filter(n=>n.read_at).map(n=><div className="panel" key={n.id}><b>{n.title}</b><p>{n.message}</p><small>Lida em {new Date(n.read_at).toLocaleString('pt-BR')}</small></div>)}{notificationTab==='history'&&history.map(t=><div className="panel" key={t.key}><b>{t.label}</b><p>{t.titulo} · {t.company}</p><small>Lida em {new Date(t.readAt).toLocaleString('pt-BR')}</small></div>)}{notificationTab==='history'&&!history.length&&!taskNotifications.some(n=>n.read_at)&&!legislativeNotifications.some(n=>n.read_at)&&<p>Nenhuma notificação no histórico.</p>}</div>:<View {...content}/>}</Suspense></ErrorBoundary></div>{critical.length>0&&dismissed!==scope&&<CriticalAlertsModal critical={critical} data={data} onClose={()=>DS(scope)} onOpenNotifications={()=>{DS(scope);navigate('notifications');}}/>}
   <nav className="mobile-dock" aria-label="Atalhos móveis">{[["dashboard","Início",LayoutDashboard],["companies","Empresas",Building2],["tasks","Tarefas",CalendarDays],["chat","Chat",MessageCircle],["more","Mais",Menu]].map(([id,label,Icon])=><button key={id} aria-label={label+(id==='chat'?' (congelado)':'')} aria-expanded={id==='more'?mobile:undefined} aria-current={page===id?"page":undefined} onClick={()=>id==="more"?Mobile(true):navigate(id)}><Icon size={21}/><span>{label}</span>{id==="chat"&&chatUnread>0&&<small>{chatUnread>99?"99+":chatUnread}</small>}</button>)}</nav><footer className="app-footer">MetOn Fiscal Inteligente · Uso interno</footer>
  </main>
 </div>;
}
