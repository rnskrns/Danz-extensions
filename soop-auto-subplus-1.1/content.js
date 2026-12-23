const counts = new Map();
let timer;

function add(list) {
  for (const v of list || []) {
    const no = v.title_no ?? v.titleNo, c = v.count || {};
    const read = c.vod_read_cnt ?? c.vodReadCnt;
    if (!no || read == null || (v.ucc?.file_type ?? v.ucc?.fileType) !== 'REVIEW') continue;
    const date = String(v.reg_date ?? v.regDate).slice(0, 19).replace(' ', 'T');
    const old = Date.parse(date + '+09:00') < Date.parse('2025-01-14T11:35:00+09:00');
    counts.set(String(no), Number(old ? (c.read_cnt ?? c.readCnt ?? read) || read : read));
  }
  schedule();
}

function render() {
  timer = null;
  // 캐치 화면에는 표시하지 않는다
  if (/\/station\/[^/]+\/catch/.test(location.pathname)) {
    document.querySelectorAll('.soop-plus-count').forEach(el => el.remove());
    return;
  }
  for (const link of document.querySelectorAll('a[href*="/player/"], a[href*="/video/"]')) {
    const n = counts.get(link.href.match(/(?:player|video)\/(\d+)/)?.[1]);
    const box = link.closest('[class*="ThumbnailInfoDetail-module__detail"]')
      ?.querySelector('[class*="ThumbnailMoreInfo-module__moreInfo"]') || link.closest('li');
    if (!box) continue;
    if (n === undefined || /\/catch(\/|\?|$)/.test(link.href)) { box.querySelector('.soop-plus-count')?.remove(); continue; }
    let el = box.querySelector('.soop-plus-count');
    if (!el) {
      el = box.appendChild(document.createElement('div'));
      el.className = 'soop-plus-count';
      el.style.cssText = 'flex-basis:100%;font-size:14px;font-weight:bold;';
    }
    const text = `순수 조회수: ${n.toLocaleString()}`;
    if (el.textContent !== text) el.textContent = text;
  }
}
const schedule = () => { timer ||= setTimeout(render, 150); };

window.addEventListener('message', e => {
  if (e.source !== window || typeof e.data?.soopPlusList !== 'string') return;
  try { const j = JSON.parse(e.data.soopPlusList); add(j.data || j.contents); } catch {}
});
new MutationObserver(schedule).observe(document, { childList:true, subtree:true });

chrome.runtime.sendMessage({ type:'visit' });
setTimeout(async () => {
  const id = location.pathname.match(/\/station\/([^/]+)\/vod/)?.[1];
  if (id && !counts.size) add(await chrome.runtime.sendMessage({ type:'counts', userId:id }));
}, 2000);

// 전환 완료 토스트
function showToast(text) {
  if (!document.body) return addEventListener('DOMContentLoaded', () => showToast(text), { once:true });
  document.getElementById('soop-plus-toast')?.remove();
  const el = document.body.appendChild(document.createElement('div'));
  el.id = 'soop-plus-toast';
  el.setAttribute('role', 'status');
  el.textContent = text;
  el.style.cssText = 'position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:2147483647;' +
    'padding:12px 20px;border-radius:10px;background:#151b2b;color:#fff;font:600 14px/1.5 sans-serif;' +
    'box-shadow:0 4px 16px #0005;white-space:nowrap;';
  setTimeout(() => el.remove(), 5000);
}
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.type === 'toast') { showToast(m.text); reply(true); }
});
chrome.storage.local.get('toast').then(({ toast }) => {
  if (!toast) return;
  chrome.storage.local.remove('toast');
  showToast(toast);
});
