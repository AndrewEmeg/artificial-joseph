import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import Dream from '../models/Dream.js';

// Unit tests deliberately replace AI and model operations; no live DB is implied.
let aiFails = false;
mock.module('../utils/ai-openai.js', {
  namedExports: {
    getDreamInterpretation: async () => {
      if (aiFails) throw new Error('AI unavailable');
      return 'An interpretation';
    }
  }
});
const { default: router } = await import('../routes/dreams.js');
let server;
let base;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/dreams', router);
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/dreams`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  mock.restoreAll();
});
const post = body => fetch(base, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});

test('GET list sorts newest first and exposes only API fields', async t => {
  const dream = new Dream({ dream_text: 'Flying', legacy_id: 1 });
  t.mock.method(Dream, 'find', () => ({ sort: async order => {
    assert.deepEqual(order, { created_at: -1 });
    return [dream];
  } }));
  const response = await fetch(base);
  assert.equal(response.status, 200);
  const [record] = await response.json();
  assert.equal(record.id, 1);
  assert.equal(record._id, undefined);
  assert.equal(record.legacy_id, undefined);
});

test('GET supports ObjectId and legacy IDs; missing and malformed IDs return 404', async t => {
  const dream = new Dream({ dream_text: 'Flying' });
  const filters = [];
  t.mock.method(Dream, 'findOne', async filter => {
    filters.push(filter);
    return filter.legacy_id === 999 ? null : dream;
  });
  assert.equal((await fetch(`${base}/${dream.id}`)).status, 200);
  assert.equal((await fetch(`${base}/2`)).status, 200);
  assert.deepEqual(filters, [{ _id: dream.id }, { legacy_id: 2 }]);
  assert.equal((await fetch(`${base}/999`)).status, 404);
  assert.equal((await fetch(`${base}/invalid`)).status, 404);
  assert.equal(filters.length, 3);
});

test('POST trims text and ignores client-supplied database fields', async t => {
  t.mock.method(Dream, 'create', async fields => {
    assert.deepEqual(fields, { dream_text: 'Flying', interpretation: 'An interpretation' });
    return new Dream(fields);
  });
  const response = await post({ dream_text: ' Flying ', legacy_id: 42, _id: { $ne: null } });
  assert.equal(response.status, 201);
  assert.match((await response.json()).id, /^[a-f0-9]{24}$/);
});

test('POST rejects invalid types, empty text, and excessive length', async () => {
  for (const dream_text of [undefined, '', '   ', { $ne: null }, 'a'.repeat(5001)]) {
    const response = await post({ dream_text });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).type, 'validation');
  }
});

test('POST preserves AI failure status and does not save', async t => {
  aiFails = true;
  t.after(() => { aiFails = false; });
  const create = t.mock.method(Dream, 'create', async () => assert.fail('must not save'));
  assert.equal((await post({ dream_text: 'Flying' })).status, 503);
  assert.equal(create.mock.callCount(), 0);
});

test('DELETE supports IDs and preserves missing-record behavior', async t => {
  t.mock.method(Dream, 'deleteOne', async filter => ({ deletedCount: filter.legacy_id === 1 ? 1 : 0 }));
  const response = await fetch(`${base}/1`, { method: 'DELETE' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { message: 'Dream deleted successfully' });
  assert.equal((await fetch(`${base}/2`, { method: 'DELETE' })).status, 404);
  assert.equal((await fetch(`${base}/invalid`, { method: 'DELETE' })).status, 404);
});

test('database failures return generic errors without driver details in logs', async t => {
  const secret = 'mongodb://private-user:private-password@host/db';
  const logs = [];
  t.mock.method(console, 'error', (...args) => logs.push(args));
  const fail = async () => { throw new Error(secret); };
  t.mock.method(Dream, 'find', () => ({ sort: fail }));
  t.mock.method(Dream, 'findOne', fail);
  t.mock.method(Dream, 'create', fail);
  t.mock.method(Dream, 'deleteOne', fail);
  for (const response of [await fetch(base), await fetch(`${base}/1`), await post({ dream_text: 'Flying' }), await fetch(`${base}/1`, { method: 'DELETE' })]) {
    assert.equal(response.status, 500);
    assert.equal((await response.text()).includes(secret), false);
  }
  assert.equal(JSON.stringify(logs).includes(secret), false);
});
