/* AI LimitScope v1.2.0 background worker.
 * - Adaptive usage refresh: ~30 s during a visible running task, ~1 min while ChatGPT
 *   is in use, ~5 min when idle; explicit 403/429 backoff is always honoured.
 * - Re-injects content scripts into already-open ChatGPT tabs after install/update,
 *   so a Reload in chrome://extensions no longer leaves the tab without a reader.
 * - Chrome notifications (free) plus optional Telegram delivery through the user's own bot.
 * No credential storage, hidden tabs, or aggressive retries. */
'use strict';
// Shared statistics for offline depletion forecasts (classic service worker).
try{if(typeof importScripts==='function')importScripts('engine.js','intelligence.js','context-planner.js');}catch(e){console.warn('AI LimitScope importScripts:',e);}
const OFFLINE='alsOfflineV13';
const USAGE='alsUsageV04', READER='alsReaderV05', SETTINGS='alsSettingsV04', ACTIVITY='alsActivityV04';
const LOW_ALERTS='alsLowLimitAlertStateV07',TASK_EVENTS='alsTaskSignalsV10',TELEGRAM='alsTelegramV12';
const DEFAULT_CONTENT_FILES=['engine.js','intelligence.js','usage-reader.js','auto-reader.js','conversation-extract.js','content.js'];
const CONTENT_FILES=(()=>{
  try{const js=chrome.runtime.getManifest?.()?.content_scripts?.[0]?.js;return Array.isArray(js)&&js.length?js:DEFAULT_CONTENT_FILES;}
  catch(_){return DEFAULT_CONTENT_FILES;}
})();
const CHAT_PREFIX='https://chatgpt.com/';

let taskWriteQueue=Promise.resolve();
function storeTaskEvent(msg,tabId){
  taskWriteQueue=taskWriteQueue.catch(()=>{}).then(async()=>{
    if(!Number.isFinite(msg.at)||Math.abs(Date.now()-msg.at)>120000||typeof msg.conversation!=='string'||msg.conversation.length>160||
       !['send','responding','response-ended','unknown'].includes(msg.status)||typeof msg.taskId!=='string'||msg.taskId.length>180)return;
    const data=await chrome.storage.local.get([TASK_EVENTS,READER]);
    const all=Array.isArray(data[TASK_EVENTS])?data[TASK_EVENTS]:[];
    const scope=data[READER]?.scope||null;
    const last=all.at(-1);
    if(last?.taskId===msg.taskId&&last?.status===msg.status&&msg.at-last.at<25000)return;
    if(msg.status==='response-ended')logAway(T('Görev cevabı bitti','The task’s reply finished'),'end:'+msg.taskId).catch(()=>{});
    const event={at:msg.at,tabId,taskId:msg.taskId,conversation:msg.conversation,status:msg.status,scope,
      complexity:['low','uncertain','high'].includes(msg.complexity)?msg.complexity:'unknown',
      scale:Number.isInteger(msg.scale)&&msg.scale>0&&msg.scale<=100000?msg.scale:0,
      signals:Array.isArray(msg.signals)?msg.signals.filter(s=>typeof s==='string').slice(0,7):[],
      tier:['light','standard','thinking','pro'].includes(msg.tier)?msg.tier:null};
    const cutoff=Date.now()-30*86400000;
    await chrome.storage.local.set({[TASK_EVENTS]:[...all.filter(e=>e?.at>=cutoff),event].slice(-1800)});
  });
  return taskWriteQueue;
}

const ALARM='als-session-poll', RETRY_ALARM='als-session-retry';
// Chrome 120+ allows 30-second alarms. The alarm only wakes the worker; whether a
// request is actually made depends on the adaptive interval below.
const ALARM_PERIOD_MINUTES=0.5;
const INTERVALS={active:30000,normal:60000,idle:5*60000};
const MIN_GAP=25000, MANUAL_GAP=8000, READING_SPACING=55000;
let configurationPromise=null;
async function scheduleRetry(at){
  if(Number.isFinite(at) && at>Date.now())
    await chrome.alarms.create(RETRY_ALARM,{when:Math.max(Date.now()+MIN_GAP,at)});
}
let pending=null;
// MV3 workers restart regularly. Recreating an alarm on every wake resets its
// next firing time; with active tabs this can indefinitely postpone polling.
// Ensure the periodic alarm exists without resetting an already scheduled one.
function configuration(){
  if(configurationPromise) return configurationPromise;
  configurationPromise=(async()=>{
    // Safari has no side panel; there the toolbar button opens panel.html as a popup instead.
    await chrome.sidePanel?.setPanelBehavior?.({openPanelOnActionClick:true});
    const alarm=await chrome.alarms.get(ALARM);
    if(!alarm||alarm.periodInMinutes!==ALARM_PERIOD_MINUTES)
      await chrome.alarms.create(ALARM,{periodInMinutes:ALARM_PERIOD_MINUTES});
  })().catch(error=>{configurationPromise=null;throw error;});
  return configurationPromise;
}

// ---- Visibility memory (session storage: no listeners, cleared with the browser) ----
let lastVisibleAt=0;
async function markVisible(){
  lastVisibleAt=Date.now();
  try{await chrome.storage.session?.set({alsLastVisibleAt:lastVisibleAt});}catch(_){}
}
async function getLastVisible(){
  if(lastVisibleAt)return lastVisibleAt;
  try{const v=(await chrome.storage.session?.get('alsLastVisibleAt'))?.alsLastVisibleAt;if(Number.isFinite(v))lastVisibleAt=v;}catch(_){}
  return lastVisibleAt;
}
// active: a prompt was just sent or a reply is streaming; normal: ChatGPT is in use;
// idle: nothing visible recently. Keyboard idleness alone never means a task stopped.
async function refreshMode(activity){
  const now=Date.now(),age=Number.isFinite(activity?.at)?now-activity.at:Infinity;
  if(['recent-send','responding'].includes(activity?.status)&&age<3*60000)return 'active';
  if(activity?.status==='response-ended'&&age<90000)return 'active';
  if(age<20*60000)return 'normal';
  if(now-await getLastVisible()<5*60000)return 'normal';
  return 'idle';
}

function statusText(code){
  const labels={
    'no-tab':'Open chatgpt.com in Chrome, or turn on Desktop mode in Settings.', 'sign-in':'Sign in to ChatGPT to view usage.',
    'access-denied':'ChatGPT denied access; polling is paused temporarily.',
    'rate-limited':'ChatGPT asked us to slow down.', 'unavailable':'Usage is temporarily unavailable.',
    'reader-missing':'The ChatGPT tab has no AI LimitScope reader. Refresh the ChatGPT tab once.',
    'unsupported':'ChatGPT returned an unsupported response.',
    'unrecognized-usage-format':'This account did not return recognizable 5-hour and weekly limits.',
    'missing-account-identity':'Account could not be verified; usage was not saved.',
    'account-mismatch':'Account mismatch; old balances were cleared.',
    'timeout':'Usage request timed out.', 'network':'Could not refresh usage.',
    'disabled':'Automatic monitoring is paused.', 'ok':'Usage updated automatically.'
  };
  return labels[code]||labels.network;
}
async function setReaderStatus(state){
  await chrome.storage.local.set({[READER]:state});
}

// ---- v1.5.2 account scope: keep each account's history; never delete it on a switch ----
const SCOPE_ARCHIVE='alsScopeArchiveV15';
async function retagScope(from,to){
  const d=await chrome.storage.local.get([TASK_EVENTS,'alsCheckpointsV10']);
  const fix=list=>Array.isArray(list)?list.map(x=>x&&x.scope===from?{...x,scope:to}:x):list;
  await chrome.storage.local.set({[TASK_EVENTS]:fix(d[TASK_EVENTS])||[],alsCheckpointsV10:fix(d.alsCheckpointsV10)||[]});
}
async function switchScope(from,to,oldReadings){
  const d=await chrome.storage.local.get([SCOPE_ARCHIVE,TASK_EVENTS,'alsRiskFeedbackV10']);
  const archive=d[SCOPE_ARCHIVE]&&typeof d[SCOPE_ARCHIVE]==='object'?{...d[SCOPE_ARCHIVE]}:{};
  archive[from]={at:Date.now(),readings:oldReadings.slice(-3000),events:(d[TASK_EVENTS]||[]).filter(e=>e?.scope===from),feedback:d.alsRiskFeedbackV10||[]};
  const back=archive[to];delete archive[to];
  // Keep at most 3 parked accounts.
  const keys=Object.keys(archive).sort((a,b)=>archive[b].at-archive[a].at);for(const k of keys.slice(3))delete archive[k];
  await chrome.storage.local.set({[SCOPE_ARCHIVE]:archive,[TASK_EVENTS]:back?.events||[],alsRiskFeedbackV10:back?.feedback||[]});
  return Array.isArray(back?.readings)?back.readings:[];
}

