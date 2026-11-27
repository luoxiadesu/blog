const DEFAULT_TITLES = {
  note: 'NOTE',
  tip: 'TIP',
  important: 'IMPORTANT',
  warning: 'WARNING',
  caution: 'CAUTION',
};

const CALLOUT_PREFIX_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?=$|[ \t\r\n])/i;

function splitFirstLine(children) {
  const titleNodes = [];
  const bodyNodes = [];
  let seenBreak = false;

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (seenBreak) {
      bodyNodes.push(child);
      continue;
    }

    if (child.type === 'break') {
      seenBreak = true;
      continue;
    }

    if (child.type === 'text') {
      const newlineMatch = child.value.match(/\r?\n/);
      if (newlineMatch && typeof newlineMatch.index === 'number') {
        const idx = newlineMatch.index;
        let before = child.value.slice(0, idx);
        if (titleNodes.length === 0) {
          before = before.replace(/^[ \t]+/, '');
        }
        before = before.replace(/[ \t]+$/, '');
        if (before) {
          titleNodes.push({ type: 'text', value: before });
        }
        const after = child.value.slice(idx + newlineMatch[0].length);
        if (after) {
          bodyNodes.push({ type: 'text', value: after });
        }
        seenBreak = true;
      } else {
        const value = titleNodes.length === 0 ? child.value.replace(/^[ \t]+/, '') : child.value;
        if (value) {
          titleNodes.push({ type: 'text', value });
        }
      }
    } else {
      titleNodes.push(child);
    }
  }

  if (titleNodes.length > 0) {
    const last = titleNodes[titleNodes.length - 1];
    if (last.type === 'text') {
      last.value = last.value.replace(/[ \t]+$/, '');
      if (!last.value) {
        titleNodes.pop();
      }
    }
  }

  return { titleNodes, bodyNodes };
}

function transformNode(node) {
  if (!node || !Array.isArray(node.children)) return;

  for (const child of node.children) {
    transformNode(child);
  }

  if (node.type !== 'blockquote' || node.children.length === 0) return;

  const firstBlock = node.children[0];
  if (
    firstBlock.type !== 'paragraph' ||
    !Array.isArray(firstBlock.children) ||
    firstBlock.children.length === 0
  ) {
    return;
  }

  const firstInline = firstBlock.children[0];
  if (firstInline.type !== 'text') return;

  const match = firstInline.value.match(CALLOUT_PREFIX_RE);
  if (!match) return;

  const type = match[1].toLowerCase();
  const remainderFirstText = firstInline.value.slice(match[0].length);
  const inlineChildren = [
    ...(remainderFirstText ? [{ type: 'text', value: remainderFirstText }] : []),
    ...firstBlock.children.slice(1),
  ];

  const { titleNodes, bodyNodes } = splitFirstLine(inlineChildren);
  const finalTitleNodes =
    titleNodes.length > 0 ? titleNodes : [{ type: 'text', value: DEFAULT_TITLES[type] }];

  const bodyBlocks = [];
  const hasNonEmptyBodyInline = bodyNodes.some(
    (item) => item.type !== 'text' || item.value.trim().length > 0,
  );
  if (hasNonEmptyBodyInline) {
    bodyBlocks.push({
      type: 'paragraph',
      children: bodyNodes,
    });
  }
  bodyBlocks.push(...node.children.slice(1));

  node.type = 'callout';
  node.data = {
    hName: 'aside',
    hProperties: {
      className: ['callout', `callout-${type}`],
      'data-callout': type,
    },
  };
  node.children = [
    {
      type: 'paragraph',
      data: {
        hName: 'p',
        hProperties: {
          className: ['callout-title'],
        },
      },
      children: finalTitleNodes,
    },
    {
      type: 'calloutBody',
      data: {
        hName: 'div',
        hProperties: {
          className: ['callout-body'],
        },
      },
      children: bodyBlocks,
    },
  ];
}

export default function remarkCallouts() {
  return (tree) => {
    transformNode(tree);
  };
}
