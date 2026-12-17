# Bilgisayar kapalıyken uyarı — Cloudflare kurulumu (bir kez, ~15 dk)

**Nasıl çalışır:** Eklenti her kota okumasından sonra kendi Cloudflare Worker'ınıza gelecekteki uyarıların listesini gönderir: limit yenilenme saatleri, bulutta görev çalışırken tahmini bitiş, "görev çalışırken bağlantı kesildi". Worker her 5 dakikada bir kontrol eder ve zamanı gelen uyarıyı Telegram botunuza gönderir. Bilgisayarınız kapalı olsa bile gelir.

Worker'a sadece uyarı saatleri ve kısa metinleri gider. Sohbetleriniz, ChatGPT oturumunuz ya da şifreniz gitmez. Cloudflare'in ücretsiz planı yeterlidir.

**Ön koşul:** Panelde Telegram kurulumunu yapmış olun. Bot token'ı ve chat ID'si bu kurulumda tekrar lazım olacak.

## Yöntem A — Tarayıcıdan (komut satırı gerekmez)
1. https://dash.cloudflare.com adresinden ücretsiz hesap açın.
2. **Workers & Pages → Create → Create Worker** → adını `ai-limitscope-offline` yapın → **Deploy**.
3. **Edit code**'a basın, açılan dosyanın içeriğini tamamen silin ve bu klasördeki `worker.js` dosyasının içeriğini yapıştırın → **Deploy**.
4. Sol menü **Storage & Databases → KV → Create namespace** → adı `SCHEDULE`.
5. Worker'ınız → **Settings → Bindings → Add → KV namespace** → Variable name: `SCHEDULE`, namespace olarak az önce oluşturduğunuz `SCHEDULE`'ı seçin.
6. Worker → **Settings → Variables and Secrets** → **Add**, tür olarak **Secret** seçip üç değer ekleyin:
   - `TELEGRAM_BOT_TOKEN` → @BotFather'dan aldığınız token
   - `TELEGRAM_CHAT_ID` → paneldeki Telegram bölümünde bulduğunuz chat ID
   - `SHARED_SECRET` → AI LimitScope paneli → **Offline alerts** → **New secret** ile üretilen değer
7. Worker → **Settings → Trigger events → Add → Cron Triggers** → `*/5 * * * *` → kaydedin.
8. Worker'ın adresini kopyalayın (ör. `https://ai-limitscope-offline.KULLANICI.workers.dev`).
9. AI LimitScope paneli → **Alerts & settings → Offline alerts**:
   - adresi yapıştırın, aynı secret'ı girin
   - **Send offline alerts** anahtarını açın → **Save** (Chrome bu adres için izin ister) → **Test**
10. Telegram'a "Offline alerts are connected" mesajı gelmeli.

## Yöntem B — Komut satırıyla (Node.js gerekir)
```powershell
cd offline-worker
npx wrangler login
npx wrangler kv namespace create SCHEDULE   # çıkan id'yi wrangler.toml'a yapıştırın
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put SHARED_SECRET
npx wrangler deploy
```
Ardından Yöntem A'nın 9. ve 10. adımlarını uygulayın.

## Hangi uyarılar gelir?
| Uyarı | Ne zaman |
|---|---|
| 5 saatlik / haftalık limitin yenilendi | Yenilenme anında (yalnızca kalan kota %70'in altındaysa) |
| Limit yakında bitebilir | Öğrenme motoru güvenilir bir tahmin yapabiliyorsa, tahmini bitişten 10 dk önce |
| Görev çalışırken bağlantı kesildi | Görev çalışırken eklenti 45 dakika boyunca veri alamazsa (bilgisayar kapandıysa) |

Her yeni kota okumasında liste güncellenir. Örneğin bilgisayar açık kaldıysa "bağlantı kesildi" uyarısı iptal edilip ileri bir saate atılır.

## Sınırlar
- Worker kotanızı kendisi okuyamaz. Yalnızca bilgisayar kapanmadan önceki son ölçüme göre planlanmış uyarıları gönderir.
- Cloudflare'in ücretsiz KV yazma limiti günde 1000'dir. Eklenti yalnızca liste anlamlı şekilde değiştiğinde (en sık 3 dakikada bir) gönderim yapar, worker da yalnızca uyarı gönderdiğinde yazar. Bu limit fazlasıyla yeter.
