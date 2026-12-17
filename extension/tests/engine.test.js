const test=require('node:test'),assert=require('node:assert/strict');
const E=require('../engine.js');
const t0=Date.now();
const sample=(m,five,week,source='visible-usage')=>({at:t0+m*60000,five,week,source});

test('recognizes clearly labeled remaining usage in both windows',()=>{
 assert.deepEqual(E.parseVisibleUsageText('5-hour limit\n93% left\nWeekly limit\n99% left'),{five:93,week:99});
});
test('converts unambiguous used percentages to remaining',()=>{
 assert.deepEqual(E.parseVisibleUsageText('5-hour limit\n7% used\nWeekly limit\n20% used'),{five:93,week:80});
});
test('refuses percentages without used or remaining labels',()=>{
 assert.deepEqual(E.parseVisibleUsageText('5-hour limit\n93%\nWeekly limit\n99%'),{});
});
test('does not infer historic limits from history headings',()=>{
 assert.deepEqual(E.parseVisibleUsageText('5-hour history\n80% used\nWeekly history\n30% used'),{});
});
test('high-risk prompt is not confused with measured quota probability',()=>{
 const x=E.analyzePrompt('Prepare 40 Etsy products and images, publish each listing and verify all uploads.');
 assert.equal(x.band,'high');assert.ok(x.signals.includes('external actions'));
 assert.equal(Object.hasOwn(x,'completionProbability'),false);
});
test('short prompt yields low preflight complexity',()=>{
 assert.equal(E.analyzePrompt('Hi, polish this sentence.').band,'low');
});
test('three points over 6 minutes can estimate burn only from visible samples',()=>{
 const data=[sample(0,80,93),sample(3,76,92),sample(6,70,91)];
 const x=E.calculateRate(data,'five',t0+6*60000);
 assert.equal(x.status,'estimated');assert.ok(x.rate>0);
});
test('manual historical samples are not mixed into live estimates',()=>{
 const data=[sample(0,80,93,'manual'),sample(3,70,92,'manual'),sample(6,50,91,'manual')];
 assert.equal(E.calculateRate(data,'five',t0+6*60000).status,'insufficient');
});
test('stale observations are not offered as live risk',()=>{
 const data=[sample(0,80,93),sample(3,76,92),sample(6,70,91)];
 const x=E.evaluate(data,{at:t0+6*60000,status:'responding'},t0+30*60000);
 assert.equal(x.available,false);assert.equal(x.band,'unknown');
});
test('reset discards previous measurement segment',()=>{
 const data=[sample(0,20,80),sample(3,15,79),sample(6,94,78),sample(9,92,77),sample(12,88,76)];
 assert.equal(E.calculateRate(data,'five',t0+12*60000).resetDetected,true);
});
test('no false depletion forecast while idle',()=>{
 const data=[sample(0,50,90),sample(4,45,89),sample(8,40,88),sample(12,35,87)];
 const x=E.evaluate(data,{at:t0+12*60000,status:'response-ended'},t0+12*60000);
 assert.equal(x.observing,false);assert.ok(x.limiting);
});
test('critical quota warning is grounded in latest fresh balance',()=>{
 const data=[sample(0,16,80),sample(3,12,77),sample(6,8,75)];
 const x=E.evaluate(data,null,t0+6*60000);
 assert.equal(x.band,'critical');
});
test('unverified task progress is never invented',()=>{
 const s=E.continuationPrompt({signals:['research']},'Drafted the outline.');
 assert.match(s,/verified complete/);assert.match(s,/unverified excerpt/);
 assert.doesNotMatch(s,/100% complete/);
});

test('limit color bands are independent and stable',()=>{
 assert.equal(E.quotaBand(41),'warning');assert.equal(E.quotaBand(87),'normal');
 assert.equal(E.quotaBand(29),'critical');assert.equal(E.quotaBand(70),'normal');
 assert.equal(E.quotaBand(null),'unknown');
});
test('verified countdown is compact and never invented',()=>{
 const t=Date.UTC(2026,10,19,0,0,0);
 assert.equal(E.resetCountdown(t+3*3600000+15*60000,t),'↻ 3h 15m');
 assert.equal(E.resetCountdown(t+2*86400000+4*3600000,t),'↻ 2d 4h');
 assert.equal(E.resetCountdown(null,t),'Reset unknown');
 assert.equal(E.resetCountdown(t-40000,t),'Reset pending');
});
test('stable consumption stops projecting after sustained plateau',()=>{
 const data=[sample(-24,94,90),sample(-18,89,89),sample(-12,84,88),sample(-6,84,88),sample(0,84,88)];
 assert.equal(E.calculateRate(data,'five',t0).status,'paused');
});
