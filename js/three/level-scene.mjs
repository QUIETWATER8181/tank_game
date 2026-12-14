import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildTankModel } from './tank-model.mjs';
import { terrainHeightAt } from '../mode/terrain.mjs';

// Deterministic battlefield proxy. Everything is procedural: no external assets.
// Nothing here may assume level 01's 64 x 240 any more: the extent comes from `map.length` and
// the track from `map.road` (width + surface). The defaults below are level 01's values, so a
// save that predates `map.road` still builds the same road it shipped with.
const DEFAULT_ROAD = Object.freeze({ width: 20, surface: 'asphalt' });
const CORRIDOR_TAIL = 10;

function random(seed) {
  let state = seed >>> 0;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}
function canvasTexture(size, draw, repeat = [1, 1]) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  draw(context, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
function noiseFill(context, size, base, flecks, seed) {
  const next = random(seed);
  context.fillStyle = base;
  context.fillRect(0, 0, size, size);
  for (const [color, count, min, max] of flecks) {
    context.fillStyle = color;
    for (let index = 0; index < count; index++) {
      const x = next() * size, y = next() * size, radius = min + next() * (max - min);
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
    }
  }
}
function groundTexture() {
  return canvasTexture(256, (context, size) => {
    noiseFill(context, size, '#5f5a41', [['#6b6549', 160, 3, 12], ['#514c38', 140, 2, 10], ['#736a4d', 90, 1, 5]], 11);
    const next = random(23);
    context.strokeStyle = '#4c4834';
    context.lineWidth = 1;
    for (let index = 0; index < 26; index++) {
      context.beginPath();
      let x = next() * size, y = next() * size;
      context.moveTo(x, y);
      for (let step = 0; step < 5; step++) { x += (next() - .5) * 26; y += (next() - .5) * 26; context.lineTo(x, y); }
      context.stroke();
    }
  }, [48, 55]);
}
function asphaltTexture() {
  return canvasTexture(256, (context, size) => {
    noiseFill(context, size, '#343735', [['#3d413c', 200, 1, 5], ['#292c29', 180, 1, 6], ['#484c45', 60, 1, 3]], 41);
    const next = random(53);
    context.strokeStyle = '#242723';
    context.lineWidth = 1.4;
    for (let index = 0; index < 10; index++) {
      context.beginPath();
      let x = next() * size, y = next() * size;
      context.moveTo(x, y);
      for (let step = 0; step < 4; step++) { x += (next() - .5) * 40; y += next() * 24; context.lineTo(x, y); }
      context.stroke();
    }
  }, [2, 26]);
}
// A dirt track instead of asphalt: no paint, warmer flecks, and the level's own width.
function dirtTexture() {
  return canvasTexture(256, (context, size) => {
    noiseFill(context, size, '#6d6047', [['#7a6c4f', 190, 3, 12], ['#5b5138', 150, 2, 10], ['#87795a', 80, 1, 4]], 67);
    const next = random(71);
    context.strokeStyle = '#4f4632';
    context.lineWidth = 1.6;
    for (let index = 0; index < 8; index++) {
      context.beginPath();
      let x = next() * size, y = next() * size;
      context.moveTo(x, y);
      for (let step = 0; step < 4; step++) { x += (next() - .5) * 34; y += next() * 26; context.lineTo(x, y); }
      context.stroke();
    }
  }, [2, 26]);
}
function skyTexture() {
  return canvasTexture(256, (context, size) => {
    const gradient = context.createLinearGradient(0, 0, 0, size);
    // Small Magic's visual constitution: warm sun, blue sky light, and the horizon band is what
    // the fog must match (runtime ENVIRONMENTS.level.fog[0]) so distance melts into air instead
    // of into a mismatched band. Zenith deepens, horizon stays blue-grey, ground haze warm.
    gradient.addColorStop(0, '#3f637d');
    gradient.addColorStop(.45, '#82a0ab');
    gradient.addColorStop(.7, '#a9bfc6');
    gradient.addColorStop(1, '#d9c9a6');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  });
}
export function smokeTexture() {
  return canvasTexture(128, (context, size) => {
    const gradient = context.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(230,230,225,.9)');
    gradient.addColorStop(.45, 'rgba(150,150,145,.35)');
    gradient.addColorStop(1, 'rgba(90,90,90,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  });
}
function labelSprite(text, color = '#d9e6c8', sub = '') {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(10,18,20,.72)';
  context.strokeStyle = color;
  context.lineWidth = 4;
  context.beginPath();
  context.roundRect(6, 24, 500, 80, 16);
  context.fill(); context.stroke();
  context.fillStyle = color;
  context.font = 'bold 40px system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, 256, sub ? 54 : 64);
  if (sub) { context.font = '24px system-ui, sans-serif'; context.fillStyle = '#a9bdb4'; context.fillText(sub, 256, 86); }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: true }));
  sprite.scale.set(6, 1.5, 1);
  return sprite;
}
function instanced(group, geometry, material, transforms) {
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  const matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  transforms.forEach((transform, index) => {
    position.set(...transform.position);
    quaternion.setFromEuler(new THREE.Euler(...(transform.rotation || [0, 0, 0])));
    scale.set(...(transform.scale || [1, 1, 1]));
    mesh.setMatrixAt(index, matrix.compose(position, quaternion, scale));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  group.add(mesh);
  return mesh;
}
function ring(group, position, radius, color, opacity = .45) {
  const geometry = new THREE.RingGeometry(radius * .82, radius, 40);
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(position[0], .035, position[2]);
  group.add(mesh);
  return mesh;
}

function addSky(group) {
  const texture = skyTexture();
  const geometry = new THREE.SphereGeometry(420, 24, 16);
  const material = texture
    ? new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide, fog: false, depthWrite: false })
    : new THREE.MeshBasicMaterial({ color: '#9fb4b4', side: THREE.BackSide, fog: false, depthWrite: false });
  const sky = new THREE.Mesh(geometry, material);
  sky.name = 'sky';
  group.add(sky);
  // Distant ridge line for depth.
  const ridgeMaterial = new THREE.MeshStandardMaterial({ color: '#6a746c', roughness: 1, flatShading: true });
  const next = random(7);
  const ridge = [];
  for (let index = 0; index < 22; index++) {
    const angle = (index / 22) * Math.PI * 2;
    const radius = 250 + next() * 40;
    const height = 12 + next() * 22;
    ridge.push({
      position: [Math.cos(angle) * radius, height / 2 - 4, 85 + Math.sin(angle) * radius],
      rotation: [0, next() * Math.PI, 0],
      scale: [18 + next() * 16, height, 18 + next() * 16]
    });
  }
  instanced(group, new THREE.ConeGeometry(1, 1, 5), ridgeMaterial, ridge);
}

function addGround(group, level) {
  const map = level?.map || {};
  const length = Number(map.length) || 240;
  const start = -CORRIDOR_TAIL, end = length + CORRIDOR_TAIL;
  const span = end - start, middle = (end + start) / 2;
  const roadStyle = { ...DEFAULT_ROAD, ...(map.road || {}) };
  const roadWidth = Number(roadStyle.width) || DEFAULT_ROAD.width;
  const dirt = roadStyle.surface === 'dirt';
  const groundMap = groundTexture();
  const groundMaterial = new THREE.MeshStandardMaterial({ map: groundMap || null, color: groundMap ? '#d8d2bc' : '#5f5a41', roughness: .96, metalness: 0 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(760, 820), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -.02, length / 2 - 10);
  ground.receiveShadow = true;
  ground.name = 'ground';
  group.add(ground);
  // Road with shoulders; asphalt also gets edge lines and centre dashes, a dirt track only ruts.
  const surface = dirt ? dirtTexture() : asphaltTexture();
  const roadMaterial = new THREE.MeshStandardMaterial({ map: surface || null, color: surface ? '#ffffff' : '#3c3f3c', roughness: .92, metalness: .05 });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(roadWidth, span), roadMaterial);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, .01, middle);
  road.receiveShadow = true;
  road.name = 'road';
  group.add(road);
  const shoulderMaterial = new THREE.MeshStandardMaterial({ color: '#6a6148', roughness: 1 });
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Mesh(new THREE.PlaneGeometry(3.2, span), shoulderMaterial);
    shoulder.rotation.x = -Math.PI / 2;
    shoulder.position.set(side * (roadWidth / 2 + 1.6), .005, middle);
    shoulder.receiveShadow = true;
    group.add(shoulder);
    if (dirt) {
      // Two wheel ruts, no paint: a valley track is two grooves in the mud.
      const rut = new THREE.Mesh(new THREE.PlaneGeometry(.9, span - 8), new THREE.MeshBasicMaterial({ color: '#43392a', transparent: true, opacity: .28, depthWrite: false }));
      rut.rotation.x = -Math.PI / 2;
      rut.position.set(side * (roadWidth / 4), .02, middle);
      group.add(rut);
      continue;
    }
    // Edge line.
    const line = new THREE.Mesh(new THREE.BoxGeometry(.16, .02, span - 6), new THREE.MeshStandardMaterial({ color: '#cfc9a8', roughness: .8 }));
    line.position.set(side * (roadWidth / 2 - .5), .03, middle);
    line.receiveShadow = true;
    group.add(line);
    // Tyre ruts.
    const rut = new THREE.Mesh(new THREE.PlaneGeometry(.7, span - 8), new THREE.MeshBasicMaterial({ color: '#2c2f2c', transparent: true, opacity: .18, depthWrite: false }));
    rut.rotation.x = -Math.PI / 2;
    rut.position.set(side * 2.6, .02, middle);
    group.add(rut);
  }
  if (!dirt) {
    const dashMaterial = new THREE.MeshStandardMaterial({ color: '#d8d2b2', roughness: .8 });
    for (let z = start + 6; z < end - 4; z += 7) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(.2, .02, 3), dashMaterial);
      dash.position.set(0, .03, z);
      dash.receiveShadow = true;
      group.add(dash);
    }
  }
}

