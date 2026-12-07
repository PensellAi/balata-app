// Security-rules tests. They run on the local Firestore emulator only (no real data, no real project).
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,addDoc,collection,serverTimestamp,Timestamp} from 'firebase/firestore';
import fs from 'fs';
const env=await initializeTestEnvironment({projectId:'demo-balata',firestore:{rules:fs.readFileSync('firestore.rules','utf8'),host:'127.0.0.1',port:8080}});
const later=Timestamp.fromMillis(Date.now()+5*864e5);
await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();
 await setDoc(doc(db,'accounts/w1'),{owner:'u1',ownerEmail:'a@x.com',members:['a@x.com'],name:'',trialEnds:later,paidUntil:null,createdAt:Timestamp.now()});
 await setDoc(doc(db,'accounts/w1/secret/main'),{key:'K123'});await setDoc(doc(db,'accounts/w1/tx/t1'),{amt:5,by:'a@x.com'});});
const me=env.authenticatedContext('u1',{email:'a@x.com',email_verified:true}).firestore();
const other=env.authenticatedContext('u2',{email:'b@x.com',email_verified:true}).firestore();
const anon=env.unauthenticatedContext().firestore();
let fail=0;const t=async(name,p)=>{try{await p;console.log('PASS',name)}catch(e){fail++;console.log('FAIL',name,e.message.slice(0,120))}};
const acct=(createdAt)=>({owner:'u3',ownerEmail:'c@x.com',members:['c@x.com'],name:'',trialEnds:Timestamp.fromMillis(Date.now()+6*864e5),paidUntil:null,createdAt});
const u3=env.authenticatedContext('u3',{email:'c@x.com',email_verified:true}).firestore();
// fix: createdAt comes from the server
await t('signup with a fake old createdAt is refused',assertFails(setDoc(doc(u3,'accounts/u3'),acct(Timestamp.fromMillis(Date.now()+30*864e5)))));
await t('signup without createdAt is refused',assertFails(setDoc(doc(u3,'accounts/u3'),(({createdAt,...r})=>r)(acct(null)))));
await t('signup with server time works',assertSucceeds(setDoc(doc(u3,'accounts/u3'),acct(serverTimestamp()))));
await t('signup cannot give itself paidUntil',assertFails(setDoc(doc(env.authenticatedContext('u4',{email:'d@x.com',email_verified:true}).firestore(),'accounts/u4'),{...acct(serverTimestamp()),owner:'u4',ownerEmail:'d@x.com',members:['d@x.com'],paidUntil:later})));
// fix: SMS inbox fields are checked
const inbox=collection(anon,'accounts/w1/inbox');
await t('SMS with the right key works',assertSucceeds(addDoc(inbox,{text:'تم استلام 50 جنيه',from:'VF-Cash',key:'K123',status:'new'})));
await t('SMS with a wrong key is refused',assertFails(addDoc(inbox,{text:'x',from:'VF-Cash',key:'nope',status:'new'})));
await t('SMS cannot mark itself done',assertFails(addDoc(inbox,{text:'x',from:'VF-Cash',key:'K123',status:'done'})));
await t('SMS with a huge sender is refused',assertFails(addDoc(inbox,{text:'x',from:'A'.repeat(500),key:'K123',status:'new'})));
await t('SMS with a map as sender is refused',assertFails(addDoc(inbox,{text:'x',from:{a:1},key:'K123',status:'new'})));
// fix: profile logo size
await t('logo under 250KB works',assertSucceeds(setDoc(doc(me,'accounts/w1/config/main'),{profile:{name:'A',logo:'data:image/png;base64,'+'A'.repeat(100000)}})));
await t('logo over 250KB is refused',assertFails(setDoc(doc(me,'accounts/w1/config/main'),{profile:{name:'A',logo:'data:image/png;base64,'+'A'.repeat(300000)}})));
await t('settings without profile still work',assertSucceeds(setDoc(doc(me,'accounts/w1/config/main'),{companies:['X']})));
// still true: nobody reads someone else's account
await t('another user cannot read my transactions',assertFails(getDoc(doc(other,'accounts/w1/tx/t1'))));
await t('another user cannot write my settings',assertFails(setDoc(doc(other,'accounts/w1/config/main'),{companies:['hack']})));
await t('another user cannot read my inbox key',assertFails(getDoc(doc(other,'accounts/w1/secret/main'))));
await t('I can read my transactions',assertSucceeds(getDoc(doc(me,'accounts/w1/tx/t1'))));
await env.cleanup();console.log(fail?`==> RULES TESTS FAILED (${fail})`:'==> RULES TESTS PASSED');process.exit(fail?1:0);
