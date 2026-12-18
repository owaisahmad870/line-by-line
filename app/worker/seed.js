// Demo space content: four made-up animals with news, photos, looping clips, health cards, messages, gifts and evidence.
// Written into the demo database only (never the real one). Runs on reset and every night.

/** Seed files: 12-character names (the media key format) to files served from the site. */
export const SEED_FILES = {
  clipmilo0001: ['/demo-media/clip-milo.mp4', 'video/mp4'], clipcomel001: ['/demo-media/clip-comel.mp4', 'video/mp4'],
  cliptabby001: ['/demo-media/clip-tabby.mp4', 'video/mp4'], clippair0001: ['/demo-media/clip-pair.mp4', 'video/mp4'],
  clipnap00001: ['/demo-media/clip-nap.mp4', 'video/mp4'], clipkitten01: ['/demo-media/clip-kitten.mp4', 'video/mp4'],
  photomilo001: ['/demo-media/photo-milo.webp', 'image/webp'], photocomel01: ['/demo-media/photo-comel.webp', 'image/webp'],
  phototabby01: ['/demo-media/photo-tabby.webp', 'image/webp'], photopair001: ['/demo-media/photo-pair.webp', 'image/webp'],
  photonap0001: ['/demo-media/photo-nap.webp', 'image/webp'], photokitten1: ['/demo-media/photo-kitten.webp', 'image/webp'],
  billmilo0001: ['/examples/milo-bill.jpg', 'image/jpeg'], billcomel001: ['/examples/comel-bill.jpg', 'image/jpeg'],
  billbobo0001: ['/examples/bobo-bill.jpg', 'image/jpeg'],
};
const m = (name) => ({ key: `seed/${name}`, type: SEED_FILES[name][1] });

import { DEMO_RESCUER_KEY, DEMO_CONFIRM } from '../demodata.js';
import { chain } from '../ledger.js';

const WHO = (clinic, town) => ({ clinic: { name: clinic, town, phone: '' }, rescuer: { name: 'Demo Rescue Team', town } });
const DAY = 864e5;

