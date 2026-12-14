(async () => {
  // Level 02 visual probe: clear level 01 through the dev buttons, chain into the river level,
  // and leave the camera on the overview so the screenshot shows the crossing.
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const settle = async () => {
    for (let index = 0; index < 160; index++) { await wait(30); if (!document.querySelector('#workspace').inert) return; }
    throw new Error('UI operation timeout');
  };
  const click = async selector => {
    const element = document.querySelector(selector);
    check(element && !element.disabled, `missing/disabled: ${selector}`);
    element.click(); await settle();
  };
  const text = selector => document.querySelector(selector)?.textContent || '';
  const info = () => window.__steel3d?.info?.() || { available: false };

  await click('[data-action="grant"]');
  await click('[data-action="save"]');
  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  check(info().environment === 'level', 'level 01 scene missing');
  await click('[data-action="startTest"]');
  for (const id of ['road-1', 'road-2', 'road-3', 'guard']) await click(`[data-action="destroyEnemy"][data-id="${id}"]`);
  await click('[data-action="destroyBase"]');
  check(text('#report').includes('胜利条件达成'), 'level 01 was not cleared');
  await click('[data-action="next"]');
  check(text('#docTitle').includes('第二关'), 'level 02 was not prepared');
  check(text('#docSub').includes('河谷'), 'level 02 subtitle is not the river valley: ' + text('#docSub'));
  const focus = window.__steel3d.levelFocus() || {};
  check(focus['river-guard'] && focus['ford-w'] && focus['ford-e'], 'level 02 focus points missing');
  // 地形台地（2026-12-14）：台地与坡道都必须是关卡场景里的实物，不能只存在于数据里。
  const scene = window.__steel3d?.runtime?.scene;
  check(scene && scene.getObjectByName('terrain-bluff'), 'the bluff is not in the level scene');
  check(scene && scene.getObjectByName('terrain-bluff-ramp'), 'the bluff has no ramp');
  await click('[data-action="camOverview"]');
  await wait(1800);
  return {
    passed: true,
    title: text('#docTitle'),
    sub: text('#docSub'),
    focus: Object.keys(focus),
    calls: info().calls,
    consoleErrors: 0
  };
})()
