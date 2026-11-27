import assert from 'node:assert/strict';
import test from 'node:test';
import { searchTerms, matchesSearchTerms } from '../public/scripts/search-match.js';

const matches = (query, content) => matchesSearchTerms({ content }, searchTerms(query));

test('Chinese words do not match scattered characters', () => {
  assert.equal(matches('原神', '保留原文中的事实，不要寻找神奇的提示词。'), false);
  assert.equal(matches('原神', '这是一篇原神游戏笔记。'), true);
  assert.equal(matches('技术分析', '用技术整理自己的分析思路。'), false);
  assert.equal(matches('技术分析', '技术分析与实验记录。'), true);
});
test('all query terms must occur in the article', () => {
  assert.equal(matches('Astro 笔记', '用 Astro 整理笔记。'), true);
  assert.equal(matches('Astro 笔记', '整理 AI 笔记。'), false);
  assert.equal(matches('笔记 qzx', '笔记和其他内容。'), false);
});
test('case, full-width input and whitespace are normalized', () => {
  assert.equal(matches('ＡＳＴＲＯ　笔记', 'Astro 和笔记'), true);
  assert.equal(matches('  astro  ', 'ASTRO'), true);
  assert.equal(matches('"hello world"', 'Hello\nWorld'), true);
});
test('empty queries and shared metadata alone do not match', () => {
  assert.equal(matches('  ', '任意文章'), false);
  assert.equal(
    matchesSearchTerms(
      { meta: { description: '原神' }, content: '原文与神奇' },
      searchTerms('原神'),
    ),
    false,
  );
});
