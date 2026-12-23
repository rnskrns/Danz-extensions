chrome.runtime.onInstalled.addListener(function (details) {
  if (details.reason == "install") {
    console.log("Thank you for download 단이봤!");
    chrome.storage.local.set({
      highlight_switch: true,
      comment_switch: true,
      like_switch: true,
      gray_read_switch: true, // 읽은 글 제목 회색
      comment_up_switch: true, // 댓글 입력창을 댓글 목록 위로
      dark_switch: false, // 다크모드
      design_style: "check", // 마커 표시 디자인: photo(프로필 사진) | check(체크 아이콘) | bg(배경색)
      registered_cafes: {}, // { [cafeId]: { url, name, members: [{nickname, emoji}] } }
    }, seedDefaultCafe);
  }
  if (details.reason == "update") {
    console.log("확장프로그램이 업데이트 되었습니다.");

    /* 
        chrome.tabs.create({
          //패치노트 url
          url: "https://github.com/mauserne/Naver-cafe-Marker/releases",
          selected: true,
          active: true,
        });
         */

    // 캐쉬(카페별 방문/좋아요 기록)만 초기화. 등록한 카페 목록/설정은 유지!
    dumpData();
    seedDefaultCafe();
  }
});


// ================= 기본 등록: flower509 카페 + 닉네임 "단즈" =================
// 숫자 카페 ID는 사용자 브라우저에서 직접 조회해서 등록한다. (처음 한 번만 — 이후 삭제해도 다시 추가하지 않음)
const DEFAULT_CAFE_URL = "https://cafe.naver.com/flower509";
const DEFAULT_NICKNAME = "단즈";
let seedingPromise = null;

function seedDefaultCafe() {
  if (seedingPromise) return seedingPromise;
  seedingPromise = (async () => {
    const { default_cafe_seeded } = await chrome.storage.local.get("default_cafe_seeded");
    if (default_cafe_seeded) return;
    try {
      const { cafeId, name, url } = await resolveCafeId(DEFAULT_CAFE_URL);
      let info = {};
      try {
        info = (await fetchMemberInfo(cafeId, DEFAULT_NICKNAME)) || {};
      } catch (e) {
        console.warn("기본 닉네임 정보 조회 실패 (닉네임만 등록)", e);
      }
      const { registered_cafes } = await chrome.storage.local.get("registered_cafes");
      const registry = registered_cafes || {};
      if (!registry[cafeId]) registry[cafeId] = { url, name, members: [] };
      const entry = registry[cafeId];
      entry.members = entry.members || [];
      const norm = (v) => String(v || "").normalize("NFC").toLowerCase();
      if (!entry.members.some((m) => norm(m.nickname) === norm(DEFAULT_NICKNAME))) {
        entry.members.push({
          nickname: info.nickname || DEFAULT_NICKNAME,
          imageUrl: info.imageUrl || "",
          memberKey: info.memberKey || "",
          infoTried: true,
        });
      }
      await chrome.storage.local.set({ registered_cafes: registry, default_cafe_seeded: true });
      console.log("[단이봤] 기본 카페/닉네임 등록 완료:", name, DEFAULT_NICKNAME);
    } catch (e) {
      // 네트워크/로그인 문제 등 — 플래그를 남기지 않아 다음 실행(브라우저 시작, 팝업 열기)에 다시 시도
      console.warn("[단이봤] 기본 카페 등록 실패, 나중에 다시 시도합니다:", e && e.message);
    } finally {
      seedingPromise = null;
    }
  })();
  return seedingPromise;
}

chrome.runtime.onStartup.addListener(seedDefaultCafe);

function dumpData() {
  chrome.storage.local.get(null, function (data) {
    // 카페별 방문 캐시는 키가 숫자(cafeId)뿐이다. 설정/읽은 글/북마크 등은 지우지 않는다.
    const keysToRemove = Object.keys(data).filter((k) => /^\d+$/.test(k));

    chrome.storage.local.remove(keysToRemove, function () {
      console.log("방문 캐시 초기화 완료! (등록한 카페, 설정, 읽은 글, 북마크는 유지됩니다)");

      const defaults = {
        highlight_switch: true,
        comment_switch: true,
        like_switch: true,
        gray_read_switch: true,
        comment_up_switch: true,
        dark_switch: false,
        design_style: "check",
        registered_cafes: {},
      };
      chrome.storage.local.get(Object.keys(defaults), (result) => {
        const patch = {};
        Object.keys(defaults).forEach((k) => {
          if (result[k] === undefined) patch[k] = defaults[k];
        });
        if (Object.keys(patch).length) {
          chrome.storage.local.set(patch);
        }
      });
    });
  });
}

