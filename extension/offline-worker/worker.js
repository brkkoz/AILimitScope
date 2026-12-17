/* AI LimitScope — Offline alerts worker (Cloudflare Workers, free plan).
 *
 * Why: a Chrome extension cannot run while the computer or Chrome is off. The
 * extension therefore sends this worker a small SCHEDULE of future alerts
 * (limit resets, predicted depletion while a cloud task may keep running).
 * A cron trigger delivers due alerts to your Telegram bot even when your
 * computer is off.
 *
 * Stored data: only alert times and short alert texts. No prompts, chats,
 * ChatGPT tokens or cookies are ever sent here.
 *
 * Required settings (see SETUP.md):
 *   KV namespace binding:  SCHEDULE
 *   Secrets:               TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, SHARED_SECRET
 *   Cron trigger:          every 5 minutes
 */
const MAX_EVENTS = 20;
const MAX_AHEAD_MS = 8 * 24 * 3600 * 1000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    },
  });
}

// Constant-time comparison of the shared secret.
function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length < 16) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function authorized(request, env) {
  const header = request.headers.get('Authorization') || '';
  return sameSecret(header.replace(/^Bearer\s+/i, ''), env.SHARED_SECRET || '');
}

function cleanEvents(list, now) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(e => e && typeof e.key === 'string' && Number.isFinite(e.at) && typeof e.text === 'string')
    .filter(e => e.at > now - 10 * 60000 && e.at < now + MAX_AHEAD_MS)
    .slice(0, MAX_EVENTS)
    .map(e => ({ key: e.key.slice(0, 60), at: Math.round(e.at), text: e.text.slice(0, 400) }));
}

async function sendTelegram(env, text) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.description || `HTTP ${response.status}`);
}

async function deliverDue(env, now = Date.now()) {
  const raw = await env.SCHEDULE.get('schedule', 'json');
  if (!raw || !Array.isArray(raw.events)) return { sent: 0 };
  const due = raw.events.filter(e => e.at <= now);
  if (!due.length) return { sent: 0 }; // no KV write when nothing is due (free-plan write limits)
  const keep = raw.events.filter(e => e.at > now);
  let sent = 0;
  for (const e of due) {
    // Alerts more than 30 minutes late (e.g. worker paused) are dropped, not spammed.
    if (now - e.at > 30 * 60000) continue;
    try { await sendTelegram(env, e.text); sent++; }
    catch (error) { console.log('telegram failed', String(error)); keep.push({ ...e, at: now + 5 * 60000, retried: (e.retried || 0) + 1 }); }
  }
  await env.SCHEDULE.put('schedule', JSON.stringify({ ...raw, events: keep.filter(e => (e.retried || 0) < 3) }));
  return { sent };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return json({ ok: true });
    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true, service: 'ai-limitscope-offline' });
    if (!authorized(request, env)) return json({ ok: false, error: 'unauthorized' }, 401);

    if (url.pathname === '/schedule' && request.method === 'POST') {
      const body = await request.json().catch(() => null);
      const now = Date.now();
      const events = cleanEvents(body?.events, now);
      await env.SCHEDULE.put('schedule', JSON.stringify({ updatedAt: now, events }));
      return json({ ok: true, scheduled: events.length });
    }
    if (url.pathname === '/schedule' && request.method === 'GET') {
      return json({ ok: true, schedule: (await env.SCHEDULE.get('schedule', 'json')) || { events: [] } });
    }
    if (url.pathname === '/test' && request.method === 'POST') {
      try {
        await sendTelegram(env, 'AI LimitScope — Offline alerts are connected. You will get reset and depletion alerts here even when your computer is off.');
        return json({ ok: true });
      } catch (error) {
        return json({ ok: false, error: String(error.message || error) }, 502);
      }
    }
    return json({ ok: false, error: 'not-found' }, 404);
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(deliverDue(env));
  },
};
export { cleanEvents, deliverDue, sameSecret };
