# AI LimitScope v1.7.0 — Kurulum ve canlı test listesi

## v1.7.0'da yeni: gösterge ChatGPT uygulamasının üstünde (Windows)
1. Eklentiyi 1.7.0'a güncelleyin (Chrome yeni izin için onay isteyebilir: "yerel uygulamalarla iletişim").
2. Panel → **Settings → Desktop mode**'u açın → **Install Windows helper**'a basın (tek tık).
3. Windows "bilgisayarınızı korudu" derse: Ek bilgi → Yine de çalıştır. Kendiliğinden kapanan "installed ✓" bildirimi çıkar.
4. Birkaç saniye içinde gösterge ChatGPT uygulamasının üst kenarında belirir. **Göstergeye tıklayınca tam panel açılır.**
Yardımcı programın yenisi geldiğinde panelde **Update helper** çıkar; tek tıkla güncellenir.
Kaldırmak: tepsi simgesine sağ tık → **Uninstall helper…**, ya da indirilen dosyaya yeniden çift tık → **No**.

## v1.6: ChatGPT masaüstü uygulaması kullananlar için
Limitler hesaba bağlıdır; masaüstü uygulamasında harcadığınız kullanım da eklentide görünür.
1. Panel → **Settings → ChatGPT desktop app** → **Desktop mode**'u açın. Arka planda sabitlenmiş bir chatgpt.com sekmesi açılır (öne gelmez). O sekmede oturumunuz açık olmalı.
2. Başlıktaki **⧉** veya **Open mini window** → sağ altta küçük pencere açılır: 5 saatlik %, haftalık %, sıfırlanma süreleri, haftalık tempo ve "● Running".
3. Mini pencerede **Keep on top** → pencere masaüstü uygulaması dahil her şeyin üstünde durur. Asıl küçük pencereyi simge durumuna küçültebilirsiniz; kapatırsanız üstteki görünüm de kapanır.
4. Chrome açık kalmalı (küçültülmüş olabilir). Chrome tamamen kapalıysa uyarıları Telegram + "bilgisayar kapalıyken" özelliği verir.

Masaüstü uygulamasında çalışmayanlar: yazarken "yeter mi?" ipucu, model değiştirme, görev algılama, checkpoint, yapıştırma (uygulama eklenti kabul etmiyor).


## v1.5.2'da yeni: limitinizi planlayan özellikler
| Özellik | Nerede | Nasıl çalışır |
|---|---|---|
| **Model bazlı maliyet** | Overview → Next prompt; Insights → Cost by model | Her görevin hangi modelle gönderildiği kaydedilir. Her modelde 2'şer görev bittikten sonra "Instant ~%2 · Thinking ~%6" görünür. Hafif model butonu tasarrufu yazar: "Switch to Instant · saves ~4%". |
| **Haftalık tempo** | Overview, kullanım kartlarının altı | Haftalık kalan ÷ sıfırlanmaya kalan gün = bugünkü payınız. Bugün ne kadar kullandığınız ve bu hızla limitin ne zaman biteceği. 12 saatlik veriden sonra *On track / Too fast* der. |
| **Sıfırlanınca devam et** | Tools → Resume after reset | Limit bitince (%2 ve altı) açık sohbetin checkpoint'i otomatik kaydedilir. Sıfırlanınca bildirim gelir; tıklayınca o sohbet açılır ve devam komutu mesaj kutusuna **yapıştırılır, gönderilmez**. Elle: *Save & remind me*, *Continue now*. Kapatmak için: Settings → *Auto-save chat when a limit runs out*. |

Canlı deneme: Thinking ve Instant ile ikişer kısa görev gönderin, yanıtlar bitsin → Insights → *Cost by model* dolmalı.


## v1.4.0: sade panel
Panel 4 sekmeye ayrıldı, açıklama yazıları kısaltıldı; renkler ve doku aynı.
| Sekme | İçinde ne var |
|---|---|
| **Overview** | 5 saatlik / haftalık kalan %, **Next prompt** (yeter mi?), 4 küçük kutu: Risk · Task · Plan · Runs out |
| **Insights** | Tüketim hızı ve grafik, mevcut görev ve risk, öğrenme durumu |
| **Tools** | Save Limit planı, Checkpoint, Lighter model |
| **Settings** | Limit uyarıları, Telegram, Bilgisayar kapalıyken uyarı, genel ayarlar |

- **Lighter model butonu bağlama duyarlı:** Overview'da yalnızca tahmin *Risky* veya *Won't fit* olduğunda çıkar. Yanıt akarken pasif olur ("Available when the reply finishes"). Tools sekmesinde her zaman elle kullanılabilir.
- **Telegram ve bilgisayar kapalıyken uyarı kartları:** 3 adımlı kurulum (adım tamamlandıkça yeşil ✓). Bağlandıktan sonra form gizlenir; yalnızca açma/kapama anahtarı, **Send test** ve **Disconnect** kalır. Bilgisayar kapalıyken kartı sıradaki uyarıları saatleriyle listeler.
- Başlıktaki nokta: yeşil = canlı, turuncu = eski veri, kırmızı = okunamıyor. Üzerine gelince ayrıntıyı gösterir.

