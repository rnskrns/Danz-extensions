// 네이버 카페 안에 삽입된 유튜브 영상용 도우미 (ncafe-yt-helper 통합 모듈)
// - 더블클릭 / 상단 중앙 버튼으로 전체화면 (카페 프레임 ↔ 유튜브 임베드 프레임 postMessage 연동)
// - ←/→ 로 10초 이동 (OSD 표시)
// - 재생 중에만 보이는 얇은 커스텀 재생바
// 적용 위치: cafe.naver.com, youtube.com/embed/*, youtube-nocookie.com/embed/* (all_frames)
(function () {
  'use strict';

  const MSG = '__NCAFE_YT_FULLSCREEN__';
  const SKIP_SEC = 10;

  /* ===================================================
   * 1) 카페 쪽 프레임: 유튜브 iframe 전체화면 처리
   * =================================================== */
  if (location.hostname === 'cafe.naver.com') {
    if (window.__ncytMsgBound) return;
    window.__ncytMsgBound = true;

    window.addEventListener('message', (e) => {
      if (!e.data || e.data.type !== MSG) return;

      const iframe = Array.from(document.querySelectorAll('iframe'))
        .find((f) => f.contentWindow === e.source);
      if (!iframe) return;

      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else {
        iframe.setAttribute('allowfullscreen', '');
        iframe.setAttribute('allow', 'fullscreen; autoplay; encrypted-media');
        (iframe.requestFullscreen || iframe.webkitRequestFullscreen)
          .call(iframe)
          .catch((err) => console.warn('[NCAFE-YT] 전체화면 실패:', err));
      }
    });
    return;
  }

  /* ===================================================
   * 2) 유튜브 임베드 프레임 (네이버 카페 안에 삽입된 경우에만 동작)
   * =================================================== */
  const inCafe =
    window !== window.top &&
    location.ancestorOrigins &&
    Array.from(location.ancestorOrigins).some((o) => o.includes('cafe.naver.com'));
  if (!inCafe) return;

  const getVideo = () =>
    document.querySelector('video.html5-main-video') || document.querySelector('video');

  // ---- 전체화면 토글 (더블클릭/버튼 공용) ----
  function toggleFullscreen() {
    window.parent.postMessage({ type: MSG }, '*');
  }

  // ---- 재생 중에만 유튜브 기본 컨트롤 자동 숨김 방지 ----
  (function forceControls() {
    const s = document.createElement('style');
    s.textContent = `
      .ytp-autohide .ytp-chrome-bottom,
      .ytp-autohide .ytp-progress-bar-container,
      .ytp-autohide .ytp-gradient-bottom,
      .html5-video-player.ytp-autohide .ytp-chrome-controls {
        opacity: 1 !important;
        display: block !important;
        visibility: visible !important;
      }
      .ytp-autohide .ytp-chrome-bottom { bottom: 0 !important; }
    `;
    (document.head || document.documentElement).appendChild(s);

    setInterval(() => {
      const v = getVideo();
      // 일시정지 중에는 유튜브 기본 동작에 맡김
      if (v && (v.paused || v.ended)) return;
      document.querySelectorAll('.ytp-autohide').forEach((el) => {
        el.classList.remove('ytp-autohide');
      });
    }, 300);
  })();

  // ---- 더블클릭 → 전체화면 토글 ----
  document.addEventListener(
    'dblclick',
    (e) => {
      if (e.target.closest('.ytp-chrome-bottom, .ytp-chrome-top, #ncyt-seekbar, #ncyt-fsbtn')) return;
      e.preventDefault();
      e.stopPropagation();
      toggleFullscreen();
    },
    true
  );

  // ---- 방향키 10초 이동 ----
  let osdTimer;
  function showOSD(text) {
    let osd = document.getElementById('ncyt-osd');
    if (!osd) {
      osd = document.createElement('div');
      osd.id = 'ncyt-osd';
      osd.style.cssText =
        'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);' +
        'background:rgba(0,0,0,.6);color:#fff;font:bold 22px sans-serif;' +
        'padding:10px 18px;border-radius:10px;z-index:2147483647;' +
        'pointer-events:none;transition:opacity .2s;';
      document.body.appendChild(osd);
    }
    osd.textContent = text;
    osd.style.opacity = '1';
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => (osd.style.opacity = '0'), 600);
  }

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const v = getVideo();
      if (!v) return;

      e.preventDefault();
      e.stopImmediatePropagation();

      const delta = e.key === 'ArrowRight' ? SKIP_SEC : -SKIP_SEC;
      v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + delta));
      showOSD((delta > 0 ? '▶▶ +' : '◀◀ -') + SKIP_SEC + '초');
    },
    true
  );

  // ---- 상단 중앙 전체화면 버튼 (잠시 후 사라지고, 마우스를 움직이면 다시 나타남) ----
  function createFsButton() {
    if (document.getElementById('ncyt-fsbtn')) return;
    const root = document.body || document.documentElement;
    if (!root) return;

    if (!document.getElementById('ncyt-fs-style')) {
      const style = document.createElement('style');
      style.id = 'ncyt-fs-style';
      style.textContent = `
        #ncyt-fsbtn{position:fixed;top:10px;left:50%;transform:translateX(-50%);
          width:40px;height:40px;border:0;border-radius:50%;padding:0;
          background:rgba(0,0,0,.6);cursor:pointer;z-index:2147483647;
          display:flex;align-items:center;justify-content:center;
          opacity:0;pointer-events:none;transition:opacity .25s;}
        #ncyt-fsbtn.show{opacity:1;pointer-events:auto;}
        #ncyt-fsbtn:hover{background:rgba(0,0,0,.85);}
        #ncyt-fsbtn svg{width:22px;height:22px;fill:none;stroke:#fff;stroke-width:2.2;
          stroke-linecap:round;stroke-linejoin:round;}
      `;
      (document.head || document.documentElement).appendChild(style);
    }

    const btn = document.createElement('button');
    btn.id = 'ncyt-fsbtn';
    btn.type = 'button';
    btn.title = '전체화면';

    // innerHTML 대신 createElementNS 사용 (Trusted Types 오류 방지)
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5');
    svg.appendChild(path);
    btn.appendChild(svg);
    root.appendChild(btn);

    // 버튼 조작이 유튜브 플레이어(재생/일시정지)로 전달되지 않게 차단
    ['pointerdown', 'mousedown', 'mouseup', 'dblclick'].forEach((t) =>
      btn.addEventListener(t, (e) => e.stopPropagation())
    );
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleFullscreen();
    });

    // 표시/자동 숨김
    const HIDE_DELAY_MS = 3000; // 마우스가 멈춘 뒤 버튼이 사라지기까지의 시간 (ms)
    let hideTimer;
    let hovering = false;

    const showBtn = () => {
      btn.classList.add('show');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (!hovering) btn.classList.remove('show');
      }, HIDE_DELAY_MS);
    };

    btn.addEventListener('mouseenter', () => { hovering = true; showBtn(); });
    btn.addEventListener('mouseleave', () => { hovering = false; showBtn(); });

    document.addEventListener('mousemove', showBtn, true);
    document.addEventListener('touchstart', showBtn, true);
    showBtn();
  }

  // ---- 재생 중에만 보이는 얇은 커스텀 재생바 ----
  function createSeekbar() {
    if (document.getElementById('ncyt-seekbar')) return;
    const root = document.body || document.documentElement;
    if (!root) return;

    if (!document.getElementById('ncyt-style')) {
      const style = document.createElement('style');
      style.id = 'ncyt-style';
      style.textContent = `
        #ncyt-seekbar{position:fixed;left:0;right:0;bottom:0;height:20px;z-index:2147483646;
          cursor:pointer;align-items:flex-end;touch-action:none;
          background:linear-gradient(transparent,rgba(0,0,0,.35));
          display:flex;pointer-events:auto;}
        #ncyt-seekbar.hidden{display:none !important;}
        #ncyt-track{position:relative;width:100%;height:3px;background:rgba(255,255,255,.35);
          transition:height .12s;}
        #ncyt-seekbar:hover #ncyt-track,#ncyt-seekbar.drag #ncyt-track{height:7px;}
        #ncyt-fill{position:absolute;left:0;top:0;bottom:0;width:0;background:#f00;}
        #ncyt-knob{position:absolute;top:50%;left:0;width:10px;height:10px;margin-left:-5px;
          border-radius:50%;background:#f00;transform:translateY(-50%);}
      `;
      (document.head || document.documentElement).appendChild(style);
    }

    const bar = document.createElement('div');
    bar.id = 'ncyt-seekbar';
    const track = document.createElement('div');
    track.id = 'ncyt-track';
    const fill = document.createElement('div');
    fill.id = 'ncyt-fill';
    const knob = document.createElement('div');
    knob.id = 'ncyt-knob';
    track.appendChild(fill);
    track.appendChild(knob);
    bar.appendChild(track);
    root.appendChild(bar);

    let dragging = false;

    const setUI = (ratio) => {
      const p = Math.max(0, Math.min(1, ratio)) * 100;
      fill.style.width = p + '%';
      knob.style.left = p + '%';
    };

    const seekFromEvent = (e) => {
      const v = getVideo();
      if (!v || !v.duration) return;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      v.currentTime = v.duration * ratio;
      setUI(ratio);
    };

    bar.addEventListener('pointerdown', (e) => {
      dragging = true;
      bar.classList.add('drag');
      bar.setPointerCapture(e.pointerId);
      e.preventDefault();
      e.stopPropagation();
      seekFromEvent(e);
    });
    bar.addEventListener('pointermove', (e) => dragging && seekFromEvent(e));
    const end = (e) => {
      dragging = false;
      bar.classList.remove('drag');
      try { bar.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    ['click', 'mousedown', 'dblclick'].forEach((t) =>
      bar.addEventListener(t, (e) => e.stopPropagation())
    );

    // 재생 위치 갱신 + 일시정지 시 숨김 / 재생 재개 0.5초 후 표시 (한 번만 시작)
    if (!window.__ncytTick) {
      window.__ncytTick = true;
      const SHOW_DELAY_MS = 500; // 재생 시작 후 재생바가 나타나기까지의 지연 (ms)
      let playingSince = 0;

      const tick = () => {
        const v = getVideo();
        const b = document.getElementById('ncyt-seekbar');
        const isPlaying = !!v && !v.paused && !v.ended;

        if (isPlaying) {
          if (!playingSince) playingSince = performance.now();
        } else {
          playingSince = 0;
        }

        if (b) {
          const ready = isPlaying && performance.now() - playingSince >= SHOW_DELAY_MS;
          b.classList.toggle('hidden', !(ready || dragging));
        }

        if (v && v.duration && !dragging) setUI(v.currentTime / v.duration);
        requestAnimationFrame(tick);
      };
      tick();
    }
  }

  setInterval(() => {
    if (!document.getElementById('ncyt-seekbar')) createSeekbar();
    if (!document.getElementById('ncyt-fsbtn')) createFsButton();
  }, 500);
})();
