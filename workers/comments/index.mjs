import { DurableObject } from 'cloudflare:workers';
import { readerAuth, readerIdentity } from './auth.mjs';

export class Thread extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL)',
    );
    if (
      !this.sql
        .exec('PRAGMA table_info(comments)')
        .toArray()
        .some((col) => col.name === 'github_login')
    ) {
      this.sql.exec('ALTER TABLE comments ADD COLUMN github_login TEXT');
      this.sql.exec('ALTER TABLE comments ADD COLUMN avatar TEXT');
    }
  }

  list(before) {
    return this.sql
      .exec('SELECT * FROM comments WHERE id < ? ORDER BY id DESC LIMIT 31', before)
      .toArray();
  }

  add(body, user) {
    return this.sql
      .exec(
        'INSERT INTO comments(name, body, created, github_login, avatar) VALUES (?, ?, ?, ?, ?) RETURNING *',
        user.name,
        body,
        new Date().toISOString(),
        user.login,
        user.avatar,
      )
      .one();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const local = url.hostname === '127.0.0.1';
    const allowed =
      origin === 'https://blog.luoxiadesu.com' ||
      (local && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin ?? ''));
    const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (allowed) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (data, status = 200) => Response.json(data, { status, headers });

    if (request.method === 'OPTIONS' && allowed) {
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }
    if (url.pathname === '/auth/github')
      return allowed ? readerAuth(request, env, origin, reply) : reply({}, 403);
    if (url.pathname !== '/comments') return reply({}, 404);
    const post = url.searchParams.get('post') ?? '';
    if (!post.trim() || post.length > 250) return reply({}, 400);
    const thread = env.THREADS.getByName(post);
    if (request.method === 'GET') {
      const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
      if (!Number.isSafeInteger(before) || before < 1) return reply({}, 400);
      const rows = await thread.list(before);
      return reply({ comments: rows.slice(0, 30), more: rows.length > 30 });
    }
    if (request.method !== 'POST') return reply({}, 405);
    if (!allowed) return reply({}, 403);
    const user = await readerIdentity(request, env);
    if (!user) return reply({ error: '请先使用 GitHub 登录。' }, 401);
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return reply({}, 415);
    if (Number(request.headers.get('Content-Length')) > 16384) return reply({}, 413);
    const { success } = await env.POST_LIMIT.limit({
      key: request.headers.get('CF-Connecting-IP') ?? 'local',
    });
    if (!success) return reply({}, 429);
    const data = await request.json().catch(() => null);
    const body = typeof data?.body === 'string' ? data.body.trim() : '';
    if (!body || body.length > 1000) return reply({}, 400);
    return reply(await thread.add(body, user), 201);
  },
};
