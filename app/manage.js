// Rescuer tools for appeals published from this phone: list and delete, the clinic confirmation link, the health card.
import { text } from './text.js';
import { get, set } from './store.js';
import { post, ensureHuman, passHeaders } from './remote.js';
import { HEALTH_KINDS } from './appealcheck.js';

const t = text.rescuer, $ = (id) => document.getElementById(id);
const mine = () => { const l = get('my-appeals', []); return Array.isArray(l) ? l.filter((m) => m?.id && m?.key) : []; };
const pick = (sel) => mine().find((m) => m.id === $(sel).value);

function fill() {
  const list = mine();
  for (const sel of document.querySelectorAll('.mine-select')) { const keep = sel.value; sel.replaceChildren(...list.map((m) => new Option(m.name, m.id))); if (keep) sel.value = keep; }
  $('manage-list').replaceChildren(...(list.length ? list : [null]).map((m) => {
    const li = document.createElement('li');
    if (!m) { li.textContent = t.manageNone; return li; }
    const del = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: t.del });
    del.onclick = async () => {
      if (!confirm(t.delAsk(m.name))) return;
      const r = await post('appeal-delete', { appeal: m.id, key: m.key });
      if (r.ok || r.status === 404) { set('my-appeals', mine().filter((x) => x.id !== m.id)); fill(); alert(t.deleted(m.name)); }
    };
    li.append(Object.assign(document.createElement('a'), { href: `appeal.html?a=${m.id}`, textContent: `${t.open}: ${m.name}` }), ' ', del);
    return li;
  }));
  loadHealth();
}

// clinic confirmation link
$('cf-make').onclick = async () => {
  const m = pick('cf-who'); if (!m) return;
  const r = await post('confirm-link', { appeal: m.id, key: m.key });
  if (!r.token) return;
  const url = new URL(`confirm.html?a=${m.id}&t=${r.token}`, location.href).href;
  const a = (await (await fetch(`api/appeal/${m.id}`)).json()).appeal;
  const phone = (a?.clinicInfo?.phone ?? '').replace(/\D/g, '').replace(/^0/, '60');
  $('cf-link').value = url;
  $('cf-wa').href = `https://wa.me/${phone}?text=${encodeURIComponent(t.confirmMsg(m.name, url))}`;
  $('cf-out').hidden = false;
};

// health card
$('hc-kind').replaceChildren(...HEALTH_KINDS.map((k) => new Option(text.health.kinds[k], k)));
$('hc-date').max = $('hc-date').value = new Date().toISOString().slice(0, 10);
let hcRx = null;
$('hc-photo').onchange = async () => {
  hcRx = null; const f = $('hc-photo').files[0]; $('hc-redact').hidden = !f;
  if (!f) return;
  const P = await import('./photo.js'), R = await import('./redact.js'), c = await P.toCanvas(f), r = await P.readPhoto(c);
  const hidden = R.autoHide(r.words), paint = () => R.draw(c, r.words, hidden, $('hc-canvas'));
  $('hc-canvas').onclick = (ev) => { const b = $('hc-canvas').getBoundingClientRect(), i = R.wordAt(r.words, ((ev.clientX - b.left) / b.width) * c.width, ((ev.clientY - b.top) / b.height) * c.height); if (i >= 0) { if (hidden.has(i)) hidden.delete(i); else hidden.add(i); paint(); } };
  paint(); hcRx = () => R.draw(c, r.words, hidden);
};
async function loadHealth() {
  const m = pick('hc-who'); if (!m) { $('hc-list').replaceChildren(); return; }
  const r = await (await fetch(`api/appeal/${m.id}`)).json();
  if (!$('hc-clinic').value && r.appeal?.clinicInfo) $('hc-clinic').value = r.appeal.clinicInfo.name;
  $('hc-list').replaceChildren(...(r.health ?? []).map((h) => {
    const li = document.createElement('li'), rm = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: t.remove });
    rm.onclick = async () => { await post('health-remove', { appeal: m.id, key: m.key, id: h.id }); loadHealth(); };
    li.append(`${h.date}: ${text.health.kinds[h.kind]}: ${h.what} `, rm); return li;
  }));
}
$('hc-who').onchange = loadHealth;
$('health-form').onsubmit = async (e) => {
  e.preventDefault(); $('hc-error').textContent = ''; $('hc-done').textContent = '';
  const m = pick('hc-who'); if (!m) return;
  let media = [];
  if (hcRx) {
    const M = await import('./media.js'), blob = await M.shrinkImage(await new Promise((ok) => hcRx().toBlob(ok, 'image/png')));
    await ensureHuman();
    const up = await (await fetch(`api/media?appeal=${m.id}`, { method: 'POST', body: blob, headers: { 'content-type': blob.type, 'x-key': m.key, ...passHeaders() } })).json();
    if (!up.media) { $('hc-error').textContent = text.media.uploadFailed; return; }
    media = [up.media];
  }
  const r = await post('health', { appeal: m.id, key: m.key, date: $('hc-date').value, kind: $('hc-kind').value, what: $('hc-what').value, clinic: $('hc-clinic').value, weightKg: $('hc-weight').value || null, media });
  if (!r.ok) { $('hc-error').textContent = t.hBad; return; }
  $('hc-done').textContent = t.hAdded; $('hc-what').value = ''; $('hc-weight').value = ''; $('hc-photo').value = ''; $('hc-redact').hidden = true; hcRx = null;
  loadHealth();
};
addEventListener('my-appeals', fill);
fill();
