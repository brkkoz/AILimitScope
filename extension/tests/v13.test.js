const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const E=require('../engine.js'),I=require('../intelligence.js'),X=require('../conversation-extract.js');
const MIN=60000;

// Builds a history where each task runs alone: send -> responding -> ended, with
// one reading per minute and a known drop in remaining % during the task.
function history(tasks,{start=Date.now()-6*3600000,five=95,week=90}={}){
  const readings=[],events=[];let t=start;
  readings.push({at:t,five,week,source:'authenticated-session'});
  for(const [i,task] of tasks.entries()){
    t+=2*MIN;readings.push({at:t,five,week,source:'authenticated-session'});
    const id=`/c/t${i}:${t}`;
    events.push({at:t+5000,taskId:id,conversation:`/c/t${i}`,status:'send',complexity:task.band||'uncertain',signals:task.signals||[]});
    events.push({at:t+20000,taskId:id,conversation:`/c/t${i}`,status:'responding',complexity:task.band||'uncertain',signals:task.signals||[]});
    for(let m=1;m<=task.minutes;m++){
      five-=task.five/task.minutes;week-=task.week/task.minutes;
      readings.push({at:t+m*MIN,five:Math.max(0,five),week:Math.max(0,week),source:'authenticated-session'});
    }
    t+=task.minutes*MIN;
    events.push({at:t+5000,taskId:id,conversation:`/c/t${i}`,status:'response-ended',complexity:task.band||'uncertain',signals:task.signals||[]});
    t+=MIN;readings.push({at:t,five:Math.max(0,five),week:Math.max(0,week),source:'authenticated-session'});
  }
  return {readings,events,now:t+5*MIN,last:readings.at(-1)};
}

test('task cost is learned from tasks that ran alone',()=>{
  const h=history([{five:6,week:1,minutes:4,signals:['coding']},{five:8,week:1.5,minutes:5,signals:['coding']}]);
  const costs=I.taskCosts(h.readings,h.events,h.now);
  assert.equal(costs.length,2);
  assert.ok(Math.abs(costs[0].five-6)<0.6,`five ${costs[0].five}`);
  assert.equal(costs[0].category,'coding');
});
test('overlapping tasks are never attributed a cost',()=>{
  const h=history([{five:6,week:1,minutes:4}]);
  const send=h.events.find(e=>e.status==='send');
  h.events.push({...send,taskId:'/c/other:1',conversation:'/c/other',at:send.at+60000});
  assert.equal(I.taskCosts(h.readings,h.events,h.now).length,0);
});
test('a quota reset during a task is excluded',()=>{
  const h=history([{five:6,week:1,minutes:4}]);
  const mid=h.readings[h.readings.length-3];mid.five=100;
  assert.equal(I.taskCosts(h.readings,h.events,h.now).length,0);
});
test('fit estimate says "learning" until 3 tasks are observed',()=>{
  const h=history([{five:5,week:1,minutes:3,signals:['coding']}]);
  const fit=I.fitEstimate(I.taskCosts(h.readings,h.events,h.now),E.analyzePrompt('fix the python bug in my code'),{five:50,week:80});
  assert.equal(fit.status,'learning');
  assert.match(fit.message,/2 more completed tasks/);
});
test('fit verdict: fits / risky / unlikely from personal history',()=>{
  const tasks=[5,6,7,6,5].map(f=>({five:f,week:1,minutes:4,signals:['coding']}));
  const h=history(tasks);const costs=I.taskCosts(h.readings,h.events,h.now);
  const a=E.analyzePrompt('Fix the bug in this Python code and add a unit test');
  assert.equal(I.fitEstimate(costs,a,{five:60,week:80}).verdict,'fits');
  assert.equal(I.fitEstimate(costs,a,{five:7,week:80}).verdict,'risky');
  const unlikely=I.fitEstimate(costs,a,{five:3,week:80});
  assert.equal(unlikely.verdict,'unlikely');
  assert.match(unlikely.message,/Unlikely to fit/);
  assert.equal(unlikely.limiting,'five');
});
test('fit estimate prefers the same task category and falls back to all tasks',()=>{
  const h=history([...[2,2,2].map(f=>({five:f,week:.5,minutes:3,signals:['research']})),...[20,22,21].map(f=>({five:f,week:3,minutes:6,signals:['devops']}))]);
  const costs=I.taskCosts(h.readings,h.events,h.now);
  const devops=I.fitEstimate(costs,E.analyzePrompt('Deploy the docker compose stack with nginx'),{five:25,week:80});
  assert.equal(devops.basis,'devops');
  assert.equal(devops.verdict,'risky');
  const research=I.fitEstimate(costs,E.analyzePrompt('Research and compare three competitors'),{five:25,week:80});
  assert.equal(research.verdict,'fits');
});
test('fit estimate never guesses without a fresh reading',()=>{
  assert.equal(I.fitEstimate([],E.analyzePrompt('hello world task'),null).status,'no-data');
});

