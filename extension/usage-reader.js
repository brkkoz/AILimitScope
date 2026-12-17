/* AI LimitScope v0.6: deliberately strict parsing of undocumented ChatGPT usage windows.
 * No network/token access here. Reset times are taken only from explicit API fields. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.ALSUsageReader=api;
})(typeof globalThis!=='undefined'?globalThis:null,()=>{
 'use strict';
 const validPct=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100;
 const WINDOW_SECONDS={five:18000,week:604800};
 function resetTime(window, now=Date.now()) {
   if(!window||typeof window!=='object')return null;
   // reset_at is documented only by community reverse engineering as epoch seconds.
   // Accept explicit ISO-8601 with a time zone, too. Never guess from window length.
   let absolute=null;
   if(typeof window.reset_at==='number'&&Number.isFinite(window.reset_at)) {
     absolute=window.reset_at>1e12?Math.round(window.reset_at):Math.round(window.reset_at*1000);
   } else if(typeof window.reset_at==='string'&&/^\d{4}-\d\d-\d\dT.+(?:Z|[+-]\d\d:\d\d)$/.test(window.reset_at)) {
     absolute=Date.parse(window.reset_at);
   }
   const relative=window.reset_after_seconds;
   let fromRelative=null;
   if(typeof relative==='number'&&Number.isFinite(relative)&&relative>=0&&relative<=8*86400)
     fromRelative=now+relative*1000;
   // Negative/stale or implausibly distant resets aren't displayed.
   const acceptable=t=>Number.isFinite(t)&&t>=now-30000&&t<=now+8*86400000;
   if(acceptable(absolute)) return absolute;
   if(acceptable(fromRelative)) return fromRelative;
   return null;
 }
 function parse(payload,now=Date.now()){
   if(!payload||typeof payload!=='object'||Array.isArray(payload))return null;
   const root=payload.rate_limit;
   if(!root||typeof root!=='object')return null;
   const out={five:null,week:null,resetFiveAt:null,resetWeekAt:null};
   for(const w of [root.primary_window,root.secondary_window]){
     if(!w||typeof w!=='object')continue;
     const key=Object.keys(WINDOW_SECONDS).find(k=>WINDOW_SECONDS[k]===w.limit_window_seconds);
     if(!key)continue;
     if(out[key]!==null||!validPct(w.used_percent))return null;
     out[key]=Math.round((100-w.used_percent)*100)/100;
     out[key==='five'?'resetFiveAt':'resetWeekAt']=resetTime(w,now);
   }
   if(out.five===null||out.week===null)return null; // No fake missing values.
   return out;
 }
 function matchingAccount(session,payload){
   const expected=session?.account?.id,actual=payload?.account_id;
   return !(typeof expected==='string'&&typeof actual==='string'&&expected!==actual);
 }
 return Object.freeze({parse,matchingAccount,resetTime});
});
