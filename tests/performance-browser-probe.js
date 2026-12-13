(async () => {
  // 3D 性能探针：绘制/三角形、帧间隔（rAF）、显存对象计数、堆占用、AI+碰撞的固定步耗时。
  // 无头 Chrome 是软件渲染，帧时间绝对值只作回归对照；真机数字仍需在目标设备上用同一页面测。
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const settle = async () => {
    for (let index = 0; index < 160; index++) { await wait(30); if (!document.querySelector('#workspace').inert) return; }
    throw new Error('UI operation timeout');
  };
  const click = async selector => {
    const element = document.querySelector(selector);
    check(element && !element.disabled, `missing/disabled: ${selector}`);
    element.click(); await settle();
  };
  const info = () => window.__steel3d?.info?.() || { available: false };
  const percentile = (values, ratio) => {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))];
  };
  const measureFrames = async (count = 90) => {
    const gaps = [];
    let last = performance.now();
    await new Promise(resolve => {
      let index = 0;
      const tick = now => {
        gaps.push(now - last);
        last = now;
        if (++index >= count) { resolve(); return; }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    // The first few frames include shader compilation and the scene swap.
    const steady = gaps.slice(5);
    return {
      frames: gaps.length,
      avgMs: Number((steady.reduce((sum, value) => sum + value, 0) / Math.max(1, steady.length)).toFixed(2)),
      p50Ms: Number(percentile(steady, .5).toFixed(2)),
      p95Ms: Number(percentile(steady, .95).toFixed(2)),
      maxMs: Number(Math.max(...steady).toFixed(2))
    };
  };

  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  await click('[data-action="startTest"]');
  for (let index = 0; index < 40; index++) {
    await wait(50);
    if (window.__steel3d?.battle?.()?.active) break;
  }
  check(window.__steel3d?.battle?.()?.active, 'battle did not start');
  await wait(600);

  const before = info();
  check(before.available && before.calls > 0, 'no render stats available');
  const frame = await measureFrames(90);
  const after = info();
  const battle = window.__steel3d.battle();
  const simCost = window.__steel3d.simCost?.(300) || null;
  const heap = performance.memory ? {
    usedMB: Number((performance.memory.usedJSHeapSize / 1048576).toFixed(1)),
    totalMB: Number((performance.memory.totalJSHeapSize / 1048576).toFixed(1))
  } : null;

  check(frame.frames >= 60, 'too few frames were measured');
  check(frame.avgMs < 500, `frames are pathologically slow (${frame.avgMs} ms avg)`);
  check(after.calls > 0 && after.calls <= 350, `combat draws ${after.calls} are outside the 350 budget`);

  return {
    passed: true,
    viewport: after.viewport,
    draw: { calls: after.calls, triangles: after.triangles },
    resources: { geometries: after.geometries, textures: after.textures },
    frame,
    heap,
    simCost,
    battle: { enemies: battle?.enemies, total: battle?.total, projectiles: battle?.projectiles, shots: battle?.shots, hits: battle?.hits },
    note: 'headless Chrome / software rendering: frame time is a relative regression signal, not a device FPS'
  };
})()
