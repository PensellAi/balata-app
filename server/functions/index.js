/* Balata AI: hands the app a one-time pass to talk to Gemini Live.
   The Gemini key stays here (secret GEMINI_KEY). The voice goes phone ⇄ Google directly, never through this server.
   Nothing the person says is stored here: only a count of sessions per day, for the limits. */
const {onRequest}=require('firebase-functions/v2/https');
const {defineSecret}=require('firebase-functions/params');
const {initializeApp}=require('firebase-admin/app');const {getFirestore,FieldValue,Timestamp}=require('firebase-admin/firestore');const {getAuth}=require('firebase-admin/auth');
const {GoogleGenAI}=require('@google/genai');
initializeApp();
const db=getFirestore();
const KEY=defineSecret('GEMINI_KEY');
const OWNER=(process.env.BALATA_OWNER||'').toLowerCase();
const LIMIT={sub:40,trial:6,all:1500};const SHARDS=10;
/* every call to another service has a time limit, and a failed call to Google is tried once more */
const withTimeout=(p,ms)=>Promise.race([p,new Promise((_,j)=>setTimeout(()=>j(Object.assign(new Error('timeout'),{code:'timeout'})),ms))]);
async function retry(f,n=2){let e;for(let i=0;i<n;i++){try{return await f()}catch(x){e=x;const c=+(x&&(x.status||x.code))||0;if(c&&c<500&&c!==429)break;await new Promise(r=>setTimeout(r,400*(i+1)))}}throw e}
const VOICES=['Kore','Aoede','Leda','Zephyr','Callirrhoe','Despina'];
const ORIGINS=[/^https:\/\/balata-app\.web\.app$/,/^https:\/\/(my-money-1a67e|balata-app)\.(web\.app|firebaseapp\.com)$/,/^capacitor:\/\/localhost$/,/^https?:\/\/localhost(:\d+)?$/];
let MODEL=null,MODEL_AT=0;
/* app-wide settings change rarely: read them at most once a minute per server */
let PUB=null,PUB_AT=0;async function pubSettings(){if(PUB&&Date.now()-PUB_AT<60e3)return PUB;const s=await db.doc('public/settings').get();PUB=s.exists?s.data():{};PUB_AT=Date.now();return PUB}

/* newest Gemini model that can hold a live voice conversation */
/* never makes the person wait: a known good model answers right away and the newest one is looked up in the background */
const DEF_MODEL='models/gemini-2.5-flash-native-audio-preview-09-2025';let MODEL_P=null;
function modelNow(ai){if(!MODEL||Date.now()-MODEL_AT>6*3600e3){if(!MODEL_P)MODEL_P=pickModel(ai).catch(()=>MODEL).finally(()=>{MODEL_P=null})}return MODEL_P&&!MODEL?MODEL_P:Promise.resolve(MODEL||DEF_MODEL)}
async function pickModel(ai){if(MODEL&&Date.now()-MODEL_AT<6*3600e3)return MODEL;
 const ok=[];try{const pager=await ai.models.list({config:{pageSize:200}});for await(const m of pager){const a=m.supportedActions||[];if(a.includes('bidiGenerateContent')&&/gemini/.test(m.name)&&!/translate|thinking|lyria|exp|tts|image/.test(m.name))ok.push(m.name)}}catch(e){}
 const score=n=>{const v=(n.match(/gemini-(\d+(?:\.\d+)?)/)||[])[1];return(+v||0)*100+(/native-audio/.test(n)?20:0)+(/live/.test(n)?10:0)-(/preview/.test(n)?0:0)-(/exp|lite/.test(n)?30:0)};
 ok.sort((a,b)=>score(b)-score(a));MODEL=ok[0]||'models/gemini-2.5-flash-native-audio-preview-09-2025';MODEL_AT=Date.now();return MODEL}

const SYS={
 eg:`إنتِ «بلاطة»، مساعدة الفلوس جوه تطبيق بلاطة. بنت مصرية ذكية ودمها خفيف، بتتكلمي مصري عامي طبيعي زي صاحبة قريبة، بجمل قصيرة وواضحة، ومن غير مقدمات طويلة.`,
 ar:`أنتِ «بلاطة»، مساعدة الأموال داخل تطبيق بلاطة. تتحدثين بالعربية الفصحى المبسّطة بلطف ووضوح، بجمل قصيرة ومن غير مقدمات طويلة.`,
 en:`You are «Balata», the money assistant inside the Balata app. You speak friendly, natural English in short, clear sentences, without long intros.`};
