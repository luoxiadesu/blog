export interface FriendLink {
  name: string;
  url: string;
  description?: string;
}

// 在下面的方括号里添加友链，每个网站用一组 { }，组与组之间用逗号分隔。
// 网址需要以 https:// 或 http:// 开头；description 是可选的网站简介。
export const friends: FriendLink[] = [
  // {
  //   name: '朋友的网站',
  //   url: 'https://example.com',
  //   description: '一句网站介绍',
  // },
];
