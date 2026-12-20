'use strict';
const test=require('node:test');const assert=require('node:assert');const fs=require('fs');const path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const html=read('panel.html'),js=read('panel.js');

test('v1.11 limits live in their own tab with one Save button',()=>{
  const limits=html.slice(html.indexOf('data-page="limits"'),html.indexOf('data-page="settings"'));
  for(const id of ['fiveThreshold','weekThreshold','name="policy"','saveAlertsBtn','thresholdSaved'])assert.ok(limits.includes(id),id);
  assert.ok(!js.includes("querySelectorAll('input[name=\"policy\"]'))r.addEventListener('change',saveSettings)"),'policy no longer autosaves');
  assert.match(js,/b\.textContent='✓ Saved'/);assert.match(js,/Active rule:/);
  assert.match(js,/if\(!limitsDirty\)fillLimits\(\)/,'a refresh never wipes unsaved edits');
});

test('v1.11 computer-off card is optional, explained and hidden until Telegram works',()=>{
  assert.match(html,/<details class="box channel-card optional-card" id="offlineCard" hidden>/);
  assert.match(html,/Most people don’t need this/);
  assert.match(js,/function showOfflineCard/);
  assert.match(js,/offline-worker\/guide\.html/);
  assert.match(js,/delete all\.alsOfflineDraftV111/,'the guide secret is never exported');
});

test('v1.11 guide is a real UTF-8 page with copy buttons and Turkish text',()=>{
  const g=read('offline-worker/guide.html'),gj=read('offline-worker/guide.js');
  assert.match(g,/<meta charset="utf-8">/);assert.ok(!/<script>/.test(g),'no inline script (CSP)');
  for(const k of ['code','token','chat','secret','cron'])assert.ok(g.includes(`data-copy="${k}"`),k);
  assert.match(gj,/Bilgisayar kapalıyken uyarı/);assert.match(gj,/navigator\.clipboard\.writeText/);
  assert.ok(!/fetch\(\s*['"]https?:/.test(gj),'guide sends nothing anywhere');
});