// 地形台地（2026-12-14，`js/mode/terrain.mjs`）：台地本体是一个盒子，坡道是一块楔形棱柱——
// 它的斜面就是 `terrainHeightAt()` 的那条线性坡，所以「看到的坡」和「走上去的坡」是同一条。
// 用 DoubleSide 省掉四种朝向的绕序推导：斜面本来也不该被背面剔除。
function rampPrism(nearAxis, farAxis, lowAxis0, lowAxis1, height, plan) {
  // 六个角：底面四个（近端 = 台地边、远端 = 坡脚）+ 顶面两个（都在近端，高 = height）。
  const corners = plan(nearAxis, farAxis, lowAxis0, lowAxis1, height);
  const [A, B, C, D, E, F] = corners;
  const positions = new Float32Array([
    ...A, ...B, ...C, ...A, ...C, ...D,   // 底面
    ...E, ...F, ...C, ...E, ...C, ...B,   // 斜面
    ...A, ...E, ...B,                     // 近端立面（z0 侧）
    ...D, ...C, ...F                      // 远端立面（z1 侧）
  ]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
function addTerrain(group, level) {
  const heights = level.map?.heights;
  if (!Array.isArray(heights)) return;
  const plateauMaterial = new THREE.MeshStandardMaterial({ color: '#6b6250', roughness: .98, metalness: .02, flatShading: true });
  const rampMaterial = new THREE.MeshStandardMaterial({ color: '#7a6f58', roughness: 1, metalness: .02, flatShading: true, side: THREE.DoubleSide });
  for (const entry of heights) {
    const height = Number(entry?.height);
    if (!(height > 0) || !Array.isArray(entry.position) || !Array.isArray(entry.size)) continue;
    const [cx, cz] = entry.position, [w, d] = entry.size;
    const block = new THREE.Mesh(new THREE.BoxGeometry(w, height, d), plateauMaterial);
    block.position.set(cx, height / 2, cz);
    block.castShadow = true; block.receiveShadow = true;
    block.name = `terrain-${entry.id}`;
    group.add(block);
    const ramp = entry.ramp;
    if (!ramp || !(ramp.length > 0)) continue;
    const halfW = w / 2, halfD = d / 2;
    const length = ramp.length;
    let geometry = null;
    if (ramp.side === '+x' || ramp.side === '-x') {
      const sign = ramp.side === '+x' ? 1 : -1;
      const near = cx + sign * halfW, far = near + sign * length;
      geometry = rampPrism(near, far, cz - halfD, cz + halfD, height, (nearAxis, farAxis, low0, low1, h) => [
        [nearAxis, 0, low0], [farAxis, 0, low0], [farAxis, 0, low1], [nearAxis, 0, low1],
        [nearAxis, h, low0], [nearAxis, h, low1]
      ]);
    } else {
      const sign = ramp.side === '+z' ? 1 : -1;
      const near = cz + sign * halfD, far = near + sign * length;
      geometry = rampPrism(near, far, cx - halfW, cx + halfW, height, (nearAxis, farAxis, low0, low1, h) => [
        [low0, 0, nearAxis], [low0, 0, farAxis], [low1, 0, farAxis], [low1, 0, nearAxis],
        [low0, h, nearAxis], [low1, h, nearAxis]
      ]);
    }
    const mesh = new THREE.Mesh(geometry, rampMaterial);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.name = `terrain-${entry.id}-ramp`;
    group.add(mesh);
  }
}

// Scenery transforms live in `level.map.scenery` (campaign.mjs). This file only owns the
// meshes: one instanced draw per kind, plus a small group for each watchtower.
// A dead tree is trunk + three branches merged into one geometry, so a whole stand of them is
// still a single instanced draw (the same trick the wreck batching uses).
function deadTreeGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(.14, .3, 3.4, 6);
  trunk.translate(0, 1.7, 0);
  parts.push(trunk);
  for (const [x, y, z, tilt, length] of [[.75, 2.4, .1, .55, .9], [-.6, 2.0, -.25, -.5, 1.1], [.2, 2.8, -.5, .25, .8]]) {
    const branch = new THREE.CylinderGeometry(.05, .12, length, 5);
    branch.translate(0, length / 2, 0);
    branch.rotateZ(tilt);
    branch.translate(x, y, z);
    parts.push(branch);
  }
  return mergeGeometries(parts);
}
const SCENERY_STYLE = {
  rock: { geometry: () => new THREE.DodecahedronGeometry(.5, 0), material: () => new THREE.MeshStandardMaterial({ color: '#6b6656', roughness: .95, flatShading: true }) },
  shrub: { geometry: () => new THREE.IcosahedronGeometry(.45, 0), material: () => new THREE.MeshStandardMaterial({ color: '#4f5b3c', roughness: 1, flatShading: true }) },
  crate: { geometry: () => new THREE.BoxGeometry(.9, .7, .9), material: () => new THREE.MeshStandardMaterial({ color: '#7c6a45', roughness: .9 }) },
  post: { geometry: () => new THREE.BoxGeometry(.12, 1, .12), material: () => new THREE.MeshStandardMaterial({ color: '#4a4a42', roughness: .8 }) },
  'post-cap': { geometry: () => new THREE.BoxGeometry(.16, .16, .16), material: () => new THREE.MeshStandardMaterial({ color: '#e8d58a', emissive: '#8a6a1e', emissiveIntensity: .5, roughness: .5 }) },
  // 河谷（river-v1）新增：枯树、卵石滩、芦苇、木桥板与栏杆柱。
  'dead-tree': { geometry: deadTreeGeometry, material: () => new THREE.MeshStandardMaterial({ color: '#4c4136', roughness: 1, flatShading: true }) },
  gravel: { geometry: () => new THREE.CylinderGeometry(1, 1.05, .06, 7), material: () => new THREE.MeshStandardMaterial({ color: '#a49a86', roughness: 1, flatShading: true }) },
  reed: { geometry: () => new THREE.ConeGeometry(.06, 1.1, 4), material: () => new THREE.MeshStandardMaterial({ color: '#6f7346', roughness: 1, flatShading: true }) },
  plank: { geometry: () => new THREE.BoxGeometry(1, 1, 1), material: () => new THREE.MeshStandardMaterial({ color: '#6b5638', roughness: .95 }) },
  'rail-post': { geometry: () => new THREE.BoxGeometry(.18, 1.2, .18), material: () => new THREE.MeshStandardMaterial({ color: '#57452f', roughness: .95 }) }
};
function addWatchtower(group, [x, z]) {
  const tower = new THREE.Group();
  tower.name = 'scenery-watchtower';
  const legMaterial = new THREE.MeshStandardMaterial({ color: '#5b5a4d', roughness: .85, metalness: .2 });
  for (const dx of [-1.1, 1.1]) for (const dz of [-1.1, 1.1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(.18, 6.4, .18), legMaterial);
    leg.position.set(dx, 3.2, dz);
    leg.castShadow = true;
    tower.add(leg);
  }
  const platform = new THREE.Mesh(new THREE.BoxGeometry(2.8, .2, 2.8), legMaterial);
  platform.position.y = 6.3; platform.castShadow = true; tower.add(platform);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 2.4), new THREE.MeshStandardMaterial({ color: '#4c5147', roughness: .9 }));
  cabin.position.y = 7.2; cabin.castShadow = true; tower.add(cabin);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.1, .8, 4), new THREE.MeshStandardMaterial({ color: '#3f463d', roughness: .9, flatShading: true }));
  roof.position.y = 8.4; roof.rotation.y = Math.PI / 4; roof.castShadow = true; tower.add(roof);
  const slit = new THREE.Mesh(new THREE.BoxGeometry(1.6, .3, .06), new THREE.MeshStandardMaterial({ color: '#161d1c' }));
  slit.position.set(0, 7.35, 1.22); tower.add(slit);
  tower.position.set(x, 0, z);
  group.add(tower);
}
function addScenery(group, level) {
  const buckets = new Map();
  for (const entry of level.map?.scenery || []) {
    if (!Array.isArray(entry.position)) continue;
    if (entry.kind === 'watchtower') { addWatchtower(group, entry.position); continue; }
    const list = buckets.get(entry.kind) || [];
    list.push(entry);
    buckets.set(entry.kind, list);
  }
  for (const [kind, entries] of buckets) {
    const style = SCENERY_STYLE[kind];
    if (!style) continue;
    const mesh = instanced(group, style.geometry(), style.material(), entries.map(entry => ({
      position: entry.position, rotation: entry.rotation, scale: entry.scale
    })));
    mesh.name = `scenery-${kind}`;
  }
}

