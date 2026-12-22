// 2D 浏览器探针：音量持久化 + 压缩后 BGM 的真实可播放性（2026-12-12）
// 跑法：node tools/pseudo3d/shoot.js --page=index.html --evalFile=tests/volume-music-browser-probe.js
// 覆盖单元测试到不了的环节：真 localStorage、真 Audio 元素解码 mp3、fetch 200。
(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  // 2D 引擎改成按需加载（js/boot.js）：探针要显式把引擎拉起来再用 TankGame。
  if (window.__steel2d && !window.__steel2d.loaded) { await window.__steel2d.load(); }
  assert(window.TankGame && TankGame.Audio, 'TankGame.Audio 未加载');
  assert(document.querySelector('canvas'), '游戏 canvas 缺失');
  const audio = TankGame.Audio;
  // 2026-12-18：4 首 BGM 从 112k 原件重编到 80 kbps，缓存号必须跟着换（否则老用户拿旧 96k 文件）。
  assert(audio.releaseVersion === '20261218-80k', 'music cache version is not 20261218-80k: ' + audio.releaseVersion);
  const originalVolume = audio.getMusicVolume();
  assert(typeof originalVolume === 'number' && originalVolume >= 0 && originalVolume <= 100, '初始音量异常: ' + originalVolume);
  const checks = ['页面与音频系统加载'];

  // 音量写入真 localStorage
  assert(audio.setMusicVolume(42) === 42, 'setMusicVolume(42) 未返回 42');
  assert(localStorage.getItem('xpz-tank-volume') === '42', 'xpz-tank-volume 未落盘');
  checks.push('音量落盘 xpz-tank-volume');

  // 4 首 BGM：带缓存号、fetch 200、Audio 元素能解码出合理时长
  // 缓存号由 resolveMediaPath 统一加（config 里只写路径），所以这里也按解析后的 URL 断言。
  const tracks = [
    TankGame.Config.backgroundMusic,
    TankGame.Config.challengeBackgroundMusic,
    TankGame.Config.shopBackgroundMusic,
    TankGame.Config.bossBackgroundMusic,
  ].map((path) => audio.resolveMediaPath(path));
  for (const url of tracks) {
    assert(/\?v=\d{8}-[\w-]+/.test(url), '曲目缺日期格式缓存号: ' + url);
    const response = await fetch(url);
    assert(response.ok, 'fetch 失败: ' + url);
    const element = document.createElement('audio');
    element.preload = 'metadata';
    const duration = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('loadedmetadata 超时: ' + url)), 15000);
      element.addEventListener('loadedmetadata', () => { clearTimeout(timer); resolve(element.duration); });
      element.addEventListener('error', () => { clearTimeout(timer); reject(new Error('audio 解码错误: ' + url)); });
      element.src = url;
      element.load();
    });
    assert(duration > 10 && duration < 1000, '时长异常 ' + duration + 's: ' + url);
  }
  checks.push('4 首 BGM fetch 200 + Audio 元素解码');

  // 还原音量（新 profile 里初始就是默认值，还原即回到初始状态）
  audio.setMusicVolume(originalVolume);
  assert(localStorage.getItem('xpz-tank-volume') === String(originalVolume), '音量还原失败');
  checks.push('音量还原');

  return { passed: true, checks };
})()
