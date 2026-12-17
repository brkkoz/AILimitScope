const test=require('node:test');
const assert=require('node:assert/strict');
const E=require('../engine.js'),I=require('../intelligence.js');
const now=Date.now();
const event=(text)=>{const a=E.analyzePrompt(text);return {at:now,conversation:'/c/devops',taskId:'d:1',status:'responding',signals:a.signals};};
test('Docker image and compose YAML are DevOps rather than visual media',()=>{
 const ev=event('Check Docker image ghcr.io/team/backend:latest; fix docker-compose.yml and Kubernetes deployment');
 assert.ok(ev.signals.includes('devops'));
 assert.ok(!ev.signals.includes('media'));
 assert.equal(I.currentTasks([ev],now).primary.category,'devops');
});
test('actual image/mockup creation is classified as media',()=>{
 const ev=event('Prepare 20 Etsy product images, mockups and photos');
 assert.ok(ev.signals.includes('media'));
 assert.equal(I.currentTasks([ev],now).primary.category,'media');
});
test('a noisy history with many observations must NOT produce confident ETA',()=>{
 const readings=[];let five=90,week=90;
 for(let i=0;i<50;i++){
   const rate=i%5===0?1.3:i%5===1?0.1:i%5===2?0.05:i%5===3?0.8:0.05;
   if(i){five-=rate*2;week-=rate*.35;}
   readings.push({at:now-(49-i)*120000,five:Math.max(0,five),week:Math.max(0,week),source:'authenticated-session'});
 }
 const m=I.buildModel(readings,[event('Fix Kubernetes deployment')],now);
 assert.ok(m.five.observations>=30);
 assert.notEqual(m.five.reliability,'moderate');
 assert.equal(m.five.etaMinutes,null);
 assert.equal(I.assessRisk(m,[event('Fix Kubernetes deployment')],now).level,'none');
});
test('unobserved task cannot claim a verified completion risk',()=>{
 const readings=Array.from({length:50},(_,i)=>({at:now-(49-i)*120000,five:90-i*1.6,week:95-i*.2,source:'authenticated-session'}));
 const m=I.buildModel(readings,[],now);
 const r=I.assessRisk(m,[],now);
 assert.notEqual(r.level,'high');
 assert.ok(r.confidence==='low'||r.confidence==='insufficient');
});
