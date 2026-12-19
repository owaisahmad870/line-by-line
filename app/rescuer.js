import { text, langButton } from './text.js';
import { exampleIds } from './appeals.js';
import { get, set, load, stages, shrink } from './store.js';
import { server, get as fetchJson, post } from './remote.js';
import { attachAll, checkFiles } from './media.js';
import './demo.js';

const t = text.rescuer, $ = (id) => document.getElementById(id);
for (const el of document.querySelectorAll('[data-t]')) el.textContent = text[el.dataset.t];
for (const el of document.querySelectorAll('[data-r]')) el.textContent = t[el.dataset.r];

const online = await server();
// Appeals this phone published to the server, with their secret key (needed to post news). Kept on this phone only.
export const myAppeals = () => { const l = get('my-appeals', []); return Array.isArray(l) ? l.filter((x) => x && typeof x.id === 'string' && typeof x.key === 'string') : []; };
const remote = new Map(); // id -> { appeal, news }
let stage = 'treated', touched = false;

async function loadRemote() {
  if (!online) return;
  for (const m of myAppeals()) {
    const r = await fetchJson(`appeal/${m.id}`);
    if (r.status === 200) remote.set(m.id, { appeal: r.appeal, news: r.news, gifts: Array.isArray(r.gifts) ? r.gifts : [], key: m.key, video: Boolean(r.video) });
  }
}
const appeals = () => [...exampleIds.map(load), ...[...remote.values()].map((r) => r.appeal), ...(online ? [] : [load('mine')])].filter(Boolean);
const current = () => remote.get($('who').value)?.appeal ?? load($('who').value);

export async function fillWho(select) {
  await loadRemote();
  const keep = select ?? $('who').value;
  $('who').replaceChildren(...appeals().map((a) => new Option(exampleIds.includes(a.id) ? `${a.name} (example)` : a.name, a.id)));
  if (keep && [...$('who').options].some((o) => o.value === keep)) $('who').value = keep;
  touched = false;
  fillForm();
}

function fillForm() {
  const a = current(), keep = $('about').value;
  $('about').replaceChildren(new Option(t.whole, ''), ...a.lines.map((l) => new Option(l.name, l.id)));
  if (a.lines.some((l) => l.id === keep)) $('about').value = keep;
  if (!touched) $('sentence').value = t.templates[stage](a.name);
  $('sad-note').hidden = stage !== 'sad';
  showMine();
}

$('stages').append(...stages.map((s) => {
  const label = document.createElement('label'), input = document.createElement('input');
  input.type = 'radio'; input.name = 'stage'; input.value = s; input.checked = s === stage;
  input.onchange = () => { stage = s; fillForm(); };
  label.append(input, ' ', text.stages[s]);
  label.className = `stage ${s}`;
  return label;
}));

// Paid lines with no news on them yet: the one thing donors are waiting to see.
function showTodo() {
  const items = [...remote.values()].map(({ appeal: a, news, gifts }) => {
    const waiting = a.lines.filter((l) => gifts.some((g) => g.line === l.id) && !news.some((u) => u.line === l.id));
    if (!waiting.length) return null;
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.className = 'small-btn'; b.textContent = t.todoGo;
    b.onclick = () => { $('who').value = a.id; touched = false; fillForm(); $('about').value = waiting[0].id; $('sentence').focus(); };
    li.append(t.todo(a.name, waiting.length === 1 ? waiting[0].name : waiting.map((l) => l.name), waiting.length), ' ', b);
    return li;
  }).filter(Boolean);
  $('todo').replaceChildren(...items);
  $('todo').hidden = !items.length;
}

function showMine() {
  showTodo();
  const a = current(), r = remote.get(a.id);
  const list = r ? r.news : get(`updates-${a.id}`, []);
  $('mine').replaceChildren(...(Array.isArray(list) ? list : []).map((u) => {
    const li = document.createElement('li'), p = document.createElement('p'), b = document.createElement('button');
    p.textContent = `${text.stages[u.stage] ?? ''}: ${u.text ?? ''}`;
    b.type = 'button'; b.className = 'quiet'; b.textContent = t.remove;
    b.onclick = async () => {
      if (r) { await post('news-remove', { appeal: a.id, key: r.key, id: u.id }); r.news = r.news.filter((x) => x.id !== u.id); }
      else set(`updates-${a.id}`, list.filter((x) => x.id !== u.id));
      showMine();
    };
    li.append(p, b);
    return li;
  }));
}

$('sentence').oninput = () => { touched = true; };
$('who').onchange = () => { touched = false; fillForm(); };
$('news-form').onsubmit = async (e) => {
  e.preventDefault();
  $('news-error').textContent = ''; $('posted').textContent = '';
  const a = current(), r = remote.get(a.id), words = $('sentence').value.trim();
  if (!words) return $('sentence').focus();
  const files = [...$('news-photo').files];
  let extra = {};
  if (files.length && r) extra = await attachAll(files, a.id, { key: r.key }, r.video, (s) => { $('posted').textContent = s; });
  else if (files.length) {
    // example animals keep news on this phone: one photo, no video
    const bad = checkFiles(files);
    if (bad || files.some((f) => f.type.startsWith('video/'))) extra = { error: bad || t.videoLocal };
    else { try { extra = { photo: await shrink(files[0]) }; } catch { extra = { error: t.photoBig }; } }
  }
  if (extra.error) { $('news-error').textContent = extra.error; return; }
  const update = { stage, line: $('about').value, text: words.slice(0, 300), ...extra };
  if (r) {
    const res = await post('news', { appeal: a.id, key: r.key, ...update });
    if (!res.ok) { $('news-error').textContent = res.error === 'offline' ? text.errors.offline : t.full; return; }
    r.news = [{ id: res.id, ...update, at: Date.now() }, ...r.news];
  } else {
    const list = get(`updates-${a.id}`, []);
    if (!set(`updates-${a.id}`, [...(Array.isArray(list) ? list : []), { id: `u-${Date.now()}`, ...update, at: Date.now() }])) { $('news-error').textContent = t.full; return; }
  }
  $('posted').textContent = (r ? t.posted(a.name) : t.postedLocal(a.name)) + ' ';
  $('posted').append(Object.assign(document.createElement('a'), { href: `appeal.html?a=${a.id}`, textContent: t.see }));
  $('news-photo').value = ''; touched = false;
  fillForm();
};
await fillWho();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {}); // offline use
langButton();
