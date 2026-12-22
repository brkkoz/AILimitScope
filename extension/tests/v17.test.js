'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const helper=[path.join(root,'..','windows-helper'),path.join(root,'..','AI-LimitScope-Windows-Helper')].find(p=>fs.existsSync(p));

function harness({settings={},usage=null,reader=null,ua=null,noSidePanel=false}={}){
  const state={alsSettingsV04:settings};if(usage)state.alsUsageV04=usage;if(reader)state.alsReaderV05=reader;
  const events={},changeListeners=[],ports=[],connects=[],windows=[];
  const storage={get:async keys=>{const out={};for(const k of Array.isArray(keys)?keys:[keys])if(Object.hasOwn(state,k))out[k]=structuredClone(state[k]);return out;},
    set:async d=>{const change={};for(const [k,v] of Object.entries(d)){change[k]={oldValue:state[k],newValue:v};state[k]=v;}for(const f of changeListeners)f(change,'local');},
    remove:async keys=>{for(const k of Array.isArray(keys)?keys:[keys])delete state[k];}};
  const runtime={id:'ext',lastError:undefined,getURL:p=>'chrome-extension://ext/'+p,getContexts:async()=>[],onInstalled:{addListener:f=>events.installed=f},onStartup:{addListener:f=>events.startup=f},onMessage:{addListener:f=>events.message=f},
    connectNative(name){
      connects.push(name);
      const port={name,sent:[],msgL:[],discL:[],disconnected:false,
        postMessage(m){port.sent.push(structuredClone(m));},disconnect(){port.disconnected=true;},
        onMessage:{addListener:f=>port.msgL.push(f)},onDisconnect:{addListener:f=>port.discL.push(f)},
        hostSays(m){for(const f of port.msgL)f(m);},
        hostGone(message){runtime.lastError=message?{message}:undefined;for(const f of port.discL)f();runtime.lastError=undefined;}};
      ports.push(port);return port;
    }};
  const chrome={runtime,
    alarms:{get:async()=>null,create:async()=>{},clear:async()=>true,onAlarm:{addListener:f=>events.alarm=f}},
    sidePanel:{setPanelBehavior:async()=>{},open:async()=>{}},
    tabs:{onActivated:{addListener:()=>{}},onUpdated:{addListener:()=>{},removeListener:()=>{}},query:async()=>[],create:async p=>({id:1,...p}),update:async()=>({}),reload:async()=>{},
      sendMessage:async()=>{throw new Error('Receiving end does not exist');}},
    windows:{update:async()=>{},create:async o=>{windows.push(o);return {id:9};}},scripting:{executeScript:async()=>{throw new Error('no');}},
    storage:{local:storage,onChanged:{addListener:f=>changeListeners.push(f)}},
    notifications:{create:async()=>'',clear:async()=>true,onClicked:{addListener:()=>{}}}};
  if(noSidePanel)delete chrome.sidePanel;
  const ctx=vm.createContext({chrome,console,Date,Promise,setTimeout,clearTimeout,structuredClone,fetch:async()=>({ok:false,json:async()=>({})})});
  ctx.globalThis=ctx;if(ua)ctx.navigator={userAgent:ua};ctx.importScripts=(...f)=>{for(const x of f)vm.runInContext(fs.readFileSync(path.join(root,x),'utf8'),ctx,{filename:x});};
  vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),ctx,{filename:'background.js'});
  return {state,events,ports,connects,storage,windows};
}
const settle=async(n=60)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r));};
const ask=(h,msg,sender={id:'ext'})=>new Promise(res=>h.events.message(msg,sender,res));
const now=Date.now();
const usage={readings:[{at:now-120000,five:61,week:83}],live:{at:now-30000,five:58,week:82}};
const reader={code:'ok',resetFiveAt:now+2*3600000,resetWeekAt:now+4*86400000};

