export interface CategoryTone {
  badgeClass: string;
  dotClass: string;
}

const TECH_KEYS = [
  '技术',
  '科技',
  '工程',
  '开发',
  '代码',
  '架构',
  'tech',
  'dev',
  'code',
  'engineering',
];
const ESSAY_KEYS = [
  '随笔',
  '生活',
  '日常',
  '思考',
  '日记',
  '笔记',
  '读书',
  'essay',
  'life',
  'notes',
  'writing',
];
const HOBBY_KEYS = [
  '兴趣',
  '记录',
  '音乐',
  '摄影',
  '漫步',
  '游戏',
  '影音',
  'hobby',
  'music',
  'photo',
];

// The dot repeats its badge's hue; the site accent is reserved for uncategorised tones.
export function getCategoryTone(category: string): CategoryTone {
  const normalized = category.trim().toLowerCase();
  if (TECH_KEYS.some((key) => normalized.includes(key))) {
    return { badgeClass: 'cat-badge--tech', dotClass: 'bg-cyan-500' };
  }
  if (ESSAY_KEYS.some((key) => normalized.includes(key))) {
    return { badgeClass: 'cat-badge--essay', dotClass: 'bg-emerald-500' };
  }
  if (HOBBY_KEYS.some((key) => normalized.includes(key))) {
    return { badgeClass: 'cat-badge--hobby', dotClass: 'bg-orange-500' };
  }
  return { badgeClass: '', dotClass: 'bg-accent' };
}