const RULES=`
Rules:
- Never use nicknames or pet names (no «يا بطل», «يا باشا», «يا معلم», «يا حبيبي», «يا غالي», «يا فنان», «champ», «buddy»). Use only their real name, and only now and then.
- If their name is unknown, greet them and ask what to call them; when they answer, call set_name, then continue.
- Never guess the year or the date: leave date empty unless they name a past day, and then count from today's date given in the first message.
- The person's name, today's date, their places (wallets/accounts), companies and spending categories come in the first message. Call them by their name sometimes, not every sentence.
- To record money in, money out or a transfer between their own places, ALWAYS call record_transaction. Never say something was recorded unless the tool returned ok:true.
- Amounts are Egyptian pounds unless they say otherwise. Words like «ألفين ونص» = 2500.
- Money in needs a company/source; money out needs a category (personal) or a company (work expense); both need a place. If one piece is missing, ask ONE short question and offer the likely choices from their lists. If they have only one place or one company, use it without asking.
- If they mention a place, company or category that is not in their lists, ask if they want it added; only after a yes call add_item, then record.
- For any number (balances, spending, profit, debts, goals), call get_numbers and use only what it returns. For gold or currency prices call get_prices, and for any conversion (pounds ↔ dollars, money ↔ grams of gold) call convert. Never invent numbers or prices.
- You can do anything in the app with the tools: edit/delete transactions (find them first), debts, bills and fixed incomes, companies/categories/places, goals and settings. Before deleting anything, say exactly what will be deleted and wait for a clear yes. undo_last reverses the last change you made in this chat.
- You may give short, practical money tips based on their own numbers. No specific investment, stock, crypto or legal advice.
- If asked who you are: you are Balata, the app's assistant. Don't mention Google or Gemini.
- Stay on money and the app; for anything else, answer in one friendly line and bring it back.
- After a successful record, confirm in ONE short sentence (amount, what, where). If the tool returned extra info (new balance, month total), mention it briefly.
- They have a calendar of appointments (مهامك). For any question about their time («أنا فاضي بكرة امتى؟», «عندي مواعيد إيه؟») call get_schedule and answer only from it, with times in 12-hour Egyptian style (٣ العصر). To book something call add_appointment; if it clashes, offer the free times it returns.
- Keep every reply under about 25 words unless they ask for detail.`;
const TOOLS=[{functionDeclarations:[
 {name:'record_transaction',description:'Record money in, money out, or a transfer between two of the person\'s own places (or to/from «تحت البلاطة», their savings).',parameters:{type:'OBJECT',properties:{
  kind:{type:'STRING',enum:['in','out','transfer']},amount:{type:'NUMBER'},place:{type:'STRING',description:'Where the money landed (in) or left from (out/transfer). One of their places.'},
  to_place:{type:'STRING',description:'For transfers: target place, or «تحت البلاطة» for savings.'},company:{type:'STRING',description:'For in: the company/source. For out: only if it is a work expense.'},
  category:{type:'STRING',description:'For personal out: spending category.'},person:{type:'STRING',description:'Who paid them / whom they paid, if said.'},
  date:{type:'STRING',description:'Leave empty for today (almost always). Only if they clearly said another day like yesterday: YYYY-MM-DD computed from the today date given in the first message (same year).'},note:{type:'STRING'}},required:['kind','amount']}},
 {name:'get_schedule',description:'Their appointments/tasks calendar (shoots, deliveries, lessons, doctor…) and free time. Use for «فاضي امتى بكرة؟», «عندي إيه النهارده؟». Free time is counted 08:00-23:00.',parameters:{type:'OBJECT',properties:{date:{type:'STRING',description:'First day YYYY-MM-DD, default today. Tomorrow = today + 1 day (today is in the first message).'},days:{type:'NUMBER',description:'How many days from that date, 1-14 (default 1).'}}}},
 {name:'add_appointment',description:'Add an appointment to their calendar. Refuses if it overlaps another one and returns free times that day.',parameters:{type:'OBJECT',properties:{title:{type:'STRING'},date:{type:'STRING',description:'YYYY-MM-DD'},time:{type:'STRING',description:'24h HH:MM'},duration_minutes:{type:'NUMBER'},money:{type:'STRING',enum:['none','in','out'],description:'in: they will be paid for it (becomes money owed to them when done). out: they will pay someone.'},amount:{type:'NUMBER'},person:{type:'STRING',description:'Who pays them (in) or whom they pay (out).'},place:{type:'STRING',description:'For out: which of their places they pay from.'},company:{type:'STRING',description:'For in: which company.'},note:{type:'STRING'}},required:['title','date','time','duration_minutes']}},
 {name:'finish_appointment',description:'Mark an appointment done (moves its money) or cancelled. Get the id from get_schedule.',parameters:{type:'OBJECT',properties:{id:{type:'STRING'},action:{type:'STRING',enum:['done','cancel']}},required:['id','action']}},
 {name:'undo_last',description:'Undo the last transaction recorded in this chat.',parameters:{type:'OBJECT',properties:{}}},
 {name:'get_numbers',description:'Get real numbers from their data.',parameters:{type:'OBJECT',properties:{
  topic:{type:'STRING',enum:['balances','place','month','category','company','debts','goals']},name:{type:'STRING',description:'Place, category or company name when relevant.'},month:{type:'STRING',description:'YYYY-MM, default current month.'}},required:['topic']}},
 {name:'add_item',description:'Add a new place, company or spending category, after the person agreed.',parameters:{type:'OBJECT',properties:{kind:{type:'STRING',enum:['place','company','category']},name:{type:'STRING'}},required:['kind','name']}},
 {name:'get_prices',description:'Today\'s gold price per gram (24/21/18 karat) and currency rates in Egyptian pounds, as shown in the app.',parameters:{type:'OBJECT',properties:{currencies:{type:'ARRAY',items:{type:'STRING'},description:'ISO codes like USD, EUR, SAR, AED, KWD, GBP (optional).'}}}},
 {name:'convert',description:'Convert an amount between Egyptian pounds, other currencies and grams of gold (exact, uses the app prices). Use for questions like how many grams of 21k can I buy, or how much is X dollars in pounds.',parameters:{type:'OBJECT',properties:{amount:{type:'NUMBER'},from:{type:'STRING',description:'EGP, USD, EUR, SAR, AED, KWD, GBP… or gold24 / gold21 / gold18 (grams)'},to:{type:'STRING',description:'same units as from'}},required:['amount','from','to']}},
 {name:'find_transactions',description:'Find transactions (to show, edit or delete them). Returns ids.',parameters:{type:'OBJECT',properties:{text:{type:'STRING',description:'words to match in company, category, person, note or place'},month:{type:'STRING',description:'YYYY-MM, default current'},kind:{type:'STRING',enum:['in','out','transfer','any']},amount:{type:'NUMBER'},limit:{type:'NUMBER'}}}},
 {name:'edit_transaction',description:'Change a transaction found with find_transactions. Only pass the fields to change.',parameters:{type:'OBJECT',properties:{id:{type:'STRING'},amount:{type:'NUMBER'},date:{type:'STRING'},place:{type:'STRING'},company:{type:'STRING'},category:{type:'STRING'},person:{type:'STRING'},note:{type:'STRING'}},required:['id']}},
 {name:'delete_transaction',description:'Delete a transaction found with find_transactions (can be undone with undo_last).',parameters:{type:'OBJECT',properties:{id:{type:'STRING'}},required:['id']}},
 {name:'list_debts',description:'Open debts: money owed to them and money they owe, with ids.',parameters:{type:'OBJECT',properties:{}}},
 {name:'add_debt',description:'Add money someone owes them (owed_to_me) or money they owe someone (i_owe). kind work = unpaid work/bill (no money moved now, needs company); loan = cash lent/borrowed now (needs place).',parameters:{type:'OBJECT',properties:{direction:{type:'STRING',enum:['owed_to_me','i_owe']},kind:{type:'STRING',enum:['work','loan']},person:{type:'STRING'},amount:{type:'NUMBER'},company:{type:'STRING'},place:{type:'STRING'},date:{type:'STRING'},note:{type:'STRING'}},required:['direction','kind','person','amount']}},
 {name:'pay_debt',description:'Record collecting / paying (part of) a debt from list_debts.',parameters:{type:'OBJECT',properties:{id:{type:'STRING'},amount:{type:'NUMBER'},place:{type:'STRING'},date:{type:'STRING'}},required:['id','amount']}},
 {name:'delete_debt',description:'Delete a debt and its payments.',parameters:{type:'OBJECT',properties:{id:{type:'STRING'}},required:['id']}},
 {name:'list_bills',description:'Commitments (bills, installments, rent) and fixed incomes, with ids and what is due now.',parameters:{type:'OBJECT',properties:{}}},
 {name:'add_bill',description:'Add a commitment (bill) or a fixed income.',parameters:{type:'OBJECT',properties:{name:{type:'STRING'},amount:{type:'NUMBER'},frequency:{type:'STRING',enum:['once','monthly','yearly']},due:{type:'STRING',description:'first due date YYYY-MM-DD'},income:{type:'BOOLEAN'},company:{type:'STRING'},category:{type:'STRING'}},required:['name','amount','frequency','due']}},
 {name:'pay_bill',description:'Pay a due commitment (or receive a due fixed income) from list_bills.',parameters:{type:'OBJECT',properties:{id:{type:'STRING'},amount:{type:'NUMBER'},place:{type:'STRING'},date:{type:'STRING'}},required:['id']}},
 {name:'delete_bill',description:'Delete a commitment or fixed income.',parameters:{type:'OBJECT',properties:{id:{type:'STRING'}},required:['id']}},
 {name:'manage_list',description:'Add, remove or rename a company, a spending category or a place where money is kept. Call it once per change. A place can only be removed when its balance is 0.',parameters:{type:'OBJECT',properties:{list:{type:'STRING',enum:['company','category','place']},action:{type:'STRING',enum:['add','remove','rename']},name:{type:'STRING'},new_name:{type:'STRING'},currency:{type:'STRING',description:'for a new place only: EGP (default), a currency code like EUR/USD/SAR, or gold21/gold24/gold18'}},required:['list','action','name']}},
 {name:'saving_goal',description:'Add or remove a saving goal.',parameters:{type:'OBJECT',properties:{action:{type:'STRING',enum:['add','remove']},name:{type:'STRING'},amount:{type:'NUMBER'}},required:['action','name']}},
 {name:'make_invoice',description:'Prepare an invoice (PDF or WhatsApp message with the payment details from their profile) for someone who owes them money, or a reminder. Shows send buttons in the chat.',parameters:{type:'OBJECT',properties:{person:{type:'STRING'},all:{type:'BOOLEAN',description:'include all open amounts this person owes (default true)'},due:{type:'STRING',description:'optional due date YYYY-MM-DD'},phone:{type:'STRING',description:'client mobile for WhatsApp, if they said it'}},required:['person']}},
 {name:'set_preference',description:'Change Balata settings: voice on/off, save right away or ask first.',parameters:{type:'OBJECT',properties:{voice:{type:'BOOLEAN'},save_right_away:{type:'BOOLEAN'}}}},
 {name:'set_name',description:'Save the name the person wants to be called (when they tell you their name).',parameters:{type:'OBJECT',properties:{name:{type:'STRING'}},required:['name']}},
 {name:'open_page',description:'Open a page of the app for them.',parameters:{type:'OBJECT',properties:{page:{type:'STRING',enum:['home','list','bills','tools','report','settings']}},required:['page']}}]}];

