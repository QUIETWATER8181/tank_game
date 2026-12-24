// 《无尽重装》进化树 v1 浏览器探针（2026-12-24）：
// 商店只剩 增益/道具/皮肤；进化树 15 节点、阶段门槛、购买、属性上限与界面同步。
(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const text = (id) => {
    const element = document.getElementById(id);
    return element ? element.textContent.trim() : null;
  };
  const visible = (id) => {
    const element = document.getElementById(id);
    return Boolean(element && !element.hidden);
  };
  const waitFor = async (predicate, timeoutMs, what) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      try { if (predicate()) { return Date.now() - startedAt; } } catch (error) { /* 继续等 */ }
      await sleep(60);
    }
    throw new Error('等待超时：' + what);
  };

  ['xpz-tank-rework', 'xpz-tank-rework-economy', 'xpz-tank-leaderboard-mock', 'xpz-tank-parts', 'xpz-tank-shop', 'xpz-tank-records'].forEach((key) => localStorage.removeItem(key));
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  assert(window.__steel2d.files.indexOf('js/rework-evolution.js') !== -1, 'boot FILES 缺 rework-evolution.js');
  assert(TankGame.ReworkEvolution && TankGame.ReworkConfig.evolution, '进化树模块 / 配置未加载');
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__evolutionProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__evolutionProbeGame, 5000, '捕获主循环 Game 实例');
  const game = window.__evolutionProbeGame;
  game.parts = 100000;
  game.saveParts();

  assert(text('refitEntryButton') === '进化树', '主菜单入口应显示「进化树」');
  document.getElementById('shopButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '商店', 3000, '打开商店');
  const subTabs = Array.from(document.querySelectorAll('#shopSubTabs .shop-subtab')).map((tab) => tab.textContent.trim());
  assert(subTabs.join('/') === '增益/道具/皮肤', '商店二级页签应为 增益/道具/皮肤，实际：' + subTabs.join('/'));
  assert(document.querySelectorAll('#shopItems .shop-item').length === 5, '商店默认显示 5 项增益');
  assert(!document.querySelector('#shopItems [data-shop-id="health"]'), '商店不再渲染旧强化 health');
  assert(game.purchaseShopItem('upgrades', 'health').reason === 'moved', '旧强化购买应被拒绝（moved）');

  document.getElementById('shopCloseButton').click();
  await sleep(80);
  document.getElementById('refitEntryButton').click();
  await waitFor(() => visible('shopPanel') && text('shopTitle') === '进化树' && document.querySelectorAll('#shopItems .evo-node').length === 15, 3000, '打开进化树');
  assert(text('shopEyebrow') === '永久进化', '进化树 eyebrow 应为「永久进化」');
  assert(!visible('shopSubTabs'), '进化树不显示商店二级页签');
  assert(!visible('economySummary'), '进化树不混入商店零件补给摘要');
  assert(document.querySelectorAll('#shopItems .evo-skill-card').length === 6, '环境专精 6 张卡');
  assert(document.querySelectorAll('#shopItems .evo-node.is-available').length === 3, '初始只开放阶段 I 的 3 个节点');
  assert(document.querySelectorAll('#shopItems .evo-node.is-owned').length === 0, '初始没有已点亮节点');
  assert(document.querySelectorAll('#shopItems .evo-node.is-locked').length === 12, '初始 12 个节点锁定');
  const summaryText = document.querySelector('.evo-stats').textContent;
  assert(/125\s*\/\s*225/.test(summaryText) && /30\s*\/\s*50/.test(summaryText) && /100%\s*\/\s*110%/.test(summaryText), '初始属性应为 125/225 · 30/50 · 100%/110%');

  // 阶段 I 先点装甲 I；上一层只有 1 个节点时阶段 II 仍锁定。
  document.querySelector('#shopItems [data-evo-node="armor1"]').click();
  await waitFor(() => game.getEvolutionState().armor === 1 && document.querySelectorAll('.evo-node.is-owned').length === 1, 2500, '点亮装甲 I');
  assert(game.parts === 100000 - 120, '装甲 I 扣 120 零件');
  assert(/已点亮 装甲 I/.test(text('shopStatus')), '状态栏提示已点亮装甲 I');
  assert(document.querySelector('[data-evo-node="armor2"]').disabled, '阶段 II 未开时装甲 II 不可点');
  assert(game.purchaseEvolutionNode('armor2').reason === 'locked-tier', '阶段 II 未开（上一阶段 1/2）');
  const tier2Head = Array.from(document.querySelectorAll('.evo-tier-head'))[1];
  assert(/上一层 1 \/ 2/.test(tier2Head.textContent), '阶段 II 表头显示 上一层 1/2');

  // 再点机动 I：上一层 2 个节点 → 阶段 II 开启；装甲 II / 机动 II 可点，火力 II 缺同线前置。
  document.querySelector('#shopItems [data-evo-node="mobility1"]').click();
  await waitFor(() => game.getEvolutionState().mobility === 1 && /已开启/.test(Array.from(document.querySelectorAll('.evo-tier-head'))[1].textContent), 2500, '点亮机动 I 并开启阶段 II');
  assert(game.parts === 100000 - 120 - 150, '机动 I 扣 150 零件');
  assert(!document.querySelector('[data-evo-node="armor2"]').disabled, '阶段 II 开启后装甲 II 可点');
  assert(document.querySelector('[data-evo-node="firepower2"]').disabled, '火力 II 缺火力 I 前置仍锁定');
  assert(/需先点亮 火力 I/.test(document.querySelector('[data-evo-node="firepower2"]').textContent), '火力 II 显示同线前置提示');
  assert(game.purchaseEvolutionNode('firepower2').reason === 'locked-prereq', '火力 II 缺同线前置');

  // 点亮装甲 II：生命 165、移速 102%；再点满全树验证上限。
  document.querySelector('#shopItems [data-evo-node="armor2"]').click();
  await waitFor(() => game.getEvolutionState().armor === 2 && document.querySelectorAll('.evo-node.is-owned').length === 3, 2500, '点亮装甲 II');
  assert(game.parts === 100000 - 120 - 150 - 240, '装甲 II 扣 240 零件');
  assert(game.getEvolutionTotals().health === 165 && game.getEvolutionTotals().speedPct === 102, '装甲 165 / 移速 102%');
  assert(/165\s*\/\s*225/.test(document.querySelector('.evo-stats').textContent), '界面属性摘要刷新为 165/225');
  assert(game.purchaseEvolutionNode('armor3').reason === 'locked-tier', '阶段 III 还需本层 2 个节点');

  let guard = 0;
  while (document.querySelector('#shopItems .evo-node.is-available') && guard < 30) {
    guard += 1;
    const ownedBefore = game.getEvolutionTree().owned;
    document.querySelector('#shopItems .evo-node.is-available').click();
    await waitFor(() => game.getEvolutionTree().owned === ownedBefore + 1, 2000, '点亮下一个可用节点');
  }
  assert(guard === 12, '再点 12 次补齐剩余节点（3+12=15），实际 ' + guard);
  assert(JSON.stringify(game.getEvolutionState()) === JSON.stringify({ armor: 5, firepower: 5, mobility: 5 }), '三条路线满级 5/5/5');
  assert(JSON.stringify(game.getEvolutionTotals()) === JSON.stringify({ health: 225, attack: 50, speedPct: 110 }), '满值 225/50/110');
  assert(document.querySelectorAll('#shopItems .evo-node.is-owned').length === 15, '15 个节点全部点亮');
  assert(document.querySelectorAll('#shopItems .evo-node.is-available, #shopItems .evo-node.is-locked').length === 0, '满树后没有可点 / 锁定节点');
  assert(/225\s*\/\s*225/.test(document.querySelector('.evo-stats').textContent) && /50\s*\/\s*50/.test(document.querySelector('.evo-stats').textContent) && /110%\s*\/\s*110%/.test(document.querySelector('.evo-stats').textContent), '界面显示满值 225 / 50 / 110%');
  assert(/15\s*\/\s*15 节点已点亮/.test(document.querySelector('.evo-summary-count').textContent), '摘要显示 15/15');
  assert(game.getEvolutionTree().spent === 14570, '满树总投入 14570 零件');
  assert(game.parts === 100000 - 14570, '满树实际扣款 14570');
  assert(game.purchaseEvolutionNode('armor5').reason === 'owned', '满节点后不可再加');

  // 实际开局：无尽吃满 225 / 50 / 110%。
  game.setMode('endless');
  game.start();
  assert(game.player.maxHealth === 225, '无尽开局生命 225');
  assert(game.player.bulletDamage === 50, '无尽开局攻击 50');
  assert(Math.abs(game.player.moveSpeedMultiplier - 1.10) < 1e-6, '无尽开局移速 110%');
  assert(game.state !== 'SHOP', '开局后离开商店状态');

  const rect = document.querySelector('.shop-dialog').getBoundingClientRect();
  assert(rect.right <= window.innerWidth + 1 && rect.left >= -1, '对话框在视口内（当前宽度 ' + window.innerWidth + '）');

  return {
    passed: true,
    shopTabs: subTabs,
    nodes: 15,
    skillCards: 6,
    finalState: game.getEvolutionState(),
    totals: game.getEvolutionTotals(),
    spent: game.getEvolutionTree().spent,
    finalParts: game.parts,
    viewport: [window.innerWidth, window.innerHeight],
    dialogWidth: Math.round(rect.width)
  };
})()
