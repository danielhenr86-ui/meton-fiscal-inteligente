const CACHE_NAME='meton-shell-v3';
const OFFLINE_URL='/';
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE_NAME);
 const response=await fetch(OFFLINE_URL,{cache:'reload'});
 if(!response.ok)throw new Error('Não foi possível armazenar o shell da aplicação');
 await cache.put(OFFLINE_URL,response.clone());
 const markup=await response.text();
 const assets=[...markup.matchAll(/(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)]
  .map(match=>new URL(match[1],self.location.origin).href)
  .filter(url=>new URL(url).origin===self.location.origin);
 await cache.addAll(['/manifest.webmanifest','/icon.svg',...assets]);
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(key=>key.startsWith('meton-shell-')&&key!==CACHE_NAME).map(key=>caches.delete(key)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const request=event.request;
 const url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin)return;
 if(request.mode==='navigate'){
  event.respondWith((async()=>{
   try{
    const fresh=await fetch(request);
    const cache=await caches.open(CACHE_NAME);
    await cache.put(OFFLINE_URL,fresh.clone());
    return fresh;
   }catch{
    const cached=await caches.match(OFFLINE_URL);
    return cached||new Response('<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>MetOn Fiscal — offline</title><body style="font-family:system-ui;padding:24px"><h1>Sem conexão</h1><p>O aplicativo foi aberto sem internet. Entre novamente quando a conexão for restabelecida. Dados e autenticação exigem conexão.</p><button onclick="location.reload()">Tentar novamente</button></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8'}});
   }
  })());
  return;
 }
 if(/\.(?:js|css|svg|webmanifest)$/.test(url.pathname)){
  event.respondWith((async()=>{
   const cache=await caches.open(CACHE_NAME);
   const cached=await cache.match(request);
   if(cached)return cached;
   try{
    const fresh=await fetch(request);
    if(fresh.ok)await cache.put(request,fresh.clone());
    return fresh;
   }catch{return new Response('',{status:503,statusText:'Offline'});}
  })());
 }
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
  const client=list.find(item=>new URL(item.url).origin===self.location.origin);
  return client?client.focus():self.clients.openWindow('/');
 }));
});
