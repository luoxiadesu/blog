import { readdir, readFile, access } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve('dist');

const REQUIRED_FILES = [
  'rss.xml',
  'sitemap-index.xml',
  'robots.txt',
  'pagefind/pagefind.js',
  'favicon.svg',
  'apple-touch-icon.png',
  'og.png',
  'archive/index.html',
  'about/index.html',
  'editor/index.html',
];

// Encoded denylist for legacy / off-brand strings that must never appear in dist/ output.
const FORBIDDEN_OUTPUT_TERMS = [
  { label: 'legacy-abbr', encoded: 'cGpzaw==' },
  { label: 'legacy-game', encoded: 'UHJvamVjdCBTRUtBSQ==' },
  { label: 'legacy-char-zh', encoded: '5pmT5bGx55Ge5biM' },
  { label: 'legacy-char-en', encoded: 'bWl6dWtp' },
  { label: 'legacy-card-jp', encoded: '5pyN5L2c44KK' },
  { label: 'legacy-font', encoded: 'QWxsdXJh' },
  { label: 'legacy-prompt', encoded: '5ZGK6K+JIENvZGV4' },
  { label: 'legacy-wip', encoded: '6K+V5YGa5Lit' },
].map(({ label, encoded }) => ({
  label,
  needle: Buffer.from(encoded, 'base64').toString('utf8').toLowerCase(),
}));

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory() ? walk(join(directory, entry.name)) : join(directory, entry.name),
    ),
  );
  return nested.flat();
}

const files = await walk(root);
const htmlFiles = files.filter((file) => file.endsWith('.html'));
const textFiles = files.filter((file) => /\.(?:html|xml|txt)$/i.test(file));
const errors = [];
const checkedLinks = new Set();

if (htmlFiles.length === 0) {
  errors.push('No HTML files found in dist/');
}

for (const file of htmlFiles) {
  const rel = relative(root, file);
  const html = await readFile(file, 'utf8');

  const markupOnly = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const h1Count = (markupOnly.match(/<h1(?:\s|>)/gi) || []).length;
  if (h1Count !== 1) {
    errors.push(`${rel}: expected exactly 1 <h1>, found ${h1Count}`);
  }

  if (!html.includes('rel="canonical"')) {
    errors.push(`${rel}: missing canonical URL`);
  }
  if (!html.includes('name="description"')) {
    errors.push(`${rel}: missing description`);
  }

  const linkScanHtml = html.replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, '$1$2');
  for (const match of linkScanHtml.matchAll(/(?:href|src)="(\/(?!\/)[^"#?]*)/g)) {
    let url;
    try {
      url = decodeURIComponent(match[1]);
    } catch {
      errors.push(`${rel}: malformed local link ${match[1]}`);
      continue;
    }
    if (!url || checkedLinks.has(url)) continue;
    checkedLinks.add(url);

    const target = resolve(root, `.${url}`, url.endsWith('/') ? 'index.html' : '');
    if (relative(root, target).startsWith('..')) {
      errors.push(`${rel}: local link escapes dist root (${url})`);
      continue;
    }
    try {
      await access(target);
    } catch {
      errors.push(`${rel}: broken local link ${url}`);
    }
  }
}

const missingRequired = new Set();
for (const path of REQUIRED_FILES) {
  try {
    await access(join(root, path));
  } catch {
    missingRequired.add(path);
    errors.push(`Missing required file: ${path}`);
  }
}

if (!missingRequired.has('rss.xml')) {
  const rss = await readFile(join(root, 'rss.xml'), 'utf8');
  if (
    !rss.includes('<rss') ||
    !rss.includes('<channel>') ||
    !rss.includes('</channel>') ||
    !rss.includes('</rss>')
  ) {
    errors.push('rss.xml: invalid RSS feed structure (expected <rss> and <channel>)');
  }
}

if (!missingRequired.has('editor/index.html')) {
  const editorHtml = await readFile(join(root, 'editor/index.html'), 'utf8');
  const hasNoindex =
    /<meta\b(?=[^>]*\bname=["']robots["'])(?=[^>]*\bcontent=["'][^"']*\bnoindex\b[^"']*["'])[^>]*>/i.test(
      editorHtml,
    );
  if (!hasNoindex) {
    errors.push('editor/index.html: missing robots noindex meta tag');
  }
  if (!editorHtml.includes('data-pagefind-ignore')) {
    errors.push('editor/index.html: missing data-pagefind-ignore attribute');
  }
}

for (const file of textFiles) {
  const rel = relative(root, file);
  const content = (await readFile(file, 'utf8')).toLowerCase();
  for (const term of FORBIDDEN_OUTPUT_TERMS) {
    if (content.includes(term.needle)) {
      errors.push(`${rel}: contains forbidden legacy content (${term.label})`);
    }
  }
}

assert.equal(errors.length, 0, errors.join('\n'));
console.log(
  `Verified ${htmlFiles.length} HTML pages, ${checkedLinks.size} local links/assets, ${textFiles.length} text outputs clean, RSS, sitemap, editor isolation, and search bundle.`,
);
