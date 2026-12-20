/* AI LimitScope v1.2.0: conservative, on-demand, DOM-only conversation capture.
 * Never reads the sidebar or fetches private conversation APIs.
 * Supports several ChatGPT markup generations:
 *  - [data-message-author-role="user|assistant"] message nodes
 *  - article[data-turn="user|assistant"] / [data-testid^="conversation-turn"] wrappers
 *  - new app shell: [data-user-message-bubble] / [data-chatgpt-assistant-response] [data-response-body]
 *  - screen-reader headings ("You said:", "ChatGPT said:", Turkish equivalents) */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.AILimitScopeConversationExtract=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 const SR_USER=/^(?:you said|you wrote|şunu dedin|siz dediniz|sen dedin|dediğiniz)\s*:?\s*/i;
 const SR_ASSISTANT=/^(?:chatgpt said|chatgpt şunu dedi|chatgpt dedi|assistant said)\s*:?\s*/i;
 const UI_NOISE=/^(?:copy|edit|share|retry|regenerate|read aloud|good response|bad response|kopyala|düzenle|paylaş|yeniden oluştur)$/i;
 const textOf=el=>String(el?.innerText||el?.textContent||'').trim();
 function cleanText(value){
   const lines=String(value||'').replace(/\r/g,'').split('\n');
   while(lines.length&&(!lines[0].trim()||SR_USER.test(lines[0].trim())&&lines[0].trim().replace(SR_USER,'')===''||
     SR_ASSISTANT.test(lines[0].trim())&&lines[0].trim().replace(SR_ASSISTANT,'')===''))lines.shift();
   let text=lines.filter(l=>!UI_NOISE.test(l.trim())).join('\n').trim();
   text=text.replace(SR_USER,'').replace(SR_ASSISTANT,'').trim();
   return text;
 }
 const shortAck=/^(?:ok(?:ay)?|evet|tamam|devam(?: et)?|continue|next|yes|thanks|done|anladım)[.!\s]*$/i;
 function roleFromHeading(el){
   const heads=el.querySelectorAll?.('h1,h2,h3,h4,h5,h6,.sr-only')||[];
   for(const h of heads){
     const t=textOf(h);
     if(SR_USER.test(t))return 'user';
     if(SR_ASSISTANT.test(t))return 'assistant';
   }
   return null;
 }
 // v1.8.1: the new ChatGPT shell keeps more than one <main> (a hidden swipe-back page that is
 // empty and still loading, plus the visible conversation). Use the one with the most visible text.
 function mainArea(doc){
   const list=[...(doc.querySelectorAll?.('main,[role="main"]')||[])];
   if(!list.length)return doc;
   const size=el=>{try{return String(el.innerText??el.textContent??'').length;}catch(_){return 0;}};
   return list.reduce((best,el)=>size(el)>size(best)?el:best,list[0]);
 }
 function extract(doc,conversation='',activity=null){
   const area=mainArea(doc);
   const candidates=[];
   function add(el,role,method){
     if(!['user','assistant'].includes(role)||!el)return;
     // Never capture navigation/sidebar text even if a selector matches inside it.
     if(el.closest?.('nav,aside,[data-testid="sidebar"],#stage-slideover-sidebar'))return;
     const value=cleanText(textOf(el)).slice(0,6200);
     if(value.length<2)return;
     candidates.push({el,role,text:value,method});
   }
   for(const el of area.querySelectorAll('[data-message-author-role]')){
     add(el,el.getAttribute('data-message-author-role'),'role-attribute');
   }
   for(const turn of area.querySelectorAll('[data-testid^="conversation-turn"],article[data-turn-id],article[data-turn],section[data-turn],[data-turn="user"],[data-turn="assistant"]')){
     const roleEl=turn.querySelector('[data-message-author-role]');
     const userEl=turn.querySelector('[data-testid="user-message"],[data-testid^="user-message-"]');
     const assistantEl=turn.querySelector('[data-testid="assistant-message"],[data-testid^="assistant-message-"],.markdown');
     const turnAttr=turn.getAttribute('data-turn');
     const role=roleEl?.getAttribute('data-message-author-role')||
       (['user','assistant'].includes(turnAttr)?turnAttr:null)||
       (userEl&&!assistantEl?'user':assistantEl&&!userEl?'assistant':null)||roleFromHeading(turn);
     add(roleEl||(role==='user'?userEl:assistantEl)||turn,role,'turn-wrapper');
   }
   for(const [role,selector] of [
     ['user','[data-testid="user-message"],[data-testid^="user-message-"]'],
     ['assistant','[data-testid="assistant-message"],[data-testid^="assistant-message-"]']
   ]) for(const el of area.querySelectorAll(selector))add(el,role,'test-id');
   // v1.8.1 new ChatGPT shell (one screen for chat and Work): user bubbles and the reply body.
   for(const [role,selector] of [
     ['user','[data-user-message-bubble]'],
     ['assistant','[data-chatgpt-assistant-response] [data-response-body],[data-turn-response] [data-response-body],[data-final-response] [data-response-body]']
   ]) for(const el of area.querySelectorAll(selector))add(el,role,'app-shell');
   // Keep the innermost node when wrappers of the same role nest each other.
   const inner=candidates.filter(c=>!candidates.some(o=>o!==c&&o.role===c.role&&o.el!==c.el&&c.el.contains?.(o.el)));
   inner.sort((a,b)=>{
     if(a.el===b.el)return 0;
     const order=a.el.compareDocumentPosition?.(b.el)||0;
     return order&4?-1:order&2?1:0;
   });
   const seenEl=new Set(),seenText=new Set(),ordered=[];
   for(const c of inner){
     if(seenEl.has(c.el))continue;seenEl.add(c.el);
     const key=c.role+'\0'+c.text.replace(/\s+/g,' ').slice(0,1800);
     // Consecutive duplicates come from several selectors matching the same message.
     if(seenText.has(key)&&ordered.at(-1)?.key===key)continue;
     seenText.add(key);ordered.push({role:c.role,text:c.text,method:c.method,key});
   }
   for(let i=ordered.length-1;i>0;i--)if(ordered[i].key===ordered[i-1].key)ordered.splice(i,1);
   let selected=ordered.slice(-32);
   if(!selected.some(m=>m.role==='user'&&m.text.length>=20&&!shortAck.test(m.text))){
     const earlier=ordered.find(m=>m.role==='user'&&m.text.length>=20&&!shortAck.test(m.text));
     if(earlier&&!selected.includes(earlier))selected=[earlier,...selected];
   }
   let remaining=44000;
   const messages=[];
   for(const msg of selected.slice().reverse()){
     if(remaining<=0)break;
     const text=msg.text.slice(0,Math.min(6200,remaining));
     if(text){messages.push({role:msg.role,text});remaining-=text.length;}
   }
   messages.reverse();
   const path=String(doc.location?.pathname||'');
   return {messages,conversation,capturedAt:Date.now(),activity,
     diagnostic:{userMessages:messages.filter(m=>m.role==='user').length,
       assistantMessages:messages.filter(m=>m.role==='assistant').length,
       strategy:[...new Set(ordered.map(m=>m.method))].join(',')||'no-recognized-messages',
       onChatPage:!!area.querySelector?.('[data-testid^="conversation-turn"],[data-message-author-role],[data-turn]'),
       conversationUrl:/\/c\/[\w-]+/.test(path)}};
 }
 // ---- v1.3 visible plan progress ----
 // Reads ONLY what ChatGPT shows in its latest reply: checklists, ✅/☐ markers,
 // "[x]" items or "Step 3 of 7". This is reported progress, never verified state.
 const DONE_MARK=/^\s*(?:[-*•]\s*)?(?:\[(?:x|X|✓)\]|✅|✔️?|☑️?|🟢)\s*\S/;
 const TODO_MARK=/^\s*(?:[-*•]\s*)?(?:\[\s?\]|⬜|☐|◻️?|🔲|⏳|🔄|🟡|⚪)\s*\S/;
 const STEP_OF=/(?:\bstep|\badım|\başama)\s*(\d{1,3})\s*(?:\/|of|\s+of\s+|\s*\/\s*)\s*(\d{1,3})\b|\((\d{1,3})\s*\/\s*(\d{1,3})\)/i;
 function progressFromText(text){
   const lines=String(text||'').split('\n');
   let done=0,todo=0;
   for(const l of lines){if(DONE_MARK.test(l))done++;else if(TODO_MARK.test(l))todo++;}
   if(done+todo>=2)return {done,total:done+todo,source:'checklist'};
   for(let i=lines.length-1;i>=0;i--){
     const m=STEP_OF.exec(lines[i]);
     if(m){const a=Number(m[1]||m[3]),b=Number(m[2]||m[4]);if(b>=2&&b<=200&&a>=0&&a<=b)return {done:a,total:b,source:'step-counter'};}
   }
   return null;
 }
 function planProgress(doc){
   const area=mainArea(doc);
   const assistants=[...area.querySelectorAll('[data-message-author-role="assistant"],[data-turn="assistant"],[data-testid="assistant-message"]')]
     .filter(el=>!el.closest?.('nav,aside'));
   const last=assistants.at(-1);if(!last)return null;
   const boxes=[...last.querySelectorAll('input[type="checkbox"],[role="checkbox"]')];
   if(boxes.length>=2){
     const done=boxes.filter(b=>b.checked||b.getAttribute('aria-checked')==='true').length;
     return {done,total:boxes.length,source:'checkboxes',verified:false};
   }
   const fromText=progressFromText(textOf(last));
   return fromText?{...fromText,verified:false}:null;
 }
 return {extract,cleanText,planProgress,progressFromText};
});