// ---------------------------------------------------------------- cover & terrain zones
// Cover comes from `level.map.cover`, so the mesh the player sees is exactly the shape
// the combat layer collides against. One InstancedMesh per kind keeps the draw count low.
const COVER_COLORS = { wreck: '#5a5044', sandbag: '#8b7f5c', berm: '#6d6247', ammo: '#6b5a3a', crate: '#7c6a45', rock: '#6b6656', wall: '#8b8578', building: '#6b6459', cliff: '#6f6754' };
function coverTransforms(cover) {
  const [w, h, d] = cover.size, [x, y, z] = cover.position;
  const list = [];
  const push = (position, scale, rotation = [0, 0, 0]) => list.push({ position, scale, rotation });
  if (cover.kind === 'sandbag') {
    const columns = Math.max(2, Math.round(w / .66));
    const rows = Math.max(1, Math.round(h / .3));
    const layers = Math.max(1, Math.round(d / .4));
    const cw = w / columns, ch = h / rows, cd = d / layers;
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) for (let layer = 0; layer < layers; layer++) {
      push([x - w / 2 + cw * (column + .5) + (row % 2 ? cw * .16 : 0), y - h / 2 + ch * (row + .5), z - d / 2 + cd * (layer + .5)],
        [cw * .92, ch * .86, cd * .9], [0, (row + column) % 2 ? .16 : -.12, 0]);
    }
  } else if (cover.kind === 'berm') {
    push([x, y - h * .12, z], [w, h * .76, d]);
    push([x, y + h * .34, z], [w * .98, h * .3, d * .66], [.05, 0, 0]);
    const lumps = Math.max(3, Math.round(w / 1.6));
    for (let index = 0; index < lumps; index++) {
      push([x - w / 2 + (index + .5) * (w / lumps), y + h * .46, z + (index % 2 ? .45 : -.45)], [(w / lumps) * .9, h * .16, d * .3], [0, index * .6, 0]);
    }
  } else if (cover.kind === 'wreck') {
    push([x, y, z], [w * .72, h, d * .8], [.04, .12, .05]);
    push([x + w * .22, y * .55, z + d * .18], [w * .5, h * .9, d * .55], [0, -.5, .12]);
    push([x - w * .24, y * .5, z - d * .2], [w * .4, h * .85, d * .5], [0, .4, -.08]);
  } else if (cover.kind === 'wall') {
    // Concrete barrier: a slab, a cap and one broken chunk so it does not read as a perfectly
    // extruded box next to the procedural tanks.
    push([x, y, z], [w, h, d]);
    push([x, y + h * .5, z], [w * 1.04, h * .08, d * 1.16]);
    push([x - w * .32, y + h * .1, z + d * .2], [w * .16, h * .72, d * .92], [0, .2, 0]);
  } else if (cover.kind === 'building') {
    // Ruined shell: four wall slabs, a partly collapsed roof and a rubble skirt. Every piece is
    // the shared unit box, so a whole building is still one instanced draw.
    const thickness = Math.max(.5, Math.min(1.2, w * .09));
    push([x - w * .5 + thickness * .5, y, z], [thickness, h, d]);
    push([x + w * .5 - thickness * .5, y, z], [thickness, h, d]);
    push([x, y, z - d * .5 + thickness * .5], [w - thickness * 2, h, thickness]);
    push([x, y, z + d * .5 - thickness * .5], [w - thickness * 2, h, thickness]);
    push([x - w * .04, y + h * .5 - .25, z + d * .06], [w * .92, .5, d * .78], [0, 0, .05]);
    push([x + w * .18, y - h * .5 + .3, z - d * .1], [w * .5, .6, d * .6], [0, .3, 0]);
    push([x - w * .3, y + h * .18, z + d * .46], [w * .28, h * .42, thickness * 1.7], [0, .1, .18]);
  } else if (cover.kind === 'cliff') {
    // 断崖：三层错位的岩块，读起来是天然崖壁而不是一堵墙。血量是 Infinity（combat.mjs 的
    // 默认分支），所以玩家打不掉它——地形骨架必须一直在。
    push([x, y - h * .12, z], [w, h * .78, d]);
    push([x - w * .05, y + h * .3, z + d * .04], [w * .94, h * .34, d * .9], [0, .06, .03]);
    const lumps = Math.max(3, Math.round(d / 5));
    for (let index = 0; index < lumps; index++) {
      push([x + (index % 2 ? .4 : -.4), y + h * .48, z - d / 2 + (index + .5) * (d / lumps)],
        [w * .82, h * .12, (d / lumps) * .8], [0, index * .5, 0]);
    }
  } else if (cover.kind === 'ammo') {
    for (let index = 0; index < 3; index++) push([x - .5 + index * .5, y - h * .28, z], [.62, .34, .62], [0, index * .3, 0]);
    push([x, y + h * .18, z], [w * .8, h * .3, d * .8], [0, .2, 0]);
  } else {
    push([x, y, z], [w, h, d], [0, .08, 0]);
  }
  return list;
}
// Dark window openings so a ruined shell does not read as a plain brown box from 40 m.
function buildingWindows(cover) {
  const [w, h, d] = cover.size, [x, y, z] = cover.position;
  const thickness = Math.max(.5, Math.min(1.2, w * .09));
  const list = [];
  const rows = 2, columns = 3;
  for (let row = 0; row < rows; row++) {
    const wy = y - h * .5 + h * (.26 + row * .36);
    for (let column = 0; column < columns; column++) {
      const along = (column - (columns - 1) / 2) * (w / (columns + .8));
      const alongZ = along * (d / w);
      list.push({ position: [x + along, wy, z + d * .5 - thickness * .5], scale: [1.5, 1.7, thickness * 1.06] });
      list.push({ position: [x + along, wy, z - d * .5 + thickness * .5], scale: [1.5, 1.7, thickness * 1.06] });
      list.push({ position: [x + w * .5 - thickness * .5, wy, z + alongZ], scale: [thickness * 1.06, 1.7, 1.5] });
      list.push({ position: [x - w * .5 + thickness * .5, wy, z + alongZ], scale: [thickness * 1.06, 1.7, 1.5] });
    }
  }
  return list;
}
function addCover(group, level) {
  const buckets = new Map();
  // Every cover owns a contiguous range of instances inside its kind's InstancedMesh, so the
  // combat layer can zero exactly one cover when a shell destroys it.
  const ranges = new Map();
  for (const cover of level.map?.cover || []) {
    if (!Array.isArray(cover.size) || !Array.isArray(cover.position)) continue;
    const list = buckets.get(cover.kind) || [];
    const start = list.length;
    list.push(...coverTransforms(cover));
    ranges.set(cover.id, { kind: cover.kind, start, count: list.length - start });
    buckets.set(cover.kind, list);
  }
  const meshes = new Map();
  for (const [kind, transforms] of buckets) {
    if (!transforms.length) continue;
    const material = new THREE.MeshStandardMaterial({ color: COVER_COLORS[kind] || '#6b6656', roughness: .96, metalness: .05, flatShading: true });
    const mesh = instanced(group, new THREE.BoxGeometry(1, 1, 1), material, transforms);
    mesh.name = `cover-${kind}`;
    meshes.set(kind, mesh);
  }
  // Windows are a second instanced pass so a building still costs one draw for its shell plus
  // one for every opening in the level.
  const windows = [];
  for (const cover of level.map?.cover || []) {
    if (cover.kind !== 'building' || !Array.isArray(cover.size)) continue;
    windows.push(...buildingWindows(cover));
  }
  if (windows.length) {
    const material = new THREE.MeshStandardMaterial({ color: '#1c2320', roughness: .85, metalness: .1, flatShading: true });
    const mesh = instanced(group, new THREE.BoxGeometry(1, 1, 1), material, windows);
    mesh.name = 'cover-window';
    meshes.set('window', mesh);
  }
  return { ranges, meshes };
}
function addZones(group, level) {
  // Water reads dark and wet; the gravel banks stay a warm sand so they do not turn the whole
  // valley into grey. Both are translucent enough that the ground texture still shows through.
  const colors = { mud: '#463b28', rubble: '#7b776b', water: '#25414d', gravel: '#9a8f74' };
  for (const zone of level.map?.zones || []) {
    const [x, y, z] = zone.position, [w, d] = zone.size;
    const water = zone.kind === 'water';
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({
      // Matte, like everything else in this proxy scene: a glossy water plane picks up the sky
      // and reads as ice from the planning camera.
      color: colors[zone.kind] || '#5f5a41', roughness: .9, metalness: 0,
      transparent: true, opacity: water ? .9 : zone.kind === 'gravel' ? .5 : .72
    }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + .025, z);
    mesh.receiveShadow = true;
    mesh.name = `zone-${zone.id}`;
    group.add(mesh);
  }
}

