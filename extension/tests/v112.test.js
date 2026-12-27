'use strict';
const test=require('node:test');const assert=require('node:assert');const fs=require('fs');const os=require('os');const path=require('path');const vm=require('vm');
const root=path.join(__dirname,'..');const HOUR=3600000;
const TOKEN='123456789:'+'A'.repeat(30),URL_='https://chatgpt.com/c/abc-123';
// Runs background.js from `dir` (source or store build) with fake extension APIs.
function run(dir,{settings,telegram=false,five=1}={}){
  const state={},ev={},alarms={},sent=[],tg=[],notes=[];
  if(settings)state.alsSettingsV04=settings;
  if(telegram)state.alsTelegramV12={enabled:true,botToken:TOKEN,chatId:'12345'};
  const list=k=>Array.isArray(k)?k:[k],on=n=>({addListener:f=>{ev[n]=f;},removeListener(){}});
  const chrome={runtime:{id:'x',getManifest:()=>JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')),onInstalled:on('installed'),onStartup:on('startup'),onMessage:on('message')},
    alarms:{get:async n=>alarms[n]||null,create:async(n,a)=>{alarms[n]=a;},clear:async n=>{delete alarms[n];return true;},onAlarm:on('alarm')},
    sidePanel:{setPanelBehavior:async()=>{},open:async()=>{}},windows:{update:async()=>{}},scripting:{executeScript:async()=>[]},
    tabs:{onActivated:on('act'),onUpdated:on('upd'),query:async()=>[{id:7,status:'complete',url:URL_}],get:async id=>({id,status:'complete',url:URL_}),update:async id=>({id}),create:async p=>({id:9,...p}),
      reload:async()=>{sent.push('RELOAD');},
      sendMessage:async(id,m)=>{sent.push(m.type);
        if(m.type==='ALS_CLICK_CONTINUE')return {ok:false,reason:'continue-not-found',seen:['New chat','Upgrade']};
        if(m.type==='ALS_FETCH_USAGE')return {ok:true,five,week:60,at:Date.now(),scope:'s'.repeat(64),resetFiveAt:Date.now()+2*HOUR,resetWeekAt:Date.now()+80*HOUR};
        if(m.type==='ALS_CONTEXT_ON_DEMAND')return {conversation:'abc',messages:[{role:'user',text:'Refactor the payment module in src/payments.js and add tests.'},{role:'assistant',text:'Done with the refactor, next I will add tests.'}]};
        return {ok:true};}},
    storage:{local:{get:async k=>Object.fromEntries((k===null?Object.keys(state):list(k)).filter(x=>x in state).map(x=>[x,state[x]])),set:async d=>{Object.assign(state,d);},remove:async k=>{for(const x of list(k))delete state[x];}},onChanged:on('changed')},
    permissions:{contains:async()=>true},idle:{setDetectionInterval(){},onStateChanged:on('idle')},
    notifications:{create:async(id,o)=>{notes.push({id,...o});return id;},clear:async()=>true,onClicked:on('click')}};
  const ctx=vm.createContext({chrome,console,Date,Promise,setTimeout,clearTimeout,URL,fetch:async(u,o)=>{tg.push({u,body:o?.body||''});return {ok:true,json:async()=>({ok:true,result:[]})};}});
  ctx.globalThis=ctx;ctx.importScripts=(...f)=>{for(const x of f)vm.runInContext(fs.readFileSync(path.join(dir,x),'utf8'),ctx,{filename:x});};
  vm.runInContext(fs.readFileSync(path.join(dir,'background.js'),'utf8'),ctx,{filename:'background.js'});
  return {state,ev,alarms,sent,tg,notes};
}
const settle=async(n=80)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r));};
const ready=async h=>{h.ev.message({type:'ALS_READER_READY'},{url:URL_,tab:{id:7}},()=>{});await settle();};
const FINISH={onboarded:true,policy:'finish',autoEfficiency:true,autoContinue:true};
let built;const store=async()=>built||(built=(await import('../../tools/build-store.mjs')).build(fs.mkdtempSync(path.join(os.tmpdir(),'als-store-'))));
test.after(()=>{if(built)fs.rmSync(built,{recursive:true,force:true});});

