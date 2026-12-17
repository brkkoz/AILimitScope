const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const background=fs.readFileSync(path.resolve(__dirname,'../background.js'),'utf8');
async function scenario({original={},reply={ok:true,five:81,week:94,scope:'a'.repeat(64)},tabs=[{id:15,status:'complete',active:true,incognito:false,url:'https://chatgpt.com/'}],readerMissing=false}={}){
 const state=structuredClone(original);const events={};const createdAlarms={};let messages=0;let response=reply;const notifications=[];const injected=[];let missing=readerMissing;
 const storage={get:async(keys)=>{const out={};for(const k of Array.isArray(keys)?keys:[keys])if(Object.hasOwn(state,k))out[k]=state[k];return out;},
   set:async(data)=>Object.assign(state,data),remove:async(keys)=>{for(const k of Array.isArray(keys)?keys:[keys])delete state[k];}};
 const chrome={
  runtime:{id:'ext-id',onInstalled:{addListener:f=>events.installed=f},onStartup:{addListener:f=>events.startup=f},onMessage:{addListener:f=>events.message=f}},
  alarms:{get:async(name)=>createdAlarms[name]?{name,...createdAlarms[name]}:null,create:async(name,args)=>{createdAlarms[name]=args;},onAlarm:{addListener:f=>events.alarm=f}},
  sidePanel:{setPanelBehavior:async()=>{},open:async()=>{}},
  tabs:{onActivated:{addListener:f=>events.tabActivated=f},onUpdated:{addListener:f=>events.tabUpdated=f},query:async()=>tabs,sendMessage:async()=>{if(missing)throw new Error('Receiving end does not exist');messages++;return {...response,at:Date.now()};}},
  scripting:{executeScript:async(opts)=>{injected.push(opts);missing=false;return [];}},
  storage:{local:storage},notifications:{create:async(id,opts)=>{notifications.push({id,...opts});return id;}}
 };
 vm.runInNewContext(background,{chrome,console,Date,Promise,setTimeout}, {filename:'background.js'});
 assert.equal(typeof events.message,'function');
 events.message({type:'ALS_READER_READY'},{url:'https://chatgpt.com/c/123',tab:{id:15}},()=>{});
 // Allow asynchronous get/set/message pipeline to settle.
 for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));
 if(readerMissing)await new Promise(r=>setTimeout(r,500));
 return {state,get messages(){return messages;},events,createdAlarms,notifications,injected,setReply:v=>{response=v;}};
}
test('worker stores automatic 5-hour/week observations from existing tab',async()=>{
 const x=await scenario();
 assert.equal(x.state.alsUsageV04.readings.length,1);
 assert.equal(x.state.alsUsageV04.readings[0].source,'authenticated-session');
 assert.equal(x.state.alsUsageV04.readings[0].five,81);
 assert.equal(x.state.alsReaderV05.code,'ok');
 assert.equal(x.state.alsUsageV04.readings.length,1);
});
test('worker archives old visible-page readings before the first auto measurement',async()=>{
 const x=await scenario({original:{alsUsageV04:{readings:[{at:1000,five:42,week:56,source:'visible-usage'}]}}});
 assert.equal(x.state.alsArchivedUsageV04.length,1);
 assert.equal(x.state.alsUsageV04.readings.length,1);
 assert.equal(x.state.alsUsageV04.readings[0].five,81);
});
test('worker isolates a new account instead of blending old measurements',async()=>{
 const x=await scenario({original:{
   alsReaderV05:{scope:'b'.repeat(64),lastAttemptAt:0,nextAllowedAt:0},
   alsUsageV04:{readings:[{at:1000,five:41,week:68,source:'authenticated-session'}]}}});
 assert.equal(x.state.alsArchivedUsageV04.length,1);
 assert.equal(x.state.alsUsageV04.readings.length,1);
 assert.equal(x.state.alsUsageV04.readings[0].week,94);
 assert.equal(x.state.alsReaderV05.scope,'a'.repeat(64));
});
test('worker clears stale balances when user signs out',async()=>{
 const x=await scenario({reply:{ok:false,code:'sign-in'},original:{alsUsageV04:{readings:[{at:1000,five:90,week:60,source:'authenticated-session'}]}}});
 assert.equal(Object.hasOwn(x.state,'alsUsageV04'),false);
 assert.equal(x.state.alsReaderV05.code,'sign-in');
});
test('rate-limits are obeyed without refreshing again immediately',async()=>{
 const x=await scenario({reply:{ok:false,code:'rate-limited',retryAfter:1800}});
 assert.equal(x.state.alsReaderV05.code,'rate-limited');
 assert.ok(x.state.alsReaderV05.nextAllowedAt-Date.now()>25*60000);
 x.events.message({type:'ALS_READER_READY'},{url:'https://chatgpt.com/',tab:{id:15}},()=>{});
 for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));
 assert.equal(x.messages,1);
});
test('without a ChatGPT tab no network access is attempted',async()=>{
 const x=await scenario({tabs:[]});
 assert.equal(x.state.alsReaderV05.code,'no-tab');assert.equal(x.messages,0);
});
test('the automatic reader can be disabled in settings',async()=>{
 const x=await scenario({original:{alsSettingsV04:{autoUsage:false}}});
 assert.equal(x.state.alsReaderV05.code,'disabled');assert.equal(x.messages,0);
});

