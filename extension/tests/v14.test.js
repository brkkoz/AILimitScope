'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'panel.html'),'utf8'),js=fs.readFileSync(path.join(root,'panel.js'),'utf8');

test('every element panel.js looks up exists in panel.html',()=>{
  const ids=[...new Set([...js.matchAll(/\$\('([A-Za-z0-9]+)'\)/g)].map(m=>m[1]))];
  assert.ok(ids.length>60);
  const missing=ids.filter(id=>!html.includes(`id="${id}"`));
  assert.deepEqual(missing,[]);
});
test('panel has three tabs with matching pages (Tools retired in v1.10)',()=>{
  const tabs=[...html.matchAll(/data-tab="(\w+)"/g)].map(m=>m[1]);
  const pages=[...html.matchAll(/data-page="(\w+)"/g)].map(m=>m[1]);
  assert.deepEqual(tabs,['overview','insights','limits','settings']);
  assert.deepEqual(pages,tabs);
});
test('no email or WhatsApp channel remains in the panel',()=>{
  assert.doesNotMatch(html+js,/whatsapp|e-?mail alert/i);
});
test('lighter-model shortcut is tied to risky/unlikely verdicts and disabled while replying',()=>{
  assert.match(js,/needsLighter=\(verdict==='risky'\|\|verdict==='unlikely'\)&&!!saving\?\.useful/);
  assert.match(js,/btn\.disabled=responding/);
});
test('secrets are still excluded from export',()=>{
  assert.match(js,/delete all\.alsTelegramV12;delete all\.alsOfflineV13;/);
});