test('v1.12 before the first question is answered no chat is read and nothing is armed',async()=>{
  const h=run(root);await ready(h);
  assert.ok(h.sent.includes('ALS_FETCH_USAGE'));assert.ok(!h.sent.includes('ALS_CONTEXT_ON_DEMAND'));assert.equal(h.state.alsResumeV15,undefined);
  const html=fs.readFileSync(path.join(root,'panel.html'),'utf8');
  assert.doesNotMatch(html,/name="obPolicy"[^>]*checked/,'no rule is preselected');assert.match(html,/id="obSave"[^>]*disabled/);
});
test('v1.12 the reset reminder never sends chat text to Telegram',async()=>{
  const h=run(root,{telegram:true,five:50,settings:{onboarded:true,policy:'ask',autoEfficiency:false,autoContinue:false}});
  h.state.alsResumeV15={status:'armed',resetAt:Date.now()-1000,window:'five',text:'x',goal:'secret goal text',conversationUrl:URL_};
  h.ev.alarm({name:'als-resume'});await settle();
  assert.ok(h.notes.some(n=>/secret goal/.test(n.message)),'shown locally');
  const msgs=h.tg.filter(c=>/sendMessage/.test(c.u));assert.ok(msgs.some(c=>/has reset/.test(c.body)));assert.ok(!msgs.some(c=>/secret goal/.test(c.body)));
});
test('v1.12 store edition: only needed permissions, no helper, no leftovers',async()=>{
  const dir=await store(),m=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
  assert.deepEqual([...m.permissions].sort(),['alarms','idle','notifications','scripting','sidePanel','storage']);
  assert.deepEqual(m.optional_host_permissions,['https://api.telegram.org/*']);assert.deepEqual(m.host_permissions,['https://chatgpt.com/*']);
  assert.ok(m.description.length<=132);assert.ok(m.name.length<=75);
  assert.deepEqual(fs.readdirSync(dir).filter(f=>!/\.(js|html|css)$/.test(f)).sort(),['icons','manifest.json']);
  for(const f of fs.readdirSync(dir).filter(f=>/\.(js|html)$/.test(f)))
    assert.doesNotMatch(fs.readFileSync(path.join(dir,f),'utf8'),/store:(cut|end)|store\+|connectNative|chrome\.downloads|workers\.dev|\.exe\b|Run anyway/,f);
  const js=fs.readFileSync(path.join(dir,'panel.js'),'utf8'),html=fs.readFileSync(path.join(dir,'panel.html'),'utf8');
  for(const [,id] of js.matchAll(/\$\('([\w-]+)'\)/g))assert.ok(html.includes(`id="${id}"`),`panel element #${id}`);
});
test('v1.12 store edition worker runs: usage read, limit out → resume armed, Telegram out message',async()=>{
  const h=run(await store(),{telegram:true,settings:FINISH});await ready(h);
  assert.equal(h.state.alsUsageV04.live.five,1);assert.equal(h.state.alsResumeV15.status,'armed');
  assert.ok(h.tg.length&&h.tg.every(c=>c.u.startsWith('https://api.telegram.org/')));assert.ok(!h.tg.some(c=>/payments/.test(c.body)));
  h.ev.alarm({name:Object.keys(h.alarms)[0]});await settle();
});
// Runs the real finishTick from content.js with stubs around it.
async function tick({finish=null,five,settings}){
  const src=fs.readFileSync(path.join(root,'content.js'),'utf8');
  const fn=src.slice(src.indexOf('async function finishTick('),src.indexOf(' setInterval(()=>finishTick(false),60000);'));
  const calls=[],saved={};
  const ctx=vm.createContext({finish,settings,calls,saved,finishBusy:false,lastFinishTick:0,lastSeenLabel:'',FINISH:'f',now:Date.now,Number,
    isResponding:()=>false,getDraft:()=>'',freshLatest:()=>({five,week:53}),currentModelLabel:()=>'6.3 Astra Max',currentTier:()=>'pro',getConversation:()=>'abc',
    switchToLighterModel:async()=>{calls.push('lower');return {ok:true,to:'6.3 Astra Extra High'};},raiseEffort:async()=>{calls.push('raise');return {ok:true};},
    chrome:{storage:{local:{get:async()=>({}),set:async d=>Object.assign(saved,d)}}}});
  await vm.runInContext(`${fn};finishTick(true)`,ctx);return {calls,saved};
}
test('v1.12.1 below the limit the level is lowered after a reply, also the very first time',async()=>{
  const first=await tick({five:18,settings:{autoEfficiency:true,fiveThreshold:20,weekThreshold:10}});
  assert.deepEqual(first.calls,['lower']);assert.equal(first.saved.f.on,true);assert.equal(first.saved.f.originalLabel,'6.3 Astra Max');
  assert.deepEqual((await tick({five:39,settings:{autoEfficiency:true,fiveThreshold:20,weekThreshold:10}})).calls,[]);
  assert.deepEqual((await tick({five:18,settings:{autoEfficiency:false,fiveThreshold:20,weekThreshold:10}})).calls,[]);
});
test('v1.12.2 no task when the limit ran out: nothing to continue, no alert, no reload',async()=>{
  const h=run(root,{settings:FINISH});await ready(h);
  assert.equal(h.state.alsResumeV15.midTask,false);h.state.alsResumeV15.resetAt=Date.now()-1000;const before=h.notes.length;
  h.ev.alarm({name:'als-resume'});await new Promise(r=>setTimeout(r,3200));await settle();
  assert.equal(h.state.alsResumeV15.status,'nothing');assert.equal(h.notes.length,before);assert.ok(!h.sent.includes('RELOAD'));
});
test('v1.12.2 a task was running: keeps trying, and only the first try reloads the page',async()=>{
  const h=run(root,{settings:FINISH});h.state.alsActivityV04={at:Date.now()-30000,status:'responding'};await ready(h);
  assert.equal(h.state.alsResumeV15.midTask,true);h.state.alsResumeV15={...h.state.alsResumeV15,attempts:1,resetAt:Date.now()-1000};
  h.ev.alarm({name:'als-resume'});await new Promise(r=>setTimeout(r,3200));await settle();
  assert.equal(h.state.alsResumeV15.status,'retrying');assert.equal(h.state.alsResumeV15.attempts,2);assert.ok(!h.sent.includes('RELOAD'));
});
test('v1.12.3 the widget returns when the page drops it, also after the body is replaced',()=>{
  const src=fs.readFileSync(path.join(root,'content.js'),'utf8'),i=src.indexOf(' function keepOnPage(){');
  const fn=src.slice(i,src.indexOf('\n }\n',i)+3),log=[];
  const doc={body:'new',documentElement:{append:()=>{log.push('append');widget.isConnected=true;}}},widget={isConnected:false};
  const ctx=vm.createContext({document:doc,root:widget,watched:'old',alive:()=>ctx.up,up:true,place(){},redraw(){},observer:{disconnect(){log.push('off');},observe:b=>log.push('watch '+b)}});
  vm.runInContext(fn+';keepOnPage();keepOnPage();',ctx);assert.deepEqual(log,['off','watch new','append']);
  widget.isConnected=false;ctx.up=false;vm.runInContext('keepOnPage()',ctx);assert.equal(log.length,3,'an orphaned copy stays away');
  assert.match(src,/setInterval\(keepOnPage,1500\)/);
});
