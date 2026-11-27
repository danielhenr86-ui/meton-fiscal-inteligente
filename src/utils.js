export const regimeNome={MEI:'MEI/SIMEI',SN:'Simples Nacional',LP:'Lucro Presumido',LR:'Lucro Real'};
export const statusNome={pendente:'Pendente',em_andamento:'Em andamento',em_revisao:'Em revisão',concluida:'Concluída',cancelada:'Cancelada',em_analise:'Em análise',aberto:'Aberto',ok:'Regular',divergencia:'Divergência',nao_aplicavel:'Não aplicável'};
export const cnpjDigits=v=>String(v||'').replace(/\D/g,'');
export function cnpjValido(value){const c=cnpjDigits(value);if(c.length!==14||/^(\d)\1{13}$/.test(c))return false;const digit=(len)=>{let w=len===12?5:6,s=0;for(let i=0;i<len;i++){s+=Number(c[i])*w;w=w===2?9:w-1}const r=s%11;return r<2?0:11-r};return digit(12)===Number(c[12])&&digit(13)===Number(c[13]);}
export function fmtCnpj(v){const c=cnpjDigits(v);return c.length===14?c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5'):v}
export function dateBR(v){if(!v)return 'Sem data';const s=String(v).slice(0,10);const parts=s.split('-');return parts.length===3?parts[2]+'/'+parts[1]+'/'+parts[0]:s}
export function dateISO(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
export function daysUntil(date){if(!date)return null;const now=new Date(dateISO()+'T12:00:00'),d=new Date(date+'T12:00:00');return Math.round((d-now)/86400000)}
export function escapeCSV(v){const s=String(v??'');return '"'+s.replace(/"/g,'""')+'"'}
export function exportCSV(name,rows){const csv='\uFEFF'+rows.map(a=>a.map(escapeCSV).join(';')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),500);}
