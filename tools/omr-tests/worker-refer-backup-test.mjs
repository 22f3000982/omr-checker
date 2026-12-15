import w from '../../server/share-worker.js';   // fake keys below are for this test only
const store=new Map(); let writes=0;
const KV={ put:async(k,v)=>{writes++; store.set(k,String(v))}, delete:async k=>store.delete(k), get:async(k,o)=>{const v=store.get(k); if(v===undefined) return null; return o&&o.type==='json'?JSON.parse(v):v}, list:async({prefix})=>({keys:[...store.keys()].filter(k=>k.startsWith(prefix||'')).sort().map(name=>({name})), list_complete:true}) };
store.set('meta:vkbefore', String(Date.parse('2026-12-11')));
const sent=[];
const env={RESULTS:KV, ADMIN_KEY:'adm', RZP_KEY_SECRET:'rs', DRIVE_URL:'https://drive.example/x', DRIVE_KEY:'dk'}; const ctx={waitUntil:p=>p};
let oid=0;
globalThis.fetch=async(u,o)=>{ u=String(u); if(u.includes('razorpay.com/v1/orders')) { const b=JSON.parse(o.body); return Response.json({id:'order_'+(++oid), amount:b.amount}); } if(u.startsWith('https://drive.example')) { sent.push(JSON.parse(o.body)); return new Response('ok'); } return new Response('{}'); };
const O={Origin:'https://omr-checker-bzj.pages.dev'};
const call=async(path,body)=>{ const r=await w.fetch(new Request('https://x'+path, body===undefined?{headers:O}:{method:'POST',body:JSON.stringify(body),headers:O}),env,ctx); const t=await r.text(); let j=null; try{j=JSON.parse(t)}catch(e){j=t} return [r.status, j]; };
const ok=(c,m)=>{ console.log((c?'ok  ':'FAIL ')+m); if(!c) process.exitCode=1; };
const crypto2=await import('node:crypto');
const sig=(o,p)=>crypto2.createHmac('sha256','rs').update(o+'|'+p).digest('hex');
async function buy(pid, plan, coupon){ const [s,o]=await call('/pay/order',{id:pid,plan,coupon:coupon||'',name:'C '+pid}); const pay='pay_'+pid+plan+Math.random().toString(36).slice(2,6); const [s2,v]=await call('/pay/verify',{id:pid,order:o.order,payment:pay,signature:sig(o.order,pay)}); return {o,v}; }
let s,j;
[s,j]=await call('/pay/quote?plan=h'); ok(j.amount===999000,'6 month plan ₹9,990');
let {o,v}=await buy('ref1','h'); ok(v.kind==='paid'&&v.until-Date.now()>182*864e5,'6 months bought = 183 days');
[s,j]=await call('/ref?id=ref1'); const code=j.code; ok(/^[A-Z2-9]{6}$/.test(code)&&j.joined===0,'referral code made: '+code);
[s,j]=await call('/ref?id=ref1'); ok(j.code===code,'same code again');
[s,j]=await call('/ref/join',{id:'ref1',code}); ok(s===400,'own code refused');
[s,j]=await call('/ref/join',{id:'new1',code:'ZZZZZZ'}); ok(s===404,'wrong code refused');
[s,j]=await call('/ref/join',{id:'new1',code:code.toLowerCase()}); ok(j.ok,'new phone joins with code');
[s,j]=await call('/ref/join',{id:'new1',code}); ok(j.already,'second join ignored');
store.set('phone:old1', JSON.stringify({first:Date.now()-30*864e5})); [s,j]=await call('/ref/join',{id:'old1',code}); ok(s===400,'old phone cannot join');
[s,j]=await call('/ref?id=ref1'); ok(j.joined===1&&j.rewards.length===0,'1 joined, no reward yet');
// friend buys 1 year -> 40% for ref1
await buy('new1','y');
[s,j]=await call('/ref?id=ref1'); ok(j.bought===1&&j.rewards.length===1&&j.rewards[0].pct===40,'friend bought 1 year -> 40% reward');
[s,j]=await call('/pay/quote?plan=m&id=ref1'); ok(j.pct===40&&j.viaRef&&j.amount===Math.round(199900*0.6),'next quote uses 40% off');
// coupon smaller than reward -> reward used; bigger -> coupon
await call('/pro/coupon?k=adm',{code:'BIG50',pct:50}); [s,j]=await call('/pay/quote?plan=m&id=ref1&code=BIG50'); ok(j.pct===50&&!j.viaRef,'bigger coupon wins, reward kept');
({o,v}=await buy('ref1','m')); ok(o.amount===Math.round(199900*0.6),'paid with 40% off');
[s,j]=await call('/ref?id=ref1'); ok(j.rewards.length===0,'reward used up');
const pays=[...store.keys()].filter(k=>k.startsWith('pay:')).map(k=>JSON.parse(store.get(k))); ok(pays.some(p=>p.coupon==='REFER 40%'),'payment shows REFER 40%');
// friend's second purchase gives nothing more
await buy('new1','m'); [s,j]=await call('/ref?id=ref1'); ok(j.rewards.length===0,'only the first purchase of a friend counts');
// 1 month friend -> 10%, 6 months friend -> 20%
await call('/ref/join',{id:'new2',code}); await buy('new2','m'); await call('/ref/join',{id:'new3',code}); await buy('new3','h');
[s,j]=await call('/ref?id=ref1'); ok(j.rewards.map(x=>x.pct).sort().join()==='10,20','1 month -> 10%, 6 months -> 20%');
[s,j]=await call('/pay/quote?plan=y&id=ref1'); ok(j.pct===20,'biggest reward used first');
[s,j]=await call('/ref/all?k=adm'); ok(Object.keys(j.by).length===3&&j.codes.ref1.bought===3,'admin sees referrals');
// backup
store.set('acct:a@b.com', JSON.stringify({email:'a@b.com',rt:'SECRET',ph:{x:'h'}}));
store.set('abc123','share-excel-bytes'); store.set('log:1','x');
[s,j]=await call('/backup?k=adm'); ok(j.kind==='server-backup'&&j.data['lic:ref1']&&j.data['paid:'+Object.keys(j.data).find(k=>k.startsWith('paid:')).slice(5)]&&!j.partial,'backup has licences and payments');
ok(!JSON.stringify(j).includes('SECRET')&&!j.data['abc123']&&!j.data['log:1'],'backup leaves out tokens, Excel links and logs');
[s]=await call('/backup?k=no'); ok(s===403,'backup needs password');
const bk=j; const lic=store.get('lic:ref1'); store.delete('lic:ref1'); store.delete('coupon:BIG50');
store.set('rcp:ref1', JSON.stringify({code, joined:99}));
[s,j]=await call('/backup/restore?k=adm',bk); ok(j.written===2&&store.get('lic:ref1')===lic,'restore puts back only missing keys ('+j.written+')');
ok(JSON.parse(store.get('rcp:ref1')).joined===99,'restore does not overwrite');
[s,j]=await call('/backup/drive?k=adm',{}); console.log(j, sent.length); ok(j.ok&&sent.length===1&&sent[0].name.startsWith('OMR Checker server backup')&&sent[0].key==='dk','backup sent to Drive');
const back=JSON.parse(Buffer.from(sent[0].data,'base64').toString()); ok(back.data['lic:ref1'],'Drive file is the backup');
sent.length=0; await w.scheduled({}, env, {waitUntil:p=>p}); await new Promise(r=>setTimeout(r,50)); ok(sent.length===1&&JSON.parse(store.get('meta:lastbk')).ok,'daily cron backup + last backup time');
[s,j]=await call('/pro?k=adm'); ok(j.lastbk&&j.drive&&j.refPct.y===40&&j.plans.h,'admin sees last backup and plans');
// big store: stays under the read limit
for(let i=0;i<1200;i++) store.set('phone:p'+i, '{}');
[s,j]=await call('/backup?k=adm'); ok(j.partial===true&&j.data['lic:ref1'],'very big: partial backup, important keys first');
