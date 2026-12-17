# AI LimitScope

Chrome extension that tracks ChatGPT's 5-hour and weekly usage limits locally, warns before a
task runs out, plans the next prompt, and saves checkpoints. Optional extras: Telegram alerts,
alerts while the computer is off (Cloudflare Worker), and a badge on the ChatGPT desktop app (Windows).

> Experimental. Reads usage from an **undocumented** ChatGPT endpoint that may change at any time.
> Not affiliated with or endorsed by OpenAI. "ChatGPT" is a trademark of OpenAI.

## Repository layout

| Folder | What it is |
|---|---|
| [`extension/`](extension/) | The Chrome extension (Manifest V3). Load this folder via `chrome://extensions` → Developer mode → **Load unpacked**. |
| [`extension/offline-worker/`](extension/offline-worker/) | Optional Cloudflare Worker for alerts while Chrome is closed. |
| [`windows-helper/`](windows-helper/) | Source of the Windows helper that docks a badge on the ChatGPT desktop app. The built file ships as `extension/helper/AI-LimitScope-Windows-Helper.exe`. |

## Install (development)

1. `chrome://extensions` → enable **Developer mode** → **Load unpacked** → choose `extension/`.
2. Open the side panel from the toolbar icon. Sign in at chatgpt.com in the same Chrome profile.
3. Windows, optional: Settings → **Desktop mode** → **Install Windows helper**.

Details (Turkish): [`extension/KURULUM_VE_TEST.md`](extension/KURULUM_VE_TEST.md) · changes: [`extension/CHANGELOG.md`](extension/CHANGELOG.md).

## Tests

```bash
cd extension
node --test tests/*.test.js
```

Building the Windows helper: `windows-helper\build.cmd` (uses the C# compiler included with Windows), then copy
`windows-helper\LimitScopeDock.exe` to `extension\helper\AI-LimitScope-Windows-Helper.exe`.

## Privacy

Everything stays on the device. Chat text is read only when you ask for it (or, if enabled, once when a
limit runs out to save a checkpoint). The Telegram token and offline secret are never exported. The
Windows helper receives only the numbers it displays and has no network access.