// ---- v1.6 Desktop mode: a pinned background ChatGPT tab ----
let lastDesktopEnsure=0;
async function ensureDesktopTab(force=false){
  const settings=(await chrome.storage.local.get(SETTINGS))[SETTINGS]||{};
  if(!settings.desktopMode)return {ok:false,error:'off'};
  if(!force&&Date.now()-lastDesktopEnsure<10*60000)return {ok:false,error:'throttled'};
  lastDesktopEnsure=Date.now();
  const tabs=await chatTabs();
  let tab=tabs.find(t=>t.pinned&&!t.discarded)||tabs.find(t=>!t.discarded)||tabs.find(t=>t.pinned)||tabs[0]||null,created=false;
  try{
    if(!tab){tab=await chrome.tabs.create({url:CHAT_PREFIX,pinned:true,active:false});created=true;}
    else if(tab.discarded||tab.status==='unloaded')await chrome.tabs.reload(tab.id);
    // Keep Chrome from unloading it to save memory; otherwise reading would stop.
    await chrome.tabs.update(tab.id,{autoDiscardable:false});
  }catch(error){return {ok:false,error:String(error?.message||error).slice(0,120)};}
  return {ok:true,tabId:tab.id,created};
}

// ---- Content-script recovery ----
async function injectContent(tabId){
  if(!chrome.scripting?.executeScript||!Number.isInteger(tabId))return false;
  try{await chrome.scripting.executeScript({target:{tabId},files:CONTENT_FILES});return true;}
  catch(error){console.warn('AI LimitScope inject:',error?.message||error);return false;}
}
async function chatTabs(){
  try{return (await chrome.tabs.query({url:'https://chatgpt.com/*'})).filter(t=>!t.incognito&&t.id&&t.url?.startsWith(CHAT_PREFIX));}
  catch(_){return [];}
}
async function injectIntoOpenChatTabs(){
  for(const tab of await chatTabs()){
    if(tab.discarded||tab.status==='unloaded')continue;
    await injectContent(tab.id);
  }
}
async function fetchUsageFromTab(tab){
  try{return await chrome.tabs.sendMessage(tab.id,{type:'ALS_FETCH_USAGE'});}
  catch(_){
    // "Receiving end does not exist": the tab was opened before this extension
    // version was loaded. Inject once and retry instead of waiting for a page refresh.
    if(!await injectContent(tab.id))return {ok:false,code:'reader-missing'};
    await new Promise(r=>setTimeout(r,400));
    try{return await chrome.tabs.sendMessage(tab.id,{type:'ALS_FETCH_USAGE'});}
    catch(_){return {ok:false,code:'reader-missing'};}
  }
}

// ---- Notification delivery ----
async function telegramConfig(){
  const cfg=(await chrome.storage.local.get(TELEGRAM))[TELEGRAM];
  if(!cfg?.enabled||typeof cfg.botToken!=='string'||!/^\d{5,}:[\w-]{20,}$/.test(cfg.botToken)||!/^-?\d{3,}$|^@\w{4,}$/.test(String(cfg.chatId||'')))return null;
  return cfg;
}
async function sendTelegram(title,message,cfg=null){
  cfg=cfg||await telegramConfig();
  if(!cfg)return {ok:false,error:'not-configured'};
  try{
    if(chrome.permissions?.contains&&!await chrome.permissions.contains({origins:['https://api.telegram.org/*']}))
      return {ok:false,error:'permission-missing'};
    const response=await fetch(`https://api.telegram.org/bot${cfg.botToken}/sendMessage`,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({chat_id:String(cfg.chatId),text:`${title}\n${message}`,disable_web_page_preview:true})});
    let body=null;try{body=await response.json();}catch(_){}
    if(!response.ok||body?.ok===false)return {ok:false,error:body?.description||`HTTP ${response.status}`};
    return {ok:true};
  }catch(error){return {ok:false,error:String(error?.message||error).slice(0,120)};}
}
// externalMessage: what may leave the device when the local text quotes the chat.
async function notify(idPrefix,title,message,{external=true,externalMessage=message}={}){
  let chromeOk=false,chromeError=null;
  try{
    await chrome.notifications.create(`${idPrefix}-${Date.now()}`,{type:'basic',iconUrl:'icons/icon128.png',priority:2,title,message});
    chromeOk=true;
  }catch(error){chromeError=String(error?.message||error);console.warn('AI LimitScope notification:',error);}
  let telegram=null;
  if(external){
    try{telegram=await sendTelegram(title,externalMessage);}catch(_){telegram={ok:false,error:'failed'};}
  }
  return {chromeOk,chromeError,telegram};
}

