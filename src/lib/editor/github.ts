import type { EditorConfig } from '../../config.ts';

export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface GitHubUser {
  login: string;
  name: string | null;
  avatar_url: string;
  html_url?: string;
}

export interface RepoPostSummary {
  name: string;
  slug: string;
  path: string;
  sha: string;
  size: number;
  htmlUrl: string;
}

export interface RepoPostFile {
  path: string;
  name: string;
  slug: string;
  sha: string;
  content: string;
  htmlUrl: string;
}

export interface SavePostParams {
  path: string;
  content: string;
  message: string;
  sha?: string;
}

export interface SavePostResult {
  path: string;
  sha: string;
  commitSha: string;
  commitUrl: string;
  actionsUrl: string;
}

export interface DeletePostParams {
  path: string;
  sha: string;
  message: string;
}

export interface UploadedImageResult {
  repoPath: string;
  publicPath: string;
  rawUrl: string;
  sha: string;
  commitUrl: string;
}

export type RepoTargetConfig = Pick<EditorConfig, 'owner' | 'repo' | 'branch'>;

const GITHUB_API_BASE = 'https://api.github.com';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export class GitHubApiError extends Error {
  status: number;
  details: string;

  constructor(status: number, message: string, details = '') {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.details = details;
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let part = '';
    for (let j = 0; j < chunk.length; j++) {
      part += String.fromCharCode(chunk[j]);
    }
    binary += part;
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeBase64Utf8(str: string): string {
  return bytesToBase64(new TextEncoder().encode(str));
}

export function decodeBase64Utf8(b64: string): string {
  return new TextDecoder('utf-8').decode(base64ToBytes(b64));
}

export function encodeRepoPath(repoPath: string): string {
  const normalized = repoPath.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!normalized || normalized.split('/').some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new Error(`非法的仓库路径：${repoPath}`);
  }
  return normalized
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function buildHeaders(token: string, hasBody = false): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function parseErrorDetail(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string };
    return data.message || res.statusText;
  } catch {
    return res.statusText;
  }
}

function mapGitHubError(status: number, detail: string, context: string): GitHubApiError {
  if (status === 401) {
    return new GitHubApiError(401, 'GitHub 登录凭证已失效，请重新登录。', detail);
  }
  if (status === 403) {
    return new GitHubApiError(403, '没有该仓库的写入权限，或已触发 GitHub API 速率限制。', detail);
  }
  if (status === 404) {
    return new GitHubApiError(404, `${context}：目标路径或仓库不存在。`, detail);
  }
  if (status === 409) {
    return new GitHubApiError(
      409,
      '保存冲突（HTTP 409）：远端文件已被其他提交更新，请先刷新文章列表并核对内容后再保存。',
      detail,
    );
  }
  if (status === 422) {
    return new GitHubApiError(
      422,
      `提交校验失败（HTTP 422）：${detail || '文件 SHA 不匹配或参数无效，请刷新后重试。'}`,
      detail,
    );
  }
  return new GitHubApiError(status, `${context}失败（HTTP ${status}）：${detail}`, detail);
}

