// 네이버 카페 글을 오래 켜 두면 좋아요(공감)가 눌리지 않는 문제 방지.
// 글을 보고 있는 동안 주기적으로 가벼운 요청을 보내 로그인 세션을 계속 갱신하고,
// 오래 숨겨 둔 탭으로 돌아오면 바로 한 번 더 갱신한다.
(() => {
  const PING_INTERVAL_MS = 2 * 60 * 1000; // 2분마다 (5분 제한보다 충분히 짧게)
  const STALE_AFTER_MS = 60 * 1000; // 탭으로 돌아왔을 때, 마지막 갱신이 이보다 오래됐으면 즉시 갱신

  function currentArticle() {
    const sources = [location.href];
    // 옛날 스킨은 글이 iframe 안에 있다. 이때는 상위 주소(referrer)에서도 찾는다.
    if (window !== window.top && document.referrer) sources.push(document.referrer);

    for (const href of sources) {
      try {
        const url = new URL(href, location.href);
        let m = url.pathname.match(/\/cafes\/(\d+)\/articles\/(\d+)/);
        if (m) return { cafeId: m[1], articleId: m[2] };
        const articleId = url.searchParams.get("articleid") || url.searchParams.get("search.articleid");
        const cafeId = url.searchParams.get("clubid") || url.searchParams.get("search.clubid");
        if (/^\d+$/.test(articleId || "") && /^\d+$/.test(cafeId || "")) return { cafeId, articleId };
      } catch (_) {}
    }
    return null;
  }

  let lastPing = 0;

  function ping() {
    if (document.visibilityState !== "visible") return;
    const article = currentArticle();
    if (!article) return;
    lastPing = Date.now();
    fetch(
      `https://apis.naver.com/cafe-web/cafe-articleapi/v2/cafes/${article.cafeId}/articles/${article.articleId}/comments?cafe_bot=true`,
      { credentials: "include" }
    ).catch(() => {});
  }

  setInterval(ping, PING_INTERVAL_MS);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - lastPing > STALE_AFTER_MS) ping();
  });
  window.addEventListener("focus", () => {
    if (Date.now() - lastPing > STALE_AFTER_MS) ping();
  });
})();
