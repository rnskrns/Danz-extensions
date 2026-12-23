// 유튜브: 전체화면(쇼츠 포함)을 풀면 스크롤이 맨 위로 올라가는 문제 방지.
// 전체화면에 들어가기 직전의 스크롤 위치를 기억해 두었다가, 전체화면을 풀면 그 위치로 되돌린다.
(() => {
  const RESTORE_FOR_MS = 1500; // 유튜브가 스크롤을 되돌리려는 시간 동안 계속 맞춰 준다
  const RESTORE_EVERY_MS = 50;
  const SNAPSHOT_TTL_MS = 5000;

  let snapshot = null; // { href, at, items: [{ el, top, left }] }
  let restoreTimer = null;

  const topSegment = () => location.pathname.split("/")[1] || "";

  // 스크롤된 상태인 모든 요소(창 + 유튜브 내부 스크롤 영역)의 위치를 기록
  function takeSnapshot() {
    const items = [];
    const root = document.scrollingElement || document.documentElement;
    if (root.scrollTop > 0 || root.scrollLeft > 0) items.push({ el: root, top: root.scrollTop, left: root.scrollLeft });
    document.querySelectorAll("*").forEach((el) => {
      if (el !== root && el !== document.body && (el.scrollTop > 0 || el.scrollLeft > 0)) {
        items.push({ el, top: el.scrollTop, left: el.scrollLeft });
      }
    });
    snapshot = { seg: topSegment(), at: Date.now(), items };
  }

  function stopRestore() {
    clearInterval(restoreTimer);
    restoreTimer = null;
    ["wheel", "touchstart", "mousedown", "keydown"].forEach((t) => window.removeEventListener(t, stopRestore, true));
  }

  function restore() {
    if (!snapshot || !snapshot.items.length) return;
    // 전체화면 중에 다른 종류의 페이지로 이동했다면 복원하지 않는다
    if (snapshot.seg !== topSegment()) return;

    stopRestore();
    const items = snapshot.items;
    const startedAt = Date.now();

    const apply = () => {
      items.forEach(({ el, top, left }) => {
        if (!el.isConnected) return;
        if (Math.abs(el.scrollTop - top) > 2 || Math.abs(el.scrollLeft - left) > 2) {
          if (el === (document.scrollingElement || document.documentElement)) {
            window.scrollTo({ top, left, behavior: "instant" }); // 창 전체 스크롤
          } else {
            el.scrollTo({ top, left, behavior: "instant" });
          }
        }
      });
    };
    apply();
    restoreTimer = setInterval(() => {
      if (Date.now() - startedAt > RESTORE_FOR_MS) return stopRestore();
      apply();
    }, RESTORE_EVERY_MS);

    // 사용자가 직접 스크롤/조작하면 즉시 중단
    ["wheel", "touchstart", "mousedown", "keydown"].forEach((t) => window.addEventListener(t, stopRestore, true));
  }

  // 전체화면 버튼 / 단축키(f) / 플레이어 더블클릭 직전에 미리 기록 (진입 순간 스크롤이 바뀌기 전)
  const isFullscreenIntent = (e) => {
    if (e.type === "keydown") {
      const tag = (e.target && e.target.tagName) || "";
      if (/^(INPUT|TEXTAREA)$/.test(tag) || (e.target && e.target.isContentEditable)) return false;
      return (e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey;
    }
    const t = e.target;
    if (!t || !t.closest) return false;
    if (e.type === "click") return !!t.closest(".ytp-fullscreen-button, button[aria-label*='전체화면'], button[aria-label*='ullscreen']");
    if (e.type === "dblclick") return !!t.closest(".html5-video-player, #movie_player");
    return false;
  };
  ["click", "dblclick", "keydown"].forEach((type) =>
    document.addEventListener(type, (e) => { if (!document.fullscreenElement && isFullscreenIntent(e)) takeSnapshot(); }, true)
  );

  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement) {
      // 위에서 미리 기록하지 못한 경우(다른 경로로 진입)만 지금 기록
      if (!snapshot || Date.now() - snapshot.at > SNAPSHOT_TTL_MS) takeSnapshot();
    } else {
      restore();
    }
  });
})();