## v1.3.0'da eklenenler
| Özellik | Nasıl görülür |
|---|---|
| **Yeter mi?** | ChatGPT'de yazmaya başlayın → widget'ın altında yeşil *Likely fits* / turuncu *Risky* / kırmızı *Unlikely to fit*. Kişisel öğrenme için önce **3 görevin tamamlanması** gerekir (tek başına çalışan ve yanıtı biten görevler). |
| **Görünen plan ilerlemesi** | ChatGPT yanıtında ✅/⬜ listesi veya "Step 3 of 7" varsa panelde **Visible plan: 2/4 steps**. ChatGPT'nin beyanıdır, doğrulanmış değildir. |
| **Tek tıkla hafif model** | Panel → **Tools → Lighter model** → onay. Yanıt akarken çalışmaz; çalışan görevi değiştirmez. |
| **Bilgisayar kapalıyken uyarı** | Panel → **Settings → Computer-off alerts** → **Guide** (~15 dk Cloudflare kurulumu) → adres + secret → **Connect**. |
| E-posta / WhatsApp | Kaldırıldı. |

---


## Güncelleme (verileriniz silinmeden)
1. `chrome://extensions` sayfasında AI LimitScope'u **Kaldır'a basmayın**.
2. Bu klasördeki tüm dosyaları, Chrome'un eklentiyi yüklediği klasörün üzerine kopyalayın (isterseniz önce yedek alın).
3. `chrome://extensions` → AI LimitScope → **Yenile (↻)**. Chrome yeni "scripting" iznini kendiliğinden kabul eder; yeni bir uyarı çıkmaz.
4. ChatGPT sekmesini yenilemenize **gerek yok** — eklenti açık ChatGPT sekmelerine kendini yeniden yükler.

## Neler düzeltildi
| Sorun | Durum |
|---|---|
| "Analyze current task" / "Capture current task" → *No substantial user request…* | Düzeltildi: panel başka bir sekme üzerinde açıksa da ChatGPT sekmesini bulur; okuyucu yoksa yükler; yeni ChatGPT sayfa yapısı ve Türkçe arayüz desteklenir |
| Panelde yanlış sürüm (v1.0.1) | Düzeltildi: sürüm manifest'ten okunur |
| Güncellemeden sonra kota "—" kalıyor | Düzeltildi: açık sekmelere okuyucu yeniden yüklenir |
| Chrome bildirimi gelmiyor | Teşhis eklendi: **Send test notification** butonu; eşik değişince hemen yeniden kontrol |
| Akıllı yenileme (30 sn / 1 dk / 5 dk) | Eklendi |
| Telegram bildirimleri (sadece arayüzdü) | Çalışıyor: kendi Telegram botunuzla, sunucusuz |

## Canlı test listesi (5 dakika)
1. ChatGPT'yi açın → widget'ta 5h/7d yüzdeleri **Refresh now'a basmadan** 20 sn içinde görünmeli.
2. Paneli açın → başlıkta **v1.5.0** yazmalı.
3. Bir sohbet açın (adres `chatgpt.com/c/...`) → **Tools** → **Analyze current task**. Görev hedefi sizin mesajınız olmalı ("devam et" değil).
4. Paneli `chrome://extensions` sekmesindeyken açıp aynı butona basın → yine son ChatGPT sohbetinizi okumalı.
5. **Settings** → **Test alert**. Bildirim görünmezse: Windows Ayarlar → Sistem → Bildirimler → **Google Chrome** açık olmalı; "Rahatsız etmeyin"/Odak kapalı olmalı.
6. Bir istek gönderin, yanıt akarken Overview'da **Task: Running** görünmeli; **Settings → General → Connection details** altında "Refresh: ~30 s (task running)" yazmalı.

## Telegram kurulumu (isteğe bağlı, ücretsiz)
Panel → **Settings → Telegram** kartındaki 3 adım:
1. **Open** → BotFather açılır → `/newbot` → bot token'ını kopyalayın.
2. Token'ı yapıştırın.
3. Yeni botunuza "merhaba" yazın → **Find** → **Connect Telegram** (Chrome `api.telegram.org` izni ister). Bağlanınca otomatik test mesajı gelir.

Token yalnızca bu tarayıcıda saklanır, **Export data** dosyasına dahil edilmez. Chrome kapalıyken bildirim gönderilemez (eklenti çalışmıyorsa izleme de yoktur).

## Hâlâ mümkün olmayanlar (dürüst sınırlar)
- Gizli Work/agent görevinin gerçek ilerleme yüzdesi: ChatGPT bunu dışarıya vermiyor.
- Bilgisayar kapalıyken canlı kota okuma: mümkün değil; kapalıyken uyarılar son ölçüme göre planlanır.
- Çalışan görevin modelini değiştirmek: mümkün değil; yalnızca bir sonraki mesaj değiştirilir.
- Model menüsü ChatGPT tarafından değiştirilirse "hafif model" butonu güncelleme isteyebilir.
- Kota verisi resmî olmayan bir ChatGPT uç noktasından gelir; OpenAI bunu değiştirirse okuma durabilir.

## Testler
- `node --test tests/*.test.js` → 128 test.
- `tests/chatgpt-fixture.html`: sahte ChatGPT sayfasında "Yeter mi?", plan ilerlemesi ve model değiştirmeyi dener.
- `tests/extract-fixture.html` ve `tests/panel-harness.html`: yerel bir sunucuyla açıldığında (ör. `python -m http.server`) sohbet okuyucu ve paneli sahte verilerle denetler.
