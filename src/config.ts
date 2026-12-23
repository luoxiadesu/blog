export interface SiteConfig {
  name: string;
  timeZone: string;
  title: string;
  journalTitle: string;
  /** 首页简介 */
  tagline: string;
  description: string;
  url: string;
  github: string;
  bilibili: string;
  email: string;
  qq: string;
}

export interface EditorConfig {
  owner: string;
  repo: string;
  branch: string;
  postsDir: string;
  uploadsDir: string;
  oauthWorkerUrl: string;
  clientId: string;
}

export const site: SiteConfig = {
  name: 'luoxiadesu',
  journalTitle: '雪见手记',
  timeZone: 'Asia/Tokyo',
  title: 'luoxiadesu',
  tagline: '分享技术探索、思考随笔与兴趣记录。',
  description: 'luoxiadesu的个人空间，分享技术探索、思考随笔与兴趣记录。',
  url: 'https://blog.luoxiadesu.com',
  github: 'https://github.com/luoxiadesu',
  bilibili: 'https://space.bilibili.com/516852535',
  email: 'luoxia7517@gmail.com',
  qq: '27198599',
};

export const editor: EditorConfig = {
  owner: 'luoxiadesu',
  repo: 'blog',
  branch: 'main',
  postsDir: 'src/content/posts',
  uploadsDir: 'public/uploads',
  oauthWorkerUrl: import.meta.env?.DEV
    ? 'http://127.0.0.1:8787'
    : 'https://luoxiadesu-blog-oauth.luoxia7517.workers.dev',
  clientId: import.meta.env?.DEV
    ? (import.meta.env.PUBLIC_DEV_GITHUB_CLIENT_ID ?? '')
    : 'Ov23liLytWQ0dJtDPLQJ',
};
