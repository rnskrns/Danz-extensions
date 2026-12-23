// ================= 게시글 마커 =================
// 등록한 카페에서, 추가한 닉네임이 댓글/좋아요를 남긴 글에 표시를 붙인다.
// 표시 디자인(design_style): "photo"(프로필 사진) | "check"(초록 체크 아이콘) | "bg"(게시글 배경색)

(function injectMarkerStyle() {
  const style = document.createElement("style");
  style.setAttribute("data-ncm", "marker-style");
  style.textContent = `
    .ncm-marker { --nm: 22px; display: inline-flex; align-items: center; vertical-align: middle; margin-left: 6px; flex: none; line-height: 1; white-space: nowrap; width: max-content; min-width: max-content; max-width: none; flex-wrap: nowrap; overflow: visible; }
    .ncm-marker.ncm-album { --nm: 28px; margin: 0; }
    .ncm-marker.ncm-check { --nm: 20px; }
    .ncm-marker.ncm-check.ncm-album { --nm: 24px; }
    .ncm-marker .nm-av { position: relative; display: inline-block; width: var(--nm); height: var(--nm); flex: none; }
    .ncm-marker .nm-av + .nm-av { margin-left: calc(var(--nm) * -.34) !important; }
    .ncm-marker .nm-face { width: var(--nm); height: var(--nm); border-radius: 50%; object-fit: cover; display: block; background: #c9ccd1; box-shadow: none !important; border: 0 !important; outline: 0 !important; }
    .ncm-marker .nm-initial { width: var(--nm); height: var(--nm); border-radius: 50%; display: flex; align-items: center; justify-content: center; background: #c9ccd1; color: #fff; font-size: calc(var(--nm) * .48); font-weight: 700; }
    .ncm-marker .nm-badge { position: absolute; right: -5px; bottom: -5px; width: calc(var(--nm) * .6); height: calc(var(--nm) * .6); display: flex; z-index: 1; }
    .ncm-marker .nm-badge svg { width: 100%; height: 100%; display: block; filter: drop-shadow(0 0 1.5px #fff); }
    .ncm-marker .nm-check { width: var(--nm); height: var(--nm); display: block; flex: none; }
    .ncm-marker .nm-check svg { width: 100%; height: 100%; display: block; }
    .ncm-marker .nm-more { margin-left: 4px; font-size: 11px; font-weight: 700; color: #8b8f95; }
    .ncm-marker.ncm-title-end { position: absolute !important; right: 6px; top: 50%; transform: translateY(-50%); margin: 0 !important; float: none !important; z-index: 3; }
    .ncm-holder { position: relative !important; }
    /* 배경색 디자인: 댓글/좋아요가 확인된 글 */
    .ncm-hit-box { border-radius: 8px; }
    html:not([data-dark="true"]) .ncm-hit-row, html:not([data-dark="true"]) .ncm-hit-row > td, html:not([data-dark="true"]) .ncm-hit-row > th,
    html:not([data-dark="true"]) .ncm-hit-box { background-color: #fff1e3 !important; }
    /* 다크모드: 다크모드 CSS가 행/칸 배경을 transparent !important 로 덮어써서 background 로는 색이 안 보인다.
       덮어쓸 수 없는 안쪽 box-shadow 로 반투명 주황을 얹는다. (원래 배경은 그대로 두고 그 위에 색만 입힘) */
    html[data-dark="true"] .ncm-hit-row > td, html[data-dark="true"] .ncm-hit-row > th,
    html[data-dark="true"] .ncm-hit-box { box-shadow: inset 0 0 0 9999px rgba(249, 115, 22, 0.2) !important; }
  `;
  (document.head || document.documentElement).appendChild(style);
})();

function difference_Set(a, b) {
  return new Set([...a].filter((x) => !b.has(x)));
}

function union_Set(a, b) {
  return new Set([...a, ...b]);
}

