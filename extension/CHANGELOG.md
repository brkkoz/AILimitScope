# AI LimitScope v1.10.0

Decide once; it acts while you are away and tells you what happened.

## 1.12.3
- Fixed: if ChatGPT rebuilt its page after loading, the limit widget disappeared until the tab was refreshed. It now comes back by itself within about two seconds.

## 1.12.2
- When the limit runs out but no task was running, nothing is reported at the reset. The Continue button is still pressed if ChatGPT shows one.
- If ChatGPT shows no Continue button, the message says so without claiming a task is waiting, and the page is reloaded at most once.

## 1.12.1
- Fixed: with "Finish the task", the level was not lowered after a reply below your limit if it had never been lowered before.

## 1.12.0
- Chrome Web Store edition: `node tools/build-store.mjs` builds it without the desktop badge helper, the Cloudflare helper and the `nativeMessaging`/`downloads` permissions.
- Automatic actions now start only after the first-run question is answered, and no answer is preselected. Before that, no chat is read, no level is lowered and Continue is not pressed.
- The reset reminder no longer includes the task summary (taken from the chat) in the Telegram message.
- Clear data also removes the away log and Telegram task choice.
- New clean icon, shorter name and description, privacy policy (`PRIVACY.md`), and the empty space on Overview is gone.

## 1.11.0
- New **Limits** tab (Overview · Insights · Limits · Settings) holds the rule and thresholds.
- Save now shows a clear saved state: the button turns green ("✓ Saved") and a banner states the active rule. Edits are kept until saved, and a background refresh no longer overwrites them.
- "Computer-off alerts" is renamed "Alerts while the computer is off", explained in one sentence, marked Optional, collapsed, and only shown once Telegram is connected.
- The setup guide is a proper page (Turkish/English) with copy buttons for the code, the Telegram values, a generated secret and the schedule. It replaces the raw Markdown file that showed broken characters.

## Added
- **One question at first start.** "If your limit runs short, what should I do?" — Finish the task (recommended) · Only continue · Ask me — plus your limits. Asked once; changeable in Settings or from Telegram.
- **Away mode.** When there has been no keyboard or mouse for 5 minutes, or the screen is locked, nothing is asked on screen: your rule applies. With "Finish the task" the level is also lowered after a reply when the limit got tight.
- **"While you were away" summary** on return (notification, Telegram and the Overview): limit ran out, continued at reset, level changed and back, reply finished.
- **Telegram buttons.** Low-limit and limit-out messages come with ✅ Finish the task · ▶ Leave it, continue · ⏸ Stop · 📊 Status. Send /status anytime; ⚙ Rule changes the default. Only your own chat is obeyed, only from this fixed menu; no free text ever reaches ChatGPT. If you don't answer, your rule applies.
- New permission: idle (to tell whether you are at the computer).

## Removed (less clutter)
- The Tools tab: Checkpoint (copy/paste) and Save Limit plan. Continue-after-reset and Efficient use status moved to Overview.
- Overview "Next prompt" card (the same line is on the ChatGPT page) and the Plan tile.
- Insights "Current task" (signals, feedback buttons) and "Learning" (sample counts, error rates).
- Settings switches "Automatic usage monitoring", "Auto-save chat" and "Keep me above my limits": replaced by the single rule.

# AI LimitScope v1.9.0

The app handles efficient use; the user only sets their limits.

## Changed
- **Keep me above my limits, automatically.** When a prompt would take you below your own limits (or would not fit), the model or effort is lowered for it as soon as you stop typing, and the widget says what changed with one **Undo**. Your own setting comes back when the limit is comfortable again. You still press Send yourself. Turned on by default; one switch in Settings.
- **Information on request.** The widget shows one short line ("This prompt ~6% · ~18% left after"); tap it for the cost at every level and what the estimate is based on.
- **My limits** is now the first box in Settings. Your limits steer the automatic efficiency even when notifications are off.
- Switching back now returns to your exact level (e.g. Max, not Extra High).

# AI LimitScope v1.8.3