test('visible plan progress from checklists and step counters',()=>{
  assert.deepEqual(X.progressFromText('Plan:\n✅ Read the repo\n✅ Fix bug\n⬜ Add tests\n⬜ Deploy'),{done:2,total:4,source:'checklist'});
  assert.deepEqual(X.progressFromText('- [x] one\n- [ ] two\n- [ ] three'),{done:1,total:3,source:'checklist'});
  assert.deepEqual(X.progressFromText('Working on it.\nStep 3 of 7: running tests'),{done:3,total:7,source:'step-counter'});
  assert.deepEqual(X.progressFromText('Adım 4/9 tamamlandı'),{done:4,total:9,source:'step-counter'});
  assert.equal(X.progressFromText('Here is a normal answer with 3 apples.'),null);
});

test('offline worker: secret check, event cleaning and delivery',async()=>{
  const W=await import(pathToFileURL(path.join(__dirname,'../offline-worker/worker.js')).href);
  assert.equal(W.sameSecret('a'.repeat(20),'a'.repeat(20)),true);
  assert.equal(W.sameSecret('a'.repeat(20),'b'.repeat(20)),false);
  assert.equal(W.sameSecret('short','short'),false);
  const now=Date.now();
  const cleaned=W.cleanEvents([{key:'x',at:now+60000,text:'hi'},{key:'old',at:now-3600000,text:'no'},{bad:true}],now);
  assert.deepEqual(cleaned.map(e=>e.key),['x']);
  // Delivery: due alert sent once, future alert kept, nothing written when nothing is due.
  let store=JSON.stringify({events:[{key:'due',at:now-60000,text:'due'},{key:'later',at:now+3600000,text:'later'}]});let writes=0;
  const env={TELEGRAM_BOT_TOKEN:'1:x',TELEGRAM_CHAT_ID:'1',SCHEDULE:{get:async()=>JSON.parse(store),put:async(_k,v)=>{writes++;store=v;}}};
  const sent=[];const realFetch=globalThis.fetch;
  globalThis.fetch=async(url,opts)=>{sent.push(JSON.parse(opts.body).text);return {ok:true,json:async()=>({ok:true})};};
  try{
    assert.deepEqual(await W.deliverDue(env,now),{sent:1});
    assert.deepEqual(sent,['due']);
    assert.deepEqual(JSON.parse(store).events.map(e=>e.key),['later']);
    await W.deliverDue(env,now);
    assert.equal(writes,1);
  }finally{globalThis.fetch=realFetch;}
});
test('offline worker rejects requests without the shared secret',async()=>{
  const W=await import(pathToFileURL(path.join(__dirname,'../offline-worker/worker.js')).href);
  const env={SHARED_SECRET:'s'.repeat(24),SCHEDULE:{get:async()=>null,put:async()=>{}}};
  const res=await W.default.fetch(new Request('https://w.workers.dev/schedule',{method:'POST',body:'{}'}),env);
  assert.equal(res.status,401);
  const ok=await W.default.fetch(new Request('https://w.workers.dev/schedule',{method:'POST',body:JSON.stringify({events:[{key:'k',at:Date.now()+MIN,text:'t'}]}),headers:{Authorization:'Bearer '+'s'.repeat(24)}}),env);
  assert.deepEqual(await ok.json(),{ok:true,scheduled:1});
});
