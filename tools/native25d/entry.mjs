// 路线 A（原生 2.5D 手绘精灵）· P1 出图管线入口。
//
// 用途：在离线（无头 Chrome）里把现有 3D 坦克底模按固定 3/4 相机出成 2D 精灵，
// 再在 2D 画布上做「手绘化」后处理（暖色板对齐原画、墨线描边、色阶、纸纹），
// 目标是把「低多边形 3D 代理模型」变成「与原画同色系的手绘感 2.5D 精灵」。
// 只给 tools/native25d/build.js 用，不进发布包。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildTankModel } from '../../js/three/tank-model.mjs';
import { createStarterBlueprint } from '../../js/mode/catalog.mjs';
import { buildFixedTurretModel } from '../prerender-tank/turret-model.mjs';
import { buildTextureTank } from './texture-tank.mjs';

const DEFAULTS = {
  elevationDeg: 50,
  ppm: 22,
  frameW: 224,
  frameH: 256,
  anchorX: 112,
  anchorY: 150,
  directions: 32,
  weaponZScale: 0.6,
  weaponZShift: -1.15,
  outline: 1.6,
  grain: 3,
  levels: 26,
  style: 'texture'
};

// 原画实测色板（assets/images/tanks/*.png 主色，见 tools/native25d/analyze-palette.py）
const PALETTE = {
  player: {
    hull: '#b7a480', hullDark: '#8d7c5e', accent: '#c9b892', metal: '#4a463d',
    barrel: '#3e3a32', track: '#3b3831', rubber: '#24211d', glass: '#22343a',
    lamp: '#ffe0a8', soot: '#181613', rust: '#7a5a3f'
  },
  enemy: {
    hull: '#a99a7c', hullDark: '#827458', accent: '#b4543a', metal: '#443f34',
    barrel: '#3a352c', track: '#463f34', rubber: '#221f1a', glass: '#1d2a2e',
    lamp: '#ffe0a8', soot: '#181613', rust: '#7a5a3f'
  }
};

function applyPalette(model, faction) {
  const materials = model.userData.materials;
  const palette = PALETTE[faction];
  if (!materials || !palette) return;
  for (const [name, hex] of Object.entries(palette)) {
    const material = materials[name];
    if (!material) continue;
    material.color.set(hex);
    if (name === 'lamp') {
      material.emissive = new THREE.Color('#ffc46e');
      material.emissiveIntensity = 0.7;
    } else if (name === 'glass') {
      material.metalness = 0.5;
      material.roughness = 0.25;
    } else if (name === 'metal' || name === 'barrel' || name === 'track') {
      material.metalness = 0.42;
      material.roughness = 0.52;
    } else if (name === 'hull' || name === 'hullDark' || name === 'accent') {
      material.metalness = 0.12;
      material.roughness = 0.78;
    } else {
      material.metalness = 0.08;
      material.roughness = 0.85;
    }
    material.flatShading = name !== 'barrel';
    material.needsUpdate = true;
  }
}

function createRenderer(width, height) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.88;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

function createScene(renderer) {
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight('#f4ead6', '#4a4438', 0.85));
  // 主光从左前上方来，与原画受光方向一致（左上亮、右下暗）。
  const sun = new THREE.DirectionalLight('#fff0d2', 1.8);
  sun.position.set(-10, 18, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -9;
  sun.shadow.camera.right = 9;
  sun.shadow.camera.top = 9;
  sun.shadow.camera.bottom = -9;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 60;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight('#bcd6e8', 0.35);
  fill.position.set(9, 7, -8);
  scene.add(fill);
  return scene;
}

