# AI LimitScope v1.7.0 — Feature status

| v1.7 feature | Status |
|---|---|
| Badge on the ChatGPT app (Windows helper, self-installing) | Works — checked on a real ChatGPT window; needs Chrome open; unsigned file triggers a SmartScreen prompt |
| Tray icon with tighter limit | Works |
| macOS dock helper | Not built (use the mini window) |


| v1.6 feature | Status |
|---|---|
| Desktop mode (pinned background tab) | Works — Chrome must stay open |
| Mini window | Works |
| Keep on top (Document Picture-in-Picture) | Works — confirmed by the user in Chrome |


| v1.5 feature | Status |
|---|---|
| Cost by model (Instant/Auto/Thinking/Pro) | Works — learned locally from finished tasks; picker label based |
| Weekly pace | Works — needs 12 h of readings for a forecast |
| Resume after reset (auto checkpoint, reminder, paste) | Works — prompt is pasted, never sent |


| Feature | Status | Notes |
|---|---|---|
| Compact draggable 5h/weekly usage widget | Working | Independent colors, reset countdown, position persistence |
| Automatic usage refresh | Working (experimental source) | Smart 30 s / 1 min / 5 min refresh; undocumented ChatGPT endpoint can change |
| Recovery after extension update | **Fixed** | Reader re-injected into open ChatGPT tabs; no manual tab refresh needed |
| Low-limit Chrome alerts | Working | Per-window thresholds, applied immediately, test button |
| Telegram alerts | **Working (own bot)** | Direct from browser to api.telegram.org; optional permission |
| Adaptive Learning / Live Burn Rate | Working | Account-level statistics, not task completion |
| Visible task send/response signals | Working | Includes current "Stop streaming" button |
| Contextual Save Limit | **Fixed** | Works from any active tab; current ChatGPT markup; Turkish UI |
| Smart Checkpoint | **Fixed** | Same capture fixes; saved locally on click |
| Version label | **Fixed** | Read from manifest |
| Codex-specific task metrics | Not available | The usage endpoint returns one shared 5h/weekly pool |
| **Will it fit? (pre-send estimate)** | **New** | Personal per-task cost learning; needs 3 completed tasks |
| **Visible plan progress** | **New** | From checklists/step counters shown by ChatGPT; reported, not verified |
| **Lighter model for next message** | **New** | Uses ChatGPT model menu; may need updates if ChatGPT changes its menu |
| **Offline alerts (computer off)** | **New** | Your Cloudflare Worker + Telegram; scheduled from the last reading |
| Hidden Work internal state | Not accessible | Only visible plan steps are counted |
| Switching a RUNNING task, Autopilot | Not implemented | Only the next message can be changed |
| Live quota reading while computer is off | Not possible | Offline alerts use the last reading |
