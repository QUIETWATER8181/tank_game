import * as THREE from 'three';
import { SceneRuntime } from './runtime.mjs';
import { mountWorkbench } from './workbench.mjs';

// B7（2026-12-18）：主题只覆盖 tokens.css 的语义层；默认是纸色，?theme=night / ?theme=snow 切换。
// 用 URL 参数而不是设置界面：先让换肤可验，不在这一轮再加一块 UI。
const themeName = new URLSearchParams(location.search).get('theme');
if (themeName === 'night' || themeName === 'snow') document.documentElement.dataset.theme = themeName;

const message = document.querySelector('#message');
// 渲染统计是开发信息：默认隐藏，按 ~ 切换。探针读的是 window.__steel3d.info()，不读这块文本。
const statsBox = document.querySelector('#stats');
let statsVisible = false, lastStats = '';
const paintStats = () => { if (statsBox) { statsBox.hidden = !statsVisible; statsBox.textContent = statsVisible ? lastStats : ''; } };
window.addEventListener('keydown', event => {
  if (event.code !== 'Backquote' || event.ctrlKey || event.metaKey || event.altKey) return;
  statsVisible = !statsVisible;
  paintStats();
});
let runtime, disposeWorkbench;
try {
  runtime = new SceneRuntime(document.querySelector('#viewport'), stats => {
    lastStats = `${stats.calls} 次绘制 · ${stats.triangles.toLocaleString()} 三角形\nCPU 提交 ${stats.cpuMs.toFixed(1)} ms · ${stats.geometries} 几何体 · ${stats.textures} 贴图`;
    if (statsVisible) statsBox.textContent = lastStats;
  }, text => { message.textContent = text; });
  document.querySelector('#resetCamera').addEventListener('click', () => runtime.resetCamera());
  // A2: the pause sheet has its own 画质 select; keep both selects and the runtime in sync.
  const qualitySelect = document.querySelector('#quality'), pauseQuality = document.querySelector('#pauseQuality');
  const applyQuality = value => { runtime?.setQuality(value); if (qualitySelect) qualitySelect.value = value; if (pauseQuality) pauseQuality.value = value; };
  qualitySelect?.addEventListener('change', event => applyQuality(event.target.value));
  pauseQuality?.addEventListener('change', event => applyQuality(event.target.value));
} catch (error) {
  runtime?.dispose(); runtime = null;
  lastStats = '3D 不可用：请开启 WebGL 2 / 硬件加速';
  statsVisible = true;
  paintStats();
  console.error(error);
}
// Read-only diagnostics for the browser probes (no gameplay writes).
window.__steel3d = {
  runtime,
  info() {
    if (!runtime || runtime.disposed) return { available: false };
    const render = runtime.renderer.info.render;
    const box = new THREE.Box3().setFromObject(runtime.content);
    return {
      available: true,
      environment: runtime.environment,
      calls: render.calls, triangles: render.triangles,
      geometries: runtime.renderer.info.memory.geometries, textures: runtime.renderer.info.memory.textures,
      camera: runtime.camera.position.toArray().map(value => Number(value.toFixed(2))),
      target: runtime.controls.target.toArray().map(value => Number(value.toFixed(2))),
      contentChildren: runtime.content.children.length,
      contentBounds: Number.isFinite(box.min.x) ? [box.min.toArray().map(value => Number(value.toFixed(2))), box.max.toArray().map(value => Number(value.toFixed(2)))] : null,
      viewport: [runtime.host.clientWidth, runtime.host.clientHeight]
    };
  },
  levelFocus() {
    const scene = runtime?.content.children[0];
    const focus = scene?.userData?.focus;
    if (!focus) return null;
    return Object.fromEntries([...focus].map(([id, point]) => [id, { position: point.position.toArray(), radius: point.radius, label: point.label }]));
  }
};
mountWorkbench(runtime).then(dispose => { disposeWorkbench = dispose; });
window.addEventListener('pagehide', event => { if (!event.persisted) { disposeWorkbench?.(); runtime?.dispose(); } });
window.addEventListener('pageshow', () => runtime?.invalidate());
