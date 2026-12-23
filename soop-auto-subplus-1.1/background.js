const DEF = { enabled:false, userId:'', mode:'views', scan:30, min:1000, age:1, unit:'month' };
const STB = 'https://stbbs.sooplive.com/vodupload';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let running = false;

const getCfg = async () => ({ ...DEF, ...(await chrome.storage.local.get('cfg')).cfg });
const getDone = async id => (await chrome.storage.local.get('done:' + id))['done:' + id] || {};
const status = text => chrome.storage.local.set({ status: `${new Date().toLocaleString('ko-KR')}\n${text}` });

// 2025-01-14 11:35 이전 영상은 read_cnt를 순수 조회수로 사용 (원본 스크립트와 동일)
function pure(v) {
  const c = v.count || {};
  const old = Date.parse(v.reg_date.replace(' ', 'T') + '+09:00') < Date.parse('2025-01-14T11:35:00+09:00');
  return Number(old ? (c.read_cnt || c.vod_read_cnt) : c.vod_read_cnt) || 0;
}

// 로그인한 계정을 방송국 ID로 자동 연결
async function connect() {
  try {
    const r = await fetch('https://afevent2.sooplive.com/api/get_private_info.php', { credentials:'include' });
    const id = (await r.json())?.CHANNEL?.LOGIN_ID;
    if (!id) return null;
    const cfg = await getCfg();
    if (cfg.userId !== id) {
      // 다른 계정으로 바뀐 경우에만 자동 전환을 끈다
      await chrome.storage.local.set({ cfg: { ...cfg, userId:id, enabled: cfg.userId ? false : cfg.enabled } });
    }
    return id;
  } catch { return null; }
}

