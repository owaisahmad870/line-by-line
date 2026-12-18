// Personal details on a bill are covered by default; prices and item names are not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { autoHide } from '../redact.js';

const line = (y, ...ts) => ts.map((t, k) => ({ t, x0: k * 120, x1: k * 120 + 100, y, h: 20 }));
test('covers names, phones, IC numbers and emails, keeps prices and items', () => {
  const words = [...line(10, 'Owner:', 'Siti', 'Aminah'), ...line(40, 'Tel', '012-345', '6789'), ...line(70, 'IC', '900101-14-5678'),
    ...line(100, 'aina@example.com'), ...line(130, 'X-ray', '180.00'), ...line(160, 'Bandage', '35.00'), ...line(190, 'Contact', '0123456789')];
  const hidden = autoHide(words), shown = words.filter((_, i) => !hidden.has(i)).map((w) => w.t);
  assert.deepEqual(shown, ['Owner:', 'Tel', 'IC', 'X-ray', '180.00', 'Bandage', '35.00', 'Contact']);
});
