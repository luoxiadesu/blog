# luoxiadesu

luoxiadesu 的个人空间，分享技术探索、思考随笔与兴趣记录。基于 Astro 7 与 Tailwind CSS v4 构建，采用「星点山脊」视觉设计。首页以蓝紫色星空和起伏的山脊为背景，文章与归档使用静态题头，部署于 GitHub Pages。

**网站地址：[blog.luoxiadesu.com](https://blog.luoxiadesu.com)**

![网站预览](public/og.png)

## 特性

- 首页山脊动效可在右下角暂停，浏览器会记住选择。启用系统减少动态效果或浏览器省流模式时默认显示静态背景。

- **现代技术栈**：Astro 7 + Tailwind CSS v4，全站静态构建，零外部字体服务依赖。
- **主题与响应式**：支持浅色、深色及跟随系统三种主题，无闪烁切换，适配桌面与移动端。
- **本地全文搜索**：集成 Pagefind，支持中英文检索与 `Ctrl / ⌘ + K` 快捷呼出。
- **多维内容浏览**：独立按年份分组的时间轴归档页（`/archive/`），以及分类与标签筛选。
- **增强阅读与排版**：支持 Callout 提示框（`NOTE` / `TIP` / `IMPORTANT` / `WARNING` / `CAUTION`）、带语言标识与一键复制的代码块、KaTeX 数学公式、文章目录、阅读进度与图片灯箱。
- **评论系统**：评论公开可读，使用 GitHub 登录后可发表，由独立的 Cloudflare Worker 存储。
- **网页 Markdown 编辑器**：内置隐藏式 `/editor/` 编辑器，通过 GitHub OAuth2 登录，支持实时分栏预览、图片上传与直接提交发布。
- **SEO 与订阅**：自动生成 RSS（`/rss.xml`）、站点地图（`/sitemap-index.xml`）与 Open Graph 分享图。

## 本地开发与校验

环境要求：**Node.js 24**（见 `.node-version`）与 npm。

```bash
npm ci
npm run dev
```

开发模式会包含草稿文章，便于实时预览。常用命令如下：

| 命令                   | 说明                                                             |
| ---------------------- | ---------------------------------------------------------------- |
| `npm run dev`          | 启动本地开发服务器（含草稿）                                     |
| `npm test`             | 运行搜索匹配、编辑器工具与 OAuth Worker 单元测试                 |
| `npm run check`        | 执行 Astro 与 TypeScript 类型检查                                |
| `npm run build`        | 执行类型检查、静态构建并生成 Pagefind 搜索索引                   |
| `npm run verify`       | 校验 `dist/` 产物（HTML 结构、本地链接、RSS、编辑器隔离等）      |
| `npm run preview`      | 本地预览 `dist/` 正式构建结果                                    |
| `npm run build:deploy` | 执行完整部署流水线：`check-deploy` → `test` → `build` → `verify` |

本地执行 `npm run build:deploy` 前，请先将 `.env.example` 复制为 `.env`（或直接传入 `SITE_URL=https://blog.luoxiadesu.com`）。

## 写作与站点配置

### 新建文章

复制 [`templates/post.md`](templates/post.md) 到 `src/content/posts/<slug>.md`，按需修改 Frontmatter 与正文：

- `draft: true` 仅在构建后的网站中隐藏文章；公开仓库中的源文件依然可被查看。
- 完成后将 `draft` 设为 `false`，推送到 `main` 分支即可自动构建发布。
- 支持扩展 Markdown 语法：
  - **提示框**：`> [!NOTE]`、`> [!TIP]`、`> [!IMPORTANT]`、`> [!WARNING]`、`> [!CAUTION]`
  - **代码块标题**：` ```ts title="src/config.ts" `
  - **数学公式**：行内 `$E = mc^2$` 与块级 `$$...$$`

### 常用文件位置

| 内容                              | 文件路径                                        |
| --------------------------------- | ----------------------------------------------- |
| 文章源文件（Markdown / MDX）      | `src/content/posts/`                            |
| 新文章模板                        | `templates/post.md`                             |
| 站点信息（含刊名 `journalTitle` 和首页简介 `tagline`）与编辑器配置 | `src/config.ts`                     |
| 友情链接列表                      | `src/data/friends.ts`                           |
| 关于页内容                        | `src/pages/about.astro`                         |
| 全站主题变量与正文排版样式        | `src/styles/global.css`、`src/styles/prose.css` |
| 首页动效和静态背景（桌面与手机版） | `public/images/ridge*.mp4`、`public/images/ridge*.webp` |
| 分享图源文件（1200×630 截图后存为 `public/og.png`） | `scripts/share-card.html`           |
| iOS 主屏幕图标（180×180） | `public/apple-touch-icon.png` |
| GitHub Pages 自定义域名           | `public/CNAME`                                  |

## 文章评论

在 `workers/comments/` 执行 `wrangler dev --port 8788` 启动本地服务，执行 `wrangler deploy` 发布。每篇文章使用独立的 SQLite Durable Object 保存留言。

首次升级时先发布博客，确认 `/comment-posts.json` 已上线，再部署评论 Worker。清单随博客构建更新，Worker 在访问评论库前校验文章，生产环境在每个运行实例中缓存清单一分钟。

读者登录使用独立的 GitHub OAuth App，回调地址为 `https://blog.luoxiadesu.com/auth/github/`。在 `workers/comments/` 使用 `wrangler secret put GITHUB_CLIENT_ID` 和 `wrangler secret put GITHUB_CLIENT_SECRET` 配置凭据。本地可将开发用 App 的这两项填入该目录的 `.dev.vars`，回调地址为 `http://127.0.0.1:4321/auth/github/`。读者会话保存在当前标签页，最多七天；GitHub 令牌只在 Worker 获取公开资料时使用。

## 启用 `/editor/` 网页编辑器

`/editor/` 不出现在顶部导航中，且带有 `noindex` 与 `data-pagefind-ignore` 标记，不会被搜索引擎或站内搜索收录。

### 1. 创建 GitHub OAuth App

前往 GitHub **Settings → Developer settings → OAuth Apps → New OAuth App**：

- **Homepage URL**：`https://blog.luoxiadesu.com`
- **Authorization callback URL**：`https://blog.luoxiadesu.com/editor/`

创建后记录 `Client ID` 并生成 `Client Secret`。

### 2. 部署 Cloudflare Worker OAuth2 代理

代理源码位于 `workers/oauth/`（详见 `workers/oauth/README.md`），用于在服务端安全换取 GitHub Token 并校验允许登录的账号白名单：

1. 检查 `workers/oauth/wrangler.toml` 中的环境变量：
   - `ALLOWED_ORIGINS`：允许调用的来源，例如 `https://blog.luoxiadesu.com`（本地调试可补充 `http://127.0.0.1:4321`）。
   - `ALLOWED_USERS`：允许登录的 GitHub 用户名白名单（逗号分隔，例如 `luoxiadesu`）。
2. 使用 Wrangler 写入密钥并部署：

```bash
cd workers/oauth
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler deploy
```

### 3. 关联站点配置

将部署得到的 Worker 地址与 GitHub OAuth App 的 `Client ID` 填入 `src/config.ts` 的 `editor` 对象：

```ts
export const editor: EditorConfig = {
  owner: 'luoxiadesu',
  repo: 'blog',
  branch: 'main',
  postsDir: 'src/content/posts',
  uploadsDir: 'public/uploads',
  oauthWorkerUrl: 'https://你的-worker-地址.workers.dev',
  clientId: '你的_GITHUB_CLIENT_ID',
};
```

提交推送后，即可直接访问 `https://blog.luoxiadesu.com/editor/` 登录写作。在部署 Worker 前，编辑器页面也提供离线排版试用与可选的本地 PAT 调试入口。

## GitHub Pages 部署与自定义域名

部署工作流位于 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)。推送到 `main` 分支或在 Actions 中手动触发时，会自动使用 Node.js 24、设置 `SITE_URL=https://blog.luoxiadesu.com`，依次执行 `npm ci`、`npm run build:deploy`，并将 `dist/` 发布到 GitHub Pages。

