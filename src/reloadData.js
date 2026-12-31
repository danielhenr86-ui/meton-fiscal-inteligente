// Recarga central: entidade que falha numa recarga NÃO apaga os dados bons
// já exibidos. Preserva as linhas da última carga boa daquela entidade e
// sinaliza em `preserved` para o aviso na tela. Tabela opcional inexistente
// (migration ainda não aplicada) continua vazia e listada em missingTables,
// sem preservar dado velho de tabela que sumiu. Troca de escritório limpa o
// estado antes (previous vazio), então não há mistura entre organizações.
export function mergeReloadResults({initialData,previous,results,optionalEntities}){
 const next={...initialData};
 const failures=[],preserved=[],cut=[],missingTables=[];
 const optional=new Set(optionalEntities||[]);
 for(const [t,rows,e,wasCut] of results||[]){
  const missing=!!e&&optional.has(t)&&(e.code==='42P01'||e.code==='PGRST205'||/does not exist|Could not find the table/.test(e.message||''));
  if(missing){
   next[t]=[];
   missingTables.push(t);
   continue;
  }
  if(e){
   const kept=(previous&&Array.isArray(previous[t]))?previous[t]:[];
   next[t]=kept;
   if(kept.length)preserved.push(t);
   failures.push(t+': '+(e.message||'erro'));
   continue;
  }
  next[t]=rows||[];
  if(wasCut)cut.push(t);
 }
 next.__missingTables=missingTables;
 return {next,failures,preserved,cut,missingTables};
}
export function reloadFailureMessage(failures,preserved){
 if(!failures||!failures.length)return '';
 const base='Alguns módulos não foram atualizados: '+failures.join(' | ');
 if(preserved&&preserved.length){
  return base+'. Exibindo os dados da última carga boa de: '+preserved.join(', ')+'.';
 }
 return base+'.';
}
