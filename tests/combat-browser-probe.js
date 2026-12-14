(async () => {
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
  const battle = () => window.__steel3d?.battle?.() || null;
  const info = () => window.__steel3d?.info?.() || { available: false };
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true }));
  const viewport = document.querySelector('#viewport');
  const rect = () => viewport.getBoundingClientRect();
  const pointer = (type, x, y) => viewport.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 11, pointerType: 'mouse', button: 0,
    buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y
  }));
  const checks = [];

  // Enter the first level with the starter tank and start the real battle.
  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  check(info().environment === 'level', 'level environment not activated');
  check(battle() === null, 'battle existed before starting');
  await click('[data-action="startTest"]');
  await wait(700);
  let state = battle();
  check(state && state.active, 'battle did not start');
  check(state.status === 'running', `run status ${state.status}`);
  check(state.maxHealth > 0 && state.health > 0, 'player has no health');
  check(state.total === 4, 'expected four enemies');
  check(document.querySelector('#crosshair') && !document.querySelector('#crosshair').hidden, 'crosshair hidden in battle');
  check(document.querySelector('#cameraCapsule').hidden, 'camera capsule shown in battle');
  // One control contract now: the HUD must not advertise a retired model switch.
  check(!text('#cuGun').includes('锚定'), 'the HUD still names a control model');
  checks.push('battle start + HUD');

  // Drive forward: the tank must move under kinematic control.
  const startZ = state.position[1];
  key('keydown', 'KeyW');
  await wait(2000);
  key('keyup', 'KeyW');
  state = battle();
  check(state && state.position[1] > startZ + 4, `tank did not drive (z=${state?.position[1]})`);
  checks.push('kinematic driving');

  // Aiming is mouse-driven: the cursor picks the world point, the turret slews onto it and
  // the gunner solves the elevation for that range. Pointer lock is unavailable headless, so
  // this exercises the cursor fallback, which is the same code path an embedded pane uses.
  let box = rect();
  const move = (x, y) => viewport.dispatchEvent(new PointerEvent('pointermove', {
    bubbles: true, cancelable: true, pointerId: 12, pointerType: 'mouse', buttons: 0, clientX: x, clientY: y
  }));
  const initial = battle();
  check(initial.elevation !== undefined && initial.range > 20, 'the HUD range is missing (' + initial.range + ')');
  check(text('#cuGun').includes('射程'), 'the HUD does not show the gun range');
  // Just in front of the hull's nose: below ~68% of the screen the ray points at ground the
  // tank has already driven past.
  move(box.left + box.width * .5, box.top + box.height * .6);
  await wait(500);
  const near = battle();
  check(near.range < initial.range, 'pointing at the ground in front did not shorten the shot (' + initial.range + ' -> ' + near.range + ')');
  move(box.left + box.width * .5, box.top + box.height * .34);
  await wait(500);
  const far = battle();
  check(far.range > near.range + 10, 'pointing at the horizon did not extend the shot (' + near.range + ' -> ' + far.range + ')');
  checks.push('mouse range control');

  // Put the reticle on the first enemy, let the turret settle, then fire.
  const screen = window.__steel3d.enemyScreen(0);
  check(screen, 'the first enemy is not on screen');
  move(box.left + screen.x * box.width, box.top + screen.y * box.height);
  await wait(1400);
  const aimed = battle();
  // The tank has driven forward by now, so compare the turret's WORLD heading against the
  // bearing to the enemy rather than assuming the spawn position.
  // The enemy may be moving (cover/flank AI), so compare the turret with the reticle's world
  // point rather than with the enemy's current hull position.
  const [aimX, aimZ] = aimed.aim;
  const bearing = Math.atan2(aimX - aimed.position[0], aimZ - aimed.position[1]);
  const heading = aimed.yaw + aimed.turretYaw;
  const miss = Math.abs(Math.atan2(Math.sin(heading - bearing), Math.cos(heading - bearing)));
  check(miss < .08, 'the turret did not follow the reticle (' + miss.toFixed(3) + ' rad off)');
  const fresh = window.__steel3d.enemyScreen(0) || screen;
  move(box.left + fresh.x * box.width, box.top + fresh.y * box.height);
  await wait(250);
  pointer('pointerdown', box.left + fresh.x * box.width, box.top + fresh.y * box.height);
  await wait(140);
  pointer('pointerup', box.left + fresh.x * box.width, box.top + fresh.y * box.height);
  for (let index = 0; index < 30; index++) {
    await wait(200);
    state = battle();
    if (!state || state.hits > 0) break;
  }
  state = battle();
  const damaged = Boolean(state && state.enemyHealth.some(health => health < 140));
  check(state && state.shots > 0, 'firing produced no shells');
  check(state.hits > 0 || damaged, 'shells never connected with the enemy');
  checks.push('mouse aim + solved elevation + ballistic hit');

  // Push past the trigger line: the enemy must return fire.
  // 22 s instead of 12: an engaged tank hides behind cover while reloading (COMBAT.enemy
  // coverHideReload 0.65 s) and the reload is random, so a short window sometimes sees a whole
  // hide-peek cycle with no shot — that was the "enemy never fired back" flake.
  key('keydown', 'KeyW');
  for (let index = 0; index < 90; index++) {
    await wait(250);
    state = battle();
    if (!state || state.projectiles > 0 || state.health < state.maxHealth) break;
  }
  key('keyup', 'KeyW');
  state = battle();
  check(state && (state.projectiles > 0 || state.health < state.maxHealth), 'enemy never fired back');
  check(text('#sceneHud').includes('敌坦'), 'battle HUD did not render');
  checks.push('enemy AI + HUD');

  // Finishing through the dev buttons must drop out of combat and rebuild the wreck scene.
  for (const id of ['road-1', 'road-2', 'road-3', 'guard']) {
    const button = document.querySelector(`[data-action="destroyEnemy"][data-id="${id}"]`);
    if (button && !button.disabled) await click(`[data-action="destroyEnemy"][data-id="${id}"]`);
  }
  const base = document.querySelector('[data-action="destroyBase"]');
  if (base && !base.disabled) await click('[data-action="destroyBase"]');
  check(text('#report').includes('胜利条件达成'), 'victory not reported');
  check(battle() === null || battle().active === false, 'combat still active after victory');
  await wait(700);
  check(document.querySelector('#crosshair').hidden, 'crosshair still visible after the battle');
  checks.push('victory + combat teardown');

  return { passed: true, checks };
})()
