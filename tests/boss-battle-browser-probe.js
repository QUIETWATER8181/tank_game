// BOSS 战斗探针（2026-12-13 拆 js/boss.js 时加）：真实浏览器里进「勇者行动」第 1 关
// 跑法：node tools/pseudo3d/shoot.js --page=index.html --evalFile=tests/boss-battle-browser-probe.js --debugPort=9444
// 覆盖：菜单 → 单打 → 勇者行动 → 进入战场 → BOSS 生成后 HUD 就绪（makeBossEnemy / updateBossEnemies 链路）。
// 注意：依赖 HUD 文案（#modeValue 显示「勇者」、#enemyValue 显示 1），改文案要同步这里。
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const text = (id) => {
    const element = document.getElementById(id);
    return element ? element.textContent.trim() : null;
  };

  document.getElementById('singlePlayerButton').click();
  await sleep(400);
  const braveOption = document.querySelector('#singleModeSelector [data-mode="brave"]');
  if (!braveOption) { throw new Error('找不到勇者行动选项'); }
  braveOption.click();
  await sleep(200);
  document.getElementById('startButton').click();

  // 开场动画 + 倒计时：轮询到敌军数量出现（-- → 数字）即视为 BOSS 关已开始
  const started = Date.now();
  let enemyText = null;
  while (Date.now() - started < 25000) {
    await sleep(500);
    enemyText = text('enemyValue');
    if (enemyText && enemyText !== '--') { break; }
  }

  const hud = {
    mode: text('modeValue'),
    level: text('levelValue'),
    enemy: enemyText,
    health: text('healthValue'),
    lives: text('livesValue'),
    cooldown: text('cooldownValue'),
  };
  const startedOk = Boolean(enemyText && enemyText !== '--');

  return {
    passed: startedOk && hud.mode === '勇者' && hud.enemy === '1',
    started: startedOk,
    hud,
    menuHidden: document.getElementById('menuPanel').hidden,
    waitedMs: Date.now() - started,
  };
})()
