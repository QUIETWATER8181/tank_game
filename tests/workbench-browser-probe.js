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
    // SVG <g> nodes (the A1 level map) have no HTMLElement.click(); dispatch the same event.
    if (typeof element.click === 'function') element.click();
    else element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await settle();
  };
  const change = async (selector, value) => {
    const element = document.querySelector(selector);
    check(element, `missing input: ${selector}`);
    element.value = value; element.dispatchEvent(new Event('change', { bubbles: true })); await settle();
  };
  const text = selector => document.querySelector(selector)?.textContent || '';
  const checks = [];
  const info = () => window.__steel3d?.info?.() || { available: false };

  check(text('#storageStatus').includes('已连接'), 'storage unavailable');
  check(info().available && info().environment === 'workshop', 'workshop scene missing');
  check(info().calls > 40, 'tank model not rendered');
  checks.push('workshop scene');

  await click('[data-action="grant"]');
  check(text('#workspace').includes('零件：100'), 'grant did not add 100 parts');
  await click('[data-action="addPart"][data-part="armor"]');
  check(text('#workspace').includes('零件：70'), 'armor unlock did not deduct 30');
  check(text('#report').includes('结构通过'), 'armored tank invalid');
  check(text('#workspace').includes('硬装甲板'), 'armor not selected after install');
  checks.push('palette install + unlock');

  const yawBefore = text('#yawOutput');
  await click('[data-action="rotateRight"]');
  check(text('#yawOutput') !== yawBefore, 'rotate button did not change yaw');
  await click('[data-action="undo"]');
  check(text('#message').includes('已撤销'), 'undo missing');
  checks.push('rotate + undo');

  await change('[data-coordinate="0"]', '20');
  check(text('#report').includes('需要调整'), 'detached part accepted');
  check(document.querySelector('[data-action="manufacture"]').disabled, 'invalid manufacture allowed');
  await change('[data-coordinate="0"]', '0');
  check(text('#report').includes('结构通过'), 'restored armor invalid');
  checks.push('coordinate validation');

  const viewport = document.querySelector('#viewport');
  const rect = viewport.getBoundingClientRect();
  const startX = rect.left + rect.width / 2, startY = rect.top + rect.height * 0.52;
  const pointer = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y });
  viewport.dispatchEvent(pointer('pointerdown', startX, startY));
  viewport.dispatchEvent(pointer('pointermove', startX + 60, startY));
  viewport.dispatchEvent(pointer('pointermove', startX + 90, startY));
  viewport.dispatchEvent(pointer('pointerup', startX + 90, startY));
  await wait(250);
  check(text('#message').includes('移动'), '3D drag did not move a part');
  check(!document.querySelector('[data-action="undo"]').disabled, 'drag did not create history');
  await click('[data-action="undo"]');
  check(text('#report').includes('结构通过'), 'undo of drag left invalid build');
  checks.push('3D pick + drag + snap + undo');

  await click('[data-action="snap"]');
  check(text('#snapButton').includes('0.25'), 'snap toggle did not cycle');
  checks.push('snap toggle');

  await click('[data-camera="auto"]');
  check(document.querySelector('[data-camera="auto"]').getAttribute('aria-pressed') === 'true', 'auto rotate not pressed');
  const beforeCamera = info().camera.join(',');
  await wait(700);
  check(info().camera.join(',') !== beforeCamera, 'auto rotate did not move camera');
  await click('[data-camera="orbit"]');
  check(document.querySelector('[data-camera="orbit"]').getAttribute('aria-pressed') === 'true', 'orbit mode not restored');
  checks.push('camera modes');

  await click('[data-action="save"]');
  await click('[data-action="manufacture"]');
  check(text('#workspace').includes('坦克仓库'), 'garage not shown after manufacture');
  await click('[data-action="prepare"]');
  check(info().environment === 'level', 'level environment not activated');
  const focus = window.__steel3d.levelFocus();
  check(focus && focus.player && Object.keys(focus).filter(key => key.startsWith('road-') || key === 'guard').length === 4, 'level focus points missing');
  checks.push('manufacture + level scene');

  await click('[data-action="camOverview"]');
  await wait(1400);
  check(Math.abs(info().target[2] - 116) < 2, 'overview camera did not target the corridor');
  await click('[data-action="camPlayer"]');
  await wait(900);
  check(Math.abs(info().target[2] - 8) < 2, 'player camera did not target the tank');
  checks.push('camera presets');

  await click('[data-action="startTest"]');
  await click('[data-action="destroyBase"]');
  check(text('#report').includes('检验进行中'), 'base alone won the level');
  for (const id of ['road-1', 'road-2', 'road-3', 'guard']) await click(`[data-action="destroyEnemy"][data-id="${id}"]`);
  check(text('#report').includes('胜利条件达成'), 'victory missing');
  const nextButton = document.querySelector('[data-action="next"]');
  check(nextButton && !nextButton.disabled, 'the next level is still locked after clearing level 01');
  await click('[data-action="next"]');
  check(text('#docTitle').includes('第二关'), 'level 02 was not prepared: ' + text('#docTitle'));
  check(info().environment === 'level', 'level 02 scene missing');
  const riverFocus = window.__steel3d.levelFocus();
  check(riverFocus && riverFocus['river-guard'] && riverFocus['ford-w'], 'level 02 focus points missing');
  check(document.querySelector('[data-action="next"]') === null, 'level 02 offered a third level');
  checks.push('level chain 01 -> 02');
  await click('[data-action="resetTest"]');
  await click('[data-action="startTest"]');
  await click('[data-action="destroyPlayer"]');
  check(text('#report').includes('失败条件达成'), 'defeat missing');
  checks.push('mission victory/defeat');

  await click('[data-tab="models"]');
  const jsonString = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }] });
  const json = new TextEncoder().encode(jsonString.padEnd(Math.ceil(jsonString.length / 4) * 4, ' '));
  const glb = new ArrayBuffer(28 + json.length + 36), view = new DataView(glb);
  [0x46546c67, 2, glb.byteLength, json.length, 0x4e4f534a].forEach((value, index) => view.setUint32(index * 4, value, true));
  new Uint8Array(glb, 20, json.length).set(json);
  view.setUint32(20 + json.length, 36, true); view.setUint32(24 + json.length, 0x004e4942, true);
  new Float32Array(glb, 28 + json.length).set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const transfer = new DataTransfer(); transfer.items.add(new File([glb], '自制三角形.glb'));
  document.querySelector('#modelFile').files = transfer.files;
  document.querySelector('#modelFile').dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  await click('[data-action="storeModel"]');
  check(text('#workspace').includes('自制三角形'), 'model library missing import');
  await click('[data-action="previewAsset"]');
  await click('[data-tab="workshop"]');
  check(document.querySelector('#boundModel').options.length === 2, 'player model not bindable');
  check(info().environment === 'workshop', 'workshop environment not restored');
  checks.push('model import + bind list');

  // core.bundle 不再由 mode3d.html 加载（只有探针用得到，玩家首屏不需要这份重复的规则层），
  // 这里按需注入。注入后 window.SteelJourneyCore 才存在。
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
  const profile = await repo.readProfile(), assets = await repo.listAssets();
  check(profile.tanks.length === 1 && assets.length === 1, 'persistent records missing');
  check(profile.blueprints.length >= 1, 'draft was not autosaved');
  checks.push('persistence');

  // ---------------------------------------------------------------- A1 地图选关
  // 从仓库卡片直接打开作战地图，选第二关；节点从 LEVELS / LEVEL_ORDER 生成，不锁关。
  for (let index = 0; index < 80; index++) {
    await wait(100);
    if ((await repo.readProfile()).campaign.cleared.includes('steel-journey-01')) break;
  }
  await click('[data-tab="garage"]');
  check(document.querySelectorAll('[data-action="openLevelMap"]').length === 1, 'garage card has no choose-level button');
  check(!text('[data-action="prepare"]').includes('第一关'), 'prepare button still hard-codes the first level name');
  await click('[data-action="openLevelMap"]');
  check(!document.querySelector('#levelMap').hidden, 'level map did not open from the garage');
  const nodes = [...document.querySelectorAll('#levelMap .map-node')];
  check(nodes.length === 2, 'level map should render two nodes, found ' + nodes.length);
  check(nodes.map(node => node.textContent).join('|').includes('第一关') && nodes.map(node => node.textContent).join('|').includes('第二关'), 'level map nodes lack level names');
  check(nodes.every(node => !node.hasAttribute('disabled') && !node.classList.contains('locked')), 'a level node is locked');
  const firstNode = document.querySelector('#levelMap .map-node[data-level="steel-journey-01"]');
  const secondNode = document.querySelector('#levelMap .map-node[data-level="steel-journey-02"]');
  check(firstNode && firstNode.classList.contains('cleared') && firstNode.textContent.includes('已通过'), 'cleared level has no passed stamp');
  check(secondNode && secondNode.classList.contains('current'), 'current campaign level is not highlighted');
  await click('#levelMap .map-node[data-level="steel-journey-02"]');
  check(document.querySelector('#levelMap').hidden, 'level map stayed open after choosing');
  check(text('#docTitle').includes('第二关'), 'choosing level 02 from the garage did not prepare it: ' + text('#docTitle'));
  check(info().environment === 'level', 'level 02 scene was not built');
  check((await repo.readProfile()).campaign.currentLevelId === 'steel-journey-02', 'chosen level was not written to the campaign');
  checks.push('A1: garage -> map -> level 02');
  // 再从仓库选回第一关重打。
  await click('[data-tab="garage"]');
  await click('[data-action="openLevelMap"]');
  await click('#levelMap .map-node[data-level="steel-journey-01"]');
  check(text('#docTitle').includes('第一关'), 'replaying level 01 from the map failed: ' + text('#docTitle'));
  check((await repo.readProfile()).campaign.currentLevelId === 'steel-journey-01', 'replayed level was not written to the campaign');
  checks.push('A1: garage -> map -> replay level 01');
  repo.close();
  return { passed: true, checks, viewportOverflow: document.documentElement.scrollWidth > innerWidth };
})()
