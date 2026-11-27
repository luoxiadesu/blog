import DOMPurify from 'dompurify';
import katex from 'katex';
import { Marked, type Token, type Tokens } from 'marked';

export interface MarkdownPreviewOptions {
  imageMap?: Map<string, string> | Record<string, string>;
}

const CALLOUT_PREFIX_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?=$|[ \t\r\n])/i;

const CALLOUT_DEFAULT_TITLES: Record<string, string> = {
  note: 'NOTE',
  tip: 'TIP',
  important: 'IMPORTANT',
  warning: 'WARNING',
  caution: 'CAUTION',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveMappedImage(
  href: string,
  imageMap?: Map<string, string> | Record<string, string>,
): string {
  if (!imageMap || !href) return href;
  if (imageMap instanceof Map) {
    return imageMap.get(href) ?? href;
  }
  return imageMap[href] ?? href;
}

interface MathPlaceholder {
  token: string;
  html: string;
  display: boolean;
}

function extractMathAndRender(markdown: string): {
  source: string;
  placeholders: MathPlaceholder[];
} {
  const placeholders: MathPlaceholder[] = [];
  const src = markdown.replace(/\r\n/g, '\n');
  const len = src.length;
  let out = '';
  let i = 0;

  const pushMath = (expr: string, display: boolean): string => {
    const trimmed = expr.trim();
    const rendered = katex.renderToString(trimmed, {
      displayMode: display,
      throwOnError: false,
      strict: false,
    });
    const idx = placeholders.length;
    const token = display ? `KATEXBLOCKTOKEN${idx}END` : `KATEXINLINETOKEN${idx}END`;
    placeholders.push({ token, html: rendered, display });
    return display ? `\n\n${token}\n\n` : token;
  };

  while (i < len) {
    const atLineStart = i === 0 || src[i - 1] === '\n';

    // Preserve fenced code blocks (``` or ~~~) untouched.
    if (atLineStart) {
      const fenceMatch = src.slice(i).match(/^[ \t]{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const fence = fenceMatch[1];
        const fenceChar = fence[0];
        const fenceLen = fence.length;
        const firstLineEnd = src.indexOf('\n', i);
        if (firstLineEnd === -1) {
          out += src.slice(i);
          break;
        }
        let cursor = firstLineEnd + 1;
        let closedAt = len;
        const closeRe = new RegExp(`^[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*(?:\\n|$)`);
        while (cursor < len) {
          const nextNl = src.indexOf('\n', cursor);
          const lineEnd = nextNl === -1 ? len : nextNl + 1;
          const line = src.slice(cursor, lineEnd);
          if (closeRe.test(line)) {
            closedAt = lineEnd;
            break;
          }
          cursor = lineEnd;
        }
        out += src.slice(i, closedAt);
        i = closedAt;
        continue;
      }
    }

    // Preserve inline code spans (`...`).
    if (src[i] === '`') {
      let tickCount = 0;
      while (i + tickCount < len && src[i + tickCount] === '`') tickCount++;
      const delimiter = '`'.repeat(tickCount);
      const closeIdx = src.indexOf(delimiter, i + tickCount);
      if (closeIdx !== -1) {
        out += src.slice(i, closeIdx + tickCount);
        i = closeIdx + tickCount;
        continue;
      }
    }

    // Escaped dollar sign \$
    if (src[i] === '\\' && src[i + 1] === '$') {
      out += '\\$';
      i += 2;
      continue;
    }

    // Display math: $$ ... $$
    if (src[i] === '$' && src[i + 1] === '$') {
      let searchFrom = i + 2;
      let endIdx = -1;
      while (searchFrom < len) {
        const candidate = src.indexOf('$$', searchFrom);
        if (candidate === -1) break;
        if (src[candidate - 1] !== '\\') {
          endIdx = candidate;
          break;
        }
        searchFrom = candidate + 2;
      }
      if (endIdx !== -1) {
        const expr = src.slice(i + 2, endIdx);
        if (expr.trim()) {
          out += pushMath(expr, true);
          i = endIdx + 2;
          continue;
        }
      }
    }

    // Inline math: $...$
    if (src[i] === '$' && src[i + 1] !== '$' && src[i + 1] && !/\s/.test(src[i + 1])) {
      let cursor = i + 1;
      let endIdx = -1;
      while (cursor < len) {
        const ch = src[cursor];
        if (ch === '\n' && src[cursor + 1] === '\n') break;
        if (ch === '\\') {
          cursor += 2;
          continue;
        }
        if (ch === '$') {
          if (!/\s/.test(src[cursor - 1]) && !/\d/.test(src[cursor + 1] || '')) {
            endIdx = cursor;
            break;
          }
        }
        cursor++;
      }
      if (endIdx !== -1) {
        const expr = src.slice(i + 1, endIdx);
        if (expr.trim()) {
          out += pushMath(expr, false);
          i = endIdx + 1;
          continue;
        }
      }
    }

    out += src[i];
    i++;
  }

  return { source: out, placeholders };
}

function parseCodeFenceMeta(rawLang = ''): {
  langClass: string;
  langLabel: string;
  filename: string;
} {
  const trimmed = rawLang.trim();
  const langToken = trimmed.split(/\s+/)[0] || '';
  const langLabel =
    langToken && langToken.toLowerCase() !== 'plaintext' && langToken.toLowerCase() !== 'text'
      ? langToken.toUpperCase()
      : 'TEXT';
  const titleMatch =
    trimmed.match(/title="([^"]+)"/) ||
    trimmed.match(/title='([^']+)'/) ||
    trimmed.match(/title=([^\s]+)/);
  return {
    langClass: langToken.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
    langLabel,
    filename: titleMatch?.[1] || '',
  };
}

