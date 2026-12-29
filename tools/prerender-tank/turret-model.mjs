// 2D 固定炮台（未来科技）的程序化 3D 代理模型：只给 tools/prerender-tank 离线出图用。
// 轮廓与配色对齐 js/battlefield.js 的 paintTurretBase / paintTurretGun：
// 八边形装甲基座 + 青色能量导管 + 可旋转炮塔 / 炮管。
// 单位：米；+Y 向上；炮管朝 +Z；原点 = 炮台中心的地面点（y=0）。
import * as THREE from 'three';

export function buildFixedTurretModel() {
  const root = new THREE.Group();
  root.name = 'fixed-turret';
  const base = new THREE.Group();
  base.name = 'turret-base';
  const gun = new THREE.Group();
  gun.name = 'turret-gun';
  root.add(base);
  root.add(gun);

  const mats = {
    dark: new THREE.MeshStandardMaterial({ color: '#0a171d', metalness: 0.55, roughness: 0.62, flatShading: true }),
    skirt: new THREE.MeshStandardMaterial({ color: '#33515c', metalness: 0.5, roughness: 0.58, flatShading: true }),
    deck: new THREE.MeshStandardMaterial({ color: '#5b7f8a', metalness: 0.48, roughness: 0.55, flatShading: true }),
    light: new THREE.MeshStandardMaterial({ color: '#8fb0b9', metalness: 0.45, roughness: 0.5, flatShading: true }),
    steel: new THREE.MeshStandardMaterial({ color: '#3d545c', metalness: 0.72, roughness: 0.4, flatShading: true }),
    cyan: new THREE.MeshStandardMaterial({ color: '#6fe9ff', emissive: '#2bb8e6', emissiveIntensity: 1.5, metalness: 0.2, roughness: 0.32 }),
    amber: new THREE.MeshStandardMaterial({ color: '#ffc857', emissive: '#ff9a2e', emissiveIntensity: 1.3, metalness: 0.25, roughness: 0.4 })
  };

  function add(parent, geometry, material, position = [0, 0, 0], rotation = [0, 0, 0]) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.rotation.set(...rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  const BASE_R = 2.35;
  const SCALE = 1.3; // 基座半径 ≈3.06m → 12.5px/m 下约 38px（旧炮台基座半径 40px）
  const BASE_H = 0.46;
  // 外裙边 + 倒角环 + 主甲板（两层八边形棱柱）
  add(base, new THREE.CylinderGeometry(BASE_R, BASE_R * 1.04, BASE_H, 8), mats.dark, [0, BASE_H / 2, 0], [0, Math.PI / 8, 0]);
  add(base, new THREE.CylinderGeometry(BASE_R * 0.92, BASE_R * 0.97, 0.14, 8), mats.skirt, [0, BASE_H + 0.05, 0], [0, Math.PI / 8, 0]);
  add(base, new THREE.CylinderGeometry(BASE_R * 0.8, BASE_R * 0.88, 0.12, 8), mats.deck, [0, BASE_H + 0.16, 0], [0, Math.PI / 8, 0]);
  // 四条径向能量导管（深槽 + 青光）
  for (let index = 0; index < 4; index++) {
    const angle = index * Math.PI / 2 + Math.PI / 4;
    const group = new THREE.Group();
    group.rotation.y = -angle;
    base.add(group);
    add(group, new THREE.BoxGeometry(0.5, 0.09, 0.3), mats.dark, [BASE_R * 0.64, BASE_H + 0.13, 0]);
    add(group, new THREE.BoxGeometry(0.42, 0.05, 0.1), mats.cyan, [BASE_R * 0.64, BASE_H + 0.19, 0]);
  }
  // 八块楔形装甲板：浅色受光块与深色块交替
  for (let index = 0; index < 8; index++) {
    const angle = index * Math.PI / 4 + Math.PI / 8;
    const plate = add(base, new THREE.BoxGeometry(BASE_R * 0.5, 0.07, BASE_R * 0.32), index % 2 ? mats.light : mats.steel,
      [Math.cos(angle) * BASE_R * 0.72, BASE_H + 0.21, Math.sin(angle) * BASE_R * 0.72], [0, -angle + Math.PI / 2, 0]);
    plate.castShadow = false;
  }
  // 座圈螺栓
  for (let index = 0; index < 8; index++) {
    const angle = index * Math.PI / 4;
    add(base, new THREE.CylinderGeometry(0.09, 0.09, 0.08, 6), mats.light,
      [Math.cos(angle) * BASE_R * 0.9, BASE_H + 0.14, Math.sin(angle) * BASE_R * 0.9]);
  }
  // 炮塔座圈
  add(base, new THREE.CylinderGeometry(1.5, 1.58, 0.14, 18), mats.dark, [0, BASE_H + 0.24, 0]);

  // ---- 可旋转炮塔（原点在基座中心，绕 Y 轴旋转）
  const gunY = BASE_H + 0.3;
  // 炮塔壳体：下宽上窄的八边形
  add(gun, new THREE.CylinderGeometry(1.12, 1.42, 0.58, 8), mats.deck, [0, gunY + 0.29, 0], [0, Math.PI / 8, 0]);
  add(gun, new THREE.CylinderGeometry(0.86, 1.12, 0.24, 8), mats.skirt, [0, gunY + 0.7, 0], [0, Math.PI / 8, 0]);
  add(gun, new THREE.CylinderGeometry(0.6, 0.68, 0.12, 12), mats.dark, [0, gunY + 0.88, 0]);
  // 正面防盾
  add(gun, new THREE.BoxGeometry(1.34, 0.62, 0.52), mats.dark, [0, gunY + 0.34, 1.18], [0.12, 0, 0]);
  // 炮管：从防盾伸到 z≈3.82（放大 1.3 后 ≈4.97m → 62px，与原 2D 炮口距离对齐）
  add(gun, new THREE.CylinderGeometry(0.22, 0.27, 1.0, 12), mats.steel, [0, gunY + 0.36, 1.55], [Math.PI / 2, 0, 0]);
  add(gun, new THREE.CylinderGeometry(0.16, 0.2, 1.8, 12), mats.steel, [0, gunY + 0.36, 2.8], [Math.PI / 2, 0, 0]);
  add(gun, new THREE.CylinderGeometry(0.26, 0.26, 0.36, 12), mats.dark, [0, gunY + 0.36, 3.56], [Math.PI / 2, 0, 0]);
  add(gun, new THREE.CylinderGeometry(0.19, 0.19, 0.2, 12), mats.amber, [0, gunY + 0.36, 3.72], [Math.PI / 2, 0, 0]);
  // 顶部传感器与天线
  add(gun, new THREE.CylinderGeometry(0.3, 0.34, 0.26, 10), mats.steel, [-0.58, gunY + 1.02, -0.1]);
  add(gun, new THREE.SphereGeometry(0.2, 12, 8), mats.cyan, [-0.58, gunY + 1.2, -0.1]);
  add(gun, new THREE.CylinderGeometry(0.025, 0.025, 1.3, 5), mats.steel, [0.6, gunY + 1.42, -0.5], [0.08, 0, 0.06]);
  add(gun, new THREE.BoxGeometry(0.24, 0.18, 0.36), mats.amber, [0.56, gunY + 0.94, 0.36]);
  // 侧面青色能量条
  for (const side of [-1, 1]) {
    add(gun, new THREE.BoxGeometry(0.07, 0.1, 0.82), mats.cyan, [side * 1.2, gunY + 0.42, 0.12]);
  }
  // 尾部散热栅
  for (let index = 0; index < 3; index++) {
    add(gun, new THREE.BoxGeometry(0.86, 0.08, 0.12), mats.dark, [0, gunY + 0.38 + index * 0.12, -1.14]);
  }

  base.scale.setScalar(SCALE);
  gun.scale.setScalar(SCALE);
  return { group: root, base, gun, materials: mats, groundY: 0, muzzleZ: 3.82 * SCALE, baseRadius: BASE_R * SCALE };
}
