import { editor as editorConfig } from '../../config.ts';
import {
  createDefaultFrontmatter,
  formatDateInput,
  parseMarkdownDocument,
  sanitizeSlug,
  serializeMarkdownDocument,
  type PostFrontmatter,
} from './frontmatter.ts';
import {
  buildUploadPath,
  deletePostFile,
  getPostFile,
  GitHubApiError,
  listPosts,
  savePostFile,
  uploadImageFile,
  type RepoPostSummary,
} from './github.ts';
import { renderMarkdownPreview } from './markdown-preview.ts';
import { findPostBySlug, readRequestedSlug, stripRequestedSlug } from './deeplink.ts';
import {
  clearSession,
  handleOAuthCallback,
  isOAuthConfigured,
  loadStoredSession,
  signInWithPat,
  startOAuthLogin,
  type EditorSession,
} from './oauth.ts';

interface SidebarPostItem extends RepoPostSummary {
  title?: string;
  draft?: boolean;
  category?: string;
  pubDate?: string;
}

interface AutosaveDraft {
  slug: string;
  originalPath: string | null;
  sha?: string;
  frontmatter: PostFrontmatter;
  body: string;
  savedAt: number;
  offline: boolean;
}

type ViewMode = 'edit' | 'split' | 'preview';

const OFFLINE_POST_PREFIX = 'luoxia_editor_offline_post_v1:';
const AUTOSAVE_KEY = 'luoxia_editor_autosave_v1';

const SAMPLE_OFFLINE_POSTS: Array<{
  slug: string;
  frontmatter: PostFrontmatter;
  body: string;
}> = [
  {
    slug: 'sky-editorial-demo',
    frontmatter: {
      title: '晴空网格写作台：Markdown、Callout 与数学公式预览',
      description:
        '离线排版试用示例：实时预览 GFM 表格、任务列表、Callout 提示框、代码块与 KaTeX 公式。',
      pubDate: formatDateInput(),
      category: '技术',
      tags: ['Astro', 'Markdown', 'KaTeX'],
      draft: false,
      featured: false,
    },
    body: `## 欢迎使用在线文章编辑器

你可以在左侧编辑 Markdown，右侧实时查看与站点完全一致的 **V1 Sky Editorial** 排版效果。修改内容会自动缓存在浏览器本地，避免刷新丢失。

> [!TIP] 快捷键与拖拽传图
> 支持 \`Ctrl/Cmd + B\` 加粗、\`Ctrl/Cmd + I\` 斜体、\`Ctrl/Cmd + S\` 快捷保存，以及直接**拖拽或粘贴图片**到编辑区。

### 数学公式（本地 KaTeX 渲染）

行内公式示例：质能方程 $E = mc^2$ 与欧拉恒等式 $e^{i\\pi} + 1 = 0$。

$$
\\int_0^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

### Callout 提示块与代码块

> [!NOTE]
> 配置好 \`workers/oauth\` 后，点击右上角「发布到 main」即可直接通过 GitHub API 提交并触发 GitHub Actions 自动部署。

> [!WARNING] 发布前检查
> 确认文章 \`Slug\`、分类与摘要填写完整；如尚未完稿，可先点击「存为草稿」将 \`draft\` 设为 \`true\`。

\`\`\`ts title="src/config.ts"
export const editor = {
  owner: 'luoxiadesu',
  repo: 'blog',
  branch: 'main',
};
\`\`\`

### GFM 表格与任务列表

| 功能 | 状态 | 说明 |
| --- | --- | --- |
| GitHub OAuth2 | 已就绪 | 通过 Cloudflare Worker 安全交换令牌 |
| 实时分栏预览 | 已就绪 | GFM + Callout + KaTeX 零外部 CDN |
| 自动草稿恢复 | 已就绪 | 本地 \`localStorage\` 防丢失保护 |

- [x] 验证前端 Frontmatter YAML 双向序列化
- [x] 验证实时预览与深浅色主题切换
- [ ] 部署 \`workers/oauth\` 并发布第一篇在线文章
`,
  },
  {
    slug: 'draft-notes-sample',
    frontmatter: {
      title: '草稿示例：周末技术思考碎片',
      description: '一篇用于演示侧边栏「草稿」标签与文章切换的离线示例。',
      pubDate: formatDateInput(),
      category: '随笔',
      tags: ['随笔', '思考'],
      draft: true,
      featured: false,
    },
    body: `## 灵感记录

这是一篇标记为 \`draft: true\` 的示例草稿，正式构建时不会出现在公开文章列表与 RSS 中。

> [!IMPORTANT]
> 切换到正式仓库模式后，你可以一键在草稿与公开文章之间切换。
`,
  },
];

function toast(message: string): void {
  if (typeof window.showSiteToast === 'function') {
    window.showSiteToast(message);
  }
}

function countWords(text: string): { words: number; minutes: number } {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~[\]()!$-]/g, ' ')
    .trim();
  const cjk = (cleaned.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latin = (
    cleaned.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9_]+/g) || []
  ).length;
  const words = cjk + latin;
  const minutes = Math.max(1, Math.ceil(words / 320));
  return { words, minutes };
}

function categoryBadgeClass(category: string): string {
  const normalized = category.trim().toLowerCase();
  if (normalized === '技术' || normalized === 'tech') return 'cat-badge cat-badge--tech';
  if (normalized === '随笔' || normalized === 'essay') return 'cat-badge cat-badge--essay';
  if (normalized === '兴趣' || normalized === 'hobby') return 'cat-badge cat-badge--hobby';
  return 'cat-badge';
}

