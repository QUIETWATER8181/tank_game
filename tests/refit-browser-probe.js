(async () => {
  // 改装单探针（2026-12-14）：准备页要能「看差值 → 换上 → 数值跟着变」，而不是只有一个死按钮。
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const settle = async () => {
    for (let index = 0; index < 160; index++) { await wait(30); if (!document.querySelector('#workspace').inert) return; }
    throw new Error('UI operation timeout');
  };
  const click = async selector => {
    const element = document.querySelector(selector);
    check(element && !element.disabled, 'missing/disabled: ' + selector);
    element.click(); await settle();
  };
  const text = selector => document.querySelector(selector)?.textContent || '';
  const rows = () => [...document.querySelectorAll('.ledger.refit tbody tr')];
  const checks = [];

  await click('[data-action="grant"]');
  await click('[data-action="save"]');
  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');

  const sheet = document.querySelector('.ledger.refit');
  check(sheet, 'the mission page has no refit sheet');
  check(rows().length >= 1, 'the refit sheet is empty for a starter tank');
  const heavy = document.querySelector('[data-action="refit"][data-id="heavy"]');
  check(heavy, 'no armour option on the refit sheet');
  check(text('.ledger.refit').includes('硬装甲板'), 'the armour option does not name the unlock it needs');
  checks.push('refit sheet lists the armour trade and its unlock');

  // 换上一块装甲板：钱包 −30、方案反过来变成「轻装」。
  await click('[data-action="refit"][data-id="heavy"]');
  check(text('#message').includes('改装完成'), 'the refit did not run: ' + text('#message'));
  check(document.querySelector('[data-action="refit"][data-id="light"]'), 'an armoured tank offers no way back');
  check(document.querySelector('[data-action="refit"][data-id="heavy"]'), 'the sheet stopped offering armour while the hardpoints are not full');
  checks.push('refit applied: armour on, way back offered, more hardpoints remain');

  // 拆回去：又回到「重装」可选。
  await click('[data-action="refit"][data-id="light"]');
  check(text('#message').includes('改装完成'), 'the reverse refit did not run: ' + text('#message'));
  check(document.querySelector('[data-action="refit"][data-id="heavy"]'), 'removing armour did not re-offer it');
  checks.push('refit reversed: armour off, heavy offered again');

  // 改装后仍然能开战（关卡准备用的是改装后的车）。
  await click('[data-action="startTest"]');
  check(document.documentElement.classList.contains('combat-mode'), 'battle did not start after a refit');
  checks.push('battle starts from a refitted tank');

  return { passed: true, checks };
})()
