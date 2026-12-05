import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function start(overrides) {
  return spawnSync(process.execPath, ['server.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, MONGODB_URI: '', OPENAI_API_KEY: '', ...overrides },
    encoding: 'utf8', timeout: 15000
  });
}

test('startup exits before listening when required variables are missing', () => {
  const missingDatabase = start({});
  assert.equal(missingDatabase.status, 1);
  assert.match(missingDatabase.stderr, /MONGODB_URI is missing/);
  assert.equal(missingDatabase.stdout.includes('Server running'), false);
  const missingAI = start({ MONGODB_URI: 'mongodb://127.0.0.1/test' });
  assert.equal(missingAI.status, 1);
  assert.match(missingAI.stderr, /OPENAI_API_KEY is missing/);
});

test('startup redacts malformed connection strings and never starts HTTP', () => {
  const secret = 'invalid-scheme://private-user:private-password@host/db';
  const result = start({ MONGODB_URI: secret, OPENAI_API_KEY: 'unused-test-value' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unable to connect to MongoDB/);
  assert.equal((result.stdout + result.stderr).includes('private-password'), false);
  assert.equal(result.stdout.includes('Server running'), false);
});
