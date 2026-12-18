// "Paid for by Luna, for Milo": a card drawn in the browser. The pet photo is never uploaded.
import { text as t } from './text.js';
import { rm } from './bill.js';

const FONT = 'ui-rounded, "SF Pro Rounded", "Trebuchet MS", system-ui, sans-serif';

/** The page's cat drawing as an image, with the colours and care it shows now. */
async function catImage(svg) {
  const css = getComputedStyle(document.body), v = (k) => css.getPropertyValue(k).trim();
  const copy = svg.cloneNode(true);
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', 680); copy.setAttribute('height', 400);
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = `.fu{fill:${v('--fur')}}.fs{stroke:${v('--fur')}}.f2{fill:${v('--fur2')}}.f2s{stroke:${v('--fur2')}}.ss{stroke:${v('--stripe')}}
    .lf{fill:#fff6ea}.ls{stroke:#fff6ea}.toe{stroke:#b98a5c}.care{display:none}.care.on{display:inline}.happy{display:none}
    ${svg.classList.contains('wrapped') || svg.classList.contains('nocut') ? '.cut{display:none}' : ''}`;
  copy.prepend(style);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  try { const img = new Image(); img.src = url; await img.decode(); return img; } finally { URL.revokeObjectURL(url); }
}

function wrap(ctx, words, width) {
  const lines = [];
  for (const w of words.split(' ')) {
    const last = lines.at(-1);
    if (last && ctx.measureText(`${last} ${w}`).width <= width) lines[lines.length - 1] = `${last} ${w}`;
    else lines.push(w);
  }
  return lines;
}

export async function makeCard({ pet, photo, name, line, sen, svg, cutout }) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#bfe0d2'; ctx.fillRect(0, 0, 1080, 1350);

  // the pet, in a circle
  ctx.save(); ctx.beginPath(); ctx.arc(230, 230, 140, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.clip();
  if (photo) {
    const k = Math.max(280 / photo.width, 280 / photo.height);
    ctx.drawImage(photo, 230 - (photo.width * k) / 2, 230 - (photo.height * k) / 2, photo.width * k, photo.height * k);
  } else {
    ctx.fillStyle = '#2446c8';
    for (const [x, y, r] of [[230, 262, 46], [180, 198, 20], [212, 174, 20], [248, 174, 20], [280, 198, 20]]) { ctx.beginPath(); ctx.ellipse(x, y, r, r * 1.15, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.restore();
  ctx.lineWidth = 8; ctx.strokeStyle = '#22304f'; ctx.beginPath(); ctx.arc(230, 230, 140, 0, Math.PI * 2); ctx.stroke();

  ctx.fillStyle = '#22304f'; ctx.font = `800 74px ${FONT}`;
  wrap(ctx, t.card(pet, name), 560).slice(0, 4).forEach((l, i) => ctx.fillText(l, 420, 170 + i * 84));

  // the bill, with the line crossed out
  ctx.fillStyle = '#f6b3c4'; ctx.save(); ctx.translate(540, 1010); ctx.rotate(0.012); ctx.fillRect(-440, -210, 900, 440); ctx.restore();
  ctx.fillStyle = '#fff'; ctx.fillRect(90, 790, 900, 440);
  if (cutout) {
    const img = new Image(); img.src = cutout; await img.decode();
    const k = Math.min(620 / img.width, 330 / img.height), w = img.width * k, h = img.height * k;
    ctx.save(); ctx.shadowColor = 'rgba(34,48,79,.35)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
    ctx.drawImage(img, 130, 820 - h, w, h); ctx.restore();
  } else ctx.drawImage(await catImage(svg), 120, 480, 600, 353);
  ctx.fillStyle = '#4d5a75'; ctx.font = `600 40px ${FONT}`; ctx.fillText(t.sample, 140, 900);
  ctx.fillStyle = '#22304f'; ctx.fillRect(140, 925, 800, 5);
  ctx.font = `700 58px ${FONT}`;
  const shown = wrap(ctx, line, 560)[0];
  ctx.fillText(shown, 140, 1030);
  ctx.textAlign = 'right'; ctx.fillText(rm(sen), 940, 1030); ctx.textAlign = 'left';
  ctx.strokeStyle = '#2446c8'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(130, 1016); ctx.bezierCurveTo(400, 996, 620, 1030, 950, 1010); ctx.stroke();
  ctx.save(); ctx.translate(760, 1140); ctx.rotate(-0.19); ctx.strokeStyle = '#a3195b'; ctx.lineWidth = 10; ctx.strokeRect(-150, -60, 300, 110);
  ctx.fillStyle = '#a3195b'; ctx.font = `800 80px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(t.stamp, 0, 25); ctx.restore();

  ctx.fillStyle = '#22304f'; ctx.font = `600 38px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(t.cardFoot, 540, 1305);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}
