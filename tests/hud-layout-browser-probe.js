(async () => {
  // HUD 布局回归探针：不测玩法，只测「界面有没有压字、溢出、挡住鼠标」。
  // 用法：node tools/pseudo3d/shoot.js --page=mode3d.html --evalFile=tests/hud-layout-browser-probe.js --out=tools/pseudo3d/shots/hud-layout-tested.png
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
  const viewport = document.querySelector('#viewport');
  const rect = () => viewport.getBoundingClientRect();
  const box = selector => {
    const element = document.querySelector(selector);
    if (!element || element.hidden) return null;
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') return null;
    return element.getBoundingClientRect();
  };
  const intersects = (a, b) => a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const checks = [];

  // ---------------------------------------------------------------- 车间
  await wait(900);
  const page = document.documentElement;
  check(page.scrollWidth <= window.innerWidth + 1, 'workshop page overflows horizontally: ' + page.scrollWidth + ' / ' + window.innerWidth);

  // 悬停「可装部件」→ 验收单出现装配预览（影子条 + 差值），且不改动制造按钮状态。
  const card = [...document.querySelectorAll('[data-action="addPart"]')].find(element => !element.disabled);
  check(card, 'no enabled palette row to hover');
  const manufacture = document.querySelector('[data-action="manufacture"]');
  const disabledBefore = manufacture.disabled;
  card.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerId: 31, pointerType: 'mouse' }));
  await wait(120);
  const previewNote = document.querySelector('#report .preview-note');
  check(previewNote, 'hovering a part did not render the preview note');
  check(previewNote.textContent.includes('预览'), 'preview note text: ' + previewNote.textContent);
  check(document.querySelector('#report .shadow-bar'), 'hovering a part did not render the shadow bar');
  check(manufacture.disabled === disabledBefore, 'hovering a part changed the manufacture button state');
  card.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerId: 31, pointerType: 'mouse' }));
  await wait(120);
  check(!document.querySelector('#report .preview-note'), 'preview note stayed after the pointer left');
  checks.push('workshop: no overflow + hover preview with shadow bar');

  // ---------------------------------------------------------------- 战斗
  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  await click('[data-action="startTest"]');
  await wait(900);
  check(document.documentElement.classList.contains('combat-mode'), 'combat layout not enabled');
  check(!box('.head'), 'the page header still takes screen space in battle');
  const shot = rect();
  check(shot.width > window.innerWidth * .95, 'battle viewport is not full width: ' + shot.width);
  check(shot.height > window.innerHeight * .8, 'battle viewport is not full height: ' + shot.height);
  checks.push('battle: header folded away, 3D viewport fills the screen');

  // HUD 必须点击穿透，否则鼠标锁定和开火都会被浮层吃掉。
  const root = document.querySelector('#combatUi');
  check(getComputedStyle(root).pointerEvents === 'none', 'combat HUD is not click-through');
  const centre = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
  check(centre && centre.tagName === 'CANVAS', 'the screen centre is covered by the HUD: ' + (centre && centre.tagName));
  checks.push('battle: HUD is click-through');

  // 每张纸签都要落在视口内，否则小屏上就会被裁掉。
  const slips = [...document.querySelectorAll('#combatUi .cu-slip')].filter(element => !element.hidden && getComputedStyle(element).display !== 'none');
  check(slips.length >= 5, 'expected at least five paper slips, found ' + slips.length);
  for (const slip of slips) {
    const boxed = slip.getBoundingClientRect();
    check(boxed.width > 0 && boxed.height > 0, 'a paper slip has no size: ' + slip.className);
    check(boxed.left >= -1 && boxed.top >= -1, 'a paper slip is off the top/left edge: ' + slip.className + ' @ ' + boxed.left + ',' + boxed.top);
    check(boxed.right <= window.innerWidth + 1, 'a paper slip overflows the right edge: ' + slip.className + ' @ ' + boxed.right);
    check(boxed.bottom <= window.innerHeight + 1, 'a paper slip overflows the bottom edge: ' + slip.className + ' @ ' + boxed.bottom);
  }
  checks.push('battle: every paper slip stays inside the viewport (' + slips.length + ')');

  // P0 信息不能互相压住。
  const vitals = box('.cu-vitals'), objective = box('.cu-objective'), timer = box('.cu-timer');
  const bottom = box('.cu-bottom'), skill = box('.cu-skill'), map = box('.cu-mapwrap');
  check(!intersects(vitals, objective), 'vitals slip overlaps the objective');
  check(!intersects(objective, timer), 'objective overlaps the timer');
  check(!intersects(bottom, skill), 'bottom tape overlaps the skill stamp');
  check(!intersects(map, timer), 'minimap overlaps the timer');
  checks.push('battle: P0 blocks do not overlap');

  // 关键数值的字号下限（纸签上允许小字注释，但读数不能小）。
  for (const selector of ['#cuName', '#cuHp', '#cuObjective', '#cuTimer', '#cuGun']) {
    const element = document.querySelector(selector);
    check(element, 'missing readout: ' + selector);
    const size = parseFloat(getComputedStyle(element).fontSize);
    check(size >= 11, selector + ' is too small: ' + size + 'px');
  }
  check(/\d+ \/ \d+/.test(document.querySelector('#cuHp').textContent), 'health readout format changed: ' + document.querySelector('#cuHp').textContent);
  checks.push('battle: readouts keep a 11px floor + health format');

  // 双准星：把炮口甩到侧面，炮塔追上来之前，炮口环必须和准星分开并连一条虚线。
  // 炮塔每秒 2.6 rad，140 px 的甩动只追 60 ms 左右，所以这里按帧轮询抓那一段过渡。
  let area = rect();
  const pointer = (type, x, y) => viewport.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 41, pointerType: 'mouse', button: 0, buttons: 0, clientX: x, clientY: y
  }));
  const ring = document.querySelector('#cuGunRing');
  const link = document.querySelector('#cuLink');
  const crosshair = document.querySelector('#crosshair');
  const linkLine = document.querySelector('#cuLinkLine');
  pointer('pointermove', area.left + area.width * .34, area.top + area.height * .46);
  await wait(320);
  let observedGap = 0, observedLine = 0;
  const visible = node => Boolean(node) && !node.hasAttribute('hidden') && getComputedStyle(node).display !== 'none';
  const sample = () => {
    if (!visible(ring) || !visible(link)) return;
    const ringBox = ring.getBoundingClientRect(), crossBox = crosshair.getBoundingClientRect();
    const gap = Math.hypot(
      (ringBox.left + ringBox.right) / 2 - (crossBox.left + crossBox.right) / 2,
      (ringBox.top + ringBox.bottom) / 2 - (crossBox.top + crossBox.bottom) / 2
    );
    if (gap > 8) {
      observedGap = gap;
      observedLine = Number(linkLine.getAttribute('x2')) > 0 && Number(linkLine.getAttribute('y2')) > 0 ? 1 : 0;
    }
  };
  pointer('pointermove', area.left + area.width * .30, area.top + area.height * .46);
  for (let index = 0; index < 30 && !observedGap; index++) { await wait(16); sample(); }
  pointer('pointermove', area.left + area.width * .18, area.top + area.height * .46);
  for (let index = 0; index < 40 && !observedGap; index++) { await wait(16); sample(); }
  check(observedGap > 8, 'the gun-solution ring never separated from the crosshair while the turret was slewing');
  check(observedLine === 1, 'the intent/solution link line had no endpoint while the rings were apart');
  check(visible(ring), 'the gun-solution ring is missing after the turret settles');
  checks.push('battle: intent vs gun-solution ring separate while slewing (gap ' + observedGap.toFixed(0) + 'px)');

  // 装甲图与受击批注必须在 DOM 里（有受击才着色，这里只验证结构）。
  for (const id of ['#cuFaceFront', '#cuFaceRear', '#cuFaceLeft', '#cuFaceRight']) {
    const face = document.querySelector(id);
    check(face && face.dataset.level !== undefined, 'armour diagram segment missing: ' + id);
  }
  check(document.querySelector('#cuNote').textContent.includes('受击'), 'the hit note has no text');
  check(document.querySelector('#cuArc') && document.querySelector('#cuArcPath'), 'the damage-direction arc is missing');
  checks.push('battle: armour diagram, hit note and damage arc are wired');

  // 结束后浮层要收干净，不能留在重建后的关卡上。
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
  for (const id of ['road-1', 'road-2', 'road-3', 'guard']) {
    const element = document.querySelector('[data-action="destroyEnemy"][data-id="' + id + '"]');
    if (element && !element.disabled) await click('[data-action="destroyEnemy"][data-id="' + id + '"]');
  }
  const baseButton = document.querySelector('[data-action="destroyBase"]');
  if (baseButton && !baseButton.disabled) await click('[data-action="destroyBase"]');
  await wait(600);
  check(!document.documentElement.classList.contains('combat-mode'), 'combat layout stayed after the battle');
  check(document.querySelector('#cuGunRing').hidden, 'the gun ring survived the battle');
  check(document.querySelector('#cuLink').hasAttribute('hidden'), 'the link line survived the battle');
  check(document.querySelector('#cuArc').hasAttribute('hidden'), 'the damage arc survived the battle');
  check(document.querySelector('#crosshair').hidden, 'the crosshair survived the battle');
  checks.push('battle: overlays are parked after the battle');

  return { passed: true, checks };
})()
