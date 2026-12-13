(async () => {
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
  const frame = async () => {
    // Draw calls only exist after a real render; the scene is on-demand, so ask for one.
    window.__steel3d.runtime.invalidate();
    for (let index = 0; index < 40; index++) {
      await wait(50);
      const stats = info();
      if (stats.available && stats.calls > 0) return stats.calls;
    }
    throw new Error('the renderer never reported draw calls');
  };
  const BUDGET = 350;
  const calls = {};

  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  calls.level = await frame();
  check(calls.level > 100, `level draws look broken (${calls.level})`);
  check(calls.level <= BUDGET, `level draws ${calls.level} over the ${BUDGET} budget`);

  await click('[data-action="startTest"]');
  for (let index = 0; index < 40; index++) {
    await wait(50);
    if (window.__steel3d?.battle?.()?.active) break;
  }
  check(window.__steel3d?.battle?.()?.active, 'battle did not start');
  calls.combat = await frame();
  check(calls.combat <= BUDGET, `combat draws ${calls.combat} over the ${BUDGET} budget`);

  // The settlement frame is the expensive one: every destroyed tank adds a wreck and a smoke
  // column at once. This is the frame the budget was blown on (409 draws on 2026-12-13).
  for (const id of ['road-1', 'road-2', 'road-3', 'guard']) {
    const button = document.querySelector(`[data-action="destroyEnemy"][data-id="${id}"]`);
    if (button && !button.disabled) await click(`[data-action="destroyEnemy"][data-id="${id}"]`);
  }
  const base = document.querySelector('[data-action="destroyBase"]');
  if (base && !base.disabled) await click('[data-action="destroyBase"]');
  for (let index = 0; index < 40; index++) {
    await wait(50);
    if (document.querySelector('#report')?.textContent.includes('胜利条件达成')) break;
  }
  await wait(400);
  calls.settlement = await frame();
  check(calls.settlement <= BUDGET, `settlement draws ${calls.settlement} over the ${BUDGET} budget`);

  return { passed: true, budget: BUDGET, calls };
})()
