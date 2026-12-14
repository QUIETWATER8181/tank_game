(async () => {
  // 第二关的 HUD：限时关要显示倒计时、目标纸签按关卡数据换内容（2026-12-14，目标多样化）。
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
  const text = selector => document.querySelector(selector)?.textContent || '';
  await click('[data-action="grant"]');
  await click('[data-action="save"]');
  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  await click('[data-action="startTest"]');
  for (const id of ['road-1', 'road-2', 'road-3', 'guard']) await click(`[data-action="destroyEnemy"][data-id="${id}"]`);
  await click('[data-action="destroyBase"]');
  await click('[data-action="next"]');
  check(text('#docTitle').includes('第二关'), 'level 02 missing');
  // 准备页要写明限时（8:00）。
  check(text('#workspace').includes('限时') && text('#workspace').includes('8:00'), 'the briefing does not show the 8-minute limit');
  await click('[data-action="startTest"]');
  await wait(1200);
  const timer = text('#cuTimer');
  check(/^0[78]:\d\d$/.test(timer.trim()), 'the timer does not count down from the limit: ' + timer);
  check(text('#cuObjective').includes('敌坦'), 'the objective slip lost its destroy-all readout: ' + text('#cuObjective'));
  check(!document.querySelector('#cuTimer').classList.contains('urgent'), 'the timer is already urgent at the start');
  return { passed: true, timer: timer.trim(), objective: text('#cuObjective').trim() };
})()
