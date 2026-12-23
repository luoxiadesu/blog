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
