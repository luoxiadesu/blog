export interface PostFrontmatter {
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  heroImage?: string;
  category: string;
  tags: string[];
  draft: boolean;
  featured?: boolean;
}

export interface ParsedMarkdownDocument {
  frontmatter: PostFrontmatter;
  body: string;
}

const DATE_ONLY_RE = /^(\d{4}-\d{2}-\d{2})(?:T.*)?$/;
const YAML_PLAIN_UNSAFE_RE =
  /^[\s-?:,[\]{}#&*!|>'"%@`]|[\s]$|:\s|\s#|["'\r\n\t\\]|^(?:true|false|yes|no|on|off|null|~|[+-]?(?:\d+\.?\d*|\.\d+))$/i;

export function formatDateInput(date: Date | string = new Date()): string {
  if (typeof date === 'string') {
    const trimmed = date.trim();
    const dateMatch = trimmed.match(DATE_ONLY_RE);
    if (dateMatch?.[1]) return dateMatch[1];
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return formatDateInput(parsed);
    }
    return trimmed;
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createDefaultFrontmatter(now: Date = new Date()): PostFrontmatter {
  return {
    title: '',
    description: '',
    pubDate: formatDateInput(now),
    category: '技术',
    tags: [],
    draft: false,
    featured: false,
  };
}

export function sanitizeSlug(input: string): string {
  const raw = String(input ?? '').trim();
  if (!raw) {
    throw new Error('文章 Slug 不能为空');
  }
  if (/[\0/\\]/.test(raw) || raw.includes('..') || raw.startsWith('.')) {
    throw new Error('文章 Slug 不能包含路径分隔符（/、\\）或上级目录（..）');
  }

  const withoutExt = raw.replace(/\.(?:md|mdx)$/i, '');
  if (withoutExt.includes('..') || withoutExt.startsWith('.')) {
    throw new Error('文章 Slug 不能包含非法点号序列');
  }

  const cleaned = withoutExt
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-')
    .replace(/_+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!cleaned || cleaned.includes('..')) {
    throw new Error('文章 Slug 仅支持字母、数字、中文与连字符，且不能为空');
  }
  if (cleaned.length > 120) {
    return cleaned.slice(0, 120).replace(/-+$/g, '');
  }
  return cleaned;
}

function stripInlineComment(value: string): string {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (inDouble) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && value[i + 1] === "'") {
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (ch === '"') {
      inDouble = true;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === '#' && (i === 0 || /\s/.test(value[i - 1]))) {
      return value.slice(0, i).trim();
    }
  }
  return value.trim();
}

function parseYamlScalar(rawValue: string): string {
  const trimmed = stripInlineComment(rawValue);
  if (!trimmed) return '';

  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch {
      return trimmed
        .slice(1, -1)
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
    }
  }

  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }

  return trimmed;
}

function parseInlineYamlArray(rawValue: string): string[] {
  const trimmed = stripInlineComment(rawValue);
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    return trimmed ? [parseYamlScalar(trimmed)] : [];
  }
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];

  const items: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (inDouble) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inSingle) {
      current += ch;
      if (ch === "'" && inner[i + 1] === "'") {
        current += inner[++i];
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      current += ch;
    } else if (ch === "'") {
      inSingle = true;
      current += ch;
    } else if (ch === ',') {
      const parsed = parseYamlScalar(current);
      if (parsed) items.push(parsed);
      current = '';
    } else {
      current += ch;
    }
  }
  const last = parseYamlScalar(current);
  if (last) items.push(last);
  return items;
}

function parseYamlBoolean(value: string, fallback = false): boolean {
  const normalized = parseYamlScalar(value).toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return fallback;
}

