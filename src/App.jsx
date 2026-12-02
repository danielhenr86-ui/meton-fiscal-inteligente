import DocumentCompliance from './DocumentCompliance';
import TeamChat from './TeamChat';
import ClientFees from './ClientFees';
import ObligationEngine from './ObligationEngine';
import React,{useEffect,useMemo,useState} from 'react';
import {supabase,configured} from './supabase';
import {dateISO,daysUntil} from './utils';
import {LayoutDashboard,Building2,CalendarDays,ClipboardCheck,ShieldCheck,FileBadge,Newspaper,FolderClosed,BookOpenCheck,SlidersHorizontal,Users,LogOut,Menu,RefreshCw,TriangleAlert,Bell,MessageCircle,Sun,Moon} from 'lucide-react';
import {Dashboard,Companies,Tasks,Obligations,Audits,Certificates,News,Documents,Rules,Academy,Team,Reports} from './views';

const nav=[
['dashboard','Painel',LayoutDashboard],['notifications','Notificações',Bell],['chat','Chat interno',MessageCircle],['companies','Empresas',Building2],['fees','Honorários e serviços',ClipboardCheck],['tasks','Pendências e agenda',CalendarDays],['obligation-engine','Motor de obrigações',RefreshCw],['obligations','Obrigações',ClipboardCheck],['audits','Auditoria',ShieldCheck],['certificates','Certidões',FileBadge],['news','Legislação',Newspaper],['documents','Documentos',FolderClosed],['compliance','Compliance documental',ShieldCheck],['rules','Regras fiscais',SlidersHorizontal],['academy','Academia',BookOpenCheck],['reports','Relatórios',ClipboardCheck],['team','Equipe',Users]
];
const entities=['companies','tasks','obligations','rules','audit_checklists','audit_items','certidoes','legislative_news','documents','change_log','memberships','client_services','fee_charges','client_contact_agenda','obligation_assessments','company_activity_events'];
const initialData=Object.fromEntries(entities.map(k=>[k,[]]));
const sections={'obligation-engine':ObligationEngine,compliance:DocumentCompliance,chat:TeamChat,dashboard:Dashboard,companies:Companies,tasks:Tasks,obligations:Obligations,audits:Audits,certificates:Certificates,news:News,documents:Documents,rules:Rules,academy:Academy,reports:Reports,team:Team};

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
 return <main className="login-shell"><div className="login-aside"><div className="brand"><span className="brand-mark">M</span><span>METON <b>FISCAL</b></span></div><h1>Controle contábil com rastreabilidade.</h1><p>Carteira de clientes, conformidade, prazos e trabalho técnico em uma única central.</p><div className="login-features"><span>Gestão de empresas</span><span>Revisão e evidências</span><span>Regras tributárias verificadas</span></div></div><div className="login-card"><div className="login-theme"><ThemeToggle theme={theme} toggle={toggle}/></div><span className="eyebrow">ACESSO RESTRITO</span><h2>{mode==='login'?'Entrar na plataforma':mode==='signup'?'Cadastro de colaborador':'Recuperar acesso'}</h2><p>Dados protegidos por autenticação e isolamento entre organizações.</p><form onSubmit={submit}>
 {mode==='signup'&&<><label>Seu nome<input required value={name} onChange={e=>N(e.target.value)} placeholder="Nome completo"/></label><p>Seu cadastro será vinculado ao Meu escritório Meton e aguardará aprovação.</p></>}
 <label>E-mail profissional<input required type="email" value={email} onChange={e=>E(e.target.value)} autoComplete="email"/></label>
 {mode!=='reset'&&<label>Senha<input required minLength={6} type="password" value={password} onChange={e=>P(e.target.value)} autoComplete={mode==='signup'?'new-password':'current-password'}/></label>}
 {error&&<p className="alert error" role="alert">{error}</p>}{info&&<p className="alert good" role="status">{info}</p>}
 <button className="primary" disabled={busy}>{busy?'Processando...':mode==='login'?'Entrar':mode==='signup'?'Criar conta':'Enviar instruções'}</button></form>
 <div className="auth-switch"><button onClick={()=>{changeMode(mode==='login'?'signup':'login');X('')}}>{mode==='login'?'Criar conta':'Voltar ao login'}</button><button onClick={()=>{changeMode('reset');X('')}}>Esqueci a senha</button></div></div></main>;
}
export default function App(){
 const [theme,SetTheme]=useState(()=>{try{return localStorage.getItem('meton-theme')==='dark'?'dark':'light'}catch{return 'light'}});const toggle=()=>SetTheme(t=>t==='dark'?'light':'dark');useEffect(()=>{document.documentElement.dataset.theme=theme;try{localStorage.setItem('meton-theme',theme)}catch{}},[theme]);
 const [session,S]=useState(null),[authLoading,AL]=useState(true),[memberships,M]=useState([]),[org,Org]=useState(''),[orgs,Orgs]=useState([]),[data,D]=useState(initialData),[page,Page]=useState('dashboard'),[loading,L]=useState(false),[error,X]=useState(''),[notice,N]=useState(''),[mobile,Mobile]=useState(false),[revision,R]=useState(0),[dismissed,DS]=useState(''),[seen,Seen]=useState({}),[notificationTab,NT]=useState('unread');
 useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>N(current=>current===notice?'':current),10000);return()=>clearTimeout(timer)},[notice]);
 useEffect(()=>{if(!error)return;const timer=setTimeout(()=>X(current=>current===error?'':current),10000);return()=>clearTimeout(timer)},[error]);
 useEffect(()=>{
  if(!configured){AL(false);return;}
  supabase.auth.getSession().then(({data})=>{S(data.session);AL(false)}).catch(e=>{X(e.message);AL(false)});
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_,session)=>{S(session);AL(false)});
  return()=>subscription.unsubscribe();
 },[]);
 useEffect(()=>{
  if(!session){M([]);Org('');D(initialData);DS('');Seen({});return;}
  let cancelled=false;
  (async()=>{
   const{data:ms,error}=await supabase.from('memberships').select('id,org_id,role,approved').eq('user_id',session.user.id);
   if(cancelled)return;if(error){X('Falha ao carregar vínculo com escritório: '+error.message);return;}
   M(ms||[]);
   if(ms?.length){const ids=ms.map(x=>x.org_id);const {data:organizations,error:e}=await supabase.from('organizations').select('id,nome').in('id',ids);if(!cancelled){if(e)X(e.message);Orgs(organizations||[]);Org(old=>ids.includes(old)?old:ids[0]);}}
  })();return()=>{cancelled=true};
 },[session?.user.id]);
 async function reload(){
  if(!session||!org)return;
  L(true);X('');
  const results=await Promise.all(entities.map(async t=>{
   try{
    const{data,error}=await supabase.from(t).select('*').eq('org_id',org).limit(1000);
    return [t,data||[],error];
   }catch(error){return [t,[],error];}
  }));
  const next={};const failures=[];
  for(const [t,rows,e]of results){next[t]=rows;if(e)failures.push(t+': '+(e.message||'erro'));}
  const ids=next.memberships.map(m=>m.user_id);if(ids.length){const {data:profiles}=await supabase.from('profiles').select('id,nome,email').in('id',ids);next.profiles=profiles||[];}else next.profiles=[];D(next);L(false);if(failures.length)X('Alguns módulos não foram carregados: '+failures.join(' | '));R(x=>x+1);
 }
 useEffect(()=>{if(org)reload()},[org]);useEffect(()=>{if(!org||!session)return;const id=setInterval(()=>{if(!document.hidden)reload()},60000);return()=>clearInterval(id)},[org,session?.user.id]);
 const [chatNotice,CN]=useState({scope:'',count:0}),[chatAudio,CA]=useState(null); async function enableChatSound(){try{if('Notification' in window){const permission=await Notification.requestPermission();if(permission==='granted'){N('Notificações do sistema ativadas.');}else N('Permita notificações nas configurações do dispositivo.');}const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Áudio indisponível');const ctx=chatAudio||new C();await ctx.resume();CA(ctx);N('Som do chat ativado.');}catch(e){X(e.message)}}const chatScope=org+':'+session?.user.id;const approved=memberships.some(m=>m.org_id===org&&m.approved);
 useEffect(()=>{CN({scope:chatScope,count:0});if(!org||!session||!approved)return;let live=true,running=false;const key='meton-chat-seen:'+chatScope;let seenAt='',soundAt='';const soundKey='meton-chat-sound:'+chatScope;try{seenAt=localStorage.getItem(key)||'';soundAt=localStorage.getItem(soundKey)||seenAt}catch{};async function check(){if(running)return;running=true;try{let q=supabase.from('team_chat').select('id,created_at',{count:'exact'}).eq('org_id',org).neq('sender_id',session.user.id).order('created_at',{ascending:false}).limit(1);if(seenAt)q=q.gt('created_at',seenAt);const {data:messages,count,error}=await q;if(!live||error)return;if(messages?.length&&messages[0].created_at>soundAt&&'Notification' in window&&Notification.permission==='granted'&&'serviceWorker' in navigator){try{const reg=await navigator.serviceWorker.getRegistration();if(reg){await reg.showNotification('MetOn Fiscal — nova mensagem',{body:'Você recebeu uma mensagem no chat interno.',tag:'chat-'+messages[0].id,icon:'/icon.svg',silent:false});soundAt=messages[0].created_at;try{localStorage.setItem(soundKey,soundAt)}catch{}}}catch{}}if(messages?.length&&chatAudio?.state==='running'&&messages[0].created_at>soundAt){try{const t=chatAudio.currentTime,o=chatAudio.createOscillator(),g=chatAudio.createGain();o.type='sine';o.frequency.setValueAtTime(880,t);o.frequency.setValueAtTime(1175,t+.12);g.gain.setValueAtTime(.12,t);g.gain.exponentialRampToValueAtTime(.001,t+.28);o.connect(g);g.connect(chatAudio.destination);o.start(t);o.stop(t+.3);soundAt=messages[0].created_at;try{localStorage.setItem(soundKey,soundAt)}catch{}}catch{}}if(page==='chat'&&messages?.length){seenAt=messages[0].created_at;try{localStorage.setItem(key,seenAt)}catch{}CN({scope:chatScope,count:0});}else CN({scope:chatScope,count:count||0});}finally{running=false}}check();const timer=setInterval(check,5000);return()=>{live=false;clearInterval(timer)}},[chatScope,page,approved,chatAudio]);const chatUnread=chatNotice.scope===chatScope?chatNotice.count:0;
 const role=memberships.find(m=>m.org_id===org)?.role||'analista';
 const canWrite=role==='admin'||role==='analista';
 const content={data,org,session,role,canWrite,revision,loading,reload,notify:N,showError:X,page,setPage:Page};
 const View=sections[page]||Dashboard;
 const now=dateISO(),pending=data.tasks.filter(x=>x.status!=='concluida'&&x.status!=='cancelada'),overdue=pending.filter(t=>t.vencimento&&daysUntil(t.vencimento)<0&&t.prazo_definitivo).length;
 const alerts=pending.filter(t=>t.org_id===org&&(t.responsavel_id===session?.user.id||(!t.responsavel_id&&role==='admin'))).map(t=>{const days=t.vencimento?daysUntil(t.vencimento):null;const urgent=t.prioridade==='alta'||(days!==null&&days<=7);return {...t,urgent,days,key:t.id+':'+t.responsavel_id+':'+t.updated_at,label:days!==null&&days<=0?(days===0?'Vence hoje':'Vencida')+(t.prazo_definitivo?'':' — prazo a confirmar'):t.prioridade==='alta'?'Prioridade alta':days!==null&&days<=7?'Vence em '+days+' dias'+(t.prazo_definitivo?'':' — prazo a confirmar'):'Tarefa atribuída'};});if(role==='admin'&&approved){for(const fee of data.fee_charges.filter(f=>f.org_id===org&&f.status==='pendente'&&f.vencimento)){const days=daysUntil(fee.vencimento);if(days<=7)alerts.push({...fee,kind:'fee',titulo:fee.descricao+' · '+Number(fee.valor).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),urgent:days<=3,days,key:'fee:'+fee.id+':'+fee.vencimento+':'+(days<0?'overdue':days===0?'today':days<=3?'urgent':'preventive'),label:days<0?'Honorário vencido':days===0?'Honorário vence hoje':'Honorário vence em '+days+' dias'});}}const scope=org+':'+session?.user.id;const storageKey='meton-notification-history:'+scope;
 useEffect(()=>{let saved={};try{saved=JSON.parse(localStorage.getItem(storageKey)||'{}')||{}}catch{}Seen(saved);NT('unread')},[storageKey]);
 function markRead(t){const k=scope+':'+t.key;Seen(old=>{const next={...old,[k]:{scope,key:t.key,label:t.label,titulo:t.titulo,kind:t.kind||'task',company:data.companies.find(c=>c.id===t.company_id)?.razao_social||'Escritório',readAt:new Date().toISOString()}};try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{}return next})}
 const activeAlerts=alerts.filter(t=>!seen[scope+':'+t.key]);const critical=activeAlerts.filter(t=>t.urgent);const unread=activeAlerts.length;const history=Object.values(seen).filter(t=>t?.scope===scope&&(t.kind!=='fee'||(role==='admin'&&approved))).sort((a,b)=>b.readAt.localeCompare(a.readAt));
 const [feeAudio,FA]=useState(null);const feeSoundKey=alerts.filter(t=>t.kind==='fee'&&t.urgent&&!seen[scope+':'+t.key]).map(t=>t.key).sort().join('|');
 async function enableFeeSound(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Áudio indisponível neste navegador');const ctx=feeAudio||new C();await ctx.resume();FA(ctx);N('Som de honorários ativado nesta sessão.');}catch(e){X(e.message)}}
 useEffect(()=>{if(role!=='admin'||!approved||!feeAudio||!feeSoundKey||document.hidden)return;const key='meton-fee-sound:'+scope+':'+now;try{if(localStorage.getItem(key)===feeSoundKey)return;}catch{};if(feeAudio.state!=='running')return;try{const t=feeAudio.currentTime;for(let i=0;i<2;i++){const o=feeAudio.createOscillator(),g=feeAudio.createGain();o.frequency.value=660+i*220;g.gain.setValueAtTime(0.12,t+i*.25);g.gain.exponentialRampToValueAtTime(.001,t+i*.25+.18);o.connect(g);g.connect(feeAudio.destination);o.start(t+i*.25);o.stop(t+i*.25+.2);}try{localStorage.setItem(key,feeSoundKey)}catch{}}catch{}},[feeAudio,feeSoundKey,scope,now,role,approved]);
 if(!configured)return <div className="setup"><div className="brand"><span className="brand-mark">M</span> METON FISCAL</div><h1>Configuração do banco pendente</h1><p>O código foi migrado, mas ainda não existe um Supabase independente configurado para este ambiente.</p><p>Configure <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> na Vercel para habilitar a autenticação.</p></div>;
 if(authLoading)return <div className="loading-screen">Iniciando MetOn Fiscal...</div>;
 if(!session)return <Auth onDone={()=>{}} theme={theme} toggle={toggle}/>;
 if(memberships.length&&memberships.every(m=>!m.approved))return <div className="setup"><h2>Cadastro aguardando aprovação</h2><p>Você já está vinculado ao Meu escritório Meton. Aguarde a liberação do administrador.</p><button onClick={()=>window.location.reload()}>Verificar liberação</button><button onClick={()=>supabase.auth.signOut()}>Sair</button></div>;
 if(!org)return <div className="setup"><h2>Escritório não encontrado</h2><p>A autenticação foi concluída, mas seu usuário não possui organização vinculada. Confira se a migração e o gatilho de criação de conta foram instalados no banco.</p>{error&&<p className="alert error">{error}</p>}<button onClick={()=>supabase.auth.signOut()}>Sair</button></div>;
 return <div className="shell meton-v2">
  <aside className={'sidebar '+(mobile?'opened':'')} aria-label="Navegação principal">
   <div className="brand"><span className="brand-mark">M</span><span>METON <b>FISCAL</b><small>INTELIGENTE</small></span></div>
   <div className="workspace"><span>ESCRITÓRIO</span><select value={org} onChange={e=>Org(e.target.value)}>{orgs.map(o=><option key={o.id} value={o.id}>{o.nome}</option>)}</select></div>
   <nav>{[...nav].sort((a,b)=>a[1].localeCompare(b[1],'pt-BR',{sensitivity:'base'})).map(([id,label,Icon])=><button key={id} className={'nav-link '+(page===id?'selected':'')} onClick={()=>{Page(id);Mobile(false)}}><Icon size={18}/><span>{label}</span>{id==='chat'&&chatUnread>0&&<small className="nav-counter">{chatUnread>99?'99+':chatUnread}</small>}{id==='notifications'&&unread>0&&<small className="nav-counter">{unread}</small>}{id==='tasks'&&overdue>0&&<small className="nav-counter">{overdue}</small>}</button>)}</nav>
   <div className="sidebar-footer"><span className="role">{role.toUpperCase()}</span><span>{session.user.email}</span><button onClick={()=>supabase.auth.signOut()}><LogOut size={16}/> Encerrar sessão</button></div>
  </aside>
  {mobile&&<button className="menu-backdrop" aria-label="Fechar menu" onClick={()=>Mobile(false)}/>}
  <main className="workspace-main">
   <header className="topbar"><button className="mobile-toggle" aria-label="Abrir navegação" onClick={()=>Mobile(true)}><Menu/></button><div><span className="eyebrow">CENTRAL DE GESTÃO CONTÁBIL</span><h1>{nav.find(x=>x[0]===page)?.[1]||'MetOn Fiscal'}</h1></div><div className="top-actions"><ThemeToggle theme={theme} toggle={toggle}/><span className="today">{new Date(now+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'long',year:'numeric'})}</span><button title="Atualizar dados" className="icon-button" onClick={reload}><RefreshCw size={18} className={loading?'rotating':''}/></button><button className="icon-button" title="Notificações" onClick={()=>Page("notifications")}><Bell size={18}/>{unread>0&&<small>{unread>99?"99+":unread}</small>}</button><span className="user-initial">{(session.user.email||'U')[0].toUpperCase()}</span></div></header>
   {error&&<div className="alert error withclose" role="alert"><TriangleAlert size={17}/>{error}<button aria-label="Fechar erro" onClick={()=>X('')}>×</button></div>}
   {notice&&<div className="alert good withclose" role="status">{notice}<button aria-label="Fechar aviso" onClick={()=>N('')}>×</button></div>}
   {chatUnread>0&&page!=='chat'&&<div className="chat-notice" role="status"><button className="secondary" onClick={()=>Page('chat')}><MessageCircle size={17}/> {chatUnread===1?'Nova mensagem no chat':chatUnread+' novas mensagens'}</button></div>}
   {page==='chat'&&approved&&<div className="chat-notice"><button className="secondary" onClick={enableChatSound}><Bell size={16}/> {chatAudio?'Configurar notificações do chat':'Ativar notificações do chat'}</button></div>}
   <div className="content">{page==='notifications'?<div className="panel"><h2>Central de notificações</h2>{role==='admin'&&approved&&<button className="secondary" onClick={enableFeeSound}><Bell size={16}/> {feeAudio?'Reativar som de honorários':'Ativar som de honorários'}</button>}<div className="inline-actions"><button className={notificationTab==='unread'?'primary':'secondary'} onClick={()=>NT('unread')}>Não lidas ({unread})</button><button className={notificationTab==='history'?'primary':'secondary'} onClick={()=>NT('history')}>Histórico ({history.length})</button></div>{notificationTab==='unread'&&activeAlerts.map(t=><div key={t.key} className={'alert '+(t.urgent?'error':'good')}><b>{t.label}</b> — {t.titulo} · {data.companies.find(c=>c.id===t.company_id)?.razao_social||'Escritório'} <button onClick={()=>{markRead(t);Page(t.kind==='fee'?'fees':'tasks')}}>{t.kind==='fee'?'Abrir honorários':'Abrir agenda'}</button><button onClick={()=>markRead(t)}>Marcar como lida</button></div>)}{notificationTab==='unread'&&!activeAlerts.length&&<p>Nenhuma notificação pendente.</p>}{notificationTab==='history'&&history.map(t=><div className="panel" key={t.key}><b>{t.label}</b><p>{t.titulo} · {t.company}</p><small>Lida em {new Date(t.readAt).toLocaleString('pt-BR')}</small></div>)}{notificationTab==='history'&&!history.length&&<p>Nenhuma notificação no histórico.</p>}</div>:<View {...content}/>}</div>{critical.length>0&&dismissed!==scope&&<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true"><header><h3>Alertas prioritários · {critical.length}</h3></header><div className="knowledge">{critical.slice(0,10).map(t=><div className="alert error" key={t.key}><b>{t.label}</b><p>{t.titulo} — {data.companies.find(c=>c.id===t.company_id)?.razao_social||'Escritório'}</p></div>)}<button className="primary" onClick={()=>{DS(scope);Page('notifications')}}>Ver central de notificações</button> <button className="secondary" onClick={()=>DS(scope)}>Fechar aviso</button></div></section></div>}
   <nav className="mobile-dock" aria-label="Atalhos móveis">{[["dashboard","Início",LayoutDashboard],["companies","Empresas",Building2],["tasks","Tarefas",CalendarDays],["chat","Chat",MessageCircle],["more","Mais",Menu]].map(([id,label,Icon])=><button key={id} aria-current={page===id?"page":undefined} onClick={()=>id==="more"?Mobile(true):Page(id)}><Icon size={21}/><span>{label}</span>{id==="chat"&&chatUnread>0&&<small>{chatUnread>99?"99+":chatUnread}</small>}</button>)}</nav><footer className="app-footer">MetOn Fiscal Inteligente · Uso interno</footer>
  </main>
 </div>;
}
