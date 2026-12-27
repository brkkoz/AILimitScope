/* AI LimitScope v1.2.0 — compact widget, visible task signals and on-demand chat capture.
 * Transient side-panel displacement never overwrites user-selected placement. */
(() => {
 'use strict';
 const E=globalThis.AILimitScopeEngine,I=globalThis.AILimitScopeIntelligence;
 // One live instance per extension world. After an extension update/reload the
 // previous instance is orphaned (its chrome.runtime is gone) but its widget stays
 // in the page; remove it so the freshly injected instance can take over.
 if(!E||globalThis.__ALS_CONTENT_LIVE__)return;
 globalThis.__ALS_CONTENT_LIVE__=true;
 for(const stale of document.querySelectorAll('#ai-limitscope-root'))stale.remove();
 const alive=()=>{try{return !!chrome.runtime?.id;}catch(_){return false;}};
 const timers=[];
 const FINISH='alsFinishModeV18',LABELS_KEY='alsModelLabelsV18';
 const USAGE='alsUsageV04',ACTIVITY='alsActivityV04',SETTINGS='alsSettingsV04',DRAFT='alsDraftV04',READER='alsReaderV05',POS='alsWidgetPositionV06',TASK_EVENTS='alsTaskSignalsV10';
 const root=document.createElement('div');root.id='ai-limitscope-root';
 const shadow=root.attachShadow({mode:'closed'});
 const style=document.createElement('style');
 style.textContent=`
 :host{all:initial}*{box-sizing:border-box}
 .widget{position:fixed;top:78px;right:18px;z-index:2147483000;display:flex;align-items:center;gap:7px;width:268px;min-height:61px;padding:7px 8px;background:#101724;color:#f1f5f9;font:12px/1.25 ui-sans-serif,system-ui,sans-serif;border:1px solid #354055;border-radius:13px;box-shadow:0 8px 22px #0005;user-select:none;-webkit-user-select:none;touch-action:none;cursor:grab}.widget:active{cursor:grabbing}
 .widget.warning{border-color:#d99b48}.widget.critical{border-color:#ed6570}.widget.unknown{border-color:#596272}.widget.hidden{display:none!important}
 .drag{display:grid;place-items:center;flex:none;width:23px;height:31px;border:0;background:transparent;color:#beb0ff;font-size:18px;cursor:grab;touch-action:none;padding:0;border-radius:6px}.drag:active{cursor:grabbing}.drag:hover{background:#293247}
 .details{border:0;padding:0;background:none;color:inherit;font:inherit;display:flex;align-items:center;gap:8px;flex:1;min-width:0;text-align:left;cursor:pointer}
 .details:hover .chevron{color:#f7f8fa}
 .metric{display:flex;flex:1;flex-direction:column;gap:4px;min-width:0}
 .line{display:flex;align-items:baseline;justify-content:space-between;gap:4px;white-space:nowrap}
 .line span{color:#aab7ca;font-size:10px}.line b{font-size:12px;font-variant-numeric:tabular-nums}
 .bar{display:block;height:3px;border-radius:3px;overflow:hidden;background:#323c4e}
 .fill{display:block;height:100%;width:0;transition:width 180ms;background:#69cfa1}
 .metric.warning .fill{background:#eda84e}.metric.critical .fill{background:#ef6673}.metric.normal .fill{background:#69cfa1}.metric.unknown .fill{background:#677588}
 .metric.warning .line b{color:#efb96e}.metric.critical .line b{color:#f58691}.metric.normal .line b{color:#f0f5fc}
 .reset{color:#92a3ba;font-size:9px;white-space:nowrap;line-height:1.2;letter-spacing:-.1px;min-height:11px}
 .chevron{color:#96a4b8;font-size:12px;flex:none}
 .widget{flex-wrap:wrap}
 .fit{display:none;flex-basis:100%;margin-top:2px;padding:4px 7px;border-radius:8px;font-size:10px;line-height:1.3;background:#1b2436;color:#cdd7e6;white-space:normal}
 .fit .pv-line{cursor:pointer}.fit .pv-more{opacity:.6}.fit .pv-auto{margin-bottom:3px;color:#a9efc9}.fit .pv-auto button{font:inherit;font-size:10px;border:0;border-radius:6px;padding:2px 6px;margin-left:4px;cursor:pointer;background:#2a3550;color:#e8eef8}
 .fit .pv-tiers{opacity:.8;margin-top:2px}.fit .pv-warn{margin-top:3px;font-weight:600}.fit .pv-note{margin-top:3px;opacity:.9}
 .fit .pv-btns{display:flex;gap:5px;margin-top:5px;flex-wrap:wrap}.fit .pv-btns button{font:inherit;font-size:10px;border:0;border-radius:6px;padding:4px 7px;cursor:pointer;background:#2a3550;color:#e8eef8}.fit .pv-btns button.go{background:#7c6cf0;color:#fff}
 .fit.show{display:block}.fit.fits{background:#173a2d;color:#a9efc9}.fit.risky{background:#45331c;color:#ffd79a}.fit.unlikely{background:#4a2129;color:#ffb8c1}
 .risk-dot{display:none;width:6px;height:6px;border-radius:100%;background:#ef6774;flex:none}
 .widget.warning .risk-dot,.widget.critical .risk-dot{display:inline-block}
 .widget.warning .risk-dot{background:#eaa24e}
 button:focus-visible{outline:2px solid #a499fd;outline-offset:2px}
 @media (prefers-reduced-motion:reduce){.fill{transition:none}}
 `;
 shadow.append(style);
 const widget=document.createElement('div');widget.className='widget unknown';
 widget.setAttribute('role','group');widget.setAttribute('aria-label','AI LimitScope usage widget');
 widget.innerHTML=`<button type="button" class="drag" id="dragHandle" title="Drag widget anywhere to move" aria-label="Drag AI LimitScope widget">◔</button>
 <button type="button" class="details" id="details" title="Open AI LimitScope details" aria-label="Open AI LimitScope details">
 <span class="metric unknown" id="fiveMetric"><span class="line"><span>5h</span><b id="five">—</b></span><span class="bar"><span class="fill" id="fiveBar"></span></span><span class="reset" id="fiveReset">Reset unknown</span></span>
 <span class="metric unknown" id="weekMetric"><span class="line"><span>7d</span><b id="week">—</b></span><span class="bar"><span class="fill" id="weekBar"></span></span><span class="reset" id="weekReset">Reset unknown</span></span>
 <span class="risk-dot" title="Usage risk warning"></span><span class="chevron">⌄</span></button>
 <div class="fit" id="fit" role="status" aria-live="polite"></div>`;
 shadow.append(widget);document.documentElement.append(root);
 const $=id=>shadow.getElementById(id);
 let readings=[],live=null,taskEvents=[],activity=null,settings={notifications:true,showWidget:true},reader=null,lastSeenDraft='',lastSeenLabel='',lastDraftAt=0,finish=null,modelLabels={},lastPreview=null,dismissedDraft='',finishBusy=false,lastFinishTick=0,lastSendAt=0,lastRisk='',lastResponseSignalAt=0;
 let pos=null,dragging=null,lastDragAt=0;
 const now=()=>Date.now();
 const getPath=()=>location.pathname.replace(/[^\w\-\/]/g,'').slice(0,150);
 const getConversation=()=>getPath().match(/\/c\/([\w-]+)/)?.[1]||getPath();
 const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
 function place(){
   if(!pos)return;
   const w=widget.offsetWidth||268,h=widget.offsetHeight||61;
   const x=clamp(pos.x,0,Math.max(0,innerWidth-w)),y=clamp(pos.y,0,Math.max(0,innerHeight-h));
   widget.style.left=`${x}px`;widget.style.top=`${y}px`;widget.style.right='auto';
   // IMPORTANT: don't mutate pos. A side panel temporarily shrinks the viewport.
   // The original requested location must survive until the panel closes.
 }
 // Dragging can start anywhere on the compact widget. A short click still opens
 // the details; moving more than 6px starts a drag and suppresses that click.
 function startDrag(e){
   if(dragging||e.button!==0||e.isPrimary===false)return;
   const rect=widget.getBoundingClientRect();
   dragging={id:e.pointerId,startX:e.clientX,startY:e.clientY,left:rect.left,top:rect.top,moved:false};
 }
 function moveDrag(e){
   if(!dragging||dragging.id!==e.pointerId)return;
   const dx=e.clientX-dragging.startX,dy=e.clientY-dragging.startY;
   if(!dragging.moved&&Math.hypot(dx,dy)<6)return;
   dragging.moved=true;
   pos={x:dragging.left+dx,y:dragging.top+dy};place();
   if(e.cancelable)e.preventDefault();
 }
 function endDrag(e){
   if(!dragging||dragging.id!==e.pointerId)return;
   const didMove=dragging.moved;
   dragging=null;
   if(!didMove)return;
   lastDragAt=now();place();
   // Persist only an intentional drag, never responsive viewport clamping.
   if(pos){const rect=widget.getBoundingClientRect();pos={x:rect.left,y:rect.top};}
   if(pos)chrome.storage.local.set({[POS]:pos}).catch(err=>console.warn('AI LimitScope position:',err));
 }
 widget.addEventListener('pointerdown',startDrag);
 // Listen on the document so dragging continues even after the pointer leaves
 // the overlay; the release also works if it occurs outside the widget.
 document.addEventListener('pointermove',moveDrag,true);
 document.addEventListener('pointerup',endDrag,true);
 document.addEventListener('pointercancel',endDrag,true);
 widget.addEventListener('click',e=>{
   if(now()-lastDragAt<110){e.preventDefault();e.stopImmediatePropagation();}
 },true);
 widget.addEventListener('dragstart',e=>e.preventDefault());
 addEventListener('resize',()=>{
   // Side panel opening/closing may move the visible widget temporarily.
   // Do NOT persist this temporary position.
   if(pos)place();
 });
 function getDraft(){
   for(const sel of ['#prompt-textarea','[data-testid="composer-input"]','[contenteditable="true"][data-placeholder]','form [contenteditable="true"]','form textarea']){
     const el=document.querySelector(sel);if(el){const text=(el.innerText||el.value||'').trim();if(text)return text;}
   }
   return '';
 }
 // v1.5: the model currently chosen in ChatGPT's picker (label only, used to learn cost per model).
 // Work's pill ("6.3 Astra Max", "Select model") is not always inside the composer form:
 // look page-wide, but only for a button whose whole text has exactly that shape.
 const WORK_PILL=/^(?:gpt-?)?\d+(?:\.\d+)?\s+[a-z]+(?:\s+(?:minimal|low|medium|high|x-?high|extra high|max))$|^select model$|^model seç$/i;
 function workPill(){
   return [...document.querySelectorAll('button,[role="button"]')].find(b=>!b.closest('#ai-limitscope-root,nav,aside')&&
     WORK_PILL.test(String(b.innerText||'').replace(/\s+/g,' ').trim()))||null;
 }
 function findModelTrigger(){
   const direct=document.querySelector(MODEL_TRIGGER);if(direct)return direct;
   // Newer UI shows the model as a pill in the composer (e.g. "GPT-6.2 Sol High").
   return Array.from(document.querySelectorAll('form button,[data-testid*="composer" i] button')).find(b=>
     /\b(gpt|o\d|chatgpt)\b|instant|thinking|\bpro\b|\bmini\b|select model|model seç|\b\d+(?:\.\d+)?\s+[a-z]+\s+(?:minimal|low|medium|high|x-?high|extra high|max)\b/i.test((b.innerText||'')+' '+(b.getAttribute('aria-label')||'')))||workPill();
 }

 const MODEL_TRIGGER='[data-testid="model-switcher-dropdown-button"],button[aria-label*="Model selector" i],button[aria-label*="model" i][aria-haspopup="menu"],button[aria-label*="Model seçici" i]';
 // v1.8: the picker's own wording (e.g. "GPT-6.2 Sol Low"), so suggestions use the names the user sees.
 const LABELS='alsModelLabelsV18';
 function currentModelLabel(){
   const el=findModelTrigger();
   return el?String(el.innerText||el.getAttribute('aria-label')||'').split('\n')[0].replace(/\s+/g,' ').trim().slice(0,40):'';
 }
 async function rememberModelLabel(tier){
   const label=currentModelLabel();if(!tier||!label)return;
   try{const d=await chrome.storage.local.get(LABELS),m=d[LABELS]&&typeof d[LABELS]==='object'?d[LABELS]:{};
     if(m[tier]!==label)await chrome.storage.local.set({[LABELS]:{...m,[tier]:label}});}catch(_){}
 }
 function currentTier(){
   const el=findModelTrigger();
   const text=el?((el.innerText||'')+' '+(el.getAttribute('aria-label')||'')).trim():'';
   return I?.modelTier?I.modelTier(text):null;
 }
 async function pull(){try{
   const stored=await chrome.storage.local.get([USAGE,ACTIVITY,SETTINGS,READER,POS,TASK_EVENTS,FINISH,LABELS_KEY]);
   finish=stored[FINISH]||null;modelLabels=stored[LABELS_KEY]&&typeof stored[LABELS_KEY]==='object'?stored[LABELS_KEY]:{};
   readings=Array.isArray(stored[USAGE]?.readings)?stored[USAGE].readings:[];
   live=stored[USAGE]?.live&&Number.isFinite(stored[USAGE].live.at)?stored[USAGE].live:null;
   taskEvents=Array.isArray(stored[TASK_EVENTS])?stored[TASK_EVENTS]:[];
   activity=stored[ACTIVITY]||null;reader=stored[READER]||null;
   settings={notifications:true,showWidget:true,...(stored[SETTINGS]||{})};
   taskEvents=taskEvents.filter(e=>e.scope===reader?.scope&&!!reader?.scope);
   if(!dragging && !pos && stored[POS] && Number.isFinite(stored[POS].x)&&Number.isFinite(stored[POS].y)){
     pos={x:stored[POS].x,y:stored[POS].y};place();
   }
   redraw();
 }catch(e){console.warn('AI LimitScope read:',e);}}
 function redraw(){
   widget.classList.toggle('hidden',settings.showWidget===false);
   // `live` is the freshest 30-60 s reading; history keeps ~1-minute spacing for learning.
   const shown=live&&(!readings.length||live.at>readings.at(-1).at)?[...readings,live]:readings;
   const result=E.evaluate(shown,activity,now());const fresh=result.available;
   for(const [key,valId,barId,metricId,resetId,resetProp] of [
     ['five','five','fiveBar','fiveMetric','fiveReset','resetFiveAt'],
     ['week','week','weekBar','weekMetric','weekReset','resetWeekAt']]){
     const v=result.latest?.[key],show=fresh&&E.isPct(v),band=show?E.quotaBand(v):'unknown';
     $(valId).textContent=show?`${Math.round(v)}%`:'—';
     $(barId).style.width=show?`${v}%`:'0%';
     $(metricId).className='metric '+band;
     // Reset timestamps must belong to the last successful reading, never to another account.
     const reset=show&&reader?.lastSuccessAt>=result.updatedAt?reader?.[resetProp]:null;
     $(resetId).textContent=!show?(reader?.code==='sign-in'?'Sign in needed':reader?.code==='rate-limited'?'Retrying later':reader?.code==='access-denied'?'Access unavailable':reader?.lastAttemptAt&&now()-reader.lastAttemptAt>30000?'Still syncing…':'Syncing limits…'):(reset?E.resetCountdown(reset,now()):'Reset unknown');
   }
   // Widget border and predictive warning use the SAME calibrated risk model
   // as the panel. The remaining-percent tracks stay independent of task risk.
   const learning=I?.buildModel(readings,taskEvents,now());
   const risk=I?.assessRisk(learning,taskEvents,now(),{five:reader?.resetFiveAt,week:reader?.resetWeekAt});
   const predictiveCritical=!!(fresh&&risk?.level==='high'&&risk?.confidence==='moderate'&&
     risk?.tasks?.primary?.conversation===getConversation());
   const minRemaining=fresh?Math.min(result.latest.five,result.latest.week):null;
   const quotaBand=minRemaining===null?'unknown':minRemaining<=10?'critical':minRemaining<=25?'warning':'normal';
   const overallBand=predictiveCritical?'critical':risk?.level==='warning'?'warning':quotaBand;
   widget.classList.remove('normal','warning','critical','unknown');widget.classList.add(overallBand);
   const age=result.updatedAt?Math.round((now()-result.updatedAt)/60000):null;
   const ageText=age===null?'No automatic usage reading':age<=15?`Updated ${age}m ago`:`Last reading ${age}m ago — stale`;
   widget.title=`AI LimitScope · ${ageText} · ${reader?.message||'Waiting for automatic usage'} · ${risk?.reason||result.reason} · Drag anywhere to move`;
   if(predictiveCritical&&lastRisk!=='predictive-critical'&&settings.notifications!==false){
     chrome.runtime.sendMessage({type:'ALS_RISK_ALERT',level:'critical',reason:risk.reason,
       uniqueKey:`${getConversation()}:${Math.floor((result.updatedAt||0)/3600000)}`}).catch(()=>{});
   }
   lastRisk=predictiveCritical?'predictive-critical':overallBand;
 }
 let lastTaskEventAt=0,lastTaskEventStatus='',lastTaskEventId='';
 function storeActivity(next){
   activity=next;
   chrome.storage.local.set({[ACTIVITY]:next}).catch(err=>console.warn('AI LimitScope activity:',err));
   const status=next.status==='recent-send'?'send':next.status;
   if(!['send','responding','response-ended','unknown'].includes(status))return;
   const id=next.taskKey||(String(next.conversation||getConversation())+':'+String(next.startedAt||next.at));
   if(status===lastTaskEventStatus && id===lastTaskEventId && next.at-lastTaskEventAt<30000)return;
   lastTaskEventStatus=status;lastTaskEventId=id;lastTaskEventAt=next.at;
   // Metadata only. No prompts, transcript or credentials are stored.
   chrome.runtime.sendMessage({type:'ALS_TASK_EVENT',at:next.at,taskId:id,conversation:next.conversation||getConversation(),
     status,complexity:next.complexity,signals:next.signals||[],tier:next.tier||null,scale:next.scale||0}).catch(()=>{});
 }

 function sendDetected(){
   const t=now();if(t-lastSendAt<1200)return;
   const s=getDraft();if(!s)return;
   lastSendAt=t;const analysis=E.analyzePrompt(s);showFit(null);
   storeActivity({at:t,startedAt:t,taskKey:getConversation()+':'+t,conversation:getConversation(),status:'recent-send',confidence:'heuristic',
     complexity:analysis.band,signals:analysis.signals,suggestions:analysis.suggestions,promptLength:s.length,tier:currentTier(),scale:analysis.scale||0});
 }
 function maybeSendFromKey(ev){
   if(ev.key!=='Enter'||ev.shiftKey||ev.isComposing||ev.altKey||ev.ctrlKey||ev.metaKey)return;
   if(!ev.target?.closest?.('#prompt-textarea,[data-testid="composer-input"],form [contenteditable="true"],form textarea'))return;
   sendDetected();
 }
 function maybeSendFromClick(ev){
   const b=ev.target?.closest?.('button');if(!b)return;
   const label=((b.getAttribute('aria-label')||'')+' '+(b.getAttribute('data-testid')||'')).toLowerCase();
   if(/(?:send.message|send-button|submit-prompt|send prompt)/.test(label))sendDetected();
 }
 function observeDraft(){
   // Also refresh when the model/effort changes (e.g. after "Switch"), not only when the text does.
   const draft=getDraft(),label=currentModelLabel();if((draft===lastSeenDraft&&label===lastSeenLabel)||now()-lastDraftAt<1800)return;
   lastSeenDraft=draft;lastSeenLabel=label;lastDraftAt=now();const result={...E.analyzePrompt(draft),tier:currentTier()};
   rememberModelLabel(result.tier);
   const fit=draft?computeFit(result):null;
   const preview=draft?computePreview(result):null;lastPreview=preview;
   if(preview?.status==='ok')showPreview(preview,draft);else showFit(fit);
   chrome.storage.local.set({[DRAFT]:{at:lastDraftAt,band:result.band,signals:result.signals,scale:result.scale||0,
     suggestions:result.suggestions,length:draft.length,tier:result.tier,modelLabel:currentModelLabel(),fit}}).catch(()=>{});
 }
 // "Will it fit?": compare what similar past tasks cost YOU with what is left now.
 function freshLatest(){
   const shown=live&&(!readings.length||live.at>readings.at(-1).at)?[...readings,live]:readings;
   const last=shown.at(-1);
   return last&&now()-last.at<=15*60000?last:null;
 }
 function computeFit(analysis){
   if(!I?.fitEstimate)return null;
   try{return I.fitEstimate(I.taskCosts(readings,taskEvents,now()),analysis,freshLatest());}catch(_){return null;}
 }
 // ---- v1.8.2 Cost preview + Finish mode ----
 const LANG=/^tr/i.test(navigator.language||'')?'tr':'en';
 const TX={
   tr:{personal:n=>`senin ${n} işine göre`,general:'genel tahmin',needMore:n=>`kişisel tahmin için ${n} iş daha`,
     cost:(lim,x,after,basis)=>`Tahmini maliyet: ~%${x} (${lim}) · sonra ~%${after} kalır · ${basis}`,
     five:'5 saatlik limit',week:'haftalık limit',
     big:(n,x,lim,times,basis)=>`Büyük toplu iş (${n} adet): tahmini ~%${x} (${lim})${times>=1.5?` · kalanın ~${times} katı`:''} · ${basis}`,
     split:'ChatGPT bunu tek mesajda bitirmez. Parçalara böl (ör. 50’şerlik): her parça limitine sığar, kalanı sıfırlanınca devam eder.',
     perItem:'adet başı genel tahmin',perItemMine:n=>`senin ${n} adetli işine göre`,
     crosses:(a,lim)=>`⚠ Belirlediğin %${a} alarmının altına düşersin (${lim}).`,
     wontFit:(left,lim)=>`✕ Kalan limitine sığmayabilir (${lim}: %${left} kaldı).`,
     short:(x,after,lim)=>`Bu prompt ~%${x} · sonra ~%${after} kalır (${lim})`,bigShort:(n,x,t)=>`${n} adet: ~%${x}${t>=1.5?` · kalanın ~${t} katı`:''}`,
     fixing:n=>`Sınırını korumak için seviyeyi ${n} yapıyorum…`,autoDone:(a,b)=>`✓ Sınırını korumak için ${a} → ${b} yaptım.`,undo:'Geri al',
     anyway:'Yine de gönder',with:(n,x)=>`${n} ile gönder · ~%${x}`,stillRisky:'en düşük seviye; yine de riskli',
     switched:(a,b)=>`✓ ${a} → ${b}. Tamamlama modu açık: gerekirse kademe düşürür, limit rahatlayınca eski ayarına döner. Gönder'e basabilirsin.`,
     working:'Seviye değiştiriliyor…'},
   en:{personal:n=>`based on ${n} of your tasks`,general:'general estimate',needMore:n=>`${n} more task${n===1?'':'s'} for a personal estimate`,
     cost:(lim,x,after,basis)=>`Estimated cost: ~${x}% (${lim}) · ~${after}% left after · ${basis}`,
     five:'5-hour limit',week:'weekly limit',
     big:(n,x,lim,times,basis)=>`Large batch (${n} items): estimated ~${x}% (${lim})${times>=1.5?` · ~${times}× what is left`:''} · ${basis}`,
     split:'ChatGPT won’t finish this in one message. Split it (e.g. 50 at a time): each part fits, the rest continues after the reset.',
     perItem:'general per-item estimate',perItemMine:n=>`per item on ${n} of your sized tasks`,
     crosses:(a,lim)=>`⚠ This takes you below your ${a}% alarm (${lim}).`,
     wontFit:(left,lim)=>`✕ May not fit what is left (${lim}: ${left}% left).`,
     short:(x,after,lim)=>`This prompt ~${x}% · ~${after}% left after (${lim})`,bigShort:(n,x,t)=>`${n} items: ~${x}%${t>=1.5?` · ~${t}× what is left`:''}`,
     fixing:n=>`Setting the level to ${n} to keep you above your limit…`,autoDone:(a,b)=>`✓ Switched ${a} → ${b} to keep you above your limit.`,undo:'Undo',
     anyway:'Send anyway',with:(n,x)=>`Send with ${n} · ~${x}%`,stillRisky:'lowest level; still risky',
     switched:(a,b)=>`✓ ${a} → ${b}. Finish mode is on: it lowers the level if needed and returns to your setting when the limit is comfortable. You can press Send.`,
     working:'Changing the level…'}
 }[LANG];
 const r1=x=>x<1?x.toFixed(1):String(Math.round(x));
 const EFFORT_RE=/(minimal|low|medium|high|extra high|x-?high|max)$/i;
 function tierName(tier){
   const l=String(modelLabels?.[tier]||'').trim(),m=l.match(EFFORT_RE);
   if(m)return m[1].replace(/\b\w/g,c=>c.toUpperCase());
   if(l&&!EFFORT_RE.test(currentModelLabel()))return l;
   const effort=EFFORT_RE.test(currentModelLabel());
   return (effort?{light:'Low',standard:'Medium',thinking:'High',pro:'Max'}:{light:'Instant',standard:'Auto',thinking:'Thinking',pro:'Pro'})[tier]||tier;
 }
 function computePreview(analysis){
   if(!I?.costPreview)return null;
   try{return I.costPreview(I.taskCosts(readings,taskEvents,now()),analysis,freshLatest(),
     {fiveThreshold:settings.fiveThreshold,weekThreshold:settings.weekThreshold});}catch(_){return null;}
 }
 const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 // v1.9: the app keeps the user above THEIR limits by itself. Information stays one short line
 // unless the user opens it. The only control is an undo.
 let pvOpen=false,autoNote=null,autoTimer=null;const undone=new Set();
 const pctTx=x=>LANG==='tr'?'%'+r1(x):r1(x)+'%';
 function showPreview(p,draft){
   const el=$('fit');
   if(settings.showFit===false){el.className='fit';el.textContent='';return;}
   const lim=p.crosses==='week'||(p.wontFit&&p.week.mid>=p.left.week)?'week':'five';
   const cost=lim==='five'?p.five.mid:p.week.mid,after=Math.max(0,lim==='five'?p.after.five:p.after.week);
   const basis=p.basis==='personal'?TX.personal(p.samples):`${TX.general}${p.needed?' · '+TX.needMore(p.needed):''}`;
   const order=['pro','thinking','standard','light'];
   const tiers=order.map(t=>p.perTier.find(x=>x.tier===t)).filter(Boolean)
     .map(x=>`${x.tier===p.tier?'<b>':''}${esc(tierName(x.tier))} ${x.approx?'≈':'~'}${pctTx(lim==='five'?x.five:x.week)}${x.tier===p.tier?'</b>':''}`).join(' · ');
   const short=p.scale?TX.bigShort(p.scale,r1(cost),r1(p.times)):TX.short(r1(cost),r1(after),TX[lim]);
   let html='';
   if(autoNote&&autoNote.draft===draft)
     html+=`<div class="pv-auto">${esc(TX.autoDone(autoNote.from,autoNote.to))} <button type="button" data-act="undo">${esc(TX.undo)}</button></div>`;
   html+=`<div class="pv-line" data-act="more" role="button" tabindex="0">${esc(short)} <span class="pv-more">${pvOpen?'⌃':'⌄'}</span></div>`;
   if(pvOpen)html+=`<div class="pv-tiers">${tiers}</div><div class="pv-tiers">${esc(basis)}</div>`;
   const auto=settings.autoEfficiency===true; // only after the user picked “Finish the task”
   if(p.risky){
     html+=`<div class="pv-warn">${esc(p.wontFit?TX.wontFit(Math.round(p.left[lim]),TX[lim]):TX.crosses(p.alarm[p.crosses],TX[p.crosses]))}</div>`;
     const canFix=p.suggest?.safe&&!undone.has(draft);
     if(canFix&&auto){html+=`<div class="pv-note">${esc(TX.fixing(tierName(p.suggest.tier)))}</div>`;scheduleAuto(draft,p.suggest.tier);}
     else if(p.suggest&&!auto&&(p.suggest.safe||!p.scale))html+=`<div class="pv-btns"><button type="button" class="go" data-act="lower">${esc(TX.with(tierName(p.suggest.tier),r1(p.suggest.five)))}</button></div>`;
     if(p.scale&&!p.suggest?.safe)html+=`<div class="pv-note">${esc(TX.split)}</div>`;
     else if(p.suggest&&!p.suggest.safe&&!p.scale)html+=`<div class="pv-note">${esc(TX.stillRisky)}</div>`;
   }
   el.innerHTML=html;
   el.className='fit show '+(p.risky?(p.wontFit?'unlikely':'risky'):'fits');
 }
 // Wait until the user stops typing, then lower the level. Send is still the user's.
 function scheduleAuto(draft,tier){
   if(autoTimer?.draft===draft)return;
   clearTimeout(autoTimer?.id);
   autoTimer={draft,id:setTimeout(async()=>{
     autoTimer=null;
     if(getDraft()!==draft||isResponding()||finishBusy||undone.has(draft))return;
     await lowerTo(tier,draft,true);
   },2500)};
 }
 async function lowerTo(tier,draft,auto){
   const fromLabel=currentModelLabel(),fromTier=currentTier();
   finishBusy=true;let r;
   try{r=await switchToLighterModel(tier);}finally{finishBusy=false;}
   if(!r?.ok){$('fit').insertAdjacentHTML('beforeend',`<div class="pv-note">${esc(r?.reason||'')}</div>`);return r;}
   const keep=finish?.on?finish:null; // remember the user's ORIGINAL setting, not a lowered one
   finish={on:true,at:now(),conversation:getConversation(),originalLabel:keep?.originalLabel||fromLabel,originalTier:keep?.originalTier||fromTier,
     tier,label:r.to||'',steps:(keep?.steps||0)+1,note:auto?'auto-lowered':'lowered'};
   try{await chrome.storage.local.set({[FINISH]:finish});}catch(_){}
   autoNote={draft,from:fromLabel||'—',to:r.to||tierName(tier)};
   lastSeenLabel='';lastDraftAt=0;observeDraft();
   return r;
 }
 $('fit').addEventListener('click',async ev=>{
   const b=ev.target.closest?.('[data-act]');if(!b)return;
   ev.preventDefault();ev.stopPropagation();
   const draft=getDraft();
   if(b.dataset.act==='more'){pvOpen=!pvOpen;if(lastPreview)showPreview(lastPreview,draft);return;}
   if(b.dataset.act==='lower'&&lastPreview?.suggest){b.disabled=true;b.textContent=TX.working;await lowerTo(lastPreview.suggest.tier,draft,false);return;}
   if(b.dataset.act==='undo'&&finish){
     undone.add(draft);clearTimeout(autoTimer?.id);autoTimer=null;b.disabled=true;
     const r=await raiseEffort(finish.originalTier,finish.originalLabel);
     finish={...finish,on:false,endedAt:now(),note:r?.ok?'undone':'restore-failed',label:r?.to||finish.label};
     try{await chrome.storage.local.set({[FINISH]:finish});}catch(_){}
     autoNote=null;lastSeenLabel='';lastDraftAt=0;observeDraft();
   }
 });
 // Finish mode: after each reply, lower one more step if the limit got tight; back to the user's
 // own setting once the limit is comfortable again (e.g. after the reset). Never while a reply runs
 // or while the user is typing, and never sends anything.
 async function finishTick(afterReply=false){
   let override=null;try{override=(await chrome.storage.local.get('alsTaskOverrideV110')).alsTaskOverrideV110;}catch(_){}
   if(override&&now()-override.at>36*3600000)override=null;
   // "Finish the task" (the user's rule, or chosen from Telegram) also covers the steps after the first one.
   const wantsFinish=override?override.mode==='finish':settings.autoEfficiency===true;
   if((!finish?.on&&!wantsFinish)||override?.mode==='continue'||override?.mode==='stop'||finishBusy||isResponding()||getDraft())return;
   if(!afterReply&&now()-lastFinishTick<60000)return;
   lastFinishTick=now();
   const L=freshLatest();if(!L)return;
   const a5=Number.isFinite(settings.fiveThreshold)?settings.fiveThreshold:20,a7=Number.isFinite(settings.weekThreshold)?settings.weekThreshold:10;
   finishBusy=true;
   try{
     if(finish?.on&&L.five>=a5+15&&L.week>=a7+5&&now()-finish.at>60000){
       const r=await raiseEffort(finish.originalTier,finish.originalLabel);
       finish={...finish,on:false,endedAt:now(),note:r?.ok?'restored':'restore-failed',label:r?.to||finish.label,reason:r?.reason||''};
       await chrome.storage.local.set({[FINISH]:finish});lastSeenLabel='';
     }else if(afterReply&&(L.five<=a5||L.week<=a7)&&now()-(finish?.lastStepAt||0)>120000){
       const fromLabel=currentModelLabel(),fromTier=currentTier();
       const r=await switchToLighterModel(null);
       if(r?.ok){
         finish=finish?.on?{...finish,lastStepAt:now(),label:r.to||finish.label,steps:(finish.steps||0)+1,note:'stepped'}:
           {on:true,at:now(),lastStepAt:now(),conversation:getConversation(),originalLabel:fromLabel,originalTier:fromTier,label:r.to||'',steps:1,note:'stepped'};
         await chrome.storage.local.set({[FINISH]:finish});lastSeenLabel='';
       }
     }
   }catch(_){}finally{finishBusy=false;}
 }
 setInterval(()=>finishTick(false),60000);
 // Back to the user's own level: the effort slider moves right, or the model menu item with that name is chosen.
 async function raiseEffort(targetTier,targetLabel){
   const trigger=findModelTrigger();if(!trigger)return {ok:false,reason:'model menu not found'};
   const before=triggerText();
   if(targetLabel&&before===targetLabel)return {ok:true,from:before,to:before};
   const sliderBefore=new Set(visibleSliders());
   pressButton(trigger);
   for(let i=0;i<15;i++){
     await sleep(100);
     const slider=visibleSliders().find(el=>!sliderBefore.has(el));
     if(slider){
       for(let step=0;step<6;step++){
         const t=I?.modelTier?.(triggerText());
         if(targetLabel?triggerText()===targetLabel:t===targetTier)break; // exactly the user's own level, never past it
         const v=sliderValue(slider);slider.focus();
         for(const type of ['keydown','keyup'])slider.dispatchEvent(new KeyboardEvent(type,{key:'ArrowRight',code:'ArrowRight',keyCode:39,bubbles:true,cancelable:true}));
         await sleep(180);if(sliderValue(slider)===v)break;
       }
       closeMenus();await sleep(200);return {ok:triggerText()!==before||triggerText()===targetLabel,from:before,to:triggerText()};
     }
     const items=[...document.querySelectorAll('[role="menu"] [role="menuitemradio"],[role="menu"] [role="menuitem"]')];
     const want=items.find(el=>(el.innerText||'').trim().split('\n')[0]===targetLabel);
     if(want){pressButton(want);await sleep(250);return {ok:true,from:before,to:triggerText()};}
   }
   closeMenus();return {ok:false,reason:'could not reopen the model menu'};
 }
 function showFit(fit){
   const el=$('fit');
   if(!fit||settings.showFit===false){el.className='fit';el.textContent='';return;}
   const icon=fit.verdict==='fits'?'✓ ':fit.verdict==='risky'?'⚠ ':fit.verdict==='unlikely'?'✕ ':'… ';
   el.textContent=icon+fit.message;
   el.className='fit show '+(fit.verdict||'');
 }
 // v1.5.1: one stop-button detector for old and new ChatGPT UIs (incl. Work mode).
 const STOP_RE=/stop[\s_-]?(?:generating|response|streaming|button|task|work)|stop-generating|stop-button|composer-stop|yanıtı durdur|akışı durdur|görevi durdur/;
 function isResponding(){
   return Array.from(document.querySelectorAll('button[aria-label],button[data-testid]')).some(b=>{
     const v=((b.getAttribute('aria-label')||'')+' '+(b.getAttribute('data-testid')||'')).toLowerCase().trim();
     if(STOP_RE.test(v))return true;
     // New composer: a plain "Stop" / "Durdur" button inside the message form.
     return /^(stop|durdur)\b/.test(v)&&!!b.closest('form,[data-testid*="composer" i]');
   });
 }
 const isNewChatPath=c=>!/^[\w-]{8,}$/.test(String(c||''))||String(c).includes('/');
 function detectResponse(){
   const t=now();if(t-lastResponseSignalAt<4000)return;lastResponseSignalAt=t;
   const conv=getConversation(),responding=isResponding();
   if(activity&&activity.conversation!==conv){
     // A prompt sent from a new chat moves to /c/<id> once ChatGPT starts it: same task.
     const migrate=isNewChatPath(activity.conversation)&&t-(activity.startedAt||activity.at)<5*60000&&activity.status!=='response-ended';
     if(migrate)activity={...activity,conversation:conv,taskKey:activity.taskKey||(activity.conversation+':'+(activity.startedAt||activity.at))};
     else if(!responding)return;
     else activity=null;
   }
   if(!activity){
     if(!responding)return;
     // A reply/Work task already running when this page was opened or the extension loaded.
     activity={at:t,startedAt:t,taskKey:conv+':'+t,conversation:conv,status:'responding',confidence:'visible-ui',complexity:'unknown',signals:[]};
     storeActivity(activity);return;
   }
   if(responding){
     if(activity.status!=='responding'||t-activity.at>15000)
       storeActivity({...activity,at:t,status:'responding',confidence:'visible-ui'});
   }else if(activity.status==='responding'&&t-activity.at>12000){
     storeActivity({...activity,at:t,status:'response-ended',confidence:'inferred-ui'});
     setTimeout(()=>finishTick(true),4000);
   }else if(activity.status==='recent-send'&&t-activity.startedAt>90000){
     storeActivity({...activity,at:t,status:'unknown',confidence:'insufficient-ui'});
   }
 }
 function lastAssistantText(){
   return Array.from(document.querySelectorAll('[data-message-author-role="assistant"]')).slice(-2)
     .map(x=>(x.innerText||'').trim()).filter(Boolean).at(-1)?.slice(0,1800)||'';
 }
 document.addEventListener('submit',ev=>{
   if(ev.target?.querySelector?.('#prompt-textarea,[data-testid="composer-input"],textarea,[contenteditable="true"]'))sendDetected();
 },true);
 document.addEventListener('keydown',maybeSendFromKey,true);
 document.addEventListener('click',maybeSendFromClick,true);
 $('details').addEventListener('click',()=>chrome.runtime.sendMessage({type:'ALS_OPEN_PANEL'}).catch(()=>{}));
 // Only on an explicit click in the side panel: collect the visible
 // conversation. No transcript is captured or stored by the background poller.
 function visibleConversationSnapshot(){
   const capture=globalThis.AILimitScopeConversationExtract;
   if(!capture?.extract)return {messages:[],conversation:getConversation(),
      diagnostic:{strategy:'capture-script-unavailable'}};
   return capture.extract(document,getConversation(),
     activity?.conversation===getConversation()?activity:null);
 }


 // ---- v1.3 one-click lighter model for the NEXT message (never the running reply) ----
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 function modelCost(label){
   if(/auto|otomatik/i.test(String(label||'')))return 3;
   return {light:1,standard:3,thinking:4,pro:5}[I?.modelTier?.(label)||'standard']||3;
 }
 function pressButton(el){
   for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])
     el.dispatchEvent(new (type.startsWith('pointer')?PointerEvent:MouseEvent)(type,{bubbles:true,cancelable:true,button:0,pointerType:'mouse'}));
 }
 // v1.8.1 Work mode: the composer pill opens an effort slider (Low … Max) instead of a model menu.
 // Lighter = move it left, one step at a time, until the target tier (or the lowest step) is reached.
 const visibleSliders=()=>[...document.querySelectorAll('[role="slider"]')].filter(el=>el.getClientRects().length&&!el.closest('#ai-limitscope-root'));
 const sliderValue=el=>{const v=Number(el.getAttribute('aria-valuenow'));return Number.isFinite(v)?v:null;};
 const triggerText=()=>{const t=findModelTrigger();return t?String(t.innerText||t.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').slice(0,60):'';};
 function stepLeft(el){
   el.focus();
   for(const type of ['keydown','keyup'])el.dispatchEvent(new KeyboardEvent(type,{key:'ArrowLeft',code:'ArrowLeft',keyCode:37,bubbles:true,cancelable:true}));
 }
 async function lowerEffort(slider,before,targetTier){
   const min=Number(slider.getAttribute('aria-valuemin'));
   const start=sliderValue(slider);
   if(start===null)return null;
   if(Number.isFinite(min)&&start<=min){closeMenus();return {ok:false,already:true,reason:`You are already on the lowest effort (${before||'current setting'}).`};}
   let now=start;
   for(let step=0;step<6;step++){
     stepLeft(slider);await sleep(180);
     const next=sliderValue(slider);
     if(next===null||next>=now)break;
     now=next;
     const tier=I?.modelTier?.(String(slider.getAttribute('aria-valuetext')||'')+' '+triggerText());
     if(!targetTier||tier===targetTier||(Number.isFinite(min)&&now<=min))break;
   }
   closeMenus();await sleep(200);
   if(now>=start)return {ok:false,reason:'The effort slider did not move. Drag it to the left in ChatGPT.'};
   return {ok:true,from:before,to:triggerText()||slider.getAttribute('aria-valuetext')||'a lower effort'};
 }
 function closeMenus(){
   const target=document.activeElement||document.body;
   target.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,bubbles:true}));
 }
 async function switchToLighterModel(targetTier){
   if(isResponding())return {ok:false,reason:'A reply is still being generated. Switch after it finishes; the running reply is never changed.'};
   const trigger=findModelTrigger();
   if(!trigger)return {ok:false,reason:'ChatGPT model menu was not found on this page. Choose a lighter model manually in the model menu.'};
   const before=(trigger.innerText||trigger.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').slice(0,60);
   const sliderBefore=new Set(visibleSliders()); // only a slider opened by this click counts
   pressButton(trigger);
   let items=[];
   for(let i=0;i<15&&!items.length;i++){
     await sleep(100);
     const slider=visibleSliders().find(el=>!sliderBefore.has(el));
     if(slider){const r=await lowerEffort(slider,before,targetTier);if(r)return r;}
     items=[...document.querySelectorAll('[role="menu"] [role="menuitemradio"],[role="menu"] [role="menuitem"],[role="menu"] [data-testid^="model-switcher-"]')]
       .filter(el=>(el.innerText||'').trim()&&!/upgrade|yükselt|legacy|more models|diğer modeller|eski modeller/i.test(el.innerText));
   }
   if(!items.length){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
     return {ok:false,reason:'The model menu did not open. Choose a lighter model manually.'};}
   const label=el=>(el.innerText||'').trim().split('\n')[0].slice(0,60);
   const current=items.find(el=>el.getAttribute('aria-checked')==='true'||el.getAttribute('data-state')==='checked'||el.querySelector?.('svg[data-testid*="check"],[aria-label*="selected" i]'));
   const currentCost=modelCost(current?label(current):before);
   const best=items.filter(el=>el!==current).map(el=>({el,cost:modelCost(label(el))})).sort((a,b)=>a.cost-b.cost)[0];
   if(!best||best.cost>=currentCost){
     document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
     return {ok:false,already:true,reason:`You are already on the lightest available option (${current?label(current):before||'current model'}).`};
   }
   pressButton(best.el);
   await sleep(250);
   return {ok:true,from:current?label(current):before,to:label(best.el)};
 }
 // v1.5: put a continuation prompt into the composer. It is NEVER sent automatically.
 function pastePrompt(text){
   const value=String(text||'').slice(0,22000);if(!value.trim())return {ok:false,reason:'Nothing to paste.'};
   const el=document.querySelector('#prompt-textarea,[data-testid="composer-input"],form [contenteditable="true"],form textarea');
   if(!el)return {ok:false,reason:'The ChatGPT message box was not found. Copy the prompt from the panel instead.'};
   el.focus();
   if(el.tagName==='TEXTAREA'){
     const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;
     set?set.call(el,value):(el.value=value);el.dispatchEvent(new Event('input',{bubbles:true}));
   }else{
     const sel=window.getSelection(),range=document.createRange();range.selectNodeContents(el);sel.removeAllRanges();sel.addRange(range);
     if(!document.execCommand('insertText',false,value)){el.textContent=value;el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:value}));}
   }
   return {ok:true};
 }
 // v1.8.2: at reset ChatGPT shows its own "Continue" button on a task stopped by the limit; the task
 // does not go on until it is pressed. The user armed this for this chat, so we press that one button.
 // Only a visible button in the conversation whose whole label is a continue word; nothing is typed.
 const CONTINUE_RE=/^(continue|continue (generating|task|working|response)|resume|resume task|devam|devam et|devam ettir|göreve devam et|kaldığın yerden devam et)$/i;
 const btnLabel=b=>((b.innerText||'').trim()||(b.getAttribute('aria-label')||'').trim()).replace(/\s+/g,' ');
 function continueButtons(){
   return [...document.querySelectorAll('button,[role="button"]')].filter(b=>{
     if(b.closest('#ai-limitscope-root,nav,aside,[role="menu"],[role="dialog"] form'))return false;
     if(b.disabled||b.getAttribute('aria-disabled')==='true')return false;
     const r=b.getBoundingClientRect();if(!r.width||!r.height)return false;
     return CONTINUE_RE.test(btnLabel(b));
   });
 }
 async function clickContinue(wait=15000){
   const end=now()+wait;let list=continueButtons();
   while(!list.length&&now()<end){await sleep(700);list=continueButtons();}
   if(!list.length){
     // Button LABELS only (never message text), so a new ChatGPT wording can be added.
     const seen=[...new Set([...document.querySelectorAll('main button,main [role="button"]')].map(btnLabel)
       .filter(t=>t&&t.length<=32))].slice(-15);
     return {ok:false,reason:'continue-not-found',seen};
   }
   const b=list.at(-1),label=btnLabel(b); // the newest one, at the end of the chat
   b.scrollIntoView?.({block:'center'});pressButton(b);
   for(let i=0;i<20;i++){await sleep(500);if(isResponding()||!b.isConnected)return {ok:true,label,started:true};}
   return {ok:true,label,started:false};
 }
 // v1.8.1 diagnostics: the page SKELETON only, so message reading can be fixed for new ChatGPT layouts.
 // No text, no links, no values except role / data-testid / message-role markers. The user copies it.
 const DIAG_CLASS=/message|turn|user|assistant|markdown|prose|bubble|response|author|thread|conversation|chat|composer/i;
 function pageStructure(){
   const mains=[...document.querySelectorAll('main,[role="main"]')],len=el=>(el.innerText||'').length;
   const main=mains.reduce((b,el)=>len(el)>len(b)?el:b,mains[0]||document.body),lines=[];
   // v3: start at the conversation itself when the new shell marks it, and go deep enough to reach messages.
   const thread=main.querySelector('[data-thread-find-target],[data-chatgpt-conversation-selection-target]')||main;
   lines.push(`main areas: ${mains.map(m=>'t'+len(m)).join(', ')||'none'} · using t${len(main)} · thread ${thread===main?'not marked':'t'+len(thread)}`);
   const KEEP=['role','data-testid','data-message-author-role','data-turn','data-message-id-present'];
   const walk=(el,d)=>{
     if(lines.length>=700||d>40||el.id==='ai-limitscope-root'||/^(SCRIPT|STYLE|SVG|PATH|NOSCRIPT|TEMPLATE|IMG|VIDEO|CANVAS)$/i.test(el.tagName))return;
     const marks=[];
     for(const a of el.attributes){
       if(KEEP.includes(a.name))marks.push(`${a.name}=${String(a.value).slice(0,40)}`);
       else if(a.name.startsWith('data-'))marks.push(a.name);
       else if(a.name==='aria-label')marks.push('aria-label');
     }
     const cls=[...el.classList].filter(c=>DIAG_CLASS.test(c)||/^(group|flex|items-end|justify-end|ms-auto|self-end|bg-)/.test(c)).map(c=>c.slice(0,32)).slice(0,5);
     if(cls.length)marks.push('.'+cls.join('.'));
     const kids=[...el.children],t=len(el);
     if(t>0&&(marks.length||kids.length!==1||d<=3))lines.push(`${' '.repeat(Math.min(d,40))}${el.tagName.toLowerCase()}${marks.length?' ['+marks.join(' ')+']':''} ·${kids.length} ·t${t}`);
     if(t>0)for(const k of kids)walk(k,d+1);
   };
   walk(thread,0);
   return [`AI LimitScope page structure v3 · ${location.pathname.replace(/[0-9a-f-]{16,}/gi,'<id>')} · ${new Date().toISOString().slice(0,10)}`,...lines].join('\n').slice(0,40000);
 }
 chrome.runtime.onMessage.addListener((message,_sender,reply)=>{
   if(message?.type==='ALS_FINISH_OFF'){(async()=>{const f=finish;if(!f?.on){reply({ok:true});return;}
     const r=await raiseEffort(f.originalTier,f.originalLabel);finish={...f,on:false,endedAt:now(),note:r?.ok?'restored':'restore-failed',label:r?.to||f.label};
     try{await chrome.storage.local.set({[FINISH]:finish});}catch(_){}reply({ok:!!r?.ok,to:r?.to,reason:r?.reason});})();return true;}
   if(message?.type==='ALS_DIAG'){reply({ok:true,text:pageStructure()});return;}
   if(message?.type==='ALS_PING'){reply({ok:true,conversation:getConversation()});return;}
   if(message?.type==='ALS_PASTE_PROMPT'){reply(pastePrompt(message.text));return;}
   if(message?.type==='ALS_STOP_REPLY'){ // from the user's Telegram "Stop": ChatGPT's own stop button, nothing else
     const b=[...document.querySelectorAll('button[aria-label],button[data-testid]')].find(x=>{const v=((x.getAttribute('aria-label')||'')+' '+(x.getAttribute('data-testid')||'')).toLowerCase().trim();
       return STOP_RE.test(v)||(/^(stop|durdur)\b/.test(v)&&!!x.closest('form,[data-testid*="composer" i]'));});
     if(b){pressButton(b);reply({stopped:true});}else reply({stopped:false});return;
   }
   if(message?.type==='ALS_CLICK_CONTINUE'){clickContinue(message.wait||15000).then(reply,e=>reply({ok:false,reason:String(e?.message||e).slice(0,120)}));return true;}
   if(message?.type==='ALS_SWITCH_MODEL'){
     switchToLighterModel(['light','standard','thinking','pro'].includes(message.tier)?message.tier:null).then(reply,error=>reply({ok:false,reason:String(error?.message||error).slice(0,160)}));
     return true;
   }
   if(message?.type==='ALS_CONTEXT_ON_DEMAND'){
     try{reply(visibleConversationSnapshot());}
     catch(error){reply({messages:[],conversation:getConversation(),diagnostic:{strategy:'capture-error: '+String(error?.message||error).slice(0,80)}});}
     return;
   }
   if(message?.type==='ALS_GET_CHECKPOINT'||message?.type==='ALS_GET_PLAN'){
     const lastUser=Array.from(document.querySelectorAll('[data-message-author-role="user"]')).slice(-2)
       .map(x=>(x.innerText||'').trim()).filter(Boolean).at(-1)?.slice(0,1800)||'';
     reply({excerpt:lastAssistantText(),lastUser,draft:getDraft().slice(0,1800),
       activity:activity?.conversation===getConversation()?activity:null});
   }
 });
 chrome.storage.onChanged.addListener((changes,area)=>{
   if(area==='local'&&(changes[USAGE]||changes[ACTIVITY]||changes[SETTINGS]||changes[READER]||changes[TASK_EVENTS]))pull();
 });
 let pending=false;
 const observer=new MutationObserver(()=>{
   if(pending)return;pending=true;
   setTimeout(()=>{pending=false;if(!alive())return;detectResponse();observeDraft();},1100);
 });
 let watched=document.body||document.documentElement;
 observer.observe(watched,{childList:true,subtree:true});
 // ChatGPT may rebuild its page after loading and drop elements it does not know, the widget included.
 // Put the widget back, and watch the new page body if it was replaced.
 function keepOnPage(){
   if(!alive())return;
   if(document.body&&document.body!==watched){watched=document.body;observer.disconnect();observer.observe(watched,{childList:true,subtree:true});}
   if(!root.isConnected){document.documentElement.append(root);place();redraw();}
 }
 // Stop quietly once this instance is orphaned by an extension update/reload.
 function teardown(){
   observer.disconnect();for(const t of timers)clearInterval(t);
   document.removeEventListener('keydown',maybeSendFromKey,true);
   document.removeEventListener('click',maybeSendFromClick,true);
   document.removeEventListener('pointermove',moveDrag,true);
   document.removeEventListener('pointerup',endDrag,true);
   document.removeEventListener('pointercancel',endDrag,true);
   root.remove();globalThis.__ALS_CONTENT_LIVE__=false;
 }
 timers.push(setInterval(()=>{if(!alive())return teardown();detectResponse();redraw();},10000));
 timers.push(setInterval(keepOnPage,1500));
 timers.push(setInterval(()=>{if(alive())observeDraft();},2500));
 // Visible plan progress ("3/7 steps" as shown by ChatGPT; never verified).
 let lastPlanKey='';
 function observePlan(){
   const capture=globalThis.AILimitScopeConversationExtract;
   if(!capture?.planProgress)return;
   let p=null;try{p=capture.planProgress(document);}catch(_){}
   const key=p?`${getConversation()}:${p.done}/${p.total}:${p.source}`:`${getConversation()}:none`;
   if(key===lastPlanKey)return;lastPlanKey=key;
   chrome.storage.local.set({alsPlanProgressV13:p?{...p,conversation:getConversation(),at:now()}:null}).catch(()=>{});
 }
 timers.push(setInterval(()=>{if(alive())observePlan();},5000));
 // An active ChatGPT tab sends a lightweight, no-credential heartbeat.
 // This helps the MV3 worker recover if its initial poll ran before the
 // authenticated content script was ready or a periodic alarm was delayed.
 // The background worker enforces request spacing and server backoff.
 let lastReaderHeartbeat=0;
 function requestAutoCheck(){
   if(document.visibilityState!=='visible')return;
   const t=now();if(t-lastReaderHeartbeat<45000)return;
   lastReaderHeartbeat=t;
   if(!alive())return;
   chrome.runtime.sendMessage({type:'ALS_READER_HEARTBEAT',visible:true}).catch(()=>{});
 }
 addEventListener('focus',requestAutoCheck);
 document.addEventListener('visibilitychange',requestAutoCheck);
 timers.push(setInterval(requestAutoCheck,60000));
 // Don't request immediately before the reader reports READY; that event
 // already triggers its first check and is rate-limited by the worker.
 lastReaderHeartbeat=now();
 pull();
})();
