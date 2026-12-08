// Security-rules tests. They run on the local Firestore emulator only (no real data, no real project).
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,addDoc,collection,serverTimestamp,Timestamp,writeBatch} from 'firebase/firestore';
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
// fix: activation codes can have a last day
await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();
 await setDoc(doc(db,'accounts/u5'),{owner:'u5',ownerEmail:'e@x.com',members:['e@x.com'],name:'',trialEnds:later,paidUntil:null,createdAt:Timestamp.now()});
 await setDoc(doc(db,'promos/OLDCODE'),{type:'m',max:5,used:0,active:true,expires:Timestamp.fromMillis(Date.now()-864e5)});
 await setDoc(doc(db,'promos/GOODCODE'),{type:'m',max:5,used:0,active:true,expires:Timestamp.fromMillis(Date.now()+864e5)});
 await setDoc(doc(db,'promos/NOEXP'),{type:'m',max:1,used:0,active:true});});
const u5=env.authenticatedContext('u5',{email:'e@x.com',email_verified:true}).firestore();
const use=(code)=>{const b=writeBatch(u5);b.update(doc(u5,'promos',code),{used:1});b.set(doc(u5,'promos',code,'uses','u5'),{email:'e@x.com'});b.update(doc(u5,'accounts/u5'),{paidUntil:Timestamp.fromMillis(Date.now()+30*864e5),promo:code});return b.commit()};
await t('expired code is refused',assertFails(use('OLDCODE')));
await t('code before its last day works',assertSucceeds(use('GOODCODE')));
await t('same account cannot use a code twice',assertFails(use('GOODCODE')));
const u6=env.authenticatedContext('u6',{email:'f@x.com',email_verified:true}).firestore();
await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'accounts/u6'),{owner:'u6',ownerEmail:'f@x.com',members:['f@x.com'],name:'',trialEnds:later,paidUntil:null,createdAt:Timestamp.now()})});
const use6=(code,days)=>{const b=writeBatch(u6);b.update(doc(u6,'promos',code),{used:1});b.set(doc(u6,'promos',code,'uses','u6'),{email:'f@x.com'});b.update(doc(u6,'accounts/u6'),{paidUntil:Timestamp.fromMillis(Date.now()+days*864e5),promo:code});return b.commit()};
await t('a month code cannot give a year',assertFails(use6('NOEXP',300)));
await t('code without a last day still works',assertSucceeds(use6('NOEXP',30)));
// Balata Free: after Pro ends you can still record; SMS auto-reading stays Pro
await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();
 await setDoc(doc(db,'accounts/u7'),{owner:'u7',ownerEmail:'g@x.com',members:['g@x.com'],name:'',trialEnds:Timestamp.fromMillis(Date.now()-864e5),paidUntil:null,createdAt:Timestamp.now()});
 await setDoc(doc(db,'accounts/u7/secret/main'),{key:'K7'});});
const u7=env.authenticatedContext('u7',{email:'g@x.com',email_verified:true}).firestore();
await t('Free account can still record a transaction',assertSucceeds(setDoc(doc(u7,'accounts/u7/tx/a1'),{amt:10,type:'out'})));
await t('Free account can change its settings',assertSucceeds(setDoc(doc(u7,'accounts/u7/config/main'),{companies:['X']})));
await t('Free account cannot receive auto SMS (Pro)',assertFails(addDoc(collection(anon,'accounts/u7/inbox'),{text:'x',from:'VF-Cash',key:'K7',status:'new'})));
await t('Free account still cannot give itself Pro',assertFails(setDoc(doc(u7,'accounts/u7'),{paidUntil:Timestamp.fromMillis(Date.now()+30*864e5)},{merge:true})));
// 14-day Pro trial for new accounts
const u8=env.authenticatedContext('u8',{email:'h@x.com',email_verified:true}).firestore();
const acc8=d=>({owner:'u8',ownerEmail:'h@x.com',members:['h@x.com'],name:'',trialEnds:Timestamp.fromMillis(Date.now()+d*864e5),paidUntil:null,createdAt:serverTimestamp()});
await t('signup cannot take a 15-day trial',assertFails(setDoc(doc(u8,'accounts/u8'),acc8(15))));
await t('signup gets a 14-day Pro trial',assertSucceeds(setDoc(doc(u8,'accounts/u8'),acc8(13.99))));
// family: Free = owner + 1, Pro = owner + 5; removing is always allowed
const ownerUpd=(db,id,m)=>setDoc(doc(db,'accounts/'+id),{members:m},{merge:true});
await t('Free owner can add 1 family member',assertSucceeds(ownerUpd(u7,'u7',['g@x.com','w@x.com'])));
await t('Free owner cannot add a 2nd family member',assertFails(ownerUpd(u7,'u7',['g@x.com','w@x.com','k@x.com'])));
await t('Free owner can remove a member',assertSucceeds(ownerUpd(u7,'u7',['g@x.com'])));
await t('Pro owner can add 5 family members',assertSucceeds(ownerUpd(u8,'u8',['h@x.com','1@x.com','2@x.com','3@x.com','4@x.com','5@x.com'])));
await t('Pro owner cannot add a 6th',assertFails(ownerUpd(u8,'u8',['h@x.com','1@x.com','2@x.com','3@x.com','4@x.com','5@x.com','6@x.com'])));
// 3 friends signed up -> a free Pro month that starts after the trial ends
await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();
 await setDoc(doc(db,'accounts/u9'),{owner:'u9',ownerEmail:'i@x.com',members:['i@x.com'],name:'',trialEnds:Timestamp.fromMillis(Date.now()+14*864e5),paidUntil:null,createdAt:Timestamp.now()});
 for(const r of ['r1','r2','r3','r4'])await setDoc(doc(db,'refs/'+r),{ref:'u9',email:r+'@x.com',claimed:false,at:Timestamp.now()});});
const u9=env.authenticatedContext('u9',{email:'i@x.com',email_verified:true}).firestore();
const claim=(ids,days)=>{const b=writeBatch(u9);for(const r of ids)b.update(doc(u9,'refs/'+r),{claimed:true});b.update(doc(u9,'accounts/u9'),{paidUntil:Timestamp.fromMillis(Date.now()+days*864e5),refBatch:ids});return b.commit()};
await t('2 friends are not enough',assertFails(claim(['r1','r2','r1'],44)));
await t('3 friends give a month after the trial',assertSucceeds(claim(['r1','r2','r3'],44)));
await t('the same friends cannot be used twice',assertFails(claim(['r1','r2','r3'],75)));
await env.cleanup();console.log(fail?`==> RULES TESTS FAILED (${fail})`:'==> RULES TESTS PASSED');process.exit(fail?1:0);
