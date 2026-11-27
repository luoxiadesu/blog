import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import remarkCallouts from './src/lib/markdown/remark-callouts.mjs';
import { shikiCodeMeta } from './src/lib/markdown/shiki-code-meta.mjs';

// Load local domain setting without an extra dependency.
if (existsSync('.env')) loadEnvFile('.env');

export default defineConfig({
  site: process.env.SITE_URL || 'https://blog.luoxiadesu.com',
  trailingSlash: 'always',
  integrations: [mdx(), sitemap()],
  vite: {
    plugins: [tailwindcss()],
  },
  markdown: {
    remarkPlugins: [remarkMath, remarkCallouts],
    rehypePlugins: [rehypeKatex],
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
      wrap: true,
      transformers: [shikiCodeMeta()],
    },
  },
});
