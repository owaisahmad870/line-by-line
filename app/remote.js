// Talks to the shared server (worker/index.js). Without one (offline, or a plain static host), pages keep data on this phone.
// Writes carry a 30-minute pass from a Cloudflare Turnstile bot check, solved once when first needed.
import { text } from './text.js';

let up = null, sitekey;
export async function server() {
  if (up === null) {
    try { const r = await fetch('api/health', { cache: 'no-store' }); up = r.ok && (await r.json()).ok === true; } catch { up = false; }
  }
  return up;
}

const PASS = 'human-pass';
const passOf = () => { try { const p = sessionStorage.getItem(PASS); return p && Number(p.split('.')[0]) > Date.now() + 30000 ? p : null; } catch { return null; } };
/** Headers that prove this browser passed the bot check (for uploads made with fetch directly). */
export const passHeaders = () => { const p = passOf(); return p ? { 'x-pass': p } : {}; };

/** Run the bot check if the server has one switched on and we have no fresh pass. Usually invisible. */
export async function ensureHuman() {
  if (passOf()) return true;
  if (sitekey === undefined) { try { sitekey = (await (await fetch('api/config', { cache: 'no-store' })).json()).sitekey ?? null; } catch { sitekey = null; } }
  if (!sitekey) return true;
  if (!window.turnstile) {
    await new Promise((ok, fail) => { const s = Object.assign(document.createElement('script'), { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true, onload: ok, onerror: fail }); document.head.append(s); });
  }
  const box = Object.assign(document.createElement('div'), { className: 'human-check', role: 'dialog', ariaLabel: text.human.label });
  box.append(Object.assign(document.createElement('p'), { textContent: text.human.wait }));
  const slot = document.createElement('div'); box.append(slot); document.body.append(box);
  try {
    const token = await new Promise((ok, fail) => window.turnstile.render(slot, { sitekey, appearance: 'interaction-only', callback: ok, 'error-callback': () => fail(new Error('turnstile')), 'expired-callback': () => fail(new Error('expired')) }));
    const r = await (await fetch('api/human', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) })).json();
    if (r.pass && r.pass !== 'off') { try { sessionStorage.setItem(PASS, r.pass); } catch { /* storage off: check again next time */ } }
    return Boolean(r.pass);
  } catch { return false; } finally { box.remove(); }
}

async function send(path, body, retry = true) {
  try {
    if (body !== undefined && !passOf()) await ensureHuman(); // check first, so the first post is not refused
    const r = await fetch(`api/${path}`, body === undefined ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'content-type': 'application/json', ...passHeaders() }, body: JSON.stringify(body) });
    const j = { status: r.status, ...(await r.json()) };
    if (j.error === 'human-check' && retry) { try { sessionStorage.removeItem(PASS); } catch { /* ignore */ } if (await ensureHuman()) return send(path, body, false); }
    return j;
  } catch { return { status: 0, error: 'offline' }; }
}
export const get = (path) => send(path);
export const post = (path, body) => send(path, body);