function createCamera(options) {
  const elevation = options.elevationDeg * Math.PI / 180;
  const camera = new THREE.OrthographicCamera(
    -options.anchorX / options.ppm,
    (options.frameW - options.anchorX) / options.ppm,
    options.anchorY / options.ppm,
    -(options.frameH - options.anchorY) / options.ppm,
    0.1, 200
  );
  camera.up.set(0, 1, 0);
  camera.position.set(0, Math.sin(elevation) * 60, Math.cos(elevation) * 60);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

function makeTank(faction, options) {
  const blueprint = createStarterBlueprint('infantry');
  const model = buildTankModel(blueprint, { faction, merged: true, whole: false });
  applyPalette(model, faction);
  const turret = model.userData.byRole.get('turret');
  const weapon = model.userData.byRole.get('weapon');
  if (turret && weapon) {
    const weaponPosition = weapon.position.clone();
    const turretPosition = turret.position.clone();
    turret.add(weapon);
    weapon.position.set(weaponPosition.x - turretPosition.x, weaponPosition.y - turretPosition.y, weaponPosition.z - turretPosition.z);
    weapon.rotation.set(0, 0, 0);
    weapon.scale.set(1, 1, options.weaponZScale);
    weapon.position.z += options.weaponZShift;
  }
  const hullParts = model.children.filter(child => child !== turret);
  return { model, turret, weapon, hullParts };
}

function poseAngle(index, directions) {
  // 地面方向角 a（x=cos a, y=sin a）→ 模型绕 Y 的旋转：+Z 朝前（+Z→(sin φ, 0, cos φ)）。
  return Math.PI / 2 - index * Math.PI * 2 / directions;
}

// ---- 手绘化后处理 ---------------------------------------------------------

function clamp255(value) { return value < 0 ? 0 : (value > 255 ? 255 : value); }

function stylize(source, options) {
  const width = source.width;
  const height = source.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, width, height);
  const data = image.data;
  const outlineRadius = Math.max(1, options.outline || 0);
  const levels = Math.max(4, options.levels || 18);
  const grain = options.grain || 0;
  const grade = options.grade === undefined ? 1 : options.grade;

  // 1) 剪影墨线：先算不透明掩码，再在剪影外沿描一圈暖黑。
  const opaque = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    if (data[i * 4 + 3] > 110) opaque[i] = 1;
  }
  const outlineMask = new Uint8Array(width * height);
  const radius = Math.ceil(outlineRadius);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (opaque[y * width + x]) continue;
      let near = false;
      for (let dy = -radius; dy <= radius && !near; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (dx * dx + dy * dy > outlineRadius * outlineRadius) continue;
          if (opaque[ny * width + nx]) { near = true; break; }
        }
      }
      if (near) outlineMask[y * width + x] = 1;
    }
  }

  // 2) 色阶 / 调色：向暖沙色统一，并轻微色阶化，压掉塑料 3D 感。
  const lum = new Float32Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const p = i * 4;
    const a = data[p + 3];
    if (a === 0) continue;
    let r = data[p], g = data[p + 1], b = data[p + 2];
    // 暖调 + 对比
    r = (r - 128) * (1 + 0.04 * grade) + 128 + 2 * grade;
    g = (g - 128) * (1 + 0.03 * grade) + 128;
    b = (b - 128) * (1 - 0.01 * grade) + 128 - 3 * grade;
    const step = 255 / (levels - 1);
    r = Math.round(clamp255(r) / step) * step;
    g = Math.round(clamp255(g) / step) * step;
    b = Math.round(clamp255(b) / step) * step;
    if (grain) {
      const n = (Math.sin(i * 12.9898) * 43758.5453 % 1) * grain;
      r += n; g += n; b += n;
    }
    data[p] = clamp255(r);
    data[p + 1] = clamp255(g);
    data[p + 2] = clamp255(b);
    lum[i] = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) / 255;
  }

  // 3) 内部结构线：对亮度做 Sobel，把面板折线压成深褐墨线（手绘勾线感）。
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      if (!opaque[i]) continue;
      const p = i * 4;
      if (data[p + 3] < 40) continue;
      const tl = lum[i - width - 1], t = lum[i - width], tr = lum[i - width + 1];
      const l = lum[i - 1], r = lum[i + 1];
      const bl = lum[i + width - 1], b = lum[i + width], br = lum[i + width + 1];
      const gx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const gy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const edge = Math.sqrt(gx * gx + gy * gy);
      if (edge > 0.16) {
        const amount = Math.min(0.55, (edge - 0.16) * 1.6);
        data[p] = data[p] * (1 - amount) + 46 * amount;
        data[p + 1] = data[p + 1] * (1 - amount) + 37 * amount;
        data[p + 2] = data[p + 2] * (1 - amount) + 27 * amount;
      }
    }
  }

  // 4) 写回剪影墨线。
  for (let i = 0; i < width * height; i += 1) {
    if (outlineMask[i]) {
      const p = i * 4;
      data[p] = 43; data[p + 1] = 35; data[p + 2] = 26; data[p + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function renderLayer(renderer, scene, camera, options, setPose, name, styleOptions) {
  const cols = Math.min(8, options.directions);
  const rows = Math.ceil(options.directions / cols);
  const atlas = document.createElement('canvas');
  atlas.width = cols * options.frameW;
  atlas.height = rows * options.frameH;
  const atlasContext = atlas.getContext('2d');
  const frame = document.createElement('canvas');
  frame.width = options.frameW;
  frame.height = options.frameH;
  const frameContext = frame.getContext('2d');
  for (let index = 0; index < options.directions; index += 1) {
    setPose(index);
    renderer.render(scene, camera);
    frameContext.clearRect(0, 0, frame.width, frame.height);
    frameContext.drawImage(renderer.domElement, 0, 0);
    const stylized = stylize(frame, styleOptions || options);
    atlasContext.drawImage(stylized, (index % cols) * options.frameW, Math.floor(index / cols) * options.frameH);
  }
  return { canvas: atlas, cols, rows, name };
}

function measureObjects(objects) {
  const box = new THREE.Box3();
  for (const object of objects) {
    object.updateMatrixWorld(true);
    box.expandByObject(object);
  }
  return box;
}

async function renderAll(partial) {
  const options = { ...DEFAULTS, ...(partial || {}) };
  // 图集按 options.ppm 出图，运行期按 12.86 px/m（与旧 2D 世界口径一致）绘制。
  const atlasToWorld = 12.86 / options.ppm;
  const renderer = createRenderer(options.frameW, options.frameH);
  const scene = createScene(renderer);
  const camera = createCamera(options);
  const atlases = {};
  const meta = {};
  const textureStyle = options.style === 'texture';
  const styleOptions = textureStyle
    ? { ...options, outline: options.outline === DEFAULTS.outline ? 1.15 : options.outline, grain: options.grain === DEFAULTS.grain ? 2 : options.grain, levels: options.levels === DEFAULTS.levels ? 40 : options.levels, grade: 0 }
    : options;

  for (const faction of ['player', 'enemy']) {
    if (textureStyle) {
      const built = await buildTextureTank(faction, options);
      scene.add(built.root);
      built.turretGroup.visible = false;
      built.hullGroup.visible = true;
      atlases[`${faction}-hull`] = renderLayer(renderer, scene, camera, options, index => {
        built.hullGroup.rotation.y = poseAngle(index, options.directions);
      }, `${faction}-hull`, styleOptions);
      built.hullGroup.visible = false;
      built.turretGroup.visible = true;
      atlases[`${faction}-turret`] = renderLayer(renderer, scene, camera, options, index => {
        built.turretGroup.rotation.y = poseAngle(index, options.directions);
      }, `${faction}-turret`, styleOptions);
      meta[faction] = built.meta;
      scene.remove(built.root);
      continue;
    }
    const tank = makeTank(faction, options);
    scene.add(tank.model);

    tank.turret.visible = false;
    for (const part of tank.hullParts) part.visible = true;
    tank.model.rotation.y = 0;
    atlases[`${faction}-hull`] = renderLayer(renderer, scene, camera, options, index => {
      tank.model.rotation.y = poseAngle(index, options.directions);
    }, `${faction}-hull`);

    for (const part of tank.hullParts) part.visible = false;
    tank.turret.visible = true;
    tank.model.rotation.y = 0;
    tank.turret.rotation.y = 0;
    tank.turret.rotation.y = poseAngle(0, options.directions);
    const weaponBox = measureObjects([tank.weapon]);
    atlases[`${faction}-turret`] = renderLayer(renderer, scene, camera, options, index => {
      tank.turret.rotation.y = poseAngle(index, options.directions);
    }, `${faction}-turret`);

    tank.turret.visible = false;
    for (const part of tank.hullParts) part.visible = true;
    tank.model.rotation.y = 0;
    const hullBox = measureObjects(tank.hullParts);
    meta[faction] = {
      muzzleDistance: Number((weaponBox.max.x * options.ppm * atlasToWorld).toFixed(2)),
      halfLength: Number((Math.max(Math.abs(hullBox.min.z), Math.abs(hullBox.max.z)) * options.ppm * atlasToWorld).toFixed(2)),
      halfWidth: Number((Math.max(Math.abs(hullBox.min.x), Math.abs(hullBox.max.x)) * options.ppm * atlasToWorld).toFixed(2)),
      height: Number((hullBox.max.y * options.ppm * atlasToWorld).toFixed(2))
    };
    scene.remove(tank.model);
  }

  // 固定炮台（未来科技）：基座单帧 + 炮塔 / 炮管 32 向。
  const fixed = buildFixedTurretModel();
  scene.add(fixed.group);
  fixed.gun.visible = false;
  fixed.base.visible = true;
  atlases['turret-base'] = renderLayer(renderer, scene, camera, { ...options, directions: 1 }, () => {}, 'turret-base', styleOptions);
  fixed.base.visible = false;
  fixed.gun.visible = true;
  fixed.gun.rotation.y = poseAngle(0, options.directions);
  const gunBox = measureObjects([fixed.gun]);
  atlases['turret-gun'] = renderLayer(renderer, scene, camera, options, index => {
    fixed.gun.rotation.y = poseAngle(index, options.directions);
  }, 'turret-gun', styleOptions);
  meta.turret = {
    muzzleDistance: Number((gunBox.max.x * options.ppm * atlasToWorld).toFixed(2)),
    halfLength: Number((fixed.baseRadius * options.ppm * atlasToWorld).toFixed(2)),
    halfWidth: Number((fixed.baseRadius * options.ppm * atlasToWorld).toFixed(2)),
    height: Number((gunBox.max.y * options.ppm * atlasToWorld).toFixed(2))
  };
  scene.remove(fixed.group);

  const output = {};
  for (const [name, atlas] of Object.entries(atlases)) {
    output[name] = {
      dataUrl: atlas.canvas.toDataURL('image/png'),
      cols: atlas.cols,
      rows: atlas.rows,
      frames: name === 'turret-base' ? 1 : options.directions,
      frameW: options.frameW,
      frameH: options.frameH,
      anchorX: options.anchorX,
      anchorY: options.anchorY
    };
  }
  renderer.dispose();
  return {
    options,
    atlases: output,
    meta,
    camera: {
      elevationDeg: options.elevationDeg,
      pitchDeg: 90 - options.elevationDeg,
      k: Number(Math.sin(options.elevationDeg * Math.PI / 180).toFixed(4))
    }
  };
}

async function renderContactSheet(partial) {
  const options = { ...DEFAULTS, ...(partial || {}) };
  const result = await renderAll(options);
  const picks = [0, 4, 8, 12, 16, 20, 24, 28];
  const names = Object.keys(result.atlases);
  const sheet = document.createElement('canvas');
  sheet.width = options.frameW * picks.length;
  sheet.height = options.frameH * names.length + 30;
  const context = sheet.getContext('2d');
  context.fillStyle = '#16252a';
  context.fillRect(0, 0, sheet.width, sheet.height);
  context.fillStyle = '#e6dcc2';
  context.font = '16px Consolas, monospace';
  context.fillText(`native25d style A · elevation=${options.elevationDeg}° k=${result.camera.k} ppm=${options.ppm}`, 10, 20);
  for (let row = 0; row < names.length; row += 1) {
    const name = names[row];
    const atlas = result.atlases[name];
    const image = new Image();
    image.src = atlas.dataUrl;
    await image.decode();
    for (let column = 0; column < picks.length; column += 1) {
      const index = picks[column] % atlas.frames;
      const sx = (index % atlas.cols) * atlas.frameW;
      const sy = Math.floor(index / atlas.cols) * atlas.frameH;
      context.fillStyle = (column + row) % 2 ? '#22343a' : '#1b2b30';
      context.fillRect(column * options.frameW, 30 + row * options.frameH, options.frameW, options.frameH);
      context.drawImage(image, sx, sy, atlas.frameW, atlas.frameH,
        column * options.frameW, 30 + row * options.frameH, atlas.frameW, atlas.frameH);
    }
    context.fillStyle = '#a9d8c4';
    context.fillText(name, 10, 30 + row * options.frameH + 18);
  }
  return { dataUrl: sheet.toDataURL('image/png'), result };
}

window.__native25d = { renderAll, renderContactSheet, DEFAULTS };
