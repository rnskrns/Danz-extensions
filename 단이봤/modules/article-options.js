/* Settings for the two optional article features. */
(() => {
  // 팝업 스위치 값(chrome.storage.local). 값이 없으면 켜진 것으로 본다.
  const defaults = { comment_up_switch: true, gray_read_switch: true };
  let settings = { ...defaults };
  let readKeys = new Set();
  let queued = false;
  const MAX_READ = 5000;
  const markers = new WeakMap();

  function articleKey(url) {
    try {
      const parsed = new URL(url, location.href);
      if (parsed.hostname !== 'cafe.naver.com') return null;
      let match = parsed.pathname.match(/\/ca-fe\/cafes\/(\d+)\/articles\/(\d+)/);
      if (match) return `${match[1]}:${match[2]}`;
      match = parsed.pathname.match(/\/f-e\/cafes\/(\d+)\/articles\/(\d+)/);
      if (match) return `${match[1]}:${match[2]}`;
      const articleId = parsed.searchParams.get('articleid') || parsed.searchParams.get('search.articleid');
      const cafeId = parsed.searchParams.get('clubid') || parsed.searchParams.get('search.clubid');
      if (articleId && cafeId && /^\d+$/.test(articleId) && /^\d+$/.test(cafeId)) return `${cafeId}:${articleId}`;
      return null;
    } catch { return null; }
  }

  function currentArticleKey() {
    const direct = articleKey(location.href);
    if (direct) return direct;
    // Classic cafe articles live in a same-origin iframe.
    if (window !== window.top) return articleKey(document.referrer) || null;
    return null;
  }

  function markCurrentArticle() {
    const key = currentArticleKey();
    if (!key || readKeys.has(key)) return;
    readKeys.add(key);
    chrome.storage.local.get({ readArticles: [] }, ({ readArticles }) => {
      const updated = readArticles.filter((item) => item !== key);
      updated.push(key);
      chrome.storage.local.set({ readArticles: updated.slice(-MAX_READ) });
    });
  }

  function refreshReadArticles() {
    document.querySelectorAll('.article-board a.article, .article-board a[href*="articleid="], a[href*="/articles/"], a.ncm-read-article').forEach((link) => {
      const shouldGray = settings.gray_read_switch && readKeys.has(articleKey(link.href));
      if (link.classList.contains('ncm-read-article') !== shouldGray) {
        link.classList.toggle('ncm-read-article', shouldGray);
      }
    });
  }

  function refreshCommentBox() {
    document.querySelectorAll('.CommentBox').forEach((box) => {
      const list = box.querySelector('ul.comment_list');
      const writer = box.querySelector('.CommentWriter, .comment_write, .comment_write_area');
      if (!list || !writer || writer.contains(list)) return;
      if (settings.comment_up_switch) {
        if (!markers.has(writer)) {
          const marker = document.createComment('Original comment editor position');
          writer.parentNode.insertBefore(marker, writer);
          markers.set(writer, marker);
        }
        if (writer.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_PRECEDING) list.parentNode.insertBefore(writer, list);
      } else {
        const marker = markers.get(writer);
        if (marker?.isConnected) marker.parentNode.insertBefore(writer, marker.nextSibling);
      }
    });
  }

  function refresh() {
    queued = false;
    markCurrentArticle();
    refreshCommentBox();
    refreshReadArticles();
  }
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(refresh, 100);
  }

  chrome.storage.local.get(defaults, (value) => { settings = value; schedule(); });
  chrome.storage.local.get({ readArticles: [] }, ({ readArticles }) => { readKeys = new Set(readArticles); schedule(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const key of Object.keys(defaults)) if (changes[key]) settings[key] = changes[key].newValue;
    if (changes.readArticles) readKeys = new Set(changes.readArticles.newValue || []);
    schedule();
  });
  function start() {
    schedule();
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  window.addEventListener('popstate', schedule);
  window.addEventListener('hashchange', schedule);
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href]');
    const key = link && articleKey(link.href);
    if (key && !readKeys.has(key)) {
      readKeys.add(key);
      chrome.storage.local.get({ readArticles: [] }, ({ readArticles }) => {
        chrome.storage.local.set({ readArticles: [...readArticles.filter((item) => item !== key), key].slice(-MAX_READ) });
      });
    }
  }, true);
})();
