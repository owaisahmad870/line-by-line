// The clinic's side of the confirmation link: shows the bill and records yes or no. No account needed.
import { text } from './text.js';
import { rm, setCurrency } from './bill.js';
import { post } from './remote.js';
import './demo.js';

const t = text.confirm, $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search);
for (const el of document.querySelectorAll('[data-t]')) el.textContent = text[el.dataset.t];
$('title').textContent = t.pageTitle; $('yes').textContent = t.yesBtn; $('no').textContent = t.noBtn; $('name-label').textContent = t.nameLabel;
const r = await (await fetch(`api/appeal/${encodeURIComponent(q.get('a') ?? '')}`)).json().catch(() => ({}));
if (!r.appeal || !q.get('t')) $('msg').textContent = t.badLink;
else {
  const a = r.appeal; setCurrency(a.currency);
  $('intro').textContent = t.pageIntro(a.name);
  $('clinic').textContent = `${a.clinicInfo?.name ?? ''}, ${a.clinicInfo?.town ?? ''}`;
  $('lines').replaceChildren(...a.lines.map((l) => Object.assign(document.createElement('li'), { textContent: `${l.name}: ${rm(l.sen)}` })));
  $('total').textContent = `${text.total}: ${rm(a.total)}`;
  const bill = (r.evidence ?? []).find((e) => e.kind === 'bill');
  if (bill) { $('bill-photo').src = `api/media/${bill.media}`; $('bill-photo').hidden = false; }
  $('bill').hidden = false;
  if (r.confirmation && r.confirmation.state !== 'pending') { $('msg').textContent = t.already; $('yes').disabled = $('no').disabled = true; }
  const answer = async (ans) => {
    $('yes').disabled = $('no').disabled = true;
    const x = await post('confirm', { appeal: a.id, token: q.get('t'), answer: ans, name: $('name').value });
    $('msg').textContent = x.ok ? t.thanks : x.error === 'already' ? t.already : t.badLink;
  };
  $('yes').onclick = () => answer('yes'); $('no').onclick = () => answer('no');
}
