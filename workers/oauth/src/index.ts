export interface OAuthWorkerEnv {
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  ALLOWED_USERS?: string;
}

export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const DEFAULT_ALLOWED_ORIGINS = ['https://blog.luoxiadesu.com'];
const DEFAULT_ALLOWED_USERS = ['luoxiadesu'];
const USER_AGENT = 'luoxiadesu-blog-oauth-worker/1.0';

function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function parseCsvList(value: string | undefined, fallback: string[]): string[] {
  if (!value || !value.trim()) return [...fallback];
  const parsed = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : [...fallback];
}

export function resolveAllowedOrigin(
  requestOrigin: string | null,
  allowedOriginsEnv?: string,
): string | null {
  if (!requestOrigin) return null;
  const normalizedRequestOrigin = normalizeOrigin(requestOrigin);
  if (!normalizedRequestOrigin) return null;

  const allowedSet = new Set(
    parseCsvList(allowedOriginsEnv, DEFAULT_ALLOWED_ORIGINS)
      .map(normalizeOrigin)
      .filter((origin): origin is string => origin !== null),
  );

  return allowedSet.has(normalizedRequestOrigin) ? normalizedRequestOrigin : null;
}

export function isAllowedUser(login: string | null | undefined, allowedUsersEnv?: string): boolean {
  if (!login || !login.trim()) return false;
  const normalizedLogin = login.trim().toLowerCase();
  const allowedUsers = new Set(
    parseCsvList(allowedUsersEnv, DEFAULT_ALLOWED_USERS).map((name) => name.toLowerCase()),
  );
  return allowedUsers.has(normalizedLogin);
}

export function buildCorsHeaders(allowedOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: 'Origin',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Accept';
    headers['Access-Control-Max-Age'] = '600';
  }
  return headers;
}

function jsonResponse(
  payload: Record<string, unknown>,
  status: number,
  allowedOrigin: string | null,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildCorsHeaders(allowedOrigin),
      ...extraHeaders,
    },
  });
}

interface TokenExchangeBody {
  code?: unknown;
  redirect_uri?: unknown;
}

interface GitHubTokenResponse {
  access_token?: string;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GitHubUserResponse {
  login?: string;
  name?: string | null;
  avatar_url?: string;
}

export async function handleTokenExchange(
  request: Request,
  env: OAuthWorkerEnv,
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<Response> {
  const originHeader = request.headers.get('Origin');
  const allowedOrigin = resolveAllowedOrigin(originHeader, env.ALLOWED_ORIGINS);
  if (!allowedOrigin) {
    return jsonResponse({ error: 'Origin not allowed' }, 403, null);
  }

  const clientId = env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return jsonResponse({ error: 'OAuth worker is not configured' }, 500, allowedOrigin);
  }

  let body: TokenExchangeBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse({ error: 'Invalid JSON body' }, 400, allowedOrigin);
    }
    body = parsed as TokenExchangeBody;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400, allowedOrigin);
  }

  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!code || code.length > 512) {
    return jsonResponse({ error: 'Missing or invalid authorization code' }, 400, allowedOrigin);
  }

  let redirectUri: string | undefined;
  if (body.redirect_uri !== undefined && body.redirect_uri !== null && body.redirect_uri !== '') {
    if (typeof body.redirect_uri !== 'string') {
      return jsonResponse({ error: 'Invalid redirect_uri' }, 400, allowedOrigin);
    }
    const trimmedUri = body.redirect_uri.trim();
    const redirectOrigin = normalizeOrigin(trimmedUri);
    if (!redirectOrigin || redirectOrigin !== allowedOrigin) {
      return jsonResponse(
        { error: 'redirect_uri origin does not match allowed Origin' },
        400,
        allowedOrigin,
      );
    }
    redirectUri = trimmedUri;
  }

  const tokenPayload: Record<string, string> = {
    client_id: clientId,
    client_secret: clientSecret,
    code,
  };
  if (redirectUri) {
    tokenPayload.redirect_uri = redirectUri;
  }

  let tokenRes: Response;
  try {
    tokenRes = await fetchImpl('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify(tokenPayload),
    });
  } catch {
    return jsonResponse({ error: 'Failed to contact GitHub OAuth endpoint' }, 502, allowedOrigin);
  }

  if (!tokenRes.ok) {
    return jsonResponse({ error: 'GitHub OAuth token exchange failed' }, 502, allowedOrigin);
  }

  let tokenData: GitHubTokenResponse;
  try {
    tokenData = (await tokenRes.json()) as GitHubTokenResponse;
  } catch {
    return jsonResponse({ error: 'Invalid response from GitHub OAuth' }, 502, allowedOrigin);
  }

  if (tokenData.error || !tokenData.access_token) {
    const message =
      tokenData.error_description || tokenData.error || 'GitHub OAuth authorization failed';
    return jsonResponse({ error: message }, 401, allowedOrigin);
  }

  let userRes: Response;
  try {
    userRes = await fetchImpl('https://api.github.com/user', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': USER_AGENT,
      },
    });
  } catch {
    return jsonResponse({ error: 'Failed to verify GitHub user' }, 502, allowedOrigin);
  }

  if (!userRes.ok) {
    return jsonResponse({ error: 'Failed to fetch GitHub user profile' }, 502, allowedOrigin);
  }

  let userData: GitHubUserResponse;
  try {
    userData = (await userRes.json()) as GitHubUserResponse;
  } catch {
    return jsonResponse({ error: 'Invalid response from GitHub user API' }, 502, allowedOrigin);
  }

  if (!userData.login || !isAllowedUser(userData.login, env.ALLOWED_USERS)) {
    return jsonResponse(
      { error: 'GitHub account is not authorized to edit this blog' },
      403,
      allowedOrigin,
    );
  }

  return jsonResponse(
    {
      access_token: tokenData.access_token,
      token_type: tokenData.token_type || 'bearer',
      scope: tokenData.scope || '',
      user: {
        login: userData.login,
        name: userData.name ?? userData.login,
        avatar_url: userData.avatar_url ?? '',
      },
    },
    200,
    allowedOrigin,
  );
}

export async function handleRequest(
  request: Request,
  env: OAuthWorkerEnv = {},
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const originHeader = request.headers.get('Origin');
  const allowedOrigin = resolveAllowedOrigin(originHeader, env.ALLOWED_ORIGINS);

  if (request.method === 'OPTIONS') {
    if (!allowedOrigin) {
      return jsonResponse({ error: 'Origin not allowed' }, 403, null);
    }
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(allowedOrigin),
    });
  }

  if (pathname === '/health') {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, 405, allowedOrigin, {
        Allow: 'GET, OPTIONS',
      });
    }
    return jsonResponse({ ok: true }, 200, allowedOrigin);
  }

  if (pathname === '/api/token') {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405, allowedOrigin, {
        Allow: 'POST, OPTIONS',
      });
    }
    return handleTokenExchange(request, env, fetchImpl);
  }

  return jsonResponse({ error: 'Not found' }, 404, allowedOrigin);
}

export default {
  async fetch(request: Request, env: OAuthWorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};