test('dock helper is never started while the switch is off',async()=>{
  const h=harness({settings:{}});
  await settle();h.events.alarm({name:'als-session-poll'});await settle();
  assert.equal(h.connects.length,0);
  assert.equal((await ask(h,{type:'ALS_DOCK'})).reason,'off');
  assert.equal(h.connects.length,0);
});

test('dock on: connects once, sends the badge numbers after hello, skips duplicates',async()=>{
  const h=harness({settings:{desktopMode:true},usage,reader});
  await settle();
  assert.deepEqual([...h.connects],['com.ailimitscope.dock']);
  const port=h.ports[0];
  assert.equal(h.state.alsDockStatusV17.state,'connecting');
  port.hostSays({type:'hello',version:'1.0.0'});await settle();
  assert.equal(h.state.alsDockStatusV17.state,'connected');
  assert.equal(port.sent.length,1);
  const s=port.sent[0];
  assert.equal(s.type,'state');assert.equal(s.five,58);assert.equal(s.week,82);
  assert.equal(s.fresh,true);assert.equal(s.bandFive,'warning');assert.equal(s.bandWeek,'normal');
  assert.equal(s.fiveResetAt,reader.resetFiveAt);
  // Only these fields ever leave the extension: no chat text, titles or URLs.
  assert.deepEqual(Object.keys(s).sort(),['bandFive','bandWeek','five','fiveResetAt','fresh','message','pace','paceTone','paused','running','type','updatedAt','week','weekResetAt']);
  // Unchanged data is not re-sent; new usage is.
  h.events.alarm({name:'als-session-poll'});await settle();
  assert.equal(port.sent.length,1);
  await h.storage.set({alsUsageV04:{...usage,live:{at:Date.now(),five:12,week:80}}});await settle();
  assert.equal(port.sent.length,2);assert.equal(port.sent[1].five,12);assert.equal(port.sent[1].bandFive,'critical');
  // A second alarm does not open a second connection.
  h.events.alarm({name:'als-session-poll'});await settle();
  assert.equal(h.connects.length,1);
});

test('missing helper is reported, and Check retries at once',async()=>{
  const h=harness({settings:{desktopMode:true},usage,reader});
  await settle();
  h.ports[0].hostGone('Specified native messaging host not found.');await settle();
  assert.equal(h.state.alsDockStatusV17.state,'not-installed');
  // The periodic alarm waits before retrying; the panel's Check does not.
  h.events.alarm({name:'als-session-poll'});await settle();
  assert.equal(h.connects.length,1);
  const r=await ask(h,{type:'ALS_DOCK'});
  assert.equal(r.ok,true);assert.equal(h.connects.length,2);
  h.ports[1].hostGone('Access to the specified native messaging host is forbidden.');await settle();
  assert.equal(h.state.alsDockStatusV17.state,'wrong-id');
});

test('web pages cannot start the helper',async()=>{
  const h=harness({settings:{desktopMode:true}});
  await settle();h.ports[0].hostGone('Specified native messaging host not found.');await settle();
  let answered=false;
  h.events.message({type:'ALS_DOCK'},{url:'https://evil.example/',tab:{id:3}},()=>{answered=true;});
  await settle();
  assert.equal(answered,false);assert.equal(h.connects.length,1);
});

test('helper messages: attached status, and "Turn off" switches the setting off and closes the port',async()=>{
  const h=harness({settings:{desktopMode:true},usage,reader});
  await settle();const port=h.ports[0];
  port.hostSays({type:'hello',version:'1.0.0'});
  port.hostSays({type:'status',attached:true});await settle();
  assert.equal(h.state.alsDockStatusV17.attached,true);
  port.hostSays({type:'disable'});await settle();
  assert.equal(h.state.alsSettingsV04.dockBadge,false);
  assert.equal(h.state.alsSettingsV04.desktopMode,true,'hiding the badge keeps Desktop mode on');
  assert.equal(port.disconnected,true);
  assert.ok(port.sent.some(m=>m.type==='quit'));
  assert.equal(h.state.alsDockStatusV17.state,'off');
});

