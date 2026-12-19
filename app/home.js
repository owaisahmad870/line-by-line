// Home page: the ongoing appeals, examples first, then appeals rescuers published.
import { text as t, langButton, your } from './text.js';
import { rm, view, replayList, setCurrency } from './bill.js';
import { appeal, exampleIds } from './appeals.js';
import { server, get as fetchJson } from './remote.js';
import { DEMO, get } from './store.js';
import './demo.js';

// Old share links pointed at the home page: send them to the appeal page.
if (new URLSearchParams(location.search).has('a')) location.replace(`appeal.html${location.search}`);
for (const el of document.querySelectorAll('[data-t]')) el.textContent = t[el.dataset.t];
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

function card({ id, name, kind, story, total, lines, photo, cutout, tag, fur, currency }) {
  setCurrency(currency ?? 'MYR');
  const left = lines.reduce((s, l) => s + l.left, 0), paid = lines.filter((l) => !l.left).length;
  const pic = el('div', { className: `card-pic${cutout ? ' has-cutout' : ''}` });
  if (cutout) pic.append(el('img', { src: cutout, alt: `Photo of ${name}, ${kind}`, loading: 'lazy', className: 'cutout' }));
  else if (photo) pic.append(el('img', { src: photo, alt: `Photo of ${name}, ${kind}`, loading: 'lazy' }));
  else if (tag !== t.cardExample) {
    // no photo: a neutral paw, rather than a drawing of the wrong animal
    pic.classList.add('no-photo');
    pic.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><g><ellipse cx="32" cy="40" rx="13" ry="11"/><ellipse cx="17" cy="27" rx="5.5" ry="7"/><ellipse cx="27" cy="19" rx="5.5" ry="7"/><ellipse cx="37" cy="19" rx="5.5" ry="7"/><ellipse cx="47" cy="27" rx="5.5" ry="7"/></g></svg>';
  } else {
    const c = $('hero-cat').cloneNode(true);
    c.removeAttribute('id'); c.removeAttribute('hidden'); c.setAttribute('class', `cat fur-${fur ?? 'grey'}`);
    c.querySelectorAll('.care').forEach((g) => g.remove());
    pic.append(c);
  }
  // one segment per line, as wide as its price; paid lines are crossed out
  const strip = el('div', { className: 'strip', role: 'img', ariaLabel: t.cardLines(paid, lines.length) },
    ...lines.map((l) => el('span', { className: l.left ? (l.left < l.sen ? 'part' : '') : 'paid', style: `flex-grow:${l.sen}` })));
  return el('li', { className: 'card' }, pic,
    el('div', { className: 'card-body' },
      el('p', { className: 'tag', textContent: tag }),
      el('h3', { textContent: name }),
      el('p', { className: 'kind', textContent: kind }),
      story ? el('p', { className: 'story', textContent: story }) : '',
      strip,
      el('p', { className: 'money', textContent: left ? `${t.cardLeft(rm(left), rm(total))}. ${t.cardLines(paid, lines.length)}.` : t.cardDone }),
      el('a', { className: left ? 'pay' : 'small-btn', href: `appeal.html?a=${id}`, textContent: t.cardGo(name) })));
}

if (DEMO) {
  // the demo space has its own animals, so the built-in examples step aside
  const d = t.demoMode;
  $('demo-sec').hidden = false; $('demo-h').textContent = d.guideTitle; $('demo-lead').replaceChildren(d.tryWhy, ' ', el('a', { href: 'judges.html', textContent: d.judges }));
  $('demo-steps').replaceChildren(...d.guide.map(([title, how, href]) => el('li', {}, el('a', { href, textContent: title }), el('br'), how)));
} else fetch('/demo/api/health').then((r) => r.ok && r.json()).then((h) => { if (h?.ok) { $('demo-link').hidden = false; $('demo-link').firstChild.textContent = t.demoMode.try; } }).catch(() => {}); // link only where the demo runs
const examples = DEMO ? [] : exampleIds.map((id) => {
  const a = appeal(id), v = view(a, replayList(a, a.start, []).gifts);
  return card({ ...a, lines: v.lines, tag: t.cardExample });
});
$('cards').replaceChildren(...examples);
if (await server()) {
  const r = await fetchJson('appeals');
  const list = (r.appeals ?? []).sort((x, y) => Number(x.done) - Number(y.done));
  $('cards').append(...list.map((x) => card({ ...x, photo: typeof x.photo === 'string' ? x.photo : x.photo ? `api/photo/${x.id}` : null, cutout: typeof x.cutout === 'string' ? x.cutout : x.cutout ? `api/cutout/${x.id}` : null, tag: DEMO ? t.demoMode.card : t.cardVisitor })));
  $('cards-note').textContent = list.length ? t.cardsNote : '';
  // News the rescuer posted on lines this phone paid for. Only this phone knows which lines; nothing is sent.
  const mine = Object.values(get('my-gifts', {}) ?? {}).filter((g) => g && typeof g.a === 'string' && typeof g.line === 'string');
  const byAppeal = new Map(mine.map((g) => [g.a, new Set()])); mine.forEach((g) => byAppeal.get(g.a).add(g.line));
  const seen = new Set(get('seen-news', []) ?? []), items = [];
  for (const [id, lines] of byAppeal) {
    const r = await fetchJson(`appeal/${encodeURIComponent(id)}`);
    if (r.status !== 200) continue; // appeal gone (for example after the nightly demo reset)
    for (const u of r.news ?? []) {
      const line = r.appeal.lines.find((l) => l.id === u.line);
      if (!line || !lines.has(u.line)) continue;
      items.push({ at: u.at ?? 0, li: el('li', { className: seen.has(u.id) ? '' : 'new' },
        el('a', { href: `appeal.html?a=${encodeURIComponent(id)}#news-sec`, textContent: your(r.appeal.name, line.name) }),
        seen.has(u.id) ? '' : el('span', { className: 'new-tag', textContent: t.newTag }),
        el('p', { textContent: `${t.stages[u.stage] ?? ''}: ${u.text}` })) });
    }
  }
  $('yours').replaceChildren(...items.sort((x, y) => y.at - x.at).slice(0, 6).map((x) => x.li));
  $('yours-sec').hidden = !items.length;
} else $('cards-note').textContent = t.cardsOffline;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
langButton();
