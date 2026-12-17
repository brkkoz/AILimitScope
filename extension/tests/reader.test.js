const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {webcrypto}=require('node:crypto');
const P=require('../usage-reader.js');
const source=fs.readFileSync(path.join(__dirname,'../auto-reader.js'),'utf8');
const payload={rate_limit:{primary_window:{limit_window_seconds:18000,used_percent:25},secondary_window:{limit_window_seconds:604800,used_percent:9}}};
function response(data,{status=200,retryAfter=''}={}){
 return {status,ok:status>=200&&status<300,headers:{get:(key)=>key==='content-type'?'application/json':key==='retry-after'?retryAfter:null},text:async()=>JSON.stringify(data)};
}
function makeReader({session={accessToken:'test-token-1234',account:{id:'acct-A'},user:{id:'u-A'}},usage=payload,usageStatus=200,sessionStatus=200}={}){
 let handler=null;const calls=[];
 const chrome={runtime:{onMessage:{addListener:fn=>{handler=fn;}},sendMessage:async()=>{}}};
 const context={globalThis:null,chrome,ALSUsageReader:P,location:{origin:'https://chatgpt.com'},AbortController,
   setTimeout,clearTimeout,crypto:webcrypto,TextEncoder,Uint8Array,
   fetch:async(path,options)=>{calls.push({path,options});return path.includes('/session')?response(session,{status:sessionStatus}):response(usage,{status:usageStatus});}};
 context.globalThis=context;
 vm.runInNewContext(source,context,{filename:'auto-reader.js'});
 return {calls,query:()=>new Promise(resolve=>{assert.equal(handler({type:'ALS_FETCH_USAGE'},null,resolve),true);})};
}
test('strict 5h/week mapping converts used to remaining',()=>{
 assert.deepEqual(P.parse(payload),{five:75,week:91,resetFiveAt:null,resetWeekAt:null});
});
test('missing or ambiguous windows never produce a quota snapshot',()=>{
 assert.equal(P.parse({rate_limit:{primary_window:{limit_window_seconds:18000,used_percent:20}}}),null);
 assert.equal(P.parse({rate_limit:{primary_window:{limit_window_seconds:18000,used_percent:20},secondary_window:{limit_window_seconds:604800,used_percent:110}}}),null);
 assert.equal(P.parse({rate_limit:{primary_window:{limit_window_seconds:18000,used_percent:20},secondary_window:{limit_window_seconds:18000,used_percent:15}}}),null);
 assert.deepEqual(P.parse({rate_limit:{primary_window:{limit_window_seconds:18000,used_percent:20},secondary_window:{limit_window_seconds:604800,used_percent:10},other_window:{used_percent:50}}}),{five:80,week:90,resetFiveAt:null,resetWeekAt:null});
});
test('existing tab read sends credential only to same-origin approved usage endpoint',async()=>{
 const reader=makeReader();
 const result=await reader.query();
 assert.equal(result.ok,true);assert.equal(result.five,75);assert.equal(result.week,91);
 assert.equal(result.scope.length,64);
 assert.deepEqual(reader.calls.map(x=>x.path),['/api/auth/session','/backend-api/wham/usage']);
 assert.equal(reader.calls[1].options.headers.Authorization,'Bearer test-token-1234');
 assert.equal(reader.calls[1].options.headers['ChatGPT-Account-Id'],'acct-A');
 assert.equal(JSON.stringify(result).includes('test-token'),false);
 for(const c of reader.calls){assert.equal(c.options.method,'GET');assert.equal(c.options.redirect,'error');assert.equal(c.options.cache,'no-store');}
});
test('account mismatch refuses measurements',async()=>{
 const reader=makeReader({usage:{...payload,account_id:'acct-B'}});
 const result=await reader.query();assert.equal(result.ok,false);assert.equal(result.code,'account-mismatch');
});
test('signed-out response never persists made-up values',async()=>{
 const reader=makeReader({sessionStatus:401});const result=await reader.query();
 assert.equal(result.ok,false);assert.equal(result.code,'sign-in');assert.equal(reader.calls.length,1);
});
test('rate-limited response gives error and no value',async()=>{
 const reader=makeReader({usageStatus:429});const result=await reader.query();
 assert.equal(result.ok,false);assert.equal(result.code,'rate-limited');assert.equal(result.five,undefined);
});
test('reader refuses sessions with no account identity',async()=>{
 const reader=makeReader({session:{accessToken:'test-token-1234'}});
 const result=await reader.query();assert.equal(result.code,'missing-account-identity');assert.equal(reader.calls.length,1);
});
test('engine accepts new automatic samples for live calculations',()=>{
 const E=require('../engine.js');const at=Date.now();
 const points=[{at:at-8*60000,five:80,week:95,source:'authenticated-session'},
 {at:at-4*60000,five:75,week:93,source:'authenticated-session'},
 {at,five:70,week:90,source:'authenticated-session'}];
 const rate=E.calculateRate(points,'five',at);
 assert.equal(rate.status,'estimated');assert.ok(rate.etaMinutes>0);
});

test('reset_at epoch-seconds is parsed for the correct window only',()=>{
 const t=Date.UTC(2026,10,19,7,0,0);
 const data={rate_limit:{primary_window:{limit_window_seconds:604800,used_percent:12,reset_at:t/1000+2*86400},secondary_window:{limit_window_seconds:18000,used_percent:70,reset_at:t/1000+3*3600}}};
 const parsed=P.parse(data,t);
 assert.equal(parsed.five,30);assert.equal(parsed.week,88);
 assert.equal(parsed.resetFiveAt,t+3*3600000);
 assert.equal(parsed.resetWeekAt,t+2*86400000);
});
test('relative reset fields use reading time, never a guessed clock',()=>{
 const t=Date.UTC(2026,10,19,7,0,0);
 const data={rate_limit:{primary_window:{limit_window_seconds:18000,used_percent:12,reset_after_seconds:11700},secondary_window:{limit_window_seconds:604800,used_percent:22}}};
 const parsed=P.parse(data,t);
 assert.equal(parsed.resetFiveAt,t+11700*1000);
 assert.equal(parsed.resetWeekAt,null);
});
test('invalid/expired reset times are never displayed as verified',()=>{
 const t=Date.UTC(2026,10,19,7,0,0);
 for(const val of [0,-1,undefined,'tomorrow',t/1000-86400,t/1000+100*86400]){
   assert.equal(P.resetTime({reset_at:val},t),null);
 }
});
test('missing reset time does not invalidate otherwise valid usage',()=>{
 assert.equal(P.parse(payload).five,75);
 assert.equal(P.parse(payload).resetFiveAt,null);
});
