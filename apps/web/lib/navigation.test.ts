import assert from 'node:assert/strict';
import test from 'node:test';
import { homeOf } from './navigation';

test('each login opens the page of its own section after sign-in', () => {
  const pages: Record<string, string> = {
    SEWING: '/modules/sewing', FINISHING: '/modules/finishing', SHIPMENT: '/modules/shipment', CUTTING: '/modules/cutting', PRINTING: '/modules/printing', EMBROIDERY: '/modules/embroidery',
    TRIMS_STORE: '/modules/trims', FINISHED_FABRIC_STORE: '/modules/finished-fabric', DYEING: '/modules/dyeing', SAMPLE: '/modules/sample-room/board', MERCH_BULK: '/modules/merchandising-overview',
    PLANNING: '/modules/central-planning', QUALITY: '/quality', SEWING_QC: '/modules/floor-entry', IE: '/modules/ie-overview', HR: '/modules/hr-admin-compliance',
  };
  for (const [role, page] of Object.entries(pages)) assert.equal(homeOf([role]), page, role);
});

test('administrator, management and a login without a section open the main dashboard', () => {
  for (const roles of [['ADMIN'], ['MANAGEMENT'], ['SEWING', 'ADMIN'], ['MANAGEMENT', 'TRIMS_STORE'], ['SOMETHING_NEW'], [], undefined]) assert.equal(homeOf(roles), '/');
});
