import w from '../../server/share-worker.js';   // fake keys below are for this test only
const store=new Map(); let writes=0;
const KV={ put:async(k,v)=>{writes++; store.set(k,typeof v==='string'?v:String(v))}, delete:async k=>store.delete(k), get:async(k,o)=>{const v=store.get(k); if(v===undefined) return null; return o&&o.type==='json'?JSON.parse(v):v}, list:async({prefix})=>({keys:[...store.keys()].filter(k=>k.startsWith(prefix||'')).map(name=>({name})), list_complete:true}) };
store.set('meta:vkbefore', String(Date.parse('2026-12-11')));
const env={RESULTS:KV, ADMIN_KEY:'adm', GOOGLE_CLIENT_SECRET:'gsec', GEMINI_KEYS:'kA'}; const ctx={waitUntil:()=>{}};
const AUD='296950846848-dhb3a0u3jifr2oag4n2obj69tugg6kkj.apps.googleusercontent.com';
globalThis.fetch=async(u,o)=>{ u=String(u);
  if(u.includes('oauth2.googleapis.com/token')){ const p=new URLSearchParams(o.body.toString()); if(p.get('client_secret')!=='gsec') return Response.json({error:'bad'},{status:401});
    if(p.get('grant_type')==='refresh_token') return p.get('refresh_token')==='rt-bad'?Response.json({error:'invalid_grant'},{status:400}):Response.json({access_token:'at-ref',expires_in:3600});
    const code=p.get('code'); if(!code.startsWith('code-')) return Response.json({error:'invalid_grant'},{status:400}); const em=code.slice(5);
    const aud=em.startsWith('evil')?'other':AUD;
    return Response.json({id_token:'h.'+Buffer.from(JSON.stringify({aud,email:em,email_verified:true,name:'Ramesh जी'})).toString('base64url')+'.s',access_token:'at-'+em,expires_in:3600,refresh_token:'rt-'+em}); }
  if(u.includes('generativelanguage')) return Response.json({ok:1});
  return new Response('{}'); };
