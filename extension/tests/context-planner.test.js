const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../context-planner.js');
const now=Date.now();
const usage={latest:{at:now-12000,five:11,week:19},reader:{lastSuccessAt:now-12000,resetFiveAt:now+3*60*60000,resetWeekAt:now+2*86400000},learning:{five:{reliability:'low',smoothedRate:.91,stale:false,paused:false},week:{reliability:'insufficient'}}};
const devops={conversation:'/c/devops',messages:[
 {role:'user',text:'Check the newly created Docker image ghcr.io/example-org/three-tier-app-backend:latest, inspect compose.yaml and verify backend health without redeploying.'},
 {role:'assistant',text:'I created the compose.yaml file. The backend image is ghcr.io/example-org/three-tier-app-backend:latest.\nTests passed.\nNext, inspect the running container.'},
 {role:'user',text:'ok'}
]};
test('does not fabricate a plan without visible user request',()=>{
 const result=C.saveLimitPlan({messages:[{role:'assistant',text:'Good luck!'}]},usage,now);
 assert.equal(result.ok,false);
 assert.match(result.reason,/open the task conversation/i);
});
test('extracts real task instead of the latest short acknowledgment',()=>{
 const result=C.saveLimitPlan(devops,usage,now);
 assert.equal(result.ok,true);
 assert.match(result.goal,/Docker image/i);
 assert.match(result.text,/ghcr\.io\/example-org\/three-tier-app-backend:latest/);
 assert.equal(result.category,'devops');
 assert.doesNotMatch(result.text,/Original request was not available/i);
});
test('last assistant success is only assistant-reported, not externally verified',()=>{
 const r=C.checkpoint(devops,usage,now);
 assert.match(r.text,/INDEPENDENTLY VERIFIED COMPLETE\n• None/);
 assert.match(r.text,/Assistant-reported — not independently checked/);
 assert.match(r.text,/Tests passed/);
 assert.match(r.text,/verify before relying/i);
});
test('tailors Next Steps for deployment checks, without an automatic redeploy',()=>{
 const r=C.saveLimitPlan(devops,usage,now);
 assert.match(r.text,/container status|deployment|health check/i);
 assert.match(r.text,/seek approval for external changes/i);
 assert.match(r.text,/11% left/);
 assert.match(r.text,/3h 0m/);
 assert.match(r.text,/not.*guarantee quota savings/i);
});
test('correct category and requirements for Etsy publishing work',()=>{
 const r=C.checkpoint({messages:[
  {role:'user',text:'Create 12 Etsy listings with product images, keep them as drafts, never publish without my approval.'},
  {role:'assistant',text:'The first draft was saved.'},
  {role:'user',text:'Continue the remaining listings without publishing.'}
 ]},usage,now);
 assert.equal(r.category,'ecommerce');
 assert.match(r.text,/draft statuses/i);
 assert.match(r.text,/never publish/i);
 assert.match(r.text,/not independently checked/i);
});
test('stale readings prevent invented budget and ETA',()=>{
 const r=C.saveLimitPlan(devops,{latest:{at:now-20*60000,five:5,week:6}},now);
 assert.match(r.text,/No fresh, verified remaining-limit reading/i);
 assert.match(r.text,/Unverified|unknown/i);
});
test('only on-demand planner analyzes content; no external calls or writes',()=>{
 let readCount=0; const messages=[{role:'user',get text(){readCount++;return 'Fix the Docker deployment and verify image tag.'}}];
 const r=C.saveLimitPlan({messages},usage,now);
 assert.equal(readCount,1);
 assert.match(r.text,/Docker/);
 assert.equal(C.taskData({messages:[]}).ok,false);
});
test('user-reported success remains unverified',()=>{
 const r=C.checkpoint({messages:[
   {role:'user',text:'Inspect the production Docker registry and verify the tag.'},
   {role:'user',text:'I verified the tag and it works.'}
 ]},usage,now);
 assert.match(r.text,/User-reported — not independently checked/i);
 assert.match(r.text,/INDEPENDENTLY VERIFIED COMPLETE\n• None/);
});
test('does not classify hypothetical completion as an actual claim',()=>{
 const r=C.checkpoint({messages:[
   {role:'user',text:'Test the Docker compose configuration before release.'},
   {role:'assistant',text:'If tests passed, the deployment would be done. You should not assume it completed.'}
 ]},usage,now);
 assert.doesNotMatch(r.text,/Assistant-reported — not independently checked/);
});
test('content is bounded and expected to remain a text-only, reviewable checkpoint',()=>{
 const r=C.checkpoint({messages:[{role:'user',text:'Analyze the product requirements: '+ 'a'.repeat(90000)}]},usage,now);
 assert.equal(r.ok,true);
 assert.ok(r.text.length<10000,r.text.length);
 assert.match(r.text,/CONTINUATION INSTRUCTION/);
});

test('assistant-only accessible chat yields explicitly limited, non-verified plan',()=>{
 const raw={conversation:'some-chat',messages:[
   {role:'user',text:'devam et'},
   {role:'assistant',text:'Docker deployment ghcr.io/example/three-tier-app-backend:latest was reported complete. Check the running container and health endpoint before any redeployment. The compose.yaml file is referenced.'}
 ]};
 const plan=C.saveLimitPlan(raw,usage,now);
 const cp=C.checkpoint(raw,usage,now);
 assert.equal(plan.ok,true);
 assert.equal(plan.partialContext,true);
 assert.match(plan.text,/INFERRED TASK — PARTIAL CONTEXT/);
 assert.match(plan.text,/Original user requirements unavailable/);
 assert.match(plan.text,/ghcr.io\/example\/three-tier-app-backend/);
 assert.match(cp.text,/ORIGINAL REQUEST UNAVAILABLE/);
 assert.match(cp.text,/not verified against user requirements/i);
});
test('no assistant and no substantial request does not invent a task',()=>{
 const plan=C.saveLimitPlan({messages:[{role:'user',text:'devam et'}],diagnostic:{strategy:'turn-wrapper'}},usage,now);
 assert.equal(plan.ok,false);
 assert.match(plan.reason,/Could not recover the task instructions/);
 assert.match(plan.reason,/Open the task conversation/);
});
