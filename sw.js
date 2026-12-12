// Service worker: a versão da web é sempre a mais nova; o cache só serve
// como reserva quando não há conexão. Dados do Supabase nunca são guardados.
const CACHE='central-projetos-v1';
const SHELL=['/','/index.html','/supabase-shim.js','/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png'];

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return; // Supabase, CDN e anexos seguem direto pela rede
  if(url.pathname.startsWith('/_blob/'))return;
  e.respondWith(
    fetch(req).then(res=>{
      if(res.ok){const copia=res.clone();caches.open(CACHE).then(c=>c.put(req,copia))}
      return res;
    }).catch(()=>caches.match(req).then(r=>r||caches.match('/index.html')))
  );
});

/* avisos push (inatividade): toca no celular/computador mesmo com o app fechado */
self.addEventListener('push',e=>{
  let d={title:'Projects Holding',body:'Você tem uma nova notificação.',url:'/'};
  try{d={...d,...e.data.json()}}catch(x){}
  e.waitUntil(self.registration.showNotification(d.title,{body:d.body,icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',data:{url:d.url}}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(lista=>{
    const url=(e.notification.data&&e.notification.data.url)||'/';
    const aberta=lista.find(c=>'focus' in c);
    return aberta?aberta.focus():clients.openWindow(url);
  }));
});
