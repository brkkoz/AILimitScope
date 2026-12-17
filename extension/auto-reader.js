/* v0.6.2 experimental, undocumented ChatGPT session-based reader.
 * Runs only on an already-open chatgpt.com tab. Never stores or messages credentials.
 * It does not open Settings, create invisible tabs, or bypass access restrictions. */
(() => {
  'use strict';
  if (globalThis.__ALS_AUTO_READER__) return;
  globalThis.__ALS_AUTO_READER__ = true;
  const P = globalThis.ALSUsageReader;
  let pending = null;
  const fail = (code, retryAfter = 0) => ({ok:false, code, retryAfter});
  async function readJSON(path, headers, signal) {
    const response = await fetch(path, {
      method:'GET', headers, credentials:'same-origin', cache:'no-store', redirect:'error', signal
    });
    if (response.status === 401) throw Object.assign(new Error('sign-in'), {code:'sign-in'});
    if (response.status === 403) throw Object.assign(new Error('access-denied'), {code:'access-denied'});
    if (response.status === 429) {
      const retry = response.headers.get('retry-after');
      const secs = retry && /^\d+$/.test(retry) ? Math.min(1800, Number(retry)) : 0;
      throw Object.assign(new Error('rate-limited'), {code:'rate-limited', retryAfter:secs});
    }
    if (!response.ok) throw Object.assign(new Error('unavailable'), {code:'unavailable'});
    if (!/application\/json/i.test(response.headers.get('content-type')||''))
      throw Object.assign(new Error('unsupported'), {code:'unsupported'});
    const text=await response.text();
    if (text.length>262144) throw Object.assign(new Error('unsupported'), {code:'unsupported'});
    try { return JSON.parse(text); }
    catch { throw Object.assign(new Error('unsupported'), {code:'unsupported'}); }
  }
  async function scopeHash(identity) {
    const bytes = new TextEncoder().encode(identity);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function readOnce() {
    if (location.origin !== 'https://chatgpt.com') return fail('wrong-origin');
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),18000);
    let token=null, session=null;
    try {
      session=await readJSON('/api/auth/session', {'Accept':'application/json'}, controller.signal);
      token=session?.accessToken;
      if (typeof token !== 'string' || token.length < 10 || token.length > 32768 || /[\r\n]/.test(token))
        return fail('sign-in');
      const uid=typeof session?.user?.id === 'string' ? session.user.id : '';
      const aid=typeof session?.account?.id === 'string' ? session.account.id : '';
      // Refuse to persist measurements without an account identity for isolation.
      if (!uid && !aid) return fail('missing-account-identity');
      if (aid.length>256 || /[\r\n]/.test(aid)) return fail('unsupported');
      const headers={'Accept':'application/json','Authorization':`Bearer ${token}`};
      if (aid) headers['ChatGPT-Account-Id']=aid;
      const payload=await readJSON('/backend-api/wham/usage', headers, controller.signal);
      if (!P.matchingAccount(session,payload)) return fail('account-mismatch');
      const observedAt=Date.now();
      const values=P.parse(payload,observedAt);
      if (!values) return fail('unrecognized-usage-format');
      // v1.5.2: the session sometimes omits account.id (after a reload, in Work/workspace
      // views). The scope is therefore the stable user id; the older uid|aid forms are
      // returned so the worker can recognise the same person and keep their history.
      const scope=await scopeHash(uid?`u:${uid}`:`a:${aid}`);
      const altScopes=uid?[await scopeHash(`${uid}|${aid}`),await scopeHash(`${uid}|`)]:[await scopeHash(`|${aid}`)];
      return {ok:true,at:observedAt,...values,scope,altScopes};
    } catch (e) {
      const known=['sign-in','access-denied','rate-limited','unavailable','unsupported','account-mismatch'];
      return fail(controller.signal.aborted?'timeout':known.includes(e?.code)?e.code:'network',e?.retryAfter||0);
    } finally {
      clearTimeout(timeout);
      token=null;session=null;
    }
  }
  chrome.runtime.onMessage.addListener((message,_sender,respond)=>{
    if (message?.type !== 'ALS_FETCH_USAGE') return;
    if (!pending) pending=readOnce().finally(()=>{pending=null;});
    pending.then(respond).catch(()=>respond(fail('network')));
    return true;
  });
  chrome.runtime.sendMessage({type:'ALS_READER_READY'}).catch(()=>{});
})();