function formatTimeLabel(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function initEditorApp(): void {
  const root = document.querySelector<HTMLElement>('#editor-app-root');
  if (!root || root.dataset.editorInit === 'true' || root.dataset.initialized === 'true') return;
  root.dataset.editorInit = 'true';
  root.dataset.initialized = 'true';

  // Auth view elements
  const authView = root.querySelector<HTMLElement>('#editor-auth-view')!;
  const workspaceView = root.querySelector<HTMLElement>('#editor-workspace')!;
  const authErrorBox = root.querySelector<HTMLElement>('#auth-error-box')!;
  const btnOAuthLogin = root.querySelector<HTMLButtonElement>('#btn-oauth-login');
  const authRemember = root.querySelector<HTMLInputElement>('#auth-remember')!;
  const btnOfflineTrial = root.querySelector<HTMLButtonElement>('#btn-offline-trial')!;
  const patForm = root.querySelector<HTMLFormElement>('#pat-login-form')!;
  const patInput = root.querySelector<HTMLInputElement>('#pat-token-input')!;
  const patRemember = root.querySelector<HTMLInputElement>('#pat-remember')!;
  const btnPatLogin = root.querySelector<HTMLButtonElement>('#btn-pat-login')!;

  // Top bar elements
  const btnToggleSidebar = root.querySelector<HTMLButtonElement>('#btn-toggle-sidebar')!;
  const topbarFilePath = root.querySelector<HTMLElement>('#topbar-file-path')!;
  const topbarStatus = root.querySelector<HTMLElement>('#topbar-status')!;
  const viewModeButtons = root.querySelectorAll<HTMLButtonElement>('[data-view-mode]');
  const commitMessageInput = root.querySelector<HTMLInputElement>('#commit-message-input')!;
  const btnSaveDraft = root.querySelector<HTMLButtonElement>('#btn-save-draft')!;
  const btnPublishMain = root.querySelector<HTMLButtonElement>('#btn-publish-main')!;
  const topbarUserBadge = root.querySelector<HTMLElement>('#topbar-user-badge')!;
  const btnLogout = root.querySelector<HTMLButtonElement>('#btn-logout')!;

  // Banners
  const commitResultBanner = root.querySelector<HTMLElement>('#commit-result-banner')!;
  const commitResultText = root.querySelector<HTMLElement>('#commit-result-text')!;
  const commitResultLink = root.querySelector<HTMLAnchorElement>('#commit-result-link')!;
  const commitActionsLink = root.querySelector<HTMLAnchorElement>('#commit-actions-link')!;
  const btnCloseCommitBanner = root.querySelector<HTMLButtonElement>('#btn-close-commit-banner')!;

  const autosaveBanner = root.querySelector<HTMLElement>('#autosave-banner')!;
  const autosaveBannerText = root.querySelector<HTMLElement>('#autosave-banner-text')!;
  const btnRestoreAutosave = root.querySelector<HTMLButtonElement>('#btn-restore-autosave')!;
  const btnDismissAutosave = root.querySelector<HTMLButtonElement>('#btn-dismiss-autosave')!;

  // Sidebar
  const sidebarEl = root.querySelector<HTMLElement>('#editor-sidebar')!;
  const btnNewPost = root.querySelector<HTMLButtonElement>('#btn-new-post')!;
  const btnRefreshPosts = root.querySelector<HTMLButtonElement>('#btn-refresh-posts')!;
  const sidebarSearch = root.querySelector<HTMLInputElement>('#sidebar-search-input')!;
  const sidebarPostList = root.querySelector<HTMLElement>('#sidebar-post-list')!;
  const sidebarEmpty = root.querySelector<HTMLElement>('#sidebar-empty-state')!;

  // Frontmatter inputs
  const fmSummaryTitle = root.querySelector<HTMLElement>('#fm-summary-title')!;
  const fmTitle = root.querySelector<HTMLInputElement>('#fm-title')!;
  const fmSlug = root.querySelector<HTMLInputElement>('#fm-slug')!;
  const fmSlugError = root.querySelector<HTMLElement>('#fm-slug-error')!;
  const fmCategory = root.querySelector<HTMLInputElement>('#fm-category')!;
  const fmPubDate = root.querySelector<HTMLInputElement>('#fm-pubDate')!;
  const fmUpdatedDate = root.querySelector<HTMLInputElement>('#fm-updatedDate')!;
  const fmDescription = root.querySelector<HTMLInputElement>('#fm-description')!;
  const fmTagsChips = root.querySelector<HTMLElement>('#fm-tags-chips')!;
  const fmTagsInput = root.querySelector<HTMLInputElement>('#fm-tags-input')!;
  const fmHeroImage = root.querySelector<HTMLInputElement>('#fm-heroImage')!;
  const btnUploadHero = root.querySelector<HTMLButtonElement>('#btn-upload-hero')!;
  const heroFileInput = root.querySelector<HTMLInputElement>('#hero-file-input')!;
  const fmDraft = root.querySelector<HTMLInputElement>('#fm-draft')!;
  const fmFeatured = root.querySelector<HTMLInputElement>('#fm-featured')!;

  // Toolbar & panes
  const toolbarButtons = root.querySelectorAll<HTMLButtonElement>('[data-md-action]');
  const bodyImageInput = root.querySelector<HTMLInputElement>('#body-image-input')!;
  const editorWordStats = root.querySelector<HTMLElement>('#editor-word-stats')!;
  const editorPanes = root.querySelector<HTMLElement>('#editor-panes')!;
  const inputPane = root.querySelector<HTMLElement>('#editor-input-pane')!;
  const previewPane = root.querySelector<HTMLElement>('#editor-preview-pane')!;
  const dropOverlay = root.querySelector<HTMLElement>('#editor-drop-overlay')!;
  const textarea = root.querySelector<HTMLTextAreaElement>('#editor-markdown')!;
  const previewMetaHeader = root.querySelector<HTMLElement>('#preview-meta-header')!;
  const previewProse = root.querySelector<HTMLElement>('#editor-preview-prose')!;

  // Delete confirmation dialog
  const deleteDialog = root.querySelector<HTMLDialogElement>('#delete-post-dialog')!;
  const deleteTargetPath = root.querySelector<HTMLElement>('#delete-target-path')!;
  const btnCancelDelete = root.querySelector<HTMLButtonElement>('#btn-cancel-delete')!;
  const btnConfirmDelete = root.querySelector<HTMLButtonElement>('#btn-confirm-delete')!;

  // Mutable editor state
  let session: EditorSession | null = null;
  let offlineMode = false;
  let posts: SidebarPostItem[] = [];
  const offlineStore = new Map<string, { frontmatter: PostFrontmatter; body: string }>();
  const imageBlobMap = new Map<string, string>();

  let currentPath: string | null = null;
  let currentSha: string | undefined = undefined;
  let currentSlug = '';
  let currentFrontmatter: PostFrontmatter = createDefaultFrontmatter();
  let currentBody = '';
  let lastSavedSlug = '';
  let documentVersion = 0;
  let lastSavedSnapshot = '';
  let isDirty = false;
  let isBusy = false;
  let pendingRequestedSlug: string | null = null;
  let deepLinkApplied = false;
  let viewMode: ViewMode = window.innerWidth < 900 ? 'edit' : 'split';
  let sidebarOpen = window.innerWidth >= 1024;
  let pendingDeleteItem: SidebarPostItem | null = null;
  let pendingAutosave: AutosaveDraft | null = null;
  let previewTimer: number | null = null;
  let autosaveTimer: number | null = null;

  function showAuthError(message: string): void {
    authErrorBox.textContent = message;
    authErrorBox.hidden = false;
  }

  function clearAuthError(): void {
    authErrorBox.textContent = '';
    authErrorBox.hidden = true;
  }

  function currentSerialized(): string {
    return serializeMarkdownDocument(currentFrontmatter, currentBody);
  }

  function updateStatusBadge(override?: string): void {
    topbarStatus.classList.remove(
      'bg-accent-soft',
      'text-accent-ink',
      'border-accent-border',
      'bg-[var(--callout-warning-bg)]',
      'text-[var(--callout-warning-ink)]',
      'border-[var(--callout-warning-bd)]',
      'bg-[var(--cat-essay-bg)]',
      'text-[var(--cat-essay-ink)]',
      'border-[var(--cat-essay-bd)]',
    );

    if (override) {
      topbarStatus.textContent = override;
      topbarStatus.classList.add('bg-accent-soft', 'text-accent-ink', 'border-accent-border');
      return;
    }

    if (offlineMode) {
      topbarStatus.textContent = isDirty ? '离线试用 · 未导出' : '离线试用';
      topbarStatus.classList.add('bg-accent-soft', 'text-accent-ink', 'border-accent-border');
      return;
    }

    if (isDirty) {
      topbarStatus.textContent = '未保存草稿';
      topbarStatus.classList.add(
        'bg-[var(--callout-warning-bg)]',
        'text-[var(--callout-warning-ink)]',
        'border-[var(--callout-warning-bd)]',
      );
    } else {
      topbarStatus.textContent = currentPath ? '已同步' : '新建未提交';
      topbarStatus.classList.add(
        'bg-[var(--cat-essay-bg)]',
        'text-[var(--cat-essay-ink)]',
        'border-[var(--cat-essay-bd)]',
      );
    }
  }

  function updatePathIndicator(): void {
    const slugLabel = currentSlug.trim() ? `${currentSlug.trim()}.md` : 'untitled.md';
    topbarFilePath.textContent = `${editorConfig.postsDir}/${slugLabel}`;
    fmSummaryTitle.textContent = currentFrontmatter.title.trim() || slugLabel;
  }

  function validateSlugUi(): string | null {
    const raw = fmSlug.value.trim();
    if (!raw) {
      fmSlugError.textContent = '请填写文章 Slug（用作文件名，如 astro-v7-notes）';
      fmSlugError.hidden = false;
      return null;
    }
    try {
      const safe = sanitizeSlug(raw);
      fmSlugError.textContent = '';
      fmSlugError.hidden = true;
      return safe;
    } catch (err) {
      fmSlugError.textContent = err instanceof Error ? err.message : '无效的 Slug';
      fmSlugError.hidden = false;
      return null;
    }
  }

  function renderTagChips(): void {
    fmTagsChips.innerHTML = '';
    for (const tag of currentFrontmatter.tags) {
      const chip = document.createElement('span');
      chip.className =
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-accent-border bg-accent-soft text-accent-ink text-xs font-medium';
      const label = document.createElement('span');
      label.textContent = `#${tag}`;
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className =
        'inline-flex items-center justify-center w-4 h-4 rounded hover:bg-canvas/70 text-accent-ink leading-none';
      removeBtn.setAttribute('aria-label', `移除标签 ${tag}`);
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => {
        currentFrontmatter.tags = currentFrontmatter.tags.filter((item) => item !== tag);
        renderTagChips();
        onDocumentEdited();
      });
      chip.append(label, removeBtn);
      fmTagsChips.append(chip);
    }
  }

  function addTagsFromText(raw: string): void {
    const parts = raw
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const set = new Set(currentFrontmatter.tags);
    for (const part of parts) {
      set.add(part);
    }
    currentFrontmatter.tags = Array.from(set);
    fmTagsInput.value = '';
    renderTagChips();
    onDocumentEdited();
  }

  function syncFormFromState(): void {
    fmTitle.value = currentFrontmatter.title;
    fmSlug.value = currentSlug;
    fmCategory.value = currentFrontmatter.category;
    fmPubDate.value = formatDateInput(currentFrontmatter.pubDate || new Date());
    fmUpdatedDate.value = currentFrontmatter.updatedDate
      ? formatDateInput(currentFrontmatter.updatedDate)
      : '';
    fmDescription.value = currentFrontmatter.description;
    fmHeroImage.value = currentFrontmatter.heroImage || '';
    fmDraft.checked = Boolean(currentFrontmatter.draft);
    fmFeatured.checked = Boolean(currentFrontmatter.featured);
    textarea.value = currentBody;
    renderTagChips();
    updatePathIndicator();
    validateSlugUi();
    renderPreviewNow();
  }

  function renderPreviewHeader(): void {
    previewMetaHeader.innerHTML = '';

    const metaTop = document.createElement('div');
    metaTop.className = 'flex flex-wrap items-center gap-2 text-xs text-subtle mb-2.5';

    const catBadge = document.createElement('span');
    catBadge.className = categoryBadgeClass(currentFrontmatter.category || '技术');
    catBadge.textContent = currentFrontmatter.category || '技术';
    metaTop.append(catBadge);

    if (currentFrontmatter.draft) {
      const draftBadge = document.createElement('span');
      draftBadge.className =
        'inline-flex items-center px-2 py-0.5 rounded-full border border-[var(--callout-warning-bd)] bg-[var(--callout-warning-bg)] text-[var(--callout-warning-ink)] text-[11px] font-semibold';
      draftBadge.textContent = '草稿';
      metaTop.append(draftBadge);
    }

    const dateSpan = document.createElement('span');
    dateSpan.className = 'font-mono tabular';
    dateSpan.textContent = currentFrontmatter.pubDate || formatDateInput();
    metaTop.append(dateSpan);

    if (currentFrontmatter.updatedDate) {
      const upd = document.createElement('span');
      upd.className = 'font-mono tabular';
      upd.textContent = `· 更新于 ${currentFrontmatter.updatedDate}`;
      metaTop.append(upd);
    }

    const stats = countWords(currentBody);
    const readSpan = document.createElement('span');
    readSpan.className = 'tabular';
    readSpan.textContent = `· ${stats.words} 字 · 约 ${stats.minutes} 分钟`;
    metaTop.append(readSpan);

    const titleEl = document.createElement('h2');
    titleEl.className =
      'text-2xl md:text-[26px] font-extrabold tracking-[-0.025em] text-ink leading-snug mb-2';
    titleEl.textContent = currentFrontmatter.title.trim() || '未命名文章';

    previewMetaHeader.append(metaTop, titleEl);

    if (currentFrontmatter.description.trim()) {
      const descEl = document.createElement('p');
      descEl.className = 'text-sm text-muted leading-relaxed mb-3';
      descEl.textContent = currentFrontmatter.description.trim();
      previewMetaHeader.append(descEl);
    }

    if (currentFrontmatter.tags.length > 0) {
      const tagRow = document.createElement('div');
      tagRow.className = 'flex flex-wrap gap-1.5 mb-2';
      for (const tag of currentFrontmatter.tags) {
        const pill = document.createElement('span');
        pill.className = 'tag-pill';
        pill.textContent = `#${tag}`;
        tagRow.append(pill);
      }
      previewMetaHeader.append(tagRow);
    }

    if (currentFrontmatter.heroImage?.trim()) {
      const rawHero = currentFrontmatter.heroImage.trim();
      const resolvedHero = imageBlobMap.get(rawHero) ?? rawHero;
      const img = document.createElement('img');
      img.src = resolvedHero;
      img.alt = currentFrontmatter.title || '封面图预览';
      img.className = 'mt-3 w-full max-h-60 object-cover rounded-lg border border-line';
      previewMetaHeader.append(img);
    }
  }

  function renderPreviewNow(): void {
    const stats = countWords(currentBody);
    editorWordStats.textContent = `${stats.words} 字 · ${stats.minutes} 分钟`;
    renderPreviewHeader();
    previewProse.innerHTML = renderMarkdownPreview(currentBody, {
      imageMap: imageBlobMap,
    });
  }

  function schedulePreview(): void {
    if (previewTimer !== null) window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(() => {
      previewTimer = null;
      renderPreviewNow();
    }, 60);
  }

  function writeAutosave(): void {
    const draft: AutosaveDraft = {
      slug: currentSlug,
      originalPath: currentPath,
      sha: currentSha,
      frontmatter: { ...currentFrontmatter, tags: [...currentFrontmatter.tags] },
      body: currentBody,
      savedAt: Date.now(),
      offline: offlineMode,
    };
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore quota errors
    }
  }

  function scheduleAutosave(): void {
    if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => {
      autosaveTimer = null;
      if (isDirty) writeAutosave();
    }, 400);
  }

  function clearAutosave(): void {
    if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
    autosaveTimer = null;
    try {
      localStorage.removeItem(AUTOSAVE_KEY);
    } catch {}
    pendingAutosave = null;
    autosaveBanner.hidden = true;
  }

  function checkAutosaveRecovery(): void {
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<AutosaveDraft>;
      if (!parsed.frontmatter || typeof parsed.body !== 'string') return;
      if (Boolean(parsed.offline) !== offlineMode) return;
      const savedDoc = serializeMarkdownDocument(parsed.frontmatter, parsed.body);
      if (savedDoc === currentSerialized()) return;

      pendingAutosave = parsed as AutosaveDraft;
      const titleHint = parsed.frontmatter.title?.trim() || parsed.slug || '未命名草稿';
      const timeStr = parsed.savedAt ? formatTimeLabel(parsed.savedAt) : '最近';
      autosaveBannerText.textContent = `检测到本地自动保存草稿「${titleHint}」（${timeStr}），是否恢复？`;
      autosaveBanner.hidden = false;
    } catch {
      // Ignore invalid draft JSON
    }
  }

  function onDocumentEdited(): void {
    isDirty = currentSlug !== lastSavedSlug || currentSerialized() !== lastSavedSnapshot;
    updatePathIndicator();
    updateStatusBadge();
    schedulePreview();
    scheduleAutosave();
  }

  function applyViewMode(mode: ViewMode): void {
    viewMode = mode;
    viewModeButtons.forEach((btn) => {
      const active = btn.dataset.viewMode === mode;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('bg-canvas', active);
      btn.classList.toggle('text-accent-ink', active);
      btn.classList.toggle('shadow-[var(--shadow-sm)]', active);
      btn.classList.toggle('text-muted', !active);
    });

    editorPanes.classList.remove('grid-cols-1', 'lg:grid-cols-2');
    if (mode === 'edit') {
      inputPane.hidden = false;
      previewPane.hidden = true;
      editorPanes.classList.add('grid-cols-1');
    } else if (mode === 'preview') {
      inputPane.hidden = true;
      previewPane.hidden = false;
      editorPanes.classList.add('grid-cols-1');
      renderPreviewNow();
    } else {
      inputPane.hidden = false;
      previewPane.hidden = false;
      editorPanes.classList.add('grid-cols-1', 'lg:grid-cols-2');
      renderPreviewNow();
    }
  }

  function applySidebarState(): void {
    sidebarEl.hidden = !sidebarOpen;
    btnToggleSidebar.setAttribute('aria-expanded', String(sidebarOpen));
  }

  function renderSidebarList(): void {
    const query = sidebarSearch.value.trim().toLowerCase();
    const filtered = posts.filter((item) => {
      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        item.slug.toLowerCase().includes(query) ||
        (item.title || '').toLowerCase().includes(query) ||
        (item.category || '').toLowerCase().includes(query)
      );
    });

    sidebarPostList.innerHTML = '';
    sidebarEmpty.hidden = filtered.length > 0;

    for (const item of filtered) {
      const isActive = currentPath === item.path;
      const row = document.createElement('div');
      row.className = [
        'group flex items-start justify-between gap-2 p-2.5 rounded-lg border transition-colors',
        isActive
          ? 'bg-accent-soft border-accent-border'
          : 'bg-canvas border-line hover:bg-surface hover:border-line-strong',
      ].join(' ');

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'flex-1 min-w-0 text-left';
      openBtn.addEventListener('click', () => {
        void openPost(item);
      });

      const titleRow = document.createElement('div');
      titleRow.className = 'flex items-center gap-1.5 min-w-0';

      const titleSpan = document.createElement('span');
      titleSpan.className = isActive
        ? 'text-[13px] font-semibold text-accent-ink truncate'
        : 'text-[13px] font-semibold text-ink truncate';
      titleSpan.textContent = item.title || item.slug;
      titleRow.append(titleSpan);

      if (item.draft) {
        const badge = document.createElement('span');
        badge.className =
          'shrink-0 inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold border border-[var(--callout-warning-bd)] bg-[var(--callout-warning-bg)] text-[var(--callout-warning-ink)]';
        badge.textContent = '草稿';
        titleRow.append(badge);
      }

      const subRow = document.createElement('div');
      subRow.className = 'mt-1 flex items-center gap-2 text-[11px] text-subtle font-mono truncate';
      subRow.textContent = item.pubDate ? `${item.pubDate} · ${item.name}` : item.name;

      openBtn.append(titleRow, subRow);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.title = `删除 ${item.name}`;
      delBtn.setAttribute('aria-label', `删除文章 ${item.title || item.name}`);
      delBtn.className =
        'shrink-0 p-1.5 rounded text-subtle opacity-75 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 hover:text-[var(--callout-caution-ink)] hover:bg-[var(--callout-caution-bg)] transition-all';
      delBtn.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18m-2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m-6 5v6m4-6v6"/></svg>';
      delBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        openDeleteConfirm(item);
      });

      row.append(openBtn, delBtn);
      sidebarPostList.append(row);
    }
  }

  async function enrichPostMetadata(list: SidebarPostItem[]): Promise<void> {
    if (!session || offlineMode) return;
    const token = session.token;
    const batchSize = 4;
    for (let i = 0; i < Math.min(list.length, 24); i += batchSize) {
      const slice = list.slice(i, i + batchSize);
      await Promise.allSettled(
        slice.map(async (item) => {
          const file = await getPostFile(token, editorConfig, item.path);
          const { frontmatter } = parseMarkdownDocument(file.content);
          item.title = frontmatter.title || item.slug;
          item.draft = frontmatter.draft;
          item.category = frontmatter.category;
          item.pubDate = frontmatter.pubDate;
        }),
      );
      renderSidebarList();
    }
  }

  async function refreshPostList(): Promise<void> {
    if (offlineMode) {
      posts = Array.from(offlineStore.entries()).map(([slug, doc]) => ({
        name: `${slug}.md`,
        slug,
        path: `${editorConfig.postsDir}/${slug}.md`,
        sha: 'offline',
        size: doc.body.length,
        htmlUrl: '#',
        title: doc.frontmatter.title || slug,
        draft: doc.frontmatter.draft,
        category: doc.frontmatter.category,
        pubDate: doc.frontmatter.pubDate,
      }));
      renderSidebarList();
      await applyRequestedDeepLink();
      return;
    }

    if (!session) return;
    updateStatusBadge('加载列表...');
    try {
      const loaded = await listPosts(session.token, editorConfig);
      posts = loaded.map((item) => ({ ...item }));
      renderSidebarList();
      updateStatusBadge();
      void enrichPostMetadata(posts);
      await applyRequestedDeepLink();
    } catch (err) {
      updateStatusBadge();
      const message = err instanceof Error ? err.message : '加载文章列表失败';
      toast(message);
      if (err instanceof GitHubApiError && err.status === 401) {
        logout('登录已过期，请重新登录。');
      }
    }
  }

  // Opens the article referenced by `?post=<slug>` once, after the post list is available.
  async function applyRequestedDeepLink(): Promise<void> {
    if (deepLinkApplied || !pendingRequestedSlug) return;
    deepLinkApplied = true;

    const match = findPostBySlug(posts, pendingRequestedSlug);
    pendingRequestedSlug = null;

    if (!match) {
      toast('未在文章列表中找到该文章，可能尚未保存到仓库。');
      return;
    }

    await openPost(match);
    history.replaceState({}, document.title, stripRequestedSlug(window.location.href));
  }

  async function openPost(item: SidebarPostItem): Promise<void> {
    if (isBusy) return;
    if (isDirty && !window.confirm('当前有未保存修改，确定切换到其他文章吗？')) {
      return;
    }

    const version = ++documentVersion;
    if (offlineMode) {
      const doc = offlineStore.get(item.slug);
      if (!doc) return;
      currentPath = item.path;
      currentSha = 'offline';
      currentSlug = item.slug;
      currentFrontmatter = { ...doc.frontmatter, tags: [...doc.frontmatter.tags] };
      currentBody = doc.body;
      lastSavedSlug = currentSlug;
      lastSavedSnapshot = currentSerialized();
      isDirty = false;
      syncFormFromState();
      updateStatusBadge();
      renderSidebarList();
      if (window.innerWidth < 1024) {
        sidebarOpen = false;
        applySidebarState();
      }
      return;
    }

    if (!session) return;
    updateStatusBadge('加载中...');
    try {
      const file = await getPostFile(session.token, editorConfig, item.path);
      if (version !== documentVersion) return;
      const parsed = parseMarkdownDocument(file.content);
      currentPath = file.path;
      currentSha = file.sha;
      currentSlug = file.slug;
      currentFrontmatter = parsed.frontmatter;
      currentBody = parsed.body;
      lastSavedSlug = currentSlug;
      lastSavedSnapshot = currentSerialized();
      isDirty = false;
      commitMessageInput.value = '';
      syncFormFromState();
      updateStatusBadge();
      renderSidebarList();
      if (window.innerWidth < 1024) {
        sidebarOpen = false;
        applySidebarState();
      }
    } catch (err) {
      updateStatusBadge();
      toast(err instanceof Error ? err.message : '打开文章失败');
    }
  }

  function startNewPost(): void {
    if (isDirty && !window.confirm('当前有未保存修改，确定新建一篇空白文章吗？')) {
      return;
    }
    documentVersion++;
    const today = formatDateInput();
    currentPath = null;
    currentSha = undefined;
    currentSlug = `post-${today}`;
    if (offlineMode) {
      let suffix = 2;
      while (offlineStore.has(currentSlug)) currentSlug = `post-${today}-${suffix++}`;
    }
    currentFrontmatter = createDefaultFrontmatter();
    currentBody = '## 开始写作\n\n在这里撰写正文内容。\n';
    lastSavedSnapshot = '';
    isDirty = true;
    commitMessageInput.value = '';
    commitResultBanner.hidden = true;
    syncFormFromState();
    updateStatusBadge();
    renderSidebarList();
    fmTitle.focus();
  }

  function openDeleteConfirm(item: SidebarPostItem): void {
    pendingDeleteItem = item;
    deleteTargetPath.textContent = `${item.title ? `${item.title}（${item.path}）` : item.path}`;
    document.body.classList.add('dialog-open');
    deleteDialog.showModal();
  }

  function closeDeleteConfirm(): void {
    pendingDeleteItem = null;
    if (deleteDialog.open) deleteDialog.close();
    document.body.classList.remove('dialog-open');
  }

  async function confirmDeletePost(): Promise<void> {
    if (!pendingDeleteItem || isBusy) return;
    const item = pendingDeleteItem;
    isBusy = true;
    btnConfirmDelete.disabled = true;

    try {
      if (offlineMode) {
        localStorage.setItem(OFFLINE_POST_PREFIX + item.slug, 'null');
        offlineStore.delete(item.slug);
        if (currentPath === item.path) {
          const next = Array.from(offlineStore.keys())[0];
          if (next) {
            const first = offlineStore.get(next)!;
            currentPath = `${editorConfig.postsDir}/${next}.md`;
            currentSlug = next;
            currentFrontmatter = { ...first.frontmatter, tags: [...first.frontmatter.tags] };
            currentBody = first.body;
            lastSavedSlug = currentSlug;
            lastSavedSnapshot = currentSerialized();
            isDirty = false;
            syncFormFromState();
          } else {
            startNewPost();
          }
        }
        await refreshPostList();
        toast(`已从离线试用列表移除 ${item.name}`);
        closeDeleteConfirm();
        return;
      }

      if (!session) return;
      const result = await deletePostFile(session.token, editorConfig, {
        path: item.path,
        sha: item.sha,
        message: `chore(post): delete ${item.name}`,
      });

      toast(`已删除 ${item.name}`);
      if (currentPath === item.path) {
        currentPath = null;
        currentSha = undefined;
        isDirty = false;
        startNewPost();
      }
      commitResultText.textContent = `已删除 ${item.path}（提交 ${result.commitSha.slice(0, 7)}）`;
      commitResultLink.href = result.commitUrl;
      commitActionsLink.href = `https://github.com/${editorConfig.owner}/${editorConfig.repo}/actions`;
      commitResultBanner.hidden = false;
      closeDeleteConfirm();
      await refreshPostList();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除文章失败');
    } finally {
      isBusy = false;
      btnConfirmDelete.disabled = false;
    }
  }

  async function savePost(asDraft: boolean): Promise<void> {
    if (offlineMode && asDraft && navigator.locks) {
      await navigator.locks.request(OFFLINE_POST_PREFIX, () => performSave(asDraft));
    } else {
      await performSave(asDraft);
    }
  }

  async function performSave(asDraft: boolean): Promise<void> {
    if (isBusy) return;
    const safeSlug = validateSlugUi();
    if (!safeSlug) {
      fmSlug.focus();
      toast('请先修正文章 Slug 格式');
      return;
    }

    if (!currentFrontmatter.title.trim()) {
      fmTitle.focus();
      toast('请先填写文章标题');
      return;
    }

    if (!currentFrontmatter.description.trim()) {
      currentFrontmatter.description = currentFrontmatter.title.trim();
      fmDescription.value = currentFrontmatter.description;
    }

    if (
      currentFrontmatter.updatedDate &&
      currentFrontmatter.pubDate &&
      currentFrontmatter.updatedDate < currentFrontmatter.pubDate
    ) {
      toast('更新日期不能早于发布日期');
      fmUpdatedDate.focus();
      return;
    }

    currentSlug = safeSlug;
    fmSlug.value = safeSlug;
    currentFrontmatter.draft = asDraft;
    fmDraft.checked = asDraft;

    const targetPath = `${editorConfig.postsDir}/${safeSlug}.md`;
    const serialized = serializeMarkdownDocument(currentFrontmatter, currentBody);

    if (offlineMode) {
      const key = OFFLINE_POST_PREFIX + safeSlug;
      try {
        const stored = localStorage.getItem(key);
        if (currentPath !== targetPath && (offlineStore.has(safeSlug) || (stored && stored !== 'null'))) {
          fmSlug.focus();
          toast('此 Slug 已有设备草稿，请更换 Slug 后保存。');
          return;
        }
      } catch {
        // Export still works when device storage is unavailable.
      }
      if (asDraft) {
        try {
          localStorage.setItem(key, JSON.stringify({ frontmatter: currentFrontmatter, body: currentBody }));
        } catch {
          toast('设备存储不可用，草稿保存失败。可导出 Markdown 保留内容。');
          return;
        }
      }
      offlineStore.set(safeSlug, {
        frontmatter: { ...currentFrontmatter, tags: [...currentFrontmatter.tags] },
        body: currentBody,
      });
      currentPath = targetPath;
      lastSavedSlug = safeSlug;
      lastSavedSnapshot = serialized;
      isDirty = false;
      clearAutosave();
      updatePathIndicator();
      updateStatusBadge();
      renderPreviewNow();
      await refreshPostList();

      if (!asDraft) {
        const blob = new Blob([serialized], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeSlug}.md`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast(`离线模式：已导出 ${safeSlug}.md`);
      } else {
        toast(`已保存到此设备：${safeSlug}.md`);
      }
      return;
    }

    if (!session) return;

    const isSamePath = currentPath === targetPath;
    const defaultMsg = asDraft
      ? `draft(post): save ${safeSlug}`
      : isSamePath
        ? `feat(post): update ${safeSlug}`
        : `feat(post): publish ${safeSlug}`;
    const commitMsg = commitMessageInput.value.trim() || defaultMsg;

    const version = ++documentVersion;
    isBusy = true;
    btnSaveDraft.disabled = true;
    btnPublishMain.disabled = true;
    updateStatusBadge('提交中...');

    try {
      const result = await savePostFile(session.token, editorConfig, {
        path: targetPath,
        content: serialized,
        message: commitMsg,
        sha: isSamePath ? currentSha : undefined,
      });

      if (documentVersion !== version || !root?.isConnected) return;
      currentPath = result.path;
      currentSha = result.sha;
      lastSavedSlug = safeSlug;
      lastSavedSnapshot = serialized;
      isDirty = currentSlug !== safeSlug || currentSerialized() !== serialized;
      commitMessageInput.value = '';
      if (isDirty) writeAutosave();
      else clearAutosave();
      updatePathIndicator();
      updateStatusBadge();
      renderPreviewNow();

      const shortSha = result.commitSha ? result.commitSha.slice(0, 7) : 'main';
      commitResultText.textContent = asDraft
        ? `已存为草稿：${result.path}（${shortSha}）`
        : `已发布到 ${editorConfig.branch}：${result.path}（${shortSha}）`;
      commitResultLink.href = result.commitUrl;
      commitActionsLink.href = result.actionsUrl;
      commitResultBanner.hidden = false;

      toast(asDraft ? '草稿已提交到仓库' : '文章已发布到 main 分支');
      await refreshPostList();
    } catch (err) {
      updateStatusBadge();
      const message = err instanceof Error ? err.message : '保存失败';
      toast(message);
    } finally {
      isBusy = false;
      btnSaveDraft.disabled = false;
      btnPublishMain.disabled = false;
    }
  }

  function insertTextAtCursor(
    before: string,
    after = '',
    placeholder = '',
    linePrefix = false,
  ): void {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;
    const selected = value.slice(start, end);

    let replacement = '';
    let cursorStart = start;
    let cursorEnd = end;

    if (linePrefix) {
      const target = selected || placeholder;
      const prefixed = target
        .split('\n')
        .map((line) => `${before}${line}`)
        .join('\n');
      replacement = prefixed;
      cursorStart = start;
      cursorEnd = start + prefixed.length;
    } else {
      const inner = selected || placeholder;
      replacement = `${before}${inner}${after}`;
      cursorStart = start + before.length;
      cursorEnd = cursorStart + inner.length;
    }

    textarea.focus();
    textarea.setRangeText(replacement, start, end, 'select');
    textarea.setSelectionRange(cursorStart, cursorEnd);
    currentBody = textarea.value;
    onDocumentEdited();
  }

  function handleToolbarAction(action: string): void {
    switch (action) {
      case 'h2':
        insertTextAtCursor('## ', '', '二级标题', true);
        break;
      case 'h3':
        insertTextAtCursor('### ', '', '三级标题', true);
        break;
      case 'bold':
        insertTextAtCursor('**', '**', '加粗文字');
        break;
      case 'italic':
        insertTextAtCursor('*', '*', '斜体文字');
        break;
      case 'strike':
        insertTextAtCursor('~~', '~~', '删除线文字');
        break;
      case 'inline-code':
        insertTextAtCursor('`', '`', 'code');
        break;
      case 'code-block':
        insertTextAtCursor('\n```ts\n', '\n```\n', '// 在这里输入代码');
        break;
      case 'link':
        insertTextAtCursor('[', '](https://example.com)', '链接文字');
        break;
      case 'quote':
        insertTextAtCursor('> ', '', '引用内容', true);
        break;
      case 'ul':
        insertTextAtCursor('- ', '', '列表项', true);
        break;
      case 'task':
        insertTextAtCursor('- [ ] ', '', '待办事项', true);
        break;
      case 'table':
        insertTextAtCursor(
          '\n| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 A | 内容 B | 内容 C |\n',
          '',
          '',
        );
        break;
      case 'callout-note':
        insertTextAtCursor('\n> [!NOTE]\n> ', '\n', '补充说明内容');
        break;
      case 'callout-tip':
        insertTextAtCursor('\n> [!TIP]\n> ', '\n', '实用技巧提示');
        break;
      case 'callout-warning':
        insertTextAtCursor('\n> [!WARNING]\n> ', '\n', '需要注意的事项');
        break;
      case 'math':
        insertTextAtCursor('\n$$\n', '\n$$\n', 'E = mc^2');
        break;
      case 'upload-image':
        bodyImageInput.click();
        break;
      default:
        break;
    }
  }

  async function handleImageUpload(file: File, target: 'body' | 'hero'): Promise<void> {
    if (!file.type.startsWith('image/')) {
      toast('请选择图片文件');
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    const altBase = (file.name || 'image').replace(/\.[^.]+$/, '');

    if (offlineMode) {
      const { publicPath } = buildUploadPath(editorConfig.uploadsDir, file.name || 'image.png');
      imageBlobMap.set(publicPath, blobUrl);
      if (target === 'hero') {
        currentFrontmatter.heroImage = publicPath;
        fmHeroImage.value = publicPath;
        onDocumentEdited();
      } else {
        insertTextAtCursor(`![${altBase}](${publicPath})\n`, '', '');
      }
      toast('离线模式：已在本地预览中插入图片');
      return;
    }

    if (!session) return;
    updateStatusBadge('上传图片...');
    try {
      const uploaded = await uploadImageFile(session.token, editorConfig, file);
      imageBlobMap.set(uploaded.publicPath, blobUrl);
      if (target === 'hero') {
        currentFrontmatter.heroImage = uploaded.publicPath;
        fmHeroImage.value = uploaded.publicPath;
        onDocumentEdited();
      } else {
        insertTextAtCursor(`![${altBase}](${uploaded.publicPath})\n`, '', '');
      }
      updateStatusBadge();
      toast(`图片已上传至 ${uploaded.publicPath}`);
    } catch (err) {
      URL.revokeObjectURL(blobUrl);
      updateStatusBadge();
      toast(err instanceof Error ? err.message : '图片上传失败');
    }
  }

  function enterWorkspace(activeSession: EditorSession | null, isOffline: boolean): void {
    session = activeSession;
    offlineMode = isOffline;
    authView.hidden = true;
    workspaceView.hidden = false;
    commitResultBanner.hidden = true;

    topbarUserBadge.innerHTML = '';
    if (isOffline) {
      const span = document.createElement('span');
      span.className = 'text-xs font-medium text-muted';
      span.textContent = '离线试用模式';
      topbarUserBadge.append(span);
      btnPublishMain.textContent = '导出 Markdown';
      btnSaveDraft.textContent = '保存到此设备';

      offlineStore.clear();
      for (const sample of SAMPLE_OFFLINE_POSTS) {
        offlineStore.set(sample.slug, {
          frontmatter: { ...sample.frontmatter, tags: [...sample.frontmatter.tags] },
          body: sample.body,
        });
      }

      try {
        for (const key of Object.keys(localStorage)) {
          if (!key.startsWith(OFFLINE_POST_PREFIX)) continue;
          const slug = key.slice(OFFLINE_POST_PREFIX.length);
          const content = JSON.parse(localStorage.getItem(key) ?? 'null');
          if (content === null) offlineStore.delete(slug);
          else if (content?.frontmatter && Array.isArray(content.frontmatter.tags) && typeof content.body === 'string')
            offlineStore.set(slug, content);
        }
      } catch {
        toast('无法读取部分设备草稿');
      }
      const first = offlineStore.entries().next().value;
      if (first) {
        currentPath = `${editorConfig.postsDir}/${first[0]}.md`;
        currentSha = 'offline';
        currentSlug = first[0];
        currentFrontmatter = { ...first[1].frontmatter, tags: [...first[1].frontmatter.tags] };
        currentBody = first[1].body;
        lastSavedSlug = currentSlug;
        lastSavedSnapshot = currentSerialized();
        isDirty = false;
        syncFormFromState();
      } else {
        isDirty = false;
        startNewPost();
      }
      applySidebarState();
      applyViewMode(viewMode);
      void refreshPostList();
      checkAutosaveRecovery();
      return;
    }

    if (!activeSession) return;
    btnPublishMain.textContent = `发布到 ${editorConfig.branch}`;
    btnSaveDraft.textContent = '存为草稿';

    if (activeSession.user.avatar_url) {
      const avatar = document.createElement('img');
      avatar.src = activeSession.user.avatar_url;
      avatar.alt = activeSession.user.login;
      avatar.className = 'w-5 h-5 rounded-full border border-line object-cover';
      topbarUserBadge.append(avatar);
    }
    const loginSpan = document.createElement('span');
    loginSpan.className = 'text-xs font-medium text-ink hidden sm:inline';
    loginSpan.textContent = `@${activeSession.user.login}`;
    topbarUserBadge.append(loginSpan);

    currentPath = null;
    currentSha = undefined;
    currentSlug = `post-${formatDateInput()}`;
    currentFrontmatter = createDefaultFrontmatter();
    currentBody = '## 新文章\n\n点击左侧文章列表即可打开已有文章，或直接开始创作。\n';
    lastSavedSlug = currentSlug;
    lastSavedSnapshot = currentSerialized();
    isDirty = false;
    syncFormFromState();
    applySidebarState();
    applyViewMode(viewMode);
    void refreshPostList();
    checkAutosaveRecovery();
  }

  function logout(notice?: string): void {
    documentVersion++;
    clearSession();
    session = null;
    offlineMode = false;
    posts = [];
    pendingRequestedSlug = null;
    deepLinkApplied = false;
    workspaceView.hidden = true;
    authView.hidden = false;
    commitResultBanner.hidden = true;
    autosaveBanner.hidden = true;
    if (notice) {
      showAuthError(notice);
    } else {
      clearAuthError();
      toast('已退出编辑器登录');
    }
  }

  // Event bindings — Auth screen
  btnOAuthLogin?.addEventListener('click', () => {
    clearAuthError();
    if (!isOAuthConfigured(editorConfig)) {
      showAuthError(
        '尚未配置 OAuth Worker：请先按照下方指引部署 workers/oauth 并在 src/config.ts 中填写 oauthWorkerUrl 与 clientId。在此之前，你也可以点击「离线排版试用模式」或使用 PAT 登录。',
      );
      return;
    }
    try {
      startOAuthLogin(editorConfig, { remember: authRemember.checked });
    } catch (err) {
      showAuthError(err instanceof Error ? err.message : '启动 GitHub OAuth2 登录失败');
    }
  });

  btnOfflineTrial.addEventListener('click', () => {
    clearAuthError();
    pendingRequestedSlug = null;
    enterWorkspace(null, true);
    toast('已进入离线排版试用模式');
  });

  patForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearAuthError();
    const token = patInput.value.trim();
    if (!token) {
      showAuthError('请输入 Fine-grained Personal Access Token');
      return;
    }
    btnPatLogin.disabled = true;
    btnPatLogin.textContent = '验证中...';
    try {
      const patSession = await signInWithPat(token, {
        remember: patRemember.checked,
        allowedOwner: editorConfig.owner,
      });
      patInput.value = '';
      enterWorkspace(patSession, false);
      toast(`已通过 PAT 登录：@${patSession.user.login}`);
    } catch (err) {
      showAuthError(err instanceof Error ? err.message : 'PAT 验证失败');
    } finally {
      btnPatLogin.disabled = false;
      btnPatLogin.textContent = '使用 PAT 登录';
    }
  });

  // Event bindings — Workspace topbar & banners
  btnToggleSidebar.addEventListener('click', () => {
    sidebarOpen = !sidebarOpen;
    applySidebarState();
  });

  viewModeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.viewMode as ViewMode;
      if (mode === 'edit' || mode === 'split' || mode === 'preview') {
        applyViewMode(mode);
      }
    });
  });

  btnSaveDraft.addEventListener('click', () => void savePost(true));
  btnPublishMain.addEventListener('click', () => void savePost(false));
  btnLogout.addEventListener('click', () => logout());
  btnCloseCommitBanner.addEventListener('click', () => {
    commitResultBanner.hidden = true;
  });

  btnRestoreAutosave.addEventListener('click', () => {
    if (!pendingAutosave) return;
    documentVersion++;
    currentSlug = pendingAutosave.slug;
    currentPath = pendingAutosave.originalPath;
    currentSha = pendingAutosave.sha;
    currentFrontmatter = {
      ...pendingAutosave.frontmatter,
      tags: [...(pendingAutosave.frontmatter.tags || [])],
    };
    currentBody = pendingAutosave.body;
    isDirty = true;
    autosaveBanner.hidden = true;
    pendingAutosave = null;
    syncFormFromState();
    updateStatusBadge();
    toast('已恢复本地自动保存草稿');
  });

  btnDismissAutosave.addEventListener('click', () => {
    clearAutosave();
  });

  // Sidebar controls
  btnNewPost.addEventListener('click', () => {
    if (!isBusy) startNewPost();
  });
  btnRefreshPosts.addEventListener('click', () => void refreshPostList());
  sidebarSearch.addEventListener('input', renderSidebarList);

  // Frontmatter inputs
  fmTitle.addEventListener('input', () => {
    currentFrontmatter.title = fmTitle.value;
    onDocumentEdited();
  });

  fmSlug.addEventListener('input', () => {
    currentSlug = fmSlug.value;
    validateSlugUi();
    onDocumentEdited();
  });

  fmCategory.addEventListener('input', () => {
    currentFrontmatter.category = fmCategory.value.trim() || '技术';
    onDocumentEdited();
  });

  fmPubDate.addEventListener('input', () => {
    currentFrontmatter.pubDate = fmPubDate.value;
    onDocumentEdited();
  });

  fmUpdatedDate.addEventListener('input', () => {
    currentFrontmatter.updatedDate = fmUpdatedDate.value || undefined;
    onDocumentEdited();
  });

  fmDescription.addEventListener('input', () => {
    currentFrontmatter.description = fmDescription.value;
    onDocumentEdited();
  });

  fmTagsInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      event.preventDefault();
      addTagsFromText(fmTagsInput.value);
    } else if (event.key === 'Backspace' && !fmTagsInput.value && currentFrontmatter.tags.length) {
      currentFrontmatter.tags.pop();
      renderTagChips();
      onDocumentEdited();
    }
  });

  fmTagsInput.addEventListener('blur', () => {
    if (fmTagsInput.value.trim()) {
      addTagsFromText(fmTagsInput.value);
    }
  });

  fmHeroImage.addEventListener('input', () => {
    currentFrontmatter.heroImage = fmHeroImage.value.trim() || undefined;
    onDocumentEdited();
  });

  btnUploadHero.addEventListener('click', () => heroFileInput.click());
  heroFileInput.addEventListener('change', () => {
    const file = heroFileInput.files?.[0];
    heroFileInput.value = '';
    if (file) void handleImageUpload(file, 'hero');
  });

  fmDraft.addEventListener('change', () => {
    currentFrontmatter.draft = fmDraft.checked;
    onDocumentEdited();
  });

  fmFeatured.addEventListener('change', () => {
    currentFrontmatter.featured = fmFeatured.checked;
    onDocumentEdited();
  });

  // Toolbar & editor body interactions
  toolbarButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.mdAction;
      if (action) handleToolbarAction(action);
    });
  });

  bodyImageInput.addEventListener('change', () => {
    const file = bodyImageInput.files?.[0];
    bodyImageInput.value = '';
    if (file) void handleImageUpload(file, 'body');
  });

  textarea.addEventListener('input', () => {
    currentBody = textarea.value;
    onDocumentEdited();
  });

  textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      event.preventDefault();
      insertTextAtCursor('  ', '', '');
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (!mod) return;
    const key = event.key.toLowerCase();
    if (key === 'b') {
      event.preventDefault();
      handleToolbarAction('bold');
    } else if (key === 'i') {
      event.preventDefault();
      handleToolbarAction('italic');
    } else if (key === 's') {
      event.preventDefault();
      void savePost(currentFrontmatter.draft);
    }
  });

  // Paste & drag-and-drop image upload
  textarea.addEventListener('paste', (event) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          void handleImageUpload(file, 'body');
          return;
        }
      }
    }
  });

  let dragDepth = 0;
  inputPane.addEventListener('dragenter', (event) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      dragDepth++;
      dropOverlay.hidden = false;
    }
  });
  inputPane.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
    }
  });
  inputPane.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  });
  inputPane.addEventListener('drop', (event) => {
    event.preventDefault();
    dragDepth = 0;
    dropOverlay.hidden = true;
    const file = event.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void handleImageUpload(file, 'body');
    }
  });

  // Scroll sync from editor textarea to preview pane
  let syncRaf = 0;
  textarea.addEventListener('scroll', () => {
    if (viewMode !== 'split' || syncRaf) return;
    syncRaf = window.requestAnimationFrame(() => {
      syncRaf = 0;
      const maxSrc = textarea.scrollHeight - textarea.clientHeight;
      const maxDst = previewPane.scrollHeight - previewPane.clientHeight;
      if (maxSrc > 0 && maxDst > 0) {
        const ratio = textarea.scrollTop / maxSrc;
        previewPane.scrollTop = ratio * maxDst;
      }
    });
  });

  // Delete dialog events
  btnCancelDelete.addEventListener('click', closeDeleteConfirm);
  btnConfirmDelete.addEventListener('click', () => void confirmDeletePost());
  deleteDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDeleteConfirm();
  });

  // Warn before accidental unload with unsaved changes
  const handleBeforeUnload = (event: BeforeUnloadEvent) => {
    if (isDirty && !workspaceView.hidden) writeAutosave();
    if (isDirty && !workspaceView.hidden && !offlineMode) {
      event.preventDefault();
    }
  };
  window.addEventListener('beforeunload', handleBeforeUnload);

  // Clean up window listener, timers and blob URLs on Astro View Transitions swap
  document.addEventListener(
    'astro:before-swap',
    () => {
      if (isDirty && !workspaceView.hidden) writeAutosave();
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (previewTimer !== null) window.clearTimeout(previewTimer);
      if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
      if (syncRaf) window.cancelAnimationFrame(syncRaf);
      for (const blobUrl of imageBlobMap.values()) {
        URL.revokeObjectURL(blobUrl);
      }
      imageBlobMap.clear();
      document.body.classList.remove('dialog-open');
    },
    { once: true },
  );

  // Bootstrap authentication state
  void (async () => {
    pendingRequestedSlug = readRequestedSlug(window.location.search);

    const oauthResult = await handleOAuthCallback(editorConfig);
    if (oauthResult.handled) {
      if (oauthResult.session) {
        pendingRequestedSlug = oauthResult.requestedSlug ?? pendingRequestedSlug;
        enterWorkspace(oauthResult.session, false);
        toast(`GitHub OAuth2 登录成功：@${oauthResult.session.user.login}`);
      } else if (oauthResult.error) {
        showAuthError(oauthResult.error);
      }
      return;
    }

    const stored = loadStoredSession();
    if (stored) {
      enterWorkspace(stored, false);
    }
  })();
}

// Re-initialize editor automatically when soft-navigating to /editor/ via View Transitions
if (typeof document !== 'undefined') {
  document.addEventListener('astro:page-load', () => {
    initEditorApp();
  });
}
