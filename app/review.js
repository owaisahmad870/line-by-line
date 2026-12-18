// Review page for the team: open reports, the log of decisions, and (owner only) the reviewers. Keys stay in this tab.
import { text } from './text.js';
import { DEMO } from './store.js';
import './demo.js';

const KEY = DEMO ? 'demo:admin-key' : 'admin-key', t = text.review, $ = (id) => document.getElementById(id);
const label = { title: t.title, intro: t.intro, 'key-label': t.key, load: t.load, 'sign-out': t.signOut, 'reports-h': t.reportsTitle, 'log-h': t.logTitle, 'team-h': t.teamTitle, 'team-intro': t.teamIntro, 'team-name-label': t.teamName, 'team-add': t.teamAdd };
for (const [id, words] of Object.entries(label)) $(id).textContent = words;
const key = () => sessionStorage.getItem(KEY) ?? '';
const call = (path, body) => fetch(`api/${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin': key() }, body: JSON.stringify(body) } : { headers: { 'x-admin': key() } }).then((r) => r.json());
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const when = (ms) => new Date(ms).toLocaleString('en-MY', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function show() {
  const r = await call('reports');
  const signedIn = !r.error;
  $('key-form').hidden = signedIn; $('sign-out').hidden = !signedIn;
  for (const id of ['reports-sec', 'log-sec']) $(id).hidden = !signedIn;
  if (!signedIn) { $('msg').textContent = key() ? t.bad : ''; $('team-sec').hidden = true; return; }
  $('msg').textContent = t.signedIn(r.reviewer, r.reports.length);
  $('list').replaceChildren(...(r.reports.length ? r.reports.map(reportItem) : [el('li', { textContent: t.none })]));
  const log = (await call('review-log')).log ?? [];
  $('log').replaceChildren(...(log.length ? log.map((l) => el('li', { textContent: `${when(l.at)}: ${l.reviewer} ${t.actions[l.action] ?? l.action}${l.target_type ? ` ${t.kinds[l.target_type] ?? 'appeal'}` : ''}${l.detail ? ` ${l.detail}` : ''}${l.appeal ? ` (${l.appeal})` : ''}` })) : [el('li', { textContent: t.logNone })]));
  $('team-sec').hidden = !r.owner;
  if (r.owner) showTeam();
}

function reportItem(g) {
  const what = g.type === 'appeal' ? t.appeal(g.appealName) : `${t.kinds[g.type]} (${t.appeal(g.appealName)})`;
  const reasons = Object.entries(g.reasons).map(([k, n]) => `${text.report.reasons[k] ?? k}: ${n}`).join('; ');
  const state = g.type === 'appeal' ? t.status[g.status] : g.hidden ? t.hidden : t.status.ok;
  const li = el('li', { className: 'panel' }, el('p', { className: 'strong', textContent: what }));
  if (g.text) li.append(el('p', { textContent: g.text }));
  if (g.media) li.append(el('img', { src: `api/media/${g.media}`, alt: t.kinds[g.type] ?? '', className: 'thumb', loading: 'lazy' }));
  for (const words of [t.people(g.people), reasons, state, ...g.notes.map((n) => `"${n}"`)]) li.append(el('p', { className: 'small', textContent: words }));
  const row = el('p', { className: 'row-btns' }, el('a', { href: `appeal.html?a=${g.appeal}`, target: '_blank', rel: 'noopener', textContent: t.open }));
  for (const action of ['dismiss', 'remove']) {
    const b = el('button', { type: 'button', className: action === 'remove' ? 'small-btn danger' : 'small-btn', textContent: t[action] });
    b.onclick = async () => { b.disabled = true; const x = await call('review', { type: g.type, id: g.id, appeal: g.appeal, action }); if (x.ok) show(); else b.disabled = false; };
    row.append(b);
  }
  li.append(row);
  return li;
}

async function showTeam() {
  const { reviewers = [] } = await call('reviewers');
  $('team').replaceChildren(...reviewers.filter((v) => v.active).map((v) => {
    const b = el('button', { type: 'button', className: 'quiet', textContent: t.teamRemove });
    b.onclick = async () => { await call('reviewer-remove', { id: v.id }); show(); };
    return el('li', {}, `${v.name} `, b);
  }));
}
$('team-form').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('team-name').value.trim(); if (!name) return;
  const r = await call('reviewer-add', { name });
  if (r.key) { $('team-key').hidden = false; $('team-key').replaceChildren(`${t.teamKey(name)} `, el('code', { textContent: r.key })); $('team-name').value = ''; show(); }
};
$('key-form').onsubmit = (e) => { e.preventDefault(); sessionStorage.setItem(KEY, $('key').value); $('key').value = ''; show(); };
$('sign-out').onclick = () => { sessionStorage.removeItem(KEY); $('team-key').hidden = true; show(); };
show();
