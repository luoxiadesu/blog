// Native browser module: Pagefind is generated after Astro finishes building.
import { searchTerms, matchesSearchTerms } from './search-match.js';

if (!window.__skySearchInitialized) {
  window.__skySearchInitialized = true;

  let pagefind;
  let timer;
  let version = 0;
  let selectedIndex = -1;
  let pageAbort = null;
  let current = {
    dialog: null,
    input: null,
    searchStatus: null,
    results: null,
    empty: null,
  };

  function updateSelection(nextIndex) {
    if (!current.results) return;
    const links = [...current.results.querySelectorAll('a.search-result')];
    if (links.length === 0) {
      selectedIndex = -1;
      return;
    }
    selectedIndex = ((nextIndex % links.length) + links.length) % links.length;
    links.forEach((link, idx) => {
      link.classList.toggle('is-selected', idx === selectedIndex);
    });
    links[selectedIndex].scrollIntoView({ block: 'nearest' });
  }

  function closeSearch() {
    if (current.dialog?.open) {
      current.dialog.close();
    }
    document.body.classList.remove('dialog-open');
    selectedIndex = -1;
  }

  function openSearch() {
    if (!current.dialog || !current.input) return;
    if (!current.dialog.open) {
      current.dialog.showModal();
      document.body.classList.add('dialog-open');
      current.input.focus();
      current.input.select();
    }
  }

  function cleanupSearchPage() {
    clearTimeout(timer);
    version++;
    closeSearch();
    pageAbort?.abort();
    pageAbort = null;
  }

  function bindSearchDom() {
    cleanupSearchPage();

    const dialog = document.querySelector('#search-dialog');
    const input = document.querySelector('#search-input');
    const searchStatus = document.querySelector('#search-status');
    const results = document.querySelector('#search-results');
    const empty = document.querySelector('#search-empty');

    current = { dialog, input, searchStatus, results, empty };
    if (!dialog || !input || !searchStatus || !results || !empty) return;

    const controller = new AbortController();
    pageAbort = controller;
    const { signal } = controller;

    document.querySelectorAll('[data-search-open]').forEach((button) => {
      button.addEventListener('click', openSearch, { signal });
    });

    dialog
      .querySelector('[data-search-close]')
      ?.addEventListener('click', () => dialog.close(), { signal });

    dialog.querySelectorAll('[data-search-close-on-click]').forEach((el) => {
      el.addEventListener('click', () => closeSearch(), { signal });
    });

    dialog.addEventListener(
      'close',
      () => {
        document.body.classList.remove('dialog-open');
        selectedIndex = -1;
      },
      { signal },
    );

    dialog.addEventListener(
      'click',
      (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        ) {
          dialog.close();
        }
      },
      { signal },
    );

    results.addEventListener(
      'click',
      (event) => {
        if (event.target instanceof Element && event.target.closest('a.search-result')) {
          closeSearch();
        }
      },
      { signal },
    );

    input.addEventListener(
      'keydown',
      (event) => {
        const links = results.querySelectorAll('a.search-result');
        if (links.length === 0) return;

        if (event.key === 'ArrowDown') {
          event.preventDefault();
          updateSelection(selectedIndex + 1);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          updateSelection(selectedIndex <= 0 ? links.length - 1 : selectedIndex - 1);
        } else if (event.key === 'Enter' && selectedIndex >= 0 && links[selectedIndex]) {
          event.preventDefault();
          links[selectedIndex].click();
        }
      },
      { signal },
    );

    input.addEventListener(
      'input',
      () => {
        clearTimeout(timer);
        const request = ++version;
        const query = input.value.trim();
        results.replaceChildren();
        empty.hidden = true;
        selectedIndex = -1;

        if (!query) {
          searchStatus.textContent = '输入关键词搜索。';
          return;
        }

        searchStatus.textContent = '搜索中…';
        timer = setTimeout(async () => {
          try {
            pagefind ??= import('/pagefind/pagefind.js');
            const engine = await pagefind;
            const response = await engine.search(query.normalize('NFKC'));
            const terms = searchTerms(query);
            const candidates = response.results.filter((result) => result.words.length > 0);
            const matches = [];

            // Check all candidates before the display limit so an irrelevant match
            // cannot crowd a relevant article out of the first twenty results.
            for (let offset = 0; offset < candidates.length; offset += 10) {
              if (request !== version || signal.aborted) return;
              const batch = await Promise.all(
                candidates.slice(offset, offset + 10).map((result) => result.data()),
              );
              matches.push(...batch.filter((item) => matchesSearchTerms(item, terms)));
            }

            const items = matches.slice(0, 20);
            if (request !== version || signal.aborted) return;

            searchStatus.textContent = matches.length
              ? `找到 ${matches.length} 篇文章${matches.length > 20 ? '，显示前 20 篇' : ''}`
              : '没有找到相关内容';
            empty.hidden = items.length > 0;

            for (const item of items) {
              const anchor = document.createElement('a');
              anchor.className = 'search-result';
              anchor.href = item.url;

              const title = document.createElement('strong');
              title.textContent = item.meta.title || '未命名文章';

              const excerpt = document.createElement('p');
              excerpt.textContent =
                item.plain_excerpt ||
                new DOMParser().parseFromString(item.excerpt, 'text/html').body.textContent ||
                '';

              anchor.append(title, excerpt);
              results.append(anchor);
            }

            if (items.length > 0) updateSelection(0);
          } catch (error) {
            pagefind = undefined;
            console.error('Search could not load:', error);
            if (request === version && !signal.aborted) {
              searchStatus.textContent = '搜索索引尚未构建或暂时不可用，请先浏览全部文章。';
            }
          }
        }, 180);
      },
      { signal },
    );
  }

  // Register global keyboard shortcuts ONCE across Astro View Transitions
  document.addEventListener('keydown', (event) => {
    if (!current.dialog) return;
    if (event.key === 'Escape' && current.dialog.open) {
      event.preventDefault();
      current.dialog.close();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (current.dialog.open) current.dialog.close();
      else openSearch();
    }
  });

  document.addEventListener('astro:before-swap', cleanupSearchPage);
  document.addEventListener('astro:page-load', bindSearchDom);

  // Also bind immediately in case module loads after astro:page-load
  bindSearchDom();
}
