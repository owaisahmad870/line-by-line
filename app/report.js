// "Report" for an appeal, a news post or a message. Fixed reasons; the server needs three different people to act.
import { text } from './text.js';
import { post } from './remote.js';
import { get, set } from './store.js';

/** A random id this browser keeps, so one person counts once even on different networks. Nothing else about them. */
function reporterId() {
  let id = get('reporter-id', null);
  if (typeof id !== 'string' || !/^[a-z0-9]{16,64}$/.test(id)) { id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); set('reporter-id', id); }
  return id;
}

const t = text.report;
let dlg = null;
function dialog() {
  if (dlg) return dlg;
  dlg = document.createElement('dialog'); dlg.className = 'report';
  dlg.innerHTML = `<form method="dialog" novalidate><h2></h2><fieldset class="reasons"></fieldset><label for="rp-note"></label>
    <textarea id="rp-note" class="text" rows="2" maxlength="200"></textarea><p class="error" role="alert"></p>
    <button class="pay" type="submit"></button><button class="quiet" type="button" value="cancel"></button></form>`;
  dlg.querySelector('h2').textContent = t.title;
  dlg.querySelector('label').textContent = t.note;
  dlg.querySelector('button[type=submit]').textContent = t.send;
  dlg.querySelector('button.quiet').textContent = text.close;
  dlg.querySelector('button.quiet').onclick = () => dlg.close();
  dlg.querySelector('.reasons').append(...Object.entries(t.reasons).map(([k, v], i) => {
    const l = document.createElement('label'), r = Object.assign(document.createElement('input'), { type: 'radio', name: 'reason', value: k, checked: i === 0 });
    l.append(r, ' ', v); return l;
  }));
  document.body.append(dlg);
  return dlg;
}

/** A small "Report" button for one item. done(text) shows the outcome. */
export function reportButton(appeal, type, id, label = t.item) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet report-btn', textContent: label });
  b.onclick = () => {
    const d = dialog(), f = d.querySelector('form'), err = d.querySelector('.error');
    err.textContent = ''; f.querySelector('textarea').value = '';
    f.onsubmit = async (e) => {
      e.preventDefault();
      const r = await post('report', { appeal, type, id, reporter: reporterId(), reason: f.querySelector('input[name=reason]:checked').value, note: f.querySelector('textarea').value });
      if (!r.ok) { err.textContent = r.error === 'offline' ? text.errors.offline : t.failed; return; }
      d.close(); b.replaceWith(Object.assign(document.createElement('span'), { className: 'small reported', textContent: t.sent }));
    };
    d.showModal();
  };
  return b;
}
