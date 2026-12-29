// 离线预渲染入口：把 js/three/tank-model.mjs 的程序化 3D 坦克与固定炮台
// 按固定相机角度渲染成 2D 方向帧图集（车体 / 炮塔分层）。
// 只在 tools/prerender-tank/build.js 的无头 Chrome 里运行，不进发布包。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildTankModel } from '../../js/three/tank-model.mjs';
import { createStarterBlueprint } from '../../js/mode/catalog.mjs';
import { buildFixedTurretModel } from './turret-model.mjs';

const DEFAULTS = {
  // 相机仰角（从水平面起算）；与 2D 视角的 k 满足 k = sin(elevation)。
  elevationDeg: 60,
  // 1 米 = 多少屏幕像素（1x 图集；运行时按 visualScale 缩放）。
  ppm: 12.5,
  frameW: 96,
  frameH: 128,
  anchorX: 48,
  anchorY: 52,
  directions: 32,
  // 3D 模型原配的炮管比 2D 原画长得多：沿 Z 压短并后移，让炮口距离接近原版。
  weaponZScale: 0.6,
  weaponZShift: -1.15
};

function createRenderer(width, height) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

function createScene(renderer) {
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight('#d8efff', '#4b5141', 1.55));
  const sun = new THREE.DirectionalLight('#fff1d5', 2.8);
  sun.position.set(12, 20, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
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

function frameAngle(index, directions) {
  return index * Math.PI * 2 / directions;
}

function poseAngle(index, directions) {
  // 2D 地面方向角 a（x=cos a, y=sin a）→ 模型绕 Y 的旋转：+Z 朝前，+Z→(sin φ, 0, cos φ)。
  return Math.PI / 2 - frameAngle(index, directions);
}

function renderLayer(renderer, scene, camera, options, setPose) {
  const cols = Math.min(8, options.directions);
  const rows = Math.ceil(options.directions / cols);
  const atlas = document.createElement('canvas');
  atlas.width = cols * options.frameW;
  atlas.height = rows * options.frameH;
  const atlasContext = atlas.getContext('2d');
  for (let index = 0; index < options.directions; index++) {
    setPose(index);
    renderer.render(scene, camera);
    atlasContext.drawImage(renderer.domElement, (index % cols) * options.frameW, Math.floor(index / cols) * options.frameH);
  }
  return { canvas: atlas, cols, rows };
}

function measureObjects(objects) {
  const box = new THREE.Box3();
  for (const object of objects) {
    object.updateMatrixWorld(true);
    box.expandByObject(object);
  }
  return box;
}

function renderAll(partial) {
  const options = { ...DEFAULTS, ...(partial || {}) };
  const renderer = createRenderer(options.frameW, options.frameH);
  const scene = createScene(renderer);
  const camera = createCamera(options);
  const atlases = {};
  const meta = {};

  // ---- 玩家 / 普通敌坦：车体 + 炮塔分层
  for (const faction of ['player', 'enemy']) {
    const tank = makeTank(faction, options);
    scene.add(tank.model);

    // 车体层
    tank.turret.visible = false;
    for (const part of tank.hullParts) part.visible = true;
    tank.model.rotation.y = 0;
    const hull = renderLayer(renderer, scene, camera, options, index => {
      tank.model.rotation.y = poseAngle(index, options.directions);
    });
    atlases[`${faction}-hull`] = hull;

    // 炮塔层（武器已挂在炮塔下，一起转）
    for (const part of tank.hullParts) part.visible = false;
    tank.turret.visible = true;
    tank.model.rotation.y = 0;
    tank.turret.rotation.y = 0;
    // 炮口距离：让炮塔朝 +X（a=0），量武器最远点
    tank.turret.rotation.y = poseAngle(0, options.directions);
    const weaponBox = measureObjects([tank.weapon]);
    const turret = renderLayer(renderer, scene, camera, options, index => {
      tank.turret.rotation.y = poseAngle(index, options.directions);
    });
    atlases[`${faction}-turret`] = turret;

    // 地面足迹（车体未旋转时）：半长 / 半宽
    tank.turret.visible = false;
    for (const part of tank.hullParts) part.visible = true;
    tank.model.rotation.y = 0;
    const hullBox = measureObjects(tank.hullParts);
    meta[faction] = {
      muzzleDistance: Number((weaponBox.max.x * options.ppm).toFixed(2)),
      halfLength: Number((Math.max(Math.abs(hullBox.min.z), Math.abs(hullBox.max.z)) * options.ppm).toFixed(2)),
      halfWidth: Number((Math.max(Math.abs(hullBox.min.x), Math.abs(hullBox.max.x)) * options.ppm).toFixed(2)),
      height: Number((hullBox.max.y * options.ppm).toFixed(2))
    };
    scene.remove(tank.model);
  }

  // ---- 固定炮台：基座单帧 + 炮塔 / 炮管 32 向
  const fixed = buildFixedTurretModel();
  scene.add(fixed.group);
  fixed.gun.visible = false;
  fixed.base.visible = true;
  const base = renderLayer(renderer, scene, camera, { ...options, directions: 1 }, () => {});
  atlases['turret-base'] = base;

  fixed.base.visible = false;
  fixed.gun.visible = true;
  fixed.gun.rotation.y = poseAngle(0, options.directions);
  const gunBox = measureObjects([fixed.gun]);
  const gun = renderLayer(renderer, scene, camera, options, index => {
    fixed.gun.rotation.y = poseAngle(index, options.directions);
  });
  atlases['turret-gun'] = gun;
  meta.turret = {
    muzzleDistance: Number((gunBox.max.x * options.ppm).toFixed(2)),
    halfLength: Number((fixed.baseRadius * options.ppm).toFixed(2)),
    halfWidth: Number((fixed.baseRadius * options.ppm).toFixed(2)),
    height: Number((gunBox.max.y * options.ppm).toFixed(2))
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

// 一张用于肉眼验收的对照图：各层若干方向 + 相机参数
async function renderContactSheet(partial) {
  const options = { ...DEFAULTS, ...(partial || {}) };
  const result = renderAll(options);
  const picks = [0, 4, 8, 12, 16, 20, 24, 28];
  const cellW = options.frameW;
  const cellH = options.frameH;
  const names = Object.keys(result.atlases);
  const sheet = document.createElement('canvas');
  sheet.width = cellW * picks.length;
  sheet.height = cellH * names.length + 28;
  const context = sheet.getContext('2d');
  context.fillStyle = '#1b2a30';
  context.fillRect(0, 0, sheet.width, sheet.height);
  context.fillStyle = '#d9eee4';
  context.font = '14px Consolas, monospace';
  context.fillText(`elevation=${options.elevationDeg}° pitch=${result.camera.pitchDeg}° k=${result.camera.k} ppm=${options.ppm}`, 8, 19);
  for (let row = 0; row < names.length; row++) {
    const name = names[row];
    const atlas = result.atlases[name];
    const image = new Image();
    image.src = atlas.dataUrl;
    await image.decode();
    const frames = picks.map(index => index % atlas.frames);
    frames.forEach((index, column) => {
      const sx = (index % atlas.cols) * atlas.frameW;
      const sy = Math.floor(index / atlas.cols) * atlas.frameH;
      // 每格画一条浅色底，方便看透明边缘与锚点
      context.fillStyle = (column + row) % 2 ? '#24343a' : '#1e2c32';
      context.fillRect(column * cellW, 28 + row * cellH, cellW, cellH);
      context.drawImage(image, sx, sy, atlas.frameW, atlas.frameH, column * cellW, 28 + row * cellH, cellW, cellH);
    });
    context.fillStyle = '#8cf6c3';
    context.fillText(name, 8, 28 + row * cellH + 16);
  }
  return { dataUrl: sheet.toDataURL('image/png'), result };
}

window.__tankPrerender = { renderAll, renderContactSheet, DEFAULTS };
