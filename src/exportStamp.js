// Bloco C — data e hora de emissão em todo documento exportado.
// Formato único: dd/mm/aaaa às hh:mm (horário local do navegador).
export function exportStamp(date=new Date()){
 const d=date instanceof Date?date:new Date(date);
 if(Number.isNaN(d.getTime()))return '';
 const p=n=>String(n).padStart(2,'0');
 return p(d.getDate())+'/'+p(d.getMonth()+1)+'/'+d.getFullYear()+' às '+p(d.getHours())+':'+p(d.getMinutes());
}
export const issuedLine=(date=new Date())=>'Documento emitido em '+exportStamp(date);
