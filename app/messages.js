// Messages (GLOSSARY) from donors whose gift stands on this appeal (and from its rescuer), with an optional photo or short video.
import { text as t } from './text.js';
import { post } from './remote.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
import { attachAll, mediaEl } from './media.js';
import { reportButton } from './report.js';

/**
 * The messages under one news post (parent = its id) or on the whole appeal (parent = '').
 * ctx: { appeal, lines, messages, me: { gift, secret } | null, key: rescuer key | null, video, changed() }
 */
export function thread(parent, ctx) {
  const box = el('div', { className: 'thread' });
  const list = ctx.messages.filter((c) => c.parent === parent);
  if (list.length) box.append(el('ul', { className: 'comments' }, ...list.map((c) => messageEl(c, ctx))));
  const canWrite = Boolean(ctx.me || ctx.key);
  if (!canWrite) {
    if (parent === '') box.append(el('p', { className: 'small', textContent: t.messages.payToComment }));
    return box;
  }
  const open = el('button', { type: 'button', className: 'quiet', textContent: parent ? t.messages.reply : t.messages.write });
  open.onclick = () => { open.hidden = true; box.append(form(parent, ctx, () => { open.hidden = false; })); };
  box.append(open);
  return box;
}

function messageEl(c, ctx) {
  const line = ctx.lines.find((l) => l.id === c.line);
  const who = c.author === 'rescuer' ? t.messages.rescuer : t.messages.donor(c.name, line?.name);
  const li = el('li', { className: `comment ${c.author}` },
    el('p', { className: 'who', textContent: who }), el('p', { textContent: c.text }));
  if (c.photo || c.media?.length) li.append(mediaEl(c.media, c.photo, t.messages.photoAlt));
  const mine = ctx.me && c.gift === ctx.me.gift;
  if (!mine) li.append(reportButton(ctx.appeal, 'comment', c.id));
  if (ctx.key || mine) {
    const rm = el('button', { type: 'button', className: 'quiet', textContent: t.messages.remove });
    rm.onclick = async () => {
      const r = await post('comment-remove', { appeal: ctx.appeal, id: c.id, ...(ctx.key ? { key: ctx.key } : { gift: ctx.me.gift, secret: ctx.me.secret }) });
      if (r.ok) ctx.changed();
    };
    li.append(rm);
  }
  return li;
}

function form(parent, ctx, closed) {
  const id = `cf-${Math.random().toString(36).slice(2, 7)}`;
  const f = el('form', { className: 'comment-form', noValidate: true });
  f.innerHTML = `<label for="${id}-t"></label><textarea id="${id}-t" class="text" rows="3" maxlength="300"></textarea>
    <label for="${id}-n"></label><input id="${id}-n" class="text" maxlength="30" autocomplete="off">
    <label for="${id}-f"></label><input id="${id}-f" type="file" accept="image/*,video/*" multiple>
    <p class="small hint"></p><p class="error" role="alert"></p>
    <div class="row-btns"><button class="small-btn" type="submit"></button> <button class="quiet" type="button"></button></div>`;
  const [lt, ln, lf] = f.querySelectorAll('label');
  lt.textContent = t.messages.textLabel; ln.textContent = t.messages.nameLabel; lf.textContent = t.messages.fileLabel;
  f.querySelector('.hint').textContent = ctx.video ? t.media.hint : t.media.off;
  if (ctx.key) { ln.hidden = true; f.querySelector(`#${id}-n`).hidden = true; }
  const [send, cancel] = f.querySelectorAll('.row-btns button');
  send.textContent = t.messages.post; cancel.textContent = t.close;
  cancel.onclick = () => { f.remove(); closed(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const err = f.querySelector('.error'), words = f.querySelector('textarea').value.trim();
    err.textContent = '';
    if (!words) return f.querySelector('textarea').focus();
    send.disabled = true; send.textContent = t.messages.sending;
    const who = ctx.key ? { key: ctx.key } : { gift: ctx.me.gift, secret: ctx.me.secret };
    const extra = await attachAll(f.querySelector('input[type=file]').files, ctx.appeal, who, ctx.video, (s) => { send.textContent = s || t.messages.sending; });
    if (extra.error) { err.textContent = extra.error; send.disabled = false; send.textContent = t.messages.post; return; }
    const r = await post('comment', { appeal: ctx.appeal, parent, text: words, name: f.querySelector(`#${id}-n`).value.trim(), ...who, ...extra });
    send.disabled = false; send.textContent = t.messages.post;
    if (!r.ok) { err.textContent = r.error === 'pay-first' ? t.messages.payFirst : r.error === 'offline' ? t.errors.offline : t.messages.failed; return; }
    f.remove(); closed(); ctx.changed();
  };
  queueMicrotask(() => f.querySelector('textarea').focus());
  return f;
}