test('worker stores independently verified reset times',async()=>{
 const t=Date.now(),x=await scenario({reply:{ok:true,five:41,week:87,
   resetFiveAt:t+3*3600000,resetWeekAt:t+2*86400000,scope:'a'.repeat(64)}});
 assert.equal(x.state.alsReaderV05.resetFiveAt,t+3*3600000);
 assert.equal(x.state.alsReaderV05.resetWeekAt,t+2*86400000);
});
test('worker refuses invalid reset timestamp without inventing one',async()=>{
 const x=await scenario({reply:{ok:true,five:41,week:87,
   resetFiveAt:NaN,resetWeekAt:Date.now()+10*86400000,scope:'a'.repeat(64)}});
 assert.equal(x.state.alsReaderV05.resetFiveAt,null);
 assert.equal(x.state.alsReaderV05.resetWeekAt,null);
});

// v0.6.1 regression tests: background polling must recover without user clicking Refresh.
test('transient reader failure schedules bounded retry and makes status visible',async()=>{
 const x=await scenario({reply:{ok:false,code:'unavailable'}});
 assert.equal(x.state.alsReaderV05.code,'unavailable');
 assert.ok(x.createdAlarms['als-session-retry']?.when>=Date.now()+50000);
 assert.ok(x.createdAlarms['als-session-retry']?.when<=Date.now()+9*60000);
});
test('extension update resets inherited transient backoff and retries a fresh tab',async()=>{
 const x=await scenario({original:{alsReaderV05:{code:'network',nextAllowedAt:Date.now()+20*60000,lastAttemptAt:Date.now()}}});
 assert.equal(x.messages,0);
 await x.events.installed({reason:'update'});
 for(let i=0;i<10;i++) await new Promise(r=>setImmediate(r));
 assert.equal(x.state.alsReaderV05.code,'ok');
 assert.equal(x.state.alsUsageV04.readings.length,1);
});

test('visible ChatGPT heartbeat also triggers auto usage read when cooldown has passed',async()=>{
 const x=await scenario();
 assert.equal(x.messages,1);
 // A heartbeat immediately after success must not cause another usage request.
 x.events.message({type:'ALS_READER_HEARTBEAT'},{url:'https://chatgpt.com/c/123',tab:{id:15}},()=>{});
 for(let i=0;i<7;i++) await new Promise(r=>setImmediate(r));
 assert.equal(x.messages,1);
});
test('the established automatic alarm remains scheduled across startup calls',async()=>{
 const x=await scenario();
 const alarm=x.createdAlarms['als-session-poll'];
 assert.equal(alarm.periodInMinutes,0.5);
 x.events.startup();
 for(let i=0;i<7;i++) await new Promise(r=>setImmediate(r));
 assert.deepEqual(x.createdAlarms['als-session-poll'],alarm);
});