## Changed
- **The task goes on by itself after the reset.** When the limit runs out mid-task, AI LimitScope remembers that chat; at reset it presses ChatGPT's own Continue button there (in a background tab, without taking focus). Nothing is typed. If ChatGPT shows no Continue button it tries again a few times, then falls back to a notification. No switch to turn on: the card only shows the status. Chrome must stay open.
- **Large batches are priced per item.** "1000 tane hayvan görseli hazırla" used to look like ~1% because past media tasks were small. The number of outputs is now read (1000, 1.000, "bin", "500 products"; years are ignored) and the cost is per item × count, learned from your own sized tasks, with a labelled general value until then. When no level fits, the page says to split the job instead of offering a lower level.
- The "won't fit" warning comes before the alarm warning.

# AI LimitScope v1.8.2

## Added
- **Cost preview before you send.** While you type, the widget on the ChatGPT page shows what the prompt will likely cost ("~6% of the 5-hour limit"), what is left afterwards, and the cost at every level (Max · High · Medium · Low). Estimates come from your own finished tasks; until there are 3, a cautious general estimate is shown and labelled as such.
- **Warning based on your own alarm.** If the prompt would take you below the limit alarm you set (or may not fit at all), the widget says so and offers "Send anyway" or "Send with High · ~4%". Choosing the lower level switches it for you.
- **Finish mode.** After a lower level was chosen from the warning, AI LimitScope watches the limit: it lowers one more step after a reply if the limit gets tight, and returns to your own setting when the limit is comfortable again (for example after the reset). It never sends anything and never changes the level while a reply runs or while you are typing. The Tools card shows it and can turn it off and restore your setting.
- Warnings on the ChatGPT page are in Turkish or English, following the browser language.

## Changed
- The "Save Limit plan" card is retired: its generic steps did not help; the cost preview and Finish mode replace it.

# AI LimitScope v1.8.1

## Changed
- **Lighter model, aimed at Work.** The switch is only suggested when a lighter model or effort level saved at least 3 points of the 5-hour limit on your own past tasks. Normal chat barely uses the limit, so the old "saves ~1%" suggestion is gone.
- The Tools card no longer looks idle: it always says why it is or isn't suggesting a switch ("normal chat barely uses your limit", "you're already on the most economical setting", or the saving), and "Switch anyway" stays available.
- **Work's effort slider.** The "6.2 Sol High" style button in Work is now recognized, each effort level (Low, Medium, High, Extra High, Max) is learned separately, and the switch moves the effort slider to the left (down to the level that saved the most, or one step). Only a slider opened by that click is touched.
- The Work button ("6.3 Astra Max") is found even when it sits outside the message box, and the card names your current setting. ChatGPT now has one screen for chat and Work, so the old "normal chat" wording is gone.
- Switching asks inside the button ("Click again to switch") instead of a browser dialog, and the card refreshes the setting's name right after a switch.
- When Plan or Checkpoint can't read the conversation, a "Copy page structure (no message text)" button copies the page layout so support for a new ChatGPT layout can be added.
- **Plan and Checkpoint read the new ChatGPT screen again.** The new layout keeps a hidden, empty page next to the conversation; the extension read that one ("0 messages"). It now reads the area that actually shows text. Messages in the new layout (user bubbles and reply bodies) are recognized.
- Suggestions use the name shown in ChatGPT's picker (for example "GPT-6.2 Sol Low" in Work) instead of a generic "Instant".

# AI LimitScope v1.8.0

## Added
- **Mac badge.** Chrome, Edge or Brave on a Mac now offer "Install Mac helper": a small app that shows the same badge on top of the ChatGPT Mac app, follows its window, opens the panel on click and adds a menu-bar item. It installs itself on first open (no admin), finds the extension automatically, and needs no Accessibility or Screen Recording permission. It has no network access.
- **Picture guide for macOS** ("Open" / Privacy & Security → "Open Anyway"), shown like the Windows one.
- **Safari test build.** The extension works without a side panel: in Safari the toolbar button opens the panel as a popup. `safari/build-safari.sh` converts it into a Safari app with Apple's converter.
- **Automatic builds.** GitHub Actions builds the Mac helper, the Safari app and the Windows helper; tagging `v*` publishes them as a release. With Developer ID secrets set, the Mac helper is signed and notarized.

