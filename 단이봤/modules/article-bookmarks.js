(() => {
  const STORAGE_KEY = 'bookmarkedArticles';
  let bookmarks = [];
  let pending = false;
  let modalOpen = false;
  let lastRenderKey = '';
  let savedPage = 1;
  const metadataRequested = new Set();
  const selected = new Set();

  function articleInfo() {
    const match = location.pathname.match(/\/ca-fe\/cafes\/(\d+)\/articles\/(\d+)/)
      || location.pathname.match(/\/f-e\/cafes\/(\d+)\/articles\/(\d+)/);
    if (match) return { cafeId: match[1], articleId: match[2] };
    if (!/ArticleRead\.nhn$/i.test(location.pathname)) return null;
    const search = new URLSearchParams(location.search);
    const cafeId = search.get('clubid') || search.get('search.clubid');
    const articleId = search.get('articleid') || search.get('search.articleid');
    return /^\d+$/.test(cafeId || '') && /^\d+$/.test(articleId || '') ? { cafeId, articleId } : null;
  }

  function currentCafeId() {
    return location.pathname.match(/\/(?:ca-fe|f-e)\/cafes\/(\d+)/)?.[1]
      || new URLSearchParams(location.search).get('clubid')
      || document.querySelector('a[href*="/ca-fe/cafes/"], a[href*="/f-e/cafes/"]')?.href.match(/\/(?:ca-fe|f-e)\/cafes\/(\d+)/)?.[1]
      || null;
  }

  function save(items) {
    bookmarks = items;
    chrome.storage.local.set({ [STORAGE_KEY]: items });
    schedule();
  }

  function addArticleButton() {
    const info = articleInfo();
    const old = document.getElementById('nm-bookmark-button');
    if (!info) { old?.remove(); return; }
    const title = document.querySelector('.ArticleTitle, .article_title, .ArticleContentBox h3');
    if (!title) return;
    const key = `${info.cafeId}:${info.articleId}`;
    let button = old;
    if (!button || button.dataset.key !== key) {
      old?.remove();
      button = document.createElement('button');
      button.id = 'nm-bookmark-button';
      button.type = 'button';
      button.dataset.key = key;
      button.addEventListener('click', () => {
        if (bookmarks.some((item) => item.key === key)) {
          save(bookmarks.filter((item) => item.key !== key));
        } else {
          const heading = title.querySelector('.title_text, .title, h3') || title;
          const text = heading.textContent.trim().slice(0, 180) || `게시글 ${info.articleId}`;
          save([{ key, cafeId: info.cafeId, articleId: info.articleId, title: text,
            url: `https://cafe.naver.com/ca-fe/cafes/${info.cafeId}/articles/${info.articleId}`,
            savedAt: Date.now(),
            writeDate: document.querySelector('.ArticleDate')?.textContent.trim() || '',
            views: document.querySelector('.ArticleCount .count, .ArticleCount')?.textContent.trim() || '' }, ...bookmarks]);
        }
      });
      title.appendChild(button);
    }
    const active = bookmarks.some((item) => item.key === key);
    const state = active ? 'on' : 'off';
    if (button.dataset.state !== state) {
      button.dataset.state = state;
      const path = 'M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z';
      button.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="${active ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="${path}"/></svg><span>${active ? '저장됨' : '글 저장'}</span>`;
    }
    button.setAttribute('aria-pressed', String(active));
    button.title = active ? '저장한 글에서 삭제' : '이 글을 저장';
  }

  // ---- 내 프로필 판별: '좋아요한 글' 탭이 있는 페이지 = 내 프로필 ----
  function findLikesTab() {
    return [...document.querySelectorAll('a, button, [role="tab"]')].find((node) =>
      /^(좋아요\s*한\s*글|좋아요한\s*글)$/.test(node.textContent.trim())
      && !node.closest('#nm-saved-modal'));
  }

  // 탭 줄보다 위쪽(프로필 사진/닉네임 영역)까지 감싸는 가장 가까운 상위 요소
  function findProfileHost(tab) {
    const tabTop = tab.getBoundingClientRect().top;
    let node = tab;
    for (let depth = 0; node?.parentElement && depth < 10; depth++, node = node.parentElement) {
      const parent = node.parentElement;
      if (parent === document.body || parent === document.documentElement) break;
      const rect = parent.getBoundingClientRect();
      if (rect.width > 400 && rect.top < tabTop - 40
        && parent.querySelector('img, [class*="nickname" i], [class*="Nickname"]')) return parent;
    }
    return null;
  }

  function displayDate(value) {
    if (!value) return '—';
    if (/^\d{10,13}$/.test(String(value))) {
      const date = new Date(Number(value) < 1e12 ? Number(value) * 1000 : Number(value));
      return Number.isNaN(date.getTime()) ? '—' : `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}.`;
    }
    return String(value).trim().slice(0, 20);
  }

  function loadMetadata(items) {
    for (const item of items) {
      if ((item.writeDate && item.views !== undefined && item.views !== '') || metadataRequested.has(item.key)) continue;
      metadataRequested.add(item.key);
      chrome.runtime.sendMessage({ action: 'getBookmarkMetadata', cafeId: item.cafeId, articleId: item.articleId })
        .then((response) => {
          const data = response?.data;
          if (!data) return;
          const current = bookmarks.find((saved) => saved.key === item.key);
          if (!current) return;
          const updated = { ...current,
            writeDate: current.writeDate || data.writeDate || '',
            views: current.views || data.views || '',
            writer: current.writer || data.writer || '' };
          if (JSON.stringify(updated) !== JSON.stringify(current)) {
            save(bookmarks.map((saved) => saved.key === item.key ? updated : saved));
          }
        }).catch(() => {});
    }
  }

  // ---- 저장한 글 팝업 ----
  const MODAL_ID = 'nm-saved-modal';
  const BUTTON_ID = 'nm-saved-open-button';
  const BUTTON_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z"/></svg>';

  function closeModal() {
    if (!modalOpen) return;
    modalOpen = false;
    selected.clear();
    lastRenderKey = '';
    schedule();
  }

  function openModal() {
    modalOpen = true;
    savedPage = 1;
    selected.clear();
    lastRenderKey = '';
    schedule();
  }

  function buildModalShell() {
    const overlay = document.createElement('div');
    overlay.id = MODAL_ID;
    overlay.addEventListener('mousedown', (event) => { if (event.target === overlay) closeModal(); });
    const dialog = document.createElement('div');
    dialog.className = 'nm-modal-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'nm-modal-title');
    const header = document.createElement('div');
    header.className = 'nm-modal-header';
    const title = document.createElement('h2');
    title.id = 'nm-modal-title';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'nm-modal-close';
    close.setAttribute('aria-label', '닫기');
    close.textContent = '×';
    close.addEventListener('click', closeModal);
    header.append(title, close);
    const body = document.createElement('div');
    body.className = 'nm-modal-body';
    dialog.append(header, body);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    return overlay;
  }

  function renderModal() {
    let overlay = document.getElementById(MODAL_ID);
    if (!modalOpen) { overlay?.remove(); return; }
    const cafeId = currentCafeId();
    const renderKey = JSON.stringify([cafeId, bookmarks, savedPage]);
    if (overlay && renderKey === lastRenderKey) return;
    lastRenderKey = renderKey;
    if (!overlay) overlay = buildModalShell();

    const visible = cafeId ? bookmarks.filter((item) => item.cafeId === cafeId) : bookmarks;
    const pageSize = 15;
    const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
    savedPage = Math.min(savedPage, totalPages);
    const pageItems = visible.slice((savedPage - 1) * pageSize, savedPage * pageSize);
    // 이미 지워진 글은 선택 목록에서 제거
    const liveKeys = new Set(bookmarks.map((item) => item.key));
    [...selected].forEach((key) => { if (!liveKeys.has(key)) selected.delete(key); });

    overlay.querySelector('#nm-modal-title').textContent = `저장한 글 (${visible.length})`;
    const body = overlay.querySelector('.nm-modal-body');
    body.replaceChildren();

    const table = document.createElement('table');
    table.className = 'nm-saved-table';
    table.innerHTML = '<thead><tr><th class="nm-check"></th><th class="nm-number"></th><th>제목</th><th class="nm-date">작성일</th><th class="nm-views">조회</th></tr></thead>';
    const tbody = document.createElement('tbody');
    if (!pageItems.length) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 5;
      cell.className = 'nm-empty';
      cell.textContent = '저장한 글이 없습니다.';
      row.appendChild(cell);
      tbody.appendChild(row);
    }
    for (const item of pageItems) {
      const row = document.createElement('tr');
      const checkCell = document.createElement('td');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'nm-saved-check';
      check.value = item.key;
      check.checked = selected.has(item.key);
      check.setAttribute('aria-label', `${item.title} 선택`);
      check.addEventListener('change', () => { check.checked ? selected.add(item.key) : selected.delete(item.key); });
      checkCell.appendChild(check);
      const number = document.createElement('td');
      number.className = 'nm-number';
      number.textContent = item.articleId;
      const titleCell = document.createElement('td');
      const link = document.createElement('a');
      link.href = item.url;
      link.textContent = item.title;
      titleCell.appendChild(link);
      const date = document.createElement('td');
      date.className = 'nm-date';
      date.textContent = displayDate(item.writeDate);
      const views = document.createElement('td');
      views.className = 'nm-views';
      views.textContent = item.views === '' || item.views === undefined ? '—' : String(item.views);
      row.append(checkCell, number, titleCell, date, views);
      tbody.appendChild(row);
    }
    table.appendChild(tbody);
    body.appendChild(table);

    const actions = document.createElement('div');
    actions.className = 'nm-saved-actions';
    const selectAll = document.createElement('label');
    const allCheck = document.createElement('input');
    allCheck.type = 'checkbox';
    allCheck.addEventListener('change', () => body.querySelectorAll('.nm-saved-check').forEach((check) => {
      check.checked = allCheck.checked;
      allCheck.checked ? selected.add(check.value) : selected.delete(check.value);
    }));
    selectAll.append(allCheck, document.createTextNode(' 전체선택'));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '삭제';
    remove.addEventListener('click', () => {
      const picked = new Set(selected);
      if (picked.size) { selected.clear(); save(bookmarks.filter((item) => !picked.has(item.key))); }
    });
    actions.append(selectAll, remove);
    body.appendChild(actions);

    const pages = document.createElement('div');
    pages.className = 'nm-saved-pages';
    for (let page = 1; page <= totalPages; page++) {
      const pageButton = document.createElement('button');
      pageButton.type = 'button';
      pageButton.textContent = String(page);
      if (page === savedPage) pageButton.setAttribute('aria-current', 'page');
      pageButton.addEventListener('click', () => { savedPage = page; lastRenderKey = ''; schedule(); });
      pages.appendChild(pageButton);
    }
    body.appendChild(pages);
    loadMetadata(pageItems);
  }

  // ---- 내 프로필 맨 오른쪽 위 '저장한 글' 버튼 ----
  function addProfileButton() {
    const likes = findLikesTab();
    let button = document.getElementById(BUTTON_ID);
    if (!likes) {
      button?.remove();
      if (modalOpen) { modalOpen = false; selected.clear(); lastRenderKey = ''; }
      return;
    }
    if (!button) {
      button = document.createElement('button');
      button.id = BUTTON_ID;
      button.type = 'button';
      button.title = '저장한 글 보기';
      button.innerHTML = `${BUTTON_SVG}<span>저장한 글</span>`;
      button.addEventListener('click', openModal);
    }
    const host = findProfileHost(likes);
    if (host) {
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      button.classList.remove('nm-floating');
      if (button.parentElement !== host) host.appendChild(button);
    } else {
      // 프로필 영역을 못 찾으면 화면 오른쪽 위에 고정
      button.classList.add('nm-floating');
      if (button.parentElement !== document.body) document.body.appendChild(button);
    }
  }

  function refresh() { pending = false; addArticleButton(); addProfileButton(); renderModal(); }
  function schedule() { if (pending) return; pending = true; setTimeout(refresh, 120); }
  chrome.storage.local.get({ [STORAGE_KEY]: [] }, (data) => { bookmarks = data[STORAGE_KEY]; schedule(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STORAGE_KEY]) { bookmarks = changes[STORAGE_KEY].newValue || []; schedule(); }
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeModal(); });
  function start() {
    schedule();
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  window.addEventListener('popstate', () => { closeModal(); schedule(); });
})();