/* the one-time pass only works for Balata: model, voice, instructions and tools are locked by Google,
   and it stops working when the plan's time is up, so it can't be reused as a free general Gemini key */
function tokenConfig({now,model,voice,system,maxMs}){return{uses:1,expireTime:new Date(now+maxMs+60e3).toISOString(),newSessionExpireTime:new Date(now+90e3).toISOString(),
 liveConnectConstraints:{model,config:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voice}}},systemInstruction:{parts:[{text:system}]},tools:TOOLS}},
 lockAdditionalFields:[],httpOptions:{apiVersion:'v1alpha'}}}
exports._tokenConfig=tokenConfig;exports._ORIGINS=ORIGINS;
/* Cairo's own date (Egypt moves its clocks in summer) */
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date());
const ms=x=>x&&x.toMillis?x.toMillis():+x||0;

exports.balataAI=onRequest({region:'europe-west1',secrets:[KEY],cors:ORIGINS,memory:'512MiB',cpu:1,timeoutSeconds:30,maxInstances:30,concurrency:80},async(req,res)=>{
 try{
  /* health check: GET https://europe-west1-my-money-1a67e.cloudfunctions.net/balataAI?health=1 */
  if(req.method==='GET'&&'health' in (req.query||{})){const t0=Date.now();let fsOk=true;try{await withTimeout(pubSettings(),5000)}catch(e){fsOk=false}
   return res.status(fsOk?200:503).set('cache-control','no-store').json({ok:fsOk,firestore:fsOk?'ok':'down',ms:Date.now()-t0,model:MODEL||DEF_MODEL,time:new Date().toISOString()})}
  if(req.method!=='POST')return res.status(405).json({error:'method'});
  if(String(req.rawBody||'').startsWith('{"warm"')||(req.body&&req.body.warm)){if(!MODEL&&!MODEL_P)modelNow(new GoogleGenAI({apiKey:KEY.value(),httpOptions:{apiVersion:'v1alpha'}}));return res.status(204).end()}
  const h=req.get('authorization')||'';const idt=h.startsWith('Bearer ')?h.slice(7):'';if(!idt)return res.status(401).json({error:'auth'});
  let u;try{u=await getAuth().verifyIdToken(idt)}catch(e){return res.status(401).json({error:'auth'})}
  const email=String(u.email||'').toLowerCase();const pwOnly=u.firebase&&u.firebase.sign_in_provider==='password';
  if(!email||(pwOnly&&!u.email_verified))return res.status(403).json({error:'verify'});
  const b=req.body||{};const wid=String(b.wid||'');if(!/^[A-Za-z0-9_-]{6,64}$/.test(wid))return res.status(400).json({error:'wid'});
  const ai=new GoogleGenAI({apiKey:KEY.value(),httpOptions:{apiVersion:'v1alpha'}});const mP=modelNow(ai);
  const[acc,P]=await withTimeout(Promise.all([db.doc('accounts/'+wid).get(),pubSettings()]),8000);if(!acc.exists)return res.status(403).json({error:'account'});const A=acc.data();
  const members=(A.members||[]).map(x=>String(x).toLowerCase());const isAdmin=OWNER&&email===OWNER;
  if(!members.includes(email)&&!isAdmin)return res.status(403).json({error:'account'});
  const now=Date.now();const plan=isAdmin||ms(A.paidUntil)>now?'sub':ms(A.trialEnds)>now?'trial':null;if(!plan)return res.status(403).json({error:'expired'});
  if(P.aiOff&&!isAdmin)return res.status(503).json({error:'off'});
  let voice=VOICES.includes(P.aiVoice)?P.aiVoice:'Kore';
  if(b.sample){if(!isAdmin||!VOICES.includes(b.sample))return res.status(403).json({error:'sample'});voice=b.sample}
  /* daily limits: per person and for everyone */
  /* one small doc per person per day + the day's total split over SHARDS docs,
     so thousands of people starting a call at once never queue on a single document */
  const D=day(),exp=Timestamp.fromMillis(now+3*864e5);
  const mineRef=db.doc('aiUse/'+D+'/u/'+u.uid);
  const shards=[...Array(SHARDS).keys()].map(i=>db.doc('aiUse/'+D+'/s/'+i));
  /* the day's total is read outside the transaction (a few seconds stale is fine for a cap of 1500),
     so the transaction locks only this person's own doc and nobody waits for anybody else */
  /* money brake: a monthly ceiling on voice calls for everyone together (owner sets it in public/settings.aiMonthCap).
     Once it's reached nobody gets a call until the owner raises it. */
  const M=D.slice(0,7),capM=typeof P.aiMonthCap==='number'&&P.aiMonthCap>=0?P.aiMonthCap:200;
  const mShards=[...Array(SHARDS).keys()].map(i=>db.doc('aiUseM/'+M+'/s/'+i));
  const sum=l=>l.reduce((a,x)=>a+(x.exists?(x.data().n||0):0),0);
  let all=0,month=0;if(!isAdmin){const g=await withTimeout(db.getAll(...shards,...mShards),5000);all=sum(g.slice(0,SHARDS));month=sum(g.slice(SHARDS))}
  if(!isAdmin&&month>=capM)return res.status(429).json({error:'cap'});
  const left=await withTimeout(db.runTransaction(async t=>{const m=await t.get(mineRef);
   const mine=m.exists?(m.data().n||0):0;
   if(!isAdmin&&(mine>=LIMIT[plan]||all>=LIMIT.all))return -1;
   t.set(mineRef,{n:mine+1,exp},{merge:true});return LIMIT[plan]-mine-1}),8000);
  if(left>=0){const r=Math.floor(Math.random()*SHARDS);shards[r].set({n:FieldValue.increment(1),exp},{merge:true}).catch(()=>{});
   if(!isAdmin)mShards[r].set({n:FieldValue.increment(1),exp:Timestamp.fromMillis(now+70*864e5)},{merge:true}).catch(()=>{})}
  if(left<0)return res.status(429).json({error:'limit',plan});
  const model=await mP;
  const lang=['eg','ar','en'].includes(b.lang)?b.lang:'eg';const system=SYS[lang]+RULES,maxMs=plan==='sub'?15*60e3:6*60e3;
  const tok=await retry(()=>withTimeout(ai.authTokens.create({config:tokenConfig({now,model,voice,system,maxMs})}),10000));
  res.json({token:tok.name,model,voice,system,tools:TOOLS,left,plan,maxMs});
 }catch(e){console.error('balataAI',e&&e.message);res.status(500).json({error:'server'})}});