async function listPage(userId, page, path = 'all/streamer') {
  const q = new URLSearchParams({ keyword:'', orderby:'reg_date', page, per_page:60,
    field:'title,contents,user_nick,user_id', start_date:'', end_date:'' });
  const r = await fetch(`https://chapi.sooplive.com/api/${encodeURIComponent(userId)}/vods/${path}?${q}`, { credentials:'include', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('목록 조회 실패: HTTP ' + r.status);
  return r.json();
}

// 지난 영상은 뒤쪽 페이지에 있으므로 모든 페이지를 읽는다. 캐치 목록은 읽지 않는다.
async function allVods(userId, say, from) {
  const map = new Map();
  // 다시보기와 업로드 VOD를 각각 읽는다 (캐치·클립에 밀려 빠지지 않도록)
  for (const path of ['all/streamer', 'review', 'normal/all']) {
    for (let page = 1, last = 1; page <= last; page++) {
      const j = await listPage(userId, page, path);
      last = j.meta?.last_page || 1;
      await say(`목록 확인 중… ${page}/${last}`);
      for (const v of j.data || []) {
        map.set(String(v.title_no), { ...v, short: /CATCH|CLIP/i.test(v.ucc?.file_type || '') });
      }
      // 이 페이지가 전부 탐지 기간 밖이면 더 볼 필요 없음
      if (from && (j.data || []).every(v => v.reg_date.slice(0, 10) < from)) break;
    }
  }
  return [...map.values()];
}

// 오늘(한국 시간)로부터 cfg.scan 일 전 날짜. 이 날짜부터의 영상만 탐지
// 비어 있으면 '' 를 돌려줘 전체를 탐지
const scanFrom = cfg => cfg.scan === '' ? '' : cutoff({ age: cfg.scan, unit:'day' });

// 이 날짜(한국 시간)까지 올라온 영상은 설정한 기간이 지난 것
function cutoff({ age, unit }) {
  const t = new Date(Date.now() + 9 * 3600000);
  if (unit === 'day') t.setUTCDate(t.getUTCDate() - age);
  else {
    const day = t.getUTCDate();
    t.setUTCDate(1);
    t.setUTCMonth(t.getUTCMonth() - age);
    // 3월 31일의 한 달 전은 2월 말일
    t.setUTCDate(Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()));
  }
  return t.toISOString().slice(0, 10);
}

function matches(v, cfg) {
  if (cfg.mode === 'all') return true;
  // 탐지 기간은 조회수 모드만. 기간·둘 다는 전환 기간이 지난 영상 전부가 대상
  if (cfg.mode === 'views' && v.reg_date.slice(0, 10) < scanFrom(cfg)) return false;
  const old = v.reg_date.slice(0, 10) <= cutoff(cfg);
  const over = pure(v) > cfg.min;
  return cfg.mode === 'date' ? old : cfg.mode === 'views' ? over : old && over;
}

const decode = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
  .replace(/&(quot|#39|#x27|lt|gt|nbsp|amp);/g, (_, e) => ({ quot:'"', '#39':"'", '#x27':"'", lt:'<', gt:'>', nbsp:' ', amp:'&' })[e]);
const attr = (s, n) => {
  const m = new RegExp(`(?:^|\\s)${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(s);
  return m ? decode(m[1] ?? m[2] ?? m[3]) : null;
};
const flag = (s, n) => new RegExp(`(?:^|\\s)${n}(?=[\\s=/]|$)`, 'i').test(s.replace(/"[^"]*"|'[^']*'/g, '""'));

// 영상 수정 페이지의 폼을 그대로 읽어온다 (제목 등 다른 값 보존)
function parseForm(html) {
  const form = /<form\b[^>]*\bname=["']vodInfoForm["'][^>]*>([\s\S]*?)<\/form\s*>/i.exec(html)?.[1];
  if (!form) throw new Error('수정 페이지를 열 수 없음 (본인 계정 로그인 확인)');
  const fd = new FormData();
  for (const [, a] of form.matchAll(/<input\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
    const name = attr(a, 'name'), type = (attr(a, 'type') || 'text').toLowerCase();
    if (!name || flag(a, 'disabled')) continue;
    if (type === 'radio' || type === 'checkbox') { if (flag(a, 'checked')) fd.append(name, attr(a, 'value') || 'on'); }
    else if (!fd.has(name)) fd.append(name, attr(a, 'value') || '');
  }
  for (const [, a, body] of form.matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea\s*>/gi)) {
    const name = attr(a, 'name');
    if (name && !flag(a, 'disabled') && !fd.has(name)) fd.append(name, decode(body));
  }
  for (const [, a, body] of form.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select\s*>/gi)) {
    const name = attr(a, 'name');
    if (!name || flag(a, 'disabled') || fd.has(name)) continue;
    const opts = [...body.matchAll(/<option\b([^>]*)>([^<]*)/gi)];
    const o = opts.find(x => flag(x[1], 'selected')) || opts[0];
    if (o) fd.append(name, attr(o[1], 'value') ?? decode(o[2].trim()));
  }
  return fd;
}

// 'changed' | 'already' | 'skipped'
async function toPlus(v) {
  const q = new URLSearchParams({ szWork:'edit_title', szLocation:'station',
    nStationNo:v.station_no, nBbsNo:v.bbs_no, nTitleNo:v.title_no });
  const r = await fetch(`${STB}/index.php?${q}`, { credentials:'include' });
  if (!r.ok) throw new Error('수정 페이지 HTTP ' + r.status);
  const fd = parseForm(await r.text());
  if (/CATCH|CLIP/i.test(fd.get('szFileType') || '')) return 'skipped';
  const now = fd.get('szHidden');
  if (now === 'S') return 'already';
  if (now !== 'N') return 'skipped';   // 전체공개일 때만 변경
  fd.set('szHidden', 'S');
  const res = await (await fetch(`${STB}/api/api.php`, { method:'POST', credentials:'include', body:fd })).json();
  if (Number(res.RESULT) !== 1) throw new Error(res.MSG || '변경 거절');
  return 'changed';
}

// SOOP 탭에 알림. 열린 탭이 없으면 다음에 접속할 때 보여준다
async function toast(text) {
  try {
    const tabs = await chrome.tabs.query({ url:'https://www.sooplive.com/*' });
    for (const tab of tabs.sort((a, b) => b.active - a.active)) {
      try { if (await chrome.tabs.sendMessage(tab.id, { type:'toast', text })) return; } catch {}
    }
  } catch {}
  await chrome.storage.local.set({ toast: text });
}

async function run(dry, isAuto = false) {
  const say = dry ? text => chrome.storage.local.set({ preview: text }) : status;
  if (!dry) {
    if (running) return status('이미 전환 작업이 진행 중입니다.');
    running = true;
  }
  try {
    await connect();
    const cfg = await getCfg();
    // 전체 전환은 "지금 전환"(수동)으로만 실행
    if (isAuto && (!cfg.enabled || cfg.mode === 'all')) return;
    if (!cfg.userId) return await say('방송국 ID를 먼저 저장해 주세요.');
    if (['date', 'both'].includes(cfg.mode) && !(cfg.age >= 1)) return await say('지난 기간을 1 이상으로 입력해 주세요.');
    if (cfg.mode === 'views' && cfg.scan !== '' && !(cfg.scan >= 1)) return await say('탐지 기간을 1일 이상으로 입력해 주세요.');
    await say('영상 목록 확인 중…');
    const done = await getDone(cfg.userId);
    const targets = [];
    const vods = await allVods(cfg.userId, say, cfg.mode === 'views' ? scanFrom(cfg) : '');
    let shorts = 0;
    for (const v of vods) {
      const no = String(v.title_no);
      if (v.short) { shorts++; continue; }        // 캐치·클립은 구독+ 미지원
      if (done[no]) continue;
      if (Number(v.auth_no) === 107) done[no] = Date.now();          // 이미 구독+ → 기억
      else if (Number(v.auth_no) === 101 && matches(v, cfg)) targets.push(v);
    }
    if (dry) return await say({
      head: `변경 대상 ${targets.length}개 (아직 변경 안 함)`,
      items: targets.map(v => ({ no:String(v.title_no), title:v.title_name || '제목 없음', views:pure(v) }))
    });

    const save = () => chrome.storage.local.set({ ['done:' + cfg.userId]: done });
    await save();
    let ok = 0, fail = 0, streak = 0, error = '';
    for (const [i, v] of targets.entries()) {
      // 실행 중에 자동 전환을 끄거나 설정을 바꾸면 중단
      if (JSON.stringify(await getCfg()) !== JSON.stringify(cfg)) { error = '설정이 바뀌어 중단'; break; }
      await say(`전환 중 ${i + 1}/${targets.length}`);
      try {
        const result = await toPlus(v);
        if (result !== 'skipped') { done[v.title_no] = Date.now(); await save(); }
        if (result === 'changed') ok++;
        streak = 0;
      } catch (e) {
        fail++; error = e.message;
        if (++streak >= 3) break;
      }
      await sleep(1000);
    }
    if (ok) await toast(`VOD ${ok}개가 구독+로 전환 됐습니다`);
    await say(`구독+ 전환 ${ok}개, 실패 ${fail}개 (대상 ${targets.length}개)` + (error ? `\n${error}` : ''));
  } catch (e) {
    await say('오류: ' + e.message);
  } finally { if (!dry) running = false; }
}

async function auto() {
  await connect();
  const cfg = await getCfg();
  const { lastRun = 0 } = await chrome.storage.local.get('lastRun');
  if (!cfg.enabled || cfg.mode === 'all' || running || Date.now() - lastRun < 5 * 60 * 1000) return;
  await chrome.storage.local.set({ lastRun: Date.now() });
  await run(false, true);
}

// 전환 범위가 넓어졌으므로 업데이트 후에는 자동 전환을 다시 켜도록 한다
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'update') await chrome.storage.local.set({ cfg: { ...(await getCfg()), mode:'views', scan:30, enabled:false } });
});

chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.type === 'visit') auto();
  if (m.type === 'connect') { connect().then(reply); return true; }
  if (m.type === 'run') run(m.dry);
  if (m.type === 'counts') {
    listPage(m.userId, 1).then(j => reply(j.data || []))
      .catch(() => reply([]));
    return true;
  }
});