首次配置步骤：

1. 在仓库 **Settings → Pages → Build and deployment** 中将 Source 设为 **GitHub Actions**。
2. 将 **Custom domain** 设为 `blog.luoxiadesu.com`（与 `public/CNAME` 保持一致）。
3. 在域名服务商处添加 CNAME 记录：`blog` 指向 `luoxiadesu.github.io`。
4. 等待域名校验与 TLS 证书签发完成后，开启 **Enforce HTTPS**。

如需更换域名，请同步更新 `astro.config.mjs`、`src/config.ts`（`site.url`）、`.github/workflows/deploy.yml`（`SITE_URL`）、`.env.example`、`public/CNAME`、GitHub Pages 设置，以及 OAuth App 回调地址与 Worker 的 `ALLOWED_ORIGINS`。

## 开源字体与许可说明

本站字体全部本地打包，均以 SIL Open Font License 1.1 授权：

| 用途         | 字体                       | npm 包                                 | 许可文本                                                                               |
| ------------ | -------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------- |
| 正文与界面   | Noto Sans SC Variable      | `@fontsource-variable/noto-sans-sc`    | [`NotoSansSC-OFL.txt`](public/fonts/licenses/NotoSansSC-OFL.txt)                       |
| 标题         | Noto Serif SC Variable     | `@fontsource-variable/noto-serif-sc`   | [`NotoSerifSC-OFL.txt`](public/fonts/licenses/NotoSerifSC-OFL.txt)                     |
| 代码与数字   | JetBrains Mono Variable    | `@fontsource-variable/jetbrains-mono`  | [`JetBrainsMono-OFL.txt`](public/fonts/licenses/JetBrainsMono-OFL.txt)                 |
