(async () => {
  // B6 小地图随车头旋转探针（2026-12-18）
  // 跑法：node tools/pseudo3d/shoot.js --page=mode3d.html --evalFile=tests/minimap-rotation-browser-probe.js --debugPort=9444 --port=8124 --wait=6000 --out=tools/pseudo3d/shots/minimap-rotation.png
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const settle = async () => {
    for (let index = 0; index < 200; index++) { await wait(30); if (!document.querySelector('#workspace').inert) return; }
    throw new Error('UI operation timeout');
  };
  const click = async selector => {
    const element = document.querySelector(selector);
    check(element && !element.disabled, 'missing/disabled: ' + selector);
    element.click(); await settle();
  };
  const text = selector => document.querySelector(selector)?.textContent || '';
  const battle = () => window.__steel3d?.battle?.() || null;
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true }));
  const pixels = () => {
    const canvas = document.querySelector('#cuMap');
    return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const checks = [];

  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  await click('[data-action="startTest"]');
  await wait(700);
  if (!document.querySelector('#combatGuide').hidden) { document.querySelector('#combatGuideSkip').click(); await wait(150); }
  let state = battle();
  check(state && state.active, 'battle did not start');
  check(text('#cuMapScale').includes('车头朝上'), 'minimap caption does not say 车头朝上: ' + text('#cuMapScale'));
  const before = pixels();
  const yaw0 = state.yaw, pos0 = state.position.join(',');
  checks.push('B6: minimap caption marks 车头朝上');

  // 原地转车体（A）：车头方向变化，位置不变；小地图应当整张跟着转。
  key('keydown', 'KeyA');
  await wait(750);
  key('keyup', 'KeyA');
  await wait(350);
  state = battle();
  check(state && state.active, 'battle ended while turning');
  check(Math.abs(state.yaw - yaw0) > .2, 'hull did not turn enough for the test: ' + yaw0 + ' -> ' + state.yaw);
  check(state.position.join(',') === pos0, 'turning in place moved the player: ' + pos0 + ' -> ' + state.position.join(','));
  const after = pixels();
  let changed = 0, total = 0;
  for (let i = 0; i < before.length; i += 4) {
    total += 1;
    if (Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) + Math.abs(before[i + 2] - after[i + 2]) > 30) changed += 1;
  }
  const ratio = changed / total;
  check(ratio > .08, 'minimap barely changed after turning the hull (only ' + (ratio * 100).toFixed(1) + '% pixels)');
  checks.push('B6: hull turn (' + yaw0 + ' -> ' + state.yaw + ') rotates the minimap (' + (ratio * 100).toFixed(1) + '% pixels changed)');

  // 再向反方向转回一点：仍然跟车头。
  const before2 = pixels();
  key('keydown', 'KeyD');
  await wait(500);
  key('keyup', 'KeyD');
  await wait(350);
  const after2 = pixels();
  let changed2 = 0;
  for (let i = 0; i < before2.length; i += 4) {
    if (Math.abs(before2[i] - after2[i]) + Math.abs(before2[i + 1] - after2[i + 1]) + Math.abs(before2[i + 2] - after2[i + 2]) > 30) changed2 += 1;
  }
  check(changed2 / total > .04, 'minimap did not follow the hull turn back (D)');
  checks.push('B6: turning back with D rotates the minimap again');

  return { passed: true, checks };
})()