function normNick(str) {
  return String(str || "").normalize("NFC").replace(/[​-‍﻿]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
}

// ---- 이 프레임이 어느 카페인지 판별 (메인 문서 / 게시글 목록 iframe 모두 대응) ----
let _detectCache = { href: null, id: null };
function detectPageCafeId() {
  const url = location.href;
  if (_detectCache.href === url && _detectCache.id) return _detectCache.id;

  let m = url.match(/\/cafes\/(\d{4,})\//) || url.match(/[?&](?:search\.)?clubid=(\d{4,})/i);
  let id = m ? m[1] : null;

  if (!id) {
    // 옛날 스킨 등에서 clubid가 인라인 스크립트 변수로만 존재하는 경우
    const html = document.documentElement ? document.documentElement.innerHTML : "";
    m = html.match(/"clubId"\s*:\s*"?(\d{4,})"?/) || html.match(/g_sClubId\s*=\s*['"](\d{4,})['"]/);
    id = m ? m[1] : null;
  }
  _detectCache = { href: url, id };
  return id;
}

// 카페 주인 정보(댓글 하이라이트용). 없어도 스크립트가 죽지 않게 처리
function extract_info() {
  let o_page = document.body && document.body.querySelector('[class*="Sidebar_nickname"]');
  if (!o_page && document.body) o_page = document.body.querySelector(".id.mlink.gm-tcol-c");
  if (!o_page || !o_page.href) return [null, null];
  const tmp = o_page.href.lastIndexOf("/");
  return [o_page.innerText, o_page.href.substr(tmp + 1)];
}
const [ownerName, ownerKey] = extract_info();

// ================= 마커 모양 =================
const CHECK_COLOR = "#05c182";
function fillCheckIcon(holder) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const circle = document.createElementNS(NS, "circle");
  circle.setAttribute("cx", "12");
  circle.setAttribute("cy", "12");
  circle.setAttribute("r", "12");
  circle.setAttribute("fill", CHECK_COLOR);
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", "M6.8 12.6l3.6 3.6 6.8-8.2");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "#fff");
  path.setAttribute("stroke-width", "3");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(circle, path);
  holder.appendChild(svg);
}

const HEART_D = "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z";
function fillHeartBadge(holder) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", HEART_D);
  path.setAttribute("fill", "#e5484d");
  svg.appendChild(path);
  holder.appendChild(svg);
}

function makeAvatar(m, index) {
  const wrap = document.createElement("span");
  wrap.className = "nm-av";
  wrap.style.zIndex = String(10 - index);
  wrap.title = m.nickname || "";

  const showInitial = () => {
    wrap.querySelectorAll(".nm-face, .nm-initial").forEach((n) => n.remove());
    const ini = document.createElement("span");
    ini.className = "nm-initial";
    ini.textContent = (m.nickname || "?").trim().charAt(0) || "?";
    wrap.insertBefore(ini, wrap.firstChild);
  };

  if (m.imageUrl) {
    const face = document.createElement("img");
    face.className = "nm-face";
    face.alt = "";
    face.referrerPolicy = "no-referrer";
    face.src = m.imageUrl;
    face.addEventListener("error", showInitial, { once: true });
    wrap.appendChild(face);
  } else {
    showInitial();
  }
  return wrap;
}

// style: "photo" | "check"
function buildMarker(members, style, extraClass = "") {
  const el = document.createElement("span");
  el.className = "ncm-marker ncm-" + style + (extraClass ? " " + extraClass : "");
  const list = members.length ? members : [{ nickname: "", imageUrl: "" }];
  el.title = list.map((m) => m.nickname).filter(Boolean).join(", ");

  if (style === "check") {
    const holder = document.createElement("span");
    holder.className = "nm-check";
    fillCheckIcon(holder);
    el.appendChild(holder);
    return el;
  }

  const shown = list.slice(0, 3);
  shown.forEach((m, i) => {
    const av = makeAvatar(m, i);
    if (i === shown.length - 1) {
      const badge = document.createElement("span");
      badge.className = "nm-badge";
      fillHeartBadge(badge);
      av.appendChild(badge);
    }
    el.appendChild(av);
  });
  if (list.length > shown.length) {
    const more = document.createElement("span");
    more.className = "nm-more";
    more.textContent = "+" + (list.length - shown.length);
    el.appendChild(more);
  }
  return el;
}

function membersFromHits(hits) {
  const members = [];
  hits.forEach((h) => {
    const m = cafeConfig.members.find((x) => normNick(x.nickname) === normNick(h.nick));
    const info = Object.assign({ nickname: h.nick, imageUrl: "" }, m || {});
    if (!info.imageUrl && h.image) info.imageUrl = h.image;
    if (!members.some((x) => normNick(x.nickname) === normNick(info.nickname))) members.push(info);
  });
  return members;
}

// 제목 링크가 있는 글(목록 표 / 리스트)
function renderForArticle(article, hits, style) {
  const row = article.closest("tr");
  const box = row || article.closest("li") || article.parentNode;

  if (style === "bg") {
    box.classList.add(row ? "ncm-hit-row" : "ncm-hit-box");
    return;
  }

  if (box.querySelector(".ncm-marker")) return;
  const marker = buildMarker(membersFromHits(hits), style, row ? "ncm-title-end" : "");
  if (row) {
    const titleCell = article.closest("td") || row.firstElementChild;
    titleCell.classList.add("ncm-holder");
    titleCell.appendChild(marker);
    // 긴 제목이 마커 밑으로 들어가지 않도록 마커 폭만큼 오른쪽 여백 확보
    const w = Math.ceil(marker.getBoundingClientRect().width);
    if (w) {
      titleCell.style.setProperty("padding-right", w + 14 + "px", "important");
      titleCell.setAttribute("data-ncm-pad", "1");
    }
  } else {
    article.parentNode.appendChild(marker);
  }
}

// 앨범형(썸네일) 글
function renderForAlbum(img, hits, style) {
  if (style === "bg") {
    (img.closest("li") || img.parentElement || img).classList.add("ncm-hit-box");
    return;
  }
  if (img.querySelector(".ncm-marker")) return;
  const marker = buildMarker(membersFromHits(hits), style, "ncm-album");
  if (getComputedStyle(img).position === "static") img.style.setProperty("position", "relative", "important");
  marker.style.cssText += "position:absolute;left:4px;top:4px;z-index:2;";
  img.appendChild(marker);
}

// ================= 카페 설정 =================
let cafeId = detectPageCafeId();
let category_valid = false; // 등록된 카페일 때만 true
let cafeConfig = { members: [] };

function loadCafeConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["registered_cafes"], (result) => {
      const registry = result.registered_cafes || {};
      const entry = cafeId ? registry[cafeId] : null;
      if (entry) {
        category_valid = true;
        cafeConfig = { members: (entry.members || []).filter((m) => m && m.nickname) };
      } else {
        category_valid = false;
        cafeConfig = { members: [] };
      }
      resolve();
    });
  });
}

