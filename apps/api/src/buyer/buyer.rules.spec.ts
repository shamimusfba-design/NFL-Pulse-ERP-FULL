import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA, MODULE_METADATA } from '@nestjs/common/constants';
import { AppModule } from '../app.module';
import { accountProblem } from '../accounts/accounts.rules';
import { JwtAuthGuard } from '../auth';
import { buyerOrder } from './buyer.rules';

const routes = (Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, AppModule) as any[]).flatMap((c) =>
  Object.getOwnPropertyNames(c.prototype).filter((k) => k !== 'constructor' && Reflect.hasMetadata(METHOD_METADATA, c.prototype[k])).map((k) => {
    const h = c.prototype[k], has = (key: string) => [h, c].flatMap((t) => Reflect.getMetadata(key, t) || []);
    return { name: `${c.name}.${k}`, path: `${Reflect.getMetadata(PATH_METADATA, c)}/${Reflect.getMetadata(PATH_METADATA, h)}`, guarded: has(GUARDS_METADATA).includes(JwtAuthGuard), buyer: has('nfl:buyer-allowed').length > 0 };
  }));

test('every route needs a login, and buyers reach only their own three', () => {
  assert.ok(routes.length > 150, `${routes.length} routes`);
  assert.deepEqual(routes.filter((r) => !r.guarded).map((r) => r.name).sort(), ['AuthController.forgot', 'AuthController.login', 'AuthController.logout', 'AuthController.refresh', 'HealthController.health', 'UploadsController.getItemImage']);
  assert.deepEqual(routes.filter((r) => r.buyer).map((r) => r.name).sort(), ['AccountsController.ownPassword', 'AuthController.me', 'BuyerController.orders']);
});

test('a buyer sees named fields only', () => {
  const style: any = {
    id: 's1', styleNo: 'A1', itemDescription: 'Top', quantity: 100, fob: 3.2, sourceMetadata: { fobPrice: 3.2 }, order: { jobNo: '48000', merchandiserId: 'm', buyer: { name: 'ONLY', code: 'X' } },
    breakdowns: [{ color: 'Black', size: 'S', qty: 40 }, { color: 'Black', size: 'M', qty: 60 }],
    purchaseOrders: [{ poNumber: 'REF-48000-1', totalQty: 60, ccd: new Date('2027-02-10'), destination: 'DK', sourceMetadata: {} }, { poNumber: 'P1', totalQty: 40, ccd: new Date('2027-01-10'), destination: null }],
  };
  const o = buyerOrder(style, { CUT: 100, SEW: 50, PRINT_SEND: 70 });
  assert.deepEqual(Object.keys(o).sort(), ['buyer', 'colors', 'done', 'id', 'item', 'jobNo', 'orderQty', 'pos', 'shipDate', 'stage', 'styleNo']);
  assert.deepEqual(Object.keys(o.pos[0]).sort(), ['destination', 'poNumber', 'qty', 'shipDate']);
  assert.deepEqual(o.pos.map((p) => p.poNumber), [null, 'P1']);
  assert.deepEqual([o.stage, o.shipDate, o.done], ['SEWING', '2027-01-10', { CUT: 100, SEW: 50, FINISH: 0, PACK: 0, SHIP: 0 }]);
  assert.deepEqual(o.colors, [{ color: 'Black', qty: 100, sizes: [{ size: 'S', qty: 40 }, { size: 'M', qty: 60 }] }]);
  assert.doesNotMatch(JSON.stringify(o), /fob|merchandiser|3\.2|PRINT/i);
});

test('a buyer login has a buyer and no department', () => {
  const known = ['BUYER', 'CUTTING'], ok = { name: 'Buyer', email: 'b@x.com', roles: ['BUYER'], buyerIds: ['b1'] };
  assert.equal(accountProblem(ok, known), null);
  assert.match(accountProblem({ ...ok, buyerIds: [] }, known)!, /Choose the buyer/);
  assert.match(accountProblem({ ...ok, roles: ['BUYER', 'CUTTING'] }, known)!, /cannot have a department/);
  assert.match(accountProblem({ ...ok, roles: ['CUTTING'] }, known)!, /Only a buyer login/);
});
