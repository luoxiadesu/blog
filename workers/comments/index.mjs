import { DurableObject } from 'cloudflare:workers';
import { readerAuth, readerIdentity } from './auth.mjs';
import { isPublished } from './posts.mjs';

const publicColumns = 'id, name, body, created, github_login, avatar';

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
    if (!this.sql.exec('PRAGMA table_info(comments)').toArray().some((col) => col.name === 'submission_key')) {
      this.sql.exec('ALTER TABLE comments ADD COLUMN submission_key TEXT');
    }
    this.sql.exec('CREATE UNIQUE INDEX IF NOT EXISTS comment_submission ON comments(submission_key)');
  }

  list(before) {
    return this.sql
      .exec(`SELECT ${publicColumns} FROM comments WHERE id < ? ORDER BY id DESC LIMIT 31`, before)
      .toArray();
  }

  add(body, user, requestId) {
    const key = requestId ? user.id + ':' + requestId : null;
    const inserted = this.sql
      .exec(
        `INSERT INTO comments(name, body, created, github_login, avatar, submission_key)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(submission_key) DO NOTHING RETURNING ${publicColumns}`,
        user.name,
        body,
        new Date().toISOString(),
        user.login,
        user.avatar,
        key,
      )
      .toArray();
    if (inserted.length) return { comment: inserted[0], status: 201 };
    const comment = this.sql.exec(`SELECT ${publicColumns} FROM comments WHERE submission_key = ?`, key).one();
    return comment.body === body ? { comment, status: 200 } : { comment: {}, status: 409 };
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
    try {
      const localOrigin = local ? (allowed ? origin : 'http://127.0.0.1:4321') : undefined;
      if (!await isPublished(post, localOrigin)) return reply({}, 404);
    } catch {
      return reply({ error: '文章列表暂时不可用。' }, 503);
    }
    if (request.method === 'GET') {
      const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
      if (!Number.isSafeInteger(before) || before < 1) return reply({}, 400);
      const rows = await env.THREADS.getByName(post).list(before);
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
    const requestId = data.requestId;
    if (requestId !== undefined && (typeof requestId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))) return reply({}, 400);
    const result = await env.THREADS.getByName(post).add(body, user, requestId);
    return reply(result.comment, result.status);
  },
};
