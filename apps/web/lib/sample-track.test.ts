import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sheetRows, trackOfNotes } from '../components/sample/schedule';

test('the notes of the sheet give the dates', () => {
  assert.deepEqual(trackOfNotes(['PP ok/P . S 28.07.', 'Black Fok 20.07.', 'Cut ok25.07', 'Emb.S 30.07.'], '2026-08'), { fabric: '2026-07-20', cut: '2026-07-25', printOut: '2026-07-28', embOut: '2026-07-30' });
  assert.deepEqual(trackOfNotes(['Stock/M Cut ok 21.07.', 'Mockup Cut ok 22.07.', 'ETA : 21.08.26.', 'Cut ok'], '2026-08'), {}); // a mock-up is not the sample
  assert.deepEqual(trackOfNotes(['Navy Fok 20.07./24.07.'], '2026-08'), { fabric: '2026-07-24' });
  const head = ['Buyer', 'Style No.', 'Sample Type', 'Qty(pcs)', 'Present Status', '', '', '', 'Remarks'];
  const [r] = sheetRows([head, ['ONL-JRSY', '15400558', 'PP', 5, 'Fabric Due', 'P . S 02.08.', 'Lace Due', 'Print', 'Fabric Delay']], 'PP', '2026-08');
  assert.deepEqual([r.stage, r.finish, r.note, r.track, r.delayReason], ['Fabric due', 'Print', 'Fabric Due · P . S 02.08. · Lace Due', { printOut: '2026-08-02' }, 'Fabric Delay']);
});
