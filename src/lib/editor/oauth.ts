import { readRequestedSlug } from './deeplink.ts';
import type { EditorConfig } from '../../config.ts';
import { fetchAuthenticatedUser, type FetchFn, type GitHubUser } from './github.ts';

export type AuthMode = 'oauth' | 'pat';

export interface EditorSession {
  token: string;
  authMode: AuthMode;
  user: GitHubUser;
  remember: boolean;
  createdAt: number;
}

export interface OAuthCallbackResult {
  handled: boolean;
  requestedSlug?: string;
  session?: EditorSession;
  error?: string;
}

const STATE_STORAGE_KEY = 'luoxia_editor_oauth_state_v1';
const SESSION_STORAGE_KEY = 'luoxia_editor_session_v1';
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

interface StoredOAuthState {
  requestedSlug?: string;
  state: string;
  remember: boolean;
  createdAt: number;
}

export function isOAuthConfigured(
  config: Pick<EditorConfig, 'oauthWorkerUrl' | 'clientId'>,
): boolean {
  return Boolean(config.oauthWorkerUrl.trim() && config.clientId.trim());
}

export function getOAuthRedirectUri(): string {
  return `${window.location.origin}/editor/`;
}

export function generateOAuthState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function saveSession(session: EditorSession): void {
  const serialized = JSON.stringify(session);
  try {
    if (session.remember) {
      localStorage.setItem(SESSION_STORAGE_KEY, serialized);
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(SESSION_STORAGE_KEY, serialized);
      localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Storage may be unavailable in restricted browsing contexts.
  }
  window.dispatchEvent(new Event('editor-session-change'));
}

export function loadStoredSession(): EditorSession | null {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const raw = store.getItem(SESSION_STORAGE_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<EditorSession>;
      if (parsed.token && parsed.user?.login) {
        return {
          token: parsed.token,
          authMode: parsed.authMode === 'pat' ? 'pat' : 'oauth',
          user: parsed.user,
          remember: Boolean(parsed.remember),
          createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
        };
      }
    } catch {
      // Ignore corrupted storage entries.
    }
  }
  return null;
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem(STATE_STORAGE_KEY);
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
  window.dispatchEvent(new Event('editor-session-change'));
}

export function startOAuthLogin(
  config: Pick<EditorConfig, 'oauthWorkerUrl' | 'clientId'>,
  options: { remember?: boolean } = {},
): void {
  if (!isOAuthConfigured(config)) {
    throw new Error(
      '尚未在 src/config.ts 中配置 editor.oauthWorkerUrl 和 editor.clientId，请先完成 Cloudflare Worker 部署。',
    );
  }

  const state = generateOAuthState();
  const statePayload: StoredOAuthState = {
    requestedSlug: readRequestedSlug(window.location.search) ?? undefined,
    state,
    remember: Boolean(options.remember),
    createdAt: Date.now(),
  };

  sessionStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(statePayload));

  const authorizeUrl = new URL('https://github.com/login/oauth/authorize');
  authorizeUrl.searchParams.set('client_id', config.clientId.trim());
  authorizeUrl.searchParams.set('redirect_uri', getOAuthRedirectUri());
  authorizeUrl.searchParams.set('scope', 'repo');
  authorizeUrl.searchParams.set('state', state);

  window.location.assign(authorizeUrl.toString());
}

interface WorkerTokenResponse {
  access_token?: string;
  token_type?: string;
  scope?: string;
  user?: GitHubUser;
  error?: string;
}

export async function handleOAuthCallback(
  config: Pick<EditorConfig, 'oauthWorkerUrl' | 'clientId'>,
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<OAuthCallbackResult> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');
  const oauthErrorDesc = url.searchParams.get('error_description');

  if (!code && !oauthError) {
    return { handled: false };
  }

  // Always strip OAuth query parameters from browser history immediately.
  window.history.replaceState({}, document.title, `${url.pathname}${url.hash}`);

  let storedState: StoredOAuthState | null = null;
  try {
    const raw = sessionStorage.getItem(STATE_STORAGE_KEY);
    sessionStorage.removeItem(STATE_STORAGE_KEY);
    if (raw) storedState = JSON.parse(raw) as StoredOAuthState;
  } catch {
    storedState = null;
  }

  if (oauthError) {
    return {
      handled: true,
      error: `GitHub 授权已取消或失败：${oauthErrorDesc || oauthError}`,
    };
  }

  if (
    !state ||
    !storedState?.state ||
    state !== storedState.state ||
    Date.now() - storedState.createdAt > OAUTH_STATE_TTL_MS
  ) {
    return {
      handled: true,
      error: 'OAuth 安全校验（state）不匹配或已过期，请重新点击登录。',
    };
  }

  const workerBase = config.oauthWorkerUrl.trim().replace(/\/+$/, '');
  if (!workerBase) {
    return {
      handled: true,
      error: '未配置 OAuth Worker 地址（src/config.ts 中的 editor.oauthWorkerUrl）。',
    };
  }

  try {
    const res = await fetchImpl(`${workerBase}/api/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        code,
        redirect_uri: getOAuthRedirectUri(),
      }),
    });

    const data = (await res.json().catch(() => ({}))) as WorkerTokenResponse;
    if (!res.ok || !data.access_token || !data.user?.login) {
      if (res.status === 403) {
        return {
          handled: true,
          error: data.error || '当前 GitHub 账号不在博客编辑白名单中（HTTP 403）。',
        };
      }
      return {
        handled: true,
        error: data.error || `OAuth 令牌交换失败（HTTP ${res.status}）。`,
      };
    }

    const session: EditorSession = {
      token: data.access_token,
      authMode: 'oauth',
      user: {
        login: data.user.login,
        name: data.user.name ?? data.user.login,
        avatar_url: data.user.avatar_url ?? '',
      },
      remember: Boolean(storedState.remember),
      createdAt: Date.now(),
    };
    saveSession(session);
    return { handled: true, session, requestedSlug: storedState.requestedSlug };
  } catch (err) {
    const message = err instanceof Error ? err.message : '网络请求失败';
    return {
      handled: true,
      error: `无法连接 OAuth Worker：${message}`,
    };
  }
}

export async function signInWithPat(
  token: string,
  options: { remember?: boolean; allowedOwner?: string } = {},
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<EditorSession> {
  const trimmed = token.trim();
  if (!trimmed) {
    throw new Error('请输入有效的 GitHub Fine-grained Personal Access Token');
  }

  const user = await fetchAuthenticatedUser(trimmed, fetchImpl);
  if (
    options.allowedOwner &&
    user.login.toLowerCase() !== options.allowedOwner.trim().toLowerCase()
  ) {
    throw new Error(
      `当前 Token 所属账号为 @${user.login}，与仓库所有者 @${options.allowedOwner} 不一致。`,
    );
  }

  const session: EditorSession = {
    token: trimmed,
    authMode: 'pat',
    user,
    remember: Boolean(options.remember),
    createdAt: Date.now(),
  };
  saveSession(session);
  return session;
}