// Called only with a successfully authenticated, fresh usage reading.
// Low-limit alarms are independent for each window, and remembered across
// MV3 worker restarts. Each reset cycle re-arms alerts, as does a recovery
// above the selected threshold. No alert is issued from a stale cached value.
async function evaluateLowLimitAlerts(result, settings, previousState, resetTimes) {
  const scope=result.scope;
  const prior=previousState?.scope===scope?previousState:{scope,windows:{}};
  const windows={...(prior.windows||{})};
  const useAlerts=settings.lowLimitAlerts!==false;
  for(const [key,label,value,settingKey,resetAt] of [
    ['five','5-hour',result.five,'fiveThreshold',resetTimes.five],
    ['week','weekly',result.week,'weekThreshold',resetTimes.week]
  ]) {
    const threshold=Number.isFinite(settings[settingKey])?
      Math.min(100,Math.max(0,Math.round(settings[settingKey]))):key==='five'?20:10;
    const old=windows[key]||{};
    // Relative reset times can fluctuate slightly between API reads. Only a
    // substantial forward shift indicates a new allowance window.
    const newCycle=Number.isFinite(resetAt)&&Number.isFinite(old.resetAt)&&
      resetAt-old.resetAt>(key==='five'?60*60000:24*3600000);
    // A changed threshold is a new user decision and re-arms that window.
    const thresholdChanged=Number.isFinite(old.threshold)&&old.threshold!==threshold;
    const below=value<=threshold;
    const needsNotification=useAlerts && below && (!old.alerted || newCycle || thresholdChanged);
    const next={alerted:useAlerts&&below&&!!old.alerted&&!newCycle&&!thresholdChanged, threshold,
      resetAt:Number.isFinite(resetAt)?resetAt:(old.resetAt||null)};
    if(needsNotification){
      const tg=await telegramConfig();
      const delivery=await notify('als-low-'+key,`AI LimitScope — Low ${label} limit`,
        `${Math.round(value)}% remaining (your alert is ${threshold}%). Review your current work before the limit runs out.`,{external:!tg});
      if(tg)tgDecision('low',{window:key,left:value,threshold,resetAt}).catch(()=>{});
      // A notification API failure must not mark an alert as delivered.
      next.alerted=delivery.chromeOk;
      next.lastAlertAt=delivery.chromeOk?Date.now():(old.lastAlertAt||null);
      if(!delivery.chromeOk)next.lastError=delivery.chromeError;
    }else if(next.alerted){next.lastAlertAt=old.lastAlertAt||null;}
    windows[key]=next;
  }
  await chrome.storage.local.set({[LOW_ALERTS]:{scope,windows}});
}
async function check(trigger='alarm'){
  if (pending) return pending;
  pending=performCheck(trigger).finally(()=>{pending=null;});
  return pending;
}
// Periodic/automatic triggers follow the adaptive interval. Page loads, startup,
// install and explicit user actions only respect the short minimum gap.
const PERIODIC_TRIGGERS=new Set(['alarm','tab-heartbeat','tab-activated']);
async function performCheck(trigger){
  const data=await chrome.storage.local.get([READER,SETTINGS,USAGE,LOW_ALERTS,ACTIVITY]);
  const prev=data[READER]||{};
  if (data[SETTINGS]?.autoUsage === false){
    if(prev.code!=='disabled')
      await setReaderStatus({...prev,code:'disabled',message:statusText('disabled'),updatedAt:Date.now()});
    return {ok:false,code:'disabled'};
  }
  const now=Date.now();
  const isManual=['manual','toggle'].includes(trigger);
  const isManualRecovery=isManual&&!['rate-limited','access-denied'].includes(prev.code);
  if((prev.nextAllowedAt||0)>now && !isManualRecovery){
    if(!PERIODIC_TRIGGERS.has(trigger)||trigger==='alarm')await scheduleRetry(prev.nextAllowedAt);
    return {ok:false,code:'cooldown'};
  }
  const gap=isManual?MANUAL_GAP:MIN_GAP;
  if(prev.lastAttemptAt && now-prev.lastAttemptAt<gap){
    if(!isManual)await scheduleRetry(prev.lastAttemptAt+gap);
    return {ok:false,code:'cooldown'};
  }
  const mode=await refreshMode(data[ACTIVITY]);
  if(PERIODIC_TRIGGERS.has(trigger)&&prev.code==='ok'&&prev.lastAttemptAt&&now-prev.lastAttemptAt<INTERVALS[mode]-2000)
    return {ok:false,code:'not-due',mode};
  const initial={...prev,lastAttemptAt:now,lastTrigger:trigger,code:'checking',message:'Checking ChatGPT usage…'};
  await setReaderStatus(initial);
  const tab=(await chatTabs())
    .sort((a,b)=>(Number(b.active)-Number(a.active))||(Number(b.status==='complete')-Number(a.status==='complete'))||((b.lastAccessed||0)-(a.lastAccessed||0)))[0];
  let result;
  // Desktop mode keeps a pinned background chatgpt.com tab so the limits of
  // people who work in the ChatGPT desktop app are still read (limits are per account).
  if ((!tab||tab.discarded) && data[SETTINGS]?.desktopMode) ensureDesktopTab().catch(console.warn);
  if (!tab) result={ok:false,code:'no-tab'};
  else result=await fetchUsageFromTab(tab);
  if (result?.ok && typeof result.scope==='string' && result.scope.length===64
      && Number.isFinite(result.at) && result.at<=Date.now()+10000 && Date.now()-result.at<90000
      && [result.five,result.week].every(v=>typeof v==='number' && Number.isFinite(v)&&v>=0&&v<=100)) {
    const existing=data[USAGE]||{};
    const alt=Array.isArray(result.altScopes)?result.altScopes.filter(s=>typeof s==='string'&&s.length===64).slice(0,3):[];
    const sameUser=prev.scope===result.scope||alt.includes(prev.scope);
    const changed=typeof prev.scope==='string' && !sameUser;
    const oldReadings=Array.isArray(existing.readings)?existing.readings:[];
    const legacy=oldReadings.length && oldReadings.at(-1)?.source!=='authenticated-session';
    if ((changed||legacy)&&oldReadings.length){
      await chrome.storage.local.set({alsArchivedUsageV04:oldReadings.slice(-360)});
    }
    let readings=(changed||legacy?[]:oldReadings);
    if(typeof prev.scope==='string'&&sameUser&&prev.scope!==result.scope){
      // Same person, new fingerprint format: re-label their history instead of dropping it.
      await retagScope(prev.scope,result.scope);
    }
    if(changed){
      // Another account: never mix its data with this one. Its history is parked
      // locally and comes back when that account is used again.
      readings=await switchScope(prev.scope,result.scope,oldReadings);
    }
    const validReset=v=>typeof v==='number'&&Number.isFinite(v)&&v>=result.at-30000&&v<=result.at+8*86400000;
    const resetFiveAt=validReset(result.resetFiveAt)?result.resetFiveAt:null;
    const resetWeekAt=validReset(result.resetWeekAt)?result.resetWeekAt:null;
    const point={at:result.at,five:result.five,week:result.week,source:'authenticated-session'};
    // The learning history keeps ~1-minute spacing; faster refreshes only update `live`
    // so the widget shows the freshest value without distorting burn-rate intervals.
    if (!readings.length || point.at-readings.at(-1).at>=READING_SPACING)
      readings.push(point);
    await chrome.storage.local.set({
      [USAGE]:{readings:readings.slice(-3000),live:point,lastStatus:'authenticated-session'},
      [READER]:{code:'ok',message:statusText('ok'),scope:result.scope,lastAttemptAt:now,
        lastSuccessAt:result.at,lastTrigger:trigger,resetFiveAt,resetWeekAt,mode,
        intervalMs:INTERVALS[mode],nextAllowedAt:now+MIN_GAP,failures:0}
    });
    try {
      await evaluateLowLimitAlerts(result,data[SETTINGS]||{},data[LOW_ALERTS],
        {five:resetFiveAt,week:resetWeekAt});
    }catch(error){console.warn('AI LimitScope alert evaluation:',error);}
    maybeAutoResume(point,{five:resetFiveAt,week:resetWeekAt},data[SETTINGS]||{}).catch(e=>console.warn('AI LimitScope resume:',e));
    pushOfflineSchedule().catch(()=>{});
    return {ok:true,mode};
  }
  const code=result?.code||'network';
  const failures=Math.min(6,(prev.failures||0)+1);
  // Retry transient failures within a few minutes; honor rate limits and access denials.
  const wait=code==='rate-limited'?5*60000:code==='access-denied'?15*60000:
    code==='sign-in'?5*60000:code==='no-tab'?2*60000:
    Math.min(8*60000,60000*2**Math.min(Math.max(failures-1,0),3));
  const retryMs=Math.max(wait,Math.min(30*60000,(result?.retryAfter||0)*1000));
  // A known sign-out or cross-account result must not display the previous balance.
  const wipe=['sign-in','account-mismatch'].includes(code);
  if (wipe)
    await chrome.storage.local.remove([USAGE,TASK_EVENTS,'alsRiskFeedbackV10']);
  await setReaderStatus({
    ...prev,code,message:statusText(code),lastAttemptAt:now,lastTrigger:trigger,
    lastSuccessAt:wipe?null:prev.lastSuccessAt||null,
    nextAllowedAt:now+retryMs,failures,
    resetFiveAt:wipe?null:prev.resetFiveAt||null,
    resetWeekAt:wipe?null:prev.resetWeekAt||null,
    scope:wipe?null:prev.scope||null
  });
  await scheduleRetry(now+retryMs);
  return {ok:false,code};
}


