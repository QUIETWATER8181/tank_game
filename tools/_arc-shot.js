(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const click = async sel => { const el = document.querySelector(sel); if (!el) throw new Error('missing ' + sel); el.click(); await wait(600); };
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true }));
  await click('[data-action="manufacture"]');
  await click('[data-action="prepare"]');
  await wait(700);
  await click('[data-action="startTest"]');
  await wait(1200);
  key('keydown', 'KeyW'); await wait(900); key('keyup', 'KeyW');
  await wait(200);
  key('keydown', 'KeyE'); await wait(520); key('keyup', 'KeyE');
  await wait(500);
  const b = window.__steel3d.battle();
  return { elevation: b.elevation, range: b.range, gun: document.querySelector('#cuGun')?.textContent };
})()