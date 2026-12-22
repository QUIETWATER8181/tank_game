// 2D 引擎按需加载探针（2026-12-17 加）：落地页不加载 19 个脚本，第一次点 2D 按钮才加载并重放点击。
// 跑法：node tools/pseudo3d/shoot.js --page=index.html --evalFile=tests/lazy-engine-browser-probe.js --debugPort=9444 --port=8124 --wait=3000
// 守的东西：
//   1) 进页面时引擎没加载（首屏不该有 TankGame.Game / 不该有 19 个脚本请求）
//   2) 点「单打模式」这一下被拦下来，引擎加载完自动重放 → 单打面板打开
//   3) 加载完成后 __steel2d.loaded 为真，且再点按钮不会被拦（直接走原监听器）
//   4) 精灵图的 preload 是引擎加载时才注入的，不是首屏
(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const checks = [];

  assert(window.__steel2d, '__steel2d 未挂上（js/boot.js 没加载）');
  assert(!window.__steel2d.loaded, '进页面就已经加载了 2D 引擎');
  assert(!(window.TankGame && window.TankGame.Game), '进页面时 TankGame.Game 就已存在');
  const shell = document.querySelector('.game-shell');
  assert(shell && shell.dataset.engine === 'idle', 'data-engine 不是 idle: ' + (shell && shell.dataset.engine));
  const earlyPreloads = [...document.querySelectorAll('link[rel="preload"][as="image"]')];
  assert(earlyPreloads.length === 0, '首屏就注入了精灵图 preload: ' + earlyPreloads.length);
  checks.push('首屏：引擎未加载、无精灵 preload、data-engine=idle');

  // 2026-12-18 用户拍板「先玩 2D 再看 3D」：单打模式是第一个入口，3D 空间排最后且仍是 <a> 链接。
  const entries = [...document.querySelectorAll('.mode-entry-selector .mode-entry')].map(element => element.id);
  assert(entries[0] === 'singlePlayerButton', '单打模式 should be the first mode entry: ' + entries.join(','));
  assert(entries[entries.length - 1] === 'start3dButton', '3D 空间 should be the last mode entry: ' + entries.join(','));
  assert(document.getElementById('start3dButton').tagName === 'A', '3D entry should stay a link (no 2D engine load)');
  checks.push('入口顺序：2D 单打第一，3D 空间最后（仍是链接）');

  // 点「单打模式」：这一下会被 boot.js 拦下来，加载完成后重放
  document.getElementById('singlePlayerButton').click();
  const started = Date.now();
  let opened = false;
  while (Date.now() - started < 20000) {
    await sleep(200);
    if (!document.getElementById('singleModePanel').hidden) { opened = true; break; }
  }
  assert(opened, '点击没有被重放：单打面板 20s 内没打开');
  assert(window.__steel2d.loaded, '面板开了但 __steel2d.loaded 仍是 false');
  assert(window.TankGame && window.TankGame.Game, '引擎加载完但 TankGame.Game 不存在');
  assert(shell.dataset.engine === 'live', 'data-engine 没切到 live: ' + shell.dataset.engine);
  checks.push('点一下就加载引擎并重放点击（单打面板打开）');

  const preloads = [...document.querySelectorAll('link[rel="preload"][as="image"]')];
  assert(preloads.length > 0, '引擎加载时没有注入精灵图 preload');
  checks.push('精灵图 preload 随引擎注入（' + preloads.length + ' 个）');

  // 加载完成后再点一次：应该直接走原监听器（返回主菜单 → 单打面板收起）
  document.getElementById('singleBackButton').click();
  await sleep(300);
  assert(document.getElementById('singleModePanel').hidden, '加载后点击没走原监听器');
  checks.push('加载完成后点击不再被拦截');

  return { passed: true, checks, loadMs: Date.now() - started };
})()
