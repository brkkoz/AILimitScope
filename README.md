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

## Chrome Web Store edition

`node tools/build-store.mjs` writes the store edition to `dist/store/` (no helpers, fewer permissions). Listing texts are in
[`store/LISTING.md`](store/LISTING.md); `node tools/store-shots.mjs` renders the images with sample data.

## Privacy

Full policy: [`PRIVACY.md`](PRIVACY.md).

There is no server. If you connect Telegram, alerts go to your own bot, never chat text. Chat text is read only when you
ask for it, or once when a limit runs out, after you have answered the first-run question. The Telegram token and offline secret are never exported. The
Windows helper receives only the numbers it displays and has no network access.

## Mac and Safari

| | Windows | Mac (Chrome / Edge / Brave) | Safari |
|---|---|---|---|
| Extension (limits, panel, alerts) | ✓ | ✓ | test build (panel opens as a popup) |
| Badge on the ChatGPT desktop app | ✓ `windows-helper/` | ✓ `mac-helper/` | — |

- `mac-helper/`: Swift app that installs itself on first open and registers the native messaging host for Chrome, Edge, Brave, Chromium and Vivaldi. It follows the ChatGPT window via `CGWindowListCopyWindowInfo` (no Accessibility or Screen Recording permission) and has no network access. Build on a Mac with `bash mac-helper/build.sh`.
- `safari/`: `build-safari.sh` adapts the manifest (`safari_manifest.py`) and runs Apple's `safari-web-extension-converter`.
- `.github/workflows/build.yml` builds all of this on every push to `main`; pushing a `v*` tag publishes a release with the extension zip, both helpers and the Safari test build. The panel's "Install Mac helper" button downloads the Mac helper from the latest release.
- Signing and notarization: see `IMZALAMA.md` (Turkish). Tester instructions: `TESTCI_REHBERI_MAC.md`.
