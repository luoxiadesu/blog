export function shikiCodeMeta() {
  return {
    name: 'shiki-code-meta',
    pre(node) {
      const lang = this.options.lang;
      const normalizedLang =
        lang && lang !== 'plaintext' && lang !== 'text' ? lang.toUpperCase() : 'TEXT';
      node.properties['data-lang'] = normalizedLang;

      const rawMeta = this.options.meta?.__raw || '';
      const titleMatch =
        rawMeta.match(/title="([^"]+)"/) ||
        rawMeta.match(/title='([^']+)'/) ||
        rawMeta.match(/title=([^\s]+)/);
      if (titleMatch?.[1]) {
        node.properties['data-title'] = titleMatch[1];
      }
    },
  };
}

export default shikiCodeMeta;
