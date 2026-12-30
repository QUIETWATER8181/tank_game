// 预渲染 3/4 精灵（P1 实验）浏览器探针：
// 0) 默认（无参数）与 ?render=classic：一律走原版绘制、不加载图集（2026-12-30 用户不接受 3D 代理画风后改回默认关闭）；
// 1) 只有 ?render=prerender 才启用：无尽未来科技 30° 下玩家 / 普通敌坦 / 固定炮台从图集选帧；
// 2) drawTank / drawTurret 真的从图集按朝向选帧绘制（记录 drawImage 的源矩形）；
// 3) 炮口距离 / 深度锚点走新图集口径，命中半径仍是 f7401fb 的旧口径；
// 4) 视角菜单 24 / 30 / 48 三档各自切到对应相机图集；◈ / V 的 2D↔2.5D 切换记住上次档位；
// 5) 2D 平铺、其他环境（ancientRuins）不启用。
(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (predicate, timeoutMs, what) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      try { if (predicate()) return; } catch (error) { /* wait */ }
      await sleep(70);
    }
    throw new Error('等待超时：' + what);
  };
  ['xpz-tank-rework', 'xpz-tank-parts', 'xpz-tank-shop', 'xpz-tank-records', 'xpz-tank-leaderboard-mock', 'tankGameViewPitch'].forEach((key) => localStorage.removeItem(key));
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  const originalUpdate = TankGame.Game.prototype.update;
  TankGame.Game.prototype.update = function () {
    window.__prerenderProbeGame = this;
    return originalUpdate.apply(this, arguments);
  };
  await waitFor(() => window.__prerenderProbeGame, 5000, '捕获 Game');
  const game = window.__prerenderProbeGame;
  const view = TankGame.View;
  const prerender = TankGame.TankPrerender;
  if (!prerender) { throw new Error('TankPrerender 未加载'); }
  const mode = prerender.mode;
  const failures = [];
  const expect = (condition, message) => { if (!condition) failures.push(message); };

  document.getElementById('singlePlayerButton').click();
  await waitFor(() => !document.getElementById('singleModePanel').hidden, 5000, '单打面板');
  document.querySelector('#singleModeSelector [data-mode="endless"]').click();
  document.getElementById('startButton').click();
  await waitFor(() => game.selectedMode === 'endless' && game.state === 'PLAYING', 12000, '无尽开战');
  game.state = 'PAUSED';
  game.updateCamera = function () {};
  game.environmentOverride = 'futureTech';
  game.setMode('endless');
  game.endlessLevel = 1;
  game.resetWorld(false);
  game.countdown = 0.05;
  game.countdownTick = 1;
  game.state = 'COUNTDOWN';
  await waitFor(() => game.state === 'PLAYING', 15000, '未来科技第 1 关');
  game.state = 'PAUSED';
  game.player.invulnerable = 9999;

  const setInfo = (key) => prerender.info().sets.find((item) => item.key === key);
  const loadedAll = (key) => {
    const info = setInfo(key);
    return Boolean(info && info.loaded.length >= 6 && info.loaded.every((item) => item.ready));
  };

  // ---- 默认档位（未传 ?pitch= 时）是 30°
  const defaultPitch = view.pitchDeg;
  expect(defaultPitch === 30, '默认 pitch 应为 30，实际 ' + defaultPitch);
  expect(view.defaultPitch === 30, 'View.defaultPitch 应为 30');
  expect(view.presets.map((item) => item.value).join(',') === '0,24,30,48', '视角菜单应有 0/24/30/48 四档');

  const normalEnemy = game.enemies.find((enemy) => enemy.alive && !enemy.isTurret && !enemy.isElite && !enemy.isBoss && !enemy.isBossClone && !enemy.isShadow);
  const fixedTurret = game.enemies.find((enemy) => enemy.alive && enemy.isTurret);
  const player = game.player;
  expect(player.environmentId === 'futureTech', '玩家应带 environmentId=futureTech，实际 ' + player.environmentId);
  expect(Boolean(normalEnemy), '未来科技第 1 关应有普通敌坦');
  expect(Boolean(fixedTurret), '未来科技第 1 关应有固定炮台');

  let record = null;
  if (mode !== 'classic') {
    // 触发懒加载
    prerender.isEnabled(player);
    await waitFor(() => loadedAll('30'), 30000, '30° 图集加载');
    expect(prerender.info().currentSet === '30', '当前应选 30° 图集');
    expect(prerender.isEnabled(player), '玩家应启用预渲染');
    expect(prerender.isEnabled(normalEnemy), '普通敌坦应启用预渲染');
    expect(prerender.isEnabled(fixedTurret), '固定炮台应启用预渲染');
    expect(!prerender.isEnabled({ ...normalEnemy, isElite: true }), '精英敌坦不应启用预渲染');
    expect(!prerender.isEnabled({ ...normalEnemy, environmentId: 'ancientRuins' }), '其他环境不应启用预渲染');
    expect(!prerender.isEnabled({ ...player, skin: 'futureTech' }), '原型车皮肤不应启用预渲染（试点外）');

    // 直接调用 drawTank / drawTurret，记录 drawImage 源矩形
    const calls = [];
    const stub = {
      globalAlpha: 1,
      filter: 'none',
      imageSmoothingEnabled: true,
      save() {}, restore() {}, translate() {}, scale() {},
      drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
        calls.push({ image: image.naturalWidth, sx, sy, sw, sh, dx, dy, dw, dh });
      }
    };
    const drawn = prerender.drawTank(stub, player);
    const step = Math.PI * 2 / 32;
    const expectedFrame = ((Math.round(player.bodyAngle / step) % 32) + 32) % 32;
    expect(drawn === true, 'drawTank 应返回 true');
    expect(calls.length === 2, 'drawTank 应画车体 + 炮塔两帧，实际 ' + calls.length);
    expect(calls[0] && calls[0].image === 768, '车体图集宽度应为 768（8 列 × 96），实际 ' + (calls[0] && calls[0].image));
    expect(calls[0] && calls[0].sx === (expectedFrame % 8) * 96 && calls[0].sy === Math.floor(expectedFrame / 8) * 128,
      '车体帧应按 bodyAngle 选帧（期望 ' + expectedFrame + '）');
    expect(calls[0] && calls[0].sw === 96 && calls[0].sh === 128, '帧尺寸应为 96×128');

    calls.length = 0;
    const turretDrawn = prerender.drawTurret(stub, fixedTurret);
    expect(turretDrawn === true, 'drawTurret 应返回 true');
    expect(calls.length === 2, 'drawTurret 应画基座 + 炮塔两帧，实际 ' + calls.length);
    expect(calls[0] && calls[0].sx === 0 && calls[0].sy === 0, '基座应取第 0 帧');
    const gunFrame = ((Math.round(fixedTurret.turretAngle / step) % 32) + 32) % 32;
    expect(calls[1] && calls[1].sx === (gunFrame % 8) * 96 && calls[1].sy === Math.floor(gunFrame / 8) * 128,
      '炮塔帧应按 turretAngle 选帧（期望 ' + gunFrame + '）');

    const meta = setInfo('30').meta;
    expect(Math.abs(TankGame.Entities.getMuzzleDistance(player) - meta.player.muzzleDistance) < 0.01,
      '玩家炮口距离应走新图集口径 ' + meta.player.muzzleDistance + '，实际 ' + TankGame.Entities.getMuzzleDistance(player));
    expect(Math.abs(TankGame.Entities.getMuzzleDistance(fixedTurret) - meta.turret.muzzleDistance) < 0.01,
      '炮台炮口距离应保持 62px 口径，实际 ' + TankGame.Entities.getMuzzleDistance(fixedTurret));
    const depth = TankGame.Entities.getDepthY(player);
    expect(depth > player.y + 20, '预渲染坦克深度锚点应使用新地面足迹（' + depth + ' vs ' + player.y + '）');
    expect(TankGame.Entities.getHitRadius(fixedTurret) === 40, '炮台命中半径应保持 40px');
    expect(TankGame.Entities.getHitRadius(normalEnemy) === 30, '普通敌坦命中半径应保持 30px');

    // ---- 视角菜单：切 48° / 2D / 返回
    const menuButton = document.getElementById('viewMenuButton');
    const menu = document.getElementById('viewMenu');
    expect(Boolean(menuButton && menu), '应有视角菜单按钮与面板');
    menuButton.click();
    expect(!menu.hidden, '点 ▾ 应打开视角菜单');
    menu.querySelector('[data-pitch="48"]').click();
    expect(view.pitchDeg === 48, '选经典 2.5D 后 pitch 应为 48，实际 ' + view.pitchDeg);
    expect(localStorage.getItem('tankGameViewPitch') === '48', '视角选择应写入 localStorage');
    await waitFor(() => loadedAll('48'), 30000, '48° 图集加载');
    expect(prerender.info().currentSet === '48', '48° 应切到 48 图集');
    const image48 = (() => { let w = 0; prerender.drawTank({ ...stub, drawImage(image) { w = image.naturalWidth; } }, player); return w; })();
    expect(image48 === 768, '48° 图集应能正常取帧绘制');

    menuButton.click();
    menu.querySelector('[data-pitch="24"]').click();
    expect(view.pitchDeg === 24, '选轻度 2.5D 后 pitch 应为 24，实际 ' + view.pitchDeg);
    await waitFor(() => loadedAll('24'), 30000, '24° 图集加载');
    expect(prerender.info().currentSet === '24', '24° 应切到 24 图集');

    document.getElementById('viewButton').click();
    expect(view.pitchDeg === 0, '◈ 在 2.5D 下应切回 2D，实际 ' + view.pitchDeg);
    expect(prerender.info().currentSet === null, '2D 下不应选任何图集');
    expect(!prerender.isEnabled(player), '2D 下不应启用预渲染');
    document.getElementById('viewButton').click();
    expect(view.pitchDeg === 24, '◈ 再点应回到上次档位 24，实际 ' + view.pitchDeg);

    menuButton.click();
    menu.querySelector('[data-pitch="30"]').click();
    expect(view.pitchDeg === 30, '最后应切回默认 30');
    record = { defaultPitch, set30: setInfo('30').meta, set48: setInfo('48').camera, set24: setInfo('24').camera };
  } else {
    expect(prerender.info().currentSet === null, '默认 / classic 下 currentSet 应为 null');
    expect(!prerender.isEnabled(player), '默认 / classic 下不应启用预渲染');
    expect(!prerender.isEnabled(normalEnemy), '默认 / classic 下敌坦不应启用预渲染');
    expect(!prerender.isEnabled(fixedTurret), '默认 / classic 下炮台不应启用预渲染');
    expect(Math.abs(TankGame.Entities.getMuzzleDistance(fixedTurret) - 62) < 0.01, '默认 / classic 下炮台炮口距离仍为 62px');
    expect(Math.abs(TankGame.Entities.getMuzzleDistance(player) - 44) < 0.01, '默认 / classic 下玩家炮口距离仍为 44px（原版）');
    const atlasRequests = performance.getEntriesByType('resource').filter((item) => item.name.includes('tanks-prerender')).length;
    expect(atlasRequests === 0, '默认 / classic 下不应下载预渲染图集，实际 ' + atlasRequests + ' 个请求');
    record = { mode, defaultPitch, atlasRequests };
  }

  // ---- 其他环境不启用（把环境临时改成 ancientRuins 检查判定）
  expect(!prerender.isEnabled({ ...normalEnemy, environmentId: 'ancientRuins' }), 'ancientRuins 不应启用');
  expect(!prerender.isEnabled({ ...fixedTurret, environmentId: 'ancientRuins' }), 'ancientRuins 炮台不应启用');

  return { passed: failures.length === 0, failures, mode, record };
})()