const O={Origin:'https://omr-checker-bzj.pages.dev'};
const call=async(path,body)=>{ const r=await w.fetch(new Request('https://x'+path, body===undefined?{headers:O}:{method:'POST',body:JSON.stringify(body),headers:O}),env,ctx); return [r.status, await r.json().catch(()=>null)]; };
const ok=(c,m)=>{ console.log((c?'ok  ':'FAIL ')+m); if(!c) process.exitCode=1; };
let s,j;
// coaching
[s,j]=await call('/coach/save?k=adm',{name:'Sharma Coaching'}); const cid=j.id; ok(s===200&&cid,'create coaching');
[s,j]=await call('/coach/save?k=no',{name:'x'}); ok(s===403,'coach needs password');
[s,j]=await call('/coach/design?k=adm',{cid,name:'Sharma 50',blocks:'10+10+10+10+10',opts:4}); ok(j.designs.length===1,'coach design add');
[s,j]=await call('/coach/design?k=adm',{cid,name:'Sharma 100',blocks:'25+25+25+25',opts:4}); ok(j.designs.length===2,'second design');
[s,j]=await call('/designs?id=ph1'); ok(j.designs.length===0&&j.managed,'phone not in coaching gets none');
[s,j]=await call('/coach/phone?k=adm',{cid,pid:'ph1'}); ok(j.phones.includes('ph1'),'link phone');
[s,j]=await call('/designs?id=ph1'); ok(j.designs.length===2&&j.coach==='Sharma Coaching'&&j.designs[0].coach===1,'phone gets coaching designs');
await call('/designs/give?k=adm',{id:'ph1',name:'Own',blocks:'30+30',opts:4});
[s,j]=await call('/designs?id=ph1'); ok(j.designs.length===3&&j.designs[0].blocks.join('+')==='30+30','given + coaching designs');
[s,j]=await call('/designs/mine',{id:'ph1',name:'Teacher made',blocks:[20,20,10],opts:5}); ok(j.shared,'teacher design shared with coaching');
[s,j]=await call('/designs?id=ph2'); ok(j.designs.length===0,'other phone not affected');
[s,j]=await call('/designs/mine',{id:'ph2',name:'x',blocks:[20,20],opts:4}); ok(j.shared===false,'phone without coaching: not shared');
[s,j]=await call('/coach/design?k=adm',{cid,blocks:'25+25+25+25',opts:4,del:1}); [s,j]=await call('/designs?id=ph1'); ok(j.designs.length===3,'design removed from coaching');
// licence: not VK, then coaching marked VK
[s,j]=await call('/lic?id=ph1'); ok(j.kind==='none'&&!j.active&&j.coach.name==='Sharma Coaching','lic shows coaching');
await call('/coach/save?k=adm',{id:cid,name:'Sharma Coaching',vk:true});
[s,j]=await call('/lic?id=ph1'); ok(j.kind==='vk'&&j.active,'coaching marked free -> phone free');
// block
await call('/pro/block?k=adm',{id:'ph1',block:true}); [s,j]=await call('/lic?id=ph1'); ok(j.blocked&&!j.active,'blocked');
[s,j]=await call('/pro?k=adm'); ok(j.blocked.includes('ph1'),'admin sees blocked');
await call('/pro/block?k=adm',{id:'ph1',block:false}); [s,j]=await call('/lic?id=ph1'); ok(!j.blocked&&j.active,'unblocked');
// ads
[s,j]=await call('/ads?k=adm',{link:'javascript:alert(1)'}); ok(s===400,'bad ad link refused');
[s,j]=await call('/ads?k=adm',{link:'https://example.com/smart?x=1',free:0,per:5,sec:30}); ok(j.per===5,'ads saved');
[s,j]=await call('/lic?id=zz9'); ok(j.ads&&j.ads.link==='https://example.com/smart?x=1','phone gets ad settings');
// login
[s,j]=await call('/acct/login',{id:'ph9',code:'code-evil@x.com'}); ok(s===400,'wrong audience refused');
[s,j]=await call('/acct/login',{id:'ph9',code:'nope'}); ok(s===400,'bad code refused');
// paid licence on ph9 then login
store.set('lic:ph9', JSON.stringify({kind:'paid',plan:'m',until:Date.now()+20*864e5,pays:['pay_A1'],moves:0}));
[s,j]=await call('/acct/login',{id:'ph9',code:'code-ram@gmail.com'}); const sess=j.sess; ok(s===200&&j.email==='ram@gmail.com'&&j.name==='Ramesh जी'&&j.token&&j.lic.active,'login ok, utf-8 name');
let a=JSON.parse(store.get('acct:ram@gmail.com')); ok(a.lic==='ph9'&&a.rt==='rt-ram@gmail.com'&&!JSON.stringify(a).includes(sess),'account holds Pro phone, refresh token, not the raw session');
[s,j]=await call('/acct/token',{id:'ph9',email:'ram@gmail.com',sess}); ok(j.token==='at-ref','fresh token');
[s,j]=await call('/acct/token',{id:'ph9',email:'ram@gmail.com',sess:'wrong'}); ok(s===401&&j.relogin,'wrong session refused');
// reinstall: new phone id, login again -> Pro moves
[s,j]=await call('/acct/login',{id:'ph10',code:'code-ram@gmail.com'}); ok(j.lic.kind==='paid'&&j.lic.active,'Pro follows the Gmail to new phone');
[s,j]=await call('/lic?id=ph9'); ok(!j.active,'old phone lost Pro');
ok(store.get('paid:pay_A1')==='ph10','payment id now points to new phone');
// immediately back to the old phone: no second move within a day
[s,j]=await call('/acct/login',{id:'ph9',code:'code-ram@gmail.com'}); ok(!j.lic.active,'second move in a day refused');
// coaching by email
[s,j]=await call('/coach/save?k=adm',{name:'Gupta Classes'}); const g=j.id;
[s,j]=await call('/coach/email?k=adm',{cid:g,email:'Ram@Gmail.com'}); ok(j.emails.includes('ram@gmail.com')&&j.phones.includes('ph10'),'email added -> account phones join');
[s,j]=await call('/acct/login',{id:'ph11',code:'code-ram@gmail.com'}); [s,j]=await call('/designs?id=ph11'); ok(j.coach==='Gupta Classes','new phone of that Gmail joins coaching');
[s,j]=await call('/acct/all?k=adm'); ok(j.accts.length===1&&j.accts[0].pids.length===3&&!JSON.stringify(j).includes('rt-'),'admin account list, no tokens shown');
// logout
const s11=(await call('/acct/login',{id:'ph11',code:'code-ram@gmail.com'}))[1].sess;
[s,j]=await call('/acct/logout',{id:'ph11',email:'ram@gmail.com',sess:s11}); ok(j.ok&&!store.get('ac:ph11'),'logout');
// usage: one write, none when unchanged
writes=0; await call('/usage',{id:'u1',days:{'2026-12-14':5},dev:{model:'M'},coaching:'X',tests:1,v:'1'}); const w1=writes;
writes=0; await call('/usage',{id:'u1',days:{},dev:{model:'M'},coaching:'X',tests:1,v:'1'}); ok(w1===1&&writes===0,'usage: 1 write, then 0 when unchanged ('+w1+','+writes+')');
store.set('use:u1:2026-12-10','7'); store.set('use:u1:2026-12-14','3');
[s,j]=await call('/usage?k=adm'); const u1=j.phones.find(p=>p.id==='u1'); ok(u1.total===12&&j.days['2026-12-14']===5&&j.days['2026-12-10']===7&&!u1.days,'usage totals merge old and new');
// coach delete
[s,j]=await call('/coach/del?k=adm',{id:cid}); ok(!store.get('pc:ph1')&&!store.get('coach:'+cid),'coaching deleted with links');
// login when not set up
delete env.GOOGLE_CLIENT_SECRET; [s,j]=await call('/acct/login',{id:'ph1',code:'code-a@b.com'}); ok(s===503,'login off without secret');
