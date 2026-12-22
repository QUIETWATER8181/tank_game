(async () => {
  // B3 制造盖章动效 + B4 车库档案袋 / 空态探针（2026-12-18）
  // 跑法：node tools/pseudo3d/shoot.js --page=mode3d.html --evalFile=tests/visual-polish-browser-probe.js --debugPort=9444 --port=8124 --wait=6000 --out=tools/pseudo3d/shots/visual-polish.png
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, text) => { if (!condition) throw new Error(text); };
  const settle = async () => {
    for (let index = 0; index < 200; index++) { await wait(30); if (!document.querySelector('#workspace').inert) return; }
    throw new Error('UI operation timeout');
  };
  const click = async selector => {
    const element = document.querySelector(selector);
    check(element && !element.disabled, 'missing/disabled: ' + selector);
    element.click(); await settle();
  };
  const text = selector => document.querySelector(selector)?.textContent || '';
  const checks = [];

  for (let index = 0; index < 160; index++) { await wait(50); if (!document.querySelector('#workspace').inert && document.querySelector('[data-action="manufacture"]')) break; }
  if (!document.querySelector('#guide').hidden) { document.querySelector('#guideSkip').click(); await wait(200); }

  // 1) B4：空车库 = 档案袋空态 + 行动指引按钮。
  await click('[data-tab="garage"]');
  check(document.querySelector('#workspace .empty-state'), 'empty garage has no empty-state block');
  check(text('#workspace .empty-state').includes('档案柜还是空的'), 'empty garage guidance text missing');
  check(document.querySelector('#workspace .empty-state [data-action="backWorkshop"]'), 'empty garage has no go-to-workshop button');
  check(!document.querySelector('#workspace .tank-bag'), 'empty garage rendered a tank bag');
  checks.push('B4: empty garage has guidance + 去车间制造 button');

  // 2) B4：空模型仓库 = 空态 + 返回车间。
  await click('[data-tab="models"]');
  check(document.querySelector('#workspace .empty-state'), 'empty model library has no empty-state block');
  check(text('#workspace .empty-state').includes('模型仓库还是空的'), 'empty model library guidance text missing');
  check(document.querySelector('#workspace .empty-state [data-action="backWorkshop"]'), 'empty model library has no back-to-workshop button');
  checks.push('B4: empty model library has guidance + back button');

  await click('[data-tab="workshop"]');

  // 3) B3：点「制造并入库」时，验收单红章下压（.stamping）与纸面回弹（.rebound）同时出现，然后才进仓库。
  const manufacture = document.querySelector('[data-action="manufacture"]');
  check(manufacture && !manufacture.disabled, 'manufacture button missing/disabled');
  manufacture.click();
  let sawStamp = false, sawRebound = false;
  for (let index = 0; index < 80; index++) {
    const seal = document.querySelector('#report .seal');
    const paper = document.querySelector('#report');
    if (seal && seal.classList.contains('stamping')) sawStamp = true;
    if (paper && paper.classList.contains('rebound')) sawRebound = true;
    if (sawStamp && sawRebound) break;
    await wait(20);
  }
  await settle();
  check(sawStamp, 'manufacture did not trigger the seal stamping animation');
  check(sawRebound, 'manufacture did not trigger the paper rebound animation');
  check(text('#workspace').includes('坦克仓库'), 'manufacture did not land in the garage after the stamp');
  checks.push('B3: manufacture plays seal stamp + paper rebound, then lands in garage');

  // 4) B4：成品在仓库里是一只贴标签的纸档案袋。
  const bags = [...document.querySelectorAll('#workspace .tank-bag')];
  check(bags.length === 1, 'expected one tank bag after manufacture, found ' + bags.length);
  check(bags[0].querySelector('.bag-tab') && bags[0].querySelector('.bag-tab').textContent.includes('档案袋'), 'tank bag has no label tab');
  check(bags[0].querySelector('.bag-name') && bags[0].querySelector('.bag-name').textContent.trim().length > 0, 'tank bag has no name');
  check(bags[0].querySelector('[data-action="prepare"]') && bags[0].querySelector('[data-action="openLevelMap"]'), 'tank bag lost its action buttons');
  check(getComputedStyle(bags[0]).position === 'relative', 'tank bag styling is not applied');
  checks.push('B4: finished tank renders as a labelled paper bag with its buttons');

  return { passed: true, checks };
})()
