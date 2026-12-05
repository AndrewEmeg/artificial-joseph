import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import Dream from '../models/Dream.js';
import { connectDatabase, closeDatabase } from '../config/database.js';

test('live MongoDB CRUD through HTTP routes (AI response stubbed)', {
  skip: process.env.RUN_MONGODB_TESTS !== '1', timeout: 60000
}, async t => {
  mock.module('../utils/ai-openai.js', {
    namedExports: { getDreamInterpretation: async () => 'Migration verification interpretation' }
  });
  const { default: router } = await import('../routes/dreams.js');
  await connectDatabase();
  let server;
  let createdId;
  t.after(async () => {
    try {
      if (createdId) await Dream.deleteOne({ _id: createdId });
    } finally {
      if (server) await new Promise(resolve => server.close(resolve));
      await closeDatabase();
      mock.restoreAll();
    }
  });
  await Dream.init();
  const app = express();
  app.use(express.json());
  app.use('/api/dreams', router);
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}/api/dreams`;
  const created = await fetch(base, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dream_text: 'Temporary database migration verification record' })
  });
  assert.equal(created.status, 201);
  const dream = await created.json();
  createdId = dream.id;
  assert.match(createdId, /^[a-f0-9]{24}$/);
  await closeDatabase();
  await connectDatabase();
  const fetched = await fetch(`${base}/${createdId}`);
  assert.equal(fetched.status, 200);
  assert.deepEqual(await fetched.json(), dream);
  const list = await (await fetch(base)).json();
  assert.ok(list.some(record => record.id === createdId));
  const deleted = await fetch(`${base}/${createdId}`, { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  assert.equal((await fetch(`${base}/${createdId}`)).status, 404);
  assert.equal((await fetch(`${base}/invalid`)).status, 404);
});
