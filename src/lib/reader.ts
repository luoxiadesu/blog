export const commentsOrigin = import.meta.env.DEV
  ? 'http://127.0.0.1:8788'
  : 'https://luoxiadesu-blog-comments.luoxia7517.workers.dev';
interface ReaderSession {
  token: string;
  expires: number;
  user: { login: string; name: string; avatar: string };
}
const sessionKey = 'blog-reader-session';
const pendingKey = 'blog-reader-login';
export function readerSession(): ReaderSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null') as ReaderSession | null;
    if (value?.token && value.user?.login && value.expires > Date.now()) return value;
  } catch {}
  return null;
}
export function logoutReader() {
  sessionStorage.removeItem(sessionKey);
  window.dispatchEvent(new Event('reader-change'));
}
function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
export async function loginReader() {
  const response = await fetch(commentsOrigin + '/auth/github');
  if (!response.ok) throw Error('GitHub 登录暂不可用，请稍后再试。');
  const { clientId, callback } = await response.json();
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  );
  const state = crypto.randomUUID();
  sessionStorage.setItem(
    pendingKey,
    JSON.stringify({
      state,
      verifier,
      created: Date.now(),
      back: location.pathname + location.search + location.hash,
    }),
  );
  const url = new URL('https://github.com/login/oauth/authorize');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callback,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    scope: '',
  }).toString();
  location.assign(url);
}
export async function completeReaderLogin() {
  const query = new URLSearchParams(location.search);
  history.replaceState(null, '', location.pathname);
  const pending = JSON.parse(sessionStorage.getItem(pendingKey) ?? 'null');
  sessionStorage.removeItem(pendingKey);
  if (!pending || pending.state !== query.get('state') || Date.now() - pending.created > 900000)
    throw Error('登录请求已失效，请返回原页重试。');
  const back = new URL(pending.back, location.origin);
  if (back.origin !== location.origin) throw Error('返回地址无效。');
  if (query.has('error')) {
    location.replace(back.href);
    return;
  }
  const response = await fetch(commentsOrigin + '/auth/github', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: query.get('code'), verifier: pending.verifier }),
  });
  if (!response.ok) throw Error('GitHub 登录失败，请返回原页重试。');
  sessionStorage.setItem(sessionKey, JSON.stringify(await response.json()));
  location.replace(back.href);
}
