/* AI LimitScope v1.6 — mini window for people who use the ChatGPT desktop app.
 * Limits are per account, so the usage read in the browser also covers the app.
 * Reads only local storage; no network access of its own. */
(() => {
 'use strict';
 const E=globalThis.AILimitScopeEngine,I=globalThis.AILimitScopeIntelligence,$=id=>document.getElementById(id);
 const KEYS=['alsUsageV04','alsReaderV05','alsActivityV04','alsTaskSignalsV10','alsSettingsV04'];
 const STALE=6*60000;
 let data={};
 const fmt=v=>E.isPct(v)?`${Math.round(v)}%`:'—';
 const when=t=>{if(!Number.isFinite(t))return'';const d=new Date(t),today=new Date();
   const hm=d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
   return d.toDateString()===today.toDateString()?hm:`${d.toLocaleDateString([],{weekday:'short'})} ${hm}`;};
 function latestReading(){
   const u=data.alsUsageV04||{},rs=Array.isArray(u.readings)?u.readings:[];
   return [u.live,rs.at(-1)].filter(p=>p&&Number.isFinite(p.at)).sort((a,b)=>b.at-a.at)[0]||null;
 }
 function setRow(key,value,resetAt,fresh){
   const ok=fresh&&E.isPct(value);
   $(key+'Row').className='row '+(ok?E.quotaBand(value):'unknown');
   $(key+'Val').textContent=E.isPct(value)?fmt(value):'—';
   $(key+'Fill').style.width=ok?`${value}%`:'0%';
   $(key+'Reset').textContent=ok&&Number.isFinite(resetAt)?E.resetCountdown(resetAt).replace(/^Resets? in /i,'↻ '):'';
 }
 function render(){
   const latest=latestReading(),reader=data.alsReaderV05||{};
   const fresh=!!latest&&Date.now()-latest.at<STALE;
   setRow('five',latest?.five,reader.resetFiveAt,fresh);
   setRow('week',latest?.week,reader.resetWeekAt,fresh);
   const paused=(data.alsSettingsV04||{}).autoUsage===false;
   const dot=$('dot');
   dot.className='dot '+(paused?'':fresh?'live':latest?'stale':reader.code&&reader.code!=='ok'?'error':'');
   dot.title=paused?'Monitoring paused':fresh?'Live':reader.message||'Waiting for data';
   // One short line: weekly pace when known, otherwise the connection state.
   const pace=$('pace');pace.className='';
   if(paused)pace.textContent='Monitoring paused';
   else if(!latest)pace.textContent=reader.code==='no-tab'?'Open chatgpt.com in Chrome (or turn on Desktop mode)':'Syncing…';
   else if(!fresh)pace.textContent=`Last update ${when(latest.at)} · keep Chrome open`;
   else{
     const p=I.weeklyPace(data.alsUsageV04?.readings||[],latest,reader.resetWeekAt);
     if(p.status==='too-fast'){pace.textContent=`Week runs out ${when(p.runOutAt)}`;pace.className='pace-fast';}
     else if(p.status==='on-track'){pace.textContent=`Today ${fmt(p.usedToday)} of ${fmt(p.allowance)} · on track`;pace.className='pace-ok';}
     else if(p.status==='learning')pace.textContent=`Today ${fmt(p.usedToday)} of ${fmt(p.allowance)}`;
     else pace.textContent='Live';
   }
   const tasks=I.currentTasks(data.alsTaskSignalsV10||[]);
   const act=data.alsActivityV04;
   $('task').hidden=!(tasks.primary?.state==='observed-active'||tasks.concurrent||(act?.status==='responding'&&Date.now()-act.at<90000));
   document.title=fresh?`${fmt(latest.five)} · ${fmt(latest.week)} — AI LimitScope`:'AI LimitScope · mini';
 }
 async function load(){data=await chrome.storage.local.get(KEYS);render();}
 chrome.storage.onChanged.addListener((change,area)=>{if(area==='local'&&KEYS.some(k=>change[k]))load().catch(console.warn);});
 setInterval(render,30000);

 // ---- Always on top (Document Picture-in-Picture, Chrome 116+) ----
 const pipSupported='documentPictureInPicture' in window;
 const btn=$('pipBtn'),note=$('pipNote');
 if(!pipSupported){btn.disabled=true;note.textContent='This Chrome version cannot keep windows on top. Keep this small window beside the app.';}
 btn.addEventListener('click',async()=>{
   try{
     const mini=$('mini'),rect=mini.getBoundingClientRect();
     const pip=await documentPictureInPicture.requestWindow({width:Math.max(260,Math.ceil(rect.width)),height:Math.ceil(rect.height)+4});
     for(const href of ['mini.css']){const l=pip.document.createElement('link');l.rel='stylesheet';l.href=new URL(href,location.href).href;pip.document.head.append(l);}
     pip.document.title='AI LimitScope';pip.document.body.classList.add('pip');
     pip.document.body.append(mini);
     note.textContent='Shown on top. You can minimize this window; closing it also closes the on-top view.';btn.disabled=true;
     pip.addEventListener('pagehide',()=>{document.body.prepend(mini);btn.disabled=false;
       note.textContent='Puts this mini view above every window, including the ChatGPT app.';});
   }catch(error){note.textContent='Chrome did not open the on-top window. Click the button again.';console.warn('AI LimitScope PiP:',error);}
 });
 load().catch(console.warn);
})();
