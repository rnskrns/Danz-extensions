const $ = id => document.getElementById(id);
const keys = ['userId','scan','min','age','unit','enabled'];
const mode = () => document.querySelector('[name=mode]:checked').value;
const say = t => { $('status').textContent = t; };
function renderPreview(p) {
  $('pv').hidden = !p;
  $('list').replaceChildren();
  if (!p) return;
  $('preview-out').textContent = typeof p === 'string' ? p : p.head;
  for (const v of p.items || []) {
    const a = Object.assign(document.createElement('a'),
      { href:`https://vod.sooplive.com/player/${encodeURIComponent(v.no)}`, target:'_blank', title:v.title });
    a.append(Object.assign(document.createElement('span'), { textContent:v.title }),
      Object.assign(document.createElement('b'), { textContent:`${v.views.toLocaleString()}회` }));
    const li = document.createElement('li');
    li.append(a);
    $('list').append(li);
  }
}
const show = () => { const all = mode() === 'all'; $('enabled').disabled = all; if (all) $('enabled').checked = false; $('all-note').hidden = mode() !== 'all'; $('s').hidden = mode() !== 'views'; $('v').hidden = !['views','both'].includes(mode()); $('d').hidden = !['date','both'].includes(mode()); };

async function save() {
  const min = $('min').value === '' ? 1000 : Number($('min').value);
  const cfg = { userId:$('userId').value.trim(), mode:mode(), min,
    scan: $('scan').value === '' ? '' : Math.floor(Number($('scan').value)), age: Math.floor(Number($('age').value)) || 1, unit:$('unit').value, enabled: mode() !== 'all' && $('enabled').checked };
  await chrome.storage.local.set({ cfg, lastRun:0 });
  await chrome.storage.local.remove('preview');
  renderPreview();
}
(async () => {
  const s = await chrome.storage.local.get(['cfg','status','preview']);
  renderPreview(s.preview);
  const cfg = { userId:'', mode:'views', scan:30, min:1000, age:1, unit:'month', enabled:false, ...s.cfg };
  document.querySelector(`[name=mode][value=${cfg.mode}]`).checked = true;
  for (const k of keys) $(k)[k === 'enabled' ? 'checked' : 'value'] = cfg[k];
  $('status').textContent = s.status || '먼저 "대상 미리보기"로 확인해 보세요.';
  show();
  let id = await chrome.runtime.sendMessage({ type:'connect' });
  const now = { ...cfg, ...(await chrome.storage.local.get('cfg')).cfg };
  $('enabled').checked = now.enabled;
  show();
  id ||= now.userId;
  if (!id) {
    // 로그인 확인이 안 되면 보고 있는 방송국 주소에서 읽는다
    const [tab] = await chrome.tabs.query({ active:true, currentWindow:true });
    id = tab?.url?.match(/^https:\/\/www\.sooplive\.com\/station\/([^/?#]+)/)?.[1];
    if (id) { $('userId').value = id; await save(); }
  }
  $('userId').value = id || '';
  $('who').textContent = id ? `@${id}` : '(채널 미감지)';
  $('who').title = id || '';
  if (!id) $('status').textContent = 'SOOP에 로그인하거나 내 다시보기 페이지를 연 뒤 팝업을 다시 열어 주세요.';
})();
document.querySelectorAll('[name=mode]').forEach(r => r.onchange = show);
$('enabled').onchange = async () => { await save(); say($('enabled').checked ? '자동 전환을 켰습니다.' : '자동 전환을 껐습니다.'); };
$('save').onclick = async () => { await save(); $('status').textContent = '저장했습니다.'; };
$('preview').onclick = async () => { await save(); renderPreview('미리보기를 준비 중…'); chrome.runtime.sendMessage({ type:'run', dry:true }); };
$('now').onclick = async () => {
  if (!confirm(mode() === 'all'
    ? '조회수와 관계없이 모든 전체공개 VOD를 구독+로 바꿀까요? 되돌리려면 영상마다 직접 바꿔야 합니다.'
    : '조건에 맞는 전체공개 영상을 구독+로 바꿀까요?')) return;
  await save(); chrome.runtime.sendMessage({ type:'run', dry:false });
};
$('reset').onclick = async () => {
  if (!confirm('기록을 지우면 다시 공개한 영상도 또 구독+로 바뀔 수 있습니다. 지울까요?')) return;
  await chrome.storage.local.remove('done:' + $('userId').value.trim());
  $('status').textContent = '전환 기록을 지웠습니다.';
};
chrome.storage.onChanged.addListener(c => {
  if (c.preview?.newValue) renderPreview(c.preview.newValue);
  if (c.status) $('status').textContent = c.status.newValue; });
