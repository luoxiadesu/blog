import assert from 'node:assert/strict';
import test from 'node:test';
import { handleRequest, isAllowedUser, resolveAllowedOrigin } from '../workers/oauth/src/index.ts';

const baseEnv = {
  GITHUB_CLIENT_ID: 'client-id-123',
  GITHUB_CLIENT_SECRET: 'super-secret-xyz',
  ALLOWED_ORIGINS: 'https://blog.luoxiadesu.com,http://127.0.0.1:4321',
  ALLOWED_USERS: 'luoxiadesu',
};

test('GET /health returns ok: true', async () => {
  const req = new Request('https://oauth.example.workers.dev/health', {
    method: 'GET',
    headers: { Origin: 'https://blog.luoxiadesu.com' },
  });
  const res = await handleRequest(req, baseEnv);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://blog.luoxiadesu.com');
  assert.deepEqual(await res.json(), { ok: true });
});

test('OPTIONS preflight allows configured origin and rejects unknown origin', async () => {
  const okReq = new Request('https://oauth.example.workers.dev/api/token', {
    method: 'OPTIONS',
    headers: { Origin: 'http://127.0.0.1:4321' },
  });
  const okRes = await handleRequest(okReq, baseEnv);
  assert.equal(okRes.status, 204);
  assert.equal(okRes.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:4321');
  assert.equal(okRes.headers.get('Vary'), 'Origin');

  const badReq = new Request('https://oauth.example.workers.dev/api/token', {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example.com' },
  });
  const badRes = await handleRequest(badReq, baseEnv);
  assert.equal(badRes.status, 403);
  assert.equal(badRes.headers.get('Access-Control-Allow-Origin'), null);
});

test('POST /api/token rejects disallowed Origin before contacting GitHub', async () => {
  let called = false;
  const mockFetch = async () => {
    called = true;
    return new Response('{}');
  };

  const req = new Request('https://oauth.example.workers.dev/api/token', {
    method: 'POST',
    headers: {
      Origin: 'https://attacker.example',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code: 'abc' }),
  });

  const res = await handleRequest(req, baseEnv, mockFetch);
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(called, false);
});

test('POST /api/token rejects missing/invalid JSON and missing code with 400', async () => {
  const invalidJsonReq = new Request('https://oauth.example.workers.dev/api/token', {
    method: 'POST',
    headers: {
      Origin: 'https://blog.luoxiadesu.com',
      'Content-Type': 'application/json',
    },
    body: '{bad-json',
  });
  const invalidJsonRes = await handleRequest(invalidJsonReq, baseEnv);
  assert.equal(invalidJsonRes.status, 400);

  const missingCodeReq = new Request('https://oauth.example.workers.dev/api/token', {
    method: 'POST',
    headers: {
      Origin: 'https://blog.luoxiadesu.com',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ redirect_uri: 'https://blog.luoxiadesu.com/editor/' }),
  });
  const missingCodeRes = await handleRequest(missingCodeReq, baseEnv);
  assert.equal(missingCodeRes.status, 400);

  const mismatchedRedirectReq = new Request('https://oauth.example.workers.dev/api/token', {
    method: 'POST',
    headers: {
      Origin: 'https://blog.luoxiadesu.com',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code: 'valid-code', redirect_uri: 'https://evil.example/editor/' }),
  });
  const mismatchedRes = await handleRequest(mismatchedRedirectReq, baseEnv);
  assert.equal(mismatchedRes.status, 400);
});

test('POST /api/token rejects unauthorized GitHub user with 403 and NEVER returns token', async () => {
  const mockFetch = async (url) => {
    if (String(url).includes('github.com/login/oauth/access_token')) {
      return new Response(
        JSON.stringify({
          access_token: 'gho_secret_token_should_not_leak',
          token_type: 'bearer',
          scope: 'repo',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (String(url).includes('api.github.com/user')) {
      return new Response(
        JSON.stringify({
          login: 'random-stranger',
          name: 'Stranger',
          avatar_url: 'https://avatars.githubusercontent.com/u/999',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const req = new Request('https://oauth.example.workers.dev/api/token', {
    method: 'POST',
    headers: {
      Origin: 'https://blog.luoxiadesu.com',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      code: 'oauth-code-456',
      redirect_uri: 'https://blog.luoxiadesu.com/editor/',
    }),
  });

  const res = await handleRequest(req, baseEnv, mockFetch);
  assert.equal(res.status, 403);
  const text = await res.text();
  assert.equal(text.includes('gho_secret_token_should_not_leak'), false);
  const body = JSON.parse(text);
  assert.equal(body.access_token, undefined);
});

test('POST /api/token succeeds for allowed GitHub user (case-insensitive) without leaking secret', async () => {
  let sentTokenPayload = null;
  const mockFetch = async (url, init) => {
    if (String(url).includes('github.com/login/oauth/access_token')) {
      sentTokenPayload = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          access_token: 'gho_valid_user_token',
          token_type: 'bearer',
          scope: 'repo',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (String(url).includes('api.github.com/user')) {
      return new Response(
        JSON.stringify({
          login: 'LuoxiaDesu',
          name: 'luoxiadesu',
          avatar_url: 'https://avatars.githubusercontent.com/u/1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const req = new Request('https://oauth.example.workers.dev/api/token', {
    method: 'POST',
    headers: {
      Origin: 'https://blog.luoxiadesu.com',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      code: 'oauth-code-789',
      redirect_uri: 'https://blog.luoxiadesu.com/editor/',
    }),
  });

  const res = await handleRequest(req, baseEnv, mockFetch);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://blog.luoxiadesu.com');

  const rawText = await res.text();
  assert.equal(rawText.includes(baseEnv.GITHUB_CLIENT_SECRET), false);

  const data = JSON.parse(rawText);
  assert.deepEqual(data, {
    access_token: 'gho_valid_user_token',
    token_type: 'bearer',
    scope: 'repo',
    user: {
      login: 'LuoxiaDesu',
      name: 'luoxiadesu',
      avatar_url: 'https://avatars.githubusercontent.com/u/1',
    },
  });

  assert.deepEqual(sentTokenPayload, {
    client_id: 'client-id-123',
    client_secret: 'super-secret-xyz',
    code: 'oauth-code-789',
    redirect_uri: 'https://blog.luoxiadesu.com/editor/',
  });
});

test('resolveAllowedOrigin and isAllowedUser apply safe defaults', () => {
  assert.equal(resolveAllowedOrigin('https://blog.luoxiadesu.com'), 'https://blog.luoxiadesu.com');
  assert.equal(resolveAllowedOrigin('http://127.0.0.1:4321'), null);
  assert.equal(
    resolveAllowedOrigin(
      'http://127.0.0.1:4321',
      'https://blog.luoxiadesu.com,http://127.0.0.1:4321',
    ),
    'http://127.0.0.1:4321',
  );
  assert.equal(isAllowedUser('LUOXIADESU'), true);
  assert.equal(isAllowedUser('other-user'), false);
});