# AI LimitScope v1.7.1

## Added
- **Picture guide for the Windows warning.** Next to "Install Windows helper" the panel shows a small copy of the blue "Windows protected your PC" window with **1 More info → 2 Run anyway** highlighted and "Don't run" crossed out, in the user's Windows language (Turkish and English wording), so users don't cancel the install by mistake.

# AI LimitScope v1.7.0 — Badge on the ChatGPT desktop app (Windows)

## Added
- **Badge on the ChatGPT app.** With Desktop mode on (Windows), a small badge sits on the top edge of the ChatGPT app window: 5-hour and weekly %, 5-hour reset countdown, a live/running dot. It follows the window, hides when the app is minimised, can be dragged (position remembered). **Click it to open the full AI LimitScope panel** in a small window next to it (clicking the tray icon does the same); right-click for options. A tray icon shows the tighter limit as a number.
- **One-click setup.** Settings → Desktop mode → **Install Windows helper**: the extension downloads the bundled helper and runs it (Windows shows one "Run anyway?" prompt until the file is code-signed). The helper installs itself for the current user (no admin), finds the AI LimitScope extension ID in Chrome/Edge/Brave profiles on its own, and the extension picks it up automatically within ~30 s. No zip, no script, no ID to paste, no "Check" button. A newer bundled helper is offered as **Update helper** (one click, installs silently with a self-closing confirmation). The tray menu has "Uninstall helper…".
- **Light on the PC.** The helper reacts to Windows window events instead of polling (~0.2% of one CPU core while idle, ~36 MB memory).
- New permissions: `nativeMessaging` ("Communicate with cooperating native applications"), `downloads` and `downloads.open` (to run the helper installer with one click).

## Privacy
- The helper receives only the numbers it shows; never chats, titles or URLs (enforced by a test). It has no network access, does not read or change the ChatGPT app (window events are received out of context), and writes only to `%LOCALAPPDATA%\AILimitScope` and its per-user browser registration.

## Fixed
- Turning a setting on no longer shows a stray "Desktop mode off" message.

## Tests
- 128 Node tests (10 new). Helper checked on real windows: follows moves, hides on minimise, stays directly above the app; self-install checked against sample Chrome/Edge profiles and found the real extension.

# AI LimitScope v1.6.0 — Desktop app mode

## Added
- **For people who use the ChatGPT desktop app.** Usage limits are per account, so usage in the app is visible to the extension as long as Chrome can read your account.
- **Desktop mode** (Settings → ChatGPT desktop app): keeps one pinned chatgpt.com tab in the background (opened without taking focus, kept from being unloaded to save memory) so limits keep updating while you work in the app. Re-opened at most every 10 minutes if closed and the mode is on.
- **Mini window** (header ⧉ button or Settings): a small 300×228 window in the bottom-right corner with 5-hour and weekly %, reset countdowns, weekly pace and a "Running" marker. **Keep on top** puts it above every window, including the ChatGPT app (Chrome Document Picture-in-Picture). The window title also shows "23% · 40%" for the taskbar.
- "Open ChatGPT" status now points to Desktop mode.

## Not possible in the desktop app
- Typing hint, model switch, task detection, checkpoints and paste need the ChatGPT web page; the desktop app does not accept extensions.

## Tests
- 118 Node tests (5 new: pinned background tab, reuse/wake of an existing tab, never opened when off, web pages cannot trigger it, mini window reads storage only). `tests/mini-harness.html` for a visual check.

# AI LimitScope v1.5.2 — History no longer resets

