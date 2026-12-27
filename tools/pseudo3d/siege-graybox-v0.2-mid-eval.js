/* 通过实际开火打出一个“强化机制进行中”的 v0.2 状态，供静态截图使用。 */
(function () {
  const g = window.__siegeGraybox;
  const fireAt = (x, y, count) => {
    for (let index = 0; index < count; index += 1) {
      g.setAim(x, y);
      g.state.player.fireCooldown = 0;
      g.fire();
      g.step(0.28);
    }
  };

  g.reset();
  g.pause(true);

  // 1. 先拆维修信标，否则侧墙 / 正门会持续被修。
  g.teleport(400, 560);
  fireAt(358, 492, 4);

  // 2. 西侧爆破点：维修信标已毁，8 发即可炸开。
  g.teleport(200, 380);
  fireAt(264, 380, 8);

  // 3. 右侧绕后打绞盘，让正门开启。
  g.teleport(1102, 550);
  fireAt(1102, 467, 4);
  g.step(1.3);

  // 4. 进内院打护盾供能塔：会先触发喷火机关，塔毁后警报增援出动。
  g.teleport(890, 470);
  fireAt(890, 384, 6);
  g.step(1.15);

  // 5. 拆掉内院炮塔，给核心两发，展示“护盾已失效”。
  g.damage("innerTurret", 95);
  g.damage("gateL", 80);
  g.teleport(640, 345);
  fireAt(640, 235, 2);

  // 6. 把玩家放到内院左侧，冻结画面。
  g.teleport(520, 500);
  g.step(0.2);
  g.state.player.invuln = 0;
  g.setAim(640, 235);
  g.step(0.05);
  return g.getSnapshot();
})()