function addBase(group, run) {  const base = run.level.base;
  const destroyed = run.baseDestroyed;
  const [x, , z] = base.position;
  const compound = new THREE.Group();
  compound.name = 'enemy-base';
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(50, 34), new THREE.MeshStandardMaterial({ color: '#5c5b50', roughness: .95 }));
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(0, .02, 2);
  pad.receiveShadow = true;
  compound.add(pad);
  const wallMaterial = new THREE.MeshStandardMaterial({ color: destroyed ? '#4a453c' : '#6c6654', roughness: .92, flatShading: true });
  const trimMaterial = new THREE.MeshStandardMaterial({ color: destroyed ? '#5a3b2c' : '#8a7a4e', roughness: .8, metalness: .25 });
  // Perimeter walls with a front gate gap.
  const wall = (size, position, rotation = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), wallMaterial);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    mesh.castShadow = true; mesh.receiveShadow = true;
    compound.add(mesh);
    return mesh;
  };
  // 18 m gate: a 3.9 m-wide, 6.6 m-long tank needs more than a two-lane opening, otherwise
  // the approach reads as a slot the vehicle is being pushed through.
  wall([14, 4.6, .9], [-16, 2.3, -8]);
  wall([14, 4.6, .9], [16, 2.3, -8]);
  wall([.9, 4.6, 23], [-23, 2.3, 3.5]);
  wall([.9, 4.6, 23], [23, 2.3, 3.5]);
  wall([46, 4.6, .9], [0, 2.3, 15]);
  for (const side of [-1, 1]) {
    const pillar = wall([1.8, 6.4, 1.8], [side * 9.4, 3.2, -8]);
    pillar.material = trimMaterial;
  }
  // Gate lintel and warning stripes.
  wall([20.2, .9, 1.5], [0, 6.5, -8]).material = trimMaterial;
  for (let index = 0; index < 17; index++) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(.8, .36, .06), new THREE.MeshStandardMaterial({ color: index % 2 ? '#d8c07a' : '#2b2b26', roughness: .7 }));
    stripe.position.set(-8 + index * 1, 5.6, -7.25);
    compound.add(stripe);
  }
  // Command bunker with a sloped roof.
  const bunker = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(12, 3.8, 8), wallMaterial);
  body.position.y = 1.9; body.castShadow = true; body.receiveShadow = true; bunker.add(body);
  const roofShape = new THREE.Shape([new THREE.Vector2(-6.8, 0), new THREE.Vector2(6.8, 0), new THREE.Vector2(5.4, 1.2), new THREE.Vector2(-5.4, 1.2)]);
  const roofGeometry = new THREE.ExtrudeGeometry(roofShape, { depth: 8.6, bevelEnabled: false });
  roofGeometry.translate(0, 0, -4.3);
  const roof = new THREE.Mesh(roofGeometry, wallMaterial);
  roof.position.y = 4.7; roof.castShadow = true; bunker.add(roof);
  const slit = new THREE.Mesh(new THREE.BoxGeometry(7, .55, .08), new THREE.MeshStandardMaterial({ color: '#111716' }));
  slit.position.set(0, 2.4, 4.03); bunker.add(slit);
  bunker.position.set(0, 0, 7);
  compound.add(bunker);
  // Flag pole, radar and fuel drums.
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, 8, 8), new THREE.MeshStandardMaterial({ color: '#8c8c80', metalness: .6, roughness: .4 }));
  pole.position.set(-13, 4, 11); pole.castShadow = true; compound.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.7, 14, 6), new THREE.MeshStandardMaterial({ color: destroyed ? '#4a3a32' : '#a5432f', side: THREE.DoubleSide, roughness: .9 }));
  flag.position.set(-11.4, 7.1, 11);
  compound.add(flag);
  const radar = new THREE.Group();
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, .12, 16), new THREE.MeshStandardMaterial({ color: '#9aa39a', metalness: .5, roughness: .5, flatShading: true }));
  dish.rotation.x = Math.PI / 2.4; dish.castShadow = true; radar.add(dish);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(.12, .16, 3.4, 8), new THREE.MeshStandardMaterial({ color: '#5a5f55', metalness: .5, roughness: .5 }));
  mast.position.y = -1.6; radar.add(mast);
  radar.position.set(13, 5.4, 7);
  compound.add(radar);
  for (let index = 0; index < 5; index++) {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(.4, .4, 1.1, 10), new THREE.MeshStandardMaterial({ color: index % 2 ? '#5f6a4a' : '#7a5c3a', roughness: .85, metalness: .2 }));
    drum.position.set(-16 + (index % 3) * .9, .55, 12 + Math.floor(index / 3) * .9);
    drum.castShadow = true;
    compound.add(drum);
  }
  // Searchlights.
  for (const side of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(.9, 5, .9), wallMaterial);
    tower.position.set(side * 19, 3, -4); tower.castShadow = true; compound.add(tower);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, .8, .8), new THREE.MeshStandardMaterial({ color: '#d9d2a8', emissive: '#ffd27a', emissiveIntensity: destroyed ? 0 : .9, roughness: .5 }));
    lamp.position.set(side * 19, 6.2, -4); compound.add(lamp);
  }
  compound.position.set(x, 0, z - 2);
  group.add(compound);
  return { compound, flag, radar, destroyed };
}

