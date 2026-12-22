(async () => {
  // A2 暂停 / 退出探针（2026-12-18）
  // 用法：node tools/pseudo3d/shoot.js --page=mode3d.html --evalFile=tests/pause-browser-probe.js --debugPort=9444 --port=8124 --wait=6000 --out=tools/pseudo3d/shots/pause.png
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
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Escape' ? 'Escape' : code.slice(3).toLowerCase(), bubbles: true, cancelable: true }));
  const checks = [];

  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  check(text('#report').includes('准备就绪'), 'not at the ready page');
  await click('[data-action="startTest"]');
  await wait(700);
  let state = battle();
  check(state && state.active && state.status === 'running', 'battle did not start');
  check(state.paused === false, 'battle started paused');
  // HUD 的暂停 / 退出必须是常驻可点纸签。
  for (const id of ['#cuPause', '#cuExit']) {
    const node = document.querySelector(id);
    const box = node.getBoundingClientRect();
    check(node && box.width > 0 && box.height > 0, id + ' is not visible');
    check(getComputedStyle(node).pointerEvents !== 'none', id + ' cannot receive a click');
    check(box.left >= 0 && box.top >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1, id + ' is outside the viewport');
  }
  check(document.querySelector('#combatPause').hidden, 'pause sheet visible before pausing');
  // 首战引导如果出现，先跳过，免得影响后续布局判断。
  if (!document.querySelector('#combatGuide').hidden) { fire(document.querySelector('#combatGuideSkip')); await wait(120); }
  checks.push('A2: HUD pause / exit slips are visible and clickable');

  // 1) 按住 W 时点 HUD 暂停：模拟冻结（计时、玩家、敌坦），run.status 不变。
  key('keydown', 'KeyW');
  await wait(550);
  const moving = battle();
  check(moving.speed > 1, 'tank did not accelerate before pausing (speed=' + moving.speed + ')');
  fire(document.querySelector('#cuPause'));
  await wait(180);
  state = battle();
  check(state.paused === true, 'HUD pause button did not pause the battle');
  check(state.status === 'running', 'pause changed run.status: ' + state.status);
  check(!document.querySelector('#combatPause').hidden, 'pause sheet did not appear');
  check(text('#combatPause').includes('战斗暂停'), 'pause sheet has no title');
  const frozen = { elapsed: state.elapsed, position: state.position.join(','), enemy: JSON.stringify(state.enemyPosition), timer: text('#cuTimer'), speed: state.speed, health: text('#cuHp') };
  await wait(900);
  state = battle();
  check(state.paused === true, 'battle unpaused by itself');
  check(Math.abs(state.elapsed - frozen.elapsed) < .01, 'sim.elapsed advanced while paused: ' + frozen.elapsed + ' -> ' + state.elapsed);
  check(state.position.join(',') === frozen.position, 'player moved while paused');
  check(JSON.stringify(state.enemyPosition) === frozen.enemy, 'enemies moved while paused');
  check(text('#cuTimer') === frozen.timer, '#cuTimer changed while paused: ' + frozen.timer + ' -> ' + text('#cuTimer'));
  check(text('#cuHp') === frozen.health, 'HUD health changed while paused');
  check(state.status === 'running', 'run.status changed while paused: ' + state.status);
  checks.push('A2: pause freezes elapsed / player / enemies / timer, status stays running');

  // 2) 继续：计时恢复；按住 W 的键状态被清掉（松手不松手都不会继续加速）。
  fire(document.querySelector('#cuResume'));
  await wait(200);
  state = battle();
  check(state.paused === false, 'resume button did not resume');
  check(document.querySelector('#combatPause').hidden, 'pause sheet stayed after resume');
  check(state.speed < frozen.speed, 'held W survived the pause (speed ' + frozen.speed + ' -> ' + state.speed + ')');
  const resumedAt = state.elapsed;
  await wait(600);
  state = battle();
  check(state.elapsed > resumedAt + .3, 'elapsed did not resume after continue');
  checks.push('A2: continue -> clock runs again, held keys cleared');
  key('keyup', 'KeyW');

  // 3) Esc 暂停 / 再按 Esc 继续。
  await wait(450);
  key('keydown', 'Escape');
  await wait(150);
  state = battle();
  check(state.paused === true, 'Esc did not pause');
  const e0 = state.elapsed;
  await wait(500);
  check(Math.abs(battle().elapsed - e0) < .01, 'Esc pause did not freeze the clock');
  key('keydown', 'Escape');
  await wait(250);
  state = battle();
  check(state.paused === false, 'second Esc did not resume after the guard window');
  await wait(400);
  check(battle().elapsed > e0 + .2, 'Esc resume did not restart the clock');
  checks.push('A2: Esc pauses and resumes');

  // 4) 指针锁被浏览器收回（pointerlockchange）也要自动暂停。
  check(window.__steel3d.forceLock(true) === true, 'forceLock(true) failed');
  await wait(150);
  window.__steel3d.forceLock(false);
  await wait(180);
  state = battle();
  check(state.paused === true, 'losing pointer lock did not pause');
  check(!document.querySelector('#combatPause').hidden, 'pause sheet not shown after lock loss');
  fire(document.querySelector('#cuResume'));
  await wait(200);
  check(battle().paused === false, 'resume after lock loss failed');
  checks.push('A2: pointer-lock loss auto-pauses');

  // 5) 暂停面板的画质选择与页脚 #quality 同步。
  await wait(400);
  key('keydown', 'Escape');
  await wait(120);
  const quality = document.querySelector('#pauseQuality');
  check(quality && !document.querySelector('#combatPause').hidden, 'pause quality select missing');
  quality.value = 'low';
  quality.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(250);
  check(document.querySelector('#quality').value === 'low', 'pause quality did not sync the footer select');
  fire(document.querySelector('#cuResume'));
  await wait(180);
  check(battle().paused === false, 'resume after quality change failed');
  checks.push('A2: pause-sheet quality select works');

  // 6) 暂停 → 重新准备：回准备页、全新状态。
  await wait(400);
  key('keydown', 'Escape');
  await wait(120);
  fire(document.querySelector('#combatPause [data-action="resetTest"]'));
  await settle();
  await wait(300);
  check(battle() === null, 'combat still exists after resetTest');
  check(!document.documentElement.classList.contains('combat-mode'), 'combat-mode stayed after resetTest');
  check(text('#report').includes('准备就绪'), 'not back at the ready page: ' + text('#report').slice(0, 80));
  check(document.querySelector('[data-action="startTest"]'), 'start button missing after resetTest');
  check(document.querySelector('#combatPause').hidden, 'pause sheet stayed after resetTest');
  checks.push('A2: pause -> 重新准备 -> ready page');
  await click('[data-action="startTest"]');
  await wait(500);
  state = battle();
  check(state && state.active && !state.paused, 'restart after resetTest failed');
  check(state.elapsed < 2, 'restart did not reset elapsed: ' + state.elapsed);
  check(state.health === state.maxHealth, 'restart did not restore health');
  checks.push('A2: 重新准备 gives a fresh battle');

  // 7) 暂停 → 返回坦克仓库：侧栏回来，run 被丢弃，再进关卡是全新一局。
  fire(document.querySelector('#cuPause'));
  await wait(150);
  fire(document.querySelector('#combatPause [data-action="goGarage"]'));
  await settle();
  await wait(300);
  check(battle() === null, 'combat still exists after goGarage');
  check(!document.documentElement.classList.contains('combat-mode'), 'combat-mode stayed after goGarage');
  check(text('#docTitle').includes('坦克仓库'), 'not in the garage after exit: ' + text('#docTitle'));
  check(document.querySelector('.workbench').getBoundingClientRect().width > 100, 'sidebar did not come back after exit');
  check(document.querySelector('#combatPause').hidden, 'pause sheet stayed after exit');
  await click('[data-tab="mission"]');
  check(text('#workspace').includes('出击准备') && text('#workspace').includes('还没有出战坦克'), 'run was not discarded: mission tab still shows an old run');
  checks.push('A2: pause -> 返回坦克仓库 -> run discarded, sidebar restored');
  await click('[data-tab="garage"]');
  await click('[data-action="prepare"]');
  check(text('#report').includes('准备就绪'), 're-entry after exit is not ready');
  await click('[data-action="startTest"]');
  await wait(500);
  state = battle();
  check(state && state.active && state.elapsed < 2 && state.health === state.maxHealth, 're-entry after exit is not a fresh battle');
  checks.push('A2: re-entering after exit starts fresh');

  // 8) HUD 常驻「退出战斗」直接回仓库。
  fire(document.querySelector('#cuExit'));
  await settle();
  await wait(300);
  check(battle() === null, 'HUD exit did not stop combat');
  check(!document.documentElement.classList.contains('combat-mode'), 'HUD exit did not restore the layout');
  check(text('#docTitle').includes('坦克仓库'), 'HUD exit did not land in the garage');
  checks.push('A2: HUD 退出战斗 -> garage');

  return { passed: true, checks };
})()