function parseFrontmatterBlock(yamlText: string): Partial<PostFrontmatter> {
  const lines = yamlText.split('\n');
  const data: Record<string, string | string[]> = {};

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) {
      i++;
      continue;
    }

    const keyMatch = line.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:(.*)$/);
    if (!keyMatch) {
      i++;
      continue;
    }

    const key = keyMatch[1];
    const rest = keyMatch[2].trim();

    if (rest === '|' || rest === '|-' || rest === '>' || rest === '>-') {
      const folded = rest.startsWith('>');
      const blockLines: string[] = [];
      let baseIndent: number | null = null;
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          blockLines.push('');
          i++;
          continue;
        }
        const indentMatch = nextLine.match(/^(\s+)/);
        if (!indentMatch) break;
        const indentLen = indentMatch[1].length;
        if (baseIndent === null) baseIndent = indentLen;
        if (indentLen < baseIndent) break;
        blockLines.push(nextLine.slice(baseIndent));
        i++;
      }
      while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') {
        blockLines.pop();
      }
      data[key] = folded ? blockLines.join(' ').trim() : blockLines.join('\n');
      continue;
    }

    if (!rest) {
      const listItems: string[] = [];
      let j = i + 1;
      while (j < lines.length) {
        const nextLine = lines[j];
        if (!nextLine.trim() || /^\s*#/.test(nextLine)) {
          j++;
          continue;
        }
        const itemMatch = nextLine.match(/^\s*-\s+(.*)$/);
        if (!itemMatch) break;
        const itemVal = parseYamlScalar(itemMatch[1]);
        if (itemVal) listItems.push(itemVal);
        j++;
      }
      if (listItems.length > 0) {
        data[key] = listItems;
        i = j;
        continue;
      }
      data[key] = '';
      i++;
      continue;
    }

    if (rest.startsWith('[') && rest.endsWith(']')) {
      data[key] = parseInlineYamlArray(rest);
      i++;
      continue;
    }

    data[key] = parseYamlScalar(rest);
    i++;
  }

  const getString = (key: string): string => {
    const val = data[key];
    return typeof val === 'string' ? val : Array.isArray(val) ? val.join(', ') : '';
  };

  const rawTags = data.tags;
  const tags = Array.isArray(rawTags)
    ? rawTags.map((t) => t.trim()).filter(Boolean)
    : typeof rawTags === 'string' && rawTags.trim()
      ? rawTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

  const result: Partial<PostFrontmatter> = {
    title: getString('title'),
    description: getString('description'),
    category: getString('category') || '技术',
    tags,
    draft: parseYamlBoolean(getString('draft'), false),
    featured: parseYamlBoolean(getString('featured'), false),
  };

  const pubDate = getString('pubDate');
  if (pubDate) result.pubDate = formatDateInput(pubDate);

  const updatedDate = getString('updatedDate');
  if (updatedDate) result.updatedDate = formatDateInput(updatedDate);

  const heroImage = getString('heroImage');
  if (heroImage) result.heroImage = heroImage;

  return result;
}

export function parseMarkdownDocument(raw: string): ParsedMarkdownDocument {
  const normalized = String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const defaults = createDefaultFrontmatter();
  const match = normalized.match(/^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/);
  if (!match) {
    return {
      frontmatter: defaults,
      body: normalized.replace(/^\n+/, ''),
    };
  }

  const parsed = parseFrontmatterBlock(match[1]);
  const body = normalized.slice(match[0].length).replace(/^\n+/, '');

  const frontmatter: PostFrontmatter = {
    title: parsed.title ?? defaults.title,
    description: parsed.description ?? defaults.description,
    pubDate: parsed.pubDate || defaults.pubDate,
    category: parsed.category || defaults.category,
    tags: parsed.tags ?? [],
    draft: parsed.draft ?? false,
    ...(parsed.updatedDate ? { updatedDate: parsed.updatedDate } : {}),
    ...(parsed.heroImage ? { heroImage: parsed.heroImage } : {}),
    ...(parsed.featured ? { featured: true } : {}),
  };

  return { frontmatter, body };
}

export function formatYamlString(value: string): string {
  if (value === '') return '""';
  if (YAML_PLAIN_UNSAFE_RE.test(value)) {
    return JSON.stringify(value);
  }
  return value;
}

function formatYamlDate(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return formatYamlString(trimmed);
}

export function serializeMarkdownDocument(frontmatter: PostFrontmatter, body: string): string {
  const cleanTags = Array.from(
    new Set((frontmatter.tags || []).map((tag) => String(tag).trim()).filter(Boolean)),
  );

  const lines: string[] = [
    '---',
    `title: ${formatYamlString(frontmatter.title.trim())}`,
    `description: ${formatYamlString(frontmatter.description.trim())}`,
    `pubDate: ${formatYamlDate(frontmatter.pubDate || formatDateInput())}`,
  ];

  if (frontmatter.updatedDate?.trim()) {
    lines.push(`updatedDate: ${formatYamlDate(frontmatter.updatedDate.trim())}`);
  }

  if (frontmatter.heroImage?.trim()) {
    lines.push(`heroImage: ${formatYamlString(frontmatter.heroImage.trim())}`);
  }

  lines.push(`category: ${formatYamlString(frontmatter.category.trim() || '技术')}`);

  if (cleanTags.length === 0) {
    lines.push('tags: []');
  } else {
    lines.push(`tags: [${cleanTags.map(formatYamlString).join(', ')}]`);
  }

  lines.push(`draft: ${frontmatter.draft ? 'true' : 'false'}`);

  if (frontmatter.featured) {
    lines.push('featured: true');
  }

  lines.push('---');

  const normalizedBody = String(body ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');

  if (!normalizedBody) {
    return `${lines.join('\n')}\n`;
  }
  return `${lines.join('\n')}\n\n${normalizedBody}\n`;
}