// ---- v1.5 Resume after reset ----
// When a limit runs out, remember the open conversation (and save a checkpoint). At reset (v1.8.2)
// AI LimitScope presses ChatGPT's own "Continue" button in that chat so the task goes on, as the user
// set it up. Nothing is typed. If the button is not there, the old way remains: notify, and on click
// paste the continuation prompt for the user to send.
const RESUME='alsResumeV15',RESUME_ALARM='als-resume';
const CONV_URL=/^https:\/\/chatgpt\.com\/(?:g\/[\w-]+\/)?c\/[\w-]+/;
const EXHAUSTED=2; // remaining % at or below which a window counts as used up
function resumeWindow(latest,resets,now=Date.now()){
  // Weekly first: a 5-hour reset does not help when the weekly limit is gone.
  for(const key of ['week','five'])
    if(latest&&latest[key]<=EXHAUSTED&&Number.isFinite(resets[key])&&resets[key]>now)return {window:key,resetAt:resets[key]};
  return null;
}
async function armResume({text,goal,conversationUrl,window,resetAt,auto=false,checkpointId=null,midTask=true}){
  if(!Number.isFinite(resetAt)||resetAt<=Date.now())return {ok:false,error:'no-reset-time'};
  const match=String(conversationUrl||'').match(CONV_URL);
  if((typeof text!=='string'||!text.trim())&&!match)return {ok:false,error:'no-checkpoint'};
  const state={status:'armed',armedAt:Date.now(),resetAt,window:window==='week'?'week':'five',
    text:String(text||'').slice(0,22000),attempts:0,goal:String(goal||'').slice(0,140),conversationUrl:match?match[0]:null,auto:!!auto,checkpointId,midTask:midTask!==false};
  await chrome.storage.local.set({[RESUME]:state});
  await chrome.alarms.create(RESUME_ALARM,{when:resetAt+60000});
  pushOfflineSchedule(true).catch(()=>{});
  return {ok:true,state};
}
async function cancelResume(){
  await chrome.storage.local.remove(RESUME);await chrome.alarms.clear(RESUME_ALARM);
  pushOfflineSchedule(true).catch(()=>{});
  return {ok:true};
}
// store:cut
async function offlineEnabled(){
  const cfg=(await chrome.storage.local.get(OFFLINE))[OFFLINE];
  return !!(cfg?.enabled&&cfg.url&&cfg.secret);
}
// store:end
//store+ async function offlineEnabled(){return false;}
async function fireResume(){
  const st=(await chrome.storage.local.get(RESUME))[RESUME];
  if(!st||!['armed','retrying'].includes(st.status))return {ok:false};
  const settings=(await chrome.storage.local.get(SETTINGS))[SETTINGS]||{};
  const override=await taskOverride();
  if(override?.mode==='stop'){await chrome.storage.local.set({[RESUME]:{...st,status:'cancelled'}});return {ok:false,stopped:true};}
  if(override)await chrome.storage.local.remove(OVERRIDE); // the choice was for this run-out only
  if(settings.autoContinue===true&&st.conversationUrl){ // only after the user picked a rule
    const r=await autoContinue(st).catch(e=>({ok:false,reason:String(e?.message||e).slice(0,120)}));
    if(r.ok){
      await chrome.storage.local.set({[RESUME]:{...st,status:'continued',continuedAt:Date.now(),started:!!r.started}});
      await chrome.alarms.clear(RESUME_ALARM);pushOfflineSchedule(true).catch(()=>{});
      const away=await isAway();
      await logAway(T(`Limit sıfırlandı, görev devam etti (${r.label||'Continue'})`,`Limit reset, task continued (${r.label||'Continue'})`));
      if(away&&await telegramConfig())sendTelegramKb(T('AI LimitScope\n▶ Limit sıfırlandı, görev kaldığı yerden devam ediyor.','AI LimitScope\n▶ Limit reset, the task is going on.'),MENU_KB()).catch(()=>{});
      return notify('als-resume-done','Limit reset — task continued',
        `AI LimitScope pressed ChatGPT's “${r.label||'Continue'}”${st.goal?` for “${st.goal.slice(0,70)}”`:''}.`,{external:false});
    }
    if(st.midTask===false){ // no task was seen when the limit ran out and there is nothing to continue: stay quiet
      await chrome.storage.local.set({[RESUME]:{...st,status:'nothing',firedAt:Date.now()}});await chrome.alarms.clear(RESUME_ALARM);
      return {ok:false,nothing:true};
    }
    const attempts=(st.attempts||0)+1;
    if(attempts<4){ // ChatGPT may show the button a little after the reset: try again in 3 minutes.
      await chrome.storage.local.set({[RESUME]:{...st,status:'retrying',attempts,lastError:r.reason||'',seen:r.seen||[]}});
      await chrome.alarms.create(RESUME_ALARM,{when:Date.now()+3*60000});
      return {ok:false,retry:true};
    }
    await chrome.storage.local.set({[RESUME]:{...st,status:'due',firedAt:Date.now(),attempts,lastError:r.reason||'',seen:r.seen||[]}});
    await logAway(T('Limit sıfırlandı ama ChatGPT Continue butonu göstermedi; görev bitmemişse sohbete bak','Limit reset but ChatGPT showed no Continue button; check the chat if the task was not finished'));
    const label=st.window==='week'?'weekly':'5-hour';
    return notify('als-resume',`Your ${label} limit has reset`,
      st.text?'ChatGPT showed no Continue button. If your task had finished, there is nothing to do. Otherwise click to paste a continuation prompt for you to send.':'ChatGPT showed no Continue button. If your task had finished, there is nothing to do. Otherwise click to open the chat.',
      {external:!await offlineEnabled()});
  }
  await chrome.storage.local.set({[RESUME]:{...st,status:'due',firedAt:Date.now()}});
  const label=st.window==='week'?'weekly':'5-hour';
  // The user's worker already sends the Telegram message for this event when offline alerts are on.
  return notify('als-resume',`Your ${label} limit has reset`,
    `Click to continue${st.goal?`: “${st.goal.slice(0,80)}”`:' where you left off'}. The continuation prompt will be pasted for you to review and send.`,
    {external:!await offlineEnabled(),externalMessage:'Open ChatGPT on your computer to continue where you left off.'});
}
// Open (or reuse) the saved chat without stealing focus, then press ChatGPT's Continue button.
async function autoContinue(st){
  const tabs=await chatTabs();
  let tab=tabs.find(t=>t.url?.startsWith(st.conversationUrl));
  if(!tab)tab=await chrome.tabs.create({url:st.conversationUrl,active:false});
  await waitForTab(tab.id);await new Promise(r=>setTimeout(r,2500));
  const ask=async wait=>{try{return await chrome.tabs.sendMessage(tab.id,{type:'ALS_CLICK_CONTINUE',wait});}
    catch(_){if(await injectContent(tab.id)){await new Promise(r=>setTimeout(r,600));return chrome.tabs.sendMessage(tab.id,{type:'ALS_CLICK_CONTINUE',wait}).catch(()=>null);}return null;}};
  let r=await ask(15000);
  if(!r?.ok&&!st.attempts&&st.midTask!==false){ // an old page may not know the limit has reset: reload once and look again
    await chrome.tabs.reload(tab.id);await waitForTab(tab.id);await new Promise(r=>setTimeout(r,3000));
    r=await ask(20000);
  }
  return r||{ok:false,reason:'chat-not-reachable'};
}
function waitForTab(tabId,timeout=20000){
  return new Promise(resolve=>{
    let done=false;const finish=()=>{if(done)return;done=true;chrome.tabs.onUpdated.removeListener(on);clearTimeout(timer);resolve();};
    const on=(id,change)=>{if(id===tabId&&change.status==='complete')finish();};
    const timer=setTimeout(finish,timeout);
    chrome.tabs.onUpdated.addListener(on);
    chrome.tabs.get(tabId).then(t=>{if(t.status==='complete')finish();},finish);
  });
}
async function continueResume(){
  const st=(await chrome.storage.local.get(RESUME))[RESUME];
  if(!st?.text&&!st?.conversationUrl)return {ok:false,error:'not-armed'};
  const tabs=await chatTabs();
  let tab=st.conversationUrl?tabs.find(t=>t.url?.startsWith(st.conversationUrl)):null;
  tab=tab||tabs.sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0]||null;
  if(st.conversationUrl&&(!tab||!tab.url.startsWith(st.conversationUrl))){
    tab=tab?await chrome.tabs.update(tab.id,{url:st.conversationUrl,active:true}):await chrome.tabs.create({url:st.conversationUrl,active:true});
  }else if(!tab)tab=await chrome.tabs.create({url:CHAT_PREFIX,active:true});
  else await chrome.tabs.update(tab.id,{active:true});
  try{await chrome.windows?.update(tab.windowId,{focused:true});}catch(_){}
  await waitForTab(tab.id);
  await new Promise(r=>setTimeout(r,1500)); // let ChatGPT render its composer
  if(!st.text){await chrome.storage.local.remove(RESUME);await chrome.alarms.clear(RESUME_ALARM);return {ok:true,opened:true};}
  let result=null;
  for(let attempt=0;attempt<3&&!result?.ok;attempt++){
    try{result=await chrome.tabs.sendMessage(tab.id,{type:'ALS_PASTE_PROMPT',text:st.text});}
    catch(_){await injectContent(tab.id);}
    if(!result?.ok)await new Promise(r=>setTimeout(r,1200));
  }
  if(result?.ok){await chrome.storage.local.remove(RESUME);await chrome.alarms.clear(RESUME_ALARM);pushOfflineSchedule(true).catch(()=>{});}
  return result||{ok:false,error:'paste-failed'};
}
let autoResumeBusy=false;
async function maybeAutoResume(latest,resets,settings){
  // Nothing is read from a chat or pressed before the user answered the first-run question.
  if(settings.onboarded!==true||settings.autoResume===false||autoResumeBusy)return;
  const target=resumeWindow(latest,resets);if(!target)return;
  const existing=(await chrome.storage.local.get(RESUME))[RESUME];
  if(['armed','retrying'].includes(existing?.status)&&Math.abs(existing.resetAt-target.resetAt)<10*60000)return;
  const C=globalThis.AILimitScopeContextPlanner,I=globalThis.AILimitScopeIntelligence;if(!C?.checkpoint)return;
  autoResumeBusy=true;
  try{
    const tab=(await chatTabs()).filter(t=>CONV_URL.test(t.url||'')).sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0];
    if(!tab)return; // no open conversation to save
    let reply=null;
    try{reply=await chrome.tabs.sendMessage(tab.id,{type:'ALS_CONTEXT_ON_DEMAND'});}
    catch(_){if(await injectContent(tab.id)){await new Promise(r=>setTimeout(r,400));reply=await chrome.tabs.sendMessage(tab.id,{type:'ALS_CONTEXT_ON_DEMAND'}).catch(()=>null);}}
    // The checkpoint is a fallback only; Continue at reset needs just the chat address.
    let result=null,id=null;
    if(reply?.messages?.length){
      const data=await chrome.storage.local.get([USAGE,READER,TASK_EVENTS,'alsCheckpointsV10']);
      const learning=I?.buildModel?I.buildModel(data[USAGE]?.readings||[],data[TASK_EVENTS]||[]):null;
      result=C.checkpoint(reply,{latest,reader:data[READER],learning});
      if(result?.ok){
        id=`cp-${Date.now()}`;
        const item={id,at:Date.now(),text:result.text,goal:result.goal,category:result.category,conversation:reply.conversation||null,
          scope:data[READER]?.scope||null,source:'auto-limit-reached',independentlyVerified:false};
        await chrome.storage.local.set({alsCheckpointsV10:[...(data.alsCheckpointsV10||[]),item].slice(-15)});
      }
    }
    // Was a task running, or did one just end, when the limit ran out? Readings can lag a few minutes.
    const act=(await chrome.storage.local.get(ACTIVITY))[ACTIVITY],midTask=Number.isFinite(act?.at)&&Date.now()-act.at<10*60000;
    const armed=await armResume({midTask,text:result?.ok?result.text:'',goal:result?.ok?result.goal:'',conversationUrl:tab.url,...target,auto:true,checkpointId:id});
    const auto=settings.autoContinue===true;
    if(armed.ok){logAway(T(`${target.window==='week'?'Haftalık':'5 saatlik'} limit bitti; yarım kalan görev varsa ${hhmm(target.resetAt+60000)} gibi devam edecek`,`${target.window==='week'?'Weekly':'5-hour'} limit used up; an unfinished task continues at ${hhmm(target.resetAt+60000)}`)).catch(()=>{});
      tgDecision('out',{window:target.window,resetAt:target.resetAt}).catch(()=>{});}
    if(armed.ok)await notify('als-resume-armed',`${target.window==='week'?'Weekly':'5-hour'} limit used up`,
      auto?`If a task was cut off, I'll press ChatGPT's Continue in this chat at ${fmtTime(target.resetAt+60000)}. Keep Chrome open.`:
      `I'll remind you at ${fmtTime(target.resetAt+60000)} and paste the continuation prompt into this chat.`,{external:false});
  }finally{autoResumeBusy=false;}
}

