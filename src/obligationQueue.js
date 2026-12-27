// Fila do Motor de obrigações: métricas, calendário e contadores refletem
// sempre a competência inteira; o filtro só recorta a lista exibida.
// 'excecoes' é filtro especial (não é um status gravado): tratá-lo como
// status zerava fila, métricas e calendário (bug de 27/12/2026).
export const EXCEPTION_STATUSES=['regra_nao_verificada','pendente_dados','pendente_revisao'];
export function competenceAssessments(assessments,competencia){
 return (assessments||[])
  .filter(a=>String(a.competencia||'').slice(0,7)===String(competencia||'').slice(0,7))
  .sort((a,b)=>(a.competencia||'').localeCompare(b.competencia||'')||(a.status||'').localeCompare(b.status||''));
}
export function exceptionAssessments(rows){
 return (rows||[]).filter(a=>EXCEPTION_STATUSES.includes(a.status));
}
export function visibleAssessments(rows,filter){
 if(!filter)return rows||[];
 if(filter==='excecoes')return exceptionAssessments(rows);
 return (rows||[]).filter(a=>a.status===filter);
}
