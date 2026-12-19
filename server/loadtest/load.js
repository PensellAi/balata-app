/* Balata load test: 1000 fake users at the same time, on the LOCAL Firestore emulator only.
   It never touches the real database (it refuses to run without the emulator). */
if(!process.env.FIRESTORE_EMULATOR_HOST){console.error('Refusing: run through load-test.sh (emulator only).');process.exit(1)}
const {initializeApp}=require('firebase-admin/app');const {getFirestore,FieldValue}=require('firebase-admin/firestore');
initializeApp({projectId:'demo-balata'});const db=getFirestore();
const N=+process.env.USERS||1000,TX=+process.env.TX||10,SH=10;
const pct=(a,p)=>{const s=[...a].sort((x,y)=>x-y);return s.length?Math.round(s[Math.min(s.length-1,Math.floor(s.length*p))]):0};
async function phase(name,fn){const lat=[];let fail=0;const t0=Date.now();const errs={};
 await Promise.all([...Array(N).keys()].map(async i=>{const t=Date.now();try{await fn(i);lat.push(Date.now()-t)}catch(e){fail++;const k=String(e.code||e.message).slice(0,60);errs[k]=(errs[k]||0)+1}}));
 const s=(Date.now()-t0)/1000;console.log(`${name.padEnd(44)} ok ${String(lat.length).padStart(4)}  failed ${String(fail).padStart(4)}  p50 ${pct(lat,.5)}ms  p95 ${pct(lat,.95)}ms  total ${s.toFixed(1)}s`+(fail?'  '+JSON.stringify(errs):''))}
(async()=>{console.log(`== ${N} users at the same time ==`);
 await phase('1. open the app (read account + settings)',async i=>{await Promise.all([db.doc('accounts/u'+i).get(),db.doc('public/settings').get()])});
 await phase(`2. each records ${TX} operations`,async i=>{const b=db.batch();for(let k=0;k<TX;k++)b.set(db.collection('accounts/u'+i+'/tx').doc(),{amt:k,date:'2026-12-18',at:Date.now(),by:'u'+i});await b.commit()});
 await phase('3. this month list (20 newest)',async i=>{await db.collection('accounts/u'+i+'/tx').where('date','>=','2026-12-01').limit(20).get()});
 await phase('4. voice limit, OLD: one shared counter doc',async i=>{const r=db.doc('aiUseOld/day');await db.runTransaction(async t=>{const s=await t.get(r);const d=s.exists?s.data():{};t.set(r,{total:(d.total||0)+1,u:{['u'+i]:1}},{merge:true})})});
 await phase('5. voice limit, NEW: per-person doc + 10 shards',async i=>{const m=db.doc('aiUse/day/u/u'+i);const sh=[...Array(SH).keys()].map(k=>db.doc('aiUse/day/s/'+k));
  await db.getAll(...sh);await db.runTransaction(async t=>{const a=await t.get(m);t.set(m,{n:(a.exists?a.data().n:0)+1})});await sh[i%SH].set({n:FieldValue.increment(1)},{merge:true})});
 process.exit(0)})();
