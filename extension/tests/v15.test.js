'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const I=require('../intelligence.js');
const MIN=60000,HOUR=3600000,DAY=86400000;

// ---------- Cost by model ----------
function tasks(now,list){
  // list: [{tier,cost,category}] → readings + events that taskCosts can learn from
  const readings=[],events=[];let five=90,t=now-list.length*30*MIN-HOUR;
  list.forEach((x,i)=>{
    readings.push({at:t-MIN,five,week:80,source:'authenticated-session'});
    const id='conv:'+i;
    events.push({at:t,conversation:'conv',taskId:id,status:'send',complexity:'high',signals:[x.category||'coding'],tier:x.tier});
    events.push({at:t+4*MIN,conversation:'conv',taskId:id,status:'response-ended',complexity:'high',signals:[x.category||'coding'],tier:x.tier});
    five-=x.cost;readings.push({at:t+5*MIN,five,week:80,source:'authenticated-session'});
    t+=30*MIN;
  });
  return {readings,events};
}
test('model tier from ChatGPT picker labels',()=>{
  assert.equal(I.modelTier('ChatGPT 5 Thinking'),'thinking');
  assert.equal(I.modelTier('GPT-5 Instant'),'light');
  assert.equal(I.modelTier('ChatGPT 5 Pro'),'pro');
  assert.equal(I.modelTier('ChatGPT'),'standard');
  assert.equal(I.modelTier(''),null);
  // New picker labels show reasoning effort
  assert.equal(I.modelTier('GPT-6.2 Sol High'),'thinking');
  assert.equal(I.modelTier('GPT-6.2 Sol Low'),'light');
  assert.equal(I.modelTier('GPT-6.2 Sol'),'standard');
});
test('content script tracks Work tasks across the new-chat URL change and new stop button',()=>{
  const src=fs.readFileSync(path.join(root,'content.js'),'utf8');
  assert.match(src,/taskKey/);
  assert.match(src,/A prompt sent from a new chat moves to \/c\/<id>/);
  assert.match(src,/\^\(stop\|durdur\)/);
  assert.match(src,/function findModelTrigger/);
});
test('task costs remember the model and compare tiers',()=>{
  const now=Date.now();
  const {readings,events}=tasks(now,[{tier:'thinking',cost:6},{tier:'light',cost:2},{tier:'thinking',cost:7},{tier:'light',cost:2},{tier:'thinking',cost:6}]);
  const costs=I.taskCosts(readings,events,now);
  assert.equal(costs.length,5);
  assert.deepEqual(costs.map(c=>c.tier),['thinking','light','thinking','light','thinking']);
  const cmp=I.modelCompare(costs,'coding');
  assert.deepEqual(cmp.rows.map(r=>r.tier),['light','thinking']);
  assert.equal(cmp.rows[0].five,2);assert.equal(cmp.rows[1].five,6);
  const save=I.lighterSaving(cmp,'thinking');
  assert.equal(save.to,'Instant');assert.equal(save.five,4);
  assert.equal(I.lighterSaving(cmp,'light'),null,'no saving when already lightest');
});
test('fit estimate prefers tasks on the same model when enough exist',()=>{
  const now=Date.now();
  const {readings,events}=tasks(now,[{tier:'thinking',cost:8},{tier:'light',cost:1},{tier:'thinking',cost:8},{tier:'light',cost:1},{tier:'thinking',cost:8},{tier:'light',cost:1}]);
  const costs=I.taskCosts(readings,events,now);
  const light=I.fitEstimate(costs,{signals:['coding'],band:'high',tier:'light'},{five:5,week:50});
  const heavy=I.fitEstimate(costs,{signals:['coding'],band:'high',tier:'thinking'},{five:5,week:50});
  assert.equal(light.verdict,'fits');assert.match(light.basis,/Instant/);
  assert.equal(heavy.verdict,'unlikely');
});

