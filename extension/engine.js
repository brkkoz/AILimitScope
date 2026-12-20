/* AI LimitScope v0.6 — local, browser-independent, conservative analytics. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.AILimitScopeEngine=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 const isPct=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100;
 const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
 const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
 const MEDIAN=arr=>{const a=arr.slice().sort((x,y)=>x-y),m=a.length>>1;return a.length?(a.length%2?a[m]:(a[m-1]+a[m])/2):null};

 // Colors are per-limit; global task risk never recolors another limit's bar.
 function quotaBand(value){return !isPct(value)?'unknown':value<30?'critical':value<70?'warning':'normal';}
 function resetCountdown(resetAt,now=Date.now()){
   if(!Number.isFinite(resetAt)||resetAt<=0)return 'Reset unknown';
   const left=resetAt-now;
   if(left<-30000)return 'Reset pending';
   if(left<=0)return 'Reset due';
   const minutes=Math.ceil(left/60000);
   if(minutes<60)return `↻ ${minutes}m`;
   const hours=Math.floor(minutes/60), remainder=minutes%60;
   if(hours<24)return `↻ ${hours}h${remainder?' '+remainder+'m':''}`;
   const days=Math.floor(hours/24),hrs=hours%24;
   return `↻ ${days}d${hrs?' '+hrs+'h':''}`;
 }
 const WINDOWS={five:/(?:5[\s-]?(?:hour|hr)|five[\s-]?hour|5h)\s*(?:usage\s*)?(?:limit|remaining|allowance|balance)?/i,
                week:/(?:weekly|7[\s-]?day|7d)\s*(?:usage\s*)?(?:limit|remaining|allowance|balance)?/i};
 const PERCENT=/\b(100|\d{1,2})(?:[.,](\d+))?\s*%/g;
 const LEFT=/(?:%\s*(?:left|remaining|available)|(?:remaining|left|available)\s*:?\s*\d+(?:[.,]\d+)?\s*%)/i;
 const USED=/(?:%\s*(?:used|consumed)|(?:used|consumed|utilized)\s*:?\s*\d+(?:[.,]\d+)?\s*%|%\s*of\s*(?:the\s*)?limit\s*used)/i;
 function parsePercent(card){
   const txt=clean(card);let matches=[...txt.matchAll(PERCENT)];
   if(matches.length!==1)return null; // Ambiguity must not be silently resolved.
   const n=Number((matches[0][1]+(matches[0][2]?'.'+matches[0][2]:'')));
   if(!isPct(n))return null;
   const rest=txt.slice(Math.max(0,matches[0].index-38),matches[0].index+matches[0][0].length+50);
   if(LEFT.test(rest))return n;
   if(USED.test(rest))return 100-n;
   return null;
 }
 function parseVisibleUsageText(text){
   // For actual DOM reads, use extractUsageFromDocument. This pure helper is kept strict for tests.
   const lines=String(text||'').split(/[\r\n]+/).map(clean).filter(Boolean);
   const result={};
   for(const key of ['five','week']){
     for(let i=0;i<lines.length;i++){
       const s=lines[i];if(s.length>90||!WINDOWS[key].test(s))continue;
       if(/histor(?:y|ical)|previous|past|top chats|per.chat|period/i.test(s))continue;
       const other=key==='five'?WINDOWS.week:WINDOWS.five;
       let end=i+1;
       while(end<lines.length&&end<i+4&&!other.test(lines[end])&&!WINDOWS[key].test(lines[end]))end++;
       const block=lines.slice(i,end).join(' ');
       const val=parsePercent(block);
       if(val!==null){result[key]=val;break;}
     }
   }
   return result;
 }
 function extractUsageFromDocument(doc){
   const url=doc?.location?.pathname||'';
   if(!/\/settings\/usage(?:\/|$)/i.test(url))return {status:'not-usage-page'};
   const selected=Array.from(doc.querySelectorAll('[role="tab"][aria-selected="true"], [data-state="active"][role="tab"]'));
   if(selected.some(x=>/analytics|history/i.test(clean(x.textContent))))return {status:'analytics-not-live'};
   const result={};
   const candidates=Array.from(doc.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"],label,dt,span,p,div'));
   for(const key of ['five','week']){
     let best=null;
     for(const node of candidates){
       const title=clean(node.innerText||node.textContent);
       if(title.length>75||!WINDOWS[key].test(title))continue;
       if(/histor(?:y|ical)|previous|past|period|top chats|limit reset/i.test(title))continue;
       // Find one small visually grouped card. Never examine a whole page for a percentage.
       let parent=node;
       for(let depth=0;depth<3;depth++){
         parent=parent.parentElement;if(!parent)break;
         const text=clean(parent.innerText||parent.textContent);
         if(text.length>260)break;
         const other=key==='five'?WINDOWS.week:WINDOWS.five;
         if(other.test(text))continue;
         if(/histor(?:y|ical)|top chats|usage history|plan usage history/i.test(text))continue;
         const val=parsePercent(text);
         if(val!==null){
           const confidence=text.length<125?'high':'medium';
           best={value:val,confidence,context:text.slice(0,95)};break;
         }
       }
       if(best)break;
     }
     if(best)result[key]=best;
   }
   if(!result.five&&!result.week)return {status:'no-unambiguous-visible-limits'};
   return {status:'found',five:result.five||null,week:result.week||null};
 }
 function analyzePrompt(value){
   const s=clean(value);
   if(!s)return {band:'unknown',score:0,signals:[],suggestions:[]};
   let score=s.length>1800?2:s.length>400?1:0;
   const signals=[];
   const mark=(label,points)=>{if(!signals.includes(label)){signals.push(label);score+=points;}};
   // Code, Docker *images*, and deployment instructions must not be mistaken
   // for image-generation tasks. Text is examined locally and never saved.
   const devops=/(?:docker(?:file)?|kubernetes|kubectl|helm|terraform|ci[\/ -]?cd|github actions|compose(?:\.ya?ml)?|nginx|postgres|containers?|ghcr|docker image|image pull|image push|image tag|registry|devops|\.ya?ml\b|deployment|pipeline)/i.test(s);
   const coding=/(?:\b(?:code|programming|bug|debug|javascript|typescript|python|npm|source code|repository|unit tests?|scripts?|backend|frontend)\b|kodla|yazılım|hata ayıkla)/i.test(s);
   const troubleshooting=/(?:\b(?:fix|error|failure|troubleshoot|broken|not working)\b|hatayı|düzelt|çözümle|çalışmıyor)/i.test(s);
   if(devops)mark('devops',2);
   if(coding)mark('coding',1);
   if(troubleshooting)mark('troubleshooting',1);
   if(/\b(research|compare|benchmark|analy[sz]e|investigate)\b|araştır|karşılaştır|incele/i.test(s))mark('research',1);
   const explicitlyVisual=/(?:\b(?:create|generate|design|edit|render|draw|produce)\s+(?:a\s+|the\s+|new\s+|\d+\s+)?(?:images?|photos?|pictures?|videos?|illustrations?|mockups?)\b|(?:görsel|görseller|fotoğraf|videolar?|mockup)[\p{L}\s]{0,40}(?:oluştur|hazırla|tasarla|üret|düzenle)|(?:oluştur|hazırla|tasarla|üret)[\p{L}\s]{0,40}(?:görsel|fotoğraf|video|mockup))/iu.test(s);
   const broadMedia=/(?:\b(?:images?|pictures?|mockups?|visuals?|videos?|renders?|photos?)\b|görsel|fotoğraf|tasarım)/i.test(s);
   if(explicitlyVisual||(broadMedia&&!devops&&!coding))mark('media',2);
   if(/(?:etsy|shopify|printify|woocommerce|ecommerce|pazaryeri)/i.test(s))mark('external platforms',2);
   if(/(?:\b(?:publish|upload|delete|send|schedule|deploy)\b|yayınla|yükle|sil|gönder)/i.test(s))mark('external actions',2);
   if(/(?:\b(?:all|every|each|bulk)\b|tüm|hepsi|her biri|toplu)/i.test(s))mark('batch work',1);
   if(/(?:\b(?:test|validate|verify)\b|doğrula|kontrol et)/i.test(s))mark('verification',1);
   if(/(?:\b(?:pdf|spreadsheet|report|slide|document)\b|dosya|rapor)/i.test(s))mark('document creation',1);
   const scale=promptScale(s);
   if(scale>=10)mark('large batch',2);
   if(scale>=100)score+=4; // hundreds of outputs: a big job whatever the wording
   const band=score>=6?'high':score>=2?'uncertain':'low';
   const suggestions=[];
   if(score>=2)suggestions.push('Break the request into small, verifiable milestones.');
   if(signals.includes('media'))suggestions.push('Separate media creation from external publishing.');
   if(signals.includes('external actions'))suggestions.push('Verify completed external actions before retrying.');
   if(!suggestions.length)suggestions.push('Usage impact cannot be inferred from prompt length alone.');
   return {band,score,signals,suggestions,scale};
 }
 // v1.8.2: how many outputs the prompt asks for. A number (1000, 1.000, 1,000, "bin") followed within
 // a few words by something that is produced: "1000 tane hayvan görseli", "500 products", "20 sayfa".
 const SCALE_NOUN=/^(?:items?|products?|listings?|images?|pictures?|photos?|visuals?|illustrations?|icons?|logos?|videos?|clips?|posts?|pages?|articles?|blogs?|emails?|descriptions?|titles?|slides?|files?|rows?|records?|questions?|stories|story|designs?|mockups?|ürün\p{L}*|görsel\p{L}*|resim\p{L}*|fotoğraf\p{L}*|foto\p{L}*|çizim\p{L}*|ikon\p{L}*|logo\p{L}*|video\p{L}*|gönderi\p{L}*|paylaşım\p{L}*|post\p{L}*|sayfa\p{L}*|makale\p{L}*|yazı\p{L}*|metin\p{L}*|açıklama\p{L}*|başlık\p{L}*|slayt\p{L}*|dosya\p{L}*|satır\p{L}*|kayıt\p{L}*|soru\p{L}*|hikaye\p{L}*|hikâye\p{L}*|tasarım\p{L}*|ilan\p{L}*|adet|tane)$/iu;
 function promptScale(s){
   const words=String(s).toLowerCase().replace(/(\d)[.,](\d{3})\b/g,'$1$2').replace(/\bbin\b/g,'1000').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
   let best=0;
   words.forEach((w,i)=>{
     if(!/^\d{1,6}$/.test(w))return;
     let n=Number(w);if(words[i+1]==='bin'||words[i+1]==='thousand'){n*=1000;}
     if(n<2||n>100000||(n>=1900&&n<=2100&&!/^(tane|adet)$/.test(words[i+1]||'')))return; // years are not quantities
     if(words.slice(i+1,i+5).some(x=>SCALE_NOUN.test(x)))best=Math.max(best,n);
   });
   return best;
 }
 function normalizeReadings(readings){
   return (Array.isArray(readings)?readings:[]).filter(s=>Number.isFinite(s.at)&&isPct(s.five)&&isPct(s.week)&&['visible-usage','authenticated-session'].includes(s.source))
      .sort((a,b)=>a.at-b.at).slice(-360);
 }
 function calculateRate(readings,key,now=Date.now()){
   const list=normalizeReadings(readings);
   if(list.length<3)return {status:'insufficient',samples:list.length};
   let resetAt=0;
   for(let i=1;i<list.length;i++)if(list[i][key]>list[i-1][key]+1.5)resetAt=i;
   const latest=list.at(-1);
   if(now-latest.at>6*60000)return {status:'stale',samples:list.length};
   const eligible=list.slice(resetAt).filter(s=>s.at>=latest.at-40*60000);
   if(eligible.length<3)return {status:'insufficient',samples:eligible.length};
   const minutes=(latest.at-eligible[0].at)/60000;
   if(minutes<5)return {status:'insufficient',samples:eligible.length};
   const intervals=[];let declines=0;
   for(let i=1;i<eligible.length;i++){
     const duration=(eligible[i].at-eligible[i-1].at)/60000;
     if(duration<1)continue;
     const change=eligible[i-1][key]-eligible[i][key];
     if(change>0.3)declines++;
     intervals.push({rate:Math.max(0,change)/duration,at:eligible[i].at});
   }
   if(declines<2)return {status:'insufficient',samples:eligible.length};
   // If the most recent window stopped consuming, don't keep extrapolating past work.
   let recentStart=eligible.length-1;
   while(recentStart>0&&latest.at-eligible[recentStart].at<4*60000)recentStart--;
   if(latest.at-eligible[recentStart].at>=3*60000 &&
      eligible[recentStart][key]-latest[key]<0.3)
     return {status:'paused',samples:eligible.length};
   const positive=intervals.filter(x=>x.rate>0.01).map(x=>x.rate);
   if(positive.length<2)return {status:'insufficient',samples:eligible.length};
   const baseline=MEDIAN(positive);
   const capped=intervals.map(x=>({...x,rate:clamp(x.rate,0,baseline*3)}));
   const totalWeight=capped.reduce((sum,x)=>sum+Math.exp(-(latest.at-x.at)/(18*60000)),0);
   const weighted=capped.reduce((sum,x)=>sum+x.rate*Math.exp(-(latest.at-x.at)/(18*60000)),0)/totalWeight;
   const overall=Math.max(0,eligible[0][key]-latest[key])/minutes;
   const rate=overall*0.35+weighted*0.4+baseline*0.25;
   const quality=eligible.length>=8&&minutes>=18?'moderate':'low';
   const etaMinutes=rate>0?latest[key]/rate:null;
   // These are indicative sensitivity bands, NOT statistical confidence intervals.
   const spread=quality==='moderate'?0.35:0.7;
   return {status:'estimated',rate,minutes,remaining:latest[key],etaMinutes,
     etaLow:etaMinutes/(1+spread),etaHigh:etaMinutes/(1-spread/2),
     samples:eligible.length,quality,resetDetected:resetAt>0};
 }
 function evaluate(readings,activity,now=Date.now()){
   const list=normalizeReadings(readings),latest=list.at(-1)||null;
   const available=!!latest&&now-latest.at<=15*60000;
   const five=calculateRate(list,'five',now),week=calculateRate(list,'week',now);
   const observing=!!activity&&['responding','recent-send'].includes(activity.status)&&now-activity.at<=3*60000;
   const estimated=[five,week].filter(x=>x.status==='estimated'&&x.etaMinutes!==null);
   const limiting=estimated.sort((a,b)=>a.etaMinutes-b.etaMinutes)[0]||null;
   let band='unknown',reason='No fresh, confirmed usage reading.';
   if(available){
     band='normal';reason='No usage risk detected from available measurements.';
     const min=Math.min(latest.five,latest.week);
     if(min<=10){band='critical';reason='Very little usage capacity remains.';}
     else if(min<=25){band='warning';reason='Remaining usage capacity is low.';}
     if(observing&&limiting){
       if(limiting.etaMinutes<=20){band='critical';reason='Recent burn rate suggests the limit may be reached soon. Task completion is unknown.';}
       else if(limiting.etaMinutes<=45&&band!=='critical'){
         band='warning';reason='Recent burn rate indicates increased limit risk. Task completion is unknown.';
       }
     }
   }
   return {latest,available,five,week,limiting,band,reason,observing,updatedAt:latest?.at||null};
 }
 function continuationPrompt(meta,lastAssistantExcerpt=''){
   const categories=Array.isArray(meta?.signals)&&meta.signals.length?meta.signals.join(', '):'not classified';
   const excerpt=clean(lastAssistantExcerpt).slice(0,1800);
   return ['Continue the work from the previous ChatGPT conversation without repeating completed actions.',
     'Before acting, identify which steps are (1) verified complete, (2) uncertain, and (3) still pending.',
     'Never assume that any external publication, purchase, deletion, or message was completed without verification.',
     `Original task category signals: ${categories}.`,
     excerpt?`Last visible assistant response (unverified excerpt):\n${excerpt}`:'No verifiable progress snapshot was available.',
     'Ask only for missing context that is essential, then continue with the next safe pending step.'
   ].join('\n\n');
 }
 return {isPct,quotaBand,resetCountdown,parseVisibleUsageText,extractUsageFromDocument,analyzePrompt,promptScale,normalizeReadings,calculateRate,evaluate,continuationPrompt};
});