export function smokeColumn(group, position, { color = '#8f8a80', count = 26, size = 3.2, speed = 1.6, map = null } = {}) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3), seeds = new Float32Array(count);
  const next = random(Math.round(position[0] * 13 + position[2] * 7) + 3);
  for (let index = 0; index < count; index++) {
    positions[index * 3] = (next() - .5) * 1.4;
    positions[index * 3 + 1] = next() * 6;
    positions[index * 3 + 2] = (next() - .5) * 1.4;
    seeds[index] = next();
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ map, color, size, transparent: true, opacity: .55, depthWrite: false, sizeAttenuation: true });
  const points = new THREE.Points(geometry, material);
  points.position.set(...position);
  group.add(points);
  return dt => {
    const array = geometry.attributes.position.array;
    for (let index = 0; index < count; index++) {
      array[index * 3 + 1] += dt * speed * (.6 + seeds[index] * .8);
      if (array[index * 3 + 1] > 7) { array[index * 3 + 1] = 0; array[index * 3] = (seeds[index] - .5) * 1.4; }
    }
    geometry.attributes.position.needsUpdate = true;
  };
}

function dustMotes(group, length) {
  const count = 180, geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const next = random(311);
  for (let index = 0; index < count; index++) {
    positions[index * 3] = (next() - .5) * 80;
    positions[index * 3 + 1] = .4 + next() * 9;
    positions[index * 3 + 2] = -CORRIDOR_TAIL + next() * (length + CORRIDOR_TAIL * 2);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: '#e8dcc0', size: .09, transparent: true, opacity: .5, depthWrite: false });
  const points = new THREE.Points(geometry, material);
  group.add(points);
  return dt => {
    const array = geometry.attributes.position.array;
    for (let index = 0; index < count; index++) {
      array[index * 3] += dt * .35;
      if (array[index * 3] > 40) array[index * 3] = -40;
      array[index * 3 + 1] += Math.sin(index + performance.now() * .0002) * dt * .05;
    }
    geometry.attributes.position.needsUpdate = true;
  };
}

