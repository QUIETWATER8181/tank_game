(async () => {
  // 3D 战斗 HUD / 鼠标转向 / 炮火支援 / 维修箱 的端到端检验。
  // 用法：node tools/pseudo3d/shoot.js --page=mode3d.html --evalFile=tests/combat-hud-browser-probe.js --out=tools/pseudo3d/shots/combat-hud-tested.png
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const settle = async () => {
    for (let index = 0; index < 160; index++) { await wait(30); if (!document.querySelector('#workspace').inert) return; }
    throw new Error('UI operation timeout');
  };
  const click = async selector => {
    const element = document.querySelector(selector);
    check(element && !element.disabled, 'missing/disabled: ' + selector);
    element.click(); await settle();
  };
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true }));
  const battle = () => window.__steel3d?.battle?.() || null;
  const text = selector => document.querySelector(selector)?.textContent || '';
  const viewport = document.querySelector('#viewport');
  const rect = () => viewport.getBoundingClientRect();
  const pointer = (type, x, y) => viewport.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 11, pointerType: 'mouse', button: 0,
    buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y
  }));
  const checks = [];

  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  await click('[data-action="startTest"]');
  await wait(900);
  let state = battle();
  check(state && state.active, 'battle did not start');
  check(document.documentElement.classList.contains('combat-mode'), 'combat layout mode not enabled');
  check(!document.querySelector('#combatUi').hidden, 'combat HUD hidden');
  check(document.querySelector('.workbench').getBoundingClientRect().width === 0, 'side panel still visible in combat');
  check(rect().width > window.innerWidth * .8, 'viewport is not full width: ' + rect().width);
  check(document.querySelectorAll('#cuParts .cu-part').length === 4, 'sectional damage bars missing');
  check(document.querySelector('#cuPartHull')?.style.width, 'hull section bar has no width');
  checks.push('full-bleed combat layout + HUD + four section bars');

  // The first frame must aim straight down the hull, not snap the turret sideways.
  check(Math.abs(state.turretYaw) < .2, 'turret spun on the first frame: ' + state.turretYaw);
  check(Math.abs(state.pitch) < .2, 'barrel elevation wrong at start: ' + state.pitch);
  checks.push('straight-ahead initial aim');

  // Fire at the centre of the screen: a straight shell must leave the barrel.
  let box = rect();
  pointer('pointermove', box.left + box.width * .5, box.top + box.height * .45);
  await wait(250);
  pointer('pointerdown', box.left + box.width * .5, box.top + box.height * .45);
  await wait(120);
  pointer('pointerup', box.left + box.width * .5, box.top + box.height * .45);
  await wait(250);
  state = battle();
  check(state.shots > 0, 'firing produced no shells');
  checks.push('direct-fire shot');

  // Artillery support: F calls a barrage and starts a cooldown.
  key('keydown', 'KeyF'); key('keyup', 'KeyF');
  await wait(300);
  state = battle();
  check(text('#cuSkill').includes('s'), 'skill cooldown did not start: ' + text('#cuSkill'));
  check(text('#cuFeed').includes('炮火支援'), 'no barrage call in the feed');
  check(text('#cuRadio').includes('炮火支援'), 'no radio subtitle for the barrage call: ' + text('#cuRadio'));
  checks.push('artillery support + cooldown + radio subtitle');

  // Driving still works, and the HUD bars are alive.
  const startZ = state.position[1];
  key('keydown', 'KeyW');
  await wait(1200);
  key('keyup', 'KeyW');
  state = battle();
  check(state.position[1] > startZ + 3, 'tank did not drive (z=' + state.position[1] + ')');
  check(/\d+ \/ \d+/.test(text('#cuHp')), 'health readout did not render: ' + text('#cuHp'));
  check(document.querySelector('#cuMap').width > 0, 'minimap missing');
  checks.push('driving + HUD readouts');

  // The mouse must only move the view and the aim. It must never turn the hull: A/D owns that.
  const yawBefore = state.yaw;
  box = rect();
  pointer('pointermove', box.left + box.width * .16, box.top + box.height * .5);
  await wait(450);
  pointer('pointermove', box.left + box.width * .84, box.top + box.height * .5);
  await wait(450);
  state = battle();
  check(Math.abs(state.yaw - yawBefore) < .03, 'moving the mouse turned the hull: ' + yawBefore + ' -> ' + state.yaw);
  key('keydown', 'KeyD');
  await wait(900);
  key('keyup', 'KeyD');
  state = battle();
  check(Math.abs(state.yaw - yawBefore) > .25, 'A/D did not turn the hull (' + state.yaw + ')');
  checks.push('mouse never turns the hull, A/D does');

  // Finishing drops out of the combat layout again.
  for (const id of ['road-1', 'road-2', 'road-3', 'guard']) {
    const button = document.querySelector('[data-action="destroyEnemy"][data-id="' + id + '"]');
    if (button && !button.disabled) await click('[data-action="destroyEnemy"][data-id="' + id + '"]');
  }
  const base = document.querySelector('[data-action="destroyBase"]');
  if (base && !base.disabled) await click('[data-action="destroyBase"]');
  await wait(600);
  check(!document.documentElement.classList.contains('combat-mode'), 'combat layout stayed after victory');
  check(document.querySelector('#combatUi').hidden, 'combat HUD stayed after victory');
  checks.push('layout restored after the battle');

  return { passed: true, checks };
})()
