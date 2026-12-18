// Demo mode: under /demo/ every page shows a banner, uses the demo space's own server data and its own saved copy.
import { DEMO, get, set } from './store.js';
import { text } from './text.js';
import { DEMO_IDS, DEMO_RESCUER_KEY } from './demodata.js';

const t = text.demoMode;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/** On a fresh demo phone the visitor owns the four demo appeals, so the rescuer tools work at once. */
function ownDemoAppeals() {
  const mine = get('my-appeals', []), list = Array.isArray(mine) ? mine : [];
  const missing = Object.entries(DEMO_IDS).filter(([id]) => !list.some((m) => m?.id === id));
  if (missing.length) set('my-appeals', [...list, ...missing.map(([id, name]) => ({ id, key: DEMO_RESCUER_KEY, name }))]);
}

if (DEMO) {
  ownDemoAppeals();
  document.querySelector('p.demo')?.setAttribute('hidden', ''); // the demo bar below says it all
  const msg = el('span', { role: 'status' });
  const reset = el('button', { type: 'button', className: 'quiet', textContent: t.reset });
  reset.onclick = async () => {
    reset.disabled = true; msg.textContent = ` ${t.resetting}`;
    const r = await fetch('api/demo-reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((x) => x.json()).catch(() => ({}));
    if (r.ok) {
      for (const k of Object.keys(localStorage)) if (k.startsWith('demo:') && k !== 'demo:lang') localStorage.removeItem(k);
      sessionStorage.removeItem('demo:admin-key');
      location.reload();
    } else { msg.textContent = r.wait ? ` ${t.resetWait(r.wait)}` : ''; reset.disabled = false; }
  };
  document.body.prepend(el('div', { className: 'demo-bar' }, el('p', {}, el('strong', { textContent: 'Demo. ' }), t.banner.slice(6), ' '),
    el('p', { className: 'demo-acts' }, reset, el('a', { href: '/', textContent: t.leave }), msg)));
  document.title = `Demo: ${document.title}`;
}
