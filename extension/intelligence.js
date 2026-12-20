/* AI LimitScope v1.0 — local, conservative statistical learning and task-risk helpers.
 * Never interprets account-level quota as a verified per-task cost.
 * No remote model calls or raw prompt persistence. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object' && module.exports)module.exports=api;
  if(root)root.AILimitScopeIntelligence=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 const MIN=60000,DAY=86400000;
 const pct=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=100;
 const clip=(x,a,b)=>Math.max(a,Math.min(b,x));
 const median=a=>{const s=a.slice().sort((x,y)=>x-y),m=Math.floor(s.length/2);return s.length?(s.length%2?s[m]:(s[m-1]+s[m])/2):null;};
 const quantile=(a,p)=>{const s=a.slice().sort((x,y)=>x-y);if(!s.length)return null;const k=(s.length-1)*p,l=Math.floor(k),h=Math.ceil(k);return s[l]+(s[h]-s[l])*(k-l);};
 const safe=v=>String(v||'').replace(/\s+/g,' ').trim();
 const TIERS=['light','standard','thinking','pro'];
 const categories=['research','media','devops','coding','troubleshooting','external platforms','external actions','batch work','verification','document creation'];
 function normalizeEvents(events,now=Date.now()){
   return (Array.isArray(events)?events:[]).filter(e=>Number.isFinite(e.at)&&e.at>now-31*DAY&&e.at<now+MIN&&typeof e.conversation==='string'&&e.conversation.length<=160&&
      ['send','responding','response-ended','unknown'].includes(e.status))
    .map(e=>({at:e.at,conversation:e.conversation,tabId:Number.isInteger(e.tabId)?e.tabId:null,
      taskId:typeof e.taskId==='string'?e.taskId.slice(0,180):`${e.conversation}:${e.at}`,
      status:e.status,complexity:['low','uncertain','high'].includes(e.complexity)?e.complexity:'unknown',
      signals:Array.isArray(e.signals)?e.signals.filter(s=>categories.includes(s)).slice(0,7):[],
      tier:TIERS.includes(e.tier)?e.tier:null,scale:Number.isInteger(e.scale)&&e.scale>0&&e.scale<=100000?e.scale:0}))
    .sort((a,b)=>a.at-b.at).slice(-1800);
 }
 function category(event){
   const sig=event?.signals||[];
   if(sig.includes('devops'))return'devops';
   if(sig.includes('coding'))return'coding';
   if(sig.includes('troubleshooting'))return'troubleshooting';
   if(sig.includes('external actions'))return'external actions';
   if(sig.includes('media'))return'media';
   if(sig.includes('external platforms'))return'external platforms';
   if(sig.includes('research'))return'research';
   if(sig.includes('document creation'))return'document creation';
   return 'other';
 }
 function currentTasks(events,now=Date.now()){
   const ordered=normalizeEvents(events,now),latest=new Map();
   for(const e of ordered)latest.set(e.taskId,e);
   const tasks=[...latest.values()].filter(e=>now-e.at<10*MIN)
     .map(e=>({ ...e,
       state:e.status==='responding'&&now-e.at<=90*1000?'observed-active':
         e.status==='send'&&now-e.at<=90*1000?'possible-active':
         e.status==='response-ended'?'observed-response-ended':'unverified',
       category:category(e)}));
   const candidates=tasks.filter(t=>t.state==='observed-active'||t.state==='possible-active');
   return {tasks:tasks.slice(-12),candidates,concurrent:candidates.length>1,
     primary:candidates.length===1?candidates[0]:null};
 }
 function intervals(readings,key,now=Date.now()){
   const ordered=(Array.isArray(readings)?readings:[]).filter(r=>Number.isFinite(r.at)&&r.at>now-31*DAY&&r.at<now+MIN&&pct(r[key])&&
     ['authenticated-session','visible-usage'].includes(r.source)).sort((a,b)=>a.at-b.at);
   const out=[];let resets=0,gaps=0,suspect=0;
   for(let i=1;i<ordered.length;i++){
     const a=ordered[i-1],b=ordered[i],dt=(b.at-a.at)/MIN,change=a[key]-b[key];
     if(change< -1.5){resets++;continue;}
     if(dt<0.5 || dt>15){gaps++;continue;}
     if(change< -0.2 || change>35){suspect++;continue;}
     out.push({from:a.at,to:b.at,rate:Math.max(0,change)/dt,drop:Math.max(0,change),minutes:dt,
       endRemaining:b[key]});
   }
   return {all:out.slice(-2500),resets,gaps,suspect,latest:ordered.at(-1)||null};
 }
 function classifyInterval(int,events){
   // A visible response signal only creates an association, never certain attribution.
   const recent=events.filter(e=>e.at<=int.to && e.at>=int.from-90*1000);
   const grouped=new Map();for(const e of recent)grouped.set(e.taskId,e);
   const active=[...grouped.values()].filter(e=>['send','responding'].includes(e.status));
   if(active.length!==1)return null;
   return {taskId:active[0].taskId,category:category(active[0])};
 }
 function backtest(series){
   // Rolling-origin check of observed account consumption (not task success).
   if(series.length<14)return {samples:0,mae:null,coverage:null};
   let errors=[],covered=0;
   for(let i=12;i<series.length;i++){
     const prev=series.slice(Math.max(0,i-30),i).map(s=>s.rate);
     const med=median(prev),qLow=quantile(prev,.10),qHigh=quantile(prev,.90);
     if(med===null)continue;
     errors.push(Math.abs(series[i].rate-med));
     if(series[i].rate>=qLow-1e-8 && series[i].rate<=qHigh+1e-8)covered++;
   }
   return {samples:errors.length,mae:errors.length?Number((errors.reduce((a,b)=>a+b,0)/errors.length).toFixed(3)):null,
     coverage:errors.length?Number((100*covered/errors.length).toFixed(0)):null};
 }
 function buildModel(readings,events,now=Date.now()){
   const signals=normalizeEvents(events,now),stats={};
   for(const key of ['five','week']){
     const result=intervals(readings,key,now),all=result.all;
     const recent=all.filter(i=>i.to>=now-25*MIN);
     const activeRecent=recent.filter(x=>x.rate>.01);
     const rates=all.map(x=>x.rate),positive=all.filter(x=>x.rate>.01).map(x=>x.rate);
     const bt=backtest(all);
     const grouped={};const distinct={};
     for(const row of all){
       const association=classifyInterval(row,signals);
       if(!association)continue;
       const c=association.category;
       (grouped[c]??=[]).push(row.rate);
       (distinct[c]??=new Set()).add(association.taskId);
     }
     const categories={};
     for(const [c,list] of Object.entries(grouped))if(list.length>=6&&distinct[c].size>=3){
       categories[c]={observations:list.length,distinctTasks:distinct[c].size,median:median(list),q20:quantile(list,.2),q80:quantile(list,.8),attribution:'associated only'};
     }
     const recentMedian=median(activeRecent.map(s=>s.rate));
     const longMedian=median(positive.slice(-60));
     const burn=recentMedian===null?null:longMedian===null?recentMedian:0.72*recentMedian+0.28*longMedian;
     const freshest=result.latest && now-result.latest.at<=4*MIN;
     const lateDrop=recent.some(i=>i.to>=now-7*MIN && i.drop>.2);
     const paused=freshest&&!lateDrop;
     const baseline=median(positive.slice(-60));
     const errorAcceptable=baseline!==null&&bt.mae!==null&&bt.mae<=Math.max(.08,baseline*.45);
     const reliability=all.length>=30&&activeRecent.length>=3&&bt.samples>=18&&bt.coverage>=65&&errorAcceptable?'moderate':all.length>=8?'low':'insufficient';
     const latestPct=result.latest?.[key];
     const eta=Number.isFinite(latestPct)&&burn>0&&!paused&&!(!freshest)&&reliability==='moderate'?latestPct/burn:null;
     const q20=quantile(positive.slice(-60),.2),q80=quantile(positive.slice(-60),.8);
     stats[key]={latestPct:Number.isFinite(latestPct)?latestPct:null,
       lastObservedAt:result.latest?.at||null,observations:all.length,positiveIntervals:positive.length,
       resets:result.resets,gaps:result.gaps,suspect:result.suspect,
       medianRate:longMedian,smoothedRate:burn,etaMinutes:eta,
       etaLowMinutes:eta!==null&&q80>0?latestPct/q80:null,
       etaHighMinutes:eta!==null&&q20>0?latestPct/q20:null,
       lastActivityRecent:lateDrop,paused,stale:!freshest,reliability,backtest:bt,errorAcceptable,categories};
   }
   return {at:now,five:stats.five,week:stats.week,events:signals.length,
     privacy:'Measured account-level balances. Task categories, when present, are associations only.'};
 }
 function assessRisk(model,events,now=Date.now(),resetTimes={}){
   const tasks=currentTasks(events,now);const candidates=[];
   for(const key of ['five','week']){
     const s=model?.[key];if(!s||s.stale||s.paused||s.reliability==='insufficient'||!Number.isFinite(s.etaMinutes))continue;
     const eta=s.etaMinutes;
     const untilReset=Number.isFinite(resetTimes?.[key])?(resetTimes[key]-now)/MIN:null;
     // If a verified replenishment precedes predicted exhaustion, don't send an imminent-depletion notification.
     if(untilReset!==null && untilReset>=0 && untilReset+3<eta)continue;
     if(eta<=45)candidates.push({window:key,eta,quality:s.reliability,
       rangeLow:s.etaLowMinutes,rangeHigh:s.etaHighMinutes});
   }
   candidates.sort((a,b)=>a.eta-b.eta);
   const primary=candidates[0]||null;
   if(!primary)return {level:'none',reason:'No reliable immediate depletion signal.',tasks,primary:null,confidence:'insufficient'};
   if(!tasks.primary||tasks.concurrent){
     return {level:'observe',reason:'Account consumption is increasing, but an individual active task is not uniquely observed.',
       tasks,primary,confidence:'low'};
   }
   if(primary.quality!=='moderate')return {level:'observe',reason:'Early risk indication; more verified measurements are needed.',
     tasks,primary,confidence:'low'};
   const level=primary.eta<=25?'high':'warning';
   return {level,reason:`Current account-level usage could exhaust the ${primary.window==='five'?'5-hour':'weekly'} allowance soon. Whether this task will finish is unknown.`,
     tasks,primary,confidence:'moderate'};
 }
 function saveLimitPlan(meta,lastUserText=''){
   const signals=Array.isArray(meta?.signals)?meta.signals:[];
   const original=String(lastUserText||'').trim().slice(0,1800);
   const lines=[
     'Objective: Complete the original AI task with lower interruption risk while preserving its requirements.',
     original?`Original visible request (review for accuracy):\n${original}`:'Original request was not available. Review the active conversation for the exact requirements before acting.',
     'Plan:',
     '1. List the requested deliverables, constraints, and acceptance checks; do not silently omit any.',
     '2. Split the remaining work into the smallest independently verifiable milestones.',
     '3. Identify what is verified complete, uncertain, and pending before repeating any step.',
     '4. Complete the next milestone and give a concise, verifiable checkpoint before continuing.',
     '5. Consider a supported lower-cost model or reasoning effort for future steps only if quality is adequate; ask before changing any setting.',
     '6. Stop before high-impact external actions and get the required explicit approval.'
   ];
   if(signals.includes('media'))lines.push('For media tasks, separate asset generation, quality review, and publication into different milestones.');
   if(signals.includes('external actions')||signals.includes('external platforms'))lines.push('Check the external system to confirm which actions actually happened; never assume publishing or edits succeeded.');
   lines.push('Do not invent a completion percentage or a guaranteed quota saving.');
   return lines.join('\n\n');
 }
 function checkpointPrompt(meta,lastUserText='',visibleAssistantText=''){
   const u=String(lastUserText||'').trim().slice(0,2000);
   const a=String(visibleAssistantText||'').trim().slice(0,2600);
   return [
     'Continue my existing task safely after an interruption. Preserve all original requirements.',
     u?`Last visible user request (may omit older requirements):\n${u}`:'The original user requirements could not be recovered automatically; ask for them if needed.',
     a?`Last visible assistant response (unverified; do not treat its claims as proof):\n${a}`:'No recent assistant response was available.',
     `Observed task category: ${category(meta||{})}.`,
     'Before performing new actions, build three sections: VERIFIED COMPLETE (with evidence), UNCERTAIN (needs verification), and PENDING.',
     'Do not repeat external actions such as publishing, purchasing, deleting, sending, or deploying until their results have been verified.',
     'Resume with the next safe pending milestone. Note any inaccessible state explicitly. Do not claim you can resume hidden Work tool state.'
   ].join('\n\n');
 }
 // ---- v1.3 "Will it fit?" — personal per-task cost learning ----
 // A task cost is the drop in remaining % between the last reading before a send
 // and the first reading after its reply ended. Only tasks that ran ALONE (no
 // other send overlapping) and without a reset in between are learned from.
 function taskCosts(readings,events,now=Date.now()){
   const rs=(Array.isArray(readings)?readings:[]).filter(r=>Number.isFinite(r.at)&&pct(r.five)&&pct(r.week)&&r.at>now-31*DAY)
     .sort((a,b)=>a.at-b.at);
   const ev=normalizeEvents(events,now);
   const byTask=new Map();
   for(const e of ev){const t=byTask.get(e.taskId)||{taskId:e.taskId,events:[]};t.events.push(e);byTask.set(e.taskId,t);}
   const sends=ev.filter(e=>e.status==='send');
   const out=[];
   for(const t of byTask.values()){
     const send=t.events.find(e=>e.status==='send');if(!send)continue;
     const ended=t.events.filter(e=>e.status==='response-ended'&&e.at>send.at).at(-1);
     const next=sends.find(e=>e.at>send.at&&e.taskId!==send.taskId);
     // A reply that never visibly ended is closed by the next send or after 20 minutes.
     const end=ended?ended.at:Math.min(next?.at??Infinity,send.at+20*MIN);
     if(!Number.isFinite(end)||end>now-60000)continue;
     if(next&&next.at<end)continue; // overlapping tasks: cost can't be attributed
     const before=rs.filter(r=>r.at<=send.at&&r.at>=send.at-6*MIN).at(-1);
     const after=rs.find(r=>r.at>=end+30000&&r.at<=end+10*MIN&&(!next||r.at<=next.at+60000));
     if(!before||!after)continue;
     const between=rs.filter(r=>r.at>=before.at&&r.at<=after.at);
     if(between.some((r,i)=>i&&(r.five>between[i-1].five+1.5||r.week>between[i-1].week+1.5)))continue; // reset
     const five=Math.max(0,before.five-after.five),week=Math.max(0,before.week-after.week);
     if(five>60)continue; // implausible jump
     out.push({taskId:t.taskId,at:send.at,category:category(send),complexity:send.complexity,tier:send.tier||null,scale:send.scale||0,five,week,minutes:(end-send.at)/MIN});
   }
   return out.sort((a,b)=>a.at-b.at).slice(-400);
 }
 // Estimate whether a not-yet-sent prompt fits in the remaining allowance.
 // analysis = engine.analyzePrompt(draft); latest = {five,week} fresh remaining %.
 // v1.8.2: a prompt asking for many outputs ("1000 görsel") is priced per item × count. Past "similar"
 // tasks were usually small, so their median says nothing about a job of this size.
 const PER_ITEM={media:0.4,text:0.08,other:0.15}; // general 5-hour points per item on a 'thinking' tier
 const TIER_FACTOR={light:0.35,standard:0.6,thinking:1,pro:1.5};
 function scaleEstimate(list,analysis,latest){
   const n=analysis?.scale||0;if(n<10)return null;
   const kind=(analysis.signals||[]).includes('media')?'media':(analysis.signals||[]).includes('document creation')?'text':'other';
   const sized=list.filter(c=>c.scale>=3&&c.five>0);
   let per,basis='general';
   if(sized.length>=3){per=median(sized.map(c=>c.five/c.scale));basis='personal';}
   else per=PER_ITEM[kind]*(TIER_FACTOR[analysis.tier]||TIER_FACTOR.standard);
   const ratioPool=list.filter(c=>c.five>=0.5);
   const ratio=ratioPool.length>=3?median(ratioPool.map(c=>c.week/c.five)):1/7;
   const mid=per*n;
   const est={five:{low:mid*0.5,mid,high:mid*1.6},week:{low:mid*ratio*0.5,mid:mid*ratio,high:mid*ratio*1.6}};
   const order={fits:0,risky:1,unlikely:2};
   const v=(need,left)=>need.high<=left*0.8?'fits':need.mid>=left?'unlikely':'risky';
   const vF=v(est.five,latest.five),vW=v(est.week,latest.week);
   const verdict=order[vF]>=order[vW]?vF:vW,limiting=order[vF]>=order[vW]?'five':'week';
   const times=est[limiting].mid/Math.max(1,latest[limiting]);
   const r=x=>x<1?x.toFixed(1):String(Math.round(x));
   const label=limiting==='five'?'5-hour':'weekly';
   const message=verdict==='fits'?`Large batch (${n}): ~${r(est[limiting].mid)}% of your ${label} limit${basis==='general'?' (general estimate)':''}; ${Math.round(latest[limiting])}% left.`:
     `Large batch (${n}): roughly ${r(est[limiting].mid)}% of your ${label} limit${basis==='general'?' (general estimate)':''} — ${times>=1.5?`about ${r(times)}× what is left`:`more than the ${Math.round(latest[limiting])}% left`}. ChatGPT won't finish it in one message; split it into parts.`;
   return {status:'estimated',verdict,category:category({signals:analysis.signals||[]}),basis:basis==='personal'?`per item on your sized tasks`:'general per-item estimate',
     scaleBasis:basis,samples:sized.length,limiting,estimate:est,range:`~${r(est[limiting].mid)}%`,message,scale:n,times};
 }
 function fitEstimate(costs,analysis,latest,opts={}){
   const minSamples=opts.minSamples??3;
   if(latest&&pct(latest.five)&&pct(latest.week)&&(analysis?.scale||0)>=10){
     const big=scaleEstimate(Array.isArray(costs)?costs:[],analysis,latest);if(big)return big;
   }
   const cat=category({signals:analysis?.signals||[]});
   const list=Array.isArray(costs)?costs:[];
   let pool=list.filter(c=>c.category===cat),basis=cat;
   if(analysis?.tier){const same=pool.filter(c=>c.tier===analysis.tier);if(same.length>=minSamples){pool=same;basis=`${cat} on ${TIER_LABEL[analysis.tier]}`;}}
   if(pool.length<minSamples&&analysis?.band){pool=list.filter(c=>c.complexity===analysis.band);basis=`${analysis.band} complexity`;}
   if(pool.length<minSamples){pool=list;basis='all your tasks';}
   if(!latest||!pct(latest.five)||!pct(latest.week))
     return {status:'no-data',category:cat,samples:pool.length,message:'Waiting for a fresh usage reading.'};
   if(pool.length<minSamples)
     return {status:'learning',category:cat,samples:pool.length,needed:minSamples-pool.length,
       message:`Learning your usage: ${minSamples-pool.length} more completed task${minSamples-pool.length===1?'':'s'} needed.`};
   const recent=pool.slice(-40);
   const f=recent.map(c=>c.five),w=recent.map(c=>c.week);
   const est={five:{low:quantile(f,.2),mid:median(f),high:quantile(f,.8)},week:{low:quantile(w,.2),mid:median(w),high:quantile(w,.8)}};
   const verdictFor=(need,left)=>need.high<=left*0.8?'fits':need.mid>=left?'unlikely':'risky';
   const vFive=verdictFor(est.five,latest.five),vWeek=verdictFor(est.week,latest.week);
   const order={fits:0,risky:1,unlikely:2};
   const verdict=order[vFive]>=order[vWeek]?vFive:vWeek;
   const limiting=order[vFive]>=order[vWeek]?'five':'week';
   const r=x=>x<1?x.toFixed(1):String(Math.round(x));
   const lo=r(est[limiting].low),hi=r(est[limiting].high);
   const range=lo===hi?`~${lo}%`:`${lo}–${hi}%`;
   const label=limiting==='five'?'5-hour':'weekly';
   const message=verdict==='fits'?`Likely fits: similar tasks used ${range} of your ${label} limit; ${Math.round(latest[limiting])}% left.`:
     verdict==='risky'?`Risky: similar tasks used ${range} of your ${label} limit; only ${Math.round(latest[limiting])}% left. Consider splitting it or a lighter model.`:
     `Unlikely to fit: similar tasks typically used ~${r(est[limiting].mid)}% of your ${label} limit; ${Math.round(latest[limiting])}% left. Split the task or wait for the reset.`;
   return {status:'estimated',verdict,category:cat,basis,samples:recent.length,limiting,estimate:est,range,message};
 }

 // ---- v1.5 Cost by model ----
 // Tier of ChatGPT's model picker label. Labels change often; unknown → standard (Auto).
 const TIER_LABEL={light:'Instant',standard:'Auto',thinking:'Thinking',pro:'Pro'};
 function modelTier(label){
   const t=String(label||'').toLowerCase();
   if(!t.trim())return null;
   if(/\bpro\b|\bmax\b|x-?high|extra[\s-]?high|\bultra\b|en yüksek/.test(t))return 'pro';
   if(/mini|instant|fast|light|nano|hızlı|anında/.test(t))return 'light';
   if(/thinking|reason|\bo3\b|\bo1\b|deep|düşün|\bhigh\b|\bheavy\b|extended|yüksek/.test(t))return 'thinking';
   if(/\b(low|minimal)\b|düşük/.test(t))return 'light';
   return 'standard';
 }
 // Median cost per model tier for a category (falls back to all tasks when the
 // category has too few samples on at least two tiers). minSamples per tier: 2.
 function modelCompare(costs,cat,opts={}){
   const min=opts.minSamples??2;
   const list=(Array.isArray(costs)?costs:[]).filter(c=>TIERS.includes(c.tier));
   const group=pool=>TIERS.map(tier=>{const rows=pool.filter(c=>c.tier===tier).slice(-30);
     return rows.length>=min?{tier,label:TIER_LABEL[tier],samples:rows.length,five:median(rows.map(r=>r.five)),week:median(rows.map(r=>r.week))}:null;}).filter(Boolean);
   let rows=cat&&cat!=='other'?group(list.filter(c=>c.category===cat)):[],basis=cat;
   if(rows.length<2){rows=group(list);basis='all your tasks';}
   rows.sort((a,b)=>a.five-b.five||a.week-b.week);
   return {rows,basis};
 }
 // Savings of the lightest learned tier against the current one (5-hour points).
 // v1.8: below USEFUL_SAVING points of the 5-hour limit a switch is not worth suggesting
 // (normal chat barely uses the limit; long Work tasks are where it pays off).
 const USEFUL_SAVING=3;
 function lighterSaving(compare,currentTier,labels){
   const rows=compare?.rows||[],cur=rows.find(r=>r.tier===currentTier),light=rows[0];
   if(!cur||!light||light.tier===currentTier)return null;
   const five=cur.five-light.five,week=cur.week-light.week;
   const to=(labels&&typeof labels[light.tier]==='string'&&labels[light.tier].trim())||light.label;
   return five>0.2||week>0.1?{to,tier:light.tier,five,week,useful:five>=USEFUL_SAVING}:null;
 }

 // ---- v1.8.2 Cost preview: what this prompt will likely cost, before it is sent ----
 // Personal estimates come from the user's own finished tasks; with too few, a cautious
 // GENERAL estimate (labelled as such) is used. Never invents a personal number.
 const GENERAL_FIVE={low:1.5,uncertain:4,high:9,unknown:4}; // 5-hour points on a 'thinking' tier
 function costPreview(costs,analysis,latest,opts={}){
   if(!latest||!pct(latest.five)||!pct(latest.week))return {status:'no-data'};
   const tier=TIERS.includes(analysis?.tier)?analysis.tier:'standard';
   const fit=fitEstimate(costs,analysis,latest);
   const personal=fit.status==='estimated'&&fit.scaleBasis!=='general';
   let five,week,samples=fit.samples||0;
   if(fit.status==='estimated'){five={...fit.estimate.five};week={...fit.estimate.week};}
   else{
     const f=(GENERAL_FIVE[analysis?.band]||GENERAL_FIVE.unknown)*TIER_FACTOR[tier];
     five={low:f*0.5,mid:f,high:f*1.8};week={low:f/12,mid:f/7,high:f/4};
   }
   // Cost on the other tiers: learned medians where there are enough, otherwise scaled from this tier.
   const cmp=modelCompare(costs,category({signals:analysis?.signals||[]}));
   const learned=Object.fromEntries((cmp.rows||[]).map(r=>[r.tier,r]));
   const scale=t=>TIER_FACTOR[t]/TIER_FACTOR[tier];
   const perTier=TIERS.map(t=>t===tier?{tier:t,five:five.mid,week:week.mid,approx:!personal}:
     learned[t]&&personal&&!fit.scale?{tier:t,five:learned[t].five,week:learned[t].week,approx:false}:
     {tier:t,five:five.mid*scale(t),week:week.mid*scale(t),approx:true});
   const alarmFive=opts.alarms===false?null:(Number.isFinite(opts.fiveThreshold)?opts.fiveThreshold:20);
   const alarmWeek=opts.alarms===false?null:(Number.isFinite(opts.weekThreshold)?opts.weekThreshold:10);
   const judge=(f,w)=>{
     const after={five:latest.five-f,week:latest.week-w};
     const wontFit=f>=latest.five||w>=latest.week;
     // Only warn about the alarm when this task is what takes you below it.
     const crosses=alarmFive!=null&&latest.five>alarmFive&&after.five<alarmFive?'five':
       alarmWeek!=null&&latest.week>alarmWeek&&after.week<alarmWeek?'week':null;
     return {after,wontFit,crosses};
   };
   const now=judge(five.mid,week.mid);
   let suggest=null;
   if(now.wontFit||now.crosses){
     const lower=perTier.filter(p=>TIERS.indexOf(p.tier)<TIERS.indexOf(tier)).reverse(); // nearest lower first
     const ok=lower.find(p=>{const j=judge(p.five,p.week);return !j.wontFit&&!j.crosses;});
     const pick=ok||lower.at(-1)||null;
     if(pick){const j=judge(pick.five,pick.week);suggest={tier:pick.tier,five:pick.five,after:j.after,safe:!!ok,approx:pick.approx};}
   }
   return {status:'ok',basis:personal?'personal':'general',samples,needed:personal||fit.scale?0:Math.max(0,3-(fit.samples||0)),scale:fit.scale||0,times:fit.times||0,
     tier,five,week,after:now.after,wontFit:now.wontFit,crosses:now.crosses,alarm:{five:alarmFive,week:alarmWeek},
     left:{five:latest.five,week:latest.week},perTier,suggest,risky:!!(now.wontFit||now.crosses)};
 }

 // ---- v1.5 Weekly pace ----
 // Splits what is left of the weekly limit over the remaining days and compares
 // with what was actually used today and the recent average burn.
 function weeklyPace(readings,latest,resetWeekAt,now=Date.now()){
   if(!latest||!pct(latest.week)||!Number.isFinite(resetWeekAt)||resetWeekAt<=now)return {status:'no-data'};
   const weekStart=resetWeekAt-7*DAY;
   const midnight=new Date(now);midnight.setHours(0,0,0,0);
   const dayStart=Math.max(midnight.getTime(),weekStart);
   const rs=(Array.isArray(readings)?readings:[]).filter(r=>Number.isFinite(r.at)&&pct(r.week)&&r.at>=weekStart&&r.at<=now)
     .concat([latest]).sort((a,b)=>a.at-b.at);
   // Ignore anything before the last observed reset (a jump up of the remaining %).
   let from=0;for(let i=1;i<rs.length;i++)if(rs[i].week>rs[i-1].week+1.5)from=i;
   const cycle=rs.slice(from);
   const startToday=cycle.find(r=>r.at>=dayStart)||latest;
   const weekAtStart=Math.max(latest.week,startToday.week);
   const daysAtStart=Math.max(1,Math.ceil((resetWeekAt-dayStart)/DAY-1e-9));
   const allowance=weekAtStart/daysAtStart;
   const usedToday=Math.max(0,weekAtStart-latest.week);
   let drop=0;for(let i=1;i<cycle.length;i++)drop+=Math.max(0,cycle[i-1].week-cycle[i].week);
   const span=cycle.length>1?(cycle.at(-1).at-cycle[0].at):0;
   const base={daysLeft:(resetWeekAt-now)/DAY,allowance,usedToday,todayLeft:Math.max(0,allowance-usedToday),
     overToday:usedToday>allowance+0.5,resetAt:resetWeekAt,left:latest.week};
   if(span<12*3600000||drop<=0)return {...base,status:'learning'};
   const perDay=drop/(span/DAY);
   const runOutAt=now+latest.week/perDay*DAY;
   return {...base,status:runOutAt<resetWeekAt?'too-fast':'on-track',perDay,runOutAt};
 }
 return {normalizeEvents,currentTasks,intervals,backtest,buildModel,assessRisk,saveLimitPlan,checkpointPrompt,taskCosts,fitEstimate,category,modelTier,modelCompare,lighterSaving,USEFUL_SAVING,costPreview,TIERS,weeklyPace,TIER_LABEL};
});
