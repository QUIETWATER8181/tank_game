// 无头探针：直接驱动 pilot.update 固定步长，验证移动 / 瞄准 / 开火 / 命中 / 敌人接近。
// （无头 Chrome 的后台 rAF 会被节流，所以不依赖真实时间等待。）
(async () => {
  const p = window.__native25dPilot;
  const canvas = document.getElementById("stage");
  const rect = canvas.getBoundingClientRect();
  const k = Math.sin(p.elevation * Math.PI / 180);
  const step = (count) => { for (let i = 0; i < count; i += 1) p.update(0.016); };
  const aimAt = (enemy) => {
    const sx = (enemy.x - p.camera.x) * (rect.width / canvas.width) + rect.left;
    const sy = (enemy.y * k - p.camera.y * k) * (rect.height / canvas.height) + rect.top;
    canvas.dispatchEvent(new MouseEvent("mousemove", { clientX: sx, clientY: sy, bubbles: true }));
  };

  const start = { x: p.player.x, y: p.player.y };
  const enemy0 = p.enemies[0];
  const distance0 = Math.hypot(enemy0.x - p.player.x, enemy0.y - p.player.y);

  // 1) 敌人接近
  step(60);
  const distance1 = Math.hypot(enemy0.x - p.player.x, enemy0.y - p.player.y);

  // 2) 键盘移动
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "d" }));
  step(60);
  window.dispatchEvent(new KeyboardEvent("keyup", { key: "d" }));
  const afterMove = { x: p.player.x, y: p.player.y };

  // 3) 把玩家放到 2 号敌坦正面 180px 处（中间无墙），冻结敌坦，鼠标瞄准后开火
  const enemy = p.enemies[1];
  enemy.speed = 0;
  enemy.fireCooldown = 999;
  p.player.x = enemy.x - 180;
  p.player.y = enemy.y;
  p.player.turret = 0;
  p.player.fireCooldown = 0;
  aimAt(enemy);
  canvas.dispatchEvent(new MouseEvent("mousedown", { button: 0, bubbles: true }));
  let maxBullets = 0;
  for (let i = 0; i < 70; i += 1) {
    aimAt(enemy);
    p.update(0.016);
    maxBullets = Math.max(maxBullets, p.bullets.length);
  }
  canvas.dispatchEvent(new MouseEvent("mouseup", { button: 0, bubbles: true }));

  return {
    elevation: p.elevation,
    start,
    afterMove,
    movedX: Math.round(afterMove.x - start.x),
    enemyApproach: Math.round(distance0 - distance1),
    maxBullets,
    enemyHealth: enemy.health,
    enemyAlive: enemy.alive,
    kills: p.kills,
    playerHealth: Math.round(p.player.health),
    playerAlive: p.player.alive,
    turretAngleChanged: Math.abs(p.turret.angle - Math.PI) > 0.01
  };
})()