## Fixed
- **Learning dropped to 0 after a page refresh.** The account fingerprint combined user id + account id, but ChatGPT's session sometimes omits the account id (after a reload, in Work/workspace views). The fingerprint then changed, the extension treated it as a different account and deleted the history. The fingerprint is now the stable user id; older fingerprints of the same person are recognised and their history is re-labelled, not deleted.
- A real switch to another account no longer deletes anything: each account's readings and task history are parked locally (up to 3 accounts) and restored when that account is used again. Data is still never mixed between accounts. *Clear data* also removes the parked history.

## Tests
- 113 Node tests (same-user fingerprint change keeps history; account switch parks and restores).

# AI LimitScope v1.5.1 — Work task detection fix

## Fixed
- **Task stayed "Idle" while a Work task ran.** A prompt sent from a new chat moves to `/c/<id>` once ChatGPT starts it; the extension lost track of it. The task now keeps one id across that change, so its start, running state and end (and its cost) are recorded.
- A reply or Work task that was already running when the page/extension loaded is now detected.
- New ChatGPT UI: plain "Stop"/"Durdur" button in the composer is recognised; the model pill in the composer (e.g. "GPT-6.2 Sol High") is used for cost-by-model and the lighter-model button. Reasoning effort in the label counts: High → Thinking tier, Low → light tier.

## Tests
- 112 Node tests; new `tests/work-fixture.html` mimics the new Work UI (URL change, plain Stop button, composer model pill).

# AI LimitScope v1.5.0 — Planning release

## Added
- **Cost by model**: every task now remembers which ChatGPT model it was sent with (Instant / Auto / Thinking / Pro, from the model picker label). The panel learns the median cost of one task per model and shows it in the *Next prompt* card ("Instant ~2% · Thinking ~6%") and in Insights → *Cost by model*. The lighter-model button shows the expected saving ("Switch to Instant · saves ~4%"). "Will it fit?" now prefers your past tasks on the same model.
- **Weekly pace**: under the usage cards — today's share of the weekly limit (what's left ÷ days to reset), what you used today, and at the recent rate when it runs out vs. the reset ("Too fast · Runs out Thu 20:57 · reset Fri 04:03").
- **Resume after reset**: when a limit is used up (≤ 2% left) and a conversation is open, a checkpoint is saved automatically and a reminder is set for the reset. At reset a Chrome notification (and Telegram, via the computer-off worker when it is on) appears; clicking it opens that chat and pastes the continuation prompt into the message box. **It is never sent automatically.** Manual *Save & remind me* and *Continue now* in Tools; setting *Auto-save chat when a limit runs out*.
- The computer-off worker gets one "limit reset — continue" message instead of the generic reset message; no chat content is sent to it.

## Tests
- 111 Node tests (9 new: model tiers, cost by model, same-model fit, weekly pace, auto checkpoint + reminder, paste on click, setting respected, worker schedule).

# AI LimitScope v1.4.0 — Calm panel release

## Changed
- **Panel redesigned into 4 tabs** (Overview · Insights · Tools · Settings) with far less text; same colours and texture.
- Overview: usage cards, **Next prompt** card, and four compact tiles (Risk, Task, Plan, Runs out). Header shows a single status dot instead of a sentence.
- **Lighter model is context-aware**: the Overview shortcut appears only when the next prompt is *Risky* / *Won't fit*; while a reply streams both buttons are disabled with "Available when the reply finishes". A manual version lives in Tools.
- **Telegram card**: icon, status pill and a 3-step setup (Open BotFather → paste token → Find chat → Connect, with an automatic test). Once connected the form collapses to a switch, *Send test* and *Disconnect*.
- **Computer-off alerts card**: same 3-step style; *Guide* opens the bundled setup guide; when on it lists upcoming alerts with times.
- Shorter result messages for Save Limit plan, Checkpoint and alerts.

## Tests
- 102 Node tests (5 new: every panel element exists, tab/page pairing, no email/WhatsApp, lighter-model gating, secrets excluded from export).

# AI LimitScope v1.3.0 — "Will it fit?" release

