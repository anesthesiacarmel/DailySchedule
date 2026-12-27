// Sends push notifications to every subscribed phone. Run by .github/workflows/notify.yml:
// - started from the site when a schedule is published (inputs: title, body, url, tag, id), or
// - every few minutes as a backup: sends for any day published with "התראה לצוות" whose
//   notification has not gone out yet (the browser could not start the run, e.g. a blocked network).
// - also every few minutes: a staff message or vacation request to the admins ("הודעה למנהל" / "בקשת חופשה") gets a push on the admins' own phones only
//   (the devices listed in config/adminsubs). The message itself stays encrypted; the push only says one arrived.
// What was already sent is kept in sent.json on the notify-state branch, so nothing goes out twice.
import webpush from 'web-push';
const KEY='AIzaSyB3dWr4LEI273mok7j5XdOM3q3bvjBMqFU', PROJECT='daily-schedule-d0eca';
const SITE='https://anesthesiacarmel.github.io/DailySchedule/';
const FS=`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const {TITLE='',BODY='',URL:LINK='',TAG='',ID='',ONLY='',GH_TOKEN,REPO,VAPID_PRIVATE,NOTIFIER_EMAIL,NOTIFIER_PASSWORD}=process.env;
const NAME='סידור עבודה יומי', STALE=24*3600e3;

// ---- what was already sent (a small file on its own branch) ----
const GH=`https://api.github.com/repos/${REPO}`, GHH={Authorization:'Bearer '+GH_TOKEN,Accept:'application/vnd.github+json','User-Agent':'notify'};
const BR='notify-state', FILE='sent.json';
async function readState(){
  const r=await fetch(`${GH}/contents/${FILE}?ref=${BR}`,{headers:GHH});
  if(r.status===404) return {sha:null,sent:[]};
  if(!r.ok) throw new Error('reading state: HTTP '+r.status);
  const j=await r.json(); return {sha:j.sha,sent:JSON.parse(Buffer.from(j.content,'base64').toString()).sent||[]};
}
async function writeState(st){
  if(!(await fetch(`${GH}/git/ref/heads/${BR}`,{headers:GHH})).ok){
    const main=await (await fetch(`${GH}/git/ref/heads/main`,{headers:GHH})).json();
    const c=await fetch(`${GH}/git/refs`,{method:'POST',headers:GHH,body:JSON.stringify({ref:'refs/heads/'+BR,sha:main.object.sha})});
    if(!c.ok&&c.status!==422) throw new Error('creating state branch: HTTP '+c.status);
  }
  const body={message:'Record sent notifications',branch:BR,content:Buffer.from(JSON.stringify({sent:st.sent.slice(-300)},null,1)).toString('base64')};
  if(st.sha) body.sha=st.sha;
  const r=await fetch(`${GH}/contents/${FILE}`,{method:'PUT',headers:GHH,body:JSON.stringify(body)});
  if(!r.ok) throw new Error('saving state: HTTP '+r.status+' '+(await r.text()).slice(0,200));
}

