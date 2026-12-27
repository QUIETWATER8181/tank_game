/* 在真实浏览器页面里执行：验证 v0.2 强化灰盒的移动、碰撞、开火、机关、增援与胜利流程。 */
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
  const afterEight = fireAt(264, 380, 8);
  results.breachHpAfterEight = afterEight.breach.hp;
  assert(afterEight.breach.state === "intact", "维修信标应在场时，8 发标准弹不应足以炸开侧墙");
  const afterBreach = fireAt(264, 380, 2);
  results.breach = afterBreach.breach.state;
  assert(afterBreach.breach.state === "broken", "在维修信标自修下，10 发标准弹应能炸开侧墙");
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

  // 5b. 维修信标：会修补受损城防；拆掉后停止自修
  resetPaused();
  g.damage("gate", 40);
  const repaired = g.step(0.85);
  results.gateAfterRepair = repaired.gate.hp;
  assert(repaired.gate.hp === 250, "维修信标应把正门从 240 修到 250，实际 " + repaired.gate.hp);
  g.damage("repair", 999);
  const afterRepairDestroyed = g.step(1.0);
  results.gateAfterRepairDestroyed = afterRepairDestroyed.gate.hp;
  assert(afterRepairDestroyed.gate.hp === 250, "维修信标被毁后，正门不应继续自修");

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

  // 6b. 喷火机关：供能塔活着时，踩入警戒区会先预热再喷火；供能塔被毁后断电
  resetPaused();
  g.state.turrets.forEach(function (turret) { turret.alive = false; });
  g.state.guards.forEach(function (guard) { guard.alive = false; });
  g.teleport(884, 460);
  g.state.player.invuln = 0;
  const flameWarned = g.step(0.7);
  results.flamePhaseAfterWarn = flameWarned.flameTrap.phase;
  results.flamePlayerHp = flameWarned.player.hp;
  assert(flameWarned.flameTrap.phase === "burning", "踩入喷火区 0.7 秒后应进入 burning");
  assert(flameWarned.player.hp < 160, "喷火机关应造成伤害，实际 HP=" + flameWarned.player.hp);
  g.damage("pylon", 999);
  const flamePoweredOff = g.step(0.1);
  results.flamePhaseAfterPylon = flamePoweredOff.flameTrap.phase;
  assert(flamePoweredOff.flameTrap.phase !== "burning", "供能塔被毁后喷火机关应停止");

  // 6c. 护盾失效触发警报：1 秒后兵营增援 2 名守军，且只触发一次
  resetPaused();
  assert(g.state.guards.length === 2, "初始应只有 2 名守军");
  const alarmStart = g.damage("pylon", 999);
  results.alarmTriggered = alarmStart.alarm.triggered;
  assert(alarmStart.alarm.triggered === true, "供能塔被毁后应触发警报");
  const alarmSpawn = g.step(1.05);
  results.guardsAfterAlarm = alarmSpawn.guardsAlive;
  assert(alarmSpawn.guardsAlive === 4, "警报后应有 4 名守军存活，实际 " + alarmSpawn.guardsAlive);
  assert(g.state.guards.some(function (guard) { return guard.label === "警报增援"; }), "应出现警报增援守军");
  g.step(2.0);
  assert(g.state.guards.length === 4, "警报增援只应触发一次");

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
