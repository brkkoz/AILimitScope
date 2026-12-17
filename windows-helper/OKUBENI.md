# AI LimitScope Windows helper 1.1 — kaynak kod

Kullanıcıya giden dosya eklentinin içindedir: `helper/AI-LimitScope-Windows-Helper.exe`
(panelde Settings → Desktop mode → Download Windows helper).

- Çift tıklayınca kendini kurar: `%LOCALAPPDATA%\AILimitScope`'a kopyalanır, Chrome/Edge/Brave
  profillerinden AI LimitScope kimliğini bulur, tarayıcıya kaydolur (yalnızca bu kullanıcı, yönetici gerekmez).
- Tekrar çift tıklayınca: güncelle/onar ya da kaldır. Tepsi menüsünde de "Uninstall helper…" var.
- Chrome başlattığında göstergeyi ChatGPT penceresine yapıştırır; pencere olaylarını Windows'tan alır (yoklama yok).
- İnternete bağlanmaz, ChatGPT uygulamasına hiçbir şey enjekte etmez.

Derleme: `build.cmd` (Windows'la gelen .NET Framework C# derleyicisi), sonra exe'yi
`AI-LimitScope-v1.7.0/helper/AI-LimitScope-Windows-Helper.exe` olarak kopyalayın.
Test bayrakları: `--demo`, `--target=Uygulama`, `--render=dosya.png`, `--install --quiet --no-registry --dest=… --prefs-base=…`,
ortam değişkeni `LIMITSCOPE_DOCK_LOG=dosya` (konum günlüğü).

Satış öncesi: dosyayı bir kod imzalama sertifikasıyla imzalayın; SmartScreen uyarısı ancak böyle kalkar.
