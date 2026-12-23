const modal = document.querySelector(".modal");

function showModal() {
  modal.className = "modal show";
}

// 공통 스위치 바인딩 (댓글 하이라이트 / 게시글마커-댓글 / 게시글마커-좋아요)
function bindSwitch(selector, storageKey, defaultOn = false, needsRefresh = true) {
  const $el = document.querySelector(selector);

  chrome.storage.local.get([storageKey], function (result) {
    const saved = result[storageKey];
    if (saved === undefined ? defaultOn : saved) {
      $el.classList.add("actived-already");
    }
  });

  $el.onclick = () => {
    if ($el.classList.contains("actived-already") && !$el.classList.contains("active")) {
      $el.classList.remove("actived-already");
      $el.classList.add("active");
    }

    $el.classList.toggle("active");

    const isOn = $el.classList.contains("active");
    chrome.storage.local.set({ [storageKey]: isOn });
    if (needsRefresh) showModal();
  };
}

// 댓글 하이라이트 스위치
bindSwitch(".highlightSwitch", "highlight_switch");

// 게시글 마커 - 댓글 남긴 글 표시 스위치
bindSwitch(".commentSwitch", "comment_switch");

// 게시글 마커 - 좋아요 누른 글 표시 스위치
bindSwitch(".likeSwitch", "like_switch");

// 게시글 마커 - 표시 디자인 선택 (photo / check / bg, 바로 적용)
const DESIGN_KEY = "design_style";
const $designOptions = document.querySelectorAll(".designOption");
function selectDesign(style) {
  $designOptions.forEach((btn) => btn.classList.toggle("selected", btn.dataset.style === style));
}
chrome.storage.local.get([DESIGN_KEY], (result) => {
  const saved = result[DESIGN_KEY];
  selectDesign(["photo", "check", "bg"].includes(saved) ? saved : "check");
});
$designOptions.forEach((btn) => {
  btn.onclick = () => {
    selectDesign(btn.dataset.style);
    chrome.storage.local.set({ [DESIGN_KEY]: btn.dataset.style });
  };
});

// 편의 기능 스위치 (읽은 글 회색 / 댓글 입력창 위로) - 기본값 켜짐
bindSwitch(".darkSwitch", "dark_switch", false, false); // 바로 적용되므로 새로고침 안내 없음
bindSwitch(".grayReadSwitch", "gray_read_switch", true, false);
bindSwitch(".commentUpSwitch", "comment_up_switch", true, false);

// ================= 등록된 카페 관리 =================

const $cafeUrlInput = document.querySelector(".cafeUrlInput");
const $addCafeBtn = document.querySelector(".addCafeBtn");
const $addCafeError = document.querySelector(".addCafeError");
const $cafeList = document.querySelector(".cafeList");
const $cafeItemTemplate = document.querySelector(".cafeItemTemplate");

function getRegisteredCafes() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["registered_cafes"], (result) => {
      resolve(result.registered_cafes || {});
    });
  });
}

function saveRegisteredCafes(registry) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ registered_cafes: registry }, resolve);
  });
}

function renderCafeList(registry) {
  $cafeList.innerHTML = "";
  const ids = Object.keys(registry);

  if (ids.length === 0) {
    const empty = document.createElement("p");
    empty.className = "emptyHint";
    empty.textContent = "등록된 카페가 없습니다. 위에 카페 링크를 붙여넣고 등록해주세요.";
    $cafeList.appendChild(empty);
    return;
  }

  ids.forEach((cafeId) => {
    const entry = registry[cafeId];
    const node = $cafeItemTemplate.content.firstElementChild.cloneNode(true);
    node.dataset.cafeId = cafeId;

    node.querySelector(".cafeName").textContent = entry.name || cafeId;

    // ---- 닉네임(멤버) 추가/삭제/이모지 변경 ----
    const memberListEl = node.querySelector(".memberList");
    const memberNickInput = node.querySelector(".memberNickInput");

    function renderMembers() {
      memberListEl.innerHTML = "";
      const members = entry.members || [];
      if (!members.length) {
        const empty = document.createElement("div");
        empty.className = "memberEmpty";
        empty.textContent = "추가한 닉네임이 없습니다.";
        memberListEl.appendChild(empty);
        return;
      }
      members.forEach((m, idx) => {
        const row = document.createElement("div");
        row.className = "memberRow";

        const name = document.createElement("span");
        name.className = "memberName";
        name.textContent = m.nickname;
        name.title = m.nickname;

        const del = document.createElement("button");
        del.type = "button";
        del.className = "removeMemberBtn";
        del.textContent = "✕";
        del.title = "삭제";
        del.onclick = async () => {
          const registryNow = await getRegisteredCafes();
          if (!registryNow[cafeId]) return;
          registryNow[cafeId].members = (registryNow[cafeId].members || []).filter((_, i) => i !== idx);
          await saveRegisteredCafes(registryNow);
          renderCafeList(registryNow);
        };

        row.append(name, del);
        memberListEl.appendChild(row);
      });
    }

    async function addMember() {
      const nickname = memberNickInput.value.trim();
      if (!nickname) return;
      const registryNow = await getRegisteredCafes();
      if (!registryNow[cafeId]) return;
      const members = registryNow[cafeId].members || [];
      const norm = nickname.normalize("NFC").toLowerCase();
      if (members.some((m) => String(m.nickname).normalize("NFC").toLowerCase() === norm)) {
        memberNickInput.value = "";
        return;
      }
      const addBtn = node.querySelector(".addMemberBtn");
      addBtn.disabled = true;
      addBtn.textContent = "확인 중...";
      // 프로필 사진/멤버키 조회 (실패해도 닉네임은 그대로 추가)
      const info = await resolveMember(cafeId, nickname);
      const latest = await getRegisteredCafes();
      if (!latest[cafeId]) return;
      const list = latest[cafeId].members || [];
      list.push({
        nickname: info.nickname || nickname,
        imageUrl: info.imageUrl || "",
        memberKey: info.memberKey || "",
        infoTried: true,
      });
      latest[cafeId].members = list;
      await saveRegisteredCafes(latest);
      renderCafeList(latest);
    }

    node.querySelector(".addMemberBtn").onclick = addMember;
    memberNickInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") addMember();
    });
    renderMembers();

    node.querySelector(".removeCafeBtn").onclick = async () => {
      const registryNow = await getRegisteredCafes();
      delete registryNow[cafeId];
      await saveRegisteredCafes(registryNow);
      showModal();
      renderCafeList(registryNow);
    };

    const $refreshBtn = node.querySelector(".refreshCafeBtn");
    $refreshBtn.onclick = async () => {
      const registryNow = await getRegisteredCafes();
      const current = registryNow[cafeId];
      if (!current) return;

      $refreshBtn.disabled = true;
      $refreshBtn.classList.add("spinning");

      chrome.runtime.sendMessage(
        { action: "resolveCafeLink", url: current.url || `https://cafe.naver.com/CafeProfileView.nhn?clubid=${cafeId}` },
        async (response) => {
          $refreshBtn.disabled = false;
          $refreshBtn.classList.remove("spinning");

          if (!response || !response.success) return;

          const registryAfter = await getRegisteredCafes();
          if (!registryAfter[cafeId]) return;
          registryAfter[cafeId].name = response.name;
          await saveRegisteredCafes(registryAfter);
          renderCafeList(registryAfter);
        }
      );
    };

    $cafeList.appendChild(node);
  });
}