// ---- v1.10 Away mode: decide once, act while the user is away, report when they are back ----
// The user picks a rule once (finish / continue / ask). While they are away (no keyboard or mouse
// for 5 minutes, or the screen is locked) nothing is asked on screen: the rule applies, Telegram
// offers buttons to steer it, and one summary is shown on return. Telegram button presses are
// accepted only from the user's own chat, and only from a fixed menu: no free text reaches ChatGPT.
const AWAY='alsAwayV110',OVERRIDE='alsTaskOverrideV110',TG_OFFSET='alsTgOffsetV110',TG_ALARM='als-tg-poll';
const TR=/^tr/i.test(globalThis.navigator?.language||'');
const T=(tr,en)=>TR?tr:en;
const POLICY_TEXT={finish:T('Görevi bitir','Finish the task'),continue:T('Sadece devam ettir','Only continue'),ask:T('Bana sor','Ask me')};
async function awayState(){return (await chrome.storage.local.get(AWAY))[AWAY]||{away:false,log:[]};}
async function isAway(){return !!(await awayState()).away;}
async function logAway(text,key=null){
  const st=await awayState();if(!st.away)return;
  const log=Array.isArray(st.log)?st.log:[];
  if(key&&log.some(x=>x.key===key))return;
  log.push({at:Date.now(),text:String(text).slice(0,160),key});
  await chrome.storage.local.set({[AWAY]:{...st,log:log.slice(-20)}});
}
const hhmm=t=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
async function onIdleState(state){
  const st=await awayState();
  if(state==='active'){
    if(!st.away)return;
    const log=st.log||[];
    await chrome.storage.local.set({[AWAY]:{away:false,log:[],lastSummary:log.length?{at:Date.now(),since:st.since,log}:st.lastSummary||null}});
    if(log.length){
      const body=log.map(x=>`${hhmm(x.at)} · ${x.text}`).join('\n');
      await notify('als-away',T('Sen yokken','While you were away'),body.slice(0,900));
    }
  }else if(!st.away){
    await chrome.storage.local.set({[AWAY]:{away:true,since:Date.now(),log:[],lastSummary:st.lastSummary||null}});
  }
}
if(chrome.idle?.onStateChanged){
  try{chrome.idle.setDetectionInterval(300);}catch(_){}
  chrome.idle.onStateChanged.addListener(s=>onIdleState(s).catch(console.warn));
}
// The task-level choice made from Telegram. It lasts until the next reset has been handled.
async function taskOverride(){
  const o=(await chrome.storage.local.get(OVERRIDE))[OVERRIDE];
  return o&&Date.now()-o.at<36*3600000?o:null;
}
// ---- Telegram buttons ----
async function tgCall(cfg,method,payload){
  try{
    const r=await fetch(`https://api.telegram.org/bot${cfg.botToken}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const b=await r.json().catch(()=>null);return b?.ok?b.result:null;
  }catch(_){return null;}
}
const DECIDE_KB=()=>({inline_keyboard:[
  [{text:T('✅ Görevi bitir','✅ Finish the task'),callback_data:'als:finish'},{text:T('▶ Dokunma, sürdür','▶ Leave it, continue'),callback_data:'als:continue'}],
  [{text:T('⏸ Durdur','⏸ Stop'),callback_data:'als:stop'},{text:T('📊 Durum','📊 Status'),callback_data:'als:status'}]]});
const MENU_KB=()=>({inline_keyboard:[
  [{text:T('📊 Durum','📊 Status'),callback_data:'als:status'},{text:T('⚙ Kural','⚙ Rule'),callback_data:'als:rule'}]]});
async function sendTelegramKb(text,keyboard){
  const cfg=await telegramConfig();if(!cfg)return null;
  if(chrome.permissions?.contains&&!await chrome.permissions.contains({origins:['https://api.telegram.org/*']}))return null;
  await ensureTgPolling();
  return tgCall(cfg,'sendMessage',{chat_id:String(cfg.chatId),text,disable_web_page_preview:true,reply_markup:keyboard});
}
async function tgDecision(kind,{window,left,threshold,resetAt}){
  const settings=(await chrome.storage.local.get(SETTINGS))[SETTINGS]||{};
  const lim=window==='week'?T('haftalık','weekly'):T('5 saatlik','5-hour');
  const rule=POLICY_TEXT[settings.policy||'ask'];
  const head=kind==='out'?T(`⛔ ${lim} limit bitti`,`⛔ ${lim} limit used up`):T(`⚠ ${lim} limit azaldı: %${Math.round(left)} (sınırın %${threshold})`,`⚠ ${lim} limit low: ${Math.round(left)}% (your limit ${threshold}%)`);
  const when=Number.isFinite(resetAt)?T(` · sıfırlanma ${hhmm(resetAt)}`,` · resets ${hhmm(resetAt)}`):'';
  const tail=T(`Cevap vermezsen kuralın uygulanır: ${rule}.`,`If you don't answer, your rule applies: ${rule}.`);
  return sendTelegramKb(`AI LimitScope\n${head}${when}\n${tail}`,DECIDE_KB());
}
async function tgStatusText(){
  const d=await chrome.storage.local.get([USAGE,READER,ACTIVITY,SETTINGS,'alsFinishModeV18',RESUME,OVERRIDE,'alsDraftV04']);
  const live=d[USAGE]?.live,r=d[READER]||{},act=d[ACTIVITY],fm=d.alsFinishModeV18,res=d[RESUME],s=d[SETTINGS]||{};
  const lines=['AI LimitScope'];
  if(live)lines.push(T(`5 saatlik: %${Math.round(live.five)}${r.resetFiveAt?` (sıfırlanma ${hhmm(r.resetFiveAt)})`:''} · haftalık: %${Math.round(live.week)}`,
    `5-hour: ${Math.round(live.five)}%${r.resetFiveAt?` (resets ${hhmm(r.resetFiveAt)})`:''} · weekly: ${Math.round(live.week)}%`));
  const running=act?.status==='responding'&&Date.now()-act.at<3*60000;
  lines.push(running?T('Görev: çalışıyor','Task: running'):T('Görev: çalışmıyor','Task: not running'));
  const lvl=fm?.on?`${fm.label||'—'} (${T('senin ayarın','your setting')}: ${fm.originalLabel||'—'})`:(d.alsDraftV04?.modelLabel||'');
  if(lvl)lines.push(T(`Seviye: ${lvl}`,`Level: ${lvl}`));
  if(['armed','retrying'].includes(res?.status))lines.push(T(`Sıfırlanınca devam edecek: ${hhmm(res.resetAt+60000)}`,`Will continue at reset: ${hhmm(res.resetAt+60000)}`));
  const o=await taskOverride();
  lines.push(T(`Kural: ${POLICY_TEXT[s.policy||'ask']}`,`Rule: ${POLICY_TEXT[s.policy||'ask']}`)+(o?T(` · bu görev için: ${POLICY_TEXT[o.mode]||T('Durdur','Stop')}`,` · this task: ${POLICY_TEXT[o.mode]||'Stop'}`):''));
  return lines.join('\n');
}
async function applyTgChoice(data){
  if(data==='als:status')return {text:await tgStatusText(),kb:MENU_KB()};
  if(data==='als:rule')return {text:T('Varsayılan kural:','Default rule:'),kb:{inline_keyboard:[
    [{text:POLICY_TEXT.finish,callback_data:'als:rule:finish'}],[{text:POLICY_TEXT.continue,callback_data:'als:rule:continue'}],[{text:POLICY_TEXT.ask,callback_data:'als:rule:ask'}]]}};
  const rule=/^als:rule:(finish|continue|ask)$/.exec(data);
  if(rule){await setPolicy(rule[1]);return {text:T(`✓ Kural: ${POLICY_TEXT[rule[1]]}`,`✓ Rule: ${POLICY_TEXT[rule[1]]}`)};}
  const mode=/^als:(finish|continue|stop)$/.exec(data)?.[1];if(!mode)return null;
  await chrome.storage.local.set({[OVERRIDE]:{mode,at:Date.now(),source:'telegram'}});
  if(mode==='stop'){
    let stopped=false;
    for(const tab of await chatTabs()){const r=await chrome.tabs.sendMessage(tab.id,{type:'ALS_STOP_REPLY'}).catch(()=>null);stopped=stopped||!!r?.stopped;}
    const res=(await chrome.storage.local.get(RESUME))[RESUME];
    if(['armed','retrying'].includes(res?.status)){await chrome.storage.local.set({[RESUME]:{...res,status:'cancelled'}});await chrome.alarms.clear(RESUME_ALARM);}
    await logAway(T('Telegram: durduruldu','Telegram: stopped'));
    return {text:stopped?T('✓ Görev durduruldu. Sıfırlanınca devam etmeyecek.','✓ Task stopped. It won’t continue at reset.'):T('✓ Sıfırlanınca devam etmeyecek. (Çalışan cevap yoktu.)','✓ It won’t continue at reset. (No reply was running.)')};
  }
  await logAway(mode==='finish'?T('Telegram: görevi bitir seçildi','Telegram: finish the task'):T('Telegram: dokunma, sürdür seçildi','Telegram: leave it, continue'));
  return {text:mode==='finish'?T('✓ Görevi bitireceğim: gerekirse seviyeyi düşürür, sıfırlanınca devam ettiririm.','✓ I’ll finish it: lower the level if needed and continue at reset.'):
    T('✓ Seviyeye dokunmayacağım; sıfırlanınca devam ettiririm.','✓ I won’t touch the level; it continues at reset.')};
}
async function pollTelegram(){
  const cfg=await telegramConfig();if(!cfg){await chrome.alarms.clear(TG_ALARM);return;}
  const offset=(await chrome.storage.local.get(TG_OFFSET))[TG_OFFSET]||0;
  const updates=await tgCall(cfg,'getUpdates',{offset,timeout:0,allowed_updates:['callback_query','message']});
  if(!Array.isArray(updates)||!updates.length)return;
  await chrome.storage.local.set({[TG_OFFSET]:updates.at(-1).update_id+1});
  for(const u of updates){
    const cq=u.callback_query,msg=u.message;
    const chat=String(cq?.message?.chat?.id??msg?.chat?.id??'');
    if(chat!==String(cfg.chatId))continue; // only the user's own chat
    if(cq){
      const out=await applyTgChoice(String(cq.data||''));
      await tgCall(cfg,'answerCallbackQuery',{callback_query_id:cq.id});
      if(out){
        if(cq.message?.message_id&&!/^als:(status|rule)$/.test(cq.data))await tgCall(cfg,'editMessageReplyMarkup',{chat_id:chat,message_id:cq.message.message_id,reply_markup:{inline_keyboard:[]}});
        await tgCall(cfg,'sendMessage',{chat_id:chat,text:out.text,reply_markup:out.kb||undefined});
      }
    }else if(/^\/?(durum|status|start|menu|menü)\b/i.test(String(msg?.text||'').trim())){
      await tgCall(cfg,'sendMessage',{chat_id:chat,text:await tgStatusText(),reply_markup:MENU_KB()});
    }
  }
}
async function ensureTgPolling(){
  const cfg=await telegramConfig();
  if(!cfg){await chrome.alarms.clear(TG_ALARM);return;}
  if(!await chrome.alarms.get(TG_ALARM))await chrome.alarms.create(TG_ALARM,{periodInMinutes:0.5});
}
async function setPolicy(policy){
  const cur=(await chrome.storage.local.get(SETTINGS))[SETTINGS]||{};
  await chrome.storage.local.set({[SETTINGS]:{...cur,policy,onboarded:true,autoEfficiency:policy==='finish',autoContinue:policy!=='ask'}});
}
chrome.storage.onChanged?.addListener?.((changes,area)=>{
  if(area!=='local')return;
  const f=changes.alsFinishModeV18?.newValue,o=changes.alsFinishModeV18?.oldValue;
  if(f&&(f.note!==o?.note||f.label!==o?.label)){
    if(f.on&&f.label)logAway(T(`Seviye ${f.originalLabel||'—'} → ${f.label} (limitini korumak için)`,`Level ${f.originalLabel||'—'} → ${f.label} (to protect your limit)`)).catch(()=>{});
    else if(f.note==='restored')logAway(T(`Limit rahatladı, ayarın geri geldi: ${f.label||f.originalLabel||''}`,`Limit comfortable again, your setting is back: ${f.label||f.originalLabel||''}`)).catch(()=>{});
  }
  if(changes[TELEGRAM])ensureTgPolling().catch(()=>{});
});
ensureTgPolling().catch(()=>{});

// ---- v1.3 Offline alerts: push a schedule of future alerts to the user's Cloudflare Worker ----
const fmtTime=t=>{try{return new Date(t).toLocaleString([], {weekday:'short',hour:'2-digit',minute:'2-digit'});}catch(_){return new Date(t).toISOString();}};
// store:cut
function buildOfflineSchedule({latest,reader,readings,events,mode,resume},now=Date.now()){
  const out=[];
  const armed=['armed','retrying'].includes(resume?.status)&&Number.isFinite(resume.resetAt)&&resume.resetAt>now?resume:null;
  if(armed)out.push({key:'resume',at:armed.resetAt+60000,
    text:`AI LimitScope — Your ChatGPT ${armed.window==='week'?'weekly':'5-hour'} limit has reset. Your checkpoint is saved: open ChatGPT and click the AI LimitScope notification (or Tools → Continue now) to pick up where you left off.`});
  if(!latest)return out;
  for(const [key,label,resetAt] of [['five','5-hour',reader?.resetFiveAt],['week','weekly',reader?.resetWeekAt]]){
    if(armed?.window===key)continue;
    if(Number.isFinite(resetAt)&&resetAt>now+60000&&resetAt<now+8*86400000&&latest[key]<70)
      out.push({key:`reset-${key}`,at:resetAt+60000,text:`AI LimitScope — Your ChatGPT ${label} limit has reset (it was at ${Math.round(latest[key])}% left). You can continue your work.`});
  }
  const I=globalThis.AILimitScopeIntelligence;
  if(I?.buildModel){
    try{
      const model=I.buildModel(readings,events,now);
      for(const [key,label] of [['five','5-hour'],['week','weekly']]){
        const s=model[key];
        if(s?.reliability!=='moderate'||!Number.isFinite(s.etaMinutes)||s.paused||s.stale)continue;
        const depleteAt=now+s.etaMinutes*60000;
        const resetAt=key==='five'?reader?.resetFiveAt:reader?.resetWeekAt;
        if(Number.isFinite(resetAt)&&resetAt<depleteAt)continue;
        out.push({key:`deplete-${key}`,at:Math.max(now+5*60000,depleteAt-10*60000),
          text:`AI LimitScope — At the last observed rate your ${label} limit may run out around ${fmtTime(depleteAt)}. If a task is still running in the cloud, check it or save a checkpoint.`});
      }
    }catch(e){console.warn('AI LimitScope offline forecast:',e);}
  }
  if(mode==='active')
    out.push({key:'went-offline',at:now+45*60000,
      text:`AI LimitScope — No new usage data since ${fmtTime(now)} while a task was running. Your computer or Chrome may be off; the task may still be using your limit.`});
  return out;
}
let lastOfflinePush={hash:'',at:0};
async function pushOfflineSchedule(force=false){
  const data=await chrome.storage.local.get([OFFLINE,USAGE,READER,TASK_EVENTS,RESUME]);
  const cfg=data[OFFLINE];
  if(!cfg?.enabled||!/^https:\/\/[\w.-]+\.workers\.dev\/?$/.test(cfg.url||'')||typeof cfg.secret!=='string'||cfg.secret.length<16)return {ok:false,error:'not-configured'};
  const usage=data[USAGE]||{},reader=data[READER]||{};
  const readings=Array.isArray(usage.readings)?usage.readings:[];
  const latest=[usage.live,readings.at(-1)].filter(p=>p&&Number.isFinite(p.at)).sort((a,b)=>b.at-a.at)[0]||null;
  const events=buildOfflineSchedule({latest,reader,readings,events:data[TASK_EVENTS]||[],mode:reader.mode,resume:data[RESUME]});
  // Free-plan friendly: only push when the schedule meaningfully changed (5-minute rounding).
  const hash=JSON.stringify(events.map(e=>[e.key,Math.round(e.at/300000)]));
  const now=Date.now();
  if(!force&&(hash===lastOfflinePush.hash&&now-lastOfflinePush.at<30*60000||now-lastOfflinePush.at<3*60000))return {ok:true,skipped:true};
  try{
    const response=await fetch(cfg.url.replace(/\/$/,'')+'/schedule',{method:'POST',
      headers:{'Content-Type':'application/json','Authorization':`Bearer ${cfg.secret}`},body:JSON.stringify({events})});
    const body=await response.json().catch(()=>({}));
    if(!response.ok||!body.ok)return {ok:false,error:body.error||`HTTP ${response.status}`};
    lastOfflinePush={hash,at:now};
    await chrome.storage.local.set({alsOfflineStatusV13:{at:now,scheduled:body.scheduled,next:events.map(e=>({key:e.key,at:e.at}))}});
    return {ok:true,scheduled:body.scheduled,events};
  }catch(error){return {ok:false,error:String(error?.message||error).slice(0,120)};}
}
async function testOffline(){
  const cfg=(await chrome.storage.local.get(OFFLINE))[OFFLINE];
  if(!cfg?.url||!cfg?.secret)return {ok:false,error:'not-configured'};
  try{
    const response=await fetch(cfg.url.replace(/\/$/,'')+'/test',{method:'POST',headers:{'Authorization':`Bearer ${cfg.secret}`}});
    const body=await response.json().catch(()=>({}));
    if(!response.ok||!body.ok)return {ok:false,error:body.error||`HTTP ${response.status}`};
    const pushed=await pushOfflineSchedule(true);
    return {ok:true,scheduled:pushed.scheduled??0};
  }catch(error){return {ok:false,error:String(error?.message||error).slice(0,120)};}
}

// store:end
//store+ async function pushOfflineSchedule(){return {ok:false};}
// Re-check the latest fresh reading immediately after the user changes alert settings.
async function reevaluateAlerts(){
  const data=await chrome.storage.local.get([USAGE,READER,SETTINGS,LOW_ALERTS]);
  const usage=data[USAGE]||{},reader=data[READER]||{};
  const last=[usage.live,...(Array.isArray(usage.readings)?usage.readings.slice(-1):[])]
    .filter(p=>p&&Number.isFinite(p.at)).sort((a,b)=>b.at-a.at)[0];
  if(!last||Date.now()-last.at>10*60000||typeof reader.scope!=='string')return {ok:false,code:'no-fresh-reading'};
  await evaluateLowLimitAlerts({...last,scope:reader.scope},data[SETTINGS]||{},data[LOW_ALERTS],
    {five:reader.resetFiveAt,week:reader.resetWeekAt});
  return {ok:true};
}
async function testNotification(){
  let permissionLevel='unknown';
  try{permissionLevel=await chrome.notifications.getPermissionLevel?.()||'unknown';}catch(_){}
  const delivery=await notify('als-test','AI LimitScope — Test alert',
    'If you can read this, Chrome notifications work. Low-limit alerts will look like this.');
  return {ok:delivery.chromeOk,permissionLevel,...delivery};
}

chrome.runtime.onInstalled.addListener(details=>configuration().then(async()=>{
  // Upgrades must not inherit a very long transient backoff from the old build.
  if(details.reason==='update'){
    const d=await chrome.storage.local.get(READER),p=d[READER]||{};
    if(!['rate-limited','access-denied'].includes(p.code)){
      await chrome.storage.local.set({[READER]:{...p,lastAttemptAt:0,nextAllowedAt:0}});
    }
  }
  // Tabs opened before install/update have no (or an orphaned) content script.
  if(['install','update'].includes(details.reason))await injectIntoOpenChatTabs();
  return check('install');
}).catch(console.warn));

// store:cut
// ---- v1.7: badge docked on the ChatGPT desktop app (Windows helper, Native Messaging) ----
// The helper only receives the numbers shown on the badge; it never sees chat content.
const DOCK_HOST='com.ailimitscope.dock', DOCK_STATUS='alsDockStatusV17', DOCK_RETRY=25000;
const UA=globalThis.navigator?.userAgent??'Windows';
const IS_SAFARI=/Safari\//.test(UA)&&!/Chrome\/|Chromium\/|Edg\//.test(UA);
// The badge helper exists for Windows and for Chromium browsers on macOS (not Safari).
const HELPER_OS=/Windows/i.test(UA)?'windows':(/Macintosh|Mac OS X/i.test(UA)&&!IS_SAFARI)?'mac':null;
// One switch: Desktop mode. It also shows the badge, unless the badge was hidden from its own menu.
const dockWanted=s=>!!HELPER_OS&&s?.desktopMode===true&&s?.dockBadge!==false;
let dockPort=null, dockLastTry=0, dockLastPayload='';
async function setDockStatus(patch){
  const cur=(await chrome.storage.local.get(DOCK_STATUS))[DOCK_STATUS]||{};
  await chrome.storage.local.set({[DOCK_STATUS]:{...cur,...patch,at:Date.now()}});
}
function dockErrorState(message){
  if(/not found/i.test(message))return 'not-installed';
  if(/forbidden/i.test(message))return 'wrong-id';
  return 'stopped';
}
async function ensureDock(force=false){
  const settings=(await chrome.storage.local.get(SETTINGS))[SETTINGS]||{};
  if(!dockWanted(settings)){
    if(dockPort){const p=dockPort;dockPort=null;try{p.postMessage({type:'quit'});p.disconnect();}catch(_){}await setDockStatus({state:'off',attached:false});}
    return {ok:false,reason:'off'};
  }
  if(dockPort)return {ok:true,connected:true};
  if(typeof chrome.runtime.connectNative!=='function')return {ok:false,reason:'unsupported'};
  const now=Date.now();
  if(!force&&now-dockLastTry<DOCK_RETRY)return {ok:false,reason:'throttled'};
  dockLastTry=now;dockLastPayload='';
  let port;
  try{port=chrome.runtime.connectNative(DOCK_HOST);}
  catch(error){await setDockStatus({state:'error',message:String(error?.message||error).slice(0,160),attached:false});return {ok:false};}
  dockPort=port;
  await setDockStatus({state:'connecting',message:'',attached:false});
  port.onMessage.addListener(m=>handleDockMessage(m).catch(console.warn));
  port.onDisconnect.addListener(()=>{
    const message=chrome.runtime.lastError?.message||'';
    if(dockPort===port)dockPort=null;
    setDockStatus({state:dockErrorState(message),message:message.slice(0,160),attached:false}).catch(()=>{});
  });
  return {ok:true,connected:false};
}
async function handleDockMessage(m){
  if(m?.type==='hello'){await setDockStatus({state:'connected',version:String(m.version||'').slice(0,20),message:''});await pushDock(true);}
  else if(m?.type==='status')await setDockStatus({attached:m.attached===true});
  else if(m?.type==='refresh')await check('manual');
  else if(m?.type==='open-panel')await openPanelWindow(m);
  else if(m?.type==='disable'){
    const d=await chrome.storage.local.get(SETTINGS);
    await chrome.storage.local.set({[SETTINGS]:{...(d[SETTINGS]||{}),dockBadge:false}});
    await setDockStatus({state:'off',attached:false});
  }
}
// Clicking the badge opens the full panel in a small window next to it (or focuses the open one).
async function openPanelWindow(anchor={}){
  const url=chrome.runtime.getURL('panel.html?window=1');
  try{
    const open=await chrome.runtime.getContexts?.({contextTypes:['TAB'],documentUrls:[url]});
    if(open?.length){await chrome.windows.update(open[0].windowId,{focused:true,state:'normal'});return {ok:true,reused:true};}
  }catch(_){}
  const w=400,h=660,opts={url:'panel.html?window=1',type:'popup',width:w,height:h,focused:true};
  if(Number.isFinite(anchor.centerX)&&Number.isFinite(anchor.top)){
    opts.left=Math.max(0,Math.round(anchor.centerX-w/2));opts.top=Math.max(0,Math.round(anchor.top));
  }
  await chrome.windows.create(opts);
  return {ok:true};
}
// Same numbers as the mini window: latest reading, freshness, weekly pace, running task.
async function dockState(now=Date.now()){
  const E=globalThis.AILimitScopeEngine,I=globalThis.AILimitScopeIntelligence;
  const d=await chrome.storage.local.get([USAGE,READER,SETTINGS,ACTIVITY,TASK_EVENTS]);
  const u=d[USAGE]||{},readings=Array.isArray(u.readings)?u.readings:[],reader=d[READER]||{};
  const latest=[u.live,readings.at(-1)].filter(p=>p&&Number.isFinite(p.at)).sort((a,b)=>b.at-a.at)[0]||null;
  const fresh=!!latest&&now-latest.at<6*60000;
  const paused=(d[SETTINGS]||{}).autoUsage===false;
  const pct=v=>E.isPct(v)?`${Math.round(v)}%`:'—';
  let pace='',paceTone='';
  if(fresh){
    const p=I.weeklyPace(readings,latest,reader.resetWeekAt,now);
    if(p.status==='too-fast'){pace=`Week runs out ${new Date(p.runOutAt).toLocaleString([], {weekday:'short',hour:'2-digit',minute:'2-digit'})}`;paceTone='fast';}
    else if(p.status==='on-track'){pace=`Today ${pct(p.usedToday)} of ${pct(p.allowance)} · on track`;paceTone='ok';}
    else if(p.status==='learning')pace=`Today ${pct(p.usedToday)} of ${pct(p.allowance)}`;
  }
  const tasks=I.currentTasks(d[TASK_EVENTS]||[]),act=d[ACTIVITY];
  const running=!!(tasks.primary?.state==='observed-active'||tasks.concurrent||(act?.status==='responding'&&now-act.at<90000));
  const band=v=>fresh&&E.isPct(v)?E.quotaBand(v):'unknown';
  const message=paused?'Monitoring paused in AI LimitScope':!latest?(reader.message||'Waiting for AI LimitScope'):!fresh?'Last update is old — keep Chrome open':'';
  return {type:'state',five:E.isPct(latest?.five)?latest.five:null,week:E.isPct(latest?.week)?latest.week:null,
    fiveResetAt:Number.isFinite(reader.resetFiveAt)?reader.resetFiveAt:null,weekResetAt:Number.isFinite(reader.resetWeekAt)?reader.resetWeekAt:null,
    bandFive:band(latest?.five),bandWeek:band(latest?.week),fresh,updatedAt:latest?.at??null,pace,paceTone,running,paused,message};
}
async function pushDock(force=false){
  if(!dockPort)return false;
  const state=await dockState();
  const key=JSON.stringify(state);
  if(!force&&key===dockLastPayload)return false;
  dockLastPayload=key;
  try{dockPort.postMessage(state);return true;}catch(_){return false;}
}
const DOCK_KEYS=[USAGE,READER,ACTIVITY,TASK_EVENTS];
chrome.storage.onChanged?.addListener((change,area)=>{
  if(area!=='local')return;
  if(change[SETTINGS]){
    const before=dockWanted(change[SETTINGS].oldValue),after=dockWanted(change[SETTINGS].newValue);
    if(before!==after)ensureDock(true).catch(console.warn);
    else if(dockPort)pushDock().catch(()=>{});
  }
  if(dockPort&&DOCK_KEYS.some(k=>change[k]))pushDock().catch(()=>{});
});
ensureDock().catch(console.warn);
// store:end
chrome.runtime.onStartup.addListener(()=>configuration().then(()=>ensureDesktopTab(true)).then(()=>check('startup')).catch(console.warn));
chrome.alarms.onAlarm.addListener(a=>{
  if(a.name===RESUME_ALARM){fireResume().catch(console.warn);return;}
  if(a.name===TG_ALARM){pollTelegram().catch(console.warn);return;}
  if(a.name===ALARM||a.name===RETRY_ALARM)check(a.name===RETRY_ALARM?'retry':'alarm').catch(console.warn);
// store:cut
  if(a.name===ALARM){ensureDock().catch(console.warn);pushDock().catch(()=>{});}
// store:end
});
chrome.tabs.onActivated.addListener(()=>check('tab-activated').catch(console.warn));
chrome.tabs.onUpdated.addListener((_id,change,tab)=>{
  if(change.status==='complete'&&tab.url?.startsWith(CHAT_PREFIX))check('tab-loaded').catch(console.warn);
});
chrome.notifications?.onClicked?.addListener(async id=>{
  if(!String(id).startsWith('als-'))return;
  if(String(id).startsWith('als-resume-')&&!/^als-resume-(armed|done)/.test(String(id))){
    chrome.notifications.clear(id).catch(()=>{});continueResume().catch(console.warn);return;
  }
  try{
    const tab=(await chatTabs()).sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0];
    if(tab){await chrome.tabs.update(tab.id,{active:true});await chrome.windows?.update(tab.windowId,{focused:true});}
    await chrome.notifications.clear(id);
  }catch(_){}
});
// Keep alarms present after service-worker restarts; does not force frequent requests.
configuration().catch(console.warn);
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  const fromChat=(sender.url||sender.tab?.url||'').startsWith(CHAT_PREFIX);
  const fromExtension=sender.id===chrome.runtime.id && !sender.tab;
  if (fromChat && message?.type==='ALS_TASK_EVENT'){
    storeTaskEvent(message,sender.tab?.id??null).catch(console.warn);
    // A new send/streaming signal switches to fast refresh right away.
    if(['send','responding'].includes(message.status))check('tab-heartbeat').catch(console.warn);
    return;
  }
  if (fromChat && message?.type==='ALS_OPEN_PANEL'){
    if(chrome.sidePanel?.open)chrome.sidePanel.open({tabId:sender.tab.id}).catch(console.warn);
    else openPanelWindow().catch(console.warn);
    return;
  }
  if (fromChat && (message?.type==='ALS_READER_READY'||message?.type==='ALS_READER_HEARTBEAT')){
    // The content script heartbeat is a backup trigger; normal cooldown and
    // explicit 403/429 backoff still apply. No additional privileges needed.
    const run=()=>check(message.type==='ALS_READER_READY'?'tab-ready':'tab-heartbeat').catch(console.warn);
    if(message.visible===true)markVisible().then(run,run);else run();
    return;
  }
  if (fromExtension && message?.type==='ALS_REFRESH_USAGE'){
    check('manual').then(sendResponse).catch(()=>sendResponse({ok:false,code:'network'}));
    return true;
  }
  if (fromExtension && message?.type==='ALS_AUTO_TOGGLE'){
    chrome.storage.local.get(READER).then(x=>chrome.storage.local.set({
      [READER]:{...(x[READER]||{}),lastAttemptAt:0,nextAllowedAt:0}
    })).then(()=>check('toggle')).then(sendResponse).catch(()=>sendResponse({ok:false,code:'network'}));
    return true;
  }
  if (fromExtension && message?.type==='ALS_REEVALUATE_ALERTS'){
    reevaluateAlerts().then(sendResponse).catch(()=>sendResponse({ok:false,code:'error'}));
    return true;
  }
  if (fromExtension && message?.type==='ALS_TEST_NOTIFICATION'){
    testNotification().then(sendResponse).catch(error=>sendResponse({ok:false,chromeError:String(error)}));
    return true;
  }
// store:cut
  if (fromExtension && message?.type==='ALS_TEST_OFFLINE'){
    testOffline().then(sendResponse).catch(()=>sendResponse({ok:false,error:'failed'}));
    return true;
  }
// store:end
  if (fromExtension && message?.type==='ALS_DESKTOP_MODE'){
    ensureDesktopTab(true).then(r=>{check('manual').catch(()=>{});sendResponse(r);}).catch(()=>sendResponse({ok:false,error:'failed'}));
    return true;
  }
// store:cut
  if (fromExtension && message?.type==='ALS_DOCK'){
    ensureDock(true).then(sendResponse).catch(()=>sendResponse({ok:false,error:'failed'}));
    return true;
  }
// store:end
  if (fromExtension && message?.type==='ALS_RESUME_ARM'){
    armResume({text:message.text,goal:message.goal,conversationUrl:message.conversationUrl,window:message.window,resetAt:message.resetAt,checkpointId:message.checkpointId})
      .then(sendResponse).catch(()=>sendResponse({ok:false,error:'failed'}));
    return true;
  }
  if (fromExtension && message?.type==='ALS_RESUME_CANCEL'){cancelResume().then(sendResponse).catch(()=>sendResponse({ok:false}));return true;}
  if (fromExtension && message?.type==='ALS_RESUME_CONTINUE'){
    continueResume().then(sendResponse).catch(e=>sendResponse({ok:false,error:String(e?.message||e).slice(0,120)}));
    return true;
  }
  if (fromExtension && message?.type==='ALS_SET_POLICY'&&['finish','continue','ask'].includes(message.policy)){
    setPolicy(message.policy).then(()=>sendResponse({ok:true}),()=>sendResponse({ok:false}));return true;
  }
  if (fromExtension && message?.type==='ALS_TEST_TELEGRAM'){
    sendTelegram('AI LimitScope — Telegram test','Telegram alerts are connected. Low-limit alerts will arrive here.')
      .then(sendResponse).catch(()=>sendResponse({ok:false,error:'failed'}));
    return true;
  }
  if (!fromChat||message?.type!=='ALS_RISK_ALERT'||message.level!=='critical')return;
  const description=typeof message.reason==='string'?message.reason.slice(0,160):'Usage risk is critical.';
  const key=typeof message.uniqueKey==='string'?message.uniqueKey.slice(0,160):'unknown';
  chrome.storage.local.get(['alsLastNotificationV04',SETTINGS]).then(async data=>{
    if(data[SETTINGS]?.notifications===false)return;
    const last=data.alsLastNotificationV04;
    if(last?.key===key&&Date.now()-last.at<3600000)return;
    await chrome.storage.local.set({alsLastNotificationV04:{key,at:Date.now()}});
    await notify('als-risk','AI LimitScope — Critical usage risk',description);
  }).catch(console.warn);
});
