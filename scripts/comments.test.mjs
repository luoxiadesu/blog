import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

// Node supplies SQLite while workerd supplies the DurableObject base class in production.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers')
      return { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true };
    return next(specifier, context);
  },
});
const { Thread, default: worker } = await import('../workers/comments/index.mjs');
hook.deregister();

test('migration preserves old comments and retries are unique per account and thread', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("CREATE TABLE comments (id INTEGER PRIMARY KEY, name TEXT, body TEXT, created TEXT)");
    db.exec("INSERT INTO comments VALUES (1, 'guest', 'old', '2026-01-01')");
    const sql = {
      exec(query, ...args) {
        const rows = db.prepare(query).all(...args);
        return { toArray: () => rows, one: () => rows[0] };
      },
    };
    const thread = new Thread({ storage: { sql } }, {});
    const user = { id: 1, name: 'Reader', login: 'reader', avatar: '' };
    const id = crypto.randomUUID();
    const first = thread.add('hello', user, id);
    assert.equal(first.status, 201);
    const retry = thread.add('hello', user, id);
    assert.equal(retry.status, 200);
    assert.deepEqual(retry.comment, first.comment);
    assert.equal(thread.add('changed', user, id).status, 409);
    assert.equal(thread.add('hello', { ...user, id: 2 }, id).status, 201);
    assert.equal(thread.add('legacy client', user).status, 201);
    const rows = thread.list(Number.MAX_SAFE_INTEGER);
    assert.equal(rows.length, 4);
    assert.equal(rows.at(-1).body, 'old');
    assert.ok(rows.every((row) => !Object.hasOwn(row, 'submission_key')));
  } finally {
    db.close();
  }
});

test('unknown posts and unavailable manifests never open a comment database', async (t) => {
  const fetchManifest = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const env = { THREADS: { getByName: () => assert.fail('unexpected database access') } };
  const request = new Request('https://worker.example/comments?post=missing');
  assert.equal((await worker.fetch(request, env)).status, 503);
  fetchManifest.mock.mockImplementation(async () => Response.json(['published']));
  assert.equal((await worker.fetch(request, env)).status, 404);
  assert.equal((await worker.fetch(new Request(request.url, { method: 'POST' }), env)).status, 404);
});
