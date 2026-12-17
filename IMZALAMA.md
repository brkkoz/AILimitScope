# Mac sürümünü Apple ile imzalama (bir kez yapılır)

İmzasız Mac yardımcısı test için çalışır, ama kullanıcı "Yine de Aç" adımıyla uğraşır. Apple Developer hesabınızla imzalanıp Apple onayından geçtiğinde (notarization) çift tıklayıp **Aç** demek yeterli olur. Bunun için GitHub deposuna 5 gizli değer eklenir; derleme her seferinde otomatik imzalar.

GitHub'da: depo → **Settings → Secrets and variables → Actions → New repository secret**

| Ad | Ne |
|---|---|
| `MAC_CERT_P12` | "Developer ID Application" sertifikası (.p12), base64'e çevrilmiş hali |
| `MAC_CERT_PASSWORD` | .p12 dosyasının şifresi |
| `APPLE_ID` | Apple Developer hesabınızın e-postası |
| `APPLE_TEAM_ID` | developer.apple.com → Membership'te yazan 10 haneli Team ID |
| `APPLE_APP_PASSWORD` | appleid.apple.com → Giriş ve Güvenlik → **Uygulamaya özel parolalar**'dan oluşturulan parola |

## Mac olmadan Developer ID sertifikası almak (Windows'ta)
1. Git Bash'te bir anahtar ve istek dosyası oluşturun:
   `openssl req -new -newkey rsa:2048 -nodes -keyout devid.key -out devid.csr -subj "/CN=AI LimitScope"`
2. developer.apple.com → **Certificates** → **+** → **Developer ID Application** → `devid.csr` dosyasını yükleyin → `.cer` dosyasını indirin.
3. .p12'ye çevirin (bir şifre belirleyin):
   `openssl x509 -inform DER -in developerID_application.cer -out devid.pem`
   `openssl pkcs12 -export -legacy -inkey devid.key -in devid.pem -out devid.p12`
4. base64'e çevirip `MAC_CERT_P12` olarak yapıştırın:
   `base64 -w0 devid.p12`

`devid.key` ve `devid.p12` dosyalarını kimseyle paylaşmayın ve depoya eklemeyin.

Safari sürümünü App Store'a koymak ayrı bir adımdır (App Store Connect'te uygulama kaydı ve inceleme). Test sürümü bunu gerektirmez.
