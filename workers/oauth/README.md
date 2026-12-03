# GitHub OAuth2 Cloudflare Worker 代理

本 Worker 为博客隐藏在线编辑器（`/editor/`）提供零运行时依赖、生产加固的 GitHub OAuth2 令牌交换服务。

## 为什么需要这个 Worker？

GitHub Pages 是纯静态站点，而 GitHub OAuth2 的 `client_secret` **绝对不能**暴露在浏览器前端代码中。本 Worker 部署在 Cloudflare Workers 免费额度上，仅做三件事：

1. 校验请求 `Origin` 是否在白名单 `ALLOWED_ORIGINS` 中（严格 CORS，禁止 `*`）。
2. 使用保存在 Cloudflare Secret 中的 `GITHUB_CLIENT_ID` 和 `GITHUB_CLIENT_SECRET` 向 GitHub 换取 `access_token`。
3. 调用 `https://api.github.com/user` 校验当前登录账号是否在 `ALLOWED_USERS` 白名单中（默认仅 `luoxiadesu`），未授权账号直接返回 `403` 且绝不返回令牌。

## 两分钟部署步骤

### 1. 创建 GitHub OAuth App

前往 [GitHub Developer Settings → OAuth Apps](https://github.com/settings/developers) 点击 **New OAuth App**：

- **Application name**：`luoxiadesu Blog Editor`
- **Homepage URL**：`https://blog.luoxiadesu.com`
- **Authorization callback URL**：`https://blog.luoxiadesu.com/editor/`

创建后记录 `Client ID`，并生成一个新的 `Client Secret`。

### 2. 部署到 Cloudflare Workers

```bash
cd workers/oauth
npm install
npx wrangler login

# 写入机密变量（不会提交到 Git）
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET

# 部署上线
npm run deploy
```

部署完成后会得到一个类似 `https://luoxiadesu-blog-oauth.<your-subdomain>.workers.dev` 的地址。可以访问 `/health` 验证：

```bash
curl https://luoxiadesu-blog-oauth.<your-subdomain>.workers.dev/health
# 期望输出：{"ok":true}
```

### 3. 在博客配置中启用

打开仓库根目录的 `src/config.ts`，填写 `editor` 中的两项（均为公开信息，不含任何 Secret）：

```ts
export const editor: EditorConfig = {
  owner: 'luoxiadesu',
  repo: 'blog',
  branch: 'main',
  postsDir: 'src/content/posts',
  uploadsDir: 'public/uploads',
  oauthWorkerUrl: 'https://luoxiadesu-blog-oauth.<your-subdomain>.workers.dev',
  clientId: '你的_GITHUB_CLIENT_ID',
};
```

提交推送后，访问 `https://blog.luoxiadesu.com/editor/` 即可一键使用 GitHub OAuth2 登录并在线写作。

## 本地联调

如果需要在本地 `http://127.0.0.1:4321/editor/` 联调 OAuth2：

1. 建议单独创建一个本地开发用的 GitHub OAuth App，将回调地址设为 `http://127.0.0.1:4321/editor/`。
2. 在仓库根目录的 `.env.local` 中设置 `PUBLIC_DEV_GITHUB_CLIENT_ID`。在 `workers/oauth/.dev.vars.dev` 中设置同一个 `GITHUB_CLIENT_ID` 和对应的 `GITHUB_CLIENT_SECRET`。两个文件均被 Git 忽略。
3. 在 `workers/oauth/` 中运行 `npm install` 和 `npm run dev -- --ip 127.0.0.1 --port 8787`。在仓库根目录运行 `npm run dev -- --host 127.0.0.1 --port 4321`，访问 `http://127.0.0.1:4321/editor/`。前端开发构建向本地 Worker 交换令牌。

## 接口说明

| 路径 | 方法 | 说明 |
| --- | --- | --- |
| `/health` | `GET` | 健康检查，返回 `{"ok":true}` |
| `/api/token` | `POST` | 接收 `{"code","redirect_uri"}`，校验 Origin 与 GitHub 用户白名单后返回令牌及基础用户信息 |
| `*` | `OPTIONS` | 严格 CORS 预检，仅放行 `ALLOWED_ORIGINS` 中的来源 |
