import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Dream, { dreamIdFilter } from '../models/Dream.js';
import { connectDatabase } from '../config/database.js';
import { prepareRecords, importRecords } from '../scripts/import-dreams.js';

test('IDs reject operators and malformed values; accept legacy and ObjectIds', () => {
  for (const id of [undefined, { $ne: null }, '', '-1', '1.5', '9007199254740992', '{"$ne":null}']) {
    assert.equal(dreamIdFilter(id), null);
  }
  assert.deepEqual(dreamIdFilter('2'), { legacy_id: 2 });
  assert.deepEqual(dreamIdFilter('abcdef0123456789abcdef01'), { _id: 'abcdef0123456789abcdef01' });
});

test('model validates text and preserves the public response shape', async () => {
  for (const dream_text of ['', 'a'.repeat(5001)]) {
    await assert.rejects(new Dream({ dream_text }).validate());
  }
  const dream = new Dream({ dream_text: 'Flying', legacy_id: 2 });
  await dream.validate();
  const json = JSON.parse(JSON.stringify(dream));
  assert.deepEqual(Object.keys(json), ['id', 'dream_text', 'interpretation', 'created_at']);
  assert.equal(json.id, 2);
  assert.equal(json.interpretation, null);
  assert.match(new Dream({ dream_text: 'Flying' }).toJSON().id, /^[a-f0-9]{24}$/);
});

test('connection rejects absent configuration and redacts driver errors', async t => {
  const original = process.env.MONGODB_URI;
  t.after(() => {
    if (original === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = original;
  });
  delete process.env.MONGODB_URI;
  await assert.rejects(connectDatabase(), /MONGODB_URI is missing/);
  process.env.MONGODB_URI = 'mongodb://example.invalid/test';
  t.mock.method(mongoose, 'connect', async () => { throw new Error('sensitive-driver-details'); });
  await assert.rejects(connectDatabase(), error => !error.message.includes('sensitive-driver-details') && /Unable to connect/.test(error.message));
});

const row = { id: 1, dream_text: 'Flying', interpretation: null, created_at: '2026-12-05 12:00:00' };
test('import validates the complete export and interprets timestamps as UTC', () => {
  assert.equal(prepareRecords([row])[0].created_at.toISOString(), '2026-12-05T12:00:00.000Z');
  assert.throws(() => prepareRecords([row, row]));
  assert.throws(() => prepareRecords([{ ...row, created_at: '2026-02-30 12:00:00' }]));
  assert.throws(() => prepareRecords([{ ...row, dream_text: { $ne: null } }]));
});

test('import reruns do not overwrite data and detect conflicts', async t => {
  const record = prepareRecords([row])[0];
  let stored;
  t.mock.method(Dream, 'updateOne', async (filter, update, options) => {
    assert.equal(options.upsert, true);
    assert.deepEqual(Object.keys(update), ['$setOnInsert']);
    stored ??= update.$setOnInsert;
  });
  t.mock.method(Dream, 'findOne', async () => stored);
  assert.equal(await importRecords([record]), 1);
  assert.equal(await importRecords([record]), 1);
  stored = { ...record, dream_text: 'Changed' };
  await assert.rejects(importRecords([record]), /verification failed/);
  assert.equal(stored.dream_text, 'Changed');
});