function createConfiguredMarked(options: MarkdownPreviewOptions = {}): Marked {
  const instance = new Marked({
    gfm: true,
    breaks: false,
  });

  instance.use({
    renderer: {
      code({ text, lang }: Tokens.Code): string {
        const { langClass, langLabel, filename } = parseCodeFenceMeta(lang);
        const escapedCode = escapeHtml(text.replace(/\n$/, ''));
        const filenameHtml = filename
          ? `<span class="code-filename">${escapeHtml(filename)}</span>`
          : '';
        const codeClass = langClass ? ` class="language-${langClass}"` : '';

        return [
          '<div class="code-block">',
          '  <div class="code-block-header">',
          '    <span class="code-block-meta">',
          `      <span class="code-lang-badge">${escapeHtml(langLabel)}</span>`,
          filenameHtml ? `      ${filenameHtml}` : '',
          '    </span>',
          '  </div>',
          `  <pre data-lang="${escapeHtml(langLabel)}"><code${codeClass}>${escapedCode}</code></pre>`,
          '</div>',
        ]
          .filter(Boolean)
          .join('\n');
      },

      blockquote(token: Tokens.Blockquote): string | false {
        const firstToken = token.tokens[0];
        if (!firstToken || firstToken.type !== 'paragraph') return false;

        const firstParagraph = firstToken as Tokens.Paragraph;
        const match = firstParagraph.text.match(CALLOUT_PREFIX_RE);
        if (!match) return false;

        const type = match[1].toLowerCase();
        const afterMarker = firstParagraph.text.slice(match[0].length);
        const newlineIdx = afterMarker.indexOf('\n');

        let customTitle = '';
        let firstBodyText = '';
        if (newlineIdx === -1) {
          customTitle = afterMarker.trim();
        } else {
          customTitle = afterMarker.slice(0, newlineIdx).trim();
          firstBodyText = afterMarker.slice(newlineIdx + 1).trim();
        }

        const titleHtml = customTitle
          ? instance.parseInline(customTitle)
          : CALLOUT_DEFAULT_TITLES[type] || type.toUpperCase();

        const bodyParts: string[] = [];
        if (firstBodyText) {
          bodyParts.push(`<p>${instance.parseInline(firstBodyText)}</p>`);
        }

        const restTokens: Token[] = token.tokens.slice(1);
        if (restTokens.length > 0) {
          bodyParts.push(this.parser.parse(restTokens));
        }

        return [
          `<aside class="callout callout-${type}" data-callout="${type}">`,
          `  <p class="callout-title">${titleHtml}</p>`,
          `  <div class="callout-body">${bodyParts.join('\n')}</div>`,
          '</aside>',
        ].join('\n');
      },

      table(token: Tokens.Table): string {
        let headerCells = '';
        for (const cell of token.header) {
          headerCells += this.tablecell(cell);
        }
        const thead = `<thead>${this.tablerow({ text: headerCells })}</thead>`;

        let bodyRows = '';
        for (const row of token.rows) {
          let rowCells = '';
          for (const cell of row) {
            rowCells += this.tablecell(cell);
          }
          bodyRows += this.tablerow({ text: rowCells });
        }
        const tbody = bodyRows ? `<tbody>${bodyRows}</tbody>` : '';
        return `<div class="table-wrap"><table>${thead}${tbody}</table></div>`;
      },

      list(token: Tokens.List): string {
        const tag = token.ordered ? 'ol' : 'ul';
        const hasTasks = token.items.some((item) => item.task);
        const startAttr = token.ordered && token.start !== 1 ? ` start="${token.start}"` : '';
        const classAttr = !token.ordered && hasTasks ? ' class="contains-task-list"' : '';
        let body = '';
        for (const item of token.items) {
          body += this.listitem(item);
        }
        return `<${tag}${startAttr}${classAttr}>${body}</${tag}>`;
      },

      checkbox({ checked }: Tokens.Checkbox): string {
        return `<input type="checkbox" disabled${checked ? ' checked' : ''} /> `;
      },

      listitem(item: Tokens.ListItem): string {
        const itemBody = this.parser.parse(item.tokens);
        return item.task ? `<li class="task-list-item">${itemBody}</li>` : `<li>${itemBody}</li>`;
      },

      image({ href, title, text }: Tokens.Image): string {
        const resolvedHref = resolveMappedImage(href || '', options.imageMap);
        if (!resolvedHref) return escapeHtml(text || '');
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        return `<img src="${escapeHtml(resolvedHref)}" alt="${escapeHtml(text || '')}" loading="lazy"${titleAttr} />`;
      },

      link({ href, title, tokens }: Tokens.Link): string {
        const label = this.parser.parseInline(tokens);
        const safeHref = href || '';
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        const isExternal = /^https?:\/\//i.test(safeHref);
        const externalAttrs = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
        return `<a href="${escapeHtml(safeHref)}"${titleAttr}${externalAttrs}>${label}</a>`;
      },
    },
  });

  return instance;
}

