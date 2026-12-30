// 「原画贴顶 + 真 3D 侧壁」的 2.5D 精灵烘焙器（路线 A · P1 样张）。
//
// 与 tools/native25d/entry.mjs 的 toon 模式不同：这里把现有 2D 手绘顶视图作为
// 车体 / 炮塔的顶面材质，贴到有真实厚度的 3D 底模上，再用正交相机按固定仰角
// 出 32 向图。顶面保留原画笔触，侧面是重新绘制的履带 / 装甲侧壁，因此最终
// 精灵是「原生 3/4 视角」的完整立体图，不是运行时压扁或立牌。
import * as THREE from 'three';

// 512 画布上 1px 对应的世界米数。按游戏内实际绘制尺寸归一：
// 玩家 486px * 0.13 ≈ 63px，敌坦 198px * 0.34 ≈ 67px → 两车在世界里几乎一样长。
const M_PER_PX_BY_FACTION = { player: 0.0101, enemy: 0.0264 };
const HULL_H = 1.02;
const HULL_CLEARANCE = 0.34;
const TURRET_H = 0.62;
const TURRET_LIFT = 0.06;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('image load failed: ' + url));
    image.src = url;
  });
}

function alphaBBox(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let x0 = canvas.width, y0 = canvas.height, x1 = 0, y1 = 0;
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      if (data[(y * canvas.width + x) * 4 + 3] > 48) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function columnHeights(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const heights = new Array(canvas.width).fill(0);
  for (let x = 0; x < canvas.width; x += 1) {
    let top = -1, bottom = -1;
    for (let y = 0; y < canvas.height; y += 1) {
      if (data[(y * canvas.width + x) * 4 + 3] > 48) {
        if (top < 0) top = y;
        bottom = y;
      }
    }
    heights[x] = top < 0 ? 0 : bottom - top + 1;
  }
  return heights;
}

function cropCanvas(image, x, y, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(image, x, y, w, h, 0, 0, w, h);
  return canvas;
}

function canvasTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

// 履带侧壁：横向履带板 + 上沿受光。和原画顶视图的履带色一致。
function makeTrackTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 48;
  const context = canvas.getContext('2d');
  context.fillStyle = '#24221d';
  context.fillRect(0, 0, 128, 48);
  context.fillStyle = '#3d3a32';
  context.fillRect(0, 0, 128, 7);
  context.fillStyle = '#15140f';
  context.fillRect(0, 38, 128, 10);
  for (let x = 0; x < 128; x += 16) {
    context.fillStyle = '#35322a';
    context.fillRect(x + 1, 8, 12, 28);
    context.fillStyle = '#4a463c';
    context.fillRect(x + 2, 10, 10, 5);
    context.fillStyle = '#1b1915';
    context.fillRect(x + 2, 26, 10, 8);
  }
  const texture = canvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 1);
  return texture;
}

function makeHullSideTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  context.fillStyle = '#9a8865';
  context.fillRect(0, 0, 64, 64);
  context.fillStyle = '#b5a17c';
  context.fillRect(0, 0, 64, 8);
  context.fillStyle = '#6d6047';
  context.fillRect(0, 44, 64, 20);
  context.fillStyle = '#40392c';
  context.fillRect(0, 58, 64, 6);
  context.strokeStyle = '#4e4535';
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(0, 22); context.lineTo(64, 22);
  context.moveTo(20, 22); context.lineTo(20, 44);
  context.moveTo(44, 22); context.lineTo(44, 44);
  context.stroke();
  return canvasTexture(canvas);
}

function makeTurretSideTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 32;
  const context = canvas.getContext('2d');
  context.fillStyle = '#9a8865';
  context.fillRect(0, 0, 64, 32);
  context.fillStyle = '#b9a682';
  context.fillRect(0, 0, 64, 6);
  context.fillStyle = '#6d6047';
  context.fillRect(0, 24, 64, 8);
  context.fillStyle = '#4a4133';
  context.fillRect(0, 29, 64, 3);
  return canvasTexture(canvas);
}

function standard(parameters) {
  return new THREE.MeshStandardMaterial({ metalness: 0.1, roughness: 0.82, ...parameters });
}

