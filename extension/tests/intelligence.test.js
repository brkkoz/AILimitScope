const test=require('node:test');
const assert=require('node:assert/strict');
const I=require('../intelligence.js');
const now=Date.now();
function points(n=60,{step=2,initial=95,burn=.65,weekBurn=.12,when=now}={}){
 return Array.from({length:n},(_,i)=>({at:when-(n-1-i)*step*60000,five:Math.max(0,initial-i*step*burn),week:Math.max(0,99-i*step*weekBurn),source:'authenticated-session'}));
}
test('no made-up model on empty observations',()=>{
 const m=I.buildModel([],[],now);
 assert.equal(m.five.observations,0);assert.equal(m.five.reliability,'insufficient');
 assert.equal(m.five.etaMinutes,null);
});
test('history builds smoothed personal account consumption and rolling backtest',()=>{
 const m=I.buildModel(points(),[],now);
 assert.equal(m.five.observations,59);
 assert.ok(m.five.smoothedRate>.4&&m.five.smoothedRate<.9);
 assert.ok(m.five.backtest.samples>=30);
 assert.ok(m.five.backtest.mae<.1);
 assert.ok(m.five.backtest.coverage>=65);
 assert.equal(m.five.reliability,'moderate');
 assert.ok(m.five.etaMinutes>0);
});
test('detect resets, gaps, and outlier intervals without false burn labels',()=>{
 const arr=[
 {at:now-28*60000,five:50,week:80,source:'authenticated-session'},
 {at:now-26*60000,five:46,week:79,source:'authenticated-session'},
 {at:now-24*60000,five:99,week:98,source:'authenticated-session'}, // resets
 {at:now-4*60000,five:93,week:97,source:'authenticated-session'}, // gap
 {at:now-2*60000,five:43,week:96,source:'authenticated-session'}, // suspect drop
 {at:now,five:41,week:95,source:'authenticated-session'}];
 const m=I.buildModel(arr,[],now);
 assert.ok(m.five.resets>=1);
 assert.ok(m.five.gaps>=1);
 assert.ok(m.five.suspect>=1);
});
test('old data cannot produce live depletion estimate',()=>{
 const m=I.buildModel(points(50,{when:now-45*60000}),[],now);
 assert.equal(m.five.stale,true);
 assert.equal(I.assessRisk(m,[],now).level,'none');
});
test('paused quota prevents false extrapolation for idle use',()=>{
 const arr=points(45,{initial:100,burn:.35}).map((p,i,a)=>i>=a.length-5?{...p,five:a[a.length-6].five}:p);
 const m=I.buildModel(arr,[],now);
 assert.equal(m.five.paused,true);
 assert.equal(m.five.etaMinutes,null);
});
test('visible send & response are signals, not certain completion',()=>{
 const events=[{at:now-80000,conversation:'/c/one',taskId:'one:1',status:'send',signals:['research']},
 {at:now-5000,conversation:'/c/one',taskId:'one:1',status:'responding',signals:['research']}];
 const t=I.currentTasks(events,now);
 assert.equal(t.primary.state,'observed-active');
 assert.equal(t.primary.category,'research');
 assert.notEqual(t.primary.state,'verified-complete');
});
test('concurrent tasks suppress attribution and specific interruption alert',()=>{
 const events=[{at:now-1000,conversation:'/c/one',taskId:'one:1',status:'responding'},
 {at:now-3000,conversation:'/c/two',taskId:'two:2',status:'responding'}];
 const m=I.buildModel(points(65,{initial:98,burn:.75}),events,now);
 const risk=I.assessRisk(m,events,now);
 assert.equal(risk.tasks.concurrent,true);
 assert.notEqual(risk.level,'high');
});
test('recent task signal and enough real observations can produce conditional alert',()=>{
 const events=[{at:now-2500,conversation:'/c/one',taskId:'one:1',status:'responding',signals:['research']}];
 const m=I.buildModel(points(65,{initial:95,burn:.70}),events,now);
 const risk=I.assessRisk(m,events,now);
 // 95 - 64*2*.7=5.4 at .7 pts/min ~=8min -> conditionally high.
 assert.equal(risk.level,'high');
 assert.equal(risk.confidence,'moderate');
 assert.match(risk.reason,/Whether this task will finish is unknown/i);
});
test('verified quota reset before exhaustion prevents alert',()=>{
 const events=[{at:now-1000,conversation:'/c/one',taskId:'one:1',status:'responding'}];
 const m=I.buildModel(points(60,{initial:95,burn:.65}),events,now);
 const risk=I.assessRisk(m,events,now,{five:now+2*60000,week:now+2*60000});
 assert.equal(risk.level,'none');
});
test('not enough observations yields no high-confidence alarm even when remaining is low',()=>{
 const events=[{at:now-1000,conversation:'/c/one',taskId:'one:1',status:'responding'}];
 const m=I.buildModel(points(5,{initial:10,burn:1}),events,now);
 assert.notEqual(I.assessRisk(m,events,now).level,'high');
});
test('checkpoint never declares external actions verified',()=>{
 const t=I.checkpointPrompt({signals:['external actions']},'Publish 10 products','I published three.');
 assert.match(t,/Last visible assistant response \(unverified/);
 assert.match(t,/Do not repeat external actions/);
 assert.match(t,/VERIFIED COMPLETE/);
});
test('Save Limit plan preserves user requirements and has explicit confirmation rule',()=>{
 const t=I.saveLimitPlan({signals:['media','external actions']},'Design and publish 12 products');
 assert.match(t,/Design and publish 12 products/);
 assert.match(t,/ask before changing any setting/);
 assert.match(t,/Check the external system/);
});
test('numeric sample with no usage source is not accepted as history',()=>{
 const v=points(50).map(p=>({...p,source:'manual'}));
 assert.equal(I.buildModel(v,[],now).five.observations,0);
});
