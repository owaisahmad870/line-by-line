// Example appeals. Every animal, clinic, price, sponsor, gift and update here is made up and labelled as an example.
import { text } from './text.js';

const data = {
  milo: {
    fur: 'orange', cut: true, total: 45500, next: 'comel', cutout: 'examples/photos/milo.webp',
    match: { sen: 5000 },
    lines: [
      { id: 'checkup', sen: 5000 }, { id: 'clean', sen: 8500 }, { id: 'stitches', sen: 18000 },
      { id: 'bandage', sen: 3500, care: 'bandage' }, { id: 'medicine', sen: 4500, care: 'medicine' }, { id: 'followup', sen: 6000, care: 'collar' },
    ],
    start: [
      { id: 'example-1', line: 'checkup', sen: 5000 }, { id: 'example-2', line: 'clean', sen: 8500 },
      { id: 'example-3', line: 'stitches', sen: 18000 }, { id: 'example-4', line: 'bandage', sen: 2000 },
    ],
    updates: [{ id: 'example-u1', stage: 'treated', line: 'stitches' }],
  },
  comel: {
    fur: 'grey', cut: false, total: 24500, next: null, cutout: 'examples/photos/comel.webp',
    lines: [
      { id: 'checkup', sen: 5000 }, { id: 'vaccines', sen: 5000, care: 'medicine' },
      { id: 'spay', sen: 12000, care: 'collar' }, { id: 'fleas', sen: 2500 },
    ],
    start: [{ id: 'example-1', line: 'checkup', sen: 5000 }],
    updates: [],
  },
};

/** A full example appeal with its words filled in. */
export function appeal(id) {
  const d = data[id], w = text.examples[id];
  if (!d) return null;
  return {
    id, example: true, ...d, name: w.name, credit: w.credit,
    // example "who and where": made up, with no phone number, so nobody calls a real clinic by mistake
    clinicInfo: { name: w.clinic, town: 'Petaling Jaya', phone: '' }, rescuer: { name: text.exampleRescuer, town: 'Petaling Jaya' },
    evidence: [{ id: 'example-bill', kind: 'bill', src: `examples/${id}-bill.jpg` }],
    health: (w.health ?? []).map((h, i) => ({ id: `example-h${i}`, ...h })), kind: w.kind, story: w.story, clinic: w.clinic,
    lines: d.lines.map((l) => ({ ...l, name: w.lines[l.id] })),
    updates: d.updates.map((u) => ({ ...u, text: w.updates[u.id] })),
  };
}
export const exampleIds = Object.keys(data);
