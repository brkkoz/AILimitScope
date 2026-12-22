# Privacy policy: AI LimitScope for Chrome

Last updated: 23 December 2026 · [Türkçe](#gizlilik-politikası-türkçe)

AI LimitScope shows your ChatGPT usage limits and helps tasks finish within them. It has **no server, no account, no analytics and no ads**. The developer receives no data from it.

## What it handles, and why

| Data | Why | Where it goes |
|---|---|---|
| Usage percentages and reset times | To show limits, forecasts and alerts | Kept in your browser |
| Your ChatGPT sign-in session | To request your own usage from chatgpt.com, inside your open ChatGPT tab | Used for that request only. Never saved, never sent anywhere else |
| Your ChatGPT user or account ID | To keep accounts apart | Only a one-way SHA-256 hash is kept, in your browser |
| The prompt you are typing | To estimate its cost on your device | The text is not saved. Only its category, length and requested quantity are kept |
| Task signals (started, finished, level used, chat ID) | To learn what your tasks usually cost | Kept in your browser for up to 30 days |
| Text of the open chat | Read once when a limit runs out, to write a short continuation note | Kept in your browser (last 15 notes) |
| Address of that chat | To return to it after the reset | Kept in your browser |
| Whether you are at the computer (active, idle or locked) | To summarise what happened while you were away | Kept in your browser |
| Telegram bot token and chat ID, only if you add them | To send you alerts | Kept in your browser. Used only with Telegram |

Before you answer the first-run question, the extension does not read chat text to write notes and does not press or change anything in ChatGPT.

## What leaves your browser

- **chatgpt.com:** the usage request described above. The endpoint is unofficial and may change.
- **api.telegram.org, only if you connect Telegram:** alerts with limit percentages, reset times, the model level and task status go to your own bot. Prompts, chat text and continuation notes are never sent. Telegram stores these messages under its own [privacy policy](https://telegram.org/privacy).

Nothing else is sent anywhere. Data is not sold, not shared for advertising, not used for credit decisions, and not read by people.

## What it does on the ChatGPT page

If the rule you choose allows it, the extension lowers the effort level, and presses ChatGPT's own Continue button after a reset. If you press Stop in Telegram, it presses ChatGPT's own Stop button. It never sends a message for you.

## Your control

- **Limits:** change the rule at any time. "Ask me" turns automatic actions off.
- **Settings → Telegram → Disconnect** removes the bot token.
- **Settings → Export data** saves a copy without the Telegram token. The copy can include continuation notes, so treat it as private.
- **Settings → Clear data** deletes usage history, task data and notes. Removing the extension deletes everything it stored.

The use of information received by this extension adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use), including the Limited Use requirements.

This policy covers the Chrome Web Store edition. The developer edition on GitHub also has two optional helpers: a desktop badge that receives only the numbers it shows, and a Cloudflare helper in your own account that receives only alert times and short alert texts.

Changes to this policy are published on this page. Questions: [open an issue](https://github.com/brkkoz/AILimitScope/issues) (issues are public, so do not include private data).

AI LimitScope is not affiliated with or endorsed by OpenAI.

---

# Gizlilik politikası (Türkçe)

Son güncelleme: 23 Aralık 2026

AI LimitScope, ChatGPT kullanım limitlerinizi gösterir ve görevlerin bu limitler içinde bitmesine yardım eder. **Sunucusu, hesabı, analitiği ve reklamı yoktur.** Geliştiriciye hiçbir veri gelmez.

## Hangi veriyi neden kullanır

| Veri | Neden | Nereye gider |
|---|---|---|
| Kullanım yüzdeleri ve yenilenme saatleri | Limit, tahmin ve uyarı göstermek için | Tarayıcınızda kalır |
| ChatGPT oturumunuz | Kendi kullanımınızı, açık ChatGPT sekmenizin içinden chatgpt.com'dan istemek için | Yalnızca bu istekte kullanılır. Kaydedilmez, başka yere gönderilmez |
| ChatGPT kullanıcı veya hesap kimliğiniz | Hesapları birbirinden ayırmak için | Yalnızca geri çevrilemeyen SHA-256 özeti tarayıcınızda tutulur |
| Yazmakta olduğunuz prompt | Maliyetini cihazınızda tahmin etmek için | Metin kaydedilmez. Yalnızca türü, uzunluğu ve istenen adet tutulur |
| Görev sinyalleri (başladı, bitti, seviye, sohbet kimliği) | Görevlerinizin genelde ne harcadığını öğrenmek için | En fazla 30 gün tarayıcınızda tutulur |
| Açık sohbetin metni | Limit bittiğinde kısa bir devam notu yazmak için bir kez okunur | Tarayıcınızda kalır (son 15 not) |
| O sohbetin adresi | Yenilenmeden sonra oraya dönmek için | Tarayıcınızda kalır |
| Bilgisayar başında olup olmadığınız (etkin, boşta, kilitli) | Siz yokken olanları özetlemek için | Tarayıcınızda kalır |
| Eklerseniz Telegram bot token'ı ve chat ID | Size uyarı göndermek için | Tarayıcınızda kalır. Yalnızca Telegram ile kullanılır |

İlk açılıştaki soruyu cevaplamadan önce uzantı, not yazmak için sohbet metni okumaz; ChatGPT'de hiçbir şeye basmaz ve hiçbir ayarı değiştirmez.

## Tarayıcınızdan ne çıkar

- **chatgpt.com:** yukarıdaki kullanım isteği. Bu adres resmi değildir ve değişebilir.
- **api.telegram.org, yalnızca Telegram'ı bağlarsanız:** limit yüzdeleri, yenilenme saatleri, model seviyesi ve görev durumu kendi botunuza gider. Promptlar, sohbet metni ve devam notları asla gönderilmez. Telegram bu mesajları kendi [gizlilik politikasına](https://telegram.org/privacy) göre saklar.

Başka hiçbir yere veri gitmez. Veriler satılmaz, reklam için paylaşılmaz, kredi kararlarında kullanılmaz ve insanlar tarafından okunmaz.

## ChatGPT sayfasında ne yapar

Seçtiğiniz kural izin veriyorsa seviyeyi düşürür ve yenilenmeden sonra ChatGPT'nin kendi Continue butonuna basar. Telegram'da Durdur'a basarsanız ChatGPT'nin kendi durdurma butonuna basar. Sizin yerinize asla mesaj göndermez.

## Kontrol sizde

- **Limits:** kuralı istediğiniz zaman değiştirin. "Ask me" otomatik işlemleri kapatır.
- **Settings → Telegram → Disconnect** bot token'ını siler.
- **Settings → Export data** Telegram token'ı olmadan bir kopya kaydeder. Kopyada devam notları olabilir, bu yüzden özel tutun.
- **Settings → Clear data** kullanım geçmişini, görev verilerini ve notları siler. Uzantıyı kaldırmak sakladığı her şeyi siler.

Bu uzantının aldığı bilgilerin kullanımı, Sınırlı Kullanım şartları dahil [Chrome Web Store Kullanıcı Verileri Politikası](https://developer.chrome.com/docs/webstore/program-policies/limited-use)'na uygundur.

Bu politika Chrome Web Store sürümü içindir. GitHub'daki geliştirici sürümünde iki isteğe bağlı yardımcı daha vardır: yalnızca gösterdiği sayıları alan masaüstü rozeti ve kendi Cloudflare hesabınızda çalışan, yalnızca uyarı saatlerini ve kısa uyarı metinlerini alan yardımcı.

Değişiklikler bu sayfada yayınlanır. Sorular: [issue açın](https://github.com/brkkoz/AILimitScope/issues) (herkese açıktır, özel bilgi yazmayın).

AI LimitScope'un OpenAI ile bir bağlantısı yoktur.