// ---------- Weekly pace ----------
test('weekly pace: daily allowance, used today and run-out forecast',()=>{
  const now=new Date();now.setHours(18,0,0,0);const t=now.getTime();
  const reset=t+3*DAY+6*HOUR; // ~3.25 days left → 4 calendar days counting today
  const readings=[];for(let h=48;h>=0;h--)readings.push({at:t-h*HOUR,week:80-(48-h),five:50}); // 1%/hour → 32% left
  const latest=readings.at(-1);
  const p=I.weeklyPace(readings,latest,reset,t);
  assert.equal(p.status,'too-fast');               // 24%/day: 32% lasts 1.3 days, reset in 3.25
  assert.ok(p.runOutAt<reset);
  assert.ok(Math.abs(p.perDay-24)<0.01);
  assert.ok(Math.abs(p.usedToday-18)<0.01,'18 hours since midnight');
  assert.ok(Math.abs(p.allowance-50/4)<0.01,'50% at midnight split over 4 calendar days');
  assert.equal(p.overToday,true);
  // Slow usage is on track
  const slow=readings.map(r=>({...r,week:80-(80-r.week)/10}));
  assert.equal(I.weeklyPace(slow,slow.at(-1),reset,t).status,'on-track');
});
test('weekly pace ignores usage before a weekly reset and needs data',()=>{
  const t=Date.now();
  assert.equal(I.weeklyPace([],null,t+DAY,t).status,'no-data');
  const readings=[{at:t-3*HOUR,week:5},{at:t-2*HOUR,week:100},{at:t-HOUR,week:99}];
  const p=I.weeklyPace(readings,{at:t,week:98},t+6.9*DAY,t);
  assert.equal(p.status,'learning');
  assert.ok(p.usedToday<=2.01);
});

// ---------- Resume after reset ----------
function backgroundHarness({usage,tabs,snapshot}){
  const state={};const events={};const alarms={};const sent=[];const notes=[];const created=[];
  const storage={get:async keys=>{const out={};for(const k of Array.isArray(keys)?keys:[keys])if(Object.hasOwn(state,k))out[k]=state[k];return out;},
    set:async d=>Object.assign(state,d),remove:async keys=>{for(const k of Array.isArray(keys)?keys:[keys])delete state[k];}};
  const chrome={
    runtime:{id:'ext',onInstalled:{addListener:f=>events.installed=f},onStartup:{addListener:f=>events.startup=f},onMessage:{addListener:f=>events.message=f}},
    alarms:{get:async n=>alarms[n]||null,create:async(n,a)=>{alarms[n]=a;},clear:async n=>{delete alarms[n];return true;},onAlarm:{addListener:f=>events.alarm=f}},
    sidePanel:{setPanelBehavior:async()=>{},open:async()=>{}},
    tabs:{onActivated:{addListener:()=>{}},onUpdated:{addListener:()=>{},removeListener:()=>{}},query:async()=>tabs,
      get:async id=>({...tabs.find(t=>t.id===id),status:'complete'}),update:async(id,p)=>({...tabs.find(t=>t.id===id),...p}),
      create:async p=>{created.push(p);const t={id:99,status:'complete',url:p.url};tabs.push(t);return t;},
      sendMessage:async(id,msg)=>{sent.push({id,type:msg.type,text:msg.text});
        if(msg.type==='ALS_FETCH_USAGE')return {ok:true,...usage,at:Date.now()};
        if(msg.type==='ALS_CONTEXT_ON_DEMAND')return snapshot;
        if(msg.type==='ALS_PASTE_PROMPT')return {ok:true};
        return {ok:true};}},
    windows:{update:async()=>{}},
    scripting:{executeScript:async()=>[]},
    storage:{local:storage},
    notifications:{create:async(id,o)=>{notes.push({id,...o});return id;},clear:async()=>true,onClicked:{addListener:f=>events.click=f}}
  };
  const ctx=vm.createContext({chrome,console,Date,Promise,setTimeout,clearTimeout,fetch:async()=>({ok:false,json:async()=>({})})});
  ctx.globalThis=ctx;
  ctx.importScripts=(...files)=>{for(const f of files)vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx,{filename:f});};
  vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),ctx,{filename:'background.js'});
  return {state,events,alarms,sent,notes,created,ctx};
}
const settle=async(n=40)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r));};
const SNAPSHOT={conversation:'abc',messages:[
  {role:'user',text:'Refactor the payment module in src/payments.js and add unit tests for refunds.'},
  {role:'assistant',text:'I refactored src/payments.js. Next I will add tests for partial refunds and currency rounding.'}]};
