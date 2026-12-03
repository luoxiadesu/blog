import rss from '@astrojs/rss';
import { render } from 'astro:content';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import sanitizeHtml from 'sanitize-html';
import type { APIContext } from 'astro';
import { getPosts, postUrl } from '../lib/content';
import { site } from '../config';
export async function GET(context: APIContext) {
  const container = await AstroContainer.create();
  const base = context.site ?? new URL(site.url);
  const posts = (await getPosts()).filter((post) => !post.data.draft);
  const items = await Promise.all(posts.map(async (post) => {
    const link = new URL(postUrl(post.id), base);
    const { Content } = await render(post);
    const html = await container.renderToString(Content, { request: new Request(link) });
    const content = sanitizeHtml(html, {
      allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img'],
      transformTags: {
        '*': (tagName, attribs) => {
          const key = tagName === 'img' ? 'src' : tagName === 'a' ? 'href' : undefined;
          if (key && attribs[key]) {
            try { attribs[key] = new URL(attribs[key], link).href; }
            catch { delete attribs[key]; }
          }
          return { tagName, attribs };
        },
      },
    });
    return {
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate,
      categories: [...new Set([post.data.category, ...post.data.tags])],
      link: link.href,
      commentsUrl: new URL('#comments', link).href,
      content,
    };
  }));
  return rss({
    title: `${site.name} 的文章`,
    description: site.description,
    site: base,
    items,
    customData: '<language>zh-CN</language>',
  });
}
