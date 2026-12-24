import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { errorBody } from './errors';

const answer = (e: unknown) => errorBody(e, 'AB12CD').body;

test('a written message reaches the user as it is', () => {
  assert.deepEqual(answer(new NotFoundException('Job not found')), { statusCode: 404, error: 'Not Found', message: 'Job not found' });
  assert.equal(answer(new BadRequestException()).message, 'Bad Request');
});

test('field checks become one readable message', () => {
  assert.equal(answer(new BadRequestException(['orderQty must not be less than 1', 'lines.0.lotNo should not be empty'])).message, 'Order qty must not be less than 1. Lot no should not be empty');
});

test('extra data of an exception is kept', () => {
  assert.deepEqual(answer(new ConflictException({ message: 'Changed by someone else', details: ['Line 3'], revision: 4 })), { statusCode: 409, error: 'Conflict', message: 'Changed by someone else', details: ['Line 3'], revision: 4 });
});

test('database errors get a clear answer and the right status', () => {
  assert.equal(answer({ code: 'P2002' }).statusCode, 409);
  assert.equal(answer({ code: 'P2025' }).statusCode, 404);
  assert.equal(answer({ code: 'P2003' }).statusCode, 409);
  assert.equal(answer({ errorCode: 'P1001' }).statusCode, 503);
});

test('an unforeseen error tells no inside of the server, only the reference in its log', () => {
  const { body, unexpected } = errorBody(new Error('relation "User" does not exist at 10.0.0.4'), 'AB12CD');
  assert.equal(unexpected, true); assert.equal(body.statusCode, 500);
  assert.ok(!JSON.stringify(body).includes('User')); assert.match(body.message, /AB12CD/);
});

test('a body too large or not readable is the sender\'s error, not the server\'s', () => {
  assert.equal(answer({ type: 'entity.too.large', status: 413, expose: true }).statusCode, 413);
  assert.equal(answer({ status: 400, expose: true, message: 'Unexpected token' }).statusCode, 400);
});