export async function buildTextureTank(faction, options) {
  const M_PER_PX = M_PER_PX_BY_FACTION[faction] || M_PER_PX_BY_FACTION.player;
  const prefix = faction === 'player' ? 'player' : 'enemy';
  const hullImage = await loadImage('/assets/images/tanks/' + prefix + '-hull.png');
  const turretImage = await loadImage('/assets/images/tanks/' + prefix + '-turret.png');
  const hullBox = alphaBBox(hullImage);
  const turretBox = alphaBBox(turretImage);
  const hullLength = hullBox.w * M_PER_PX;
  const hullWidth = hullBox.h * M_PER_PX;

  const root = new THREE.Group();
  root.name = 'texture-tank-' + faction;

  // ---------------- 车体
  const hullGroup = new THREE.Group();
  hullGroup.name = 'hull';
  const trackTexture = makeTrackTexture();
  const hullSideTexture = makeHullSideTexture();
  const trackMaterial = standard({ map: trackTexture, color: '#ffffff' });
  const hullSideMaterial = standard({ map: hullSideTexture, color: '#ffffff' });
  const solidTop = standard({ color: '#8d7c5e' });
  const darkBottom = standard({ color: '#1d1b17' });
  const hullMaterials = [trackMaterial, trackMaterial, solidTop, darkBottom, hullSideMaterial, hullSideMaterial];
  const hullMesh = new THREE.Mesh(new THREE.BoxGeometry(hullWidth, HULL_H, hullLength), hullMaterials);
  hullMesh.position.y = HULL_CLEARANCE + HULL_H / 2;
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  hullGroup.add(hullMesh);

  const hullTopCanvas = cropCanvas(hullImage, hullBox.x, hullBox.y, hullBox.w, hullBox.h);
  // 顶面用无光照材质：原画笔触与配色原样保留，不再被 3D 灯光洗白。
  const hullTopMaterial = new THREE.MeshBasicMaterial({
    map: canvasTexture(hullTopCanvas), transparent: true, alphaTest: 0.08
  });
  const hullTopPlane = new THREE.Mesh(new THREE.PlaneGeometry(hullLength, hullWidth), hullTopMaterial);
  hullTopPlane.rotation.x = -Math.PI / 2;
  hullTopPlane.receiveShadow = true;
  const hullTopGroup = new THREE.Group();
  hullTopGroup.add(hullTopPlane);
  hullTopGroup.rotation.y = -Math.PI / 2;
  hullTopGroup.position.y = HULL_CLEARANCE + HULL_H + 0.004;
  hullGroup.add(hullTopGroup);

  // ---------------- 炮塔（只取炮塔本体；炮管另建 3D 圆柱，避免出现「贴地炮管」）
  const heights = columnHeights(turretImage);
  const threshold = Math.max(16, turretBox.h * 0.22);
  let bodyEnd = turretBox.x + turretBox.w - 1;
  while (bodyEnd > turretBox.x && heights[bodyEnd] < threshold) bodyEnd -= 1;
  const bodyLengthPx = bodyEnd - turretBox.x + 1;
  const bodyLength = bodyLengthPx * M_PER_PX;
  const bodyWidth = turretBox.h * M_PER_PX;
  const bodyCenterZ = ((turretBox.x + bodyEnd) / 2 - 256) * M_PER_PX;
  const bodyCenterX = (256 - (turretBox.y + turretBox.h / 2)) * M_PER_PX;

  const turretGroup = new THREE.Group();
  turretGroup.name = 'turret';
  turretGroup.position.set(0, HULL_CLEARANCE + HULL_H + TURRET_LIFT, 0);
  const turretSideMaterial = standard({ map: makeTurretSideTexture(), color: '#ffffff' });
  const turretTopSolid = standard({ color: '#8d7c5e' });
  const turretMaterials = [turretSideMaterial, turretSideMaterial, turretTopSolid, darkBottom, turretSideMaterial, turretSideMaterial];
  const turretMesh = new THREE.Mesh(new THREE.BoxGeometry(bodyWidth, TURRET_H, bodyLength), turretMaterials);
  turretMesh.position.set(bodyCenterX, TURRET_H / 2, bodyCenterZ);
  turretMesh.castShadow = true;
  turretMesh.receiveShadow = true;
  turretGroup.add(turretMesh);

  const turretTopCanvas = cropCanvas(turretImage, turretBox.x, turretBox.y, bodyLengthPx, turretBox.h);
  const turretTopMaterial = new THREE.MeshBasicMaterial({
    map: canvasTexture(turretTopCanvas), transparent: true, alphaTest: 0.08
  });
  const turretTopPlane = new THREE.Mesh(new THREE.PlaneGeometry(bodyLength, bodyWidth), turretTopMaterial);
  turretTopPlane.rotation.x = -Math.PI / 2;
  turretTopPlane.receiveShadow = true;
  const turretTopGroup = new THREE.Group();
  turretTopGroup.add(turretTopPlane);
  turretTopGroup.rotation.y = -Math.PI / 2;
  turretTopGroup.position.set(bodyCenterX, TURRET_H + 0.004, bodyCenterZ);
  turretGroup.add(turretTopGroup);

  // 3D 炮管：从炮塔本体前缘延伸到原画炮口位置。
  const barrelStartZ = bodyCenterZ + bodyLength / 2 - 0.25;
  // 炮口距离以游戏内逻辑口径为准（玩家 44 / 敌坦 46 世界像素），而不是被画布裁断的原画炮管。
  const factionScale = faction === 'player' ? 0.13 : 0.34;
  const muzzleDistancePx = faction === 'player' ? 44 : 46;
  const barrelEndZ = muzzleDistancePx / (factionScale / M_PER_PX);
  const barrelLength = Math.max(0.3, barrelEndZ - barrelStartZ);
  const gunMaterial = standard({ color: '#3a362d', metalness: 0.5, roughness: 0.45 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, barrelLength, 14), gunMaterial);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, TURRET_H * 0.55, barrelStartZ + barrelLength / 2);
  barrel.castShadow = true;
  turretGroup.add(barrel);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.28, 14), gunMaterial);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, TURRET_H * 0.55, barrelEndZ - 0.12);
  turretGroup.add(muzzle);
  // 炮盾，遮住顶面贴图在炮管根部的裁切边。
  const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.34), standard({ color: '#7d6d51' }));
  mantlet.position.set(0, TURRET_H * 0.55, bodyCenterZ + bodyLength / 2 - 0.16);
  mantlet.castShadow = true;
  turretGroup.add(mantlet);

  root.add(hullGroup);
  root.add(turretGroup);
  return {
    root,
    hullGroup,
    turretGroup,
    meta: {
      // 逻辑口径（世界像素）：与旧 2D 的 tankFootprints / muzzleDistance 对齐。
      muzzleDistance: Number(muzzleDistancePx.toFixed(2)),
      halfLength: Number(((hullLength / 2) * (factionScale / M_PER_PX)).toFixed(2)),
      halfWidth: Number(((hullWidth / 2) * (factionScale / M_PER_PX)).toFixed(2)),
      height: Number((HULL_H * (factionScale / M_PER_PX)).toFixed(2))
    }
  };
}

export const TEXTURE_TANK_CONSTANTS = { M_PER_PX_BY_FACTION, HULL_H, HULL_CLEARANCE, TURRET_H, TURRET_LIFT };