## Added
- **Will my next prompt fit?** While you type in ChatGPT, the widget and panel show *Likely fits / Risky / Unlikely to fit*, based on what similar tasks cost **you** before (learned locally from tasks that ran alone and finished; same category first, then same complexity, then all tasks). Needs 3 learned tasks.
- **Visible plan progress**: counts the checklist / "Step 3 of 7" / [x] items ChatGPT shows in its latest reply ("2/4 steps"). Labelled as reported progress, never verified.
- **Use a lighter model for my next message**: one click (with confirmation) opens ChatGPT's model menu and picks the lightest option (e.g. Thinking → Instant). Refuses while a reply is streaming; never changes a running reply.
- **Offline alerts (computer off)**: the extension sends your own free Cloudflare Worker a schedule (limit resets, predicted depletion while a cloud task runs, "went offline during a task"); the worker delivers due alerts to your Telegram bot. Worker code + Turkish setup guide in `offline-worker/`.
- Setting: show/hide the "Will it fit?" hint.

## Removed
- Email and WhatsApp channel placeholders.

## Tests
- 97 Node tests (10 new: task-cost learning, fit verdicts, plan progress, worker auth/delivery).
- `tests/chatgpt-fixture.html`: fake ChatGPT page exercising the widget hint, plan progress and model switch.

# AI LimitScope v1.2.0 — "Make everything work" release

## Fixed
- **Analyze current task / Capture current task failing with "No substantial user request…"**
  - The panel now finds the ChatGPT tab even when the side panel is opened over another tab (e.g. `chrome://extensions`).
  - If the ChatGPT tab was opened before the extension was installed/reloaded, the reader is injected on demand (`scripting` permission) instead of failing silently.
  - Conversation capture supports current ChatGPT markup: `article[data-turn]`, screen-reader headings ("You said:", "ChatGPT said:", Turkish "Şunu dedin:"), nested wrappers; sidebar text is never captured.
  - Clear, specific error messages (no ChatGPT tab / tab not reachable / no conversation open).
- **Panel showed the wrong version (v1.0.1)** — the version is now read from `manifest.json`.
- **Quota showed "—" after updating the extension until the ChatGPT tab was refreshed** — open ChatGPT tabs get the reader re-injected on install/update, and the background worker injects automatically when a tab has no reader. Orphaned widgets from the old version are removed.
- **"Stop streaming" button not recognised** — response detection now matches the current stop button.

## Added
- **Smart refresh** (previously only planned): ~30 s while a prompt is sent or a reply is streaming, ~1 min while ChatGPT is in use, ~5 min when idle. 403/429 backoff unchanged. The learning history keeps ~1-minute spacing; the widget shows the freshest `live` value.
- **Send test notification** button with a diagnosis (Chrome permission, Windows notification settings, Focus/DND).
- New alert thresholds are applied immediately to the latest reading; changing a threshold re-arms the alert.
- Clicking a notification focuses the ChatGPT tab.
- **Telegram alerts via your own bot** (free, no server): bot token + "Find my chat ID" + Test. Optional `api.telegram.org` permission is requested only when you enable it. Token is excluded from Export data.

## Changed
- Minimum Chrome version 120 (needed for 30-second alarms).
- Email/WhatsApp are labelled "Planned" (they need a sending server).
- Tests: 87 Node tests (7 new) + `tests/extract-fixture.html` DOM fixtures + `tests/panel-harness.html`.

# AI LimitScope v1.1.1 — Conversation Capture Hotfix

- Improved DOM-only, on-demand message extraction for role-based chat markup and conversation-turn/test-id wrappers.
- Preserves recent conversation messages and a substantively requested task if present in the DOM; excludes sidebar.
- If only assistant reply text is accessible, builds a **partial, explicitly unverified** plan/checkpoint rather than claiming to know the original request.
- More actionable, count-based diagnostics when no meaningful chat text is accessible.
- No hidden Work API access or external modifications.
- Account quota polling, mini widget and alert rules unchanged.

This is a compatibility hotfix based on simulated DOM structures; real ChatGPT live account validation is required.
