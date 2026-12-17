"""UI smoke tests on simulated pages. Not an authenticated ChatGPT integration test."""
from pathlib import Path
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parent.parent
mock='''
window.__listeners=[];window.__storage={};window.__sent=[];window.__messageHandlers=[];
window.__contextForTest={conversation:'/c/test',messages:[
 {role:'user',text:'Verify newly built Docker image ghcr.io/example-org/three-tier-app-backend:latest using compose.yaml; check health, do not redeploy yet.'},
 {role:'assistant',text:'I created compose.yaml and the smoke tests passed; please verify the live deployment.'}
]};
window.chrome={
  storage:{local:{
    get:async(keys)=>{if(keys===null)return {...window.__storage};const out={};for(const k of(Array.isArray(keys)?keys:[keys]))if(window.__storage[k]!==undefined)out[k]=window.__storage[k];return out;},
    set:async(v)=>{Object.assign(window.__storage,v);for(const f of window.__listeners)f(Object.fromEntries(Object.entries(v).map(([k,x])=>[k,{newValue:x}])),'local')},
    remove:async(keys)=>{for(const k of keys)delete window.__storage[k]}
  },onChanged:{addListener:(fn)=>window.__listeners.push(fn)}},
  runtime:{sendMessage:async(message)=>{window.__sent.push(message);return {ok:false,code:'cooldown'};},onMessage:{addListener:(f)=>window.__messageHandlers.push(f)}},
  tabs:{query:async()=>[{id:1,url:'https://chatgpt.com/c/test'}],
    sendMessage:async(id,msg)=>msg.type==='ALS_CONTEXT_ON_DEMAND'?window.__contextForTest:null,create:async()=>{}}
};
'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':410,'height':950},device_scale_factor=1)
    page.add_init_script(mock)
    page.goto('about:blank')
    page.set_content((base/'panel.html').read_text(encoding='utf-8'))
    page.add_style_tag(content=(base/'panel.css').read_text(encoding='utf-8'))
    page.add_script_tag(content=(base/'engine.js').read_text(encoding='utf-8'))
    page.add_script_tag(content=(base/'intelligence.js').read_text(encoding='utf-8'))
    page.add_script_tag(content=(base/'context-planner.js').read_text(encoding='utf-8'))
    page.add_script_tag(content=(base/'panel.js').read_text(encoding='utf-8'))
    page.wait_for_timeout(200)
    assert page.locator('.compact-hero').is_visible()
    assert page.locator('#analysisDetails').get_attribute('open') is None
    assert page.locator('#settingsDetails').get_attribute('open') is None
    page.locator('#settingsDetails > summary').click()
    assert 'No verified automatic reading' in page.locator('#quotaStatus').text_content()
    assert page.locator('#autoUsageToggle').is_checked()
    assert page.locator('#lowLimitAlertsToggle').is_checked()
    assert page.locator('#fiveThreshold').input_value()=='20'
    assert page.locator('#weekThreshold').input_value()=='10'
    assert page.locator('#openUsageBtn').count()==0
    page.locator('#connectionDetails > summary').click()
    assert page.locator('#refreshUsageBtn').is_visible()
    # Simulate a storage update from the auto reader and observe the panel refresh.
    page.evaluate('''() => {
      const at=Date.now();const update={alsUsageV04:{readings:[{at,five:73,week:91,source:'authenticated-session'}]},
        alsReaderV05:{code:'ok',message:'Usage updated automatically.',lastSuccessAt:at}};
      Object.assign(window.__storage,update);
      const changes=Object.fromEntries(Object.entries(update).map(([k,v])=>[k,{newValue:v}]));
      window.__listeners.forEach(fn=>fn(changes,'local'));
    }''')
    page.wait_for_timeout(300)
    assert page.locator('#fiveValue').inner_text()=='73%'
    assert page.locator('#weekValue').inner_text()=='91%'
    assert 'Last synced' in page.locator('#updatedAt').inner_text()
    # Per-limit thresholds save without triggering a manual usage read.
    page.locator('#fiveThreshold').fill('25')
    page.locator('#saveAlertsBtn').click()
    page.wait_for_timeout(200)
    assert page.evaluate('window.__storage.alsSettingsV04.fiveThreshold')==25
    page.locator('#fiveThreshold').fill('20')
    page.locator('#saveAlertsBtn').click()
    page.wait_for_timeout(100)
    assert 'updated automatically' in page.locator('#readerStatus').inner_text()
    page.screenshot(path=str(base/'panel-preview.png'),full_page=False)
    page.locator('[data-pro-channel=Telegram]').click()
    assert 'not connected' in page.locator('#channelStatus').inner_text().lower()
    page.locator('#analysisDetails > summary').click()
    assert page.locator('#learningSection').is_visible()
    assert page.locator('#taskRiskSection').is_visible()
    page.locator('#actionsDetails > summary').click()
    assert page.locator('#burnEta').inner_text()==page.locator('#taskEta').inner_text()
    page.locator('#planBtn').click()
    assert page.locator('#planSummary').is_visible()
    assert 'Docker image' in page.locator('#planSummary').inner_text()
    assert '11%' not in page.locator('#planPreview').input_value()  # No fabricated stale usage in this empty-data test.
    assert not page.locator('#planPreview').is_visible()  # Expanded text is opt-in.
    page.locator('#planTextDetails > summary').click()
    assert page.locator('#planPreview').is_visible()
    assert 'ghcr.io/example-org/three-tier-app-backend:latest' in page.locator('#planPreview').input_value()
    page.locator('#checkpointBtn').click()
    page.wait_for_timeout(120)
    assert page.locator('#checkpointSummary').is_visible()
    assert 'VERIFIED COMPLETE' in page.locator('#checkpointSummary').inner_text()
    assert not page.locator('#checkpointPreview').is_visible()
    page.locator('#checkpointTextDetails > summary').click()
    assert page.locator('#checkpointPreview').is_visible()
    assert page.evaluate('window.__storage.alsCheckpointsV10.length')==1
    assert 'INDEPENDENTLY VERIFIED COMPLETE' in page.evaluate('window.__storage.alsCheckpointsV10[0].text')
    page.locator('#checkpointPreview').fill(page.locator('#checkpointPreview').input_value()+'\nUser note: verify before deploy.')
    page.locator('#checkpointSaveEditsBtn').click()
    page.wait_for_timeout(100)
    assert 'User note: verify before deploy.' in page.evaluate('window.__storage.alsCheckpointsV10[0].text')
    page.screenshot(path=str(base/'panel-expanded-preview.png'),full_page=True)
    page.close()
    def inject_content(page,path):
        page.add_script_tag(content=(base/'engine.js').read_text(encoding='utf-8'))
        page.add_script_tag(content=(base/'intelligence.js').read_text(encoding='utf-8'))
        page.add_script_tag(content=(base/'conversation-extract.js').read_text(encoding='utf-8'))
        src=(base/'content.js').read_text(encoding='utf-8')
        page.evaluate('''(args) => {
          const fakeLocation={pathname:args.path};
          const doc=new Proxy(document,{get(target,key){
             if(key==='location')return fakeLocation;
             const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;
          }});
          new Function('document','location','chrome',args.source)(doc,fakeLocation,window.chrome);
        }''',{'source':src,'path':path})
    page=browser.new_page(viewport={'width':1100,'height':750})
    page.add_init_script(mock)
    page.goto('about:blank')
    page.set_content('<html><body><form><div id="prompt-textarea" contenteditable="true">Prepare 30 Etsy products, images, publish all and verify each result.</div><button aria-label="Send message" type="button">Send</button></form></body></html>')
    page.evaluate('''() => {
     window.__storage.alsUsageV04={readings:[{at:Date.now(),five:73,week:91,source:'authenticated-session'}]};
     window.__storage.alsReaderV05={code:'ok',message:'Usage updated automatically.'};
    }''')
    # Test-only hook: make closed shadow root inspectable without changing production behavior.
    page.evaluate('''() => { const orig=Element.prototype.attachShadow; Element.prototype.attachShadow=function(opts){
      return orig.call(this,this.id==='ai-limitscope-root'?{...opts,mode:'open'}:opts);
    }; }''')
    inject_content(page,'/c/test-conversation')
    page.wait_for_timeout(350)
    # On-demand snapshot reads visible conversation; no extra prompt storage.
    page.evaluate('''() => {
      const msg=document.createElement('div'); msg.setAttribute('data-message-author-role','user');
      msg.innerText='Verify Docker image ghcr.io/team/api:latest and inspect compose.yaml without deploying.';
      document.body.appendChild(msg);
    }''')
    snapshot=page.evaluate('''() => {
      let result=null;
      for(const listener of window.__messageHandlers) listener({type:'ALS_CONTEXT_ON_DEMAND'},null,r=>result=r);
      return result;
    }''')
    assert snapshot and snapshot['messages'][-1]['role']=='user' and 'Docker image' in snapshot['messages'][-1]['text']
    assert 'alsCheckpointsV10' not in page.evaluate('window.__storage')

    assert page.locator('#ai-limitscope-root').count()==1
    # No data is not mistaken for missing reset time; only valid readings can have an unknown reset.
    page.evaluate('''() => {
      window.__storage.alsUsageV04={readings:[]};
      window.__storage.alsReaderV05={code:'unavailable',message:'Usage is temporarily unavailable.'};
      window.__listeners.forEach(fn=>fn({alsUsageV04:{newValue:window.__storage.alsUsageV04},alsReaderV05:{newValue:window.__storage.alsReaderV05}},'local'));
    }''')
    page.wait_for_timeout(150)
    assert page.locator('#ai-limitscope-root').locator('#fiveReset').inner_text()=='Syncing limits…'
    # Both quota tracks must have independent colors, regardless of global risk.
    page.evaluate('''() => {
      const at=Date.now();const update={alsUsageV04:{readings:[{at,five:41,week:87,source:'authenticated-session'}]},
       alsReaderV05:{code:'ok',message:'Usage updated automatically.',lastSuccessAt:at,
        resetFiveAt:at+3*3600000+15*60000,resetWeekAt:at+2*86400000+4*3600000}};
      Object.assign(window.__storage,update);
      window.__listeners.forEach(fn=>fn(Object.fromEntries(Object.entries(update).map(([k,v])=>[k,{newValue:v}])), 'local'));
    }''')
    page.wait_for_timeout(250)
    root=page.locator('#ai-limitscope-root')
    assert 'warning' in root.locator('#fiveMetric').get_attribute('class')
    assert 'normal' in root.locator('#weekMetric').get_attribute('class')
    assert '3h 15m' in root.locator('#fiveReset').inner_text()
    assert '2d 4h' in root.locator('#weekReset').inner_text()
    five_color=root.locator('#fiveBar').evaluate('e=>getComputedStyle(e).backgroundColor')
    week_color=root.locator('#weekBar').evaluate('e=>getComputedStyle(e).backgroundColor')
    assert five_color!=week_color,(five_color,week_color)
    page.screenshot(path=str(base/'widget-preview.png'))
    # Drag the icon. Dragging should not trigger detail navigation and must be persisted.
    handle=root.locator('#dragHandle').bounding_box()
    old=root.locator('.widget').bounding_box()
    x=handle['x']+handle['width']/2;y=handle['y']+handle['height']/2
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(290,250,steps=9);page.mouse.up()
    page.wait_for_timeout(200)
    position=page.evaluate('window.__storage.alsWidgetPositionV06')
    new=root.locator('.widget').bounding_box()
    assert position and new['x']<old['x']-200 and new['y']>old['y']+100,(position,old,new)
    # Reloading the DOM should retrieve the persisted position from local storage.
    root.evaluate('e=>e.remove()')
    inject_content(page,'/c/test-conversation')
    page.wait_for_timeout(250)
    restored=page.locator('#ai-limitscope-root').locator('.widget').bounding_box()
    assert abs(restored['x']-new['x'])<2 and abs(restored['y']-new['y'])<2,(new,restored)
    assert position['x']>=0 and position['y']>=0
    # Opening a Chrome side panel reduces the content viewport. The widget
    # may be visually clamped but its user-selected position MUST NOT change.
    preferred=dict(position)
    page.set_viewport_size({'width':370,'height':750})
    page.wait_for_timeout(180)
    visually_clamped=page.locator('#ai-limitscope-root').locator('.widget').bounding_box()
    assert visually_clamped['x']<=370-visually_clamped['width']+2
    assert page.evaluate('window.__storage.alsWidgetPositionV06')==preferred
    # Closing the panel restores the original viewport AND original placement.
    page.set_viewport_size({'width':1100,'height':750})
    page.wait_for_timeout(200)
    recovered=page.locator('#ai-limitscope-root').locator('.widget').bounding_box()
    assert abs(recovered['x']-restored['x'])<2 and abs(recovered['y']-restored['y'])<2,(restored,recovered)
    assert page.evaluate('window.__storage.alsWidgetPositionV06')==preferred
    # Real usability regression: dragging from the quota data area (not the icon)
    # must move the whole widget and NOT open the details panel.
    metric=page.locator('#ai-limitscope-root').locator('#fiveMetric').bounding_box()
    prior=page.locator('#ai-limitscope-root').locator('.widget').bounding_box()
    px=metric['x']+metric['width']/2;py=metric['y']+metric['height']/2
    sent_before=page.evaluate('window.__sent.length')
    page.mouse.move(px,py);page.mouse.down();page.mouse.move(px+115,py+80,steps=12);page.mouse.up()
    page.wait_for_timeout(150)
    after=page.locator('#ai-limitscope-root').locator('.widget').bounding_box()
    assert after['x']>prior['x']+70 and after['y']>prior['y']+50,(prior,after)
    assert page.evaluate('window.__sent.length')==sent_before,'Drag must not open panel'
    # Normal clicking still opens details, unlike an intentional drag.
    page.locator('#ai-limitscope-root').locator('#weekMetric').click()
    page.wait_for_timeout(70)
    assert page.evaluate('window.__sent.slice(-1)[0]?.type')=='ALS_OPEN_PANEL'
    page.locator('button[aria-label="Send message"]').click()
    page.wait_for_timeout(250)
    act=page.evaluate('window.__storage.alsActivityV04')
    assert act and act['complexity']=='high' and act['status']=='recent-send'
    # Alternative ChatGPT turn wrappers should still recover user and assistant text.
    page.evaluate('''() => {
      const el=document.querySelector('[data-message-author-role]');el?.remove();
      const main=document.createElement('main');
      main.innerHTML='<div data-testid="conversation-turn-1"><div data-testid="user-message">Check Docker deployment configuration and verify the container health without any redeployment.</div></div><div data-testid="conversation-turn-2"><div data-testid="assistant-message">The Docker container was reported healthy, but no external verification has been performed.</div></div>';
      document.body.append(main);
    }''')
    snapshot=page.evaluate('''() => window.AILimitScopeConversationExtract.extract(document,'/c/test',null)''')
    assert len(snapshot['messages'])==2, snapshot
    assert snapshot['diagnostic']['userMessages']==1, snapshot
    assert snapshot['diagnostic']['assistantMessages']==1, snapshot
    page.close()
    print('Panel and widget browser smoke passed (simulated environment).')
    browser.close()
