// Bloco C — relógio e previsão de temperatura no topo (Anápolis-GO).
// Fonte pública sem chave: Open-Meteo. Sem pedir localização do usuário;
// offline ou erro degrada em silêncio (só o relógio aparece).
export const WEATHER_PLACE={nome:'Anápolis-GO',latitude:-16.3281,longitude:-48.9534};
export const weatherUrl=(place=WEATHER_PLACE)=>
 'https://api.open-meteo.com/v1/forecast?latitude='+place.latitude+'&longitude='+place.longitude+
 '&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=America%2FSao_Paulo&forecast_days=1';

// Códigos WMO do Open-Meteo -> símbolo e rótulo.
export function weatherSymbol(code){
 if(code===0)return {icon:'sun',label:'Céu limpo'};
 if([1,2].includes(code))return {icon:'cloud-sun',label:'Parcialmente nublado'};
 if(code===3)return {icon:'cloud',label:'Nublado'};
 if([45,48].includes(code))return {icon:'cloud-fog',label:'Neblina'};
 if([51,53,55,56,57].includes(code))return {icon:'cloud-drizzle',label:'Garoa'};
 if([61,63,65,66,67,80,81,82].includes(code))return {icon:'cloud-rain',label:'Chuva'};
 if([71,73,75,77,85,86].includes(code))return {icon:'cloud-snow',label:'Neve'};
 if([95,96,99].includes(code))return {icon:'cloud-lightning',label:'Tempestade'};
 return {icon:'cloud',label:'Tempo'};
}
export function parseWeather(json){
 const current=json?.current,daily=json?.daily;
 if(!current||typeof current.temperature_2m!=='number')return null;
 const {icon,label}=weatherSymbol(current.weather_code);
 const max=daily?.temperature_2m_max?.[0],min=daily?.temperature_2m_min?.[0];
 return {temp:Math.round(current.temperature_2m),icon,label,
  max:typeof max==='number'?Math.round(max):null,
  min:typeof min==='number'?Math.round(min):null};
}
export async function fetchWeather(fetchImpl=fetch){
 try{
  const r=await fetchImpl(weatherUrl(),{signal:AbortSignal.timeout?AbortSignal.timeout(8000):undefined});
  if(!r.ok)return null;
  return parseWeather(await r.json());
 }catch{return null;}
}
export const clockLabel=(date=new Date())=>
 String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0');