// 마커 판정에 영향을 주는 설정(닉네임)이 바뀌었는지 비교하기 위한 값
function cacheSignature() {
  return JSON.stringify(cafeConfig.members.map((m) => [m.nickname, m.imageUrl, m.memberKey]));
}

// 화면에 붙어 있는 마커를 모두 제거
function clearMarks() {
  document.querySelectorAll(".ncm-marker, .ncm-heart-marker, .ncm-design-marker").forEach((el) => el.remove());
  document.querySelectorAll(".ncm-hit-row, .ncm-hit-box, .ncm-liked-row").forEach((el) => {
    el.classList.remove("ncm-hit-row", "ncm-hit-box", "ncm-liked-row");
  });
  document.querySelectorAll("[data-ncm-pad]").forEach((td) => {
    td.style.removeProperty("padding-right");
    td.removeAttribute("data-ncm-pad");
  });
}

// 이 카페에서 확인할 대상: 사용자가 추가한 닉네임들
function buildMarks() {
  return cafeConfig.members.map((m) => ({ nickname: m.nickname, key: m.memberKey || null }));
}

// 팝업에서 카페 등록 정보를 바꾸면 새로고침 없이도 최신값을 반영
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;

  if (changes.registered_cafes) {
    const beforeSig = cacheSignature();
    const wasValid = category_valid;
    loadCafeConfig().then(() => {
      const needRefetch = cacheSignature() !== beforeSig || wasValid !== category_valid;
      if (!needRefetch) return;
      const done = () => {
        clearMarks();
        dont_update.clear();
        if (category_valid) scheduleIframeManipulate(0);
      };
      if (cafeId) {
        chrome.storage.local.remove(String(cafeId), done);
      } else {
        done();
      }
    });
  }

  // 표시 디자인 / 댓글·좋아요 표시 옵션: 캐시는 그대로 두고 화면만 다시 그림
  if (changes.design_style || changes.comment_switch || changes.like_switch) {
    clearMarks();
    dont_update.clear();
    if (category_valid) scheduleIframeManipulate(0);
  }
});