async function tick(x){
 x.state.alsReaderV05.lastAttemptAt=0;
 x.state.alsReaderV05.nextAllowedAt=0;
 x.events.alarm({name:'als-session-poll'});
 for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));
}
test('v0.7 default thresholds are independent: only 5-hour below 20% notifies',async()=>{
 const x=await scenario({reply:{ok:true,five:19,week:84,scope:'a'.repeat(64)}});
 assert.equal(x.notifications.length,1);
 assert.match(x.notifications[0].title,/5-hour/);
 assert.match(x.notifications[0].message,/19% remaining/);
 assert.equal(x.state.alsLowLimitAlertStateV07.windows.five.alerted,true);
 assert.equal(x.state.alsLowLimitAlertStateV07.windows.week.alerted,false);
 await tick(x);
 assert.equal(x.notifications.length,1,'same low window must never notify on each 2-minute poll');
});
test('custom 5-hour and weekly thresholds apply separately',async()=>{
 const x=await scenario({original:{alsSettingsV04:{fiveThreshold:35,weekThreshold:80,lowLimitAlerts:true}},
   reply:{ok:true,five:33,week:78,scope:'a'.repeat(64)}});
 assert.equal(x.notifications.length,2);
 assert.match(x.notifications[0].title,/5-hour/);
 assert.match(x.notifications[1].title,/weekly/);
});
test('disabling low-limit alerts suppresses low-limit notifications',async()=>{
 const x=await scenario({original:{alsSettingsV04:{lowLimitAlerts:false}},
   reply:{ok:true,five:2,week:1,scope:'a'.repeat(64)}});
 assert.equal(x.notifications.length,0);
});
test('normalization re-arms only after recovery above threshold',async()=>{
 const x=await scenario({reply:{ok:true,five:19,week:90,scope:'a'.repeat(64)}});
 assert.equal(x.notifications.length,1);
 x.setReply({ok:true,five:55,week:90,scope:'a'.repeat(64)});
 await tick(x);
 assert.equal(x.state.alsLowLimitAlertStateV07.windows.five.alerted,false);
 x.setReply({ok:true,five:18,week:90,scope:'a'.repeat(64)});
 await tick(x);
 assert.equal(x.notifications.length,2);
});
test('minute-level reset timestamp drift does not repeatedly re-arm alerts',async()=>{
 const now=Date.now(),x=await scenario({reply:{ok:true,five:19,week:91,scope:'a'.repeat(64),
   resetFiveAt:now+3*3600000}});
 assert.equal(x.notifications.length,1);
 x.setReply({ok:true,five:18,week:91,scope:'a'.repeat(64),resetFiveAt:now+3*3600000+30000});
 await tick(x);
 assert.equal(x.notifications.length,1);
});
test('changing account scope must not carry old alert latch across accounts',async()=>{
 const x=await scenario({reply:{ok:true,five:19,week:91,scope:'a'.repeat(64)}});
 assert.equal(x.notifications.length,1);
 x.setReply({ok:true,five:18,week:91,scope:'b'.repeat(64)});
 await tick(x);
 assert.equal(x.notifications.length,2);
 assert.equal(x.state.alsLowLimitAlertStateV07.scope,'b'.repeat(64));
});
test('a new reset cycle re-arms a low-limit alert without needing a high balance sample',async()=>{
 const now=Date.now();
 const x=await scenario({reply:{ok:true,five:19,week:89,scope:'a'.repeat(64),resetFiveAt:now+2*3600000}});
 assert.equal(x.notifications.length,1);
 x.setReply({ok:true,five:18,week:89,scope:'a'.repeat(64),resetFiveAt:now+7*3600000});
 await tick(x);
 assert.equal(x.notifications.length,2);
});

test('v1.0 task signals store only safe metadata and isolate by account scope',async()=>{
 const x=await scenario();
 const at=Date.now();
 x.events.message({type:'ALS_TASK_EVENT',at,taskId:'conversation-1:123',conversation:'/c/conversation-1',
   status:'responding',complexity:'high',signals:['research','batch work'],prompt:'DO NOT STORE'},
   {url:'https://chatgpt.com/c/conversation-1',tab:{id:15}},()=>{});
 for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 const saved=x.state.alsTaskSignalsV10;
 assert.equal(saved.length,1);
 assert.equal(saved[0].scope,'a'.repeat(64));
 assert.equal(saved[0].status,'responding');
 assert.equal('prompt' in saved[0],false);
 // A switch to another account must not carry task metadata forward…
 x.setReply({ok:true,five:87,week:75,scope:'b'.repeat(64)});
 await tick(x);
 assert.equal(x.state.alsTaskSignalsV10.length,0);
 assert.equal(x.state.alsUsageV04.readings.length,1,'only the new account reading');
 // …but it is parked locally (v1.5.2) and restored when that account is used again.
 assert.equal(x.state.alsScopeArchiveV15['a'.repeat(64)].events.length,1);
 x.setReply({ok:true,five:80,week:70,scope:'a'.repeat(64)});
 await new Promise(r=>setTimeout(r,30));await tick(x);
 assert.equal(x.state.alsTaskSignalsV10.length,1);
 assert.equal(x.state.alsTaskSignalsV10[0].scope,'a'.repeat(64));
});
test('v1.5.2 same user with a new fingerprint keeps readings and task history',async()=>{
 const x=await scenario();const at=Date.now();
 x.events.message({type:'ALS_TASK_EVENT',at,taskId:'c:1',conversation:'/c/c1',status:'send'},{url:'https://chatgpt.com/c/c1',tab:{id:15}},()=>{});
 for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 const before=x.state.alsUsageV04.readings.length;
 x.setReply({ok:true,five:80,week:93,scope:'c'.repeat(64),altScopes:['a'.repeat(64)]});
 await tick(x);
 assert.equal(x.state.alsReaderV05.scope,'c'.repeat(64));
 assert.ok(x.state.alsUsageV04.readings.length>=before,'readings kept');
 assert.equal(x.state.alsTaskSignalsV10.length,1);
 assert.equal(x.state.alsTaskSignalsV10[0].scope,'c'.repeat(64),'history re-labelled');
 assert.equal(x.state.alsScopeArchiveV15,undefined,'nothing parked');
});