// ---- what is waiting to be sent ----
const jobs=[];
if(BODY){
  if(!LINK.startsWith(SITE)) throw new Error('link must point to the site');
  jobs.push({id:ID,title:TITLE||NAME,body:BODY,url:LINK,tag:TAG||'day'});
}else{
  let tok='';
  do{ const r=await (await fetch(`${FS}/days?pageSize=300&mask.fieldPaths=nt&mask.fieldPaths=nb&key=${KEY}${tok?'&pageToken='+encodeURIComponent(tok):''}`)).json();
    if(r.error) throw new Error('reading days: '+r.error.status);
    for(const d of r.documents||[]){ const f=d.fields||{}, nt=+(f.nt&&f.nt.integerValue||0), nb=f.nb&&f.nb.stringValue, iso=d.name.split('/').pop();
      if(nt&&nb&&Date.now()-nt<STALE) jobs.push({id:iso+':'+nt,title:NAME,body:nb,url:SITE+'#'+iso,tag:iso}) }
    tok=r.nextPageToken||'' }while(tok);
}
if(!VAPID_PRIVATE||!NOTIFIER_EMAIL||!NOTIFIER_PASSWORD) throw new Error('missing repository secrets');
const login=await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:NOTIFIER_EMAIL.trim(),password:NOTIFIER_PASSWORD.replace(/[\r\n]+$/,''),returnSecureToken:true})})).json();
if(!login.idToken) throw new Error('notifier sign-in failed: '+JSON.stringify(login.error&&login.error.message));
const H={Authorization:'Bearer '+login.idToken};
if(!BODY){
  try{
    const a=await (await fetch(`${FS}/config/adminsubs?key=${KEY}`,{headers:H})).json();
    const to=a.fields&&a.fields.ids&&a.fields.ids.stringValue?JSON.parse(a.fields.ids.stringValue):[];
    let tok='';
    do{ const r=await (await fetch(`${FS}/reports?pageSize=300&mask.fieldPaths=at&mask.fieldPaths=v&mask.fieldPaths=done&mask.fieldPaths=st&mask.fieldPaths=dev&key=${KEY}${tok?'&pageToken='+encodeURIComponent(tok):''}`,{headers:H})).json();
      if(r.error) throw new Error(r.error.status);
      for(const d of r.documents||[]){ const at=+(d.fields&&d.fields.at&&d.fields.at.integerValue||0), id=d.name.split('/').pop(); const vac=d.fields&&d.fields.v&&d.fields.v.integerValue==='2';
        const done=+(d.fields&&d.fields.done&&d.fields.done.integerValue||0), dev=d.fields&&d.fields.dev&&d.fields.dev.stringValue;
        // the answer to a vacation request goes to the employee's own phone (the request carried its device code)
        if(vac&&dev&&done&&Date.now()-done<STALE) jobs.push({id:'d:'+id,title:NAME,body:'🏖️ התקבלה תשובה לבקשת החופשה שלך',url:SITE,tag:'vac-'+id,to:[dev]});
        if(at&&Date.now()-at<STALE&&to.length) jobs.push({id:'r:'+id,title:NAME,body:vac?'🏖️ התקבלה בקשת חופשה חדשה':d.fields&&d.fields.v&&d.fields.v.integerValue==='3'?'💡 התקבל משוב חדש מהצוות':'✉️ התקבלה הודעה חדשה מהצוות',url:SITE,tag:'msg-'+id,to}) }
      tok=r.nextPageToken||'' }while(tok);
  }catch(e){ console.log('staff messages not checked:',e.message) }
}
const st=await readState();
const todo=jobs.filter(j=>!j.id||!st.sent.includes(j.id));
if(!todo.length){ console.log('nothing to send'); process.exit(0) }

// ---- send ----
const pubDoc=await (await fetch(`${FS}/public/push?key=${KEY}`)).json();
const vapid=pubDoc.fields&&pubDoc.fields.vapid&&pubDoc.fields.vapid.stringValue;
if(!vapid) throw new Error('no public key: create keys on the site first');
webpush.setVapidDetails(SITE,vapid,VAPID_PRIVATE.trim());
const subs=[]; let tok='';
do{ const r=await (await fetch(`${FS}/subs?pageSize=300&key=${KEY}${tok?'&pageToken='+encodeURIComponent(tok):''}`,{headers:H})).json();
  if(r.error) throw new Error('reading subscriptions: '+r.error.status); subs.push(...(r.documents||[])); tok=r.nextPageToken||'' }while(tok);
if(ONLY){ const k=subs.length; subs.splice(0,subs.length,...subs.filter(d=>d.name.endsWith('/'+ONLY))); console.log(`only this phone: ${subs.length?'found':'NOT FOUND'} (of ${k})`) }
const dead=new Set();
for(const j of todo){
  const payload=JSON.stringify({title:j.title,body:j.body,url:j.url,tag:j.tag});
  let ok=0,fail=0;
  await Promise.all(subs.filter(d=>!dead.has(d.name)&&(!j.to||j.to.includes(d.name.split('/').pop()))).map(async d=>{
    const f=d.fields||{}, s=k=>f[k]&&f[k].stringValue;
    try{ await webpush.sendNotification({endpoint:s('endpoint'),keys:{p256dh:s('p256dh'),auth:s('auth')}},payload,{TTL:86400,urgency:'high'}); ok++ }
    catch(e){ if(e.statusCode===404||e.statusCode===410){ dead.add(d.name); await fetch(`https://firestore.googleapis.com/v1/${d.name}?key=${KEY}`,{method:'DELETE',headers:H}) } else { fail++; console.log('failed',e.statusCode||'',String(e.body||e.message).slice(0,200)) } }
  }));
  console.log(`${j.id||'test'}: "${j.body}" subscribed phones: ${subs.length}, sent: ${ok}, expired removed: ${dead.size}, failed: ${fail}`);
  if(j.id) st.sent.push(j.id);
}
if(todo.some(j=>j.id)) await writeState(st);
