(async () => {
  // A3 首战引导探针（2026-12-18）
  // 用法：node tools/pseudo3d/shoot.js --page=mode3d.html --evalFile=tests/combat-guide-browser-probe.js --debugPort=9444 --port=8124 --wait=6000 --out=tools/pseudo3d/shots/combat-guide.png
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const settle = async () => {
    for (let index = 0; index < 200; index++) { await wait(30); if (!document.querySelector('#workspace').inert) return; }
    throw new Error('UI operation timeout');
  };
  const fire = element => {
    check(element, 'missing element to click');
    if (element.disabled) throw new Error('element is disabled');
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  const click = async selector => { fire(document.querySelector(selector)); await settle(); };
  const text = selector => document.querySelector(selector)?.textContent || '';
  const battle = () => window.__steel3d?.battle?.() || null;
  const guide = () => document.querySelector('#combatGuide');
  const KEY = 'steel3d.guide.combat.v1';
  const checks = [];

  check(localStorage.getItem(KEY) === null, 'combat guide key should start empty in a fresh profile');
  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  await click('[data-action="startTest"]');
  await wait(700);
  check(battle()?.active, 'battle did not start');

  // 1) 首次开战弹出 3 步引导，且不挡准星 / 中心 50%。
  check(guide() && !guide().hidden, 'first battle did not show the combat guide');
  check(text('#combatGuideStep').includes('第 1 步') && text('#combatGuideStep').includes('共 3 步'), 'step label wrong: ' + text('#combatGuideStep'));
  check(text('#combatGuideText').includes('开火'), 'step 1 does not cover aiming/firing: ' + text('#combatGuideText'));
  const box = guide().getBoundingClientRect();
  const centre = { left: innerWidth * .25, top: innerHeight * .25, right: innerWidth * .75, bottom: innerHeight * .75 };
  const intersects = box.left < centre.right && centre.left < box.right && box.top < centre.bottom && centre.top < box.bottom;
  check(!intersects, 'combat guide overlaps the centre 50%: ' + JSON.stringify({ guide: [box.left, box.top, box.right, box.bottom], centre }));
  const centreEl = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  check(centreEl && centreEl.tagName === 'CANVAS', 'combat guide blocks the centre of the screen: ' + (centreEl && centreEl.tagName));
  check(document.querySelector('#crosshair').hidden === false, 'crosshair should be visible while the guide is up');
  checks.push('A3: first battle shows a 3-step guide outside the centre 50%');

  // 2) 下一步 → 下一步 → 知道了：走完后写入 done。
  fire(document.querySelector('#combatGuideNext'));
  await wait(100);
  check(text('#combatGuideStep').includes('第 2 步'), 'next did not reach step 2');
  check(text('#combatGuideText').includes('W/S'), 'step 2 does not cover W/S driving: ' + text('#combatGuideText'));
  fire(document.querySelector('#combatGuideNext'));
  await wait(100);
  check(text('#combatGuideStep').includes('第 3 步'), 'next did not reach step 3');
  check(text('#combatGuideText').includes('V') && text('#combatGuideText').includes('F'), 'step 3 does not cover V / F: ' + text('#combatGuideText'));
  check(text('#combatGuideNext').includes('知道了'), 'last step button is not 知道了');
  fire(document.querySelector('#combatGuideNext'));
  await wait(120);
  check(guide().hidden, 'guide stayed after finishing all steps');
  check(localStorage.getItem(KEY) === 'done', 'finishing the guide did not persist done');
  checks.push('A3: walk all 3 steps -> hidden + persisted');

  // 3) 打完/重开一局：引导不再出现。
  fire(document.querySelector('#cuPause'));
  await wait(150);
  fire(document.querySelector('#combatPause [data-action="resetTest"]'));
  await settle();
  await click('[data-action="startTest"]');
  await wait(600);
  check(battle()?.active, 'second battle did not start');
  check(guide().hidden, 'guide showed again in a later battle');
  checks.push('A3: later battle does not show the guide again');

  // 4) 清空 key：跳过也写 done，之后不再出现。
  localStorage.removeItem(KEY);
  fire(document.querySelector('#cuPause'));
  await wait(150);
  fire(document.querySelector('#combatPause [data-action="resetTest"]'));
  await settle();
  await click('[data-action="startTest"]');
  await wait(600);
  check(!guide().hidden, 'clearing the key did not bring the guide back');
  fire(document.querySelector('#combatGuideSkip'));
  await wait(120);
  check(guide().hidden, 'skip did not hide the guide');
  check(localStorage.getItem(KEY) === 'done', 'skip did not persist done');
  fire(document.querySelector('#cuPause'));
  await wait(150);
  fire(document.querySelector('#combatPause [data-action="resetTest"]'));
  await settle();
  await click('[data-action="startTest"]');
  await wait(600);
  check(guide().hidden, 'guide showed again after being skipped');
  checks.push('A3: skip persists done; cleared key re-arms once');

  return { passed: true, checks };
})()