// The player keeps one group per part so the turret can rotate independently; the gun is
// re-parented onto a pitch pivot inside the turret so the barrel follows the aim.
function rigPlayerTank(player) {
  const turret = player.userData.byRole.get('turret') || null;
  const weapon = player.userData.byRole.get('weapon') || null;
  const pivot = new THREE.Group();
  pivot.name = 'gun-pivot';
  if (weapon) {
    if (turret) { pivot.position.set(0, .05, 1.45); turret.add(pivot); }
    else { pivot.position.copy(weapon.position); player.add(pivot); }
    player.updateMatrixWorld(true);
    pivot.attach(weapon);
    player.updateMatrixWorld(true);
  }
  return { turret, weapon, pivot, hasTurret: Boolean(turret) };
}

// ---------------------------------------------------------------- wrecks
// A wreck never moves and never needs per-part picking, so the whole battlefield is flattened
// into one mesh per material: 27 meshes per wreck (each one drawn twice, once for the shadow
// map) was the single largest item in the combat draw budget — 409 draws after a victory on
// 2026-12-13 against a 350 budget. Merging across wrecks keeps the count at one batch per
// material no matter how many tanks burned.
function wreckMaterialKey(material) {
  return [
    material.type,
    material.color ? material.color.getHexString() : '',
    material.emissive ? material.emissive.getHexString() : '',
    material.emissiveIntensity ?? '',
    material.roughness ?? '',
    material.metalness ?? '',
    material.flatShading ? 'flat' : 'smooth',
    material.opacity ?? '',
    material.side ?? '',
    material.transparent ? 'transparent' : 'opaque'
  ].join('|');
}
function addWrecks(group, wrecks) {
  if (!wrecks.length) return [];
  group.updateMatrixWorld(true);
  const toGroup = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const local = new THREE.Matrix4();
  const buckets = new Map();
  // `weapon.visible = false` is how a wreck loses its barrel; merging works on geometry, so an
  // invisible part has to be filtered out explicitly or the barrel comes back.
  const shown = (object, root) => {
    for (let node = object; node && node !== root; node = node.parent) if (!node.visible) return false;
    return true;
  };
  for (const wreck of wrecks) {
    wreck.updateMatrixWorld(true);
    wreck.traverse(object => {
      if (!object.isMesh || object.isInstancedMesh) return;
      if (!shown(object, wreck)) return;
      const key = wreckMaterialKey(object.material);
      let bucket = buckets.get(key);
      if (!bucket) { bucket = { material: object.material, geometries: [] }; buckets.set(key, bucket); }
      let geometry = object.geometry.clone();
      if (geometry.index) geometry = geometry.toNonIndexed();
      for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      // `mergeGeometries` refuses a bucket whose attribute sets differ, and the wreck batches mix
      // blueprints. A missing uv would silently drop that material's geometry.
      if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
      geometry.clearGroups();
      geometry.applyMatrix4(local.multiplyMatrices(toGroup, object.matrixWorld));
      bucket.geometries.push(geometry);
    });
  }
  const batches = [];
  const kept = new Set();
  for (const bucket of buckets.values()) {
    const geometry = mergeGeometries(bucket.geometries, false);
    for (const source of bucket.geometries) source.dispose();
    if (!geometry) { console.warn('wreck batch skipped: mismatched attributes for', bucket.material.type); continue; }
    const mesh = new THREE.Mesh(geometry, bucket.material);
    mesh.name = 'wreck-batch';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    kept.add(bucket.material);
    batches.push(mesh);
  }
  // The per-tank meshes are replaced by the batches; release their geometry (and the duplicate
  // materials) now instead of holding them until the whole level is torn down.
  for (const wreck of wrecks) {
    wreck.traverse(object => {
      if (!object.isMesh) return;
      object.geometry.dispose();
      if (!kept.has(object.material)) object.material.dispose();
    });
    wreck.removeFromParent();
  }
  return batches;
}

