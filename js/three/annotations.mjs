import * as THREE from 'three';

// B2 投影标注层（2026-12-18）
//
// 把车间里选中的部件 AABB 投到屏幕上，画一只抖动红圈 + 部件名纸签；同时把整车的
// 车长 / 车宽画成两条蓝笔尺寸线（数据来自 assessment().metrics.size）。
//
// 约定：
// - 只读：不改场景、不写存档、不拦鼠标（overlay 的 pointer-events: none）。
// - 由 SceneRuntime.addFrameHook() 在每帧渲染前调用；相机矩阵 / 尺寸 / 选中状态签名没变时
//   直接 return，不重复投影（相机静止 = 零开销）。
// - 投影坐标与即将绘制的这一帧一致：调用前显式更新 camera.matrixWorldInverse。
export function createAnnotations({ runtime, overlay }) {
  if (!overlay) return { setProvider() {}, refresh() {}, hide() {}, dispose() {} };
  const host = runtime.host;
  const svg = overlay.querySelector('svg');
  const ellipse = overlay.querySelector('#annEllipse');
  const dims = overlay.querySelector('#annDims');
  const partLabel = overlay.querySelector('#annPartLabel');
  const lengthLabel = overlay.querySelector('#annLengthLabel');
  const widthLabel = overlay.querySelector('#annWidthLabel');
  const projected = new THREE.Vector3();
  let provider = null;
  let lastSignature = '';
  let visible = false;

  function setVisible(value) {
    if (visible === value) return;
    visible = value;
    overlay.hidden = !value;
  }

  // 世界点 → overlay 像素坐标。点位于相机后方（近平面内）返回 null，整组标注随之让位。
  function project(point, w, h) {
    projected.copy(point).applyMatrix4(runtime.camera.matrixWorldInverse);
    if (projected.z > -0.05) return null;
    projected.applyMatrix4(runtime.camera.projectionMatrix);
    return { x: (projected.x * .5 + .5) * w, y: (-projected.y * .5 + .5) * h };
  }

  function hideLabel(label) { if (label) label.hidden = true; }
  function placeLabel(label, x, y, text) {
    if (!label) return;
    label.hidden = false;
    label.textContent = text;
    label.style.left = `${x.toFixed(1)}px`;
    label.style.top = `${y.toFixed(1)}px`;
  }

  function drawDimensions(state, w, h) {
    const [W, , L] = state.size;
    const y = .12, margin = .85;
    const a = project(new THREE.Vector3(-W / 2 - margin, y, -L / 2), w, h);
    const b = project(new THREE.Vector3(-W / 2 - margin, y, L / 2), w, h);
    const c = project(new THREE.Vector3(-W / 2, y, L / 2 + margin), w, h);
    const d = project(new THREE.Vector3(W / 2, y, L / 2 + margin), w, h);
    if (!a || !b || !c || !d) {
      dims.setAttribute('d', '');
      hideLabel(lengthLabel); hideLabel(widthLabel);
      return;
    }
    const tick = (p, q) => {
      const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len * 5, ny = dx / len * 5;
      return `M${(p.x + nx).toFixed(1)} ${(p.y + ny).toFixed(1)}L${(p.x - nx).toFixed(1)} ${(p.y - ny).toFixed(1)}`
        + `M${(q.x + nx).toFixed(1)} ${(q.y + ny).toFixed(1)}L${(q.x - nx).toFixed(1)} ${(q.y - ny).toFixed(1)}`;
    };
    dims.setAttribute('d', `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`
      + `M${c.x.toFixed(1)} ${c.y.toFixed(1)}L${d.x.toFixed(1)} ${d.y.toFixed(1)}${tick(a, b)}${tick(c, d)}`);
    const centre = project(new THREE.Vector3(0, .6, 0), w, h) || { x: w / 2, y: h / 2 };
    const place = (label, p, q, text) => {
      const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
      let dx = mx - centre.x, dy = my - centre.y;
      const len = Math.hypot(dx, dy) || 1;
      placeLabel(label, mx + dx / len * 18, my + dy / len * 18, text);
    };
    place(lengthLabel, a, b, `车长 ${L.toFixed(2)} m`);
    place(widthLabel, c, d, `车宽 ${W.toFixed(2)} m`);
  }

  function drawSelection(state, w, h) {
    const bounds = state.bounds;
    if (!bounds) {
      if (ellipse) ellipse.style.display = 'none';
      hideLabel(partLabel);
      return;
    }
    const xs = [], ys = [];
    let ok = true;
    for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
      const p = project(new THREE.Vector3(x, y, z), w, h);
      if (!p) { ok = false; break; }
      xs.push(p.x); ys.push(p.y);
    }
    if (!ok || !xs.length) {
      if (ellipse) ellipse.style.display = 'none';
      hideLabel(partLabel);
      return;
    }
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const rx = Math.max(10, (maxX - minX) / 2 + 10), ry = Math.max(10, (maxY - minY) / 2 + 10);
    if (ellipse) {
      ellipse.style.display = '';
      ellipse.setAttribute('cx', cx.toFixed(1));
      ellipse.setAttribute('cy', cy.toFixed(1));
      ellipse.setAttribute('rx', rx.toFixed(1));
      ellipse.setAttribute('ry', ry.toFixed(1));
      ellipse.setAttribute('transform', `rotate(-2 ${cx.toFixed(1)} ${cy.toFixed(1)})`);
    }
    if (state.name) {
      // 纸签贴在红圈右上角；靠近右/上边缘时夹回视口内。
      placeLabel(partLabel, Math.min(w - 44, Math.max(44, cx + rx * .82)), Math.max(18, cy - ry - 6), state.name);
    } else hideLabel(partLabel);
  }

  function draw() {
    if (!provider) return;
    const state = provider();
    if (!state || !state.visible || !state.size) { setVisible(false); lastSignature = ''; return; }
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) { setVisible(false); return; }
    const camera = runtime.camera;
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    // Signature: viewport size + camera world/projection + selected id + AABB + blueprint
    // revision. Unchanged -> the previous frame's overlay is still valid (zero work).
    const bounds = state.bounds
      ? [state.bounds.min.x, state.bounds.min.y, state.bounds.min.z, state.bounds.max.x, state.bounds.max.y, state.bounds.max.z].map(v => v.toFixed(3)).join(',')
      : '';
    const signature = [
      w, h,
      ...camera.matrixWorld.elements.map(v => v.toFixed(5)),
      ...camera.projectionMatrix.elements.map(v => v.toFixed(5)),
      state.selectedId || '', bounds, state.revision || 0
    ].join('|');
    if (signature === lastSignature) return;
    lastSignature = signature;
    setVisible(true);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    drawDimensions(state, w, h);
    drawSelection(state, w, h);
  }

  const detach = runtime.addFrameHook(draw);
  return {
    setProvider(fn) { provider = fn; lastSignature = ''; runtime.invalidate(); },
    refresh() { lastSignature = ''; runtime.invalidate(); },
    hide() { setVisible(false); lastSignature = ''; },
    dispose() { detach(); provider = null; setVisible(false); }
  };
}
