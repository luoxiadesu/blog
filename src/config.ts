export interface SiteConfig {
  name: string;
  timeZone: string;
  title: string;
  description: string;
  url: string;
  github: string;
  bilibili: string;
  email: string;
  qq: string;
}

export interface GiscusConfig {
  repo: string;
  repoId: string;
  category: string;
  categoryId: string;
  mapping: string;
  lang: string;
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
  timeZone: 'Asia/Tokyo',
  title: 'luoxiadesu',
  description: 'luoxiadesu的个人空间，分享技术探索、思考随笔与兴趣记录。',
  url: 'https://blog.luoxiadesu.com',
  github: 'https://github.com/luoxiadesu',
  bilibili: 'https://space.bilibili.com/516852535',
  email: 'luoxia7517@gmail.com',
  qq: '27198599',
};

export const giscus: GiscusConfig = {
  repo: 'luoxiadesu/blog',
  repoId: '',
  category: 'Announcements',
  categoryId: '',
  mapping: 'pathname',
  lang: 'zh-CN',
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