// Role labels come from the enemy's behavior, not from its index: a level may field five tanks
// with two flankers, and `index === 3 ? '终点守卫'` would silently mislabel it.
const ROLE_LABELS = { frontal: '正面对抗', 'flank-left': '左侧偷袭', 'flank-right': '右侧偷袭', guard: '基地守卫' };
const roleLabel = enemy => ROLE_LABELS[enemy.behavior] || '正面对抗';
const enemyName = (enemy, index) => enemy.behavior === 'guard' ? '终点守卫' : `途中敌坦 ${index + 1}`;

function addTanks(group, run, focus, updates, smokeMap, { combat = false, playerPose = null } = {}) {
  const level = run.level;
  const templates = level.enemyTemplates || {};
  // Labels are tracked per unit id so the combat layer can take them down with the tank.
  const units = { player: null, enemies: new Map(), labels: new Map() };
  // After a battle the static scene keeps the tank where it stopped, so the camera does
  // not fly back to the spawn when the result screen rebuilds the level.
  const spawn = playerPose ? { x: playerPose.x, z: playerPose.z } : { x: level.playerSpawn[0], z: level.playerSpawn[2] };
  const spawnYaw = playerPose?.yaw || 0;
  const groundAt = (x, z) => terrainHeightAt(level.map?.heights, x, z);
  const player = buildTankModel(run.tank.blueprint, { faction: 'player', merged: true, whole: !combat });
  player.position.set(spawn.x, groundAt(spawn.x, spawn.z), spawn.z);
  player.rotation.y = spawnYaw;
  player.name = 'player-tank';
  group.add(player);
  if (combat) units.player = { object: player, ...rigPlayerTank(player) };
  // Planning annotations (position rings) are for the static level view; in battle the tank
  // itself is the marker and a bright disc under the camera is just noise.
  if (!combat) ring(group, [spawn.x, 0, spawn.z], 3.4, '#b9d38f', .32);
  focus.set('player', { position: new THREE.Vector3(spawn.x, 1.6, spawn.z), radius: 5, label: '玩家坦克', view: { distance: 20, height: 5.2 } });

  const wrecks = [];
  level.enemies.forEach((enemy, index) => {
    const defeated = run.defeatedEnemies.includes(enemy.id);
    const template = templates[enemy.templateId];
    const blueprint = template?.blueprint || run.tank.blueprint;
    const guard = enemy.behavior === 'guard';
    const yaw = Math.PI + (enemy.behavior === 'flank-left' ? -.55 : enemy.behavior === 'flank-right' ? .55 : 0);
    if (defeated) {
      const wreck = buildTankModel(blueprint, { faction: 'wreck', merged: true });
      const turret = wreck.userData.byRole.get('turret');
      const weapon = wreck.userData.byRole.get('weapon');
      if (turret) { turret.position.x += .8; turret.position.y -= .1; turret.rotation.z = .22; turret.rotation.y += .6; }
      if (weapon) weapon.visible = false;
      wreck.rotation.z = .05;
      wreck.position.set(enemy.position[0], groundAt(enemy.position[0], enemy.position[2]), enemy.position[2]);
      wreck.rotation.y = yaw;
      wrecks.push(wreck);
      if (!combat) ring(group, enemy.position, 4.2, '#6b3a2a', .35);
      updates.push(smokeColumn(group, [enemy.position[0], .4, enemy.position[2]], { count: 20, size: 2.8, map: smokeMap }));
      const label = labelSprite('已摧毁 · ' + enemyName(enemy, index), '#a9846a');
      if (label) { label.scale.set(4.2, 1.05, 1); label.position.set(enemy.position[0], 4.4, enemy.position[2]); group.add(label); units.labels.set(enemy.id, label); }
    } else {
      const tank = buildTankModel(blueprint, { faction: guard ? 'guard' : 'enemy', variant: index % 3, merged: true, whole: true });
      tank.position.set(enemy.position[0], groundAt(enemy.position[0], enemy.position[2]), enemy.position[2]);
      tank.rotation.y = yaw;
      tank.name = `enemy-${enemy.id}`;
      group.add(tank);
      if (combat) units.enemies.set(enemy.id, tank);
      if (!combat) ring(group, enemy.position, 4.2, guard ? '#c24a32' : '#b4543a', .5);
      const label = labelSprite(enemyName(enemy, index), guard ? '#e0896f' : '#e2a184', roleLabel(enemy));
      if (label) { label.scale.set(4.4, 1.1, 1); label.position.set(enemy.position[0], 5.2, enemy.position[2]); group.add(label); units.labels.set(enemy.id, label); }
      // Idle scan: a small, deterministic yaw sway so the static scene is not frozen.
      if (!combat) {
        const baseYaw = tank.rotation.y;
        updates.push(() => { tank.rotation.y = baseYaw + Math.sin(performance.now() * .00035 + index) * .04; });
      }
      focus.set(enemy.id, { position: new THREE.Vector3(enemy.position[0], 1.6, enemy.position[2]), radius: 5, label: roleLabel(enemy), view: { distance: 17, height: 6.5 } });
    }
  });
  units.wrecks = addWrecks(group, wrecks);
  focus.set('base', { position: new THREE.Vector3(level.base.position[0], 2.4, level.base.position[2]), radius: 20, label: '敌方基地', view: { distance: 64, height: 30 } });
  // The overview frames the level it is actually showing: 116 m / 205 m are level 01's numbers,
  // so they are derived from the map length instead of being hard-coded.
  const overviewZ = (Number(level.map?.length) || 240) / 2 - 4;
  const overviewScale = (Number(level.map?.length) || 240) / 240;
  focus.set('overview', {
    position: new THREE.Vector3(0, 6, overviewZ), radius: 140,
    label: `${level.name || '关卡'} 全景`,
    view: { distance: 205 * overviewScale, height: 125 * overviewScale, azimuth: -1.0 }
  });
  const baseLabel = labelSprite('敌方基地', '#e8d08a', '需摧毁');
  if (baseLabel) { baseLabel.scale.set(5, 1.25, 1); baseLabel.position.set(level.base.position[0] + 9, 10, level.base.position[2]); group.add(baseLabel); units.labels.set('base', baseLabel); }
  return units;
}

