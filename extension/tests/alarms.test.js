const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../background.js'),'utf8');
test('service worker restart does not reset an existing 30-second periodic alarm',async()=>{
 let alarm={name:'als-session-poll',periodInMinutes:0.5,scheduledTime:123};
 let createCount=0;
 for(let i=0;i<2;i++){
   const listeners={};const on={addListener(fn){listeners.fn=fn;}};
   const chrome={runtime:{id:'ext-id',onInstalled:on,onStartup:on,onMessage:on},
     sidePanel:{setPanelBehavior:async()=>{}},
     alarms:{get:async(name)=>alarm?.name===name?alarm:null,
       create:async(name,opts)=>{createCount++;alarm={name,...opts};},onAlarm:on},
     tabs:{onActivated:on,onUpdated:on},storage:{local:{get:async()=>({}),set:async()=>{}}},
     notifications:{create:async()=>{}}};
   vm.runInNewContext(code,{chrome,console,Promise,Date},{filename:'background.js'});
   for(let j=0;j<5;j++) await new Promise(r=>setImmediate(r));
 }
 assert.equal(createCount,0,'Existing Chrome alarm must not be replaced on worker wake');
 assert.equal(alarm.scheduledTime,123);
});

test('v1.2 upgrades a legacy 2-minute alarm to the 30-second adaptive alarm exactly once',async()=>{
 let alarm={name:'als-session-poll',periodInMinutes:2,scheduledTime:123};
 let createCount=0;
 for(let i=0;i<3;i++){
   const on={addListener(){}};
   const chrome={runtime:{id:'ext-id',onInstalled:on,onStartup:on,onMessage:on},
     sidePanel:{setPanelBehavior:async()=>{}},
     alarms:{get:async(name)=>alarm?.name===name?alarm:null,
       create:async(name,opts)=>{createCount++;alarm={name,...opts};},onAlarm:on},
     tabs:{onActivated:on,onUpdated:on},storage:{local:{get:async()=>({}),set:async()=>{}}},
     notifications:{create:async()=>{}}};
   vm.runInNewContext(code,{chrome,console,Promise,Date},{filename:'background.js'});
   for(let j=0;j<5;j++) await new Promise(r=>setImmediate(r));
 }
 assert.equal(createCount,1);
 assert.equal(alarm.periodInMinutes,0.5);
});