getRegisteredCafes().then(renderCafeList);

async function addCafe() {
  const url = $cafeUrlInput.value.trim();
  $addCafeError.textContent = "";
  if (!url) return;

  $addCafeBtn.disabled = true;
  const originalLabel = $addCafeBtn.textContent;
  $addCafeBtn.textContent = "확인 중...";

  chrome.runtime.sendMessage({ action: "resolveCafeLink", url }, async (response) => {
    $addCafeBtn.disabled = false;
    $addCafeBtn.textContent = originalLabel;

    if (chrome.runtime.lastError) {
      $addCafeError.textContent = "확장프로그램과 통신할 수 없습니다. 다시 시도해주세요.";
      return;
    }

    if (!response || !response.success) {
      $addCafeError.textContent = (response && response.error) || "카페를 찾을 수 없습니다.";
      return;
    }

    const registry = await getRegisteredCafes();

    if (registry[response.cafeId]) {
      $addCafeError.textContent = "이미 등록된 카페입니다.";
      return;
    }

    registry[response.cafeId] = {
      url: response.url,
      name: response.name,
      members: [],
    };

    await saveRegisteredCafes(registry);
    $cafeUrlInput.value = "";
    showModal();
    renderCafeList(registry);
  });
}

$addCafeBtn.onclick = addCafe;

$cafeUrlInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addCafe();
});


// 닉네임 -> 프로필 사진/멤버키 (background에서 조회)
function resolveMember(cafeId, nickname) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ action: "resolveMember", cafeId, nickname }, (res) => {
      if (chrome.runtime.lastError || !res) resolve({});
      else resolve(res);
    });
  });
}

// 예전에 추가해서 프로필 정보가 없는 닉네임은 한 번 조회해서 채워 넣는다
async function backfillMemberInfo() {
  const registry = await getRegisteredCafes();
  for (const cafeId of Object.keys(registry)) {
    for (const m of registry[cafeId].members || []) {
      if (m.imageUrl) continue;
      const info = await resolveMember(cafeId, m.nickname);
      const latest = await getRegisteredCafes();
      const target = latest[cafeId] && (latest[cafeId].members || []).find((x) => x.nickname === m.nickname);
      if (!target) continue;
      target.imageUrl = info.imageUrl || "";
      target.memberKey = info.memberKey || "";
      target.infoTried = true;
      await saveRegisteredCafes(latest);
    }
  }
}
chrome.runtime.sendMessage({ action: "ensureDefaults" }, () => void chrome.runtime.lastError);
backfillMemberInfo();

// ================= 북마크 목록 =================
const $bookmarkList = document.querySelector(".bookmarkList");

function renderBookmarks(items, registry) {
  $bookmarkList.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "memberEmpty";
    empty.textContent = "저장한 글이 없습니다.";
    $bookmarkList.appendChild(empty);
    return;
  }
  items.forEach((item) => {
    const row = document.createElement("div");
    row.className = "bookmarkRow";

    const cafe = document.createElement("span");
    cafe.className = "bookmarkCafe";
    cafe.textContent = (registry[item.cafeId] && registry[item.cafeId].name) || "";

    const link = document.createElement("a");
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = item.title;
    link.title = item.title;

    const del = document.createElement("button");
    del.type = "button";
    del.className = "removeBookmarkBtn";
    del.textContent = "✕";
    del.title = "삭제";
    del.onclick = () => {
      chrome.storage.local.get({ bookmarkedArticles: [] }, (data) => {
        chrome.storage.local.set({
          bookmarkedArticles: data.bookmarkedArticles.filter((b) => b.key !== item.key),
        });
      });
    };

    row.append(cafe, link, del);
    $bookmarkList.appendChild(row);
  });
}

function loadBookmarks() {
  chrome.storage.local.get({ bookmarkedArticles: [], registered_cafes: {} }, (data) => {
    renderBookmarks(data.bookmarkedArticles, data.registered_cafes);
  });
}
loadBookmarks();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.bookmarkedArticles) loadBookmarks();
});