test('limit used up → checkpoint saved, resume armed for the reset, nothing sent',async()=>{
  const resetFiveAt=Date.now()+2*HOUR;
  const h=backgroundHarness({usage:{five:1,week:40,scope:'s'.repeat(64),resetFiveAt,resetWeekAt:Date.now()+3*DAY},
    tabs:[{id:7,status:'complete',active:true,incognito:false,url:'https://chatgpt.com/c/abc-123'}],snapshot:SNAPSHOT});
  h.state.alsSettingsV04={onboarded:true,policy:'finish',autoEfficiency:true,autoContinue:true};
  h.events.message({type:'ALS_READER_READY'},{url:'https://chatgpt.com/c/abc-123',tab:{id:7}},()=>{});
  await settle(80);
  const r=h.state.alsResumeV15;
  assert.ok(r,'resume armed');
  assert.equal(r.status,'armed');assert.equal(r.window,'five');assert.equal(r.resetAt,resetFiveAt);
  assert.equal(r.conversationUrl,'https://chatgpt.com/c/abc-123');
  assert.match(r.text,/payments/i);
  assert.equal(h.alarms['als-resume'].when,resetFiveAt+60000);
  assert.equal(h.state.alsCheckpointsV10.at(-1).source,'auto-limit-reached');
  assert.ok(h.notes.some(n=>/limit used up/i.test(n.title)&&/Continue/.test(n.message)));
  assert.ok(!h.sent.some(s=>s.type==='ALS_PASTE_PROMPT'),'never pastes before the reset');
});
test('at reset: notification, click pastes the prompt into that chat (not sent) and clears resume',async()=>{
  const h=backgroundHarness({usage:{five:50,week:40,scope:'s'.repeat(64)},tabs:[{id:7,status:'complete',incognito:false,url:'https://chatgpt.com/c/abc-123'}],snapshot:SNAPSHOT});
  h.state.alsSettingsV04={autoContinue:false}; // the reminder-only way
  h.state.alsResumeV15={status:'armed',resetAt:Date.now()-1000,window:'five',text:'Continue the refactor…',goal:'Refactor payments',conversationUrl:'https://chatgpt.com/c/abc-123'};
  h.events.alarm({name:'als-resume'});await settle();
  assert.equal(h.state.alsResumeV15.status,'due');
  const note=h.notes.find(n=>n.id.startsWith('als-resume-'));
  assert.match(note.title,/5-hour limit has reset/);
  h.events.click(note.id);
  await new Promise(r=>setTimeout(r,1700));await settle();
  const paste=h.sent.find(s=>s.type==='ALS_PASTE_PROMPT');
  assert.equal(paste.id,7);assert.equal(paste.text,'Continue the refactor…');
  assert.equal(h.state.alsResumeV15,undefined);
});
test('auto-resume respects the setting and needs an open conversation',async()=>{
  const usage={five:1,week:40,scope:'s'.repeat(64),resetFiveAt:Date.now()+HOUR};
  const off=backgroundHarness({usage,tabs:[{id:7,status:'complete',incognito:false,url:'https://chatgpt.com/c/abc'}],snapshot:SNAPSHOT});
  off.state.alsSettingsV04={onboarded:true,autoResume:false};
  off.events.message({type:'ALS_READER_READY'},{url:'https://chatgpt.com/c/abc',tab:{id:7}},()=>{});await settle(80);
  assert.equal(off.state.alsResumeV15,undefined);
  const home=backgroundHarness({usage,tabs:[{id:7,status:'complete',incognito:false,url:'https://chatgpt.com/'}],snapshot:SNAPSHOT});
  home.events.message({type:'ALS_READER_READY'},{url:'https://chatgpt.com/',tab:{id:7}},()=>{});await settle(80);
  assert.equal(home.state.alsResumeV15,undefined);
});
test('v1.8.2 at reset: Continue is pressed in the saved chat (background tab), no paste, no focus',async()=>{
  const h=backgroundHarness({usage:{five:50,week:40,scope:'s'.repeat(64)},tabs:[{id:7,status:'complete',incognito:false,url:'https://chatgpt.com/c/abc-123'}],snapshot:SNAPSHOT});
  h.state.alsResumeV15={status:'armed',resetAt:Date.now()-1000,window:'five',text:'',goal:'Refactor payments',conversationUrl:'https://chatgpt.com/c/abc-123'};
  h.state.alsSettingsV04={onboarded:true,policy:'finish',autoEfficiency:true,autoContinue:true};
  h.events.alarm({name:'als-resume'});
  await new Promise(r=>setTimeout(r,3200));await settle();
  assert.ok(h.sent.some(s=>s.type==='ALS_CLICK_CONTINUE'&&s.id===7));
  assert.ok(!h.sent.some(s=>s.type==='ALS_PASTE_PROMPT'));
  assert.equal(h.state.alsResumeV15.status,'continued');
  assert.ok(h.notes.some(n=>/task continued/i.test(n.title)));
});
test('offline schedule sends one resume message instead of the generic reset',()=>{
  const h=backgroundHarness({usage:{five:50,week:40},tabs:[],snapshot:SNAPSHOT});
  const now=Date.now(),resetFiveAt=now+2*HOUR,resetWeekAt=now+3*DAY;
  const base={latest:{at:now,five:1,week:40},reader:{resetFiveAt,resetWeekAt},readings:[],events:[],mode:'normal'};
  const plain=h.ctx.buildOfflineSchedule(base,now).map(e=>e.key);
  assert.ok(plain.includes('reset-five'));
  const withResume=h.ctx.buildOfflineSchedule({...base,resume:{status:'armed',window:'five',resetAt:resetFiveAt,goal:'secret goal text'}},now);
  const keys=withResume.map(e=>e.key);
  assert.ok(keys.includes('resume'));assert.ok(!keys.includes('reset-five'));assert.ok(keys.includes('reset-week'));
  const msg=withResume.find(e=>e.key==='resume');
  assert.equal(msg.at,resetFiveAt+60000);
  assert.doesNotMatch(msg.text,/secret goal/,'chat content is not sent to the worker');
});

