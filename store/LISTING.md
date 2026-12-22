# Chrome Web Store listing

Package: `node tools/build-store.mjs`, then zip the contents of `dist/store/`.

| Field | Value |
|---|---|
| Name | AI LimitScope — usage limits for ChatGPT |
| Category | Tools |
| Language | English (add Turkish as a second listing) |
| Visibility | Unlisted for the first test round |
| Privacy policy | https://github.com/brkkoz/AILimitScope/blob/main/PRIVACY.md |
| Support | https://github.com/brkkoz/AILimitScope/issues |

## Description (English)

Keep your ChatGPT tasks from stopping halfway.

AI LimitScope shows your 5-hour and weekly limits next to the chat and helps long tasks finish within them.

BEFORE YOU SEND
• See roughly how much of your limit a prompt may use
• Get a warning when a large job may not fit in what is left

WHILE IT RUNS
• 5-hour and weekly limits with reset times
• An estimate of when a limit may run out at your current pace
• An alert when you drop below the level you choose

WHEN THE LIMIT IS SHORT
You decide once what should happen:
• Finish the task: lower the effort level when needed, and press ChatGPT's own Continue button after the reset
• Only continue: leave the level alone and continue after the reset
• Ask me: do nothing automatically, just remind me

AWAY FROM THE COMPUTER (OPTIONAL)
Connect your own Telegram bot to get alerts, check the status, or tell a task to finish, continue or stop.

PRIVACY
No account, no server, no analytics. Your data stays in your browser. If you connect Telegram, alerts go to your own bot and never include your prompts or chats.

GOOD TO KNOW
• Chrome must stay open and the computer awake for a task to continue
• Costs are estimates and get better as you use it
• Usage comes from an unofficial ChatGPT endpoint, so it may stop working if ChatGPT changes
• The panel is in English; the first-run question and on-page warnings are also in Turkish

Independent project. Not affiliated with or endorsed by OpenAI. ChatGPT is a trademark of OpenAI.

## Description (Turkish)

ChatGPT görevlerin yarım kalmasın.

AI LimitScope, 5 saatlik ve haftalık limitini sohbetin yanında gösterir ve uzun görevlerin bu limitler içinde bitmesine yardım eder.

GÖNDERMEDEN ÖNCE
• Bir promptun limitinden yaklaşık ne kadar harcayabileceğini gör
• Büyük bir iş kalan limite sığmayacaksa uyarı al

GÖREV ÇALIŞIRKEN
• Yenilenme saatleriyle 5 saatlik ve haftalık limit
• Bu hızla limitin ne zaman bitebileceğine dair tahmin
• Seçtiğin sınırın altına düşünce uyarı

LİMİT YETMEYİNCE
Ne yapılacağına bir kez karar verirsin:
• Görevi bitir: gerekirse seviyeyi düşürür, yenilenince ChatGPT'nin kendi Continue butonuna basar
• Sadece devam ettir: seviyeye dokunmaz, yenilenince devam ettirir
• Bana sor: kendiliğinden bir şey yapmaz, hatırlatır

BİLGİSAYAR BAŞINDA DEĞİLKEN (İSTEĞE BAĞLI)
Kendi Telegram botunu bağla; uyarı al, durumu gör, göreve bitir, sürdür ya da dur de.

GİZLİLİK
Hesap yok, sunucu yok, analitik yok. Verilerin tarayıcında kalır. Telegram bağlarsan uyarılar kendi botuna gider; prompt ve sohbetlerin asla gönderilmez.

BİLMEN GEREKENLER
• Görevin devam etmesi için Chrome açık, bilgisayar uyanık kalmalı
• Maliyetler tahmindir, kullandıkça iyileşir
• Kullanım bilgisi ChatGPT'nin resmi olmayan bir adresinden okunur; ChatGPT değişirse çalışmayabilir
• Panel İngilizcedir; ilk soru ve sayfadaki uyarılar Türkçe de gösterilir

Bağımsız bir projedir. OpenAI ile bağlantısı yoktur. ChatGPT, OpenAI'nin ticari markasıdır.

## Single purpose

Help the user stay within their ChatGPT usage limits: show the limits, estimate what a prompt will use, alert when a limit is low, and continue a limited task after the reset according to the rule the user chose.

## Permission justifications

| Permission | Justification |
|---|---|
| `storage` | Keeps settings, usage history and task estimates in the browser. |
| `sidePanel` | Shows the limits, forecasts and settings in Chrome's side panel. |
| `notifications` | Tells the user when a limit is low, has run out or has reset. |
| `alarms` | Refreshes usage periodically and wakes the extension at the reset time. |
| `scripting` | Loads the extension's own packaged scripts into ChatGPT tabs that were already open at install or update. No remote code. |
| `idle` | Detects that the user is away, so events are collected into one summary on return. |
| `https://chatgpt.com/*` | Reads the user's own usage, shows the widget and cost estimate, and performs the action the user chose (lower the level, press Continue or Stop). |
| `https://api.telegram.org/*` (optional) | Requested only when the user connects their own Telegram bot for alerts. |

Remote code: **No.** All scripts are in the package.

## Data disclosure (Privacy tab)

Tick:
- **Authentication information:** the ChatGPT session is used in the page to read usage and is not saved; the Telegram bot token is saved locally if the user adds it.
- **Website content:** the prompt being typed is analysed locally; the open chat is read once when a limit runs out.
- **User activity:** task start and end, and whether the user is at the computer.

Certify all three statements (no sale, no unrelated use, no creditworthiness use).

## Notes for the reviewer

1. Sign in at chatgpt.com with any plan that shows usage limits, then click the toolbar icon.
2. Answer the question at the top of the panel. No automatic action happens before that.
3. Type a prompt in ChatGPT to see the estimate in the widget.
4. Telegram is optional and needs the reviewer's own bot.

## Images

| File | Size |
|---|---|
| `images/1-overview.png` … `images/5-telegram.png` | 1280×800 |
| `images/promo-small.png` | 440×280 |
| `extension/icons/icon128.png` | 128×128 |

All numbers in the images are sample data.
