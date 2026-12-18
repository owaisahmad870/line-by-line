// Shared appeals, gifts and news. Uses the same bill.js as the page, so the server refuses what the page refuses.
import { give, replayList, view, gap, checkout } from '../bill.js';
import { appeal as example, exampleIds } from '../appeals.js';
import { seedDemo, SEED_FILES, DEMO_MARK } from './seed.js';
import { DEMO_REVIEWER_KEY } from '../demodata.js';
import { GENESIS, hashOf } from '../ledger.js';
import { cleanAppeal, cleanNews, cleanComment, VIDEO_TYPES, VIDEO_MAX, IMAGE_TYPES, IMAGE_MAX, LIMITS, EVIDENCE, REPORT_REASONS, REPORTS_TO_REVIEW, cleanHealth, CURRENCIES } from '../appealcheck.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const rand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const LIMIT_PER_MINUTE = 30, BODY_MAX = 400_000;

async function findAppeal(db, id) {
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id)) return null;
  if (exampleIds.includes(id)) return { a: example(id), type: 'example' };
  const row = await db.prepare('SELECT * FROM appeals WHERE id = ?').bind(id).first();
  if (!row) return null;
  if (row.type === 'copy') return { a: { ...example(row.base), id, status: row.status }, type: 'copy', row };
  const data = JSON.parse(row.data), a = cleanAppeal(data, id);
  if (!a) return null;
  // demo animals ("seed" rows, demo space only) may carry a sponsor match, static photos and a photo credit
  const extra = row.type === 'seed' ? { match: data.match ?? undefined, cutout: data.cutout ?? null, photo: data.photo ?? a.photo, credit: data.credit, demo: true } : {};
  return { a: { ...a, ...extra, status: row.status, currency: row.currency ?? 'MYR', animal: row.animal ?? id }, type: 'rescuer', row };
}
const giftRows = async (db, id) => (await db.prepare('SELECT id, line, sen FROM gifts WHERE appeal = ? ORDER BY seq').bind(id).all()).results;
const survivors = (a, rows) => replayList(a, a.start, rows.map((r) => ({ ...r, by: 'friend' }))).gifts.filter((g) => g.by === 'friend').map(({ id, line, sen }) => ({ id, line, sen }));
/** Add one entry to an appeal's money log (ledger.js). Two writers at once: the loser takes the next number. */
async function logMoney(db, appeal, kind, data, at) {
  for (let tries = 0; tries < 4; tries++) {
    const last = await db.prepare('SELECT seq, hash FROM ledger WHERE appeal = ? ORDER BY seq DESC LIMIT 1').bind(appeal).first();
    const e = { appeal, seq: (last?.seq ?? 0) + 1, at, kind, data: JSON.stringify(data), prev: last?.hash ?? GENESIS(appeal) };
    e.hash = await hashOf(e.prev, e);
    try { await db.prepare('INSERT INTO ledger (appeal, seq, at, kind, data, prev, hash) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(e.appeal, e.seq, e.at, e.kind, e.data, e.prev, e.hash).run(); return; }
    catch (err) { if (!/UNIQUE|constraint/i.test(String(err))) throw err; }
  }
}
const lineName = (a, id) => a.lines.find((l) => l.id === id)?.name ?? '';
const owns = async (row, key) => typeof key === 'string' && row?.key_hash && (await sha(key)) === row.key_hash;

/** Who is writing: the rescuer (appeal key), or a donor whose gift on this appeal still stands (gift id + its secret). */
async function who(db, f, b) {
  if (f.type === 'rescuer' && (await owns(f.row, b?.key))) return { author: 'rescuer', gift: '', line: '' };
  if (typeof b?.gift === 'string' && typeof b?.secret === 'string' && b.secret.length >= 16) {
    const row = await db.prepare('SELECT id, line, secret_hash FROM gifts WHERE appeal = ? AND id = ?').bind(f.a.id, b.gift).first();
    if (row?.secret_hash && row.secret_hash === (await sha(b.secret))) return { author: 'donor', gift: row.id, line: row.line };
  }
  return null;
}
/** The uploaded files of one post, with their types: all from this appeal, at most 1 video and 5 photos. Null if not. */
async function mediaFor(db, appealId, keys) {
  const out = [];
  for (const key of keys) {
    const row = await db.prepare('SELECT key, type FROM media WHERE key = ? AND appeal = ?').bind(key, appealId).first();
    if (!row) return null;
    out.push({ key: row.key, type: row.type });
  }
  const videos = out.filter((m) => m.type.startsWith('video/')).length;
  return videos <= LIMITS.videos && out.length - videos <= LIMITS.photos ? out : null;
}
/** Stored media column: JSON list, or an older single video key. */
const readMedia = (x) => (!x ? [] : x.startsWith('[') ? JSON.parse(x) : [{ key: x, type: 'video/webm' }]);
const withMedia = (rows) => rows.map((r) => ({ ...r, media: readMedia(r.media) }));

/** Same prices and total as a bill used before: at least 3 prices, 80% matching, same total. */
function billMatch(prices, total, bills) {
  let best = null;
  for (const b of bills) {
    const left = [...b.prices]; let same = 0;
    for (const p of prices) { const i = left.indexOf(p); if (i >= 0) { same++; left.splice(i, 1); } }
    const of = Math.max(prices.length, b.prices.length, 1), share = same / of;
    if (!best || share > best.share) best = { where: b.where, name: b.name, same, of, share, total: total === b.total };
  }
  return { best, seen: Boolean(best && best.same >= 3 && best.share >= 0.8 && best.total) };
}
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const isVec = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

// ---- bot check: Cloudflare Turnstile once, then a signed 30-minute pass for writes ----
const PASS_MS = 30 * 60 * 1000, enc = (x) => new TextEncoder().encode(x);
async function hmac(secret, msg) {
  const k = await crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc(msg)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** True when the bot check is off (not configured) or the request carries a valid pass. */
async function human(env, request) {
  if (!env.TURNSTILE_SECRET) return true;
  const [exp, sig] = (request.headers.get('x-pass') ?? '').split('.');
  return Number(exp) > Date.now() && Number(exp) < Date.now() + PASS_MS + 60000 && sig === (await hmac(env.TURNSTILE_SECRET, `pass:${exp}`));
}
async function siteverify(env, token, ip) {
  const form = new FormData(); form.append('secret', env.TURNSTILE_SECRET); form.append('response', token); if (ip) form.append('remoteip', ip);
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  return (await r.json()).success === true;
}
/** Who is reviewing: the owner (the key set as a Worker secret) or a named reviewer the owner added. Null if neither. */
async function reviewer(env, request) {
  const key = request.headers.get('x-admin') ?? '';
  if (!key) return null;
  const h = await sha(key);
  if (env.ADMIN_KEY_HASH && h === env.ADMIN_KEY_HASH) return { name: 'Owner', owner: true };
  const row = await env.DB.prepare('SELECT id, name FROM reviewers WHERE key_hash = ? AND active = 1').bind(h).first();
  return row ? { id: row.id, name: row.name, owner: false } : null;
}
const logReview = (db, who, action, t = {}) => db.prepare('INSERT INTO review_log (at, reviewer, action, target_type, target_id, appeal, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
  .bind(Date.now(), who.name, action, t.type ?? null, t.id ?? null, t.appeal ?? null, t.detail ?? null).run();

/** A short alert to the review team (ntfy, Discord or any web address that accepts a POST). Never includes personal details. */
async function notify(env, origin, words) {
  if (!env.NOTIFY_URL) return;
  const msg = `${words} Review: ${origin}/review`;
  const discord = /discord(app)?\.com\/api\/webhooks/.test(env.NOTIFY_URL);
  try {
    await fetch(env.NOTIFY_URL, { method: 'POST', headers: discord ? { 'content-type': 'application/json' } : { 'content-type': 'text/plain', Title: 'Line by Line: review needed' }, body: discord ? JSON.stringify({ content: msg }) : msg });
  } catch { /* an alert that fails must not break the report itself */ }
}

/** Reportable items and where they live. Health entries belong to the animal; the rest to the appeal. */
const TARGETS = { comment: { table: 'comments', text: 'text' }, news: { table: 'news', text: 'text' }, health: { table: 'health', text: 'what', byAnimal: true }, evidence: { table: 'evidence', text: 'kind' } };
const targetRow = (db, f, type, id, cols = 'id') => {
  const T = TARGETS[type];
  return db.prepare(`SELECT ${cols} FROM ${T.table} WHERE ${T.byAnimal ? 'animal' : 'appeal'} = ? AND id = ?`).bind(T.byAnimal ? f.a.animal : f.a.id, id).first();
};
/** People counted towards a review: one per browser, and at most two from any one internet address. */
async function reporters(db, type, id) {
  const rows = (await db.prepare('SELECT ip, COUNT(*) AS n FROM reports WHERE target_type = ? AND target_id = ? AND closed = 0 GROUP BY ip').bind(type, id).all()).results;
  return rows.reduce((s, r) => s + Math.min(r.n, 2), 0);
}

async function limited(db, ip) {
  const minute = Math.floor(Date.now() / 60000), k = `${minute}:${(await sha(ip)).slice(0, 16)}`;
  const row = await db.prepare('INSERT INTO hits (k, n) VALUES (?, 1) ON CONFLICT (k) DO UPDATE SET n = n + 1 RETURNING n').bind(k).first();
  if (Math.random() < 0.02) await db.prepare('DELETE FROM hits WHERE k < ?').bind(`${minute - 5}:`).run();
  return row.n > LIMIT_PER_MINUTE;
}

export async function api(request, env) {
  const db = env.DB, url = new URL(request.url), path = url.pathname.replace(/^(\/demo)?\/api\//, '');
  if (request.method === 'GET' && path === 'health') return json({ ok: true });
  if (request.method === 'GET' && path === 'ledger') {
    const id = url.searchParams.get('a') ?? '';
    if (!/^[a-z0-9-]{1,40}$/.test(id)) return json({ error: 'not-found' }, 404);
    return json({ entries: (await env.DB.prepare('SELECT appeal, seq, at, kind, data, prev, hash FROM ledger WHERE appeal = ? ORDER BY seq').bind(id).all()).results });
  }
  if (request.method === 'GET' && path.startsWith('appeal/')) {
    const f = await findAppeal(db, path.slice(7));
    if (!f) return json({ error: 'not-found' }, 404);
    if (f.a.status === 'removed') return json({ error: 'removed' }, 410);
    const news = f.type === 'rescuer' ? withMedia((await db.prepare('SELECT id, stage, line, text, photo, media, at FROM news WHERE appeal = ? AND hidden = 0 ORDER BY seq DESC LIMIT 50').bind(f.a.id).all()).results) : [];
    const comments = f.type === 'example' ? [] : withMedia((await db.prepare('SELECT id, parent, author, name, gift, line, text, photo, media, at FROM comments WHERE appeal = ? AND hidden = 0 ORDER BY seq LIMIT 300').bind(f.a.id).all()).results);
    const evidence = f.type === 'rescuer' ? (await db.prepare('SELECT id, kind, media, read_total, at FROM evidence WHERE appeal = ? AND hidden = 0 ORDER BY seq').bind(f.a.id).all()).results : [];
    // the animal's whole health card, from all of its appeals
    const health = f.type === 'rescuer' ? withMedia((await db.prepare('SELECT id, date, kind, what, clinic, weight_g, media FROM health WHERE animal = ? AND hidden = 0 ORDER BY date DESC, seq DESC LIMIT 200').bind(f.a.animal).all()).results) : [];
    const siblings = f.type === 'rescuer' ? (await db.prepare("SELECT id, created FROM appeals WHERE animal = ? AND id != ? AND type IN ('rescuer', 'seed') AND status != 'removed' ORDER BY created").bind(f.a.animal, f.a.id).all()).results.map((r) => r.id) : [];
    const conf = f.type === 'rescuer' ? await db.prepare('SELECT state, name, at FROM confirmations WHERE appeal = ?').bind(f.a.id).first() : null;
    return json({ appeal: f.a, gifts: f.type === 'example' ? [] : survivors(f.a, await giftRows(db, f.a.id)), news, comments, evidence, health, otherAppeals: siblings, confirmation: conf && conf.state !== 'pending' ? conf : conf ? { state: 'pending' } : null, created: f.row?.created ?? null, shared: f.type !== 'example', video: Boolean(env.MEDIA) });
  }
  if (request.method === 'GET' && path.startsWith('media/')) return getMedia(request, env, path.slice(6));
  if (request.method === 'GET' && path === 'appeals') {
    // Ongoing appeals published by rescuers, newest first, with how much is left. Example copies are private and not listed.
    const rows = (await db.prepare("SELECT id FROM appeals WHERE type IN ('rescuer', 'seed') AND status = 'ok' ORDER BY created DESC LIMIT 30").all()).results;
    const out = [];
    for (const { id } of rows) {
      const f = await findAppeal(db, id);
      if (!f) continue;
      const v = view(f.a, replayList(f.a, f.a.start, (await giftRows(db, id)).map((g) => ({ ...g, by: 'friend' }))).gifts);
      out.push({ id, name: f.a.name, kind: f.a.kind, story: f.a.story, total: f.a.total, left: v.left, done: v.done, currency: f.a.currency, 
        lines: v.lines.map((l) => ({ name: l.name, sen: l.sen, left: l.left })),
        // demo animals use site files, so their paths go out as they are
        photo: f.a.demo ? f.a.photo : Boolean(f.a.photo), cutout: f.a.demo ? f.a.cutout : Boolean(f.a.cutout) });
    }
    return json({ appeals: out });
  }
  if (request.method === 'GET' && (path.startsWith('photo/') || path.startsWith('cutout/'))) {
    // An appeal's animal photo (or its cut-out) as an image, so lists don't carry large data in JSON.
    const cut = path.startsWith('cutout/'), f = await findAppeal(db, path.slice(cut ? 7 : 6)), data = cut ? f?.a.cutout : f?.a.photo;
    if (!data || f.type !== 'rescuer') return json({ error: 'not-found' }, 404);
    const bin = Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0));
    return new Response(bin, { headers: { 'content-type': cut ? 'image/webp' : 'image/jpeg', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' } });
  }
  if (request.method === 'POST' && path === 'media') return putMedia(request, env, url);
  if (request.method === 'GET' && path === 'config') return json({ sitekey: env.TURNSTILE_SECRET ? env.TURNSTILE_SITEKEY ?? null : null });
  if (request.method === 'GET' && ['reports', 'review-log', 'reviewers'].includes(path)) {
    const who = await reviewer(env, request);
    if (!who) return json({ error: 'not-yours' }, 403);
    if (path === 'review-log') return json({ log: (await db.prepare('SELECT at, reviewer, action, target_type, target_id, appeal, detail FROM review_log ORDER BY seq DESC LIMIT 100').all()).results });
    if (path === 'reviewers') {
      if (!who.owner) return json({ error: 'owner-only' }, 403);
      return json({ reviewers: (await db.prepare('SELECT id, name, created, active FROM reviewers ORDER BY created').all()).results });
    }
    const rows = (await db.prepare('SELECT appeal, target_type, target_id, reason, note, at FROM reports WHERE closed = 0 ORDER BY seq').all()).results;
    const by = new Map();
    for (const r of rows) {
      const k = `${r.target_type}:${r.target_id}`, g = by.get(k) ?? { appeal: r.appeal, type: r.target_type, id: r.target_id, reasons: {}, notes: [], first: r.at };
      g.reasons[r.reason] = (g.reasons[r.reason] ?? 0) + 1; if (r.note) g.notes.push(r.note); by.set(k, g);
    }
    for (const g of by.values()) {
      const f = await findAppeal(db, g.appeal);
      g.appealName = f?.a.name ?? '(gone)'; g.status = f?.a.status ?? 'ok'; g.people = await reporters(db, g.type, g.id);
      if (g.type !== 'appeal' && f) {
        const row = await targetRow(db, f, g.type, g.id, `${TARGETS[g.type].text} AS text, hidden${g.type === 'evidence' ? ', media' : g.type === 'health' ? ', media' : ''}`);
        g.text = row?.text ?? '(gone)'; g.hidden = Boolean(row?.hidden);
        if (row?.media) g.media = row.media.startsWith('[') ? JSON.parse(row.media)[0]?.key ?? null : row.media;
      }
    }
    return json({ reviewer: who.name, owner: who.owner, reports: [...by.values()].sort((x, y) => y.people - x.people) });
  }
  if (request.method !== 'POST') return json({ error: 'not-found' }, 404);
  const text = await request.text();
  if (text.length > BODY_MAX) return json({ error: 'too-big' }, 413);
  let b; try { b = JSON.parse(text); } catch { return json({ error: 'bad-json' }, 400); }
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  if (await limited(db, ip)) return json({ error: 'slow-down' }, 429);
  const now = Date.now();

  if (path === 'demo-reset') {
    // anyone may reset the demo space, at most once every 5 minutes; the real space has no such endpoint
    if (!env.DEMO) return json({ error: 'not-found' }, 404);
    const minute = Math.floor(now / 60000), last = await db.prepare("SELECT n FROM hits WHERE k = 'demo-reset'").first();
    if (last && minute - last.n < 5) return json({ error: 'slow-down', wait: 5 - (minute - last.n) }, 429);
    await seedDemo(db, env.MEDIA, sha);
    await db.prepare("INSERT INTO hits (k, n) VALUES ('demo-reset', ?) ON CONFLICT (k) DO UPDATE SET n = excluded.n").bind(minute).run();
    return json({ ok: true });
  }
  if (path === 'human') {
    if (!env.TURNSTILE_SECRET) return json({ pass: 'off' });
    if (typeof b?.token !== 'string' || !(await siteverify(env, b.token, ip))) return json({ error: 'human-check' }, 403);
    const exp = now + PASS_MS;
    return json({ pass: `${exp}.${await hmac(env.TURNSTILE_SECRET, `pass:${exp}`)}`, until: exp });
  }
  // public writes need the bot-check pass; the rescuer's own news and evidence are already tied to their secret key
  if (['copy', 'gift', 'checkout', 'comment', 'appeal', 'report', 'confirm'].includes(path) && !(await human(env, request))) return json({ error: 'human-check' }, 403);

  if (path === 'report') {
    const f = await findAppeal(db, b?.appeal);
    if (!f || f.type === 'example') return json({ error: 'not-found' }, 404);
    const type = b.type, id = String(b.id ?? '');
    if (!['appeal', ...Object.keys(TARGETS)].includes(type) || !REPORT_REASONS.includes(b.reason)) return json({ error: 'bad-report' }, 400);
    if (type === 'appeal' && id !== f.a.id) return json({ error: 'bad-report' }, 400);
    if (type !== 'appeal' && !(await targetRow(db, f, type, id))) return json({ error: 'not-found' }, 404);
    const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 200) : null;
    // one report per browser per item (a random id the browser keeps), and one internet address counts at most twice
    const reporter = typeof b.reporter === 'string' && /^[a-z0-9]{16,64}$/i.test(b.reporter) ? `r:${b.reporter}` : `ip:${ip}`;
    await db.prepare('INSERT OR IGNORE INTO reports (appeal, target_type, target_id, reason, note, who, at, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(f.a.id, type, id, b.reason, note, (await sha(`report:${reporter}`)).slice(0, 20), now, (await sha(`ip:${ip}`)).slice(0, 16)).run();
    if ((await reporters(db, type, id)) >= REPORTS_TO_REVIEW) {
      const origin = new URL(request.url).origin;
      if (type === 'appeal') {
        const changed = await db.prepare("UPDATE appeals SET status = 'review' WHERE id = ? AND status = 'ok'").bind(id).run();
        if (changed.meta?.changes ?? changed.changes) await notify(env, origin, `An appeal (${f.a.name}) is under review after reports.`);
      } else {
        const T = TARGETS[type];
        const changed = await db.prepare(`UPDATE ${T.table} SET hidden = 1 WHERE ${T.byAnimal ? 'animal' : 'appeal'} = ? AND id = ? AND hidden = 0`).bind(T.byAnimal ? f.a.animal : f.a.id, id).run();
        if (changed.meta?.changes ?? changed.changes) await notify(env, origin, `A ${type === 'comment' ? 'message' : type === 'health' ? 'health card entry' : type === 'evidence' ? 'evidence photo' : 'news post'} on ${f.a.name}'s appeal is hidden after reports.`);
      }
    }
    return json({ ok: true });
  }
  if (path === 'review' || path === 'reviewer-add' || path === 'reviewer-remove') {
    const who = await reviewer(env, request);
    if (!who) return json({ error: 'not-yours' }, 403);
    if (path !== 'review') {
      // only the owner adds or removes reviewers; a new reviewer's key is shown once and only its hash is kept
      if (!who.owner) return json({ error: 'owner-only' }, 403);
      if (path === 'reviewer-add') {
        const name = typeof b?.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 40) : null;
        if (!name) return json({ error: 'bad' }, 400);
        const rid = `v${rand(8)}`, key = rand(24);
        await db.prepare('INSERT INTO reviewers (id, name, key_hash, created) VALUES (?, ?, ?, ?)').bind(rid, name, await sha(key), now).run();
        await logReview(db, who, 'reviewer-added', { detail: name });
        return json({ ok: true, id: rid, key });
      }
      const row = await db.prepare('SELECT name FROM reviewers WHERE id = ?').bind(String(b?.id)).first();
      await db.prepare('UPDATE reviewers SET active = 0 WHERE id = ?').bind(String(b?.id)).run();
      await logReview(db, who, 'reviewer-removed', { detail: row?.name ?? b?.id });
      return json({ ok: true });
    }
    const { type, id, appeal, action } = b ?? {};
    if (!['appeal', ...Object.keys(TARGETS)].includes(type) || !['dismiss', 'remove'].includes(action) || typeof id !== 'string' || typeof appeal !== 'string') return json({ error: 'bad' }, 400);
    if (type === 'appeal') await db.prepare('UPDATE appeals SET status = ? WHERE id = ?').bind(action === 'remove' ? 'removed' : 'ok', id).run();
    else {
      const f = await findAppeal(db, appeal), T = TARGETS[type];
      if (f) {
        const where = `${T.byAnimal ? 'animal' : 'appeal'} = ? AND id = ?`, key = T.byAnimal ? f.a.animal : f.a.id;
        if (action === 'remove') await db.prepare(`DELETE FROM ${T.table} WHERE ${where}`).bind(key, id).run();
        else await db.prepare(`UPDATE ${T.table} SET hidden = 0 WHERE ${where}`).bind(key, id).run();
      }
    }
    await db.prepare('UPDATE reports SET closed = 1 WHERE target_type = ? AND target_id = ?').bind(type, id).run();
    await logReview(db, who, action === 'remove' ? 'removed' : 'dismissed', { type, id, appeal });
    return json({ ok: true });
  }

  if (path === 'copy') {
    if (!exampleIds.includes(b?.from)) return json({ error: 'not-found' }, 404);
    const id = `x${b.from}-${rand(8)}`;
    await db.prepare('INSERT INTO appeals (id, type, base, created) VALUES (?, ?, ?, ?)').bind(id, 'copy', b.from, now).run();
    const ex = example(b.from);
    await logMoney(db, id, 'bill', { lines: ex.lines.map((l) => [l.name, l.sen]), total: ex.lines.reduce((t, l) => t + l.sen, 0), currency: 'MYR' }, now);
    return json({ id, video: Boolean(env.MEDIA) });
  }
  if (path === 'gift') {
    const f = await findAppeal(db, b?.appeal);
    if (!f) return json({ error: 'not-found' }, 404);
    if (f.type === 'example') return json({ error: 'copy-first' }, 400);
    if (f.a.status !== 'ok') return json({ error: 'under-review' });
    const a = f.a, before = await giftRows(db, a.id);
    const gift = { id: b.id, line: b.line, sen: b.sen, by: 'friend' };
    if (typeof gift.id !== 'string' || !/^[a-z0-9-]{4,60}$/i.test(gift.id)) return json({ error: 'bad-gift' }, 400);
    const now0 = survivors(a, before);
    if (now0.some((g) => g.id === gift.id)) return json({ error: 'repeat', gifts: now0 });
    // Refusals a donor can cause by timing (line just paid, too much) are normal answers (200), not failures.
    const check = give(a, replayList(a, a.start, now0.map((g) => ({ ...g, by: 'friend' }))).gifts, gift);
    if (check.error) return json({ error: check.error, gifts: now0 }, check.error === 'bad-gift' ? 400 : 200);
    // The secret lets this donor comment later. Only its hash is stored.
    const secret = typeof b.secret === 'string' && b.secret.length >= 16 && b.secret.length <= 80 ? await sha(b.secret) : null;
    await db.prepare('INSERT OR IGNORE INTO gifts (appeal, id, line, sen, created, secret_hash) VALUES (?, ?, ?, ?, ?, ?)').bind(a.id, gift.id, gift.line, gift.sen, now, secret).run();
    // Two gifts can arrive at once. Replaying in the order they were stored decides which one fits; the other is removed.
    const after = await giftRows(db, a.id), kept = survivors(a, after);
    if (!kept.some((g) => g.id === gift.id)) {
      await db.prepare('DELETE FROM gifts WHERE appeal = ? AND id = ?').bind(a.id, gift.id).run();
      const v = view(a, replayList(a, a.start, kept.map((g) => ({ ...g, by: 'friend' }))).gifts);
      return json({ error: v.lines.find((l) => l.id === gift.line)?.left ? 'too-much' : 'line-done', gifts: kept });
    }
    await logMoney(db, a.id, 'gift', { line: gift.line, name: lineName(a, gift.line), sen: gift.sen }, now);
    return json({ ok: true, gifts: kept });
  }
  if (path === 'checkout') {
    // Several lines in one tap: one gift per line, all or nothing (see GLOSSARY: Checkout).
    const f = await findAppeal(db, b?.appeal);
    if (!f) return json({ error: 'not-found' }, 404);
    if (f.type === 'example') return json({ error: 'copy-first' }, 400);
    if (f.a.status !== 'ok') return json({ error: 'under-review' });
    const a = f.a, items = Array.isArray(b.items) ? b.items.map((x) => ({ id: x?.id, line: x?.line, sen: x?.sen, by: 'friend' })) : [];
    if (!items.length || items.length > a.lines.length || !items.every((x) => typeof x.id === 'string' && /^[a-z0-9-]{4,60}$/i.test(x.id))) return json({ error: 'bad-gift' }, 400);
    const now0 = survivors(a, await giftRows(db, a.id)), ids = new Set(items.map((x) => x.id));
    if (now0.some((g) => ids.has(g.id))) return json({ error: 'repeat', gifts: now0 });
    const check = checkout(a, replayList(a, a.start, now0.map((g) => ({ ...g, by: 'friend' }))).gifts, items);
    if (check.error) return json({ error: check.error, line: check.line, gifts: now0 }, check.error === 'bad-gift' ? 400 : 200);
    const secret = typeof b.secret === 'string' && b.secret.length >= 16 && b.secret.length <= 80 ? await sha(b.secret) : null;
    await db.batch(items.map((x) => db.prepare('INSERT OR IGNORE INTO gifts (appeal, id, line, sen, created, secret_hash) VALUES (?, ?, ?, ?, ?, ?)').bind(a.id, x.id, x.line, x.sen, now, secret)));
    // Another phone may have paid one of these lines at the same moment: if any of ours no longer fits, take all of ours back.
    const kept = survivors(a, await giftRows(db, a.id)), lost = items.find((x) => !kept.some((g) => g.id === x.id));
    if (lost) {
      await db.batch(items.map((x) => db.prepare('DELETE FROM gifts WHERE appeal = ? AND id = ?').bind(a.id, x.id)));
      return json({ error: 'line-done', line: lost.line, gifts: survivors(a, await giftRows(db, a.id)) });
    }
    for (const x of items) await logMoney(db, a.id, 'gift', { line: x.line, name: lineName(a, x.line), sen: x.sen }, now);
    return json({ ok: true, gifts: kept });
  }
  if (path === 'appeal') {
    const a = cleanAppeal(b);
    // clinic and rescuer details are required for a published appeal, so donors can check the bill
    if (!a || gap(a) !== 0 || !a.clinicInfo || !a.rescuer) return json({ error: 'bad-appeal' }, 400);
    const id = `r${rand(10)}`, key = rand(24), currency = CURRENCIES[b.currency] ? b.currency : 'MYR';
    let animal = id;
    if (b.sameAnimal) {
      // continue an animal the rescuer already posted: they must hold that earlier appeal's key
      const prev = await findAppeal(db, b.sameAnimal?.appeal);
      if (!prev || prev.type !== 'rescuer' || !(await owns(prev.row, b.sameAnimal?.key))) return json({ error: 'not-yours' }, 403);
      animal = prev.a.animal;
    }
    const stmts = [db.prepare('INSERT INTO appeals (id, type, data, key_hash, created, currency, animal) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, 'rescuer', JSON.stringify({ name: a.name, kind: a.kind, story: a.story, lines: a.lines.map(({ name, sen }) => ({ name, sen })), photo: a.photo, cutout: a.cutout, clinic: a.clinicInfo, rescuer: a.rescuer }), await sha(key), now, currency, animal),
      db.prepare('INSERT INTO bills (appeal, prices, total, created) VALUES (?, ?, ?, ?)').bind(id, JSON.stringify(a.lines.map((l) => l.sen)), a.total, now)];
    if (isVec(b.fingerprint?.hash, 64) && isVec(b.fingerprint?.emb, 384)) stmts.push(db.prepare('INSERT INTO photos (appeal, hash, emb, created) VALUES (?, ?, ?, ?)').bind(id, JSON.stringify(b.fingerprint.hash), JSON.stringify(b.fingerprint.emb.map((x) => Math.round(x * 1e4) / 1e4)), now));
    await db.batch(stmts);
    await logMoney(db, id, 'bill', { lines: a.lines.map((l) => [l.name, l.sen]), total: a.total, currency }, now);
    return json({ id, key });
  }
  if (path === 'news' || path === 'news-remove') {
    const f = await findAppeal(db, b?.appeal);
    if (!f || f.type !== 'rescuer') return json({ error: 'not-found' }, 404);
    if (!(await owns(f.row, b.key))) return json({ error: 'not-yours' }, 403);
    if (path === 'news-remove') { await db.prepare('DELETE FROM news WHERE appeal = ? AND id = ?').bind(f.a.id, String(b.id)).run(); return json({ ok: true }); }
    const u = cleanNews(b, new Set(f.a.lines.map((l) => l.id)));
    const media = u && (await mediaFor(db, f.a.id, u.media));
    if (!u || !media) return json({ error: 'bad-news' }, 400);
    const id = `u${rand(8)}`;
    await db.prepare('INSERT INTO news (appeal, id, stage, line, text, photo, media, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(f.a.id, id, u.stage, u.line, u.text, u.photo, JSON.stringify(media), now).run();
    return json({ ok: true, id });
  }
  if (path === 'health' || path === 'health-remove') {
    // The pet's health card: visits, vaccines, medicines, weights. Only the appeal's rescuer writes it.
    const f = await findAppeal(db, b?.appeal);
    if (!f || f.type !== 'rescuer') return json({ error: 'not-found' }, 404);
    if (!(await owns(f.row, b.key))) return json({ error: 'not-yours' }, 403);
    if (path === 'health-remove') { await db.prepare('DELETE FROM health WHERE animal = ? AND id = ?').bind(f.a.animal, String(b.id)).run(); return json({ ok: true }); }
    const h = cleanHealth(b), media = h && (await mediaFor(db, f.a.id, h.media));
    if (!h || !media || media.some((m) => !m.type.startsWith('image/'))) return json({ error: 'bad-health' }, 400);
    const id = `h${rand(8)}`;
    await db.prepare('INSERT INTO health (appeal, id, date, kind, what, clinic, weight_g, media, at, animal) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(f.a.id, id, h.date, h.kind, h.what, h.clinic, h.weight_g, JSON.stringify(media), now, f.a.animal).run();
    return json({ ok: true, id });
  }
  if (path === 'confirm-link') {
    // A one-time link the rescuer sends to the clinic, so the clinic can say whether the bill is theirs.
    const f = await findAppeal(db, b?.appeal);
    if (!f || f.type !== 'rescuer') return json({ error: 'not-found' }, 404);
    if (!(await owns(f.row, b.key))) return json({ error: 'not-yours' }, 403);
    const token = rand(20);
    await db.prepare("INSERT INTO confirmations (appeal, token_hash, state, at) VALUES (?, ?, 'pending', ?) ON CONFLICT (appeal) DO UPDATE SET token_hash = excluded.token_hash, state = 'pending', name = NULL, at = excluded.at").bind(f.a.id, await sha(token), now).run();
    return json({ ok: true, token });
  }
  if (path === 'confirm') {
    const f = await findAppeal(db, b?.appeal);
    if (!f || f.type !== 'rescuer') return json({ error: 'not-found' }, 404);
    const row = await db.prepare('SELECT token_hash, state FROM confirmations WHERE appeal = ?').bind(f.a.id).first();
    if (!row || typeof b.token !== 'string' || (await sha(b.token)) !== row.token_hash) return json({ error: 'bad-link' }, 403);
    if (row.state !== 'pending') return json({ error: 'already', state: row.state });
    if (!['yes', 'no'].includes(b.answer)) return json({ error: 'bad' }, 400);
    const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 60) : null;
    await db.prepare('UPDATE confirmations SET state = ?, name = ?, at = ? WHERE appeal = ?').bind(b.answer, name, now, f.a.id).run();
    await logMoney(db, f.a.id, 'clinic', { answer: b.answer, name }, now);
    // "Not our bill" pauses gifts straight away and puts the appeal in front of a reviewer
    if (b.answer === 'no') {
      await db.prepare("UPDATE appeals SET status = 'review' WHERE id = ? AND status = 'ok'").bind(f.a.id).run();
      await db.prepare('INSERT OR IGNORE INTO reports (appeal, target_type, target_id, reason, note, who, at, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(f.a.id, 'appeal', f.a.id, 'fake', 'The clinic said this is not their bill.', 'clinic', now, 'clinic').run();
      await notify(env, new URL(request.url).origin, `The clinic said ${f.a.name}'s bill is not theirs. The appeal is under review.`);
    }
    return json({ ok: true, state: b.answer });
  }
  if (path === 'appeal-delete') {
    // The rescuer can delete their own appeal and everything attached to it (privacy). Gifts' records go too.
    const f = await findAppeal(db, b?.appeal);
    if (!f || f.type !== 'rescuer') return json({ error: 'not-found' }, 404);
    if (!(await owns(f.row, b.key))) return json({ error: 'not-yours' }, 403);
    const keys = (await db.prepare('SELECT key FROM media WHERE appeal = ?').bind(f.a.id).all()).results.map((r) => r.key);
    if (env.MEDIA && keys.length) await env.MEDIA.delete(keys);
    const others = await db.prepare('SELECT id FROM appeals WHERE animal = ? AND id != ?').bind(f.a.animal, f.a.id).first();
    if (others) await db.prepare('UPDATE health SET appeal = ? WHERE appeal = ?').bind(others.id, f.a.id).run(); // the card stays with the animal
    await db.batch(['gifts', 'news', 'comments', 'evidence', 'health', 'media', 'reports', 'confirmations', 'bills', 'photos', 'ledger'].map((t) => db.prepare(`DELETE FROM ${t} WHERE appeal = ?`).bind(f.a.id))
      .concat(db.prepare('DELETE FROM appeals WHERE id = ?').bind(f.a.id)));
    return json({ ok: true });
  }
  if (path === 'evidence' || path === 'evidence-remove') {
    // Only the rescuer adds evidence: the bill photo (personal details hidden on the phone) or the clinic's paid receipt.
    const f = await findAppeal(db, b?.appeal);
    if (!f || f.type !== 'rescuer') return json({ error: 'not-found' }, 404);
    if (!(await owns(f.row, b.key))) return json({ error: 'not-yours' }, 403);
    if (path === 'evidence-remove') { await db.prepare('DELETE FROM evidence WHERE appeal = ? AND id = ?').bind(f.a.id, String(b.id)).run(); return json({ ok: true }); }
    const media = EVIDENCE.includes(b.kind) && Array.isArray(b.media) && b.media.length === 1 && (await mediaFor(db, f.a.id, b.media));
    if (!media || !media[0].type.startsWith('image/')) return json({ error: 'bad-evidence' }, 400);
    const readTotal = Number.isSafeInteger(b.readTotal) && b.readTotal > 0 ? b.readTotal : null;
    const id = `e${rand(8)}`;
    await db.prepare('INSERT INTO evidence (appeal, id, kind, media, read_total, at) VALUES (?, ?, ?, ?, ?, ?)').bind(f.a.id, id, b.kind, media[0].key, readTotal, now).run();
    await logMoney(db, f.a.id, 'evidence', { kind: b.kind, readTotal }, now);
    return json({ ok: true, id });
  }
  if (path === 'comment' || path === 'comment-remove') {
    const f = await findAppeal(db, b?.appeal);
    if (!f || f.type === 'example') return json({ error: 'not-found' }, 404);
    const w = await who(db, f, b);
    if (!w) return json({ error: 'pay-first' }, 403);
    if (path === 'comment-remove') {
      const c = await db.prepare('SELECT gift FROM comments WHERE appeal = ? AND id = ?').bind(f.a.id, String(b.id)).first();
      if (!c || (w.author !== 'rescuer' && c.gift !== w.gift)) return json({ error: 'not-yours' }, 403);
      await db.prepare('DELETE FROM comments WHERE appeal = ? AND id = ?').bind(f.a.id, String(b.id)).run();
      return json({ ok: true });
    }
    const newsIds = new Set([...f.a.updates.map((u) => u.id), ...(await db.prepare('SELECT id FROM news WHERE appeal = ?').bind(f.a.id).all()).results.map((r) => r.id)]);
    const c = cleanComment(b, newsIds);
    const media = c && (await mediaFor(db, f.a.id, c.media));
    if (!c || !media) return json({ error: 'bad-comment' }, 400);
    const id = `c${rand(8)}`;
    await db.prepare('INSERT INTO comments (appeal, id, parent, author, name, gift, line, text, photo, media, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(f.a.id, id, c.parent, w.author, c.name, w.gift, w.line, c.text, c.photo, JSON.stringify(media), now).run();
    return json({ ok: true, id, author: w.author, line: w.line });
  }
  if (path === 'seen-bill') {
    const prices = b?.prices, total = b?.total;
    if (!Array.isArray(prices) || prices.length > 60 || !prices.every(Number.isSafeInteger) || !Number.isSafeInteger(total)) return json({ error: 'bad' }, 400);
    const ex = exampleIds.map((id) => { const a = example(id); return { where: id, name: a.name, prices: a.lines.map((l) => l.sen), total: a.total }; });
    const rows = (await db.prepare('SELECT b.appeal, b.prices, b.total, a.data FROM bills b JOIN appeals a ON a.id = b.appeal ORDER BY b.created DESC LIMIT 500').all()).results;
    const stored = rows.map((r) => ({ where: r.appeal, name: JSON.parse(r.data).name, prices: JSON.parse(r.prices), total: r.total }));
    return json(billMatch(prices, total, [...ex, ...stored]));
  }
  if (path === 'seen-photo') {
    const { hash, hashM, emb, embM } = b ?? {};
    if (![hash, hashM].every((v) => isVec(v, 64)) || ![emb, embM].every((v) => isVec(v, 384))) return json({ error: 'bad' }, 400);
    const rows = (await db.prepare('SELECT p.appeal, p.hash, p.emb, a.data FROM photos p JOIN appeals a ON a.id = p.appeal ORDER BY p.created DESC LIMIT 300').all()).results;
    let best = null;
    for (const r of rows) {
      const gh = JSON.parse(r.hash), ge = JSON.parse(r.emb);
      const e = Math.max(dot(emb, ge), dot(embM, ge)), h = Math.max(dot(hash, gh), dot(hashM, gh)) / 64;
      if (!best || Math.max(e - 0.85, h - 0.86) > Math.max(best.e - 0.85, best.h - 0.86)) best = { where: r.appeal, name: JSON.parse(r.data).name, e, h };
    }
    return json({ best, seen: Boolean(best && (best.e >= 0.85 || best.h >= 0.86)) });
  }
  return json({ error: 'not-found' }, 404);
}

/** Upload one compressed video or photo for news or a message. Only the rescuer or a donor who paid on that appeal may upload. */
async function putMedia(request, env, url) {
  if (!env.MEDIA) return json({ error: 'no-video' }, 501);
  const db = env.DB;
  if (await limited(db, request.headers.get('CF-Connecting-IP') ?? 'local')) return json({ error: 'slow-down' }, 429);
  if (!(await human(env, request))) return json({ error: 'human-check' }, 403);
  const f = await findAppeal(db, url.searchParams.get('appeal'));
  if (!f || f.type === 'example') return json({ error: 'not-found' }, 404);
  const w = await who(db, f, { key: request.headers.get('x-key'), gift: url.searchParams.get('gift'), secret: request.headers.get('x-secret') });
  if (!w) return json({ error: 'pay-first' }, 403);
  const type = (request.headers.get('content-type') ?? '').split(';')[0].trim();
  const max = VIDEO_TYPES.includes(type) ? VIDEO_MAX : IMAGE_TYPES.includes(type) ? IMAGE_MAX : 0;
  if (!max) return json({ error: 'bad-type' }, 415);
  if (Number(request.headers.get('content-length') ?? 0) > max) return json({ error: 'too-big' }, 413);
  const body = await request.arrayBuffer();
  if (body.byteLength > max || body.byteLength === 0) return json({ error: 'too-big' }, 413);
  const key = `${f.a.id}/${rand(12)}`;
  await env.MEDIA.put(key, body, { httpMetadata: { contentType: type } });
  await db.prepare('INSERT INTO media (key, appeal, type, size, created) VALUES (?, ?, ?, ?, ?)').bind(key, f.a.id, type, body.byteLength, Date.now()).run();
  return json({ ok: true, media: key });
}

/** Stream a stored video, with byte ranges so phones can seek. */
async function getMedia(request, env, key) {
  if (key.startsWith('seed/')) {
    const file = SEED_FILES[key.slice(5)];
    if (!file) return json({ error: 'not-found' }, 404);
    return env.ASSETS.fetch(new Request(new URL(file[0], request.url), request));
  }
  if (!env.MEDIA || !/^[a-z0-9-]{1,40}\/[a-z0-9]{12}$/.test(key)) return json({ error: 'not-found' }, 404);
  const m = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '');
  const head = await env.MEDIA.head(key);
  if (!head) return json({ error: 'not-found' }, 404);
  const size = head.size, start = m ? Number(m[1]) : 0, end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || end < start) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  const obj = await env.MEDIA.get(key, m ? { range: { offset: start, length: end - start + 1 } } : {});
  const headers = { 'content-type': head.httpMetadata?.contentType ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=31536000, immutable', 'content-length': String(end - start + 1), 'x-content-type-options': 'nosniff' };
  if (m) headers['content-range'] = `bytes ${start}-${end}/${size}`;
  return new Response(obj.body, { status: m ? 206 : 200, headers });
}

/** The demo space: its own database, a public demo reviewer key, no alerts. Nothing here touches the real database. */
async function demoEnv(env) {
  if (!env.DB_DEMO || !(await env.DB_DEMO.prepare('SELECT 1 FROM hits WHERE k = ?').bind(DEMO_MARK).first())) return null; // not set up as the demo database
  // first visit after the database was made (or after every demo appeal was deleted): put the demo animals in
  if (!(await env.DB_DEMO.prepare("SELECT 1 FROM appeals WHERE type = 'seed' LIMIT 1").first())) await seedDemo(env.DB_DEMO, env.MEDIA, sha);
  return { ...env, DB: env.DB_DEMO, DEMO: true, ADMIN_KEY_HASH: await sha(DEMO_REVIEWER_KEY), NOTIFY_URL: undefined };
}

/** /demo/... serves the same pages; they detect demo mode from the address and call /demo/api/. */
async function demoPage(request, env) {
  const url = new URL(request.url);
  let p = url.pathname.slice(5) || '/';
  if (p.endsWith('.html')) p = p.slice(0, -5); // ask for the clean path so the asset server does not redirect out of /demo
  if (p === '/index') p = '/';
  const res = await env.ASSETS.fetch(new Request(new URL(p + url.search, url), request));
  const loc = res.headers.get('location');
  if (loc && res.status >= 300 && res.status < 400) {
    const to = new URL(loc, url);
    return Response.redirect(new URL(`/demo${to.pathname}${to.search}`, url).href, res.status);
  }
  return res;
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    try {
      if (path.startsWith('/demo/api/')) { const d = await demoEnv(env); return d ? await api(request, d) : json({ error: 'demo-off' }, 404); }
      if (path.startsWith('/api/')) return await api(request, env);
    } catch (e) { console.error(e); return json({ error: 'server' }, 500); }
    if ((path === '/demo' || path.startsWith('/demo/')) && !env.DB_DEMO) return Response.redirect(new URL('/', request.url).href, 302); // demo not set up here
    if (path === '/demo') return Response.redirect(new URL('/demo/', request.url).href, 301);
    if (path.startsWith('/demo/')) return demoPage(request, env);
    return env.ASSETS.fetch(request);
  },
  // every night: put the demo space back to its starting state
  async scheduled(event, env) {
    if (await demoEnv(env)) await seedDemo(env.DB_DEMO, env.MEDIA, sha);
  },
};