test('turning Desktop mode on connects to the helper without waiting',async()=>{
  const h=harness({settings:{}});
  await settle();assert.equal(h.connects.length,0);
  await h.storage.set({alsSettingsV04:{desktopMode:true}});await settle();
  assert.equal(h.connects.length,1);
});

test('a badge hidden from its own menu stays hidden',async()=>{
  const h=harness({settings:{desktopMode:true,dockBadge:false}});
  await settle();h.events.alarm({name:'als-session-poll'});await settle();
  assert.equal(h.connects.length,0);
});

test('a missing helper is looked for again on the next check (no button needed)',async()=>{
  const h=harness({settings:{desktopMode:true}});
  await settle();h.ports[0].hostGone('Specified native messaging host not found.');await settle();
  const realNow=Date.now;
  try{Date.now=()=>realNow()+30000;h.events.alarm({name:'als-session-poll'});await settle();}
  finally{Date.now=realNow;}
  assert.equal(h.connects.length,2);
});

test('clicking the badge opens the full panel in a small window next to it',async()=>{
  const h=harness({settings:{desktopMode:true},usage,reader});
  await settle();const port=h.ports[0];
  port.hostSays({type:'hello',version:'1.2.0'});
  port.hostSays({type:'open-panel',left:546,top:189,centerX:650});await settle();
  assert.equal(h.windows.length,1);
  const w=h.windows[0];
  assert.equal(w.type,'popup');assert.equal(w.url,'panel.html?window=1');assert.equal(w.focused,true);
  assert.equal(w.left,650-200);assert.equal(w.top,189);
});