const ANIMALS = [
  {
    id: 'demo-milo', days: 9, currency: 'MYR', name: 'Milo', kind: 'orange cat', story: 'Milo cut his back leg on a fence.',
    cutout: 'examples/photos/milo.webp', match: { sen: 20000 }, ...WHO('Example Animal Clinic', 'Petaling Jaya'),
    credit: 'Photos: "Halloween at home" by Ani Carrington (Flickr), CC BY 2.0, and CC0 photos (see demo-media/CREDITS.txt). Clips are made from photos. Milo is made up.',
    lines: [['Check-up', 5000], ['Cleaning the cut', 8500], ['Stitches', 18000], ['Bandage', 3500], ['Medicine', 4500], ['Last check before home', 6000]],
    gifts: [[0, 2500], [1, 4000], [2, 9000], [3, 1000], [4, 1500]], // the 1:1 match doubles each; 2,000 of the pool stays for visitors
    news: [
      { days: 8, stage: 'treated', line: 2, text: 'The vet cleaned Milo\'s cut and closed it with six stitches. He purred through the whole check-up.', media: ['clipmilo0001', 'photomilo001'] },
      { days: 3, stage: 'recovering', line: '', text: 'Milo is eating well again and has started asking for breakfast at 6 am.', media: ['photonap0001'] },
    ],
    messages: [
      { days: 7, by: 0, name: 'Aina', text: 'Get well soon, Milo! My two say hello.', media: ['photopair001'] },
      { days: 5, by: 2, name: 'Wei Jie', text: 'Paid for part of the stitches. Brave boy.', parent: 0 },
      { days: 2, by: 'rescuer', text: 'Thank you all. The stitches come out next week.', parent: 1 },
      { days: 1, by: 4, name: '', text: 'Here is my cat cheering him on.', media: ['cliptabby001'] },
    ],
    health: [[8, 'surgery', 'Cut on the back leg cleaned and closed with six stitches', 0], [8, 'weight', 'Weighed at the clinic', 3900], [105, 'vaccine', 'Yearly vaccine', 0]],
    evidence: [['bill', 'billmilo0001', 45500]], confirm: ['yes', 'Front desk'],
  },
  {
    id: 'demo-comel', days: 30, currency: 'MYR', name: 'Comel', kind: 'grey tabby cat', story: 'Comel was found under a car. She needed vaccines and spaying before adoption.',
    cutout: 'examples/photos/comel.webp', ...WHO('Example Animal Clinic', 'Petaling Jaya'),
    credit: 'Photo: KevinMena (WordPress Photo Directory), CC0. Clips are made from photos. Comel is made up.',
    lines: [['Check-up', 5000], ['Vaccines', 5000], ['Spaying', 12000], ['Flea treatment', 2500]],
    gifts: [[0, 5000], [1, 5000], [2, 6000], [2, 6000], [3, 2500]],
    news: [
      { days: 25, stage: 'treated', line: 2, text: 'Comel was spayed this morning and is waking up slowly.', media: ['photocomel01'] },
      { days: 4, stage: 'home', line: '', text: 'Comel went home with her new family today. Thank you for getting her here.', media: ['clipcomel001'] },
    ],
    messages: [
      { days: 20, by: 1, name: 'Priya', text: 'Paid for her vaccines. Welcome to the world, Comel!' },
      { days: 4, by: 3, name: 'Hafiz', text: 'Best news this week.', parent: 1 },
    ],
    health: [[29, 'visit', 'First check: healthy, a little thin', 0], [29, 'vaccine', 'First vaccine', 0], [25, 'surgery', 'Spayed', 0], [5, 'weight', 'Weighed before going home', 3100]],
    evidence: [['bill', 'billcomel001', 24500], ['receipt', 'billcomel001', 24500]], confirm: ['yes', 'Dr. Lim'],
  },
  {
    id: 'demo-bobo', days: 1, currency: 'MYR', name: 'Bobo', kind: 'orange tabby cat', story: 'Bobo was found weak and dehydrated near a market.',
    photo: 'demo-media/photo-tabby.webp', ...WHO('Example Animal Clinic', 'Shah Alam'),
    credit: 'Photo: snehgohil (WordPress Photo Directory), CC0. Bobo is made up.',
    lines: [['Consultation', 6000], ['Blood test', 9500], ['X-ray (2 views)', 18000], ['Drip fluids', 12000], ['Antibiotics 7 days', 3850]],
    gifts: [], news: [], messages: [], health: [[1, 'visit', 'Dehydrated, on a drip overnight', 0]],
    evidence: [['bill', 'billbobo0001', 49350]], confirm: ['pending'],
  },
  {
    id: 'demo-kopi', days: 5, currency: 'SGD', name: 'Kopi', kind: 'kitten', story: 'Kopi was found with an eye infection in Toa Payoh.',
    photo: 'demo-media/photo-kitten.webp', ...WHO('Example Vet SG', 'Toa Payoh'),
    credit: 'Photo: rawpixel (CC0). Clips are made from photos. Kopi is made up.',
    lines: [['Consultation', 6500], ['Eye drops', 2450], ['Follow-up check', 4000]],
    gifts: [[0, 6500]],
    news: [{ days: 2, stage: 'recovering', line: 1, text: 'Kopi\'s eye is clearing up. Drops twice a day for another week.', media: ['clipkitten01'] }],
    messages: [{ days: 1, by: 0, name: 'Mei', text: 'Go Kopi!' }],
    health: [[5, 'visit', 'Eye infection treated, drops for 7 days', 0], [5, 'weight', 'Weighed', 900]],
    evidence: [], confirm: ['yes', 'Reception'],
  },
];

const TABLES = ['appeals', 'gifts', 'news', 'comments', 'evidence', 'health', 'media', 'reports', 'confirmations', 'bills', 'photos', 'hits', 'reviewers', 'review_log', 'ledger'];

/** The demo database carries this row (set once when it is made), so a wrong binding can never wipe the real database. */
export const DEMO_MARK = 'demo-space';

