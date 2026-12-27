/* 通过实际开火打出一个“攻城进行中”的灰盒状态，供静态截图使用。 */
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

  // 1. 西侧爆破点：实际射击 8 发，炸开缺口。
  g.teleport(200, 380);
  fireAt(264, 380, 8);

  // 2. 右侧绕后，实际射击 4 发，打掉绞盘让正门开启。
  g.teleport(1102, 550);
  fireAt(1102, 467, 4);
  g.step(1.3);

  // 3. 进入内院，实际射击 6 发，打掉护盾供能塔。
  g.teleport(890, 470);
  fireAt(890, 384, 6);

  // 4. 打掉内院炮塔，再对核心打 3 发（护盾已经关闭）。
  g.teleport(640, 470);
  fireAt(640, 408, 5);
  g.teleport(640, 345);
  fireAt(640, 235, 3);

  // 5. 另外打掉左门炮塔、让一名守军受伤，展示不同的战斗状态。
  g.damage("gateL", 80);
  g.damage("guardWest", 40);

  // 6. 把玩家放到内院左侧的一个干净位置，冻结画面供截图。
  g.teleport(520, 500);
  g.step(0.2);
  g.state.player.invuln = 0;
  g.setAim(640, 235);
  g.step(0.05);
  return g.getSnapshot();
})()