test('v1.0 repeated task heartbeats are coalesced for local task history',async()=>{
 const x=await scenario();const at=Date.now();
 for(let i=0;i<3;i++)x.events.message({type:'ALS_TASK_EVENT',at:at+i*1000,taskId:'id1',conversation:'/c/id1',status:'responding'},
   {url:'https://chatgpt.com/c/id1',tab:{id:15}},()=>{});
 for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 assert.equal(x.state.alsTaskSignalsV10.length,1);
});

const settle=async(n=12)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r));};
test('v1.2 a tab opened before the extension loaded gets the reader injected and is read',async()=>{
 const x=await scenario({readerMissing:true});
 assert.equal(x.injected.length,1);
 assert.equal(x.injected[0].target.tabId,15);
 assert.ok(x.injected[0].files.includes('auto-reader.js'));
 assert.equal(x.state.alsReaderV05.code,'ok');
 assert.equal(x.state.alsUsageV04.readings[0].five,81);
});
test('v1.2 idle mode waits ~5 minutes between automatic reads',async()=>{
 const x=await scenario();
 assert.equal(x.messages,1);
 // 2 minutes later, no visible activity: not due yet.
 x.state.alsReaderV05.lastAttemptAt=Date.now()-2*60000;x.state.alsReaderV05.nextAllowedAt=0;
 x.events.alarm({name:'als-session-poll'});await settle();
 assert.equal(x.messages,1);
 x.state.alsReaderV05.lastAttemptAt=Date.now()-5*60000;
 x.events.alarm({name:'als-session-poll'});await settle();
 assert.equal(x.messages,2);
});
test('v1.2 a streaming reply switches to ~30 second refresh and keeps history spacing',async()=>{
 const x=await scenario({original:{alsActivityV04:{at:Date.now(),status:'responding',conversation:'/c/1'}}});
 assert.equal(x.messages,1);
 x.state.alsReaderV05.lastAttemptAt=Date.now()-31000;x.state.alsReaderV05.nextAllowedAt=0;
 x.setReply({ok:true,five:79,week:94,scope:'a'.repeat(64)});
 x.events.alarm({name:'als-session-poll'});await settle();
 assert.equal(x.messages,2);
 assert.equal(x.state.alsReaderV05.mode,'active');
 // The fresh value is shown via `live` but the learning history is not padded.
 assert.equal(x.state.alsUsageV04.live.five,79);
 assert.equal(x.state.alsUsageV04.readings.length,1);
});
test('v1.2 changing a threshold re-arms the alert for an already-low window',async()=>{
 const x=await scenario({reply:{ok:true,five:15,week:90,scope:'a'.repeat(64)}});
 assert.equal(x.notifications.length,1);
 x.state.alsSettingsV04={fiveThreshold:16,weekThreshold:10};
 let reply;x.events.message({type:'ALS_REEVALUATE_ALERTS'},{id:'ext-id'},r=>{reply=r;});await settle();
 assert.equal(reply.ok,true);
 assert.equal(x.notifications.length,2);
 x.events.message({type:'ALS_REEVALUATE_ALERTS'},{id:'ext-id'},()=>{});await settle();
 assert.equal(x.notifications.length,2,'same threshold must not notify again');
});
test('v1.2 test notification reports Chrome delivery to the panel',async()=>{
 const x=await scenario();
 let reply;x.events.message({type:'ALS_TEST_NOTIFICATION'},{id:'ext-id'},r=>{reply=r;});await settle();
 assert.equal(reply.ok,true);
 assert.equal(x.notifications.at(-1).title,'AI LimitScope — Test alert');
 assert.equal(reply.telegram.ok,false);
 assert.equal(reply.telegram.error,'not-configured');
});
test('v1.2 messages from web pages cannot trigger test or re-evaluation actions',async()=>{
 const x=await scenario();const before=x.notifications.length;
 const r=x.events.message({type:'ALS_TEST_NOTIFICATION'},{url:'https://chatgpt.com/',tab:{id:15}},()=>{});
 await settle();
 assert.notEqual(r,true);assert.equal(x.notifications.length,before);
});