/** Wipe the demo database (and demo uploads) and write the demo animals again. Refuses a database without the demo mark. */
export async function seedDemo(db, media, sha) {
  if (!(await db.prepare('SELECT 1 FROM hits WHERE k = ?').bind(DEMO_MARK).first())) throw new Error('not the demo database: no demo mark');
  const uploads = (await db.prepare("SELECT key FROM media WHERE key NOT LIKE 'seed/%'").all()).results.map((r) => r.key);
  if (media && uploads.length) await media.delete(uploads);
  await db.batch([...TABLES.map((t) => db.prepare(`DELETE FROM ${t}`)), db.prepare('INSERT INTO hits (k, n) VALUES (?, 1)').bind(DEMO_MARK)]);
  const now = Date.now(), keyHash = await sha(DEMO_RESCUER_KEY), stmts = [];
  for (const a of ANIMALS) {
    const lines = a.lines.map(([n, sen]) => ({ name: n, sen }));
    const data = { name: a.name, kind: a.kind, story: a.story, lines, clinic: a.clinic, rescuer: a.rescuer, cutout: a.cutout ?? null, photo: a.photo ?? null, match: a.match ?? null, credit: a.credit };
    stmts.push(db.prepare("INSERT INTO appeals (id, type, data, key_hash, created, currency, animal) VALUES (?, 'seed', ?, ?, ?, ?, ?)").bind(a.id, JSON.stringify(data), keyHash, now - a.days * DAY, a.currency, a.id));
    stmts.push(db.prepare('INSERT INTO bills (appeal, prices, total, created) VALUES (?, ?, ?, ?)').bind(a.id, JSON.stringify(lines.map((l) => l.sen)), lines.reduce((s, l) => s + l.sen, 0), now));
    for (const n of new Set([...a.news, ...a.messages].flatMap((x) => x.media ?? []).concat(a.evidence.map((e) => e[1]))))
      stmts.push(db.prepare('INSERT OR IGNORE INTO media (key, appeal, type, size, created) VALUES (?, ?, ?, 0, ?)').bind(`seed/${n}`, a.id, SEED_FILES[n][1], now));
    a.gifts.forEach(([line, sen], i) => stmts.push(db.prepare('INSERT INTO gifts (appeal, id, line, sen, created, secret_hash) VALUES (?, ?, ?, ?, ?, NULL)').bind(a.id, `seed-${a.id}-${i}`, `l${line + 1}`, sen, now - (a.days - 1) * DAY + i * 3600e3)));
    const newsIds = a.news.map((_, i) => `u${a.id.slice(5)}${i}`);
    a.news.forEach((n, i) => stmts.push(db.prepare('INSERT INTO news (appeal, id, stage, line, text, photo, media, at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)')
      .bind(a.id, newsIds[i], n.stage, n.line === '' ? '' : `l${n.line + 1}`, n.text, JSON.stringify((n.media ?? []).map(m)), now - n.days * DAY)));
    a.messages.forEach((c, i) => {
      const gift = typeof c.by === 'number' ? `seed-${a.id}-${c.by}` : '', line = typeof c.by === 'number' ? `l${a.gifts[c.by][0] + 1}` : '';
      stmts.push(db.prepare('INSERT INTO comments (appeal, id, parent, author, name, gift, line, text, photo, media, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)')
        .bind(a.id, `c${a.id.slice(5)}${i}`, c.parent === undefined ? '' : newsIds[c.parent], c.by === 'rescuer' ? 'rescuer' : 'donor', c.name || null, gift, line, c.text, JSON.stringify((c.media ?? []).map(m)), now - c.days * DAY));
    });
    a.health.forEach(([ago, kind, what, g], i) => stmts.push(db.prepare('INSERT INTO health (appeal, id, date, kind, what, clinic, weight_g, media, at, animal) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(a.id, `h${a.id.slice(5)}${i}`, new Date(now - ago * DAY).toISOString().slice(0, 10), kind, what, a.clinic.name, g || null, '[]', now, a.id)));
    a.evidence.forEach(([kind, file, total], i) => stmts.push(db.prepare('INSERT INTO evidence (appeal, id, kind, media, read_total, at) VALUES (?, ?, ?, ?, ?, ?)').bind(a.id, `e${a.id.slice(5)}${i}`, kind, `seed/${file}`, total, now - (a.days - i) * DAY)));
    stmts.push(db.prepare('INSERT INTO confirmations (appeal, token_hash, state, name, at) VALUES (?, ?, ?, ?, ?)').bind(a.id, await sha(DEMO_CONFIRM(a.id)), a.confirm[0], a.confirm[1] ?? null, now - DAY));
    // the money log, written as it would have been: the bill, then gifts, evidence and the clinic's answer in time order
    const items = [{ at: now - a.days * DAY, kind: 'bill', data: { lines: a.lines, total: lines.reduce((s, l) => s + l.sen, 0), currency: a.currency } },
      ...a.gifts.map(([line, sen], i) => ({ at: now - (a.days - 1) * DAY + i * 3600e3, kind: 'gift', data: { line: `l${line + 1}`, name: a.lines[line][0], sen } })),
      ...a.evidence.map(([kind, , total], i) => ({ at: now - (a.days - i) * DAY, kind: 'evidence', data: { kind, readTotal: total } })),
      ...(a.confirm[0] === 'pending' ? [] : [{ at: now - DAY, kind: 'clinic', data: { answer: a.confirm[0], name: a.confirm[1] ?? null } }])].sort((x, y) => x.at - y.at);
    for (const e of await chain(a.id, items)) stmts.push(db.prepare('INSERT INTO ledger (appeal, seq, at, kind, data, prev, hash) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(e.appeal, e.seq, e.at, e.kind, e.data, e.prev, e.hash));
  }
  await db.batch(stmts);
  return { animals: ANIMALS.length };
}