export async function fetchAuthenticatedUser(
  token: string,
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<GitHubUser> {
  const res = await fetchImpl(`${GITHUB_API_BASE}/user`, {
    method: 'GET',
    headers: buildHeaders(token),
  });
  if (!res.ok) {
    throw mapGitHubError(res.status, await parseErrorDetail(res), '读取 GitHub 用户信息');
  }
  const data = (await res.json()) as GitHubUser;
  return {
    login: data.login,
    name: data.name ?? data.login,
    avatar_url: data.avatar_url ?? '',
    html_url: data.html_url,
  };
}

interface GitHubContentItem {
  type: string;
  name: string;
  path: string;
  sha: string;
  size: number;
  html_url?: string;
  content?: string;
  encoding?: string;
}

export async function listPosts(
  token: string,
  config: Pick<EditorConfig, 'owner' | 'repo' | 'branch' | 'postsDir'>,
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<RepoPostSummary[]> {
  const dirPath = encodeRepoPath(config.postsDir);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${dirPath}?ref=${encodeURIComponent(config.branch)}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: buildHeaders(token),
  });

  if (res.status === 404) {
    return [];
  }
  if (!res.ok) {
    throw mapGitHubError(res.status, await parseErrorDetail(res), '获取文章列表');
  }

  const data = (await res.json()) as GitHubContentItem[] | GitHubContentItem;
  if (!Array.isArray(data)) return [];

  return data
    .filter((item) => item.type === 'file' && /\.(?:md|mdx)$/i.test(item.name))
    .map((item) => ({
      name: item.name,
      slug: item.name.replace(/\.(?:md|mdx)$/i, ''),
      path: item.path,
      sha: item.sha,
      size: item.size,
      htmlUrl:
        item.html_url ||
        `https://github.com/${config.owner}/${config.repo}/blob/${config.branch}/${item.path}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

export async function getPostFile(
  token: string,
  config: RepoTargetConfig,
  path: string,
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<RepoPostFile> {
  const encodedPath = encodeRepoPath(path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(config.branch)}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: buildHeaders(token),
  });

  if (!res.ok) {
    throw mapGitHubError(res.status, await parseErrorDetail(res), '读取文章内容');
  }

  const item = (await res.json()) as GitHubContentItem;
  const content = item.content ? decodeBase64Utf8(item.content) : '';
  return {
    path: item.path,
    name: item.name,
    slug: item.name.replace(/\.(?:md|mdx)$/i, ''),
    sha: item.sha,
    content,
    htmlUrl:
      item.html_url ||
      `https://github.com/${config.owner}/${config.repo}/blob/${config.branch}/${item.path}`,
  };
}

interface GitHubCommitResponse {
  content?: {
    path?: string;
    sha?: string;
  };
  commit?: {
    sha?: string;
    html_url?: string;
  };
}

export async function savePostFile(
  token: string,
  config: RepoTargetConfig,
  params: SavePostParams,
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<SavePostResult> {
  const encodedPath = encodeRepoPath(params.path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;
  const payload: Record<string, string> = {
    message: params.message.trim() || `chore(post): update ${params.path}`,
    content: encodeBase64Utf8(params.content),
    branch: config.branch,
  };
  if (params.sha) {
    payload.sha = params.sha;
  }

  const res = await fetchImpl(url, {
    method: 'PUT',
    headers: buildHeaders(token, true),
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw mapGitHubError(res.status, await parseErrorDetail(res), '保存文章');
  }

  const data = (await res.json()) as GitHubCommitResponse;
  const commitSha = data.commit?.sha || '';
  const commitUrl =
    data.commit?.html_url ||
    (commitSha
      ? `https://github.com/${config.owner}/${config.repo}/commit/${commitSha}`
      : `https://github.com/${config.owner}/${config.repo}/commits/${config.branch}`);

  return {
    path: data.content?.path || params.path,
    sha: data.content?.sha || '',
    commitSha,
    commitUrl,
    actionsUrl: `https://github.com/${config.owner}/${config.repo}/actions`,
  };
}

export async function deletePostFile(
  token: string,
  config: RepoTargetConfig,
  params: DeletePostParams,
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<{ commitSha: string; commitUrl: string }> {
  const encodedPath = encodeRepoPath(params.path);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;

  const res = await fetchImpl(url, {
    method: 'DELETE',
    headers: buildHeaders(token, true),
    body: JSON.stringify({
      message: params.message.trim() || `chore(post): delete ${params.path}`,
      sha: params.sha,
      branch: config.branch,
    }),
  });

  if (!res.ok) {
    throw mapGitHubError(res.status, await parseErrorDetail(res), '删除文章');
  }

  const data = (await res.json()) as GitHubCommitResponse;
  const commitSha = data.commit?.sha || '';
  const commitUrl =
    data.commit?.html_url ||
    (commitSha
      ? `https://github.com/${config.owner}/${config.repo}/commit/${commitSha}`
      : `https://github.com/${config.owner}/${config.repo}/commits/${config.branch}`);

  return { commitSha, commitUrl };
}

export function buildUploadPath(
  uploadsDir: string,
  filename: string,
  now: Date = new Date(),
): { repoPath: string; publicPath: string; safeFilename: string } {
  const normalizedDir = uploadsDir.replace(/^\/+/, '').replace(/\/+$/, '') || 'public/uploads';
  const baseName = filename.split(/[/\\]/).pop() || 'image.png';
  const extMatch = baseName.match(/(\.[a-z0-9]{1,8})$/i);
  const rawExt = extMatch ? extMatch[1].toLowerCase() : '.png';
  const allowedExt = /^\.(?:png|jpe?g|webp|gif|svg|avif)$/i.test(rawExt) ? rawExt : '.png';
  const stem = baseName
    .replace(/\.[^.]+$/, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const timestamp = String(now.getTime());
  const safeFilename = `${timestamp}-${stem || 'image'}${allowedExt}`;
  const repoPath = `${normalizedDir}/${year}/${month}/${safeFilename}`;
  const publicPath = repoPath.startsWith('public/')
    ? `/${repoPath.slice('public/'.length)}`
    : `/${repoPath}`;

  return { repoPath, publicPath, safeFilename };
}

export async function uploadImageFile(
  token: string,
  config: Pick<EditorConfig, 'owner' | 'repo' | 'branch' | 'uploadsDir'>,
  file: File,
  fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<UploadedImageResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('仅支持上传图片文件（PNG / JPG / WebP / GIF / SVG / AVIF）');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('图片体积超过 10 MB 限制，请压缩后再上传');
  }

  const { repoPath, publicPath, safeFilename } = buildUploadPath(
    config.uploadsDir,
    file.name || 'pasted-image.png',
  );
  const buffer = await file.arrayBuffer();
  const contentBase64 = bytesToBase64(new Uint8Array(buffer));

  const encodedPath = encodeRepoPath(repoPath);
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;
  const res = await fetchImpl(url, {
    method: 'PUT',
    headers: buildHeaders(token, true),
    body: JSON.stringify({
      message: `chore(uploads): upload ${safeFilename}`,
      content: contentBase64,
      branch: config.branch,
    }),
  });

  if (!res.ok) {
    throw mapGitHubError(res.status, await parseErrorDetail(res), '上传图片');
  }

  const data = (await res.json()) as GitHubCommitResponse;
  const commitSha = data.commit?.sha || '';
  const commitUrl =
    data.commit?.html_url ||
    `https://github.com/${config.owner}/${config.repo}/commit/${commitSha}`;

  return {
    repoPath,
    publicPath,
    rawUrl: `https://raw.githubusercontent.com/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/${encodeURIComponent(config.branch)}/${encodedPath}`,
    sha: data.content?.sha || '',
    commitUrl,
  };
}
