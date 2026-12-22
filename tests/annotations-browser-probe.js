(async () => {
  // B2 投影标注层探针（2026-12-18）
  // 跑法：node tools/pseudo3d/shoot.js --page=mode3d.html --evalFile=tests/annotations-browser-probe.js --debugPort=9444 --port=8124 --wait=6000 --out=tools/pseudo3d/shots/annotations.png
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
  const text = selector => document.querySelector(selector)?.textContent || '';
  const ann = () => window.__steel3d?.annotations?.() || null;
  const checks = [];

  for (let index = 0; index < 160; index++) { await wait(50); if (!document.querySelector('#workspace').inert && window.__steel3d?.annotations) break; }
  if (!document.querySelector('#guide').hidden) { document.querySelector('#guideSkip').click(); await wait(200); }

  // 1) 默认选中基础火炮：红圈 + 部件名 + 两条蓝笔尺寸线。
  let a = ann();
  check(a, '__steel3d.annotations() missing');
  check(a.visible, 'annotations overlay is hidden in the workshop');
  check(a.pointerEvents === 'none', 'annotations overlay intercepts pointer events: ' + a.pointerEvents);
  check(getComputedStyle(document.querySelector('#annotations')).pointerEvents === 'none', 'overlay pointer-events is not none');
  check(a.ellipse && a.ellipse.width > 20 && a.ellipse.height > 20, 'selected-part red ellipse missing: ' + JSON.stringify(a.ellipse));
  check(a.part.includes('基础火炮'), 'part label is not the selected part name: ' + a.part);
  check(a.dims.startsWith('M') && a.dims.length > 30, 'blue dimension path missing: ' + a.dims);
  check(a.length.includes('车长') && a.length.includes('m'), 'length label missing: ' + a.length);
  check(a.width.includes('车宽') && a.width.includes('m'), 'width label missing: ' + a.width);
  const centre = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  check(centre && centre.tagName === 'CANVAS', 'annotations block the viewport centre: ' + (centre && centre.tagName));
  checks.push('B2: red ellipse + part label + blue length/width lines, click-through');

  // 2) 相机转动 → 投影跟着变（auto rotate 800 ms）。
  const before = a.ellipse;
  await click('[data-camera="auto"]');
  await wait(900);
  await click('[data-camera="orbit"]');
  let b = ann();
  check(b.visible && b.ellipse, 'annotations disappeared while the camera moved');
  const moved = Math.hypot((b.ellipse.x + b.ellipse.width / 2) - (before.x + before.width / 2), (b.ellipse.y + b.ellipse.height / 2) - (before.y + before.height / 2));
  check(moved > 4, 'red ellipse did not follow the camera (moved ' + moved.toFixed(1) + 'px)');
  check(b.dims !== a.dims, 'dimension lines did not re-project with the camera');
  checks.push('B2: ellipse + dimension lines follow the camera (moved ' + moved.toFixed(1) + 'px)');

  // 3) 换选中部件 → 部件名和红圈都跟着换。
  const select = document.querySelector('#selectedPart');
  check(select && select.options.length > 1, 'selectedPart select missing');
  const other = [...select.options].find(option => option.value !== select.value);
  select.value = other.value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  await wait(150);
  b = ann();
  check(b.visible && b.ellipse, 'ellipse missing after selecting another part');
  check(b.part && b.part !== a.part, 'part label did not follow the new selection: ' + a.part + ' -> ' + b.part);
  checks.push('B2: selection change updates the label + ellipse (' + a.part + ' -> ' + b.part + ')');

  // 4) Esc 取消选中 → 红圈与部件名收起，尺寸线仍留着。
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
  await wait(200);
  b = ann();
  check(b.visible, 'overlay hidden after deselecting');
  check(b.ellipse === null, 'red ellipse stayed after deselecting');
  check(b.part === '', 'part label stayed after deselecting');
  check(b.length.includes('车长') && b.width.includes('车宽'), 'dimension lines vanished with the selection');
  checks.push('B2: deselect hides the ellipse but keeps the vehicle dimensions');

  // 5) 切到仓库 → 标注层收起。
  await click('[data-tab="garage"]');
  await wait(200);
  b = ann();
  check(!b.visible, 'annotations overlay stayed on the garage tab');
  await click('[data-tab="workshop"]');
  await wait(200);
  b = ann();
  check(b.visible && b.length.includes('车长'), 'annotations did not come back in the workshop');
  checks.push('B2: overlay hidden outside the workshop and restored on return');

  return { passed: true, checks };
})()
