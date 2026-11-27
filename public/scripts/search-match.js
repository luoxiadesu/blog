// Pagefind can match separate Han characters. Verify complete terms against
// article text before counting or limiting results, keeping Pagefind's ranking.
export function searchTerms(query) {
  const normalized = query.normalize('NFKC').toLowerCase();
  return (normalized.match(/"[^"]+"|[^\s"]+/gu) || [])
    .map((term) => term.replace(/^"|"$/g, '').replace(/\s+/gu, ' ').trim())
    .filter(Boolean);
}

export function matchesSearchTerms(item, terms) {
  const text = (item.content || '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ');
  return terms.length > 0 && terms.every((term) => text.includes(term));
}
