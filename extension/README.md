# AI LimitScope v1.7.0

Experimental Chrome extension that shows your ChatGPT 5-hour and weekly usage, warns before limits run out, and builds task-specific Save Limit plans and checkpoints from the visible conversation.

**v1.5.2 adds cost by model, weekly pace and resume-after-reset.** v1.4.0 redesigned the panel into four calm tabs (Overview · Insights · Tools · Settings) with a step-by-step Telegram setup and a context-aware lighter-model button.** v1.3.0 added "Will my next prompt fit?", visible plan progress, one-click lighter model and offline alerts (Cloudflare + Telegram).** v1.2.0 fixed the features that did not work in v1.1.x** (task capture, version label, refresh after updates, notifications) and adds smart refresh and Telegram alerts. See `CHANGELOG.md`, `FEATURE_STATUS.md` and the Turkish guide `KURULUM_VE_TEST.md`.

---

## Background (from v1.1.1)

Experimental English-only Chrome extension, built on v1.0.1. The compact quota widget, authenticated-session usage reader, local usage history, alert thresholds, task signals, and collapsible panel remain in place.

## Update an existing installation without deleting your observations
1. Keep your existing AI LimitScope extension installed. Do **not** click Remove.
2. Unzip this package. Copy the contents of `AI-LimitScope-v1.1.1/` over the files in the **same directory Chrome is already loading**. Back up that directory first if you wish.
3. In `chrome://extensions`, press **Reload** on AI LimitScope.
4. Refresh the ChatGPT task tab once. Open AI LimitScope's panel.

## What changed

### Contextual Save Limit
In the **Save Limit & Smart Checkpoint** disclosure, click **Analyze current task**. AI LimitScope requests a bounded, on-demand snapshot of the **visible messages from the active chatgpt.com tab**. A local, deterministic context extractor shows:

- The current task goal and visible requirements (not a generic template).
- Any recently **reported** completed steps, clearly marked **not independently verified**.
- Fresh account-level remaining percentages and conditional consumption guidance; no unsupported completion-percentage estimate.
- A short, task-category-specific next-step checklist (e.g. read-only Docker health checks before redeployment, checking Etsy drafts before creating duplicates).

Select **View / edit full Save Limit plan** to inspect the extended text and **Copy reviewed plan** to copy it. The Save Limit plan is *not automatically stored* or submitted to ChatGPT; the extension does not change model settings, send prompts or perform external actions.

### Smart Checkpoint
Click **Capture current task**. The same bounded visible-chat snapshot produces a reviewable continuation checkpoint with separate:

- Current visible objective, requirements and references.
- **Independently verified complete: None** — the extension does not inspect hidden Work steps or external systems.
- User-/assistant-reported progress, marked unverified.
- Unknowns and concrete next read-only checks.
- Continuation instructions based on the actual visible task.

This action explicitly saves a derived checkpoint locally (max 15 recent checkpoints per existing storage behavior). **View / edit continuation prompt** opens the full draft; **Save edited checkpoint** persists edits, and **Copy continuation prompt** copies it. Past checkpoint records are retained when upgrading from v1.0.1 in place.

## Honest limitations
- This is a **deterministic, heuristic, on-device extraction tool**, not an LLM and not OpenAI's hidden Work state. It may miss requirements in long conversations, messages not present in the DOM, collapsed/virtualized history, screenshots, connected apps, or inaccessible files.
- It **cannot** confirm external actions, deployed files, actual per-task progress, or true task-completion percentage. Success in a visible assistant reply is *not independent verification*.
- Current quota reading still uses **undocumented OpenAI web endpoints**, not a supported official API. Policy permission and long-term availability for a commercial release remain **unverified**.
- It cannot optimize or change a running Work task automatically, nor guarantee token savings, quota savings, or completion.
- Native Chrome alerts and Telegram (your own bot, plus offline alerts via your Cloudflare Worker) are available. Email and WhatsApp were removed.
- Usage history is collected locally as before. Raw chat messages are read **only after** a user clicks the plan/checkpoint action and are not sent to a remote service. The **derived checkpoint text is stored locally** when the user explicitly clicks Capture; it can contain excerpts from the visible chat. Export Data includes checkpoints, and Clear Local Data deletes them.

## Tests
- `node --test tests/*.test.js`
- `python tests/browser_smoke.py` (requires Python Playwright and Chromium)
- Both simulate data. They do **not** authenticate against a live ChatGPT account or prove hidden Work progress visibility.

See `CHANGELOG.md` and `FEATURE_STATUS.md` for detailed scope and blockers.

## v1.1.1 message capture note
Save Limit and Checkpoint only read DOM-visible messages after an explicit click. ChatGPT may virtualize or omit earlier content; in that case the result is marked partial and should be reviewed against the original task. No hidden Work state is retrieved.