chrome.storage.local.getBytesInUse(null, function (bytes) {
  let kb = bytes / 1024;
  let mb = kb / 1024;
  console.log(
    "Local storage used by extension: " + kb.toFixed(2) + " kB, " + mb.toFixed(2) + " MB"
  );
});

// ================= 카페 링크 -> 카페 ID 해석 =================

function extractCafeNameFromHtml(html) {
  const m = html.match(/<title>([^<]*)<\/title>/);
  if (m) {
    return m[1].replace(/\s*:\s*네이버\s*카페\s*$/, "").trim();
  }
  return null;
}

// ---- 인코딩 자동 판별 ----
// 네이버 카페 관련 페이지들은 엔드포인트마다 EUC-KR/UTF-8이 섞여있어서,
// 둘 다 디코딩해본 뒤 "깨지지 않은" 쪽을 자동으로 고른다.
function looksGarbled(str) {
  if (!str) return true;
  if (/\uFFFD/.test(str)) return true; // 디코딩 실패시 나타나는 대체 문자(U+FFFD)
  // EUC-KR을 UTF-8로(혹은 그 반대로) 잘못 해석하면 라틴 확장/기호 영역 문자가 연속으로 뭉쳐 나온다
  const suspicious = (str.match(/[\u0080-\u00FF\u2010-\u2BFF]/g) || []).length;
  return suspicious > str.length * 0.12;
}

function hangulRatio(str) {
  const hangul = (str.match(/[\uAC00-\uD7A3]/g) || []).length;
  const total = str.replace(/\s/g, "").length || 1;
  return hangul / total;
}

function pickBetterDecoded(a, b) {
  const aGarbled = looksGarbled(a);
  const bGarbled = looksGarbled(b);
  if (aGarbled && !bGarbled) return b;
  if (!aGarbled && bGarbled) return a;
  return hangulRatio(a) >= hangulRatio(b) ? a : b;
}

function decodeBufferSmart(buffer) {
  const utf8 = new TextDecoder("utf-8").decode(buffer);
  let euckr = "";
  try {
    euckr = new TextDecoder("euc-kr").decode(buffer);
  } catch (e) {
    return utf8;
  }
  return pickBetterDecoded(utf8, euckr);
}

async function fetchTextSmart(url, options) {
  const resp = await fetch(url, options);
  const buffer = await resp.arrayBuffer();
  return decodeBufferSmart(buffer);
}

async function fetchCafeName(cafeId, fallbackName) {
  try {
    const decoded = await fetchTextSmart(`https://cafe.naver.com/CafeProfileView.nhn?clubid=${cafeId}`);
    const name = extractCafeNameFromHtml(decoded);
    if (name) return name;
  } catch (e) {
    console.warn("카페 이름 조회 실패", e);
  }
  return fallbackName;
}

