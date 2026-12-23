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
| `npm test`             | 运行搜索匹配与评论系统单元测试                                   |
| `npm run check`        | 执行 Astro 与 TypeScript 类型检查                                |
| `npm run build`        | 执行类型检查、静态构建并生成 Pagefind 搜索索引                   |
| `npm run verify`       | 校验 `dist/` 产物（HTML 结构、本地链接、RSS 等）                 |
| `npm run preview`      | 本地预览 `dist/` 正式构建结果                                    |
| `npm run build:deploy` | 检查部署配置、运行测试、构建并校验产物                            |

本地执行 `npm run build:deploy` 前，请先将 `.env.example` 复制为 `.env`（或直接传入 `SITE_URL=https://blog.luoxiadesu.com`）。

## 写作与站点配置

### 新建文章

1. 将 [`templates/post.md`](templates/post.md) 复制为 `src/content/posts/<slug>.md` 或 `src/content/posts/<slug>.mdx`。例如，`first-post.md` 对应的网址路径是 `/blog/first-post/`。
2. 填写文件开头的标题、摘要、发布日期和分类，保留 `draft: true`，运行 `npm run dev` 预览。开发和正式构建都会跳过 `pubDate` 晚于当前时间的文章。
3. 写好正文后，将 `draft` 改为 `false`，提交更改并推送到 `main` 分支。GitHub Actions 会自动构建并发布网站。

草稿不会出现在正式站点上。推送到公开仓库的草稿源文件仍然公开可见。

模板包含提示框、带标题的代码块和 KaTeX 数学公式的写法示例。

### 常用文件位置

| 内容                              | 文件路径                                        |
| --------------------------------- | ----------------------------------------------- |
| 文章源文件（Markdown / MDX）      | `src/content/posts/`                            |
| 新文章模板                        | `templates/post.md`                             |
| 站点信息（含刊名 `journalTitle` 和首页简介 `tagline`） | `src/config.ts`                     |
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

## GitHub Pages 部署与自定义域名

部署工作流位于 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)。推送到 `main` 分支或在 Actions 中手动触发时，会自动使用 Node.js 24、设置 `SITE_URL=https://blog.luoxiadesu.com`，依次执行 `npm ci`、`npm run build:deploy`，并将 `dist/` 发布到 GitHub Pages。

首次配置步骤：

1. 在仓库 **Settings → Pages → Build and deployment** 中将 Source 设为 **GitHub Actions**。
2. 将 **Custom domain** 设为 `blog.luoxiadesu.com`（与 `public/CNAME` 保持一致）。
3. 在域名服务商处添加 CNAME 记录：`blog` 指向 `luoxiadesu.github.io`。
4. 等待域名校验与 TLS 证书签发完成后，开启 **Enforce HTTPS**。

如需更换域名，请同步更新 `astro.config.mjs`、`src/config.ts`（`site.url`）、`.github/workflows/deploy.yml`（`SITE_URL`）、`.env.example`、`public/CNAME`、GitHub Pages 设置。读者登录和评论还需要更新 GitHub OAuth App 的回调地址、`workers/comments/index.mjs` 中允许的来源和 `workers/comments/posts.mjs` 中的文章清单地址，并重新部署评论 Worker。

## 开源字体与许可说明

本站字体全部本地打包，均以 SIL Open Font License 1.1 授权：

| 用途         | 字体                       | npm 包                                 | 许可文本                                                                               |
| ------------ | -------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------- |
| 正文与界面   | Noto Sans SC Variable      | `@fontsource-variable/noto-sans-sc`    | [`NotoSansSC-OFL.txt`](public/fonts/licenses/NotoSansSC-OFL.txt)                       |
| 标题         | Noto Serif SC Variable     | `@fontsource-variable/noto-serif-sc`   | [`NotoSerifSC-OFL.txt`](public/fonts/licenses/NotoSerifSC-OFL.txt)                     |
| 代码与数字   | JetBrains Mono Variable    | `@fontsource-variable/jetbrains-mono`  | [`JetBrainsMono-OFL.txt`](public/fonts/licenses/JetBrainsMono-OFL.txt)                 |
