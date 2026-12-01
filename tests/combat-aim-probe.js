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
  const battle = () => window.__steel3d?.battle?.() || null;
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true }));
  const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
  // A relative mouse event is what pointer lock delivers; both the gun heading and the camera
  // pitch read movementX/Y, so this is the closest a headless probe can get to real mouse look.
  const move = (dx, dy) => document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: dx, movementY: dy }));
  const cameraBearing = () => {
    const state = battle();
    const camera = window.__steel3d.runtime.camera.position;
    return Math.atan2(camera.x - state.position[0], camera.z - state.position[1]);
  };
  const checks = [];

  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  await click('[data-action="startTest"]');
  await wait(800);
  let state = battle();
  check(state && state.active, 'battle did not start');
  check(state.control === undefined, 'the retired control-model field is still published');

  // Headless Chrome never grants pointer lock, so force the locked branch the real game gets
  // after the first click.
  check(window.__steel3d.forceLock(true) === true, 'forceLock did not engage');
  await wait(300);
  check(battle().locked === true, 'the battle does not report a locked pointer');
  move(0, 0); // the lock warp is swallowed by ignoreNextMove
  await wait(900); // let the chase camera ease in behind its anchor
  checks.push('pointer-locked branch engaged');

  // The camera rides the gun heading, so the centre pixel is the aim.
  state = battle();
  const aimFromCamera = wrap(cameraBearing() - (state.aimYaw + Math.PI));
  check(Math.abs(aimFromCamera) < .14,
    'the camera is not behind the gun (' + cameraBearing().toFixed(2) + ' vs ' + (state.aimYaw + Math.PI).toFixed(2) + ')');
  checks.push('camera rides the gun');

  // A/D turns the hull only: the aim stays in world space and the turret counter-rotates.
  const aimBefore = state.aimYaw;
  key('keydown', 'KeyA');
  await wait(800);
  key('keyup', 'KeyA');
  await wait(140);
  state = battle();
  check(Math.abs(state.yaw) > .4, 'A/D did not turn the hull (' + state.yaw + ')');
  check(Math.abs(wrap(state.aimYaw - aimBefore)) < .03,
    'the hull turn dragged the aim (' + aimBefore.toFixed(2) + ' -> ' + state.aimYaw.toFixed(2) + ')');
  const held = wrap(state.yaw + state.turretYaw);
  check(Math.abs(wrap(held - state.aimYaw)) < .06,
    'the turret did not counter-rotate (' + held.toFixed(2) + ' vs ' + state.aimYaw.toFixed(2) + ')');
  checks.push('hull turn holds the world aim');

  // Mouse X owns the heading at 0.0012 rad/px. One event is clamped to 140 px, so ask for 100.
  // Mouse X must turn the view the SAME way the mouse moves: moving right rotates the camera to
  // the right, so the view's new forward gains a component along the OLD right vector. Magnitude
  // alone cannot catch an inverted axis, which is exactly the bug this asserts against.
  const cameraAxes = () => {
    const m = window.__steel3d.runtime.camera.matrixWorld.elements;
    return {
      right: { x: m[0], y: m[1], z: m[2] },
      forward: { x: -m[8], y: -m[9], z: -m[10] }
    };
  };
  await wait(700); // let a previous turn settle so the baseline is steady
  const aimTurn = battle().aimYaw;
  const axesBefore = cameraAxes();
  move(100, 0);
  await wait(400);
  const axesAfter = cameraAxes();
  const turned = wrap(battle().aimYaw - aimTurn);
  check(Math.abs(Math.abs(turned) - .12) < .03, 'mouse X did not turn the gun by 100 px (' + turned.toFixed(3) + ' rad)');
  const swing = (axesAfter.forward.x - axesBefore.forward.x) * axesBefore.right.x
    + (axesAfter.forward.z - axesBefore.forward.z) * axesBefore.right.z;
  check(swing > .02, 'mouse right did not turn the view right (swing ' + swing.toFixed(3) + ')');
  checks.push('mouse X owns the heading, in the right direction');

  // Exactly one reticle: the gun-solution ring only carries information while the turret is still
  // slewing. Once it has caught up the centre crosshair IS the gun, so a second ring reads as a
  // duplicate crosshair.
  await wait(900);
  const ring = document.querySelector('#cuGunRing');
  check(document.querySelector('#crosshair') && !document.querySelector('#crosshair').hidden, 'the crosshair is hidden');
  check(!ring || ring.hidden, 'a second reticle (gun-solution ring) is still drawn once the turret is aligned');
  checks.push('single reticle');

  // Mouse Y tilts the view; the reticle range is a consequence of where the camera looks, not a
  // dial. Looking up must extend the shot and looking back down must restore the view.
  // The camera forward is the matrix's -Z column; Euler angles are ambiguous once the chase
  // camera sits behind the hull at yaw ≈ π, so read the forward vector instead.
  const forwardY = () => -window.__steel3d.runtime.camera.matrixWorld.elements[9];
  await wait(900); // let the chase camera finish easing after the mouse-X turn
  const pitchBefore = forwardY();
  const rangeBefore = battle().aimDistance;
  move(0, -120);
  await wait(400);
  const pitchedUp = forwardY();
  const rangeUp = battle().aimDistance;
  check(pitchedUp > pitchBefore + .01, 'mouse Y did not tilt the camera up (' + pitchBefore.toFixed(3) + ' -> ' + pitchedUp.toFixed(3) + ')');
  check(rangeUp > rangeBefore + 5, 'looking up did not extend the shot (' + rangeBefore.toFixed(1) + ' -> ' + rangeUp.toFixed(1) + ')');
  move(0, 120);
  await wait(1200);
  check(Math.abs(forwardY() - pitchBefore) < .02,
    'the view tilt is not reversible (' + pitchBefore.toFixed(3) + ' -> ' + forwardY().toFixed(3) + ')');
  check(Math.abs(battle().aimDistance - rangeBefore) < 8,
    'the reticle range did not come back with the view (' + rangeBefore.toFixed(1) + ' vs ' + battle().aimDistance.toFixed(1) + ')');
  checks.push('mouse Y tilts the view');

  // Firing still produces a shell.
  const shots = battle().shots;
  key('keydown', 'Space');
  await wait(140);
  key('keyup', 'Space');
  await wait(400);
  check(battle().shots > shots, 'the gun did not fire');
  checks.push('firing');

  window.__steel3d.forceLock(false);
  return { passed: true, checks };
})()
