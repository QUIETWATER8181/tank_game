// BOSS 战斗探针（2026-12-13 拆 js/boss.js 时加）：真实浏览器里进「勇者行动」第 1 关
// 跑法：node tools/pseudo3d/shoot.js --page=index.html --evalFile=tests/boss-battle-browser-probe.js --debugPort=9444
// 覆盖：菜单 → 单打 → 勇者行动 → 进入战场 → BOSS 生成后 HUD 就绪（makeBossEnemy / updateBossEnemies 链路）。
// 注意：依赖 HUD 文案（#modeValue 显示「勇者」、#enemyValue 显示 1），改文案要同步这里。
//
// 2026-12-17 修：以前是「点一下 → sleep 400ms → 点一下」的固定等待，冷启动或慢机上会点空
// （实测基线提交上就会停在普通模式、enemy 读到 4）。改成每一步都等目标状态真的出现。
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const text = (id) => {
    const element = document.getElementById(id);
    return element ? element.textContent.trim() : null;
  };
  const visible = (selector) => {
    const element = document.querySelector(selector);
    return Boolean(element && !element.hidden);
  };
  const waitFor = async (predicate, timeoutMs, what) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      if (predicate()) { return Date.now() - startedAt; }
      await sleep(150);
    }
    throw new Error('等待超时：' + what);
  };

  // 2D 引擎改成按需加载（js/boot.js）：先把引擎拉起来，按钮的监听器才存在。
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }

  document.getElementById('singlePlayerButton').click();
  await waitFor(() => visible('#singleModePanel'), 10000, '单打面板打开');

  const braveOption = document.querySelector('#singleModeSelector [data-mode="brave"]');
  if (!braveOption) { throw new Error('找不到勇者行动选项'); }
  braveOption.click();
  await waitFor(() => text('modeValue') === '勇者', 5000, '勇者行动被选中');

  document.getElementById('startButton').click();

  // 开场动画 + 倒计时：等 HUD 真的出现、且敌人数落到 BOSS 关的 1（-- 是初始值，4 是上一局的残留）
  const startedAt = Date.now();
  await waitFor(() => visible('.hud') && text('enemyValue') === '1', 25000, 'BOSS 关进入战斗（HUD 可见、敌军 1）');

  const hud = {
    mode: text('modeValue'),
    level: text('levelValue'),
    enemy: text('enemyValue'),
    health: text('healthValue'),
    lives: text('livesValue'),
    cooldown: text('cooldownValue'),
  };
  const startedOk = hud.enemy === '1';

  return {
    passed: startedOk && hud.mode === '勇者',
    started: startedOk,
    hud,
    menuHidden: document.getElementById('menuPanel').hidden,
    waitedMs: Date.now() - startedAt,
  };
})()