// ================= 카페 주인 댓글 하이라이트 / 페이지 스크립트 이벤트 =================
let cooldown = 0;

setInterval(() => {
  cooldown = 0;
}, 1000 * 60 * 2);

window.addEventListener("FROM_PAGE_SCRIPT", (event) => {
  if (event.detail.data == "menus") {
    iframe_manipulate();

    if (cooldown > 150) {
      cooldown = 0;
      alert(
        '"게시글 마커" 활성화 상태에서 단시간에 대량의 글을 탐색하면, 일시적으로 카페 이용이 거부될 수 있습니다.'
      );
    }
  }
});

window.addEventListener("FROM_PAGE_SCRIPT", (event) => {
  if (event.detail.data == "comments") {
    chrome.storage.local.get(["highlight_switch"], function (result) {
      setTimeout(() => {
        if (result.highlight_switch) {
          waitForThumbs()
            .then((thumbs) => {
              highlight_reply(thumbs);
            })
            .catch((error) => {
              console.error(error);
            });
        }
      }, 2000);
    });
  }
});

function highlight_reply(thumbs) {
  if (!ownerKey) return;
  thumbs.forEach((el) => {
    if (el.href.includes(ownerKey)) {
      el.parentNode.parentNode.style.backgroundColor = "cornsilk";
      el.parentNode.parentNode.className =
        el.parentNode.parentNode.className + " CafeOwner";
    }
  });
}

// ================= 댓글/좋아요 조회 + 표시 =================
const getVisited = () => {
  return new Promise((resolve) => {
    chrome.storage.local.get([String(cafeId)], (result) => {
      // result[cafeId]: [{id, commented, liked, marks}, ...]
      const list = result[String(cafeId)] || [];
      resolve(new Map(list.map((item) => [String(item.id), item])));
    });
  });
};

// 성공하면 { ok: true, data }, 통신 실패면 { ok: false, data: [] }
function callAPIAsync(articleIds) {
  return new Promise((resolve) => {
    if (!articleIds.length) {
      resolve({ ok: true, data: [] });
      return;
    }
    chrome.runtime.sendMessage(
      { cafeId: cafeId, article_list: articleIds, marks: buildMarks() },
      function (response) {
        if (chrome.runtime.lastError || !response) {
          resolve({ ok: false, data: [] });
          return;
        }
        resolve({ ok: true, data: response.data || [] });
      }
    );
  });
}

let dont_update = new Set(); // 이번 세션에 이미 확인한 글(불필요한 재조회 방지)

