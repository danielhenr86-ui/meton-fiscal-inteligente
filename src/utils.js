export const regimeNome={MEI:'MEI/SIMEI',SN:'Simples Nacional',LP:'Lucro Presumido',LR:'Lucro Real'};
// Bloco 9: terminologia limpa. Só rótulo de exibição — os valores gravados
// no banco não mudam. statusLabel nunca devolve o código cru com sublinhado.
export const statusNome={
 pendente:'Pendente',em_andamento:'Em andamento',em_revisao:'Em revisão',
 concluida:'Concluída',concluido:'Concluído',cancelada:'Cancelada',cancelado:'Cancelado',
 em_analise:'Em análise',aberto:'Aberto',aberta:'Aberta',aguardando:'Aguardando',
 ok:'Regular',divergencia:'Divergência',nao_aplicavel:'Não aplicável',
 ativa:'Ativa',suspensa:'Suspensa',inativa:'Inativa',ativo:'Ativo',inativo:'Inativo',
 rascunho:'Rascunho',verificada:'Verificada',nao_verificada:'Não verificada',
 positiva:'Positiva',positiva_com_efeitos:'Positiva com efeitos de negativa',
 negativa:'Negativa',vencida:'Vencida',a_vencer:'A vencer',valida:'Válida',
 paga:'Paga',pago:'Pago',parcial:'Parcial',recebida:'Recebida',recebido:'Recebido',
 dispensado:'Dispensado',realizado:'Realizado',realizada:'Realizada',
 alta:'Alta',normal:'Normal',baixa:'Baixa',media:'Média',critica:'Crítica',
 baixo:'Baixo',medio:'Médio',alto:'Alto',
 pendente_revisao:'Pendente de revisão',pendente_dados:'Pendente de dados',
 tarefa_gerada:'Tarefa gerada',aplicavel:'Aplicável',regra_nao_verificada:'Regra não verificada',
 admin:'Administrador',analista:'Analista',revisor:'Revisor',
 fiscal:'Fiscal',contabil:'Contábil',pessoal:'Pessoal',societario:'Societário',tributario:'Tributário',
 socio:'Sócio',administrador:'Administrador',representante:'Representante legal',procurador:'Procurador'
};
export function statusLabel(value){
 if(value===null||value===undefined||value==='')return '—';
 const key=String(value);
 if(statusNome[key])return statusNome[key];
 const text=key.replace(/_/g,' ').trim();
 return text?text[0].toUpperCase()+text.slice(1):'—';
}
export const cnpjDigits=v=>String(v||'').replace(/\D/g,'');
export function cnpjValido(value){const c=cnpjDigits(value);if(c.length!==14||/^(\d)\1{13}$/.test(c))return false;const digit=(len)=>{let w=len===12?5:6,s=0;for(let i=0;i<len;i++){s+=Number(c[i])*w;w=w===2?9:w-1}const r=s%11;return r<2?0:11-r};return digit(12)===Number(c[12])&&digit(13)===Number(c[13]);}
export function fmtCnpj(v){const c=cnpjDigits(v);return c.length===14?c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5'):v}
export function dateBR(v){if(!v)return 'Sem data';const s=String(v).slice(0,10);const parts=s.split('-');return parts.length===3?parts[2]+'/'+parts[1]+'/'+parts[0]:s}
export function dateISO(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
export function daysUntil(date){if(!date)return null;const now=new Date(dateISO()+'T12:00:00'),d=new Date(date+'T12:00:00');return Math.round((d-now)/86400000)}
export function escapeCSV(v){const s=String(v??'');return '"'+s.replace(/"/g,'""')+'"'}
export function exportCSV(name,rows){const stamp=new Date();const p=n=>String(n).padStart(2,'0');const issued='Documento emitido em '+p(stamp.getDate())+'/'+p(stamp.getMonth()+1)+'/'+stamp.getFullYear()+' às '+p(stamp.getHours())+':'+p(stamp.getMinutes());const csv='\uFEFF'+[[issued],...rows].map(a=>a.map(escapeCSV).join(';')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),500);}
