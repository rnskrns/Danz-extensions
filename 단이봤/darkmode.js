(async () => {
  // The new React based cafe pages (/f-e/...) use a completely different DOM
  // from the classic cafe skin.  Expose that fact to CSS without relying on
  // generated CSS-module suffixes, which change whenever Naver redeploys.
  if (location.pathname.startsWith('/f-e/')) {
    document.documentElement.setAttribute('data-cafe-fe', 'true');
  }

  const skinBorderTargets = [
    ['.skin-1080 .info-action-tab', 'top'],
    ['.skin-1080 .box-g-m', 'bottom'],
    ['.skin-1080 #cafe-menu .cafe-menu-tit', 'top'],
    ['[class^="Sidebar_aside_info_tab__"]', 'top'],
    ['[class^="Sidebar_aside_menu_group__"]', 'top']
  ];

  let darkmodeEnabled = false;
  let captureQueued = false;

  // Naver gives every cafe its own skin colour. Read that colour with the
  // dark-mode attribute temporarily disabled, then keep it on the element so
  // the dark stylesheet cannot replace every cafe's line with one fixed green.
  const captureCafeSkinBorders = () => {
    captureQueued = false;
    if (!darkmodeEnabled) return;

    const targets = skinBorderTargets.flatMap(([selector, side]) =>
      [...document.querySelectorAll(`${selector}:not([data-dark-border-captured])`)]
        .map((element) => ({ element, side }))
    );
    if (!targets.length) return;

    const root = document.documentElement;
    root.removeAttribute('data-dark');
    try {
      for (const { element, side } of targets) {
        const style = getComputedStyle(element);
        const color = side === 'top' ? style.borderTopColor : style.borderBottomColor;
        element.style.setProperty('--cafe-skin-border-color', color);
        element.setAttribute('data-dark-border-captured', side);
      }
    } finally {
      root.setAttribute('data-dark', 'true');
    }
  };

  const queueCafeSkinBorderCapture = () => {
    if (captureQueued || !darkmodeEnabled) return;
    captureQueued = true;
    requestAnimationFrame(captureCafeSkinBorders);
  };

  const applyDarkmode = (enabled) => {
    darkmodeEnabled = Boolean(enabled);
    if (enabled) {
      document.documentElement.setAttribute('data-dark', 'true');
      queueCafeSkinBorderCapture();
    } else {
      document.documentElement.removeAttribute('data-dark');
    }
  };

  const stored = await chrome.storage.local.get({ dark_switch: false });
  applyDarkmode(stored.dark_switch);
  new MutationObserver(queueCafeSkinBorderCapture).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.dark_switch) {
      applyDarkmode(changes.dark_switch.newValue);
    }
  });
})();
