(async () => {
  // A1 地图选关探针（2026-12-18）
  // 用法：node tools/pseudo3d/shoot.js --page=mode3d.html --evalFile=tests/level-map-browser-probe.js --debugPort=9444 --port=8124 --wait=6000 --out=tools/pseudo3d/shots/level-map.png
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const settle = async () => {
    for (let index = 0; index < 160; index++) { await wait(30); if (!document.querySelector('#workspace').inert) return; }
    throw new Error('UI operation timeout');
  };
  const fire = element => {
    check(element, 'missing element to click');
    if (element.disabled) throw new Error('element is disabled');
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  const click = async selector => { fire(document.querySelector(selector)); await settle(); };
  const text = selector => document.querySelector(selector)?.textContent || '';
  const info = () => window.__steel3d?.info?.() || { available: false };
  const checks = [];

  const core = await (async () => {
    if (window.SteelJourneyCore) return window.SteelJourneyCore;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'js/mode/core.bundle.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('core.bundle.js 加载失败'));
      document.head.appendChild(script);
    });
    return window.SteelJourneyCore;
  })();
  const repo = await core.openRepository();
  const readProfile = () => repo.readProfile();

  check(text('#storageStatus').includes('已连接'), 'storage unavailable');

  // 1) 没车也能从「关卡」页进地图。
  await click('[data-tab="mission"]');
  check(text('#workspace').includes('出击准备'), 'fresh mission tab should be the empty briefing');
  check(document.querySelector('[data-action="openLevelMap"]'), 'mission empty state has no level-map entry');
  await click('[data-action="openLevelMap"]');
  check(!document.querySelector('#levelMap').hidden, 'level map did not open from the mission tab');
  check(document.querySelectorAll('#levelMap .map-node').length === 2, 'fresh map should have two nodes');
  check(text('#levelMapHint').includes('尚无成品坦克'), 'map should explain that there is no tank yet: ' + text('#levelMapHint'));
  await click('#levelMapClose');
  check(document.querySelector('#levelMap').hidden, 'map close button did not hide the sheet');
  checks.push('A1: mission empty state -> map -> close');

  // 2) 造一辆车，回仓库：prepare 文案不再写死关卡号；卡片上有「选择关卡」。
  await click('[data-tab="workshop"]');
  await click('[data-action="manufacture"]');
  check(text('#workspace').includes('坦克仓库'), 'manufacture did not land in the garage');
  check(!text('[data-action="prepare"]').includes('第一关'), 'prepare button still hard-codes 第一关');
  check(document.querySelectorAll('[data-action="openLevelMap"]').length === 1, 'garage card lacks the choose-level button');
  await click('[data-action="openLevelMap"]');
  check(!document.querySelector('#levelMap').hidden, 'level map did not open from the garage');
  const nodes = [...document.querySelectorAll('#levelMap .map-node')];
  check(nodes.length === 2, 'garage map should have two nodes');
  check(nodes.every(node => node.getAttribute('role') === 'button' && node.hasAttribute('tabindex')), 'map nodes are not keyboard-operable');
  check(nodes.map(node => node.textContent).join('|').includes('第一关 · 突破走廊'), 'first level name missing from the map');
  check(nodes.map(node => node.textContent).join('|').includes('第二关 · 河谷'), 'second level name missing from the map');
  check(nodes.every(node => node.dataset.level && !node.classList.contains('locked')), 'a node is locked or has no level id');
  check(document.querySelector('#levelMap .map-node[data-level="steel-journey-01"]').classList.contains('current'), 'null campaign currentLevelId should highlight the first level');
  check(document.querySelectorAll('#levelMap .map-node.cleared').length === 0, 'fresh profile should have no cleared nodes');
  checks.push('A1: garage card -> map, names + current ring, nothing locked');

  // 3) 点第二关 → 准备第二关；currentLevelId 落盘。
  await click('#levelMap .map-node[data-level="steel-journey-02"]');
  check(document.querySelector('#levelMap').hidden, 'map did not close after choosing a level');
  check(text('#docTitle').includes('第二关'), 'docTitle is not the chosen level: ' + text('#docTitle'));
  check(info().environment === 'level', 'chosen level scene was not built');
  check((await readProfile()).campaign.currentLevelId === 'steel-journey-02', 'currentLevelId was not persisted');
  checks.push('A1: garage -> choose level 02 -> prepared + persisted');

  // 4) 再回仓库选第一关重打。
  await click('[data-tab="garage"]');
  await click('[data-action="openLevelMap"]');
  check(document.querySelector('#levelMap .map-node[data-level="steel-journey-02"]').classList.contains('current'), 'map did not move the current ring to level 02');
  await click('#levelMap .map-node[data-level="steel-journey-01"]');
  check(text('#docTitle').includes('第一关'), 'replay level 01 failed: ' + text('#docTitle'));
  check((await readProfile()).campaign.currentLevelId === 'steel-journey-01', 'replay level 01 was not persisted');
  checks.push('A1: garage -> choose level 01 again');

  // 5) 通关第一关 → 回仓库打开地图：第一关盖「已通过」，第二关仍可选。
  await click('[data-action="startTest"]');
  for (const id of ['road-1', 'road-2', 'road-3', 'guard']) await click(`[data-action="destroyEnemy"][data-id="${id}"]`);
  await click('[data-action="destroyBase"]');
  check(text('#report').includes('胜利条件达成'), 'level 01 victory not reported');
  for (let index = 0; index < 100; index++) { await wait(100); if ((await readProfile()).campaign.cleared.includes('steel-journey-01')) break; }
  check((await readProfile()).campaign.cleared.includes('steel-journey-01'), 'clear was not recorded');
  await click('[data-action="goGarage"]');
  await click('[data-action="openLevelMap"]');
  const clearedNode = document.querySelector('#levelMap .map-node[data-level="steel-journey-01"]');
  const openNode = document.querySelector('#levelMap .map-node[data-level="steel-journey-02"]');
  check(clearedNode.classList.contains('cleared') && clearedNode.textContent.includes('已通过'), 'cleared node has no passed stamp');
  check(clearedNode.classList.contains('current') && clearedNode.textContent.includes('当前关'), 'the cleared level is still the current campaign level and should be highlighted');
  check(!openNode.classList.contains('cleared') && !openNode.classList.contains('current'), 'second node state wrong after clearing level 01');
  check(!openNode.hasAttribute('disabled') && !openNode.classList.contains('locked'), 'uncleared node became locked');
  checks.push('A1: cleared stamp + current ring + uncleared still selectable');

  // 6) 退出到仓库后「关卡」页是 !run 空态，从这里也能开地图并选第二关。
  await click('#levelMapClose');
  await click('[data-tab="mission"]');
  check(text('#workspace').includes('出击准备') && text('#workspace').includes('还没有出战坦克'), 'mission tab is not the !run briefing after goGarage');
  await click('[data-action="openLevelMap"]');
  await click('#levelMap .map-node[data-level="steel-journey-02"]');
  check(text('#docTitle').includes('第二关'), 'mission-tab map did not prepare the chosen level: ' + text('#docTitle'));
  check((await readProfile()).campaign.currentLevelId === 'steel-journey-02', 'mission-tab choice was not persisted');
  checks.push('A1: mission empty state -> map -> level 02');

  repo.close();
  return { passed: true, checks };
})()
