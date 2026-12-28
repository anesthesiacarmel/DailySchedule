/* push notifications for the daily schedule */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
/* personal line: the phone itself reads the published day and finds the name chosen on this phone (never sent anywhere) */
const DAYS='https://firestore.googleapis.com/v1/projects/daily-schedule-d0eca/databases/(default)/documents/days/';
const KEY='AIzaSyB3dWr4LEI273mok7j5XdOM3q3bvjBMqFU';
const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
async function cget(k){try{const c=await caches.open('sidur-me'),r=await c.match(new Request(self.registration.scope+k));return r?await r.json():null}catch(_){return null}}
async function cput(k,v){try{const c=await caches.open('sidur-me');await c.put(new Request(self.registration.scope+k),new Response(JSON.stringify(v)))}catch(_){}}
function places(doc,iso,n){const R=doc.raw||{},[y,m,d]=iso.split('-').map(Number);
 const di=(R.dates||[]).findIndex(t=>t[0]===y&&t[1]===m&&t[2]===d);if(di<0)return null;const a=[];
 for(const row of R.rows||[]){const ps=row.p&&row.p[di]||[];for(const p of ps){if(clean(p.n)!==n)continue;
  const L=clean(row.l).replace(/^[.\s]+|[.\s]+$/g,''),c=(String(p.c||'').match(/^\s*(\d+)(?=\s|$)/)||[])[1];
  a.push(c&&!row.s?'חדר '+c+' · '+L:L)}}
 for(const e of (doc.cal&&doc.cal.events)||[])if(e.d===iso&&!e.x&&(e.n||[]).some(x=>clean(x).replace(/'/g,'׳')===n))a.push('לימודים · '+e.p);
 return [...new Set(a)].join(' · ')}
async function personal(d){
 const iso=d.tag;if(!/^\d{4}-\d\d-\d\d$/.test(iso||''))return d.body||'';
 const me=await cget('__me');const n=me&&clean(me.n);if(!n)return d.body||'';
 const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),7000);
 try{const r=await fetch(DAYS+iso+'?key='+KEY,{cache:'no-store',signal:ctl.signal});if(!r.ok)return d.body||'';
  const f=await r.json(),doc=JSON.parse(f.fields.data.stringValue),now=doc.me?(doc.me[n]||''):places(doc,iso,n);if(now==null)return d.body||'';
  const last=await cget('__last')||{};let was=last[iso];last[iso]=now;await cput('__last',last);
  if(doc.chg)was=Object.prototype.hasOwnProperty.call(doc.chg,n)?doc.chg[n]:now;
  if(was!=null&&was!==now)return {title:'🔄 השיבוץ שלך השתנה',body:n+': '+(was||'לא משובץ/ת')+' ← '+(now||'לא משובץ/ת')+'\n'+(d.body||'')};
  return (d.body||'')+'\n📍 '+n+': '+(now||'לא משובץ/ת בסידור')}
 catch(_){return d.body||''}finally{clearTimeout(tm)}}
self.addEventListener('push',e=>{
  let d={};
  try{d=e.data?e.data.json():{}}catch(_){d={body:e.data?e.data.text():''}}
  const url=new URL(d.url||'./',self.registration.scope).href;
  e.waitUntil(personal(d).then(x=>self.registration.showNotification((x&&x.title)||d.title||'סידור עבודה יומי',{
    body:typeof x==='string'?x:x.body,icon:'icon-192.png',badge:'badge-96.png',lang:'he',dir:'rtl',tag:'sidur-'+(d.tag||'day'),renotify:true,data:{url}
  })));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=(e.notification.data&&e.notification.data.url)||self.registration.scope;
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(ws=>{
    for(const w of ws){ if(w.url.startsWith(self.registration.scope)&&'focus' in w){ return w.focus().then(c=>c&&c.navigate?c.navigate(url):c).catch(()=>self.clients.openWindow(url)) } }
    return self.clients.openWindow(url);
  }));
});
