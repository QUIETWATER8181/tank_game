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
  await click('[data-action="camEnemy"]');
  await wait(1600);
  return { passed: true, caption: text('#sceneCaption'), message: text('#message'), tab: text('[data-tab="mission"]') };
})()
