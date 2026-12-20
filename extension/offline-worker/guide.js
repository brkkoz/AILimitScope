'use strict';
// Setup guide for the optional "alerts while the computer is off" helper.
// Copy buttons fill the values in for the user; nothing here is sent anywhere.
(()=>{
  const TR={
    title:'Bilgisayar kapalıyken uyarı',
    lead:'AI LimitScope normalde sana yalnızca bilgisayarın ve Chrome açıkken mesaj atabilir. Bu ücretsiz yardımcı Cloudflare üzerinde çalışır ve planlanan Telegram uyarılarını (ör. “5 saatlik limitin yenilendi”) bilgisayarı kapattıktan sonra da gönderir.',
    f1:'Tek seferlik kurulum, yaklaşık 15 dakika, kod bilgisi gerekmez.',
    f2:'Cloudflare’in ücretsiz planı yeterli.',
    f3:'Yardımcıya yalnızca uyarı saatleri ve kısa metinler gider. Sohbetlerin, ChatGPT oturumun ya da şifrelerin asla gitmez.',
    tgMissing:'Önce AI LimitScope panelinde Telegram’ı bağla (Settings → Telegram). Bu yardımcı aynı bot üzerinden mesaj gönderir.',
    s1:'Ücretsiz Cloudflare hesabı aç',s1b:'Cloudflare’i aç',
    s2:'Yardımcıyı oluştur',
    s2p:'<b>Workers &amp; Pages → Create → Create Worker</b> yolunu izle. Adını <code>ai-limitscope-offline</code> yap ve <b>Deploy</b>’a bas.',
    copyName:'Adı kopyala',
    s3:'Yardımcının kodunu yapıştır',
    s3p:'<b>Edit code</b>’a bas, editördeki her şeyi sil, kodu yapıştır ve <b>Deploy</b>’a bas.',
    copyCode:'Kodu kopyala',
    s4:'Depolama ekle',
    s4p:'Sol menüde <b>Storage &amp; Databases → KV → Create namespace</b>, adı <code>SCHEDULE</code>. Sonra worker’ını aç → <b>Settings → Bindings → Add → KV namespace</b>: variable name <code>SCHEDULE</code>, namespace <code>SCHEDULE</code>.',
    s5:'Üç gizli değer ekle',
    s5p:'Worker → <b>Settings → Variables and Secrets → Add</b>, tür olarak <b>Secret</b>. Her adı değeriyle birlikte ekle:',
    copyNameShort:'Adı kopyala',copyValue:'Değeri kopyala',
    s5n:'Değerler Telegram kurulumundan geliyor; gizli anahtar senin için üretildi ve panelde de dolduruldu.',
    s6:'5 dakikada bir çalıştır',
    s6p:'Worker → <b>Settings → Trigger events → Add → Cron Triggers</b>, zamanlamayı yapıştır ve kaydet.',
    s7:'Panelde bağla',
    s7p:'Worker’ının adresini kopyala (<code>.workers.dev</code> ile biter). AI LimitScope panelinde <b>Settings → Alerts while the computer is off</b> kısmını aç, adresi yapıştır ve <b>Connect</b>’e bas. Chrome bir kez izin ister. Telegram’a gelen test mesajı çalıştığını gösterir.',
    whichH:'Hangi uyarılar gelir?',
    w1:'5 saatlik ya da haftalık limitin yenilendi (yalnızca %30’dan fazlasını kullandıysan).',
    w2:'Limit yakında bitebilir (tahmin güvenilirse 10 dakika önce).',
    w3:'Görev çalışırken bağlantı kesildi (45 dakika veri gelmezse).',
    limit:'Yardımcı kullanımını kendisi okuyamaz; bilgisayar kapanmadan önceki son okumaya göre planlananları gönderir.',
    copied:'Kopyalandı',noValue:'Bu değer yok. Önce panelde Telegram’ı bağla.',codeFail:'Kod okunamadı.'
  };
  const EN={copied:'Copied',noValue:'Not available yet. Connect Telegram in the panel first.',codeFail:'Couldn’t read the code.'};
  const tr=/^tr\b/i.test(navigator.language||'');
  const T=k=>tr?TR[k]:EN[k];
  if(tr){document.documentElement.lang='tr';document.title='AI LimitScope · Bilgisayar kapalıyken uyarı';
    for(const el of document.querySelectorAll('[data-t]')){const v=TR[el.dataset.t];if(v)el.innerHTML=v;}}

  const values={name:'ai-limitscope-offline',kv:'SCHEDULE',cron:'*/5 * * * *',
    tokenName:'TELEGRAM_BOT_TOKEN',chatName:'TELEGRAM_CHAT_ID',secretName:'SHARED_SECRET'};
  async function load(){
    const s=await chrome.storage.local.get(['alsTelegramV12','alsOfflineV13','alsOfflineDraftV111']);
    const tg=s.alsTelegramV12||{};
    values.token=tg.botToken||'';values.chat=tg.chatId?String(tg.chatId):'';
    let secret=s.alsOfflineV13?.secret||s.alsOfflineDraftV111?.secret||'';
    if(!secret){const b=new Uint8Array(24);crypto.getRandomValues(b);secret=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');
      await chrome.storage.local.set({alsOfflineDraftV111:{secret,at:Date.now()}});}
    values.secret=secret;
    document.getElementById('tgMissing').hidden=!!(values.token&&values.chat);
  }
  const toast=document.getElementById('toast');let tt=0;
  function say(msg){toast.textContent=msg;toast.hidden=false;clearTimeout(tt);tt=setTimeout(()=>{toast.hidden=true;},1800);}
  document.addEventListener('click',async e=>{
    const b=e.target.closest('[data-copy]');if(!b)return;
    let v=values[b.dataset.copy];
    if(b.dataset.copy==='code'){try{v=await (await fetch('worker.js')).text();}catch(_){say(T('codeFail'));return;}}
    if(!v){say(T('noValue'));return;}
    await navigator.clipboard.writeText(v);
    b.classList.add('done');setTimeout(()=>b.classList.remove('done'),1500);say(`✓ ${T('copied')}`);
  });
  load().catch(()=>{});
})();
