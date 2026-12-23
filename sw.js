/* push notifications for the daily schedule */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{
  let d={};
  try{d=e.data?e.data.json():{}}catch(_){d={body:e.data?e.data.text():''}}
  const url=new URL(d.url||'./',self.registration.scope).href;
  e.waitUntil(self.registration.showNotification(d.title||'סידור עבודה יומי',{
    body:d.body||'',icon:'icon-192.png',badge:'badge-96.png',lang:'he',dir:'rtl',tag:'sidur-'+(d.tag||'day'),renotify:true,data:{url}
  }));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=(e.notification.data&&e.notification.data.url)||self.registration.scope;
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(ws=>{
    for(const w of ws){ if(w.url.startsWith(self.registration.scope)&&'focus' in w){ return w.focus().then(c=>c&&c.navigate?c.navigate(url):c).catch(()=>self.clients.openWindow(url)) } }
    return self.clients.openWindow(url);
  }));
});
