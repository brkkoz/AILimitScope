/* AI LimitScope v1.1 — on-demand, local and evidence-labelled task planning.
 * This is a deterministic extractive assistant, NOT a language model or
 * a connection to hidden Work execution state. No network calls. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object' && module.exports)module.exports=api;
 if(root)root.AILimitScopeContextPlanner=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 const CUT=(s,n)=>{const text=String(s||'').trim();return text.length>n?text.slice(0,n-1).trimEnd()+'…':text;};
 const compact=s=>String(s||'').replace(/\s+/g,' ').trim();
 const uniq=(items,max)=>[...new Set(items.filter(Boolean))].slice(0,max);
 const shortAck=/^(?:ok(?:ay)?|yes|yep|sure|done|thanks|continue|go ahead|next|tamam|evet|devam|olur|anladım|başla|başlayalım|okey|👍|✅)[.!\s]*$/i;
 const lineRe=/^(?:[-•*]\s+|\d+[.)]\s+|(?:task|goal|objective|requirement|deliverable|step|todo|next|acceptance|constraint|hedef|görev|adım|gereksinim|yapılacak|kriter)\s*[:\-])/i;
 const restriction=/\b(?:must|need(?:s)? to|should|only|never|without|do not|don't|cannot|required|ensure|before|after|mustn't|no\s+more|önce|sonra|mutlaka|gerek|istiyorum|istemiyorum|olmadan|sadece|asla|yapma|yapılmasın|doğrula|kontrol|onay|şart|gerekiyor|bekle)\b/i;
 const claim=/\b(?:completed|finished|done|created|built|saved|generated|passed|verified|successful(?:ly)?|deployed|published|uploaded|implemented|merged|installed|updated|tamamlandı|tamamladım|oluşturuldu|oluşturdum|hazırlandı|başarılı|kaydedildi|yüklendi|yayınlandı|kuruldu|çalışıyor)\b/i;
 const negation=/(?:\b(?:not|never|cannot|can't|didn't|failed|unfinished|pending|if|when|should|will|would|may|could)\b|henüz|değil|başarısız|çalışmıyor|olmadı)/i;
 const userStatus=/\b(?:I (?:have |already )?(?:finished|created|saved|deployed|published|tested|verified|installed)|it works|I checked|I confirmed|tamamladım|yaptım|çalışıyor|kaydettim|yükledim|doğruladım|bitti)\b/i;
 const timestamp=t=>new Date(t||Date.now()).toISOString().replace('T',' ').slice(0,16)+' UTC';
 function cleanMessages(raw){
   return (Array.isArray(raw)?raw:[]).filter(m=>m&&['user','assistant'].includes(m.role))
     .map(m=>({role:m.role,text:String(m.text||'').replace(/\r/g,'').replace(/\n{4,}/g,'\n\n').trim().slice(0,5500)}))
     .filter(m=>m.text).slice(-22);
 }
 function splitLines(text){
   return String(text||'').split(/\n+/).map(compact).filter(x=>x.length>9&&x.length<410);
 }
 function categoryOf(text,signals=[]){
   const s=String(text||'');
   // Docker images are NOT image-production tasks.
   if(/\b(?:docker|dockerfile|compose\.ya?ml|docker.compose|kubernetes|kubectl|terraform|helm|ghcr\.io|nginx|prometheus|postgres|devops|ci\/cd|github actions|deployment|registry)\b/i.test(s)||signals.includes('devops'))return 'devops';
   if(/\b(?:etsy|printify|shopify|listing|product draft|mağaza|ürün ilan)\b/i.test(s)||signals.includes('external platforms'))return 'ecommerce';
   if(/\b(?:code|javascript|typescript|python|flask|react|node\.js|bug|repository|commit|pull request|function|unit test|kod|yazılım)\b/i.test(s)||signals.includes('coding'))return 'coding';
   if(/\b(?:research|analy[sz]e|competitor|market|report|araştır|analiz|pazar|karşılaştır)\b/i.test(s)||signals.includes('research'))return 'research';
   if(/\b(?:image generation|illustration|mockups?|photo edit|görsel oluştur|fotoğraf hazırla|render)\b/i.test(s)||signals.includes('media'))return 'media';
   if(/\b(?:email|campaign|mailchimp|brevo|e-posta)\b/i.test(s))return 'outreach';
   return 'general';
 }
 function taskData(raw){
   const messages=cleanMessages(raw?.messages),users=messages.filter(x=>x.role==='user');
   const substantive=users.filter(x=>compact(x.text).length>=20&&!shortAck.test(compact(x.text)));
   // A virtualized/very long chat may expose only the assistant's latest reply
   // and short follow-ups such as “continue”. Provide a PARTIAL, clearly
   // unverified result instead of silently claiming the task was captured.
   const assistantFallback=messages.filter(m=>m.role==='assistant'&&compact(m.text).length>=70).at(-1);
   const partialContext=!substantive.length;
   if(partialContext&&!assistantFallback){
     const diag=raw?.diagnostic||{};
     const counts=`${diag.userMessages??users.length} user / ${diag.assistantMessages??messages.filter(m=>m.role==='assistant').length} assistant messages`;
     const hint=!raw?'The ChatGPT tab did not answer. ':
       diag.conversationUrl===false&&!messages.length?'The ChatGPT tab is not showing a conversation (no /c/… address). ':'';
     return {ok:false,reason:`${hint}Could not recover the task instructions (${counts}; ${diag.strategy||'unknown page structure'}). Open the task conversation in ChatGPT, scroll to the relevant task messages, then retry. A running Work task does not expose its hidden progress.`};
   }
   // A later status update (e.g. 'I verified the tag') is not the task goal.
   const requestMessages=substantive.filter(x=>!(userStatus.test(x.text)&&!restriction.test(x.text)));
   const current=partialContext?assistantFallback:(requestMessages.at(-1)||substantive.at(-1));
   const recent=messages.slice(-12),assistant=recent.filter(x=>x.role==='assistant');
   const summaryLines=splitLines(current.text);
   const candidate=summaryLines.find(s=>s.length>=35 && !/^(?:great|done|tamam|hello|sure|here is|let's)/i.test(s))||summaryLines[0]||compact(current.text);
   const goal=partialContext?`Possible task from assistant reply (UNVERIFIED): ${CUT(candidate,205)}`:
     CUT(summaryLines[0]||compact(current.text),270);
   const otherUser=partialContext?[]:substantive.slice(-5,-1);
   const embeddedConstraints=partialContext?[]:[...current.text.matchAll(/\b(?:without|never|don't|do not|must|only|sadece|asla|onay olmadan|yapmadan)\b[^.!?\n]{4,150}/gi)].map(m=>compact(m[0]));
   const constraints=uniq([...embeddedConstraints,...(partialContext?[]:splitLines(current.text).filter(l=>lineRe.test(l)||restriction.test(l))),
     ...otherUser.flatMap(m=>splitLines(m.text).filter(l=>restriction.test(l)||lineRe.test(l)))].map(l=>CUT(l,215)),5)
     .filter(l=>l!==goal);
   const claimed=[];
   for(const msg of recent){
     if(msg.role!=='assistant'&&msg.role!=='user')continue;
     for(const line of splitLines(msg.text)){
       if(claim.test(line)&&!negation.test(line)&& (msg.role==='assistant'||userStatus.test(line))){
         claimed.push({by:msg.role,label:msg.role==='user'?'User-reported — not independently checked':'Assistant-reported — not independently checked',text:CUT(line,195)});
       }
     }
   }
   const status=uniq(claimed.reverse().map(x=>`${x.label}: ${x.text}`),4);
   const allRecent=recent.map(x=>x.text).join('\n');
   const ids=[];
   const identifierPatterns=[
      /\b(?:ghcr\.io|docker\.io|quay\.io)\/[a-z\d_./-]+(?::[\w.-]+)?/gi,
      /\b[\w.-]+\.(?:ya?ml|json|py|js|ts|tsx|jsx|md|pdf|sh|tf|conf)\b/gi,
      /\b(?:https?:\/\/)[^\s<>"']+/gi,
      /\b(?:[\w.-]+)\/(?:[\w.-]+)\/(?:[\w.-]+)(?:\:[\w.-]+)?\b/g
   ];
   for(const pat of identifierPatterns){for(const m of allRecent.matchAll(pat)){
     let val=m[0].replace(/[),.;]+$/,'');
     if(/^https?:\/\//i.test(val))val=val.split(/[?#]/)[0]; // No auth query parameters in saved references.
     if(/(?:token|secret|password|api.key|session|bearer)/i.test(val))continue;
     if(val.length>7&&val.length<160&&ids.length<16)ids.push(val);
   }}
   const references=uniq(ids,6);
   const signals=Array.isArray(raw?.activity?.signals)?raw.activity.signals:[];
   const category=categoryOf(`${current.text}\n${allRecent.slice(-2400)}`,signals);
   return {ok:true,messages,current,goal,category,constraints,status,references,
      partialContext,assistantExcerpt:CUT(compact(assistant.at(-1)?.text||''),1000),
      userExcerpt:partialContext?'Original user request not accessible from this page.':CUT(compact(current.text),1100),
      conversation:String(raw.conversation||'').slice(0,175),observedMessages:messages.length};
 }
 function capacity(usage,now=Date.now()){
   const latest=usage?.latest||null,at=latest?.at;
   if(!Number.isFinite(at)||now-at>15*60000||at>now+30000 ||
      !['five','week'].every(k=>typeof latest[k]==='number'&&latest[k]>=0&&latest[k]<=100))
      return {status:'unavailable',message:'No fresh, verified remaining-limit reading. Do not estimate remaining capacity.'};
   const five=Number(latest.five),week=Number(latest.week);
   const lower=five<=week?'five':'week',min=Math.min(five,week);
   const key=lower==='five'?'5-hour':'weekly';
   let advice=min<=10?'Critical remaining capacity. Prepare a checkpoint before another expensive step.':
     min<=25?'Low remaining capacity. Prefer the next small, verifiable step or wait for the known reset.':
     min<=50?'Moderate remaining capacity. Avoid starting a large unverified batch without a checkpoint.':
     'No low-balance threshold reached; this does not guarantee task completion.';
   const resetKey=lower==='five'?'resetFiveAt':'resetWeekAt';const reset=usage?.reader?.[resetKey];
   let resetText='Unknown';
   if(Number.isFinite(reset)&&usage?.reader?.lastSuccessAt>=at-120000&&reset>now&&reset<now+8*86400000){
      const minutes=Math.ceil((reset-now)/60000);resetText=minutes<60?`${minutes}m`:
        minutes<1440?`${Math.floor(minutes/60)}h ${minutes%60}m`:`${Math.floor(minutes/1440)}d ${Math.floor((minutes%1440)/60)}h`;
   }
   const learning=usage?.learning?.[lower];
   const quality=learning?.reliability||'insufficient';
   const rate=learning&&Number.isFinite(learning.smoothedRate)&&!learning.stale&&!learning.paused?
     `${learning.smoothedRate.toFixed(2)} percentage points/min (account-level, ${quality} reliability)`:'Not reliable enough to show';
   const eta=quality==='moderate'&&Number.isFinite(learning?.etaMinutes)&&!learning.stale&&!learning.paused?
     `~${Math.round(learning.etaMinutes)} minutes if observed account usage continues`:'Not available — no calibrated depletion forecast';
   return {status:'fresh',five,week,ageMinutes:Math.floor((now-at)/60000),lower,key,min,
     resetText,rate,eta,advice,message:`5-hour: ${five}% left; weekly: ${week}% left; limiting window: ${key}; reset: ${resetText}; last synced ${Math.floor((now-at)/60000)}m ago.`};
 }
 function steps(task){
   const ref=task.references;
   const refText=ref.length?` (${ref.slice(0,2).join(', ')})`:'';
   switch(task.category){
     case 'devops':return [
        `Confirm the exact requested image/configuration and current target state${refText}; record the actual tag or digest before changing anything.`,
        'Inspect the relevant deployment or container status and run a read-only health check; capture its output as evidence.',
        'Compare verified results with the requested outcome; only then decide whether a change or redeployment is necessary (seek approval for external changes).'];
     case 'ecommerce':return [
        `Check existing product/listing IDs and draft statuses${refText} before creating or publishing anything again.`,
        'Complete one outstanding product or asset and verify its title, images, price and destination.',
        'Review the result in the store/Printify before repeating the next item or any public action.'];
     case 'coding':return [
        `Identify the specific changed files and intended behavior${refText}.`,
        'Run the most focused applicable check or test and record the actual failure/pass output.',
        'Review changes against requirements; apply further changes only where evidence shows a gap.'];
     case 'research':return [
        'Identify the outstanding research question and the evidence required for a reliable answer.',
        'Validate the next important claim with a primary source and retain its reference.',
        'Add the verified finding to the requested deliverable and check coverage of the original scope.'];
     case 'media':return [
        'Identify the next unfinished asset and its exact visual requirements from the original request.',
        'Create or revise one asset, then visually compare its details against the source requirements.',
        'Get approval before publishing, overwriting or running a large batch.'];
     case 'outreach':return [
        'Review campaign recipients, current send state and approval requirements before any sending.',
        'Verify one concrete deliverable (draft, link, segment or metrics) with actual evidence.',
        'Do not resend messages or launch a campaign without explicitly confirming the previous send status.'];
     default:return [
        `Confirm which part of “${CUT(task.goal,125)}” has been completed using the visible output or target system.`,
        'Finish the smallest outstanding requirement and verify its result against the original request.',
        'Record remaining work and any external actions requiring explicit approval before continuing.'];
   }
 }
 function analyze(raw,usage,now=Date.now()){
   const t=taskData(raw);if(!t.ok)return t;
   const budget=capacity(usage,now);
   const next=steps(t);
   const issues=[];
   if(t.partialContext)issues.push('PARTIAL CONTEXT: the original user request was not accessible. This goal is inferred from assistant text, not verified against user requirements. Review the task instructions before acting.');
   if(!t.status.length)issues.push('No confirmed completed steps were visible. Do not infer success from an assistant response.');
   else issues.push('Reported completion is not independent proof; verify relevant files, tests or target-system state.');
   if(!t.messages.some(m=>m.role==='assistant'))issues.push('No visible assistant output was available.');
   issues.push('Hidden Work operations, tool state, concurrent sessions and per-task quota cost are not accessible.');
   return {...t,budget,next,issues};
 }
 function saveLimitPlan(raw,usage,now=Date.now()){
   const t=analyze(raw,usage,now);if(!t.ok)return t;
   const text=[
     'AI LimitScope · Contextual Save Limit Plan',
     `Created ${timestamp(now)} · Local analysis of ${t.observedMessages} visible chat messages`,
     '', t.partialContext?'INFERRED TASK — PARTIAL CONTEXT':'CURRENT TASK',t.goal,
     '', 'RECOVERED REQUIREMENTS',...(t.constraints.length?t.constraints.map(s=>`• ${s}`):['• Original user requirements unavailable; confirm task instructions before changing scope.']),
     '', 'OBSERVED PROGRESS — NOT INDEPENDENTLY VERIFIED',...(t.status.length?t.status.map(s=>`• ${s}`):['• No confirmed completed milestones could be extracted.']),
     '', 'CAPACITY & DECISION',t.budget.message,`Burn rate: ${t.budget.rate||'Unverified'}`,
       `Depletion outlook: ${t.budget.eta||'Unverified'}`,t.budget.advice||'No trusted quota reading.',
     '', 'NEXT VERIFIABLE STEPS',...t.next.map((s,i)=>`${i+1}. ${s}`),
     '', 'UNCERTAINTIES / LIMITS',...t.issues.map(s=>`• ${s}`),
     '', 'OPTIONAL SETTINGS',
       'For a future step, consider a lower-cost model or reasoning effort only when task quality is adequate and the interface supports it. Do not assume a running Work task can be switched.',
       'This plan does not change model settings, stop a task, or guarantee quota savings.'
   ].join('\n');
   return {...t,text};
 }
 function checkpoint(raw,usage,now=Date.now()){
   const t=analyze(raw,usage,now);if(!t.ok)return t;
   const text=[
     'AI LimitScope · Task-Specific Continuation Checkpoint',
     `Saved ${timestamp(now)} · On-device user-initiated snapshot`,
     t.conversation?`Conversation: ${t.conversation}`:'Conversation address unavailable',
     '', t.partialContext?'INFERRED GOAL — ORIGINAL REQUEST UNAVAILABLE':'ORIGINAL VISIBLE GOAL',t.goal,
     '', 'REQUIREMENTS AND CONSTRAINTS',...(t.constraints.length?t.constraints.map(s=>`• ${s}`):['• Older requirements may not be in the visible conversation. Confirm before proceeding.']),
     '', 'INDEPENDENTLY VERIFIED COMPLETE',
       '• None. The extension did not inspect external systems, files, deployments, orders or hidden Work tools.',
     '', 'REPORTED AS DONE — VERIFY BEFORE RELYING ON',...(t.status.length?t.status.map(s=>`• ${s}`):['• No specific completion claim recovered.']),
     '', 'UNCERTAIN / NEEDS VERIFICATION',...t.issues.map(s=>`• ${s}`),
     '', 'PENDING / SAFEST NEXT STEPS',...t.next.map((s,i)=>`${i+1}. ${s}`),
     '', 'VISIBLE REFERENCES',...(t.references.length?t.references.map(x=>`• ${x}`):['• No file paths, URLs or artifact identifiers recovered.']),
     '', 'LAST VISIBLE REQUEST (EXCERPT)',t.userExcerpt,
     '', 'LAST VISIBLE ASSISTANT OUTPUT (UNVERIFIED EXCERPT)',t.assistantExcerpt||'Not available.',
     '', 'CONTINUATION INSTRUCTION',
       `Continue the visible task: ${t.goal}`,
       'Preserve the listed requirements. First inspect any prior reported results and target state; do not repeat publishing, sending, deleting, deploying or payment actions without checking what already happened and obtaining any necessary approval. Resume from the first unverified pending step. Do not assume access to hidden Work state or claim a task completion percentage.',
     '', 'CAPACITY WHEN SAVED',t.budget.message
   ].join('\n');
   return {...t,text};
 }
 return {cleanMessages,taskData,capacity,analyze,saveLimitPlan,checkpoint};
});
