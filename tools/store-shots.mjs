// Renders the store images from the store build with sample data. Usage: node tools/store-shots.mjs [path to Edge/Chrome]
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';
import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {build} from './build-store.mjs';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
// The browser may linger after the image is written, so stop our own process once the file is complete.
const run=(cmd,args,file)=>new Promise((ok,bad)=>{fs.rmSync(file,{force:true});const c=spawn(cmd,args,{stdio:'ignore'});let size=-1;
  const end=e=>{clearInterval(poll);clearTimeout(t);c.kill();e?bad(e):ok();};
  const t=setTimeout(()=>end(new Error(`timed out: ${path.basename(file)}`)),30000);c.on('error',end);
  const poll=setInterval(()=>{const n=fs.existsSync(file)?fs.statSync(file).size:-1;if(n>0&&n===size)end();size=n;},300);});
const browser=process.argv[2]||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'als-shots-')),site=build(path.join(tmp,'site')),out=path.join(root,'store','images');
fs.mkdirSync(path.join(site,'tests'));fs.mkdirSync(out,{recursive:true});
// The images are in English whatever the language of this computer is.
const EN="<script>Object.defineProperty(navigator,'language',{get:()=>'en-US'});</script>";
fs.writeFileSync(path.join(site,'tests/panel-harness.html'),fs.readFileSync(path.join(root,'extension/tests/panel-harness.html'),'utf8').replace('<script>',EN+'<script>'));
fs.copyFileSync(path.join(root,'store/shot.html'),path.join(site,'shot.html'));
fs.writeFileSync(path.join(site,'chat.html'),fs.readFileSync(path.join(root,'store/chat.html'),'utf8').replace('<script>',EN+'<script>'));
const TYPES={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'};
const server=http.createServer((q,r)=>{const p=path.join(site,decodeURIComponent(new URL(q.url,'http://x').pathname));
  if(!p.startsWith(site)||!fs.existsSync(p)||!fs.statSync(p).isFile()){r.writeHead(404).end();return;}
  r.writeHead(200,{'Content-Type':TYPES[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(r);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}/shot.html?s=`;
const SHOTS=[['overview','1-overview'],['rule','2-rule'],['chat','3-prompt-cost'],['limits','4-limits'],['telegram','5-telegram'],['promo','promo-small','440,280']];
try{await Promise.all(SHOTS.map(([s,name,size='1280,800'])=>run(browser,['--headless=new','--disable-gpu','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update','--disable-sync','--hide-scrollbars','--lang=en-US','--force-device-scale-factor=1',`--window-size=${size}`,
  `--user-data-dir=${path.join(tmp,'p-'+s)}`,'--virtual-time-budget=2500',`--screenshot=${path.join(out,name+'.png')}`,base+s],path.join(out,name+'.png'))));
  console.log(fs.readdirSync(out).join(' '));
}finally{server.close();try{fs.rmSync(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:300});}catch{}}
