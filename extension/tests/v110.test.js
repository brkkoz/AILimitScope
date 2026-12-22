'use strict';
// v1.10: away mode, return summary, Telegram buttons (a fake Telegram, no network).
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const settle=async(n=60)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r));};
const TOKEN='123456:'+'A'.repeat(30),CHAT='777';
function harness({updates=[],tabs=[{id:7,status:'complete',url:'https://chatgpt.com/c/abc'}]}={}){
  const state={alsTelegramV12:{enabled:true,botToken:TOKEN,chatId:CHAT}},events={},alarms={},sent=[],notes=[],tg=[];
  const storage={get:async k=>{const o={};for(const x of [].concat(k))if(Object.hasOwn(state,x))o[x]=state[x];return o;},
    set:async d=>Object.assign(state,d),remove:async k=>{for(const x of [].concat(k))delete state[x];}};
  const chrome={runtime:{id:'ext',onInstalled:{addListener:()=>{}},onStartup:{addListener:()=>{}},onMessage:{addListener:f=>events.message=f}},
    alarms:{get:async n=>alarms[n]||null,create:async(n,a)=>{alarms[n]=a;},clear:async n=>{delete alarms[n];return true;},onAlarm:{addListener:f=>events.alarm=f}},
    idle:{setDetectionInterval:()=>{},onStateChanged:{addListener:f=>events.idle=f}},
    permissions:{contains:async()=>true},
    sidePanel:{setPanelBehavior:async()=>{}},
    tabs:{onActivated:{addListener:()=>{}},onUpdated:{addListener:()=>{},removeListener:()=>{}},query:async()=>tabs,get:async id=>({...tabs.find(t=>t.id===id)}),
      sendMessage:async(id,msg)=>{sent.push({id,type:msg.type});return msg.type==='ALS_STOP_REPLY'?{stopped:true}:{ok:true};}},
    windows:{update:async()=>{}},scripting:{executeScript:async()=>[]},
    storage:{local:storage,onChanged:{addListener:f=>{const prev=events.changed;events.changed=(c,a)=>{prev?.(c,a);f(c,a);};}}},
    notifications:{create:async(id,o)=>{notes.push({id,...o});return id;},clear:async()=>true,onClicked:{addListener:()=>{}}}};
  const fetch=async(url,opts)=>{const m=String(url).match(/api\.telegram\.org\/bot[^/]+\/(\w+)/);
    if(!m)return {ok:false,json:async()=>({})};
    const body=JSON.parse(opts?.body||'{}');tg.push({method:m[1],body});
    const result=m[1]==='getUpdates'?updates.filter(u=>u.update_id>=(body.offset||0)):m[1]==='sendMessage'?{message_id:tg.length}:true;
    return {ok:true,json:async()=>({ok:true,result})};};
  const ctx=vm.createContext({chrome,console,Date,Promise,setTimeout,clearTimeout,fetch,navigator:{language:'tr-TR'}});
  ctx.globalThis=ctx;
  ctx.importScripts=(...f)=>{for(const x of f)vm.runInContext(fs.readFileSync(path.join(root,x),'utf8'),ctx,{filename:x});};
  vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),ctx,{filename:'background.js'});
  return {state,events,alarms,sent,notes,tg};
}
const press=(id,data,chat=CHAT)=>({update_id:id,callback_query:{id:'cq'+id,data,message:{message_id:5,chat:{id:Number(chat)}}}});