test('v1.8: a switch is only "useful" from 3 points, and uses the name shown in the picker',()=>{
  const cmp={rows:[{tier:'light',label:'Instant',five:2,week:1},{tier:'standard',label:'Auto',five:3,week:1.5},{tier:'thinking',label:'Thinking',five:9,week:4}]};
  const small=I.lighterSaving(cmp,'standard');
  assert.equal(small.useful,false,'1 point is not worth suggesting (normal chat)');
  const big=I.lighterSaving(cmp,'thinking',{light:'GPT-6.2 Sol Low'});
  assert.equal(big.useful,true);assert.equal(big.five,7);
  assert.equal(big.to,'GPT-6.2 Sol Low','Work wording, not "Instant"');
  assert.equal(I.lighterSaving(cmp,'thinking').to,'Instant','falls back to the generic name');
  assert.equal(I.USEFUL_SAVING,3);
});
test('v1.8.1: Work effort levels map to cost tiers',()=>{
  assert.equal(I.modelTier('6.2 Sol Low'),'light');
  assert.equal(I.modelTier('6.2 Sol Medium'),'standard');
  assert.equal(I.modelTier('6.2 Sol High'),'thinking');
  assert.equal(I.modelTier('6.2 Sol Extra High'),'pro');
  assert.equal(I.modelTier('6.2 Sol Max'),'pro');
});
test('v1.8.1: Work pill is found and its effort slider is lowered, never another slider',()=>{
  const c=fs.readFileSync(path.join(__dirname,'..','content.js'),'utf8');
  assert.match(c,/select model\|model seç\|/,'"Select model" / "6.2 Sol High" pill is recognized');
  assert.match(c,/sliderBefore=new Set\(visibleSliders\(\)\)/,'only a slider opened by the click');
  assert.match(c,/key:'ArrowLeft'/);
  assert.match(c,/already on the lowest effort/);
});
test('v1.8.1: Work pill is found page-wide only when its whole text is "<version> <name> <effort>"',()=>{
  const c=fs.readFileSync(path.join(__dirname,'..','content.js'),'utf8');
  const re=new RegExp(c.match(/const WORK_PILL=\/(.+)\/i;/)[1],'i');
  for(const ok of ['6.3 Astra Max','6.2 Sol High','GPT-6.2 Sol Low','Select model'])assert.ok(re.test(ok),ok);
  for(const no of ['6.3 Astra','Upgrade to Max','Share','Etsy satış hataları analizi','2 new messages high'])assert.ok(!re.test(no),no);
});
test('v1.8.1: switching asks inside the button, never with a browser dialog',()=>{
  const js=fs.readFileSync(path.join(__dirname,'..','panel.js'),'utf8');
  const fn=js.slice(js.indexOf('async function switchLighter'),js.indexOf("$('lighterModelBtn').addEventListener"));
  assert.doesNotMatch(fn,/confirm\(/);assert.match(fn,/Click again to switch/);
});
test('v1.8.1: page-structure diagnostics never include message text',()=>{
  const c=fs.readFileSync(path.join(__dirname,'..','content.js'),'utf8');
  const fn=c.slice(c.indexOf('function pageStructure'),c.indexOf("chrome.runtime.onMessage.addListener"));
  assert.doesNotMatch(fn,/textContent|innerHTML|outerHTML|el\.value|href/,'no text or links');
  assert.match(fn,/innerText\|\|''\)\.length/,'only text lengths');
});
test('v1.8.1: with several <main> areas the one with visible text is read (new ChatGPT shell)',()=>{
  const X=require(path.join(__dirname,'..','conversation-extract.js'));
  const el=(attrs,text,kids=[])=>({innerText:text,textContent:text,children:kids,getAttribute:k=>attrs[k]??null,closest:()=>null,
    querySelector:()=>null,querySelectorAll:sel=>sel.includes('data-message-author-role')?kids.filter(k=>k.getAttribute('data-message-author-role')):[],
    compareDocumentPosition:()=>4});
  const user=el({'data-message-author-role':'user'},'Why does my shop not sell?');
  const bot=el({'data-message-author-role':'assistant'},'First I will check how the shop looks to a buyer.');
  const hidden=el({},'',[]),visible=el({},'Why does my shop not sell? First I will check…',[user,bot]);
  const doc={querySelectorAll:sel=>/main/.test(sel)?[hidden,visible]:[],querySelector:sel=>/main/.test(sel)?hidden:null};
  const r=X.extract(doc,'c1');
  assert.deepEqual(r.messages.map(m=>m.role).sort(),['assistant','user'],'both messages found, not 0');
});
test('v1.8.1: new ChatGPT shell markers are read (user bubble, reply body)',()=>{
  const c=fs.readFileSync(path.join(__dirname,'..','conversation-extract.js'),'utf8');
  assert.match(c,/\[data-user-message-bubble\]/);
  assert.match(c,/\[data-chatgpt-assistant-response\] \[data-response-body\]/);
});

