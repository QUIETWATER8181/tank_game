// 商店探针（2026-12-13 拆 js/shop.js 时加）：验证商店链路在真实浏览器里可用
// 跑法：node tools/pseudo3d/shoot.js --page=index.html --evalFile=tests/shop-browser-probe.js --debugPort=9444
// 覆盖：openShop 打开面板、商品渲染（getShopLevel/getShopCost/isShopItemAvailable）、
//       0 零件购买走 purchaseShopItem 的 parts 分支、皮肤分类的 skins 分支。
(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const shopButton = document.getElementById('shopButton');
  assert(shopButton, 'shopButton 缺失');
  const panel = document.getElementById('shopPanel');
  const menuPanel = document.getElementById('menuPanel');

  // 2D 引擎改成按需加载（js/boot.js）：先把引擎拉起来，openShop 才会挂到 Game.prototype 上。
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }

  // 线上慢网时脚本还没执行完，固定等待会点空：轮询到「主菜单可见 + 方法已挂上」再点
  let opened = false;
  for (let attempt = 0; attempt < 40 && !opened; attempt += 1) {
    const ready = window.TankGame && TankGame.Game && TankGame.Game.prototype.openShop;
    if (ready && menuPanel && !menuPanel.hidden) { shopButton.click(); }
    await sleep(400);
    opened = Boolean(panel && !panel.hidden);
  }
  assert(opened, '商店面板没有打开（等待 16s 后仍未打开）');
  assert(!document.getElementById('shopTabs'), '商店不应再与改装/排行榜共用顶层页签');
  const entryButtons = ['shopButton', 'refitEntryButton', 'leaderboardEntryButton'].map((id) => document.getElementById(id));
  assert(entryButtons.every(Boolean), '主菜单应有商店/改装/排行榜三个独立入口');
  assert(document.getElementById('shopTitle').textContent.trim() === '商店', '商店入口打开的是商店界面');

  const cards = [...document.querySelectorAll('#shopItems .shop-item')];
  assert(cards.length > 0, '商品没有渲染');
  const firstBuy = document.querySelector('#shopItems .shop-buy-button');
  const firstAction = firstBuy ? firstBuy.textContent.trim() : '';

  // 新 profile 里零件为 0：点击应走 purchaseShopItem 的 parts 分支，而不是抛错或静默
  let statusAfterBuy = '';
  if (firstBuy && !firstBuy.disabled) {
    firstBuy.click();
    await sleep(300);
    statusAfterBuy = document.getElementById('shopStatus').textContent.trim();
  }

  // 商店界面内切到二级子栏目的「皮肤」，验证 getShopLevel 的 skins 分支
  const subTabs = [...document.querySelectorAll('#shopSubTabs .shop-subtab')];
  const skinTab = subTabs.find((tab) => tab.textContent.trim() === '皮肤');
  if (skinTab) { skinTab.click(); await sleep(300); }
  const skinCards = document.querySelectorAll('#shopItems .shop-item').length;

  return {
    passed: cards.length > 0 && skinCards > 0,
    panelOpen: !panel.hidden,
    cards: cards.length,
    firstAction,
    statusAfterBuy,
    entryButtons: entryButtons.map((button) => button.textContent.trim()),
    subTabLabels: subTabs.map((tab) => tab.textContent.trim()),
    lastTabLabel: skinTab ? skinTab.textContent.trim() : '',
    skinCards,
  };
})()
