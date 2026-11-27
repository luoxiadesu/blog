import { getCollection, type CollectionEntry } from 'astro:content';
import { site } from '../config';

export type Post = CollectionEntry<'posts'>;

export interface TaxonomyItem {
  name: string;
  count: number;
  url: string;
}

export interface YearGroup {
  year: string;
  posts: Post[];
}

export async function getPosts(): Promise<Post[]> {
  return (
    await getCollection(
      'posts',
      ({ data }) => (import.meta.env.DEV || !data.draft) && data.pubDate <= new Date(),
    )
  ).sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

const dateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: site.timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const yearFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: site.timeZone,
  year: 'numeric',
});

const monthDayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: site.timeZone,
  month: '2-digit',
  day: '2-digit',
});

export const formatDate = (date: Date): string => dateFormat.format(date);

export const formatMonthDay = (date: Date): string => monthDayFormat.format(date);

export const postUrl = (id: string): string =>
  `/blog/${id.split('/').map(encodeURIComponent).join('/')}/`;

export const categoryUrl = (name: string): string => `/blog/category/${encodeURIComponent(name)}/`;

export const tagUrl = (name: string): string => `/blog/tag/${encodeURIComponent(name)}/`;

export function getCategories(posts: Post[]): TaxonomyItem[] {
  const counts = new Map<string, number>();
  for (const post of posts) {
    const cat = post.data.category;
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count, url: categoryUrl(name) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

export function getTags(posts: Post[]): TaxonomyItem[] {
  const counts = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.data.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count, url: tagUrl(name) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

export function groupPostsByYear(posts: Post[]): YearGroup[] {
  const groups = new Map<string, Post[]>();
  for (const post of posts) {
    const year = yearFormat.format(post.data.pubDate);
    const list = groups.get(year);
    if (list) list.push(post);
    else groups.set(year, [post]);
  }
  return [...groups.entries()]
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([year, items]) => ({ year, posts: items }));
}

function extractPlainText(input: Post | string): string {
  const raw = typeof input === 'string' ? input : input.body || '';
  return raw
    .replace(/^[ \t]*(`{3,})[^`\n]*\r?\n[\s\S]*?^[ \t]*\1`*[ \t]*$/gm, ' ')
    .replace(/^[ \t]*(~{3,})[^\n]*\r?\n[\s\S]*?^[ \t]*\1~*[ \t]*$/gm, ' ')
    .replace(/(`+)[^\n]*?\1/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .trim();
}

export function wordCount(post: Post | string): number {
  const text = extractPlainText(post);
  if (!text) return 0;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latin = (text.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9_]+/g) ?? []).length;
  return cjk + latin;
}

export function readMinutes(post: Post | string): number {
  const text = extractPlainText(post);
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latin = (text.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9_]+/g) ?? []).length;
  return Math.max(1, Math.ceil(cjk / 320 + latin / 200));
}