async function resolveCafeId(inputUrl) {
  let url;
  try {
    url = new URL(inputUrl.trim());
  } catch (e) {
    throw new Error("올바른 URL 형식이 아닙니다.");
  }

  if (!/(^|\.)cafe\.naver\.com$/.test(url.hostname)) {
    throw new Error("네이버 카페(cafe.naver.com) 링크만 등록할 수 있습니다.");
  }

  // 1) URL 경로에 clubid가 바로 포함된 경우 (예: /ca-fe/cafes/12345678/articles/1)
  let m = url.pathname.match(/\/cafes\/(\d{4,})/);
  if (m) {
    const cafeId = m[1];
    const name = await fetchCafeName(cafeId, url.href);
    return { cafeId, name, url: url.href };
  }

  // 2) 쿼리스트링에 clubid가 포함된 경우 (구버전 링크)
  const clubidParam = url.searchParams.get("clubid");
  if (clubidParam) {
    const cafeId = clubidParam;
    const name = await fetchCafeName(cafeId, url.href);
    return { cafeId, name, url: url.href };
  }

  // 3) 카페 대문/닉네임 URL인 경우 -> 페이지를 직접 요청해서 clubid 추출
  const html = await fetchTextSmart(url.href, { credentials: "include" });

  const patterns = [
    /"clubId"\s*:\s*"?(\d{4,})"?/,
    /g_sClubId\s*=\s*['"](\d{4,})['"]/,
    /clubid=(\d{4,})/i,
    /cafes\/(\d{4,})\//,
  ];

  for (const p of patterns) {
    const found = html.match(p);
    if (found) {
      const cafeId = found[1];
      let name = extractCafeNameFromHtml(html);
      if (!name || looksGarbled(name)) {
        // 대문 페이지에서 이름 추출이 애매하면 CafeProfileView(EUC-KR 전용 레거시 페이지)에서 재시도
        name = await fetchCafeName(cafeId, name || url.pathname.replace(/^\//, "") || url.href);
      }
      return { cafeId, name, url: url.href };
    }
  }

  throw new Error("카페 ID를 찾을 수 없습니다. 카페 메인 페이지 링크로 다시 시도해주세요.");
}

chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
  console.log(
    sender.tab ? "from a content script:" + sender.tab.url : "from the extension"
  );

  if (request.action === "resolveCafeLink" && request.url) {
    resolveCafeId(request.url)
      .then((result) => {
        sendResponse({ success: true, ...result });
      })
      .catch((err) => {
        sendResponse({ success: false, error: err.message });
      });
    return true; // 비동기 응답
  }

  if (request.action === "ensureDefaults") {
    seedDefaultCafe().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (request.action === "resolveMember") {
    fetchMemberInfo(request.cafeId, request.nickname).then((info) => sendResponse(info));
    return true;
  }

  if (request.action === "getBookmarkMetadata") {
    fetchBookmarkMetadata(request.cafeId, request.articleId).then((data) => sendResponse({ data }));
    return true;
  }

  if (request.cafeId && request.article_list) {
    const cafeId = String(request.cafeId);
    checkMarks(cafeId, request.article_list, request.marks || [])
      .then((responseData) => {
        sendResponse({ data: responseData });
        saveVisitCache(cafeId, responseData);
        fillMissingMemberInfo(cafeId, responseData);
      })
      .catch((error) => {
        console.error("[마커 확인 실패]", error);
        sendResponse({ data: [] });
      });
    return true;
  }
});


// ================= 게시글 마커: 댓글/좋아요 확인 =================
function normalizeNick(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// 응답 JSON 안에서 닉네임/멤버키를 가진 모든 객체를 모은다.
// 네이버 API는 작성자 이름을 nick / nickname / nickName / writerNickname 등으로 제각각 주기 때문에
// 키 이름에 "nick"이 들어간 문자열 값을 모두 닉네임으로 본다.
function collectUsers(value, output = []) {
  if (!value || typeof value !== "object") return output;
  if (Array.isArray(value)) {
    value.forEach((item) => collectUsers(item, output));
    return output;
  }
  const nicks = [];
  let memberKey = null;
  let image = "";
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string" && /nick/i.test(k) && v) nicks.push(v);
    else if (/^(writer)?member(key|id)$/i.test(k) && v && typeof v !== "object") memberKey = String(v);
    else if (typeof v === "string" && /image/i.test(k) && /^https?:\/\//i.test(v)) image = image || v;
    else if (/image/i.test(k) && v && typeof v === "object" && typeof v.url === "string") image = image || v.url;
  }
  if (image) image = image.replace(/&amp;/g, "&");
  if (/cafe_profile_77\.png/.test(image)) image = "";
  if (nicks.length || memberKey) output.push({ nicknames: nicks, memberKey, image });
  Object.values(value).forEach((child) => collectUsers(child, output));
  return output;
}

// marks: [{ nickname, key? }]  (key = 멤버키, nickname = 추가한 닉네임)
async function checkMarks(cafeId, articleIds, marks) {
  if (!articleIds.length || !marks.length) return [];

  const watch = marks
    .map((m) => ({ nickname: normalizeNick(m.nickname), key: m.key || null, raw: m.nickname || "" }))
    .filter((m) => m.nickname || m.key);
  if (!watch.length) return [];

  const results = await Promise.all(
    articleIds.map(async (articleId) => {
      try {
        const res = await fetch(
          `https://apis.naver.com/cafe-web/cafe-articleapi/v2/cafes/${cafeId}/articles/${articleId}/comments?cafe_bot=true`,
          { credentials: "include" }
        );
        const json = await res.json();
        const result = (json && json.result) || {};

        const commentsRoot = result.comments || result.commentList || {};
        const comments = Array.isArray(commentsRoot) ? commentsRoot : commentsRoot.items || commentsRoot.list || [];
        const likesRoot = result.likeItUsers || result.likeUsers || (result.likeIt && result.likeIt.users) || [];
        const likes = Array.isArray(likesRoot) ? likesRoot : likesRoot.items || likesRoot.list || [];

        const commentUsers = collectUsers(comments);
        const likeUsers = collectUsers(likes);

        const hit = [];
        watch.forEach((w) => {
          const matches = (u) =>
            (w.key && u.memberKey && String(u.memberKey) === String(w.key)) ||
            (w.nickname && u.nicknames.some((n) => normalizeNick(n) === w.nickname));
          const cu = commentUsers.filter(matches);
          const lu = likeUsers.filter(matches);
          const c = cu.length > 0;
          const l = lu.length > 0;
          if (c || l) {
            const found = [...cu, ...lu];
            const image = (found.find((u) => u.image) || {}).image || "";
            const mkey = (found.find((u) => u.memberKey) || {}).memberKey || "";
            hit.push({ c, l, n: !!w.nickname, nick: w.raw, image, memberKey: mkey });
          }
        });

        if (!hit.length) return null;
        return {
          id: String(articleId),
          commented: hit.some((h) => h.c),
          liked: hit.some((h) => h.l),
          marks: hit,
        };
      } catch (e) {
        return null;
      }
    })
  );

  return results.filter(Boolean);
}

// 댓글/좋아요 응답에서 확인된 프로필 사진·멤버키를, 아직 비어 있는 멤버에게 채워 넣는다
function fillMissingMemberInfo(cafeId, items) {
  const found = new Map(); // 정규화 닉네임 -> { image, memberKey }
  items.forEach((item) =>
    (item.marks || []).forEach((m) => {
      if (!m.nick || (!m.image && !m.memberKey)) return;
      const key = normalizeNick(m.nick);
      const cur = found.get(key) || {};
      found.set(key, { image: cur.image || m.image || "", memberKey: cur.memberKey || m.memberKey || "" });
    })
  );
  if (!found.size) return;

  chrome.storage.local.get(["registered_cafes"], (result) => {
    const registry = result.registered_cafes || {};
    const entry = registry[cafeId];
    if (!entry || !entry.members) return;
    let changed = false;
    entry.members.forEach((member) => {
      const info = found.get(normalizeNick(member.nickname));
      if (!info) return;
      if (!member.imageUrl && info.image) { member.imageUrl = info.image; changed = true; }
      if (!member.memberKey && info.memberKey) { member.memberKey = info.memberKey; changed = true; }
    });
    if (changed) chrome.storage.local.set({ registered_cafes: registry });
  });
}

function saveVisitCache(cafeId, newItems) {
  if (!newItems.length) return;
  chrome.storage.local.get([cafeId], (result) => {
    const old = result[cafeId] || [];
    const seen = new Set(old.map((item) => String(item.id)));
    const merged = old.concat(newItems.filter((item) => !seen.has(String(item.id))));
    chrome.storage.local.set({ [cafeId]: merged });
  });
}

// ================= 북마크: 글 작성일/조회수/작성자 조회 =================
async function fetchBookmarkMetadata(cafeId, articleId) {
  cafeId = String(cafeId || "");
  articleId = String(articleId || "");
  if (!/^\d+$/.test(cafeId) || !/^\d+$/.test(articleId)) return null;
  try {
    const response = await fetch(
      `https://apis.naver.com/cafe-web/cafe-articleapi/v3/cafes/${cafeId}/articles/${articleId}`,
      { credentials: "include" }
    );
    if (!response.ok) return null;
    const json = await response.json();
    const item =
      (json && json.result && (json.result.article || json.result)) ||
      (json && json.message && json.message.result && json.message.result.article) ||
      null;
    if (!item) return null;
    const writer = item.writer || item.writerInfo || {};
    return {
      writeDate: item.writeDate || item.createDate || item.writeDateTimestamp || "",
      views: item.readCount ?? item.viewCount ?? item.hitCount ?? "",
      writer: writer.nick || writer.nickname || item.writerNick || "",
    };
  } catch (e) {
    return null;
  }
}


// ================= 닉네임 -> 멤버키/프로필 사진 조회 =================
async function fetchMemberInfo(cafeId, nickname) {
  const ts = Date.now();
  const cleanNick = String(nickname || "").trim();
  let memberKey = null;
  let imageUrl = "";
  let actualNickname = cleanNick;
  if (!cafeId || !cleanNick) return { memberKey, imageUrl, nickname: actualNickname };

  const same = (a) => normalizeNick(a) === normalizeNick(cleanNick);
  const applyWriter = (writer) => {
    if (!writer) return false;
    const writerNickname = writer.nickname || writer.nickName || writer.nick || writer.writerNickname || writer.name;
    if (!same(writerNickname)) return false;
    memberKey = writer.memberKey || writer.writerMemberKey || writer.memberId || writer.id || memberKey;
    actualNickname = writerNickname || actualNickname;
    const img =
      writer.profileImageUrl || writer.profileImageURL || writer.imageUrl || writer.imageURL ||
      (writer.image && (writer.image.url || writer.image.thumbnail));
    if (img) imageUrl = String(img).replace(/&amp;/g, "&");
    return true;
  };
  const okImg = (u) => u && !String(u).includes("cafe_profile_77.png");

  try {
    // 1) 작성자 검색으로 멤버키/프로필 찾기
    const searchUrl = `https://apis.naver.com/cafe-web/cafe-search-api/v1.0/cafes/${cafeId}/search/articles?query=${encodeURIComponent(cleanNick)}&perPage=15&page=1&menuId=0&searchBy=3&views=MEMBER_LEVEL%2CCOUNT%2CSALE_INFO%2CCAFE_MENU&cafe_bot=true&t=${ts}`;
    const searchRes = await fetch(searchUrl, { credentials: "include" });
    if (searchRes.ok) {
      const data = await searchRes.json();
      const articles =
        (data && data.result && (data.result.articleList || (data.result.searchResult && data.result.searchResult.articleList) || data.result.items)) || [];
      const getWriter = (a) => {
        const item = (a && a.item) || a || {};
        return item.writerInfo || item.writer || (a && (a.writerInfo || a.writer)) || {};
      };
      const target = articles.find((a) => {
        const w = getWriter(a);
        return same(w.nickname || w.nickName || w.nick || w.writerNickname);
      });
      if (target) applyWriter(getWriter(target));
    }

    // 2) 못 찾으면 최근 글 목록에서 찾기
    if (!memberKey) {
      const recentRes = await fetch(
        `https://apis.naver.com/cafe-web/cafe2/ArticleListV2.json?search.clubid=${cafeId}&search.queryType=lastarticle&search.perPage=100&t=${ts}`,
        { credentials: "include" }
      );
      if (recentRes.ok) {
        const data = await recentRes.json();
        const list = (data && data.message && data.message.result && data.message.result.articleList) || [];
        list.find((a) =>
          applyWriter(
            a.writerInfo || a.writer || {
              nickname: a.writerNickname || a.nickname,
              memberKey: a.memberKey || a.writerMemberKey,
              profileImageUrl: a.profileImageUrl || a.writerProfileImageUrl,
            }
          )
        );
      }
    }

    // 3) 멤버키로 프로필 사진 조회
    if (memberKey) {
      const profRes = await fetch(
        `https://apis.naver.com/cafe-web/cafe-cafeinfo-api/v3.0/cafes/${cafeId}/members/${memberKey}/profiles?cafe_bot=true&t=${ts}`,
        { credentials: "include" }
      );
      if (profRes.ok) {
        const pd = await profRes.json();
        const r = (pd && pd.result) || {};
        const profile = r.memberProfile || r.profile || r;
        const found = profile.profileImageUrl || profile.profileImageURL || profile.circleProfileImageURL || profile.imageUrl || profile.imageURL;
        if (okImg(found)) imageUrl = String(found).replace(/&amp;/g, "&");
      }
      if (!okImg(imageUrl)) {
        const legacyRes = await fetch(
          `https://apis.naver.com/cafe-web/cafe-mobile/CafeMemberProfile?cafeId=${cafeId}&memberKey=${encodeURIComponent(memberKey)}&requestFrom=A&t=${ts}`,
          { credentials: "include" }
        );
        if (legacyRes.ok) {
          const ld = await legacyRes.json();
          const legacy = (ld && ld.message && ld.message.result) || {};
          const li = legacy.profileImageURL || legacy.profileImageUrl || legacy.circleProfileImageURL;
          if (okImg(li)) imageUrl = String(li).replace(/&amp;/g, "&");
          actualNickname = legacy.nickname || legacy.nickName || actualNickname;
          memberKey = legacy.memberKey || memberKey;
        }
      }
    }
  } catch (e) {
    console.warn("[멤버 정보 조회 실패]", e);
  }

  if (!okImg(imageUrl)) imageUrl = "";
  return { memberKey, imageUrl, nickname: actualNickname };
}
