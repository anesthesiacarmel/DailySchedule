// Sends the push notification to every subscribed phone. Run by .github/workflows/notify.yml
import webpush from 'web-push';
const KEY='AIzaSyB3dWr4LEI273mok7j5XdOM3q3bvjBMqFU', PROJECT='daily-schedule-d0eca';
const SITE='https://anesthesiacarmel.github.io/DailySchedule/';
const FS=`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const {TITLE='סידור עבודה יומי',BODY='',URL:LINK=SITE,TAG='day',VAPID_PRIVATE,NOTIFIER_EMAIL,NOTIFIER_PASSWORD}=process.env;
if(!LINK.startsWith(SITE)) throw new Error('link must point to the site');
if(!VAPID_PRIVATE||!NOTIFIER_EMAIL||!NOTIFIER_PASSWORD) throw new Error('missing repository secrets');
const login=await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:NOTIFIER_EMAIL.trim(),password:NOTIFIER_PASSWORD.replace(/[\r\n]+$/,''),returnSecureToken:true})})).json();
if(!login.idToken) throw new Error('notifier sign-in failed: '+JSON.stringify(login.error&&login.error.message));
const H={Authorization:'Bearer '+login.idToken};
const pubDoc=await (await fetch(`${FS}/public/push?key=${KEY}`)).json();
const vapid=pubDoc.fields&&pubDoc.fields.vapid&&pubDoc.fields.vapid.stringValue;
if(!vapid) throw new Error('no public key: create keys on the site first');
webpush.setVapidDetails(SITE,vapid,VAPID_PRIVATE.trim());
const subs=[]; let tok='';
do{ const r=await (await fetch(`${FS}/subs?pageSize=300&key=${KEY}${tok?'&pageToken='+encodeURIComponent(tok):''}`,{headers:H})).json();
  if(r.error) throw new Error('reading subscriptions: '+r.error.status); subs.push(...(r.documents||[])); tok=r.nextPageToken||'' }while(tok);
const payload=JSON.stringify({title:TITLE,body:BODY,url:LINK,tag:TAG});
let ok=0,gone=0,fail=0;
await Promise.all(subs.map(async d=>{
  const f=d.fields||{}, s=k=>f[k]&&f[k].stringValue;
  try{ await webpush.sendNotification({endpoint:s('endpoint'),keys:{p256dh:s('p256dh'),auth:s('auth')}},payload,{TTL:86400,urgency:'high'}); ok++ }
  catch(e){ if(e.statusCode===404||e.statusCode===410){ gone++; await fetch(`https://firestore.googleapis.com/v1/${d.name}?key=${KEY}`,{method:'DELETE',headers:H}) } else { fail++; console.log('failed',e.statusCode||'',String(e.body||e.message).slice(0,200)) } }
}));
console.log(`subscribed phones: ${subs.length}, sent: ${ok}, expired removed: ${gone}, failed: ${fail}`);
