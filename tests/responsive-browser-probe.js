(async () => {
  // B1 车间首屏溢出 + B5 移动端竖屏镜头探针（2026-12-18）
  // 用不同视口跑同一份脚本：
  //   --width=1440 --height=900  （桌面基准）
  //   --width=900  --height=900  （900 断点单列）
  //   --width=760  --height=900  （760 宽单列）
  // 跑法：node tools/pseudo3d/shoot.js --page=mode3d.html --evalFile=tests/responsive-browser-probe.js --width=900 --height=900 --debugPort=9444 --port=8124 --wait=5000 --out=tools/pseudo3d/shots/responsive-900.png
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const checks = [];

  for (let index = 0; index < 160; index++) { await wait(50); if (!document.querySelector('#workspace').inert && document.querySelector('[data-action="manufacture"]')) break; }
  if (!document.querySelector('#guide').hidden) { document.querySelector('#guideSkip').click(); await wait(250); }
  const info = window.__steel3d?.info?.() || { available: false };
  check(info.available, '3D runtime unavailable');
  const workspace = document.querySelector('#workspace');
  const plate = document.querySelector('.plate').getBoundingClientRect();
  const wsBox = workspace.getBoundingClientRect();
  const narrow = innerWidth <= 900;

  // B1：横向不滚动（原先 plate 的 -.55° 旋转 + 胶带在 900/760 宽下撑出 14 px）。
  check(document.documentElement.scrollWidth <= innerWidth + 1, 'page scrolls horizontally: ' + document.documentElement.scrollWidth + ' > ' + innerWidth);
  check(document.body.scrollWidth <= innerWidth + 1, 'body scrolls horizontally: ' + document.body.scrollWidth + ' > ' + innerWidth);
  checks.push('B1: no horizontal scroll at ' + innerWidth + '×' + innerHeight + ' (doc ' + document.documentElement.scrollWidth + 'px)');

  // B1：左栏自身不溢出（台账 / 附页折叠后，内容高度 ≤ 可视高度）。
  check(workspace.scrollHeight <= workspace.clientHeight + 1, '#workspace overflows internally: ' + workspace.scrollHeight + ' > ' + workspace.clientHeight);
  check(workspace.scrollWidth <= workspace.clientWidth + 1, '#workspace overflows horizontally: ' + workspace.scrollWidth + ' > ' + workspace.clientWidth);
  checks.push('B1: #workspace fits (' + workspace.scrollHeight + ' / ' + workspace.clientHeight + ')');

  if (narrow) {
    check(plate.top < wsBox.top, 'single-column layout should put the 3D photo before the workbench');
    checks.push('B1: single column puts the photo first (plate top ' + Math.round(plate.top) + ' < workspace top ' + Math.round(wsBox.top) + ')');
  }

  // B5：车间镜头按视口宽高比收放。基准距离 ≈ 13.04；单列 320 px 高照片下应明显拉近。
  const distance = Math.hypot(info.camera[0] - info.target[0], info.camera[1] - info.target[1], info.camera[2] - info.target[2]);
  const aspect = info.viewport[0] / info.viewport[1];
  if (narrow) {
    check(distance < 11, 'mobile/single-column workshop camera was not pulled in: ' + distance.toFixed(2) + 'm (viewport aspect ' + aspect.toFixed(2) + ')');
    check(distance > 6, 'mobile workshop camera too close: ' + distance.toFixed(2) + 'm');
    checks.push('B5: single-column camera pulled in to ' + distance.toFixed(2) + ' m (aspect ' + aspect.toFixed(2) + ')');
  } else {
    check(distance > 11 && distance < 14, 'desktop workshop camera distance drifted: ' + distance.toFixed(2) + 'm');
    checks.push('B5: desktop camera distance stays ' + distance.toFixed(2) + ' m (aspect ' + aspect.toFixed(2) + ')');
  }

  // 工具栏与关键按钮仍在视口内可点（不做布局挤压）。
  const manufacture = document.querySelector('[data-action="manufacture"]').getBoundingClientRect();
  check(manufacture.width > 0 && manufacture.height > 0, 'manufacture button has no box');
  check(manufacture.left >= 0 && manufacture.right <= innerWidth + 1, 'manufacture button overflows the viewport');

  return { passed: true, checks, viewport: [innerWidth, innerHeight], cameraDistance: Number(distance.toFixed(2)), viewportAspect: Number(aspect.toFixed(2)) };
})()
