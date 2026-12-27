/* 在真实浏览器页面里执行：验证灰盒的移动、碰撞、开火、机关、护盾与胜利流程。 */
(function () {
  const g = window.__siegeGraybox;
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const results = {};

  const keyEvent = (type, code) => {
    window.dispatchEvent(new KeyboardEvent(type, { code: code, key: code, bubbles: true }));
  };
  const holdKey = (code, seconds) => {
    keyEvent("keydown", code);
    const snap = g.step(seconds);
    keyEvent("keyup", code);
    return snap;
  };
  const resetPaused = () => {
    g.reset();
    g.pause(true);
    return g.getSnapshot();
  };
  const fireAt = (x, y, count) => {
    for (let index = 0; index < count; index += 1) {
      g.setAim(x, y);
      g.state.player.fireCooldown = 0;
      g.fire();
      g.step(0.28);
    }
    return g.getSnapshot();
  };
  const canvas = document.getElementById("game");
  const worldToClient = (x, y) => {
    const rect = canvas.getBoundingClientRect();
    return {
      clientX: rect.left + (x / 1280) * rect.width,
      clientY: rect.top + (y / 800) * rect.height
    };
  };

  // 1. 移动 + 实体墙 / 关闭正门阻挡
  resetPaused();
  g.teleport(640, 680);
  const movedUp = holdKey("KeyW", 1.0);
  results.wallCollision = movedUp.player.y;
  assert(movedUp.player.y > 630 && movedUp.player.y < 680, "关闭的正门应挡住玩家，实际 y=" + movedUp.player.y);

  // 2. 炸开西侧墙 + 从缺口进入内院
  resetPaused();
  g.teleport(200, 380);
  const afterBreach = fireAt(264, 380, 8);
  results.breach = afterBreach.breach.state;
  assert(afterBreach.breach.state === "broken", "西侧爆破点应被 8 发标准弹打穿");
  assert(afterBreach.stats.breachOpen === true, "应记录侧墙通路已打开");
  g.teleport(210, 380);
  const throughBreach = holdKey("KeyD", 0.8);
  results.throughBreachX = throughBreach.player.x;
  assert(throughBreach.player.x > 300, "玩家应能穿过炸开的侧墙缺口，实际 x=" + throughBreach.player.x);

  // 3. 打掉闸门绞盘 → 正门先进入 opening，再真正打开；随后能开进内院
  resetPaused();
  g.teleport(1102, 550);
  const afterWinch = fireAt(1102, 467, 4);
  results.winch = afterWinch.winch.state;
  results.gateAfterWinch = afterWinch.gate.state;
  assert(afterWinch.winch.state === "dead", "4 发标准弹应摧毁闸门绞盘");
  assert(afterWinch.gate.state === "opening", "绞盘被毁后正门应先进入 opening");
  const gateOpened = g.step(1.3);
  results.gateAfterOpen = gateOpened.gate.state;
  assert(gateOpened.gate.state === "open", "1.1 秒后正门应完全开启");
  assert(gateOpened.stats.gateRoute === "winch", "入城路线应记录为绞盘开闸");
  g.teleport(640, 680);
  const throughGate = holdKey("KeyW", 1.3);
  results.throughGateY = throughGate.player.y;
  assert(throughGate.player.y < 590, "正门开启后玩家应能进入内院，实际 y=" + throughGate.player.y);

  // 4. 核心护盾：护盾塔活着时核心吸收伤害；打掉供能塔后核心才掉血
  resetPaused();
  g.teleport(640, 345);
  const shielded = fireAt(640, 235, 1);
  results.shieldedCoreHp = shielded.core.hp;
  assert(shielded.core.hp === 460, "护盾在线时核心不应掉血，实际 HP=" + shielded.core.hp);
  g.damage("pylon", 999);
  const unshielded = fireAt(640, 235, 1);
  results.unshieldedCoreHp = unshielded.core.hp;
  assert(unshielded.core.hp === 440, "供能塔被毁后核心应被标准弹打掉 20 HP，实际 HP=" + unshielded.core.hp);

  // 5. 鼠标指针事件：真实 pointerdown 持续开火会打到正门
  resetPaused();
  g.teleport(640, 700);
  const gatePoint = worldToClient(640, 606);
  canvas.dispatchEvent(new PointerEvent("pointerdown", {
    clientX: gatePoint.clientX,
    clientY: gatePoint.clientY,
    button: 0,
    pointerId: 1,
    bubbles: true,
    cancelable: true
  }));
  const pointerFired = g.step(1.0);
  window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
  results.gateHpAfterPointer = pointerFired.gate.hp;
  assert(pointerFired.gate.hp < 280, "真实 pointerdown 应能让玩家向正门开火，实际 HP=" + pointerFired.gate.hp);
  assert(pointerFired.stats.shotsFired >= 2, "持续开火应产生多发炮弹，实际 " + pointerFired.stats.shotsFired);

  // 6. 玩家阵亡 → 2.2 秒后重新部署（结构伤害保留）
  resetPaused();
  g.teleport(640, 680);
  g.state.player.hp = 1;
  g.state.player.invuln = 0;
  let death = null;
  for (let tick = 0; tick < 50; tick += 1) {
    const snap = g.step(0.1);
    if (snap.mode === "dead") { death = snap; break; }
  }
  assert(death, "站在门口应被炮塔击毁（阵亡测试）");
  results.deathMode = death.mode;
  const respawn = g.step(2.4);
  results.respawnMode = respawn.mode;
  assert(respawn.mode === "playing" && respawn.player.hp === 160, "2.2 秒后应满血重新部署");

  // 7. 主堡摧毁 → 胜利界面；重置后恢复
  resetPaused();
  g.damage("pylon", 999);
  const victory = g.damage("core", 999);
  results.victoryMode = victory.mode;
  assert(victory.mode === "victory", "护盾关闭后摧毁核心应进入 victory");
  assert(document.getElementById("resultOverlay").hidden === false, "胜利界面应显示");
  assert(document.getElementById("resultStats").children.length === 7, "胜利统计应有 7 项");
  g.reset();
  g.pause(true);
  assert(document.getElementById("resultOverlay").hidden === true, "重置后胜利界面应隐藏");
  const resetSnap = g.getSnapshot();
  assert(resetSnap.core.hp === 460 && resetSnap.gate.state === "closed", "重置后整座城应恢复初始状态");

  // 8. 俯视辅助开关
  g.toggleRoutes();
  assert(g.getSnapshot().view.showRoutes === false, "路线示意开关应生效");
  g.toggleColliders();
  assert(g.getSnapshot().view.showColliders === true, "碰撞体开关应生效");
  g.toggleColliders();
  g.toggleRoutes();

  results.consoleErrors = [];
  return {
    passed: true,
    results: results,
    finalSnapshot: g.getSnapshot()
  };
})()
