import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseMarkdownDocument,
  sanitizeSlug,
  serializeMarkdownDocument,
} from '../src/lib/editor/frontmatter.ts';
import {
  base64ToBytes,
  buildUploadPath,
  bytesToBase64,
  decodeBase64Utf8,
  encodeBase64Utf8,
  GitHubApiError,
  savePostFile,
} from '../src/lib/editor/github.ts';
import {
  PREVIEW_PURIFY_CONFIG,
  renderMarkdownPreview,
} from '../src/lib/editor/markdown-preview.ts';
import {
  findPostBySlug,
  readRequestedSlug,
  stripRequestedSlug,
} from '../src/lib/editor/deeplink.ts';

test('frontmatter serialize and parse round-trip preserves Chinese, colons, quotes, tags and flags', () => {
  const originalFrontmatter = {
    title: 'Astro 7 重构笔记：从 "晴空网格" 到 \'OAuth2\' 编辑器',
    description: '记录博客重构过程：包含冒号:、引号"test"、以及 #井号 字符',
    pubDate: '2026-11-28',
    updatedDate: '2026-11-29',
    heroImage: '/uploads/2026/11/cover.png',
    category: '技术',
    tags: ['Astro', 'Tailwind CSS', 'UI: V1', '随笔'],
    draft: true,
    featured: true,
  };
  const originalBody = '## 正文标题\n\n第一段包含中文、English 与公式 $E = mc^2$。\n';

  const serialized = serializeMarkdownDocument(originalFrontmatter, originalBody);
  const parsed = parseMarkdownDocument(serialized);

  assert.deepEqual(parsed.frontmatter, originalFrontmatter);
  assert.equal(parsed.body.trim(), originalBody.trim());
});

test('frontmatter parses block YAML tag arrays, comments, and CRLF line endings', () => {
  const raw = [
    '---',
    'title: "博客重构启程：第一篇"',
    'description: >',
    '  多行折叠摘要，',
    '  第二行内容',
    'pubDate: 2026-11-20T08:00:00Z',
    'category: 随笔 # 行尾注释',
    'tags:',
    '  - Astro',
    '  - "设计与排版: V1"',
    'draft: false',
    '---',
    '',
    '正文第一行',
  ].join('\r\n');

  const { frontmatter, body } = parseMarkdownDocument(raw);
  assert.equal(frontmatter.title, '博客重构启程：第一篇');
  assert.equal(frontmatter.description, '多行折叠摘要， 第二行内容');
  assert.equal(frontmatter.pubDate, '2026-11-20');
  assert.equal(frontmatter.category, '随笔');
  assert.deepEqual(frontmatter.tags, ['Astro', '设计与排版: V1']);
  assert.equal(frontmatter.draft, false);
  assert.equal(body, '正文第一行');
});

test('sanitizeSlug normalizes valid slugs and rejects path traversal or slashes', () => {
  assert.equal(sanitizeSlug('Hello_World 2026!.md'), 'hello-world-2026');
  assert.equal(sanitizeSlug('astro-v7-guide.mdx'), 'astro-v7-guide');
  assert.equal(sanitizeSlug('晴空-Notes'), '晴空-notes');

  assert.throws(() => sanitizeSlug('../secret'), /路径分隔符|上级目录/);
  assert.throws(() => sanitizeSlug('foo/bar'), /路径分隔符|上级目录/);
  assert.throws(() => sanitizeSlug('foo\\bar'), /路径分隔符|上级目录/);
  assert.throws(() => sanitizeSlug('..'), /路径分隔符|上级目录/);
  assert.throws(() => sanitizeSlug('.hidden'), /路径分隔符|上级目录/);
  assert.throws(() => sanitizeSlug('   '), /不能为空/);
});

test('UTF-8 base64 encode/decode handles Chinese, emoji, and GitHub line-wrapped base64', () => {
  const sample = '晴空网格 Sky Editorial 🚀✨\n第二行：你好，世界！\n数学符号 ∑∫π';
  const encoded = encodeBase64Utf8(sample);
  assert.equal(decodeBase64Utf8(encoded), sample);

  // GitHub Contents API wraps base64 lines with \n every 60 characters.
  const wrapped = encoded.match(/.{1,60}/g)?.join('\n') || encoded;
  assert.equal(decodeBase64Utf8(wrapped), sample);
});

test('bytesToBase64 and base64ToBytes handle binary buffers larger than 64KB without stack overflow', () => {
  const size = 96 * 1024;
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    bytes[i] = i % 256;
  }
  const encoded = bytesToBase64(bytes);
  const decoded = base64ToBytes(encoded);
  assert.equal(decoded.length, size);
  assert.equal(decoded[0], 0);
  assert.equal(decoded[12345], 12345 % 256);
  assert.equal(decoded[size - 1], (size - 1) % 256);
});

test('buildUploadPath creates safe YYYY/MM repo and public paths', () => {
  const fixedDate = new Date(2026, 10, 28, 12, 0, 0); // 2026-11-28
  const result = buildUploadPath('public/uploads', '../../My Screenshot (1).PNG', fixedDate);
  assert.match(result.repoPath, /^public\/uploads\/2026\/11\/\d+-my-screenshot-1\.png$/);
  assert.match(result.publicPath, /^\/uploads\/2026\/11\/\d+-my-screenshot-1\.png$/);
  assert.equal(result.repoPath.includes('..'), false);
});

