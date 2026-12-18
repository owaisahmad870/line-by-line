// Rescuer page tabs: one tool at a time. The open tab is kept in the address (#news), so links and the back button work.
import { text } from './text.js';

const t = text.rescuer, nav = document.getElementById('tabs');
const panels = [...document.querySelectorAll('[data-tab]')];
const names = [...new Set(panels.map((p) => p.dataset.tab))];
const slug = (n) => n.replace(/^tab/, '').toLowerCase();
const buttons = names.map((n) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', role: 'tab', id: `tab-${slug(n)}`, textContent: t[n] });
  b.onclick = () => show(n, true);
  b.onkeydown = (e) => {
    const i = names.indexOf(n), j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1;
    if (j >= 0 && j < names.length) { e.preventDefault(); show(names[j], true); buttons[j].focus(); }
  };
  return b;
});
nav.append(...buttons);
function show(name, push) {
  for (const [i, n] of names.entries()) { buttons[i].setAttribute('aria-selected', String(n === name)); buttons[i].tabIndex = n === name ? 0 : -1; }
  for (const p of panels) { p.hidden = p.dataset.tab !== name; p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', `tab-${slug(p.dataset.tab)}`); }
  if (push) history.replaceState(null, '', `#${slug(name)}`);
}
const fromHash = names.find((n) => slug(n) === location.hash.slice(1));
show(fromHash ?? names[0], false);
// other scripts can open a tab, e.g. after publishing
addEventListener('open-tab', (e) => show(names.find((n) => slug(n) === e.detail) ?? names[0], true));