function heart_marker(i_article, i_albumimg, current_display_articles) {
  getVisited()
    .then((visited_map) => {
      const willupdate = difference_Set(new Set(current_display_articles), new Set(visited_map.keys()));
      const toFetch = [...difference_Set(willupdate, dont_update)];

      // 응답을 기다리는 동안 같은 글을 또 조회하지 않도록 미리 표시
      const past = dont_update.size;
      dont_update = union_Set(dont_update, new Set(toFetch));
      cooldown += Math.max(0, dont_update.size - past);

      return callAPIAsync(toFetch).then((res) => {
        if (!res.ok) {
          // 통신 실패: 다음 번에 다시 시도할 수 있게 되돌린다
          toFetch.forEach((id) => dont_update.delete(id));
        }
        const replied_map = new Map(res.data.map((item) => [String(item.id), item]));
        console.log(`[단이봤] 글 ${current_display_articles.length}개 중 새로 조회 ${toFetch.length}개 (통신 ${res.ok ? "성공" : "실패"}), 표시 대상 ${replied_map.size + visited_map.size}개`);

        chrome.storage.local.get(["comment_switch", "like_switch", "design_style"], (settings) => {
          const style = ["photo", "check", "bg"].includes(settings.design_style) ? settings.design_style : "check";
          const commentOn = settings.comment_switch !== false; // 기본값 true
          const likeOn = settings.like_switch !== false; // 기본값 true

          // 글 하나에서 표시 대상이 되는 마크들(추가한 닉네임 중 댓글/좋아요한 사람들)
          const hitsFor = (id) => {
            const entry = replied_map.get(id) || visited_map.get(id);
            if (!entry) return [];
            return (entry.marks || []).filter((m) => m.n && ((m.c && commentOn) || (m.l && likeOn)));
          };

          i_article.forEach((article) => {
            const id = getArticleIdFromUrl(article.href);
            if (!id) return;
            const hits = hitsFor(id);
            if (hits.length) renderForArticle(article, hits, style);
          });

          i_albumimg.forEach((img) => {
            const id = getArticleIdFromUrl(img.href);
            if (!id) return;
            const hits = hitsFor(id);
            if (hits.length) renderForAlbum(img, hits, style);
          });
        });
      });
    })
    .catch((error) => {
      console.error(error);
    });
}

function getArticleIdFromUrl(href) {
  if (!href) return null;
  try {
    const url = new URL(href, location.href);
    const pathMatch = url.pathname.match(/\/articles\/(\d+)/);
    return pathMatch ? pathMatch[1] : url.searchParams.get("articleid");
  } catch (_) {
    return null;
  }
}

function iframe_manipulate() {
  // 옛날 스킨은 이동 후에야 clubid가 URL에 생기므로, 바뀌었으면 설정부터 다시 읽는다
  const detected = detectPageCafeId();
  if (detected && String(detected) !== String(cafeId || "")) {
    cafeId = detected;
    loadCafeConfig().then(() => scheduleIframeManipulate(0));
    return false;
  }
  if (!cafeId || !category_valid) return false;
  if (!cafeConfig.members.length) return false; // 추가한 닉네임이 없으면 확인할 필요 없음

  const targetNode = document.querySelector("#cafe_content") || document.body;
  if (!targetNode) return false;

  // 앨범형 썸네일 링크: a.thumbLink, 또는 "글 링크인데 글자가 없고 이미지를 가진 것"
  const isThumbLink = (a) => {
    if (a.classList.contains("thumbLink")) return true;
    if (a.closest("tr") || (a.textContent || "").trim()) return false;
    if (a.querySelector("img, [style*='background']")) return true;
    try { return getComputedStyle(a).backgroundImage !== "none"; } catch (_) { return false; }
  };

  const links = [...targetNode.querySelectorAll('a.thumbLink, a.article, a[href*="/articles/"], a[href*="articleid="]')]
    .filter((a) => getArticleIdFromUrl(a.href));

  const i_albumimg = links.filter(isThumbLink);
  const albumSet = new Set(i_albumimg);
  const albumIds = new Set(i_albumimg.map((a) => getArticleIdFromUrl(a.href)));
  const seen = new Set();
  const i_article = links.filter((link) => {
    const id = getArticleIdFromUrl(link.href);
    if (albumSet.has(link) || seen.has(id)) return false;
    // 앨범형 게시판: 이미지 위에만 표시하고 제목 옆에는 표시하지 않음
    if (albumIds.has(id) && !link.closest("tr")) return false;
    seen.add(id);
    return true;
  });

  const current_display_articles = [...new Set([...i_article, ...i_albumimg].map((a) => getArticleIdFromUrl(a.href)))];
  if (!current_display_articles.length) return false;

  chrome.storage.local.get(["comment_switch", "like_switch"], function (result) {
    const commentOn = result.comment_switch !== false; // 기본값 true
    const likeOn = result.like_switch !== false; // 기본값 true
    if (commentOn || likeOn) {
      heart_marker(i_article, i_albumimg, current_display_articles);
    }
  });
}