test('static: manifest, panel and Windows helper agree',()=>{
  const m=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
  assert.match(m.version,/^1\.([789]|1[0-9])\./);assert.ok(m.permissions.includes('nativeMessaging'));
  assert.ok(m.permissions.includes('downloads')&&m.permissions.includes('downloads.open'),'one-click helper install');
  const html=fs.readFileSync(path.join(root,'panel.html'),'utf8');
  const cs=fs.readFileSync(path.join(helper,'src','LimitScopeDock.cs'),'utf8');
  for(const id of ['dockBlock','dockPill','dockDownload','dockShowBtn','dockStatus','dockSub','dockGuide','ssMore','ssRun'])assert.match(html,new RegExp(`id="${id}"`),id);
  for(const gone of ['dockToggle','dockId','dockCopyBtn','dockRetryBtn'])assert.doesNotMatch(html,new RegExp(`id="${gone}"`),`no manual step: ${gone}`);
  assert.match(html,/<button id="dockDownload"/);
  assert.match(fs.readFileSync(path.join(root,'panel.js'),'utf8'),/getURL\('helper\/AI-LimitScope-Windows-Helper\.exe'\)/);
  assert.match(fs.readFileSync(path.join(root,'panel.js'),'utf8'),new RegExp(`HELPER_VERSION='${cs.match(/Version = "([\d.]+)"/)[1].replace(/\./g,'\\.')}'`),'panel knows the bundled helper version');
  assert.ok(fs.existsSync(path.join(root,'helper','AI-LimitScope-Windows-Helper.exe')),'helper ships with the extension');
  const bg=fs.readFileSync(path.join(root,'background.js'),'utf8');
  assert.match(bg,/DOCK_HOST='com\.ailimitscope\.dock'/);
  assert.match(cs,/HostName = "com\.ailimitscope\.dock"/);
  assert.match(cs,/new UTF8Encoding\(false\)/,'host manifest written without BOM');
  assert.match(cs,/Registry\.CurrentUser/);assert.doesNotMatch(cs,/Registry\.LocalMachine/,'per-user install, no admin');
  assert.doesNotMatch(cs,/WebClient|HttpClient|WebRequest|Sockets|TcpClient|WriteProcessMemory|CreateRemoteThread|SetWindowsHookEx/,'no network, nothing injected into other apps');
  const starts=cs.match(/Process\.Start\([^\n]*/g)||[];
  assert.equal(starts.length,1);assert.match(starts[0],/"cmd\.exe", "\/c ping -n 3 127\.0\.0\.1 >nul & rmdir/,'only the self-cleanup on uninstall');
  assert.match(cs,/AllowSetForegroundWindow\(-1\)/,'a badge click may bring the panel window to the front');
  assert.match(cs,/WINEVENT_OUTOFCONTEXT/,'window events are received out of context');
});

const MAC_CHROME='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const MAC_SAFARI='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';
const LINUX='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const macHelper=path.join(root,'..','mac-helper');

test('Chrome on a Mac starts the Mac helper the same way',async()=>{
  const h=harness({settings:{desktopMode:true},usage,reader,ua:MAC_CHROME});
  await settle();
  assert.deepEqual([...h.connects],['com.ailimitscope.dock']);
  h.ports[0].hostSays({type:'hello',version:'1.2.0'});await settle();
  assert.equal(h.state.alsDockStatusV17.state,'connected');
  assert.equal(h.ports[0].sent[0].type,'state');
});

test('Safari and Linux never try to start a helper',async()=>{
  for(const ua of [MAC_SAFARI,LINUX]){
    const h=harness({settings:{desktopMode:true},usage,reader,ua});
    await settle();h.events.alarm({name:'als-session-poll'});await settle();
    assert.equal(h.connects.length,0,ua);
  }
});

test('without a side panel (Safari) the panel opens as a window instead',async()=>{
  const h=harness({settings:{},ua:MAC_SAFARI,noSidePanel:true});
  await settle();
  h.events.message({type:'ALS_OPEN_PANEL'},{id:'ext',tab:{id:3,url:'https://chatgpt.com/c/1'},url:'https://chatgpt.com/c/1'},()=>{});await settle();
  assert.equal(h.windows.length,1);assert.equal(h.windows[0].url,'panel.html?window=1');
});

test('static: Mac helper, Safari build and workflow agree with the extension',{skip:!fs.existsSync(macHelper)},()=>{
  const sw=fs.readFileSync(path.join(macHelper,'main.swift'),'utf8');
  const plist=fs.readFileSync(path.join(macHelper,'Info.plist'),'utf8');
  const pj=fs.readFileSync(path.join(root,'panel.js'),'utf8');
  const v=pj.match(/HELPER_VERSION='([\d.]+)'/)[1];
  assert.match(sw,new RegExp(`helperVersion = "${v.replace(/\./g,'\\.')}"`),'Swift helper version');
  assert.match(plist,new RegExp(`<key>CFBundleShortVersionString</key><string>${v.replace(/\./g,'\\.')}</string>`),'Info.plist version');
  assert.match(sw,/hostName = "com\.ailimitscope\.dock"/);
  assert.match(sw,/NativeMessagingHosts/);assert.match(sw,/chrome-extension:\/\//);
  assert.match(sw,/CGWindowListCopyWindowInfo/,'follows the window from the public window list');
  assert.doesNotMatch(sw,/URLSession|NSURLConnection|CFSocket|Network\.framework|import Network|AXUIElement|CGEventTap|CGWindowListCreateImage|SCStream/,'no network, no accessibility, no screen capture');
  assert.match(sw,/"open-panel"/);assert.match(sw,/"hello"/);assert.match(sw,/"disable"/);
  assert.match(pj,/releases\/latest\/download\/AI-LimitScope-Mac-Helper\.zip/);
  const wf=fs.readFileSync(path.join(root,'..','.github','workflows','build.yml'),'utf8');
  assert.match(wf,/AI-LimitScope-Mac-Helper\.zip/);assert.match(wf,/AI-LimitScope-Safari\.zip/);assert.match(wf,/macos-latest/);
  const sm=fs.readFileSync(path.join(root,'..','safari','safari_manifest.py'),'utf8');
  assert.match(sm,/default_popup/);assert.match(sm,/sidePanel/);
});