test('v1.8.2: cost preview — general estimate first, personal later; alarm crossing suggests a safe lower level',()=>{
  const L={five:24,week:80,at:Date.now()};
  const p=I.costPreview([],{band:'uncertain',tier:'pro',signals:[]},L,{fiveThreshold:20,weekThreshold:10});
  assert.equal(p.basis,'general');assert.equal(p.needed,3);
  assert.equal(p.crosses,'five','24% − ~6% goes below the 20% alarm');
  assert.ok(p.risky);assert.equal(p.suggest.tier,'thinking');assert.equal(p.suggest.safe,true);
  assert.ok(p.suggest.after.five>=20,'the suggested level keeps you above the alarm');
  const calm=I.costPreview([],{band:'uncertain',tier:'pro',signals:[]},{...L,five:60},{fiveThreshold:20});
  assert.equal(calm.risky,false);assert.equal(calm.suggest,null);
  const already=I.costPreview([],{band:'uncertain',tier:'pro',signals:[]},{...L,five:15},{fiveThreshold:20});
  assert.equal(already.crosses,null,'already below the alarm: no "you will cross it" warning');
  const off=I.costPreview([],{band:'uncertain',tier:'pro',signals:[]},L,{alarms:false});
  assert.equal(off.crosses,null,'alarms turned off');
  assert.equal(I.costPreview([],{},null).status,'no-data');
});
test('v1.8.2: Finish mode never sends, only changes the level, and is shown in the panel',()=>{
  const c=fs.readFileSync(path.join(__dirname,'..','content.js'),'utf8');
  const fm=c.slice(c.indexOf('// ---- v1.8.2 Cost preview'),c.indexOf(' function showFit('));
  assert.doesNotMatch(fm,/send-button|submit-prompt|\.submit\(|requestSubmit|key:'Enter'/,'never presses Send');
  assert.match(fm,/getDraft\(\)\)return/,'never changes the level while the user is typing');
  assert.match(fm,/exactly the user's own level, never past it/);
  const html=fs.readFileSync(path.join(__dirname,'..','panel.html'),'utf8');
  for(const id of ['finishPill','finishStatus','finishOffBtn','learnStatus'])assert.match(html,new RegExp(`id="${id}"`));
  assert.match(html,/id="planCard" hidden/,'Save Limit plan card is retired');
});

test('v1.8.2: at reset ChatGPT\'s own Continue is pressed in the saved chat; nothing is typed',()=>{
  const b=fs.readFileSync(path.join(__dirname,'..','background.js'),'utf8');
  const fire=b.slice(b.indexOf('async function fireResume('),b.indexOf('function waitForTab('));
  assert.match(fire,/ALS_CLICK_CONTINUE/);
  assert.doesNotMatch(fire,/ALS_PASTE_PROMPT/,'the prompt is only pasted when the user clicks the notice');
  assert.match(fire,/active:false/,'the chat opens without stealing focus');
  assert.match(fire,/attempts<4/,'tries again a few times, then falls back to the reminder');
  assert.match(b,/als-resume-\(armed\|done\)/,'clicking the "continued" notice does not paste again');
  const c=fs.readFileSync(path.join(__dirname,'..','content.js'),'utf8');
  const cc=c.slice(c.indexOf('const CONTINUE_RE'),c.indexOf('// v1.8.1 diagnostics'));
  assert.match(cc,/#ai-limitscope-root,nav,aside/,'never a menu or sidebar button');
  assert.doesNotMatch(cc,/execCommand|insertText|\.value\s*=|requestSubmit/,'types nothing');
  const re=new RegExp(cc.match(/CONTINUE_RE=\/(.+?)\/i;/)[1],'i');
  for(const ok of ['Continue','Devam et','Continue generating','Resume'])assert.ok(re.test(ok),ok);
  for(const no of ['Continue in new chat','Copy','Send','Continue with Google'])assert.ok(!re.test(no),no);
});

test('v1.8.2: a prompt asking for many outputs is priced per item × count, not by small "similar" tasks',()=>{
  const E=require('../engine.js');
  assert.equal(E.analyzePrompt('bana 1000 tane hayvan görseli hazırla').scale,1000);
  assert.equal(E.analyzePrompt('1.000 adet ürün açıklaması yaz').scale,1000);
  assert.equal(E.analyzePrompt('write 500 product descriptions').scale,500);
  assert.equal(E.analyzePrompt('bin tane logo').scale,1000);
  assert.equal(E.analyzePrompt('2025 yılı için rapor hazırla').scale,0,'a year is not a quantity');
  assert.equal(E.analyzePrompt('merhaba').scale,0);
  // 31 small past media tasks (~0.5% each) must not make 1000 images look cheap.
  const small=Array.from({length:31},(_,i)=>({category:'media',complexity:'uncertain',tier:'thinking',scale:0,five:0.5,week:0.1}));
  const a={...E.analyzePrompt('bana 1000 tane hayvan görseli hazırla'),tier:'thinking'};
  const f=I.fitEstimate(small,a,{five:79,week:97});
  assert.equal(f.verdict,'unlikely');assert.ok(f.estimate.five.mid>79);assert.match(f.message,/1000/);
  // learned per item once there are sized tasks
  const sized=[{scale:10,five:2,week:0.3},{scale:20,five:4,week:0.6},{scale:5,five:1,week:0.15}].map(c=>({...c,category:'media',complexity:'high',tier:'thinking'}));
  const g=I.fitEstimate(sized,{...a,scale:50},{five:79,week:97});
  assert.equal(g.scaleBasis,'personal');assert.ok(Math.abs(g.estimate.five.mid-10)<0.01,'0.2% per item × 50');
  const p=I.costPreview(small,a,{five:79,week:97,at:Date.now()},{fiveThreshold:20});
  assert.ok(p.risky);assert.equal(p.suggest.safe,false,'no level fits: the page says split it instead of offering a lower level');
});

test('v1.9: the app keeps the user above their own limits by itself; info is one line; undo is the only control',()=>{
  const c=fs.readFileSync(path.join(__dirname,'..','content.js'),'utf8');
  assert.match(c,/function scheduleAuto\(/);
  assert.match(c,/getDraft\(\)!==draft\|\|isResponding\(\)/,'only after typing stopped and never during a reply');
  assert.match(c,/undone\.has\(draft\)/,'after Undo it does not lower again for that prompt');
  assert.match(c,/settings\.autoEfficiency===true/);
  assert.doesNotMatch(c,/alarms:settings\.lowLimitAlerts/,'limits apply even with notifications off');
  const html=fs.readFileSync(path.join(__dirname,'..','panel.html'),'utf8');
  assert.match(html,/<h2>My limits<\/h2>/);assert.match(html,/name="policy" value="finish"/);
  assert.doesNotMatch(html,/autoContinueToggle/,'no switch for continuing after reset');
});

test('v1.10: a first-run question sets the rule and limits once; clutter is retired out of sight',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','panel.html'),'utf8');
  const js=fs.readFileSync(path.join(__dirname,'..','panel.js'),'utf8');
  assert.match(html,/id="onboardCard" hidden/);
  for(const v of ['finish','continue','ask'])assert.match(html,new RegExp(`name="obPolicy" value="${v}"`));
  assert.match(js,/onboarded:true/);assert.match(js,/autoEfficiency:policy==='finish',autoContinue:policy!=='ask'/);
  const retired=html.slice(html.indexOf('id="retired" hidden'));
  for(const id of ['fitSection','planCard','checkpointBtn','autoUsageToggle','autoResumeToggle','learningSummary','riskUsefulBtn'])
    assert.ok(retired.includes(`id="${id}"`),id+' is retired');
  assert.match(html,/id="awayCard" hidden/);
});