// ================= 페이지 이동 / 뒤로가기 대응 =================
// 네이버 카페는 메뉴 이동이나 뒤로가기 시 문서를 새로 로드하지 않고
// 화면 내용만 스크립트로 갈아끼운다. 그래서
// 1) 문서 전체의 DOM 변화를 감시해서 새 글 링크가 나타나면 마커를 다시 적용하고
// 2) 주소가 바뀌었는지 주기적으로 확인한다.
//    (content script는 격리된 공간에서 돌아서, 페이지가 부르는 history.pushState를 가로챌 수 없다)

let manipulateDebounceTimer = null;
function scheduleIframeManipulate(delay = 250) {
  clearTimeout(manipulateDebounceTimer);
  manipulateDebounceTimer = setTimeout(() => {
    iframe_manipulate();
  }, delay);
}

const ARTICLE_SELECTOR = '.article-table, .article, .thumbLink, a[href*="/articles/"], a[href*="articleid="]';

function observeArticleListChanges() {
  const observer = new MutationObserver((mutations) => {
    const relevant = mutations.some((m) =>
      [...m.addedNodes].some(
        (n) =>
          n.nodeType === 1 &&
          !(n.classList && n.classList.contains("ncm-marker")) &&
          (n.matches?.(ARTICLE_SELECTOR) || n.querySelector?.(ARTICLE_SELECTOR))
      )
    );
    if (relevant) scheduleIframeManipulate();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
}

function observeUrlChanges() {
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    dont_update.clear();
    scheduleIframeManipulate(300);
  }, 500);
}

// 페이지 스크립트(script.js) 주입: 목록 API 응답을 감지해 이벤트를 보낸다
var s = document.createElement("script");
s.src = chrome.runtime.getURL("script.js");
s.onload = function () {
  this.remove();
};
(document.head || document.documentElement).appendChild(s);

function waitForIframeDoc(selector = "#cafe_main", timeout = 5000) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();

    const check = () => {
      const iframe = document.body.querySelector(selector);
      if (iframe && iframe.contentWindow && iframe.contentWindow.document) {
        resolve(iframe.contentWindow.document);
      } else if (Date.now() - startTime > timeout) {
        reject(new Error("iframe document not available within timeout"));
      } else {
        setTimeout(check, 200); // 200ms 단위로 다시 체크
      }
    };

    check();
  });
}


const waitForThumbs = async () => {
  let st = document.createElement("style");
  st.innerText = `
    .CommentItem.CafeOwner::before {
      width: 858px;
      content: "";
      position: absolute;
      top: 0;
      bottom: 0;
      left: -29px;
      border-radius: 25px;
      right: -29px;
      background-color: cornsilk;
    }
    
    .CommentItem.CommentItem--reply.CafeOwner  {
      padding-left: 0 !important;
      margin-left: 46px;
    }
    `;

  try {
    // 옛날 스킨은 #cafe_main iframe 안에, 새 화면은 현재 문서에 댓글이 있다
    let iframeDoc;
    try {
      iframeDoc = await waitForIframeDoc("#cafe_main", 1500);
    } catch (_) {
      iframeDoc = document;
    }
    iframeDoc.head.appendChild(st);

    return new Promise((resolve) => {
      const thumbs = iframeDoc.querySelectorAll(".comment_thumb");
      if (thumbs.length > 0) {
        resolve(thumbs);
      } else {
        const intervalId = setInterval(() => {
          const updatedThumbs = iframeDoc.querySelectorAll(".comment_thumb");
          if (updatedThumbs.length > 0) {
            clearInterval(intervalId);
            resolve(updatedThumbs);
          }
        }, 1000);
      }
    });
  } catch (err) {
    console.error("iframe 로딩 실패:", err);
    throw err;
  }
};



loadCafeConfig().then(() => {
  iframe_manipulate();
  observeArticleListChanges();
  observeUrlChanges();
});
