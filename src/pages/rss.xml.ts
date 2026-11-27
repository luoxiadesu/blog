import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getPosts, postUrl } from '../lib/content';
import { site } from '../config';
export async function GET(context: APIContext) {
  return rss({
    title: `${site.name} 的文章`,
    description: site.description,
    site: context.site!,
    items: (await getPosts()).map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate,
      categories: [post.data.category, ...post.data.tags],
      link: postUrl(post.id),
    })),
    customData: '<language>zh-CN</language>',
  });
}