export const PREVIEW_PURIFY_CONFIG = {
  USE_PROFILES: { html: true, mathMl: true, svg: true },
  ADD_TAGS: ['input', 'aside', 'annotation', 'semantics'],
  ADD_ATTR: [
    'class',
    'style',
    'data-callout',
    'data-lang',
    'target',
    'rel',
    'type',
    'checked',
    'disabled',
    'aria-hidden',
    'encoding',
    'xmlns',
    'loading',
  ],
  ADD_URI_SAFE_ATTR: ['type', 'target', 'rel', 'loading', 'encoding'],
  ALLOWED_URI_REGEXP:
    /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
};

export function renderMarkdownPreview(
  markdown: string,
  options: MarkdownPreviewOptions = {},
): string {
  const trimmed = String(markdown ?? '');
  if (!trimmed.trim()) {
    return '<p class="text-subtle">开始输入 Markdown 正文，右侧将实时同步 V1 Sky Editorial 排版效果……</p>';
  }

  const { source, placeholders } = extractMathAndRender(trimmed);
  const markedInstance = createConfiguredMarked(options);
  let html = String(markedInstance.parse(source));

  for (const item of placeholders) {
    if (item.display) {
      html = html.replace(`<p>${item.token}</p>`, () => item.html);
    }
    html = html.replace(item.token, () => item.html);
  }

  if (typeof window !== 'undefined' && typeof DOMPurify?.sanitize === 'function') {
    return DOMPurify.sanitize(html, PREVIEW_PURIFY_CONFIG);
  }
  return html;
}
