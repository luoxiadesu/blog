const encode = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const decode = (value) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (ch) => ch.charCodeAt(0));
const utf8 = new TextEncoder();
const lifetime = 7 * 24 * 60 * 60 * 1000;

function signingKey(env) {
  return crypto.subtle.importKey(
    'raw',
    utf8.encode('blog-reader-v1:' + env.GITHUB_CLIENT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function readerIdentity(request, env) {
  const header = request.headers.get('Authorization');
  if (!header || !env.GITHUB_CLIENT_SECRET) return null;
  try {
    const [data, sig, extra] = header.replace(/^Bearer /, '').split('.');
    if (
      extra !== undefined ||
      !sig ||
      !(await crypto.subtle.verify('HMAC', await signingKey(env), decode(sig), utf8.encode(data)))
    )
      return null;
    const session = JSON.parse(new TextDecoder().decode(decode(data)));
    return session.expires > Date.now() ? session.user : null;
  } catch {
    return null;
  }
}

export async function readerAuth(request, env, origin, reply, fetcher = fetch) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET)
    return reply({ error: 'GitHub 登录尚未启用。' }, 503);
  const callback = origin + '/auth/github/';
  if (request.method === 'GET') return reply({ clientId: env.GITHUB_CLIENT_ID, callback });
  if (request.method !== 'POST') return reply({}, 405);
  const input = await request.json().catch(() => null);
  if (
    !input ||
    typeof input.code !== 'string' ||
    !/^[A-Za-z0-9_-]{43,128}$/.test(input.verifier ?? '')
  )
    return reply({}, 400);
  try {
    const res = await fetcher('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code: input.code,
        code_verifier: input.verifier,
        redirect_uri: callback,
      }),
    });
    const token = await res.json();
    if (!res.ok || !token.access_token)
      return reply({ error: 'GitHub 授权已过期，请重新登录。' }, 401);
    const profile = await fetcher('https://api.github.com/user', {
      headers: {
        Authorization: 'Bearer ' + token.access_token,
        'User-Agent': 'luoxiadesu-blog-comments',
        Accept: 'application/vnd.github+json',
      },
    });
    if (!profile.ok) return reply({ error: '读取 GitHub 资料失败。' }, 502);
    const { id, login, name, avatar_url } = await profile.json();
    if (!Number.isSafeInteger(id) || !login) return reply({}, 502);
    const user = { id, login, name: name?.trim() || login, avatar: avatar_url };
    const expires = Date.now() + lifetime;
    const data = encode(utf8.encode(JSON.stringify({ user, expires })));
    const signature = await crypto.subtle.sign('HMAC', await signingKey(env), utf8.encode(data));
    return reply({ token: data + '.' + encode(new Uint8Array(signature)), user, expires });
  } catch {
    return reply({ error: '暂时无法连接 GitHub，请重试。' }, 502);
  }
}
