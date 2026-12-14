(async () => {
  // 车间拖拽手感回归（2026-12-14）：磁吸 = 拖动时就落在松手点。
  // 断言：拖动中部件世界坐标 == ghost 位置（所见即所得）；松手后部件不再二次位移；
  // ghost 的状态色只能是 ok / overlap / invalid 三种之一；拖拽中选中框让位给 ghost。
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const round = values => values.map(value => Number(value.toFixed(3)));
  // 从 matrixWorld 取平移，避免依赖 THREE 全局。
  const worldOf = object => { const e = object.matrixWorld.elements; return round([e[12], e[13], e[14]]); };
  const same = (a, b, tolerance = 1e-2) => a && b && a.every((value, index) => Math.abs(value - b[index]) <= tolerance);
  await wait(700);

  const scene = window.__steel3d?.runtime?.scene;
  check(scene, 'no 3D scene');
  const ghost = scene.getObjectByName('drag-ghost');
  const marker = scene.getObjectByName('selection-marker');
  check(ghost && marker, 'drag ghost or selection marker missing');
  const ghostBody = ghost.children.find(child => child.isMesh);
  check(ghostBody, 'ghost has no body mesh');

  let tank = null;
  window.__steel3d.runtime.content.traverse(object => { if (!tank && object.userData?.parts?.get) tank = object; });
  check(tank, 'the workshop tank is not in the scene');
  const snapshot = () => new Map([...tank.userData.parts].map(([id, group]) => [id, worldOf(group)]));

  const viewport = document.querySelector('#viewport');
  const rect = viewport.getBoundingClientRect();
  const pointer = (type, x, y) => new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 7, pointerType: 'mouse', button: 0,
    buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y
  });
  const startX = rect.left + rect.width / 2, startY = rect.top + rect.height * 0.52;

  const before = snapshot();
  viewport.dispatchEvent(pointer('pointerdown', startX, startY));
  await wait(90);
  for (let step = 1; step <= 6; step++) {
    viewport.dispatchEvent(pointer('pointermove', startX + step * 14, startY - step * 9));
    await wait(60);
  }
  await wait(250);

  const during = snapshot();
  const moved = [...during.keys()].filter(id => !same(during.get(id), before.get(id), 1e-3));
  check(moved.length === 1, 'expected exactly one dragged part, got ' + moved.length);
  const partId = moved[0];
  const part = during.get(partId), ghostPosition = round([ghost.position.x, ghost.position.y, ghost.position.z]);
  const color = ghostBody.material.color.getHexString();

  check(ghost.visible === true, 'no ghost while dragging');
  check(['9fd66b', 'e8b23c', 'e05c4a'].includes(color), 'ghost has an unknown status colour: ' + color);
  check(same(part, ghostPosition), `the part is not on its landing spot: part ${part} vs ghost ${ghostPosition}`);
  check(marker.visible === false, 'the amber selection box still fights the ghost while dragging');

  viewport.dispatchEvent(pointer('pointerup', startX + 84, startY - 54));
  await wait(400);

  const after = worldOf(tank.userData.parts.get(partId));
  check(same(after, ghostPosition), `releasing moved the part again: ${ghostPosition} -> ${after}`);
  check(!ghost.visible, 'the ghost survived the drop');

  return { passed: true, partId, before: before.get(partId), during: part, color, after };
})()
