# AI LimitScope: Mac test rehberi

Bu rehberi Mac kullanan test arkadaşlarınıza gönderebilirsiniz. İki ayrı test var; birini ya da ikisini birden yapabilirler. Toplam süre yaklaşık 10 dakika.

## Hazırlık
- macOS 11 (Big Sur) ya da daha yeni bir Mac
- ChatGPT Mac uygulaması (Test 1 için)
- Google Chrome (Test 1 için) ya da Safari (Test 2 için)

---

## Test 1: Chrome + ChatGPT Mac uygulaması üzerindeki gösterge

1. Size gönderilen **AI-LimitScope-v1.8.0.zip** dosyasını açın.
2. Chrome'da adres çubuğuna `chrome://extensions` yazın, sağ üstten **Geliştirici modu**nu açın.
3. **Paketlenmemiş öğe yükle**'ye basın ve zip'ten çıkan klasörü seçin.
4. Chrome'da chatgpt.com'a girin (giriş yapılmış olsun).
5. Sağ üstteki AI LimitScope simgesine basın → **Settings** → **Desktop mode**'u açın.
6. **Install Mac helper** butonuna basın. İndirme bitince Finder açılır.
7. **AI LimitScope Helper**'a çift tıklayın ve panelde gösterilen resimdeki gibi **Aç**'a basın.
   - Mac "açılamıyor" derse: **Sistem Ayarları → Gizlilik ve Güvenlik** → aşağıda **Yine de Aç**.
8. "Installed ✓" mesajını görünce ChatGPT Mac uygulamasını açın.

**Kontrol edin ve bize yazın:**
- [ ] ChatGPT penceresinin üst ortasında küçük bir gösterge (5h ve 7d yüzdeleri) çıktı mı?
- [ ] Pencereyi sürükleyince gösterge pencereyle birlikte gidiyor mu?
- [ ] Pencereyi küçültünce ya da başka bir uygulamaya geçince gösterge gizleniyor mu?
- [ ] Göstergeye tıklayınca AI LimitScope paneli açılıyor mu?
- [ ] Ekranın üstündeki menü çubuğunda bir yüzde görünüyor mu?
- [ ] Göstergeyi sürükleyip başka bir yere koyunca orada kalıyor mu?

Sorun olursa ekran görüntüsü ve Mac modelinizi (Apple menüsü → Bu Mac Hakkında) gönderin.

**Kaldırmak için:** göstergeye sağ tıklayın → **Uninstall helper…**

---

## Test 2: Safari

Bu sürüm Apple tarafından imzalanmamış bir test sürümü; bu yüzden Safari'de bir ayar açmak gerekiyor.

1. Size gönderilen **AI-LimitScope-Safari.zip** dosyasını açın; çıkan **AI LimitScope** uygulamasını **Uygulamalar** klasörüne taşıyın ve bir kez açın (sağ tık → **Aç**).
2. Safari → **Ayarlar → Gelişmiş** → en altta **Web geliştiricileri için özellikleri göster**'i işaretleyin.
3. Safari → **Ayarlar → Geliştirici** → **İmzalanmamış genişletmelere izin ver**'i işaretleyin (Mac şifrenizi sorabilir).
4. Safari → **Ayarlar → Genişletmeler** → **AI LimitScope**'u işaretleyin ve chatgpt.com için izin verin.
5. Safari'de chatgpt.com'a girin, bir mesaj yazın.

**Kontrol edin ve bize yazın:**
- [ ] Araç çubuğundaki AI LimitScope simgesine basınca panel açılıyor mu?
- [ ] 5 saatlik ve haftalık limitler görünüyor mu?
- [ ] Sayfayı yenileyince değerler korunuyor mu?

Not: "İmzalanmamış genişletmelere izin ver" ayarı Safari her kapandığında kapanır; testi tekrar yaparken yeniden işaretlemek gerekir.
