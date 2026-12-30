import assert from 'node:assert/strict';
import test from 'node:test';
import { homeOf } from './navigation';
import { isTv, tvBoardOf } from './tv';

test('a TV is known by its name, or as a weak device without touch', () => {
  assert.equal(isTv({ userAgent: 'Mozilla/5.0 (Linux; Android 11; JVCO TV) Chrome/110', maxTouchPoints: 0 }), true);
  assert.equal(isTv({ userAgent: 'Mozilla/5.0 (Linux; Android 11; Box) Chrome/110', deviceMemory: 2, maxTouchPoints: 0 }), true);
  assert.equal(isTv({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130', deviceMemory: 2, maxTouchPoints: 5 }), false);
  assert.equal(isTv({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', deviceMemory: 8, maxTouchPoints: 0 }), false);
  assert.equal(isTv({ userAgent: 'Mozilla/5.0 (Macintosh) Firefox/130', maxTouchPoints: 0 }), false);
});

test('each login with a TV has its own board, other logins none', () => {
  assert.equal(tvBoardOf(['FINISHED_FABRIC_STORE']), '/modules/finished-fabric/entry?tab=TV&full=1');
  assert.equal(tvBoardOf(['TRIMS_STORE']), '/modules/trims?tab=TV&full=1');
  assert.equal(tvBoardOf(['SAMPLE']), '/modules/sample-room/tv?full=1');
  assert.equal(tvBoardOf(['SEWING']), '/floor-display?full=1');
  assert.equal(tvBoardOf(['FINISHING']), '/modules/finished-goods?full=1');
  assert.equal(tvBoardOf(['ADMIN']), '');
});

test('every login opens its own section', () => {
  for (const [role, page] of [['SEWING', '/modules/sewing'], ['FINISHING', '/modules/finished-goods'], ['SHIPMENT', '/modules/shipment'], ['TRIMS_STORE', '/modules/trims'], ['DYEING', '/modules/dyeing'], ['CUTTING', '/modules/cutting'], ['MERCH_BULK', '/modules/merchandising-overview'], ['PLANNING', '/modules/central-planning'], ['ADMIN', '/'], ['MANAGEMENT', '/']]) assert.equal(homeOf([role]), page);
  assert.equal(homeOf(['SEWING', 'ADMIN']), '/');
  assert.equal(homeOf([]), '/');
});