function addTriggers(group, level) {
  const material = new THREE.MeshBasicMaterial({ color: '#d8b06a', transparent: true, opacity: .3, depthWrite: false });
  const width = (Number(level.map?.road?.width) || DEFAULT_ROAD.width) - 1;
  for (const enemy of level.enemies) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(width, .02, .3), material);
    strip.position.set(0, .04, enemy.triggerZ);
    group.add(strip);
    const label = labelSprite(`触发 ${enemy.triggerZ} m`, '#d8c58c');
    if (label) { label.scale.set(3.6, .9, 1); label.position.set(7.2, 1.4, enemy.triggerZ); group.add(label); }
  }
}

export function buildLevelScene(run, { showLabels = true, combat = false, playerPose = null } = {}) {
  const group = new THREE.Group();
  group.name = `level-${run.level?.id || 'steel-journey-01'}`;
  const updates = [];
  const focus = new Map();
  const smokeMap = (run.baseDestroyed || run.defeatedEnemies.length) ? smokeTexture() : null;
  addSky(group);
  addGround(group, run.level);
  addTerrain(group, run.level);
  addScenery(group, run.level);
  const coverInfo = addCover(group, run.level);
  group.userData.cover = coverInfo;
  addZones(group, run.level);
  const base = addBase(group, run);
  if (!base.destroyed) {
    const baseYaw = base.radar.rotation.y;
    updates.push(() => { base.radar.rotation.y = baseYaw + performance.now() * .0006; });
    if (base.flag) {
      const position = base.flag.geometry.attributes.position;
      updates.push(() => {
        const time = performance.now() * .0022;
        for (let index = 0; index < position.count; index++) {
          const x = position.getX(index);
          position.setZ(index, Math.sin(x * 1.4 + time) * .22 * (x / 3 + .5));
        }
        position.needsUpdate = true;
        base.flag.geometry.computeVertexNormals();
      });
    }
  } else {
    updates.push(smokeColumn(group, [run.level.base.position[0], 2, run.level.base.position[2] + 4], { color: '#6b625a', count: 40, size: 5, speed: 2.2, map: smokeMap }));
  }
  const units = addTanks(group, run, focus, updates, smokeMap, { combat, playerPose });
  units.base = base.compound;
  // Trigger-line markers are planning annotations, not battle UI; hide them once the
  // shooting starts so the viewport is not covered in developer labels.
  if (!combat) addTriggers(group, run.level);
  updates.push(dustMotes(group, Number(run.level.map?.length) || 240));
  if (!showLabels) group.traverse(object => { if (object.isSprite) object.visible = false; });
  group.userData.focus = focus;
  group.userData.units = units;
  return {
    group,
    focus,
    units,
    update(delta) { for (const update of updates) update(delta); }
  };
}
