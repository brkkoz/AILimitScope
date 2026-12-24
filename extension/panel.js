(() => {
 'use strict';
 if(!chrome.sidePanel)document.documentElement.classList.add('popup'); // Safari: toolbar popup
 const E=globalThis.AILimitScopeEngine,I=globalThis.AILimitScopeIntelligence,C=globalThis.AILimitScopeContextPlanner,$=id=>document.getElementById(id);
 let lastSaving=null; // last lighter-model suggestion, used by the switch button
 const KEYS=['alsUsageV04','alsActivityV04','alsDraftV04','alsSettingsV04','alsLastNotificationV04','alsReaderV05','alsLowLimitAlertStateV07','alsTaskSignalsV10','alsCheckpointsV10','alsRiskFeedbackV10','alsPlanProgressV13','alsOfflineStatusV13','alsResumeV15','alsDockStatusV17','alsModelLabelsV18','alsFinishModeV18','alsAwayV110'];
 let checkpointIdToEdit=null;
 let limitsDirty=false;
let model={live:null,readings:[],events:[],checkpoints:[],feedback:[],activity:null,draft:null,settings:{notifications:true,showWidget:true,autoUsage:true,lowLimitAlerts:true,fiveThreshold:20,weekThreshold:10},reader:null};
 const percent=n=>E.isPct(n)?`${Number(n.toFixed(1))}%`:'—';
 const ageLabel=at=>{if(!at)return'never';const mins=Math.floor((Date.now()-at)/60000);return mins<1?'just now':mins<60?`${mins}m ago`:`${Math.floor(mins/60)}h ago`;};
 const range=n=>Number.isFinite(n)?(n<60?`~${Math.round(n)} min`:`~${Math.floor(n/60)}h ${Math.round(n%60)}m`):'—';
 const fmtPct=x=>Number.isFinite(x)?(x<1?x.toFixed(1):String(Math.round(x)))+'%':'—';
 const whenLabel=t=>{if(!Number.isFinite(t))return'—';const d=new Date(t),today=new Date();
   const sameDay=d.toDateString()===today.toDateString();
   const tomorrow=new Date(today.getTime()+86400000).toDateString()===d.toDateString();
   const hm=d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
   return sameDay?`today ${hm}`:tomorrow?`tomorrow ${hm}`:`${d.toLocaleDateString([],{weekday:'short'})} ${hm}`;};
 function renderModelCosts(compare,currentTier){
   const table=$('modelCostTable');table.replaceChildren();
   const rows=compare.rows,max=Math.max(...rows.map(r=>r.five),0.1);
   for(const row of rows){
     const line=document.createElement('div');line.className='model-line';
     const name=document.createElement('span');name.textContent=row.label+(row.tier===currentTier?' · current':'');
     const val=document.createElement('span');const b=document.createElement('b');b.textContent=fmtPct(row.five);
     const small=document.createElement('small');small.textContent=` 5h · ${fmtPct(row.week)} wk · ${row.samples} tasks`;val.append(b,small);
     const bar=document.createElement('div');bar.className='bar';const i=document.createElement('i');i.style.width=`${Math.max(4,100*row.five/max)}%`;bar.append(i);
     line.append(name,val,bar);table.append(line);
   }
   const ready=rows.length>=2;
   setPill('modelCostPill',ready?`${rows.length} models`:'Learning',ready?'normal':'neutral');
   $('modelCostNote').textContent=ready?`Median cost of one task, learned from ${compare.basis}.`:'Shows after 2 finished tasks on each of two models.';
 }
 function renderPace(latest){
   const p=I.weeklyPace(model.readings,latest,model.reader?.resetWeekAt);
   $('paceBox').hidden=p.status==='no-data';
   if(p.status==='no-data')return;
   const ratio=p.allowance>0?p.usedToday/p.allowance:0;
   $('paceFill').style.width=`${Math.min(100,Math.round(ratio*100))}%`;
   $('paceFill').className='pace-fill'+(ratio>1.5?' way-over':ratio>1?' over':'');
   $('paceToday').textContent=p.overToday?`Today ${fmtPct(p.usedToday)} · over today's ${fmtPct(p.allowance)}`:
     `Today ${fmtPct(p.usedToday)} of ${fmtPct(p.allowance)} · ${fmtPct(p.todayLeft)} left`;
   const resetTxt=`reset ${whenLabel(p.resetAt)}`;
   $('paceForecast').textContent=p.status==='too-fast'?`Runs out ${whenLabel(p.runOutAt)} · ${resetTxt}`:
     p.status==='on-track'?`Lasts until ${resetTxt}`:resetTxt;
   setPill('pacePill',p.status==='too-fast'?'Too fast':p.status==='on-track'?(p.overToday?'Busy day':'On track'):'Learning',
     p.status==='too-fast'?'critical':p.overToday?'warning':p.status==='on-track'?'normal':'neutral');
 }
 // Which window a manual "remind me at reset" should wait for: the one that is lower.
 function resumeTarget(latest){
   const r=model.reader||{};
   const opts=[['five',latest?.five,r.resetFiveAt],['week',latest?.week,r.resetWeekAt]]
     .filter(([,v,at])=>E.isPct(v)&&Number.isFinite(at)&&at>Date.now());
   if(!opts.length)return null;
   opts.sort((a,b)=>a[1]-b[1]);
   return {window:opts[0][0],resetAt:opts[0][2]};
 }
 function renderResume(latest){
   const st=model.resume,armed=st&&['armed','due','retrying'].includes(st.status);
   const autoC=model.settings.autoContinue===true; // no switch in the UI: it just works
   $('resumeCard').classList.toggle('armed',!!armed);
   $('resumeArmed').hidden=!armed;$('resumeArmBtn').hidden=!!armed;
   if(armed){
     const label=st.window==='week'?'weekly':'5-hour';
     setPill('resumePill',st.status==='due'?'Ready':st.status==='retrying'?'Trying':'Armed',st.status==='due'?'normal':'warning');
     $('resumeWhenLabel').textContent=autoC?'Continues at':'Reminder';
     $('resumeWhen').textContent=st.status==='due'?'Limit reset — ready':st.status==='retrying'?'Looking for Continue…':whenLabel(st.resetAt+60000);
     $('resumeSub').textContent=`Your ${label} limit ran out. If a task was cut off, it goes on by itself at reset (keep Chrome open).`;
     const seen=st.seen?.length?` Buttons seen: ${st.seen.join(' · ')}`:'';
     $('resumeGoal').textContent=st.status==='due'&&st.lastError?`ChatGPT showed no Continue button, so nothing was pressed. If your task had finished, there is nothing to do.${seen}`:st.goal?`Task: ${st.goal}`:'';
     $('resumeContinueBtn').textContent=st.text?'Paste continuation prompt':'Open the chat';
     $('resumeContinueBtn').hidden=autoC&&st.status!=='due'; // only needed when Continue was not found
   }else{
     setPill('resumePill',model.settings.autoResume!==false?'Auto':'Off',model.settings.autoResume!==false?'normal':'neutral');
     $('resumeSub').textContent=st?.status==='continued'?`✓ Task continued at ${new Date(st.continuedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})} after the reset.`:
       st?.status==='nothing'?'✓ Limit reset. There was no unfinished task to continue.':
       'Automatic: if the limit runs out mid-task, the task goes on by itself at reset. Nothing to set up.';
     const target=resumeTarget(latest);
     $('resumeArmBtn').hidden=true; // armed automatically when the limit runs out
     $('resumeArmBtn').disabled=!target;
     $('resumeArmBtn').textContent=target?`${autoC?'Continue this chat':'Remind me'} at ${whenLabel(target.resetAt+60000)}`:'Waiting for reset times';
   }
 }
 async function load(){
   const all=await chrome.storage.local.get(KEYS);
   model.readings=Array.isArray(all.alsUsageV04?.readings)?all.alsUsageV04.readings:[];
   model.live=all.alsUsageV04?.live&&Number.isFinite(all.alsUsageV04.live.at)?all.alsUsageV04.live:null;
   model.activity=all.alsActivityV04||null;model.plan=all.alsPlanProgressV13||null;model.offlineStatus=all.alsOfflineStatusV13||null;model.draft=all.alsDraftV04||null;model.labels=all.alsModelLabelsV18||null;model.finish=all.alsFinishModeV18||null;model.away=all.alsAwayV110||null;model.resume=all.alsResumeV15||null;
   model.events=Array.isArray(all.alsTaskSignalsV10)?all.alsTaskSignalsV10:[];
   model.checkpoints=Array.isArray(all.alsCheckpointsV10)?all.alsCheckpointsV10:[];
   model.feedback=Array.isArray(all.alsRiskFeedbackV10)?all.alsRiskFeedbackV10:[];
   model.settings={notifications:true,showWidget:true,autoUsage:true,lowLimitAlerts:true,fiveThreshold:20,weekThreshold:10,...(all.alsSettingsV04||{})};model.reader=all.alsReaderV05||null;model.dock=all.alsDockStatusV17||null;
   model.events=model.events.filter(e=>e.scope===(model.reader?.scope||null));
   model.checkpoints=model.checkpoints.filter(c=>c.scope===(model.reader?.scope||null));
   render();
 }
 function setPill(id,label,band){$(id).textContent=label;$(id).className='pill '+(band||'neutral');}
 function setUsage(key,value,resetAt){
   const valid=E.isPct(value);
   $(key+'Value').textContent=percent(value);
   $(key+'Fill').style.width=valid?value+'%':'0%';
   $(key+'Metric').className='metric '+(valid?E.quotaBand(value):'unknown');
   $(key+'Reset').textContent=valid?E.resetCountdown(resetAt):'Reset unknown';
 }
 function graph(readings){
   const c=$('trendCanvas'),ctx=c.getContext('2d');if(!ctx)return;
   const w=c.width,h=c.height;ctx.clearRect(0,0,w,h);
   const sorted=E.normalizeReadings(readings).slice(-25);
   if(sorted.length<2){$('chartFootnote').textContent='Chart will appear after two observed readings.';return;}
   const x=(i)=>30+(w-45)*i/(sorted.length-1),y=(n)=>h-15-(h-31)*n/100;
   ctx.strokeStyle='#253449';ctx.lineWidth=1;
   for(const v of [25,50,75]){ctx.beginPath();ctx.moveTo(20,y(v));ctx.lineTo(w-10,y(v));ctx.stroke();}
   for(const [key,color] of [['five','#76d9b8'],['week','#aa99fa']]){
     ctx.strokeStyle=color;ctx.lineWidth=2.7;ctx.lineJoin='round';ctx.beginPath();
     sorted.forEach((s,i)=>i?ctx.lineTo(x(i),y(s[key])):ctx.moveTo(x(i),y(s[key])));ctx.stroke();
   }
   $('chartFootnote').textContent=`Last ${sorted.length} readings · green 5-hour · purple weekly`;
 }
 // `live` holds the freshest reading (30-60 s refresh); history keeps ~1-minute spacing.
 const shownReadings=()=>model.live&&(!model.readings.length||model.live.at>model.readings.at(-1).at)?[...model.readings,model.live]:model.readings;
 function render(){
   const summary=E.evaluate(shownReadings(),model.activity),latest=summary.latest;
   const resetValid=summary.available&&model.reader?.lastSuccessAt>=summary.updatedAt;
   setUsage('five',summary.available?latest?.five:null,resetValid?model.reader?.resetFiveAt:null);
   setUsage('week',summary.available?latest?.week:null,resetValid?model.reader?.resetWeekAt:null);
   const r=model.reader;
   // Header status: one dot + a few words.
   const errorCode=r&&!['ok','checking','disabled'].includes(r.code)&&!summary.available;
   $('syncDot').className='sync-dot '+(summary.available?'live':errorCode?'error':latest?'stale':'');
   $('updatedAt').textContent=model.settings.autoUsage===false?'Paused':summary.available?`Live · ${ageLabel(latest.at)}`:
     errorCode?(r.code==='sign-in'?'Sign in to ChatGPT':r.code==='no-tab'?'Open ChatGPT':'Retrying…'):latest?'Stale':'Syncing…';
   $('syncDot').parentElement.title=r?.message||'Waiting for the first reading';
   $('quotaStatus').textContent=!latest?'No reading yet. Keep a signed-in ChatGPT tab open.':
     summary.available?`Read from your ChatGPT session. Refresh: ${r?.mode==='active'?'~30 s (task running)':r?.mode==='idle'?'~5 min (idle)':'~1 min'}.`:'Last reading is stale.';
   const retry=r?.code!=='ok'&&r?.nextAllowedAt>Date.now()?` Next try in ~${Math.max(1,Math.ceil((r.nextAllowedAt-Date.now())/60000))} min.`:'';
   const lastCheck=r?.lastAttemptAt?` Last check ${ageLabel(r.lastAttemptAt)}.`:'';
   $('readerStatus').textContent=model.settings.autoUsage===false?'Automatic monitoring paused.':(r?.message||'Waiting for first check.')+lastCheck+retry;

   // ---- Task state (used by several cards) ----
   const taskState=I.currentTasks(model.events);
   const task=taskState.primary;
   const act=model.activity,actAge=act?.at?Date.now()-act.at:Infinity;
   const responding=task?.state==='observed-active'||(act?.status==='responding'&&actAge<90000);
   const taskLabel=taskState.concurrent?'Multiple':responding?'Running':task?.state==='possible-active'?'Sent':'Idle';

   // ---- Next prompt: will it fit? ----
   const draft=model.draft;
   const relevant=!!draft&&Date.now()-draft.at<5*60000&&draft.band!=='unknown'&&draft.length>0;
   const costs=I.taskCosts(model.readings,model.events);
   $('overviewLearned').textContent=String(costs.length);
   const fit=relevant?I.fitEstimate(costs,{signals:draft.signals||[],band:draft.band,tier:draft.tier||null,scale:draft.scale||0},summary.available?latest:null):null;
   const verdict=fit?.status==='estimated'?fit.verdict:null;
   $('fitSection').className='box fit-card '+(verdict||'');
   if(fit){
     setPill('fitPill',verdict?{fits:'Fits',risky:'Risky',unlikely:'Won’t fit'}[verdict]:fit.status==='learning'?'Learning':'Waiting',verdict||'neutral');
     $('fitDescription').textContent=fit.message;
     $('fitBasis').textContent=fit.scale?(fit.scaleBasis==='personal'?`Per item on ${fit.samples} of your sized tasks ·`:'General per-item estimate ·'):verdict?`Based on ${fit.samples} similar tasks ·`:'';
   }else{
     setPill('fitPill','Type a prompt','neutral');
     $('fitDescription').textContent=costs.length>=3?'Start typing in ChatGPT to check if it fits.':
       `Start typing in ChatGPT. Estimates begin after ${3-costs.length} more finished task${3-costs.length===1?'':'s'}.`;
     $('fitBasis').textContent='';
   }
   // ---- Cost by model (v1.5) ----
   const draftCat=relevant?I.category({signals:draft.signals||[]}):null;
   const compare=I.modelCompare(costs,draftCat);
   const currentTier=draft?.tier||null;
   const saving=I.lighterSaving(compare,currentTier,model.labels);lastSaving=saving;
   const allCompare=I.modelCompare(costs,null);
   renderModelCosts(allCompare,currentTier);
   const chips=$('fitModels');chips.replaceChildren();
   if(relevant&&compare.rows.length>=2){
     for(const row of compare.rows){
       const c=document.createElement('span');c.className='model-chip'+(row.tier===currentTier?' current':'');
       const b=document.createElement('b');b.textContent=`~${fmtPct(row.five)}`;
       c.append(row.label,' ',b);c.title=`${row.label}: median ${fmtPct(row.five)} of the 5-hour and ${fmtPct(row.week)} of the weekly limit (${row.samples} tasks)`;
       chips.append(c);
     }
   }
   chips.hidden=!chips.childElementCount;
   // The lighter-model shortcut appears only when it can help: the prompt looks risky
   // and a lighter setting saved a real amount on your own past tasks (v1.8).
   const needsLighter=(verdict==='risky'||verdict==='unlikely')&&!!saving?.useful;
   $('lighterModelBtn').hidden=!needsLighter;
   const useful=!!saving?.useful;
   // ---- Finish mode (v1.8.2) ----
   const fm=model.finish;
   $('finishOffBtn').hidden=!fm?.on;
   setPill('finishPill',fm?.on?'Saving':model.settings.autoEfficiency===true?'Auto':'Off',fm?.on?'good':model.settings.autoEfficiency===true?'normal':'neutral');
   $('finishStatus').textContent=fm?.on?`Your setting: ${fm.originalLabel||'—'} · now: ${fm.label||'lower'}. Your own setting comes back when the limit is comfortable.`:
     fm?.note==='restored'?`Back on your setting (${fm.label||fm.originalLabel||'—'}).`:
     fm?.note==='restore-failed'?`Couldn't switch back automatically. Set ${fm.originalLabel||'your level'} again in ChatGPT.`:
     model.settings.autoEfficiency===true?`Watching your limits (${model.settings.fiveThreshold??20}% / ${model.settings.weekThreshold??10}%). Nothing to do.`:
     'Off. Choose “Finish the task” in Limits to turn it on.';
   $('learnStatus').textContent=costs.length>=3?`Estimates use your own ${costs.length} finished tasks.`:`Personal data: ${costs.length}/3 tasks · until then estimates are general.`;
   for(const id of ['lighterModelBtn']){
     const btn=$(id);
     if(btn.dataset.busy||btn.dataset.armed)continue;
     btn.disabled=responding;
     btn.textContent=responding?'Available when the reply finishes':
       useful?`Switch to ${saving.to} · saves ~${fmtPct(saving.five)}`:
       'Switch next message to a lighter model';
   }

   // ---- Plan progress ----
   const plan=model.plan&&Date.now()-model.plan.at<6*3600000?model.plan:null;
   $('planProgressBox').hidden=!plan;
   $('overviewPlan').textContent=plan?`${plan.done}/${plan.total}`:'—';
   if(plan){
     $('planProgressText').textContent=`${plan.done} / ${plan.total}`;
     $('planProgressFill').style.width=`${Math.round(100*plan.done/plan.total)}%`;
   }
   $('preflightInfo').textContent=relevant?`Draft complexity: ${draft.band}.`:'';

   // ---- Risk ----
   const learning=I.buildModel(model.readings,model.events);
   const taskRisk=I.assessRisk(learning,model.events,Date.now(),{five:r?.resetFiveAt,week:r?.resetWeekAt});
   const minPct=summary.available&&latest?Math.min(latest.five,latest.week):null;
   const balanceBand=minPct===null?'unknown':minPct<=10?'critical':minPct<=25?'warning':'normal';
   const trusted=taskRisk.confidence==='moderate';
   const riskBand=trusted&&taskRisk.level==='high'?'critical':trusted&&taskRisk.level==='warning'?'warning':balanceBand;
   setPill('riskPill',{normal:'OK',warning:'Low',critical:'Critical',unknown:'—'}[riskBand],riskBand==='unknown'?'neutral':riskBand);
   const lowKey=latest&&latest.five<=latest.week?'5-hour':'weekly';
   $('riskDescription').textContent=trusted&&['warning','high'].includes(taskRisk.level)?taskRisk.reason:
     riskBand==='critical'?`Your ${lowKey} limit is almost used up.`:riskBand==='warning'?`Your ${lowKey} limit is getting low.`:
     riskBand==='normal'?'Plenty of room right now.':'Waiting for usage data.';

   // ---- Burn rate ----
   const displayRate=s=>s.stale?'Stale':s.paused?'Paused':s.positiveIntervals>=2&&Number.isFinite(s.smoothedRate)?`${s.smoothedRate.toFixed(2)}/min`:'—';
   $('burnFive').textContent=displayRate(learning.five);
   $('burnWeek').textContent=displayRate(learning.week);
   const credible=trusted&&taskRisk.primary&&Number.isFinite(taskRisk.primary.eta);
   const forecast=credible?range(taskRisk.primary.eta):'—';
   $('burnEta').textContent=forecast;$('overviewEta').textContent=forecast;$('taskEta').textContent=forecast;
   $('burnConfidence').textContent=credible?'Moderate':learning.five.reliability==='low'||learning.week.reliability==='low'?'Low':'Learning';
   setPill('livePill',credible?'Forecast':'Calibrating',credible?'warning':'neutral');
   $('liveFootnote').textContent='';

   // ---- Current task ----
   $('overviewTask').textContent=taskLabel;
   $('taskSignal').textContent=taskLabel;
   setPill('activityPill',taskLabel,responding?'normal':'neutral');
   $('activityDescription').textContent=taskState.concurrent?'Several chats are active, so usage can’t be split between them.':
     task?`${responding?'ChatGPT is replying':'Prompt sent'} · ${task.category}.`:'No active task right now.';
   const riskLabels={none:'Low',observe:'Watching',warning:'Warning',high:'High'};
   setPill('taskRiskPill',riskLabels[taskRisk.level]||'—',taskRisk.level==='high'?'critical':taskRisk.level==='warning'?'warning':'neutral');
   $('taskRiskDescription').textContent=['warning','high','observe'].includes(taskRisk.level)?taskRisk.reason:'';
   $('taskRiskFootnote').textContent='';

   // ---- Learning ----
   for(const [key,field,score] of [['five','learningFiveCount','learningFiveScore'],['week','learningWeekCount','learningWeekScore']]){
     const s=learning[key];$(field).textContent=String(s.observations);
     $(score).textContent=s.backtest.samples?`±${s.backtest.mae.toFixed(2)}/min`:'—';
   }
   const calibrated=learning.five.reliability==='moderate'||learning.week.reliability==='moderate';
   setPill('learningPill',calibrated?'Ready':'Collecting',calibrated?'normal':'neutral');
   $('learningSummary').textContent=calibrated?`Forecasts are on. ${costs.length} tasks learned for “will it fit?”.`:
     `Collecting usage changes (${learning.five.observations}/30 needed for forecasts). ${costs.length} tasks learned.`;
   const fb=model.feedback||[];
   if(fb.length)$('riskFeedbackResult').textContent=`Your feedback: ${fb.filter(f=>f.label==='useful').length} useful · ${fb.filter(f=>f.label==='false-alarm').length} false · ${fb.filter(f=>f.label==='late').length} late`;
   const latestCheckpoint=model.checkpoints.at(-1);
   $('checkpointHistory').textContent=latestCheckpoint?`${model.checkpoints.length} saved · latest ${ageLabel(latestCheckpoint.at)}`:'';

   renderPace(summary.available?latest:null);
   renderResume(summary.available?latest:null);

   // ---- Settings ----
   $('autoResumeToggle').checked=model.settings.autoResume!==false;
   const desk=model.settings.desktopMode===true;
   $('desktopModeToggle').checked=desk;
   setPill('desktopPill',desk?(summary.available?'On':'Starting'):'Off',desk&&summary.available?'normal':desk?'warning':'neutral');
   $('desktopSub').textContent=desk?(summary.available?'Reading your limits in the background':'Opening a background ChatGPT tab…'):'Limits are per account, so the app\u2019s usage shows here too';
   renderDock();
   $('autoUsageToggle').checked=model.settings.autoUsage!==false;
   $('widgetToggle').checked=model.settings.showWidget!==false;
   $('fitToggle').checked=model.settings.showFit!==false;
   renderOnboard();renderAway();
   if(!limitsDirty)fillLimits();
   renderOfflineSchedule();
   if(currentTab==='insights')graph(shownReadings());
 }
 // ---- v1.10 Rule (decided once), onboarding and the "while you were away" summary ----
 const policyOf=s=>['finish','continue','ask'].includes(s?.policy)?s.policy:s?.autoEfficiency===true?'finish':s?.autoContinue===true?'continue':'ask';
 const policyFlags=policy=>({policy,autoEfficiency:policy==='finish',autoContinue:policy!=='ask'});
 const OB_TR=/^tr/i.test(navigator.language||'');
 if(OB_TR){
   const tx={obTitle:'Limitin yetmezse ne yapayım?',obFinish:'Görevi bitir (önerilen)',obFinishSub:'Gerekirse seviyeyi düşürürüm; limit biterse sıfırlanınca devam ettiririm. Sonra kendi ayarına dönerim.',
     obCont:'Sadece devam ettir',obContSub:'Seviyeye dokunmam; sıfırlanınca devam ettiririm.',obAsk:'Bana sor',obAskSub:'Kendim bir şey yapmam; sana hatırlatırım.',
     obLimitsLead:'Şunun altına düşmeyeyim:',obNote:'Sen yokken Chrome açık kalmalı. Telegram bağlarsan telefondan da yönlendirebilirsin.',obSave:'Tamam',awayTitle:'Sen yokken'};
   for(const [id,t] of Object.entries(tx)){const el=$(id);if(el)el.textContent=t;}
   $('obWeekLabel').firstChild.textContent='Haftalık ';$('obFiveLabel').firstChild.textContent='5 saatlik ';
 }
 function renderOnboard(){
   const show=!model.settings.onboarded;$('onboardCard').hidden=!show;
   if(show&&document.activeElement!==$('obFive')&&document.activeElement!==$('obWeek')){
     $('obFive').value=String(model.settings.fiveThreshold??20);$('obWeek').value=String(model.settings.weekThreshold??10);
   }
 }
 for(const r of document.querySelectorAll('input[name="obPolicy"]'))r.addEventListener('change',()=>{$('obSave').disabled=false;});
 $('obSave').addEventListener('click',async()=>{
   const clamp=v=>Math.max(0,Math.min(100,Number.isFinite(Number(v))?Math.round(Number(v)):0));
   const policy=document.querySelector('input[name="obPolicy"]:checked')?.value;if(!policy)return;
   const cur=(await chrome.storage.local.get('alsSettingsV04')).alsSettingsV04||{};
   await chrome.storage.local.set({alsSettingsV04:{...cur,...policyFlags(policy),onboarded:true,fiveThreshold:clamp($('obFive').value),weekThreshold:clamp($('obWeek').value)}});
   await load();
 });
 function renderAway(){
   const sum=model.away?.lastSummary;let closed=0;try{closed=Number(localStorage.getItem('alsAwayClosed')||0);}catch(_){}
   const show=!!sum?.log?.length&&Date.now()-sum.at<24*3600000&&sum.at>closed;
   $('awayCard').hidden=!show;if(!show)return;
   $('awayLog').replaceChildren(...sum.log.map(x=>{const li=document.createElement('li');
     li.textContent=`${new Date(x.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})} · ${x.text}`;return li;}));
 }
 $('awayClose').addEventListener('click',()=>{try{localStorage.setItem('alsAwayClosed',String(model.away?.lastSummary?.at||Date.now()));}catch(_){}$('awayCard').hidden=true;});
 async function saveSettings(){
   const clampThreshold=v=>Math.max(0,Math.min(100,Number.isFinite(Number(v))?Math.round(Number(v)):0));
   const previous=model.settings;
   // The Limits tab saves itself with its own Save button; these are only the General switches.
   const settings={...previous,
     showWidget:$('widgetToggle').checked,showFit:$('fitToggle').checked,autoUsage:$('autoUsageToggle').checked,autoResume:$('autoResumeToggle').checked,desktopMode:$('desktopModeToggle').checked};
   // Turning Desktop mode on brings a hidden badge back.
   if(settings.desktopMode&&!previous.desktopMode)settings.dockBadge=true;
   await chrome.storage.local.set({alsSettingsV04:settings});model.settings=settings;
   if(previous.lowLimitAlerts!==settings.lowLimitAlerts&&settings.lowLimitAlerts)
     chrome.runtime.sendMessage({type:'ALS_REEVALUATE_ALERTS'}).catch(()=>{});
   if(!!previous.desktopMode!==!!settings.desktopMode&&settings.desktopMode){
     $('desktopStatus').textContent='Opening a pinned chatgpt.com tab in the background…';
     chrome.runtime.sendMessage({type:'ALS_DESKTOP_MODE'}).then(r=>{
       $('desktopStatus').textContent=r?.ok?(r.created?'✓ Pinned ChatGPT tab opened. Stay signed in there; you can keep working in the app.':'✓ Using your open ChatGPT tab. Keep it open (it is kept from sleeping).'):
         `Couldn\u2019t open the tab: ${r?.error||'unknown error'}`;}).catch(()=>{});
   }else if(!!previous.desktopMode!==!!settings.desktopMode)$('desktopStatus').textContent='Desktop mode off. The pinned tab stays until you close it.';
   if(previous.autoUsage!==settings.autoUsage)
     chrome.runtime.sendMessage({type:'ALS_AUTO_TOGGLE'}).catch(()=>{});
 }
 function exportData(all){
   const blob=new Blob([JSON.stringify({exportedAt:new Date().toISOString(),...all},null,2)],{type:'application/json'});
   const url=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=url;a.download='ai-limitscope-local-export.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
 }
 // Find the ChatGPT tab to read: the active tab if it is ChatGPT, otherwise the most
 // recently used ChatGPT tab (e.g. when the panel was opened over chrome://extensions).
 // Copies the ChatGPT page skeleton (no message text) so the developer can support a new layout.
 async function copyPageStructure(resultId){
   try{
     const found=await findChatTab();
     if(!found||!await ensureContent(found.tab.id)){$(resultId).textContent='Open the ChatGPT tab first.';return;}
     const r=await chrome.tabs.sendMessage(found.tab.id,{type:'ALS_DIAG'});
     await navigator.clipboard.writeText(r?.text||'');
     $(resultId).textContent='✓ Copied. It contains no message text, only the page layout. Paste it to the AI LimitScope developer.';
   }catch(_){$(resultId).textContent='Couldn’t copy the page structure.';}
 }
 async function findChatTab(){
   const [active]=await chrome.tabs.query({active:true,currentWindow:true});
   if(active?.id&&active.url?.startsWith('https://chatgpt.com/'))return {tab:active,fallback:false};
   let all=[];try{all=await chrome.tabs.query({url:'https://chatgpt.com/*'});}catch(_){}
   const tab=all.filter(t=>t.id&&!t.incognito)
     .sort((a,b)=>(Number(b.windowId===active?.windowId)-Number(a.windowId===active?.windowId))||((b.lastAccessed||0)-(a.lastAccessed||0)))[0];
   return tab?{tab,fallback:true}:null;
 }
 async function ensureContent(tabId){
   try{if((await chrome.tabs.sendMessage(tabId,{type:'ALS_PING'}))?.ok)return true;}catch(_){}
   // The tab was opened before this extension version loaded: inject the reader now.
   const files=chrome.runtime.getManifest?.()?.content_scripts?.[0]?.js||[];
   if(!chrome.scripting?.executeScript||!files.length)return false;
   try{await chrome.scripting.executeScript({target:{tabId},files});}catch(_){return false;}
   await new Promise(r=>setTimeout(r,300));
   try{return !!(await chrome.tabs.sendMessage(tabId,{type:'ALS_PING'}))?.ok;}catch(_){return false;}
 }
 async function currentChatContext(type){
   const found=await findChatTab();
   if(!found)return {error:'Open a ChatGPT conversation tab (chatgpt.com/c/…) and retry.'};
   if(!await ensureContent(found.tab.id))
     return {error:'AI LimitScope could not reach the ChatGPT tab. Refresh that tab once (F5) and retry.'};
   try{
     const reply=await chrome.tabs.sendMessage(found.tab.id,{type});
     if(reply&&found.fallback)reply.readFromInactiveTab=true;
     return reply||{error:'The ChatGPT tab did not answer. Refresh it once and retry.'};
   }catch(_){return {error:'The ChatGPT tab did not answer. Refresh it once and retry.'};}
 }
 async function saveToClipboard(text,element){
   try{await navigator.clipboard.writeText(text);$(element).textContent='Copied to clipboard. Review before using.';}
   catch(_){$(element).textContent='Clipboard unavailable. Select and copy the text manually.';}
 }
 // Present a short, grounded result without exposing a wall of text by default.
 function showContextResult(target,report,checkpointMode=false){
   const box=$(target);box.replaceChildren();box.hidden=false;
   const field=(label,value,cl='task-item')=>{
     const head=document.createElement('div');head.className='task-result-label';head.textContent=label;box.append(head);
     const val=document.createElement('div');val.className=cl;val.textContent=value;box.append(val);
   };
   field(report.partialContext?'POSSIBLE TASK — PARTIAL CONTEXT':'CURRENT TASK',report.goal,'task-goal');
   field('TASK TYPE',report.category.replace(/\b\w/g,c=>c.toUpperCase()),'task-muted');
   if(report.partialContext)field('NOTE','Original request not visible — check the goal.','task-muted');
   if(report.constraints.length)field('REQUIREMENTS',report.constraints.slice(0,2).join(' · '));
   if(checkpointMode){
     field('VERIFIED COMPLETE','None independently verified.');
     field('REPORTED PROGRESS',report.status.length?report.status.slice(0,2).join(' · '):'No concrete completion claim recovered.');
   }else{
     field('REMAINING CAPACITY',report.budget.message);
     field('ACTION GUIDANCE',report.budget.advice||'Insufficient fresh balance data.');
   }
   const heading=document.createElement('div');heading.className='task-result-label';heading.textContent='NEXT SAFE STEPS';box.append(heading);
   const list=document.createElement('ol');list.className='task-steps';
   for(const step of report.next){const li=document.createElement('li');li.textContent=step;list.append(li);}box.append(list);
   const foot=document.createElement('div');foot.className='task-muted';
   foot.textContent='Based on the visible chat only · not verified.';box.append(foot);
 }
 function scopeUsageContext(){
   const summary=E.evaluate(shownReadings(),model.activity),learning=I.buildModel(model.readings,model.events);
   return {latest:summary.available?summary.latest:null,reader:model.reader,learning};
 }
 async function buildPlan(){
   $('planBtn').disabled=true;$('planResult').textContent='Reading the chat…';$('planDiagBtn').hidden=true;
   try{
     const reply=await currentChatContext('ALS_CONTEXT_ON_DEMAND');
     if(reply?.error){$('planSummary').hidden=true;$('planTextDetails').hidden=true;$('planCopyBtn').hidden=true;
       $('planResult').textContent=reply.error;return;}
     const result=C.saveLimitPlan(reply,scopeUsageContext());
     if(!result.ok){$('planSummary').hidden=true;$('planTextDetails').hidden=true;$('planCopyBtn').hidden=true;
       $('planResult').textContent=result.reason;$('planDiagBtn').hidden=!/could not recover/i.test(result.reason||'');return;}
     showContextResult('planSummary',result);
     $('planPreview').value=result.text;$('planTextDetails').hidden=false;$('planCopyBtn').hidden=false;
     $('planResult').textContent=(result.partialContext?'Partial: your original request wasn’t visible. Check before using.':'')+(reply.readFromInactiveTab?' Read from your last ChatGPT tab.':'');
   }catch(error){$('planResult').textContent='Could not analyze current conversation. Open the active ChatGPT task and retry.';}
   finally{$('planBtn').disabled=false;}
 }
 async function buildCheckpoint(){
   $('checkpointBtn').disabled=true;$('checkpointResult').textContent='Reading the chat…';$('checkpointDiagBtn').hidden=true;
   try{
     const reply=await currentChatContext('ALS_CONTEXT_ON_DEMAND');
     if(reply?.error){$('checkpointSummary').hidden=true;$('checkpointTextDetails').hidden=true;
       $('checkpointCopyBtn').hidden=true;$('checkpointSaveEditsBtn').hidden=true;
       $('checkpointResult').textContent=reply.error+' Nothing was saved.';return;}
     const result=C.checkpoint(reply,scopeUsageContext());
     if(!result.ok){$('checkpointSummary').hidden=true;$('checkpointTextDetails').hidden=true;
       $('checkpointCopyBtn').hidden=true;$('checkpointSaveEditsBtn').hidden=true;
       $('checkpointResult').textContent=result.reason;$('checkpointDiagBtn').hidden=!/could not recover/i.test(result.reason||'');return;}
     showContextResult('checkpointSummary',result,true);
     $('checkpointPreview').value=result.text;$('checkpointTextDetails').hidden=false;
     $('checkpointCopyBtn').hidden=false;$('checkpointSaveEditsBtn').hidden=false;
     // Explicit user click only. Store the concise derived checkpoint, NOT the raw transcript.
     const existing=(await chrome.storage.local.get('alsCheckpointsV10')).alsCheckpointsV10||[];
     const id=`cp-${Date.now()}`;checkpointIdToEdit=id;
     const item={id,at:Date.now(),text:result.text,goal:result.goal,category:result.category,
       conversation:reply?.conversation||null,scope:model.reader?.scope||null,source:'visible-chat-user-initiated',
       independentlyVerified:false};
     await chrome.storage.local.set({alsCheckpointsV10:[...existing,item].slice(-15)});
     $('checkpointResult').textContent=result.partialContext?'✓ Saved (partial: original request wasn’t visible).':'✓ Checkpoint saved on this device.';
   }catch(error){$('checkpointResult').textContent='Unable to capture this conversation. Nothing was saved.';}
   finally{$('checkpointBtn').disabled=false;}
 }
 async function saveCheckpointEdits(){
   if(!checkpointIdToEdit)return;
   const content=$('checkpointPreview').value;
   if(content.length>22000){$('checkpointResult').textContent='Edited checkpoint is too long to save (22,000 character limit).';return;}
   const existing=(await chrome.storage.local.get('alsCheckpointsV10')).alsCheckpointsV10||[];
   const index=existing.findIndex(item=>item.id===checkpointIdToEdit);
   if(index<0){$('checkpointResult').textContent='Checkpoint not found. Capture it again.';return;}
   existing[index]={...existing[index],text:content,editedAt:Date.now()};
   await chrome.storage.local.set({alsCheckpointsV10:existing});
   $('checkpointResult').textContent='✓ Edits saved.';
 }
 async function recordRiskFeedback(label){
   const risk=I.assessRisk(I.buildModel(model.readings,model.events),model.events,Date.now(),
      {five:model.reader?.resetFiveAt,week:model.reader?.resetWeekAt});
   const rows=model.feedback||[];
   await chrome.storage.local.set({alsRiskFeedbackV10:[...rows,{at:Date.now(),label,level:risk.level,
      estimatedEta:risk.primary?.eta??null}].slice(-200)});
   $('riskFeedbackResult').textContent='✓ Thanks — saved.';
 }
  $('refreshUsageBtn').addEventListener('click',async()=>{
   const btn=$('refreshUsageBtn');btn.disabled=true;$('updatedAt').textContent='Refreshing…';
   try{const result=await chrome.runtime.sendMessage({type:'ALS_REFRESH_USAGE'});
     if(!result?.ok && result?.code==='cooldown')$('readerStatus').textContent='Just refreshed — try again in a few seconds.';
   }catch(_){$('readerStatus').textContent='Unable to reach background reader.';}
   finally{btn.disabled=false;await load();}
 });
 $('planBtn').addEventListener('click',buildPlan);
 $('planCopyBtn').addEventListener('click',()=>saveToClipboard($('planPreview').value,'planResult'));
 $('checkpointBtn').addEventListener('click',buildCheckpoint);
 $('checkpointSaveEditsBtn').addEventListener('click',()=>saveCheckpointEdits().catch(()=>{$('checkpointResult').textContent='Unable to save edits.';}));
 $('checkpointCopyBtn').addEventListener('click',()=>saveToClipboard($('checkpointPreview').value,'checkpointResult'));
 $('riskUsefulBtn').addEventListener('click',()=>recordRiskFeedback('useful').catch(console.warn));
 $('riskFalseBtn').addEventListener('click',()=>recordRiskFeedback('false-alarm').catch(console.warn));
 $('riskLateBtn').addEventListener('click',()=>recordRiskFeedback('late').catch(console.warn));
 $('autoUsageToggle').addEventListener('change',saveSettings);
 $('widgetToggle').addEventListener('change',saveSettings);
 $('fitToggle').addEventListener('change',saveSettings);
 $('autoResumeToggle').addEventListener('change',saveSettings);
 $('desktopModeToggle').addEventListener('change',saveSettings);
// store:cut
 // ---- Badge on the ChatGPT app (v1.7, Windows helper) ----
 const HELPER_VERSION='1.2.0';
 const UA=navigator.userAgent||'';
 const IS_SAFARI=/Safari\//.test(UA)&&!/Chrome\/|Chromium\/|Edg\//.test(UA);
 const HELPER_OS=/Windows/i.test(UA)?'windows':(/Macintosh|Mac OS X/i.test(UA)&&!IS_SAFARI)?'mac':null;
 // The Mac helper is built by GitHub Actions and published with each release.
 const MAC_HELPER_URL='https://github.com/brkkoz/AILimitScope/releases/latest/download/AI-LimitScope-Mac-Helper.zip';
 let dockInstalling='';
 const olderThan=(a,b)=>{const x=String(a||'0').split('.').map(Number),y=String(b).split('.').map(Number);for(let i=0;i<3;i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)<(y[i]||0);}return false;};
 // Follows Desktop mode. Once the helper is installed the extension finds it by itself.
 // The SmartScreen guide uses the wording of the user's Windows language where we know it.
 const MAC_TEXT={
   tr:{lead:'macOS, internetten indirilen uygulamayı açmadan önce bir kez sorar. Bu normal.',title:'“AI LimitScope Helper” internetten indirilmiş bir uygulama. Açmak istediğinizden emin misiniz?',run:'Aç',dont:'Vazgeç',steps:'İndirilenler klasöründe <b>AI LimitScope Helper</b>’a çift tıklayın, sonra <b>Aç</b>’a basın. Mac “açılamıyor” derse: <b>Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç</b>.'},
   en:{lead:'macOS asks once before opening an app downloaded from the internet. That’s expected.',title:'“AI LimitScope Helper” is an app downloaded from the Internet. Are you sure you want to open it?',run:'Open',dont:'Cancel',steps:'In Downloads, double-click <b>AI LimitScope Helper</b>, then click <b>Open</b>. If macOS says it can’t be opened: <b>System Settings → Privacy &amp; Security → Open Anyway</b>.'}};
 const SS_TEXT={
   tr:{lead:'Windows bir kez mavi bir uyarı gösterecek. Bu normal — yardımcı program henüz imzalı değil.',title:'Windows kişisel bilgisayarınızı korudu',more:'Ek bilgi',run:'Yine de çalıştır',dont:'Çalıştırma',steps:'Önce <b>Ek bilgi</b>, sonra <b>Yine de çalıştır</b>. “Çalıştırma”ya basmayın.'},
   en:{lead:'Windows will show a blue warning once. It’s expected — the helper isn’t code-signed yet.',title:'Windows protected your PC',more:'More info',run:'Run anyway',dont:'Don’t run',steps:'Click <b>More info</b>, then <b>Run anyway</b>. Don’t press “Don’t run”.'}};
 function localizeGuide(){
   const lang=/^tr/i.test(navigator.language||'')?'tr':'en',mac=HELPER_OS==='mac',t=(mac?MAC_TEXT:SS_TEXT)[lang];
   $('dockGuide').classList.toggle('mac',mac);$('ssMore').parentElement.hidden=mac;
   $('ssRun').previousElementSibling.textContent=mac?'1':'2';
   $('dockSub').textContent=(mac?'Mac':'Windows')+' · sits on the app window and follows it';
   $('ssLead').textContent=t.lead;$('ssTitle').textContent=t.title;$('ssMore').textContent=t.more||'';
   $('ssRun').textContent=t.run;$('ssDont').textContent=t.dont;$('ssSteps').innerHTML=t.steps;
 }
 localizeGuide();
 function renderDock(){
   const st=model.dock||{},win=!!HELPER_OS;
   const desk=model.settings.desktopMode===true,hidden=model.settings.dockBadge===false;
   $('dockBlock').hidden=!desk||!win;
   if(!desk||!win)return;
   const missing=!st.state||['not-installed','wrong-id','error'].includes(st.state);
   // Offer the helper whenever it is not actually connected (a stuck "connecting" must not hide it).
   const outdated=st.state==='connected'&&olderThan(st.version,HELPER_VERSION);
   if(st.state==='connected'&&!outdated)dockInstalling='';
   $('dockDownload').hidden=hidden||(st.state==='connected'&&!outdated)||!!dockInstalling;
   $('dockDownload').textContent=outdated?'Update helper':HELPER_OS==='mac'?'Install Mac helper':'Install Windows helper';
   // Show the guide before the click (so nobody presses “Don't run”) and while installing.
   $('dockGuide').hidden=!dockInstalling&&$('dockDownload').hidden;
   $('dockShowBtn').hidden=!hidden;
   let pill='Starting',tone='warning',text='Connecting to the helper…';
   if(hidden){pill='Hidden';tone='neutral';text='You hid the badge from its menu.';}
   else if(outdated){pill='Update';tone='warning';text='A newer helper is ready. One click to update.';}
   else if(st.state==='connected'&&st.attached){pill='On';tone='normal';text='✓ On the ChatGPT app. Click it to open this panel · drag to move · right-click for options.';}
   else if(st.state==='connected'){pill='Ready';tone='normal';text='✓ Helper running. Open the ChatGPT app to see the badge.';}
   else if(st.state==='wrong-id'){pill='Repair';tone='warning';text='Double-click the helper file again to repair it.';}
   else if(missing||st.state==='stopped'||st.state==='connecting'){pill=missing?'Not installed':'Starting';tone=missing?'neutral':'warning';text='One click installs it. The badge then appears on the ChatGPT app by itself.';}
   if(dockInstalling)text=dockInstalling;
   setPill('dockPill',pill,tone);
   $('dockStatus').textContent=text;
 }
 $('dockShowBtn').addEventListener('click',async()=>{
   const settings={...model.settings,dockBadge:true};
   await chrome.storage.local.set({alsSettingsV04:settings});model.settings=settings;renderDock();
 });
 // One click: download the bundled helper and run it. Windows may show one "Run anyway?" prompt
 // until the file is code-signed; the helper then installs itself and the extension finds it.
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 async function installHelper(){
   const done=async id=>{for(let i=0;i<80;i++){const [it]=await chrome.downloads.search({id});if(it&&it.state!=='in_progress')return it;await sleep(125);}return null;};
   const mac=HELPER_OS==='mac';
   const id=await chrome.downloads.download(mac?{url:MAC_HELPER_URL,filename:'AI-LimitScope-Mac-Helper.zip',conflictAction:'overwrite',saveAs:false}
     :{url:chrome.runtime.getURL('helper/AI-LimitScope-Windows-Helper.exe'),filename:'AI-LimitScope-Windows-Helper.exe',conflictAction:'overwrite',saveAs:false});
   let item=await done(id);
   if(!item||item.state!=='complete')throw new Error(item?.error||'download failed');
   if(item.danger&&!['safe','accepted'].includes(item.danger)){await chrome.downloads.acceptDanger(id);item=await done(id);}
   // On a Mac opening the zip unpacks the app next to it; Finder is then shown so it can be double-clicked.
   try{await chrome.downloads.open(id);if(mac)setTimeout(()=>chrome.downloads.show(id),1200);return mac?'unpacked':'opened';}
   catch(_){chrome.downloads.show(id);return 'shown';}
 }
 $('dockDownload').addEventListener('click',async()=>{
   dockInstalling='Installing…';renderDock();
   try{
     const how=await installHelper();
     dockInstalling=how==='opened'?'Now follow the picture below. The badge appears a few seconds after “Run anyway”.':how==='unpacked'?'Finder opens your Downloads: double-click “AI LimitScope Helper”, then follow the picture below.':'Double-click the highlighted file, then follow the picture below.';
   }catch(error){dockInstalling='';$('dockStatus').textContent='Couldn’t start the installer. Please try again.';console.warn(error);return;}
   renderDock();
   // Look for the freshly installed helper a few times instead of waiting for the next check.
   for(const ms of [4000,6000,10000,20000]){await sleep(ms);chrome.runtime.sendMessage({type:'ALS_DOCK'}).catch(()=>{});if(model.dock?.state==='connected'&&!olderThan(model.dock.version,HELPER_VERSION))break;}
   dockInstalling='';renderDock();
 });
// store:end
//store+  function renderDock(){}
 // ---- Mini window (v1.6) ----
 async function openMini(){
   const url=chrome.runtime.getURL('mini.html');
   try{
     const open=await chrome.runtime.getContexts?.({contextTypes:['TAB'],documentUrls:[url]});
     if(open?.length){await chrome.windows.update(open[0].windowId,{focused:true,state:'normal'});return {ok:true,reused:true};}
   }catch(_){}
   const w=300,h=228,s=window.screen||{};
   const left=Math.max(0,Math.round((s.availLeft||0)+(s.availWidth||1280)-w-24));
   const top=Math.max(0,Math.round((s.availTop||0)+(s.availHeight||800)-h-24));
   await chrome.windows.create({url:'mini.html',type:'popup',width:w,height:h,left,top,focused:true});
   return {ok:true};
 }
 for(const id of ['miniBtn','miniTopBtn'])$(id).addEventListener('click',async()=>{
   try{const r=await openMini();
     $('desktopStatus').textContent=r.reused?'Mini window is already open.':'Mini window opened. Press “Keep on top” in it to show it above the ChatGPT app.';}
   catch(_){$('desktopStatus').textContent='Couldn\u2019t open the mini window.';}
 });
 // ---- Limits tab: one Save button with a clear "saved" state ----
 const POLICY_NAME={finish:'Finish the task',continue:'Only continue',ask:'Ask me'};
 function fillLimits(){
   const st=model.settings,pol=policyOf(st);
   for(const r of document.querySelectorAll('input[name="policy"]'))r.checked=r.value===pol;
   $('notificationsToggle').checked=st.notifications!==false;
   $('lowLimitAlertsToggle').checked=st.lowLimitAlerts!==false;
   $('fiveThreshold').value=String(st.fiveThreshold??20);$('weekThreshold').value=String(st.weekThreshold??10);
 }
 function savedLine(st){
   return `Active rule: ${POLICY_NAME[policyOf(st)]} · keeps 5-hour above ${st.fiveThreshold??20}% and weekly above ${st.weekThreshold??10}%.`;
 }
 let savedTimer=0;
 function markLimitsDirty(){
   limitsDirty=true;clearTimeout(savedTimer);
   const b=$('saveAlertsBtn');b.classList.remove('saved');b.classList.add('dirty');b.textContent='Save changes';
   $('thresholdSaved').hidden=true;
 }
 for(const id of ['fiveThreshold','weekThreshold'])$(id).addEventListener('input',markLimitsDirty);
 for(const el of [$('notificationsToggle'),$('lowLimitAlertsToggle'),...document.querySelectorAll('input[name="policy"]')])el.addEventListener('change',markLimitsDirty);
 $('saveAlertsBtn').addEventListener('click',async()=>{
   const clampValue=v=>Math.min(100,Math.max(0,Number.isFinite(Number(v))?Math.round(Number(v)):0));
   const previous=model.settings;
   const next={...previous,...policyFlags(document.querySelector('input[name="policy"]:checked')?.value||policyOf(previous)),
     notifications:$('notificationsToggle').checked,lowLimitAlerts:$('lowLimitAlertsToggle').checked,
     fiveThreshold:clampValue($('fiveThreshold').value),weekThreshold:clampValue($('weekThreshold').value)};
   const b=$('saveAlertsBtn'),banner=$('thresholdSaved');
   try{await chrome.storage.local.set({alsSettingsV04:next});model.settings=next;limitsDirty=false;fillLimits();
     b.classList.remove('dirty');b.classList.add('saved');b.textContent='✓ Saved';
     banner.className='saved-banner ok';banner.textContent=savedLine(next);banner.hidden=false;
     clearTimeout(savedTimer);savedTimer=setTimeout(()=>{b.classList.remove('saved');b.textContent='Save';},2500);
     // Apply new thresholds to the latest fresh reading right away.
     chrome.runtime.sendMessage({type:'ALS_REEVALUATE_ALERTS'}).catch(()=>{});}
   catch(_){banner.className='saved-banner bad';banner.textContent='Couldn’t save. Try again.';banner.hidden=false;}
 });

 $('exportBtn').addEventListener('click',async()=>{const all=await chrome.storage.local.get(null);delete all.alsTelegramV12;delete all.alsOfflineV13;delete all.alsOfflineDraftV111;exportData(all);});
 $('clearBtn').addEventListener('click',async()=>{
   if(!confirm('Delete AI LimitScope observations, task metadata, notification history, and old v0.2 saved data on this device?'))return;
   await chrome.storage.local.remove(['alsUsageV04','alsActivityV04','alsLastNotificationV04','alsDraftV04','alsReaderV05','alsArchivedUsageV04','alsLowLimitAlertStateV07','alsTaskSignalsV10','alsCheckpointsV10','alsRiskFeedbackV10','pgStateV2','alsVisibleActivity','alsScopeArchiveV15','alsResumeV15','alsAwayV110','alsTaskOverrideV110','alsPlanProgressV13']);
   await load();
   chrome.runtime.sendMessage({type:'ALS_AUTO_TOGGLE'}).catch(()=>{});
 });
 chrome.storage.onChanged.addListener((change,area)=>{
   if(area==='local'&&KEYS.some(key=>!!change[key]))load().catch(console.warn);
   if(area==='local'&&change.alsTelegramV12)loadTelegram().catch(console.warn);
   if(area==='local'&&(change.alsOfflineV13||change.alsOfflineDraftV111))loadOffline().catch(console.warn);
 });
 // ---- Tabs ----
 let currentTab='overview';
 function showTab(name){
   currentTab=name;
   for(const t of document.querySelectorAll('.tab')){const on=t.dataset.tab===name;t.classList.toggle('active',on);t.setAttribute('aria-selected',String(on));}
   for(const p of document.querySelectorAll('.page')){const on=p.dataset.page===name;p.hidden=!on;p.classList.toggle('active',on);}
   try{localStorage.setItem('alsTab',name);}catch(_){}
   if(name==='insights')graph(shownReadings());
 }
 for(const t of document.querySelectorAll('.tab'))t.addEventListener('click',()=>showTab(t.dataset.tab));
 try{const saved=localStorage.getItem('alsTab');if(saved&&document.querySelector(`.tab[data-tab="${saved}"]`))currentTab=saved;}catch(_){}

 // Version label always comes from the manifest, so it can never drift again.
 try{const v=chrome.runtime.getManifest?.()?.version;if(v){$('versionLabel').textContent=`v${v}`;$('footerVersion').textContent=`v${v}`;}}catch(_){}

 $('testNotificationBtn').addEventListener('click',async()=>{
   const btn=$('testNotificationBtn');btn.disabled=true;$('notificationStatus').textContent='Sending…';
   try{
     const r=await chrome.runtime.sendMessage({type:'ALS_TEST_NOTIFICATION'});
     const tg=r?.telegram?.ok?' Telegram ✓':r?.telegram&&r.telegram.error!=='not-configured'?` Telegram ✕ (${r.telegram.error})`:'';
     $('notificationStatus').textContent=r?.ok?
       (r.permissionLevel==='denied'?'Chrome blocks notifications for this extension.':'Sent. Nothing appeared? Turn on Google Chrome in Windows Settings → System → Notifications.')+tg:
       `Chrome rejected it: ${r?.chromeError||'unknown error'}.`+tg;
   }catch(_){$('notificationStatus').textContent='Background worker not reachable. Reload the extension.';}
   finally{btn.disabled=false;}
 });

 // ---- Lighter model for the next message ----
 async function switchLighter(btnId,resultId){
   const btn=$(btnId);
   // Confirm inside the button (no browser dialog): first click asks, a second click within 5 s switches.
   if(!btn.dataset.armed){
     btn.dataset.armed='1';btn.textContent='Click again to switch';
     $(resultId).textContent='Lowers the model or effort for your next message. A running task is not affected; you can switch back in ChatGPT.';
     setTimeout(()=>{if(btn.dataset.armed){delete btn.dataset.armed;$(resultId).textContent='';render();}},5000);
     return;
   }
   delete btn.dataset.armed;btn.dataset.busy='1';btn.disabled=true;$(resultId).textContent='Opening ChatGPT’s model menu…';
   try{
     const found=await findChatTab();
     if(!found){$(resultId).textContent='Open a ChatGPT tab first.';return;}
     if(!await ensureContent(found.tab.id)){$(resultId).textContent='Couldn’t reach the ChatGPT tab. Refresh it once.';return;}
     const r=await chrome.tabs.sendMessage(found.tab.id,{type:'ALS_SWITCH_MODEL',tier:lastSaving?.useful?lastSaving.tier:null});
     $(resultId).textContent=r?.ok?`✓ ${r.from||'Current'} → ${r.to}. Your next message uses it.`:(r?.reason||'Couldn’t switch the model.');
   }catch(_){$(resultId).textContent='Couldn’t switch. Pick a lighter model in ChatGPT’s menu.';}
   finally{delete btn.dataset.busy;btn.disabled=false;render();}
 }
 $('finishOffBtn').addEventListener('click',async()=>{
   const btn=$('finishOffBtn');btn.disabled=true;$('finishStatus').textContent='Switching back…';
   try{
     const found=await findChatTab();
     if(found&&await ensureContent(found.tab.id)){const r=await chrome.tabs.sendMessage(found.tab.id,{type:'ALS_FINISH_OFF'});
       if(!r?.ok)$('finishStatus').textContent='Turned off. Set your level again in ChatGPT.';}
     else{await chrome.storage.local.set({alsFinishModeV18:{...(model.finish||{}),on:false,note:'restore-failed',endedAt:Date.now()}});}
   }catch(_){await chrome.storage.local.set({alsFinishModeV18:{...(model.finish||{}),on:false,note:'restore-failed',endedAt:Date.now()}});}
   finally{btn.disabled=false;render();}
 });
 $('planDiagBtn').addEventListener('click',()=>copyPageStructure('planResult'));
 $('checkpointDiagBtn').addEventListener('click',()=>copyPageStructure('checkpointResult'));
 $('lighterModelBtn').addEventListener('click',()=>switchLighter('lighterModelBtn','lighterModelResult'));

 // ---- Telegram (user's own bot) ----
 const TG='alsTelegramV12',TG_ORIGIN={origins:['https://api.telegram.org/*']};
 const tokenOk=t=>/^\d{5,}:[\w-]{20,}$/.test(t),chatOk=c=>/^-?\d{3,}$|^@\w{4,}$/.test(c);
 let telegramChatName='';
 function markSteps(listRoot,flags){[...listRoot.querySelectorAll('.steps li')].forEach((li,i)=>li.classList.toggle('done',!!flags[i]));}
 function updateTelegramSteps(){
   markSteps($('telegramCard'),[tokenOk($('telegramToken').value.trim()),tokenOk($('telegramToken').value.trim()),chatOk($('telegramChat').value.trim())]);
 }
 async function loadTelegram(){
   const cfg=(await chrome.storage.local.get(TG))[TG]||{};
   const connected=tokenOk(cfg.botToken||'')&&chatOk(String(cfg.chatId||''));
   $('telegramToken').value=cfg.botToken||'';$('telegramChat').value=cfg.chatId||'';$('telegramToggle').checked=!!cfg.enabled;
   $('telegramSetup').hidden=connected;$('telegramConnected').hidden=!connected;
   const on=connected&&cfg.enabled;
   setPill('telegramPill',on?'On':connected?'Paused':'Off',on?'normal':'neutral');
   $('telegramSub').textContent=connected?`Alerts and buttons go to ${cfg.chatName||'chat '+cfg.chatId} · send /status anytime`:'Alerts and buttons to steer tasks from your phone';
   updateTelegramSteps();
   showOfflineCard(connected);
 }
 async function telegramPermission(){
   // request() resolves true at once when already granted; calling it first keeps the click gesture.
   try{return await chrome.permissions.request(TG_ORIGIN);}catch(_){return false;}
 }
 $('telegramToken').addEventListener('input',updateTelegramSteps);
 $('telegramChat').addEventListener('input',updateTelegramSteps);
 $('telegramFindBtn').addEventListener('click',async()=>{
   const token=$('telegramToken').value.trim();
   if(!tokenOk(token)){$('telegramStatus').textContent='Paste the bot token first (step 2).';return;}
   if(!await telegramPermission()){$('telegramStatus').textContent='Chrome permission for Telegram was not given.';return;}
   $('telegramStatus').textContent='Looking for your message…';
   try{
     const body=await (await fetch(`https://api.telegram.org/bot${token}/getUpdates`)).json();
     if(!body.ok){$('telegramStatus').textContent=`Telegram: ${body.description||'request failed'}`;return;}
     const chat=[...(body.result||[])].reverse().map(u=>(u.message||u.channel_post||u.my_chat_member)?.chat).find(Boolean);
     if(!chat){$('telegramStatus').textContent='No message yet. Send “hi” to your bot in Telegram, then press Find again.';return;}
     $('telegramChat').value=String(chat.id);telegramChatName=chat.title||chat.username||chat.first_name||'';
     $('telegramChatLabel').textContent=`Found: ${telegramChatName||chat.id}`;
     $('telegramStatus').textContent='';updateTelegramSteps();
   }catch(_){$('telegramStatus').textContent='Couldn’t reach Telegram. Check your connection.';}
 });
 $('telegramSaveBtn').addEventListener('click',async()=>{
   const botToken=$('telegramToken').value.trim(),chatId=$('telegramChat').value.trim();
   if(!tokenOk(botToken)||!chatOk(chatId)){$('telegramStatus').textContent='Complete steps 2 and 3 first.';return;}
   if(!await telegramPermission()){$('telegramStatus').textContent='Chrome permission for Telegram was not given.';return;}
   await chrome.storage.local.set({[TG]:{botToken,chatId,chatName:telegramChatName,enabled:true}});
   await loadTelegram();
   const r=await chrome.runtime.sendMessage({type:'ALS_TEST_TELEGRAM'}).catch(()=>null);
   $('telegramStatus').textContent=r?.ok?'✓ Connected — a test message was sent to Telegram.':`Saved, but the test failed: ${r?.error||'unknown error'}`;
 });
 $('telegramToggle').addEventListener('change',async()=>{
   const cfg=(await chrome.storage.local.get(TG))[TG]||{};
   await chrome.storage.local.set({[TG]:{...cfg,enabled:$('telegramToggle').checked}});
   await loadTelegram();$('telegramStatus').textContent='';
 });
 $('telegramTestBtn').addEventListener('click',async()=>{
   $('telegramStatus').textContent='Sending…';
   try{const r=await chrome.runtime.sendMessage({type:'ALS_TEST_TELEGRAM'});
     $('telegramStatus').textContent=r?.ok?'✓ Sent. Check Telegram.':r?.error==='not-configured'?'Turn the switch on first.':
       r?.error==='permission-missing'?'Disconnect and connect again to restore permission.':`Telegram error: ${r?.error||'unknown'}`;
   }catch(_){$('telegramStatus').textContent='Background worker not reachable.';}
 });
 $('telegramDisconnectBtn').addEventListener('click',async()=>{
   if(!confirm('Disconnect Telegram? The bot token is removed from this browser.'))return;
   await chrome.storage.local.remove(TG);telegramChatName='';$('telegramChatLabel').textContent='Then find your chat.';
   await loadTelegram();$('telegramStatus').textContent='Disconnected.';
 });

// store:cut
 // ---- Computer-off alerts (user's Cloudflare Worker) ----
 const OFF='alsOfflineV13',OFF_DRAFT='alsOfflineDraftV111';
 // Only useful once Telegram works (it sends through the same bot), so it stays out of sight until then.
 function showOfflineCard(tgConnected){const card=$('offlineCard');if(!card)return;
   const configured=urlOk($('offlineUrl').value.trim());card.hidden=!(tgConnected||configured);}
 const urlOk=u=>/^https:\/\/[\w.-]+\.workers\.dev\/?$/.test(u);
 const scheduleLabels={'reset-five':'5-hour reset','reset-week':'Weekly reset','deplete-five':'5-hour may run out','deplete-week':'Weekly may run out','went-offline':'If you go offline'};
 function renderOfflineSchedule(){
   const list=$('offlineSchedule');if(!list)return;list.replaceChildren();
   const next=(model.offlineStatus?.next||[]).filter(e=>e.at>Date.now()).sort((a,b)=>a.at-b.at).slice(0,4);
   for(const e of next){
     const li=document.createElement('li');const a=document.createElement('span'),b=document.createElement('span');
     a.textContent=scheduleLabels[e.key]||e.key;
     b.textContent=new Date(e.at).toLocaleString([],{weekday:'short',hour:'2-digit',minute:'2-digit'});
     li.append(a,b);list.append(li);
   }
   list.hidden=!next.length;
 }
 async function loadOffline(){
   const got=await chrome.storage.local.get([OFF,OFF_DRAFT,TG]);const cfg=got[OFF]||{};
   const connected=urlOk(cfg.url||'')&&(cfg.secret||'').length>=16;
   const tg=got[TG]||{};showOfflineCard(tokenOk(tg.botToken||'')&&chatOk(String(tg.chatId||'')));
   $('offlineUrl').value=cfg.url||'';$('offlineSecret').value=cfg.secret||got[OFF_DRAFT]?.secret||'';$('offlineToggle').checked=!!cfg.enabled;
   $('offlineSetup').hidden=connected;$('offlineConnected').hidden=!connected;
   const on=connected&&cfg.enabled;
   setPill('offlinePill',on?'On':connected?'Paused':'Off',on?'normal':'neutral');
   $('offlineSub').textContent=on?'On · upcoming alerts:':'Telegram still tells you when a limit resets';
   $('offlineExplain').hidden=connected;
   markSteps($('offlineCard'),[connected||urlOk($('offlineUrl').value.trim()),urlOk($('offlineUrl').value.trim()),$('offlineSecret').value.trim().length>=16]);
   renderOfflineSchedule();
 }
 $('offlineUrl').addEventListener('input',()=>loadOfflineSteps());
 $('offlineSecret').addEventListener('input',()=>loadOfflineSteps());
 function loadOfflineSteps(){markSteps($('offlineCard'),[urlOk($('offlineUrl').value.trim()),urlOk($('offlineUrl').value.trim()),$('offlineSecret').value.trim().length>=16]);}
 $('offlineGuideBtn').addEventListener('click',()=>chrome.tabs.create({url:chrome.runtime.getURL('offline-worker/guide.html')}).catch(()=>{}));
 $('offlineGenBtn').addEventListener('click',()=>{
   const bytes=crypto.getRandomValues(new Uint8Array(24));
   $('offlineSecret').value=[...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');$('offlineSecret').type='text';
   $('offlineStatus').textContent='Copy this into the worker as SHARED_SECRET.';loadOfflineSteps();
 });
 $('offlineSaveBtn').addEventListener('click',async()=>{
   const url=$('offlineUrl').value.trim(),secret=$('offlineSecret').value.trim();
   if(!urlOk(url)||secret.length<16){$('offlineStatus').textContent='Enter the https://….workers.dev address and the secret.';return;}
   let granted=false;try{granted=await chrome.permissions.request({origins:[new URL(url).origin+'/*']});}catch(_){}
   if(!granted){$('offlineStatus').textContent='Chrome permission for your worker was not given.';return;}
   await chrome.storage.local.set({[OFF]:{url,secret,enabled:true}});$('offlineSecret').type='password';
   $('offlineStatus').textContent='Testing your worker…';
   const r=await chrome.runtime.sendMessage({type:'ALS_TEST_OFFLINE'}).catch(()=>null);
   await loadOffline();
   $('offlineStatus').textContent=r?.ok?'✓ Connected — the worker sent a Telegram test message.':
     r?.error==='unauthorized'?'Saved, but the secret doesn’t match the worker’s SHARED_SECRET.':`Saved, but the worker test failed: ${r?.error||'unknown error'}`;
 });
 $('offlineToggle').addEventListener('change',async()=>{
   const cfg=(await chrome.storage.local.get(OFF))[OFF]||{};
   await chrome.storage.local.set({[OFF]:{...cfg,enabled:$('offlineToggle').checked}});await loadOffline();
 });
 $('offlineTestBtn').addEventListener('click',async()=>{
   $('offlineStatus').textContent='Contacting your worker…';
   try{const r=await chrome.runtime.sendMessage({type:'ALS_TEST_OFFLINE'});
     $('offlineStatus').textContent=r?.ok?`✓ Test sent · ${r.scheduled} alert(s) scheduled.`:
       r?.error==='unauthorized'?'The secret doesn’t match the worker.':`Worker error: ${r?.error||'unknown'}`;
   }catch(_){$('offlineStatus').textContent='Background worker not reachable.';}
 });
 $('offlineDisconnectBtn').addEventListener('click',async()=>{
   if(!confirm('Disconnect computer-off alerts?'))return;
   await chrome.storage.local.remove(OFF);await loadOffline();$('offlineStatus').textContent='Disconnected.';
 });

// store:end
//store+  function showOfflineCard(){}
//store+  function renderOfflineSchedule(){}
//store+  async function loadOffline(){}
 // ---- Resume after reset (v1.5) ----
 $('resumeArmBtn').addEventListener('click',async()=>{
   const summary=E.evaluate(shownReadings(),model.activity);
   const target=resumeTarget(summary.available?summary.latest:null);
   if(!target){$('resumeResult').textContent='Reset times are not known yet. Keep ChatGPT open for a minute.';return;}
   const btn=$('resumeArmBtn');btn.disabled=true;$('resumeResult').textContent='Reading the chat…';
   try{
     const found=await findChatTab();
     const reply=await currentChatContext('ALS_CONTEXT_ON_DEMAND');
     // The checkpoint is only a fallback; pressing Continue needs just the chat address.
     const result=reply&&!reply.error?C.checkpoint(reply,scopeUsageContext()):{ok:false};
     let id=null;
     if(result.ok){
       const existing=(await chrome.storage.local.get('alsCheckpointsV10')).alsCheckpointsV10||[];
       id=`cp-${Date.now()}`;
       await chrome.storage.local.set({alsCheckpointsV10:[...existing,{id,at:Date.now(),text:result.text,goal:result.goal,category:result.category,
         conversation:reply?.conversation||null,scope:model.reader?.scope||null,source:'resume-user-initiated',independentlyVerified:false}].slice(-15)});
     }
     const r=await chrome.runtime.sendMessage({type:'ALS_RESUME_ARM',text:result.ok?result.text:'',goal:result.ok?result.goal:'',conversationUrl:found?.tab?.url||'',
       window:target.window,resetAt:target.resetAt,checkpointId:id});
     $('resumeResult').textContent=r?.ok?(model.settings.autoContinue===true?'✓ Saved. At reset ChatGPT’s Continue is pressed in this chat.':'✓ Saved. You’ll get a reminder at reset.'):
       r?.error==='no-checkpoint'?'Open the chat you want to continue first.':`Couldn’t save: ${r?.error||'unknown error'}`;
   }catch(_){$('resumeResult').textContent='Couldn’t save this chat. Nothing was changed.';}
   finally{btn.disabled=false;await load();}
 });
 $('resumeContinueBtn').addEventListener('click',async()=>{
   const btn=$('resumeContinueBtn');btn.disabled=true;$('resumeResult').textContent='Opening the chat…';
   try{const r=await chrome.runtime.sendMessage({type:'ALS_RESUME_CONTINUE'});
     $('resumeResult').textContent=r?.opened?'✓ Chat opened.':r?.ok?'✓ Prompt pasted into ChatGPT. Review it and press send.':(r?.reason||`Couldn’t paste: ${r?.error||'unknown error'}`);
   }catch(_){$('resumeResult').textContent='Background worker not reachable.';}
   finally{btn.disabled=false;await load();}
 });
 $('resumeCancelBtn').addEventListener('click',async()=>{
   await chrome.runtime.sendMessage({type:'ALS_RESUME_CANCEL'}).catch(()=>{});
   $('resumeResult').textContent='Reminder cancelled. The checkpoint stays saved.';await load();
 });

 showTab(currentTab);
 loadTelegram().catch(console.warn);
 load().then(()=>loadOffline()).catch(console.warn);
 setInterval(()=>render(),30000);
})();