test('savePostFile reports clear HTTP 409 conflict error when SHA is stale', async () => {
  const mockFetch = async () =>
    new Response(JSON.stringify({ message: 'sha does not match' }), {
      status: 409,
      headers: { 'Content-Type': 'application/json' },
    });

  await assert.rejects(
    () =>
      savePostFile(
        'test-token',
        { owner: 'luoxiadesu', repo: 'blog', branch: 'main' },
        {
          path: 'src/content/posts/demo.md',
          content: '# Demo',
          message: 'update demo',
          sha: 'stale-sha',
        },
        mockFetch,
      ),
    (err) => {
      assert(err instanceof GitHubApiError);
      assert.equal(err.status, 409);
      assert.match(err.message, /409|冲突/);
      return true;
    },
  );
});

test('renderMarkdownPreview renders Callouts, KaTeX math, code blocks, task lists, and local blob images', () => {
  const md = [
    '## 排版测试',
    '',
    '> [!TIP] 提示标题',
    '> 行内公式 $E = mc^2$',
    '',
    '$$',
    '\\int_0^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}',
    '$$',
    '',
    '```ts title="src/config.ts"',
    'const sample = "$5 + $10";',
    '```',
    '',
    '![本地图](/uploads/2026/11/demo.png)',
    '',
    '- [x] 已完成',
    '- [ ] 待办项',
  ].join('\n');

  const html = renderMarkdownPreview(md, {
    imageMap: { '/uploads/2026/11/demo.png': 'blob:https://blog.luoxiadesu.com/temp-img' },
  });

  assert.equal(html.includes('class="callout callout-tip"'), true);
  assert.equal(html.includes('class="callout-title"'), true);
  assert.equal(html.includes('class="katex"'), true);
  assert.equal(html.includes('class="katex-display"'), true);
  assert.equal(html.includes('class="code-block"'), true);
  assert.equal(html.includes('src/config.ts'), true);
  assert.equal(html.includes('&quot;$5 + $10&quot;'), true);
  assert.equal(html.includes('src="blob:https://blog.luoxiadesu.com/temp-img"'), true);
  assert.equal(html.includes('contains-task-list'), true);
  assert.equal(html.includes('task-list-item'), true);

  // Verify exactly one input[type="checkbox"] per task list item (no duplicates from marked v18).
  const taskItems = html.match(/<li class="task-list-item">[\s\S]*?<\/li>/g) || [];
  assert.equal(taskItems.length, 2);
  for (const itemHtml of taskItems) {
    const inputs = itemHtml.match(/<input\b[^>]*>/g) || [];
    assert.equal(inputs.length, 1, `Expected 1 input per task item, got: ${itemHtml}`);
    assert.match(inputs[0], /type="checkbox"/);
    assert.match(inputs[0], /disabled/);
  }
  assert.match(taskItems[0], /checked/);
  assert.doesNotMatch(taskItems[1], /checked/);

  // Verify DOMPurify config preserves checkbox type, blob URLs, and safe attributes while blocking javascript:.
  assert.equal(PREVIEW_PURIFY_CONFIG.ADD_URI_SAFE_ATTR.includes('type'), true);
  assert.equal(PREVIEW_PURIFY_CONFIG.ALLOWED_URI_REGEXP.test('checkbox'), true);
  assert.equal(PREVIEW_PURIFY_CONFIG.ALLOWED_URI_REGEXP.test('_blank'), true);
  assert.equal(
    PREVIEW_PURIFY_CONFIG.ALLOWED_URI_REGEXP.test('blob:https://blog.luoxiadesu.com/abc'),
    true,
  );
  assert.equal(PREVIEW_PURIFY_CONFIG.ALLOWED_URI_REGEXP.test('javascript:alert(1)'), false);
});

test('readRequestedSlug extracts and trims ?post= including .md suffix input', () => {
  assert.equal(readRequestedSlug('?post=hello-redesign'), 'hello-redesign');
  assert.equal(readRequestedSlug('?post=%E6%99%B4%E7%A9%BA'), '晴空');
  assert.equal(readRequestedSlug('?post=  hello-redesign  '), 'hello-redesign');
  assert.equal(readRequestedSlug('?foo=1&post=demo&bar=2'), 'demo');
  assert.equal(readRequestedSlug(''), null);
  assert.equal(readRequestedSlug('?post='), null);
  assert.equal(readRequestedSlug('?post=%20%20'), null);
  assert.equal(readRequestedSlug(null), null);
});

test('findPostBySlug matches bare slug, .md/.mdx suffix, and is case-insensitive', () => {
  const posts = [{ slug: 'hello-redesign' }, { slug: 'astro-v7-guide' }];
  assert.equal(findPostBySlug(posts, 'hello-redesign')?.slug, 'hello-redesign');
  assert.equal(findPostBySlug(posts, 'hello-redesign.md')?.slug, 'hello-redesign');
  assert.equal(findPostBySlug(posts, 'ASTRO-V7-GUIDE')?.slug, 'astro-v7-guide');
  assert.equal(findPostBySlug(posts, 'astro-v7-guide.mdx')?.slug, 'astro-v7-guide');
  assert.equal(findPostBySlug(posts, 'missing'), null);
  assert.equal(findPostBySlug(posts, ''), null);
});

test('stripRequestedSlug removes ?post= while preserving other params and hash', () => {
  assert.equal(
    stripRequestedSlug('https://blog.luoxiadesu.com/editor/?post=hello#top'),
    '/editor/#top',
  );
  assert.equal(
    stripRequestedSlug('https://blog.luoxiadesu.com/editor/?post=demo&tab=preview'),
    '/editor/?tab=preview',
  );
  assert.equal(stripRequestedSlug('https://blog.luoxiadesu.com/editor/'), '/editor/');
  assert.equal(stripRequestedSlug('/editor/?post=x'), '/editor/');
});
