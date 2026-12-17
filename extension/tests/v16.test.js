'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');

function harness({tabs=[],settings={}}={}){
  const state={alsSettingsV04:settings};const events={};const alarms={};const created=[];const updated=[];const reloaded=[];
  const storage={get:async keys=>{const out={};for(const k of Array.isArray(keys)?keys:[keys])if(Object.hasOwn(state,k))out[k]=state[k];return out;},
    set:async d=>Object.assign(state,d),remove:async keys=>{for(const k of Array.isArray(keys)?keys:[keys])delete state[k];}};
  const chrome={
    runtime:{id:'ext',onInstalled:{addListener:f=>events.installed=f},onStartup:{addListener:f=>events.startup=f},onMessage:{addListener:f=>events.message=f}},
    alarms:{get:async n=>alarms[n]||null,create:async(n,a)=>{alarms[n]=a;},clear:async()=>true,onAlarm:{addListener:f=>events.alarm=f}},
    sidePanel:{setPanelBehavior:async()=>{},open:async()=>{}},
    tabs:{onActivated:{addListener:()=>{}},onUpdated:{addListener:()=>{},removeListener:()=>{}},query:async()=>tabs,
      create:async p=>{created.push(p);const t={id:50+created.length,status:'loading',url:p.url,pinned:p.pinned};tabs.push(t);return t;},
      update:async(id,p)=>{updated.push({id,...p});return {id,...p};},reload:async id=>{reloaded.push(id);},
      sendMessage:async()=>{throw new Error('Receiving end does not exist');}},
    windows:{update:async()=>{}},scripting:{executeScript:async()=>{throw new Error('no');}},
    storage:{local:storage},notifications:{create:async()=>'',clear:async()=>true,onClicked:{addListener:()=>{}}}
  };
  const ctx=vm.createContext({chrome,console,Date,Promise,setTimeout,clearTimeout,fetch:async()=>({ok:false,json:async()=>({})})});
  ctx.globalThis=ctx;ctx.importScripts=(...f)=>{for(const x of f)vm.runInContext(fs.readFileSync(path.join(root,x),'utf8'),ctx,{filename:x});};
  vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),ctx,{filename:'background.js'});
  return {state,events,created,updated,reloaded,ctx};
}
const settle=async(n=40)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r));};

test('desktop mode opens one pinned background ChatGPT tab and keeps it awake',async()=>{
  const h=harness({settings:{desktopMode:true}});
  const reply=await new Promise(res=>h.events.message({type:'ALS_DESKTOP_MODE'},{id:'ext'},res));
  assert.equal(reply.ok,true);assert.equal(reply.created,true);
  assert.equal(h.created.length,1);
  assert.equal(h.created[0].url,'https://chatgpt.com/');
  assert.equal(h.created[0].pinned,true);
  assert.equal(h.created[0].active,false,'never steals focus from the desktop app');
  assert.ok(h.updated.some(u=>u.autoDiscardable===false));
  // The next periodic check finds that tab instead of opening another one.
  h.events.alarm({name:'als-session-poll'});await settle();
  assert.equal(h.created.length,1);
});
test('desktop mode reuses an open ChatGPT tab and wakes a discarded one',async()=>{
  const h=harness({settings:{desktopMode:true},tabs:[{id:7,url:'https://chatgpt.com/c/abc',discarded:true,status:'unloaded',incognito:false}]});
  const reply=await new Promise(res=>h.events.message({type:'ALS_DESKTOP_MODE'},{id:'ext'},res));
  assert.equal(reply.created,false);assert.equal(h.created.length,0);
  assert.deepEqual([...h.reloaded],[7]);
  assert.ok(h.updated.some(u=>u.id===7&&u.autoDiscardable===false));
});
test('without desktop mode no tab is ever opened',async()=>{
  const h=harness({settings:{}});
  const reply=await new Promise(res=>h.events.message({type:'ALS_DESKTOP_MODE'},{id:'ext'},res));
  assert.equal(reply.ok,false);
  h.events.alarm({name:'als-session-poll'});await settle();
  assert.equal(h.created.length,0);
  assert.match(h.state.alsReaderV05?.message||'',/Desktop mode/);
});
test('web pages cannot turn on desktop mode',async()=>{
  const h=harness({settings:{desktopMode:true}});
  let answered=false;
  h.events.message({type:'ALS_DESKTOP_MODE'},{url:'https://evil.example/',tab:{id:3}},()=>{answered=true;});
  await settle();
  assert.equal(answered,false);assert.equal(h.created.length,0);
});
test('mini window reads storage only and has an always-on-top option',()=>{
  const js=fs.readFileSync(path.join(root,'mini.js'),'utf8'),html=fs.readFileSync(path.join(root,'mini.html'),'utf8');
  assert.doesNotMatch(js,/fetch\(|XMLHttpRequest|sendMessage/);
  assert.match(js,/documentPictureInPicture\.requestWindow/);
  for(const id of ['fiveRow','fiveFill','fiveVal','fiveReset','weekRow','weekFill','weekVal','weekReset','dot','pace','task','pipBtn','pipNote','mini'])
    assert.match(html,new RegExp(`id="${id}"`),id);
});