test('Telegram polling starts when Telegram is set up',async()=>{
  const h=harness();await settle();
  assert.ok(h.alarms['als-tg-poll'],'polls every 30 s');
});
test('"Stop" from the user’s chat presses ChatGPT’s stop and cancels the continue at reset',async()=>{
  const h=harness({updates:[press(10,'als:stop')]});await settle();
  h.state.alsResumeV15={status:'armed',resetAt:Date.now()+3600000,window:'five',conversationUrl:'https://chatgpt.com/c/abc'};
  h.events.alarm({name:'als-tg-poll'});await settle();
  assert.ok(h.sent.some(s=>s.type==='ALS_STOP_REPLY'));
  assert.equal(h.state.alsResumeV15.status,'cancelled');
  assert.equal(h.state.alsTaskOverrideV110.mode,'stop');
  assert.equal(h.state.alsTgOffsetV110,11,'the press is consumed');
  assert.ok(h.tg.some(c=>c.method==='answerCallbackQuery'));
  assert.ok(h.tg.some(c=>c.method==='sendMessage'&&/durduruldu/.test(c.body.text)));
});
test('presses from any other chat are ignored',async()=>{
  const h=harness({updates:[press(3,'als:stop','999')]});await settle();
  h.events.alarm({name:'als-tg-poll'});await settle();
  assert.ok(!h.sent.some(s=>s.type==='ALS_STOP_REPLY'));
  assert.equal(h.state.alsTaskOverrideV110,undefined);
});
test('rule can be changed from Telegram; it sets the efficiency and continue switches',async()=>{
  const h=harness({updates:[press(1,'als:rule:ask')]});await settle();
  h.events.alarm({name:'als-tg-poll'});await settle();
  const s=h.state.alsSettingsV04;
  assert.equal(s.policy,'ask');assert.equal(s.autoEfficiency,false);assert.equal(s.autoContinue,false);
});
test('status answers with limits, task and rule; free text never reaches ChatGPT',async()=>{
  const h=harness({updates:[{update_id:1,message:{chat:{id:Number(CHAT)},text:'/durum'}},{update_id:2,message:{chat:{id:Number(CHAT)},text:'write me a poem'}}]});await settle();
  h.state.alsSettingsV04={onboarded:true,policy:'finish',autoEfficiency:true,autoContinue:true};
  h.state.alsUsageV04={live:{at:Date.now(),five:42,week:80}};
  h.events.alarm({name:'als-tg-poll'});await settle();
  const msg=h.tg.filter(c=>c.method==='sendMessage');
  assert.equal(msg.length,1);assert.match(msg[0].body.text,/5 saatlik: %42/);assert.match(msg[0].body.text,/Kural: Görevi bitir/);
  assert.ok(!h.sent.some(s=>/PASTE|SEND/.test(s.type)));
});
test('away: events are logged and one summary is shown on return',async()=>{
  const h=harness();await settle();
  await h.events.idle('locked');await settle();
  assert.equal(h.state.alsAwayV110.away,true);
  h.events.changed({alsFinishModeV18:{oldValue:null,newValue:{on:true,note:'stepped',label:'6.3 High',originalLabel:'6.3 Max'}}},'local');await settle();
  h.events.changed({alsFinishModeV18:{oldValue:{note:'stepped'},newValue:{on:false,note:'restored',label:'6.3 Max'}}},'local');await settle();
  await h.events.idle('active');await settle();
  const n=h.notes.find(x=>x.id.startsWith('als-away'));
  assert.ok(n,'summary on return');assert.match(n.message,/6\.3 Max → 6\.3 High/);assert.match(n.message,/ayarın geri geldi/);
  assert.equal(h.state.alsAwayV110.away,false);assert.equal(h.state.alsAwayV110.lastSummary.log.length,2);
  assert.ok(h.tg.some(c=>c.method==='sendMessage'&&/Sen yokken/.test(c.body.text)),'also on Telegram');
});
test('nothing is logged while the user is at the computer',async()=>{
  const h=harness();await settle();
  h.events.changed({alsFinishModeV18:{oldValue:null,newValue:{on:true,note:'stepped',label:'High'}}},'local');await settle();
  await h.events.idle('active');await settle();
  assert.ok(!h.notes.some(x=>x.id.startsWith('als-away')));
});
test('manifest asks for the idle permission',()=>{
  assert.ok(JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8')).permissions.includes('idle'));
});
