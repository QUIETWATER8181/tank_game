import * as THREE from 'three';
import { createApplication, openRepository, createStarterBlueprint, evaluateTank, PARTS, TYPES, transitionRun, suggestPlacement, moveCandidate, snapPlacement, validateBlueprint, BALANCE, LEVELS, LEVEL_ORDER, FIRST_LEVEL, refitOptions, buildLevelMap } from '../mode/index.mjs';
import { blueprintScene, missionScene } from './workbench-scene.mjs';
import { loadLocalModel } from './assets.mjs';
import { disposeObject } from './resources.mjs';
import { createBuildInteraction } from './build-interaction.mjs';
import { createCombat } from './combat.mjs';
import { createAnnotations } from './annotations.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const uid = prefix => `${prefix}-${crypto.randomUUID()}`;
const option = (value, label, selected) => `<option value="${escape(value)}" ${value === selected ? 'selected' : ''}>${escape(label)}</option>`;
const button = (action, label, extra = '') => `<button type="button" data-action="${action}" ${extra}>${label}</button>`;
const categories = { terrain: '场地模型', 'enemy-tank': '敌方坦克', 'player-tank': '玩家坦克' };
const roleLabels = { hull: '车体', mobility: '机动', engine: '动力', turret: '炮塔', weapon: '武器', armor: '防护' };
const uniqueRoles = new Set(['hull', 'mobility', 'engine', 'turret']);
const icons = {
  hull: '<path d="M3 14h18l-2 4H5z"/><rect x="7" y="9" width="8" height="5" rx="1"/><path d="M15 11h5"/>',
  mobility: '<rect x="2.5" y="9" width="19" height="8" rx="4"/><circle cx="7" cy="13" r="2"/><circle cx="12" cy="13" r="2"/><circle cx="17" cy="13" r="2"/>',
  engine: '<rect x="4" y="7" width="11" height="10" rx="1"/><path d="M15 10h4v4h-4"/><path d="M7 7V4M12 7V4M7 20v-3M12 20v-3"/>',
  turret: '<path d="M6 17a6 6 0 0 1 12 0z"/><path d="M18 14h4"/><path d="M3 19h18"/>',
  weapon: '<path d="M3 12h12"/><path d="M15 9h6v6h-6z"/><path d="M5 12v5M9 12v5"/>',
  armor: '<path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/><path d="M12 8v7"/>'
};
const isEditable = target => {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
};
const partIcon = role => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[role] || icons.hull}</svg>`;
// Level presentation lives in the view layer: the data layer only knows ids, sizes and
// behaviors. Anything not listed here falls back to the raw id / a neutral role name.
const GENERATOR_LABELS = { 'corridor-v4': '三段式场地', 'river-v1': '河谷滩地' };
const ENEMY_ROLES = { frontal: '正面', 'flank-left': '左翼', 'flank-right': '右翼', guard: '守卫' };
const levelIndex = level => Math.max(1, LEVEL_ORDER.indexOf(level?.id) + 1);
const levelSize = level => {
  const map = level?.map || {};
  return `${map.width || 64} × ${map.length || 240} 米`;
};
const levelTerrain = level => `${GENERATOR_LABELS[level?.map?.generator] || '战场'} · ${levelSize(level)}`;
const enemyRole = enemy => ENEMY_ROLES[enemy.behavior] || '正面';
const enemyName = (enemy, index) => enemy.behavior === 'guard' ? '终点守卫' : `途中敌坦 ${index + 1}`;

export async function mountWorkbench(runtime) {
  const workspace = document.querySelector('#workspace'), report = document.querySelector('#report');
  const message = document.querySelector('#message'), caption = document.querySelector('#sceneCaption');
  const hud = document.querySelector('#sceneHud'), dock = document.querySelector('#buildDock');
  const cameraTools = [...document.querySelectorAll('[data-camera]')];
  let repo, app, profile, assets = [], tab = 'workshop', busy = false, disposed = false, generation = 0;
  // A1: the paper map is a modal over the current tab. `levelMapTankId` is the tank the
  // player clicked "选择关卡" on; null when the map was opened from the mission tab.
  let levelMapTankId = null, levelMapVisible = false;
  let blueprint = createStarterBlueprint('infantry', uid('draft')), selected = 'weapon', dirty = true;
  let run = null, selectedTank = null, pendingFile = null, modelCategory = 'player-tank', modelFilter = '', boundModel = null;
  // 改装单：准备页渲染时算一次，点击时按 id 取（不重新算，保证「看到的就是换上的」）。
  let refitCache = [];
  let playerPose = null;
  let history = [], future = [], snap = BALANCE.snapGrid, interaction = null, levelScene = null, levelSystem = null;
  let combat = null, combatHud = null;
  // B2（2026-12-18）：车间投影标注层（红笔圈注 + 蓝笔尺寸线）。
  let annotations = null;
  // Set once per run after a victory; the application writes the reward and the "already
  // paid" marker in one transaction, so a refresh cannot pay the same level twice.
  let reward = null, rewardClaiming = false;
  // Which palette row the pointer is on, and the assessment of the blueprint with that part
  // fitted. Drives the dossier's "shadow bar" preview; never touches the saved blueprint.
  let hoverPart = null, hoverValue = null;
  let sceneKind = null, sceneKey = '', garageKey = '', saveTimer = 0, saving = false, saveQueued = false, dragSnapshot = false, focusEnemyCursor = -1;
  const notify = (text, error = false) => { message.textContent = text; message.classList.toggle('error', error); };
  // Page header follows the active workspace, so the document never claims to be a workshop
  // blueprint while the player is looking at the first level.
  const setDocTitle = (title, sub) => {
    const titleBox = document.querySelector('#docTitle'), subBox = document.querySelector('#docSub');
    if (titleBox) titleBox.textContent = title;
    if (subBox) subBox.textContent = sub;
  };
  const assessment = () => evaluateTank(blueprint, profile.unlockedParts);
  // The campaign's current level is the one the save points at; null / a removed id falls
  // back to the first registered level. Never a hard-coded level name in the view layer.
  const campaignLevel = () => LEVELS[profile?.campaign?.currentLevelId] || LEVELS[LEVEL_ORDER[0]] || FIRST_LEVEL;
  const refresh = async () => { profile = await app.profile(); assets = await app.models.list(); };

  // ---------------------------------------------------------------- scenes
  function clearLevelSystem() {
    combat?.stop(); combat = null; combatHud = null;
    levelSystem?.(); levelSystem = null; levelScene = null;
  }
  function showTankScene(value, kind, { reset = false, pickable = true, hudValue = null } = {}) {
    sceneKind = kind;
    sceneKey = `${kind}:${value.id}:${value.revision}`;
    clearLevelSystem();
    const root = blueprintScene(value, pickable ? selected : null);
    if (runtime && !runtime.disposed) {
      const changed = runtime.setEnvironment('workshop');
      runtime.replaceContent(root);
      interaction?.setEnabled(pickable);
      interaction?.setRoot(pickable ? root : null);
      interaction?.setSelected(selected);
      if (reset || changed) runtime.resetCamera();
    } else disposeObject(root);
    caption.textContent = kind === 'garage' ? '成品坦克 · 写实代理模型 · 单位：米' : '部件结构预览';
    updateHud(hudValue);
  }
  function showLevelScene({ reset = false, combatMode = false, pose = playerPose } = {}) {
    if (!run) return null;
    sceneKind = 'level';
    clearLevelSystem();
    const scene = missionScene(run, { combat: combatMode, playerPose: combatMode ? null : pose });
    levelScene = scene;
    if (runtime && !runtime.disposed) {
      const changed = runtime.setEnvironment('level');
      runtime.replaceContent(scene.group);
      interaction?.setEnabled(false);
      interaction?.setRoot(null);
      levelSystem = runtime.addSystem({ update: delta => scene.update(delta) });
      if (!combatMode && (changed || reset)) focusCamera('player', { duration: reset ? 0.001 : 0.9 });
    } else disposeObject(scene.group);
    sceneKey = levelStateKey();
    caption.textContent = combatMode
      ? `${run?.level?.name || '关卡'} · 移动鼠标瞄准 · 左键开火 · A/D 转车体 · F 炮火支援`
      : `${run?.level?.name || '关卡'} · ${levelSize(run?.level)} · 拖动旋转，右键平移，滚轮缩放`;
    updateHud();
    return scene;
  }
  function levelStateKey() {
    if (!run) return '';
    return [run.status, run.baseDestroyed, run.playerDestroyed, run.defeatedEnemies.join(',')].join('|');
  }
  function syncLevelScene(force = false) {
    if (!run) return;
    // Never rebuild the scene mid-battle: it would reset the live simulation.
    if (combat?.state.active) { updateHud(); return; }
    if (!force && sceneKind === 'level' && sceneKey === levelStateKey()) { updateHud(); return; }
    showLevelScene({ reset: force });
  }
  function focusCamera(id, options = {}) {
    if (!runtime || !levelScene) return false;
    const ok = runtime.focusPointById(levelScene.focus, id, { duration: 0.8, ...options });
    if (ok) runtime.setAutoRotate(false);
    return ok;
  }
  function focusEnemy() {
    if (!run) return;
    const alive = run.level.enemies.filter(enemy => !run.defeatedEnemies.includes(enemy.id));
    if (!alive.length) { notify('没有存活的敌坦。'); return; }
    focusEnemyCursor = (focusEnemyCursor + 1) % alive.length;
    const target = alive[focusEnemyCursor];
    focusCamera(target.id);
    notify(`视角对准：${target.behavior === 'guard' ? '终点守卫' : '途中敌坦'}`);
  }
  function updateHud(hudValue = null) {
    if (!hud) return;
    hud.classList.toggle('battle', Boolean(combatHud));
    if (tab === 'mission' && run) {
      if (combatHud) { renderCombatHud(); return; }
      const labels = { ready: '准备就绪', running: '检验进行中', victory: '胜利条件达成', defeat: '失败条件达成' };
      hud.innerHTML = `<strong>${escape(run.tank.blueprint.name)}</strong> · ${labels[run.status]} · 敌坦 ${run.defeatedEnemies.length}/${run.level.enemies.length} · 基地${run.baseDestroyed ? '已摧毁' : '存活'}`;
      return;
    }
    const result = hudValue?.value || assessment();
    const name = hudValue?.name || blueprint.name;
    if (!result.valid) { hud.innerHTML = `<strong>结构待修正</strong> · 3D 拖动仍可使用`; return; }
    const s = result.stats, c = result.combat;
    // The header strip is the combat readout: health, damage, survivability, speed. Chassis
    // numbers moved to the dossier's engineering section.
    hud.innerHTML = `<strong>${escape(name)}</strong> · 生命 ${s.maxHealth} · DPS ${c.dps.toFixed(1)} · 有效生命 ${Math.round(c.effectiveHealth)} · 极速 ${Math.round(s.moveSpeed * 3.6)} km/h · ${result.weapons.length} 武器${result.metrics.hasTurret ? ' · 炮塔' : ''}`;
  }

  // ---------------------------------------------------------------- combat
  function renderCombatHud() {
    if (!hud || !combatHud || !run) return;
    const state = combatHud;
    const health = Math.max(0, Math.round(state.health));
    const reload = state.reloadMax ? Math.min(1, Math.max(0, 1 - state.reload / state.reloadMax)) : 1;
    hud.innerHTML = `<strong>${escape(run.tank.blueprint.name)}</strong> · 生命 <b>${health}</b>/${Math.round(state.maxHealth)} · 装填 ${Math.round(reload * 100)}% · 敌坦 ${state.enemies}/${state.totalEnemies} · 基地 ${Math.max(0, Math.round(state.baseHealth))}/${Math.round(state.baseMax)}`;
  }
  function startCombat() {
    if (!run || run.status !== 'ready' || !runtime || runtime.disposed) return false;
    run = transitionRun(run, { type: 'start' });
    const scene = showLevelScene({ combatMode: true });
    if (!scene) return false;
    runtime.cancelCameraTween?.();
    combat = createCombat({
      runtime, run, scene,
      onEvent: handleCombatEvent,
      onHud: snapshot => { combatHud = snapshot; if (tab === 'mission') renderCombatHud(); }
    });
    render();
    // A3: first battle only. `?noguide=1` skips it, the same escape hatch as the workshop guide.
    if (!combatGuideDone() && !location.search.includes('noguide')) showCombatGuide(0);
    notify('战斗开始：移动鼠标瞄准，左键开火；W/S 驾驶、A/D 转车体，Q/E 缩放视距，V 切镜头（跟炮口 / 跟车体）。');
    return true;
  }
  function endCombat() {
    // Keep the tank where the battle ended before the live simulation is torn down, so
    // the rebuilt static scene and the camera stay in the same place.
    const player = combat?.state?.player;
    const pose = player ? { x: player.position.x, z: player.position.z, yaw: player.yaw, turretYaw: player.turretYaw, pitch: player.pitch } : null;
    combat?.stop(); combat = null; combatHud = null;
    if (!run) return;
    playerPose = pose;
    showLevelScene({ reset: false });
    // Settle the free camera on the tank after the chase camera lets go, so orbiting
    // afterwards pivots around something the player recognises.
    focusCamera('player', { duration: .8 });
    render();
  }
  // Single entry point for every rule event, so manual dev buttons and the simulation
  // cannot disagree about when a level ends.
  function applyRunEvent(event) {
    if (!run || run.status !== 'running') return false;
    try { run = transitionRun(run, event); } catch (error) { notify(error.message, true); return false; }
    if (run.status === 'running') render();
    else {
      endCombat();
      if (run.status === 'victory') claimVictoryReward();
    }
    return true;
  }
  async function claimVictoryReward() {
    if (!run || run.status !== 'victory' || reward || rewardClaiming) return;
    rewardClaiming = true;
    try {
      reward = await app.claimReward({
        levelId: run.level.id,
        parts: run.level.reward?.parts ?? 0,
        unlockParts: run.level.reward?.unlockParts || []
      });
      await refresh();
      if (reward.claimed) {
        const unlocked = reward.unlocked.length ? ' · 解锁 ' + reward.unlocked.map(id => PARTS[id]?.name || id).join('、') : '';
        notify(`胜利结算：+${reward.parts} 零件${unlocked}。`);
      } else notify('胜利结算：本关奖励已发放过。');
      render();
    } catch (error) {
      notify(`奖励发放失败：${error.message}`, true);
    } finally {
      rewardClaiming = false;
    }
  }
  function handleCombatEvent(event) {
    if (event.type === 'combat-end') {
      // The rule events arrive first and may already have torn the battle down.
      if (combat && run && run.status !== 'running') endCombat();
      return;
    }
    applyRunEvent(event);
  }
  // Read-only battle snapshot for the browser probes and manual debugging.
  function publishBattleState() {
    if (!window.__steel3d) return;
    window.__steel3d.battle = () => {
      if (!combat) return null;
      const sim = combat.state;
      return {
        active: sim.active, outcome: sim.outcome,
        paused: combat?.paused?.() ?? false,
        elapsed: Number(sim.elapsed.toFixed(2)),
        health: Math.round(sim.player.health), maxHealth: sim.player.maxHealth,
        parts: Object.fromEntries(['hull', 'tracks', 'turret', 'weapon'].map(section => {
          const state = sim.partState(sim.player, section);
          return [section, { health: Math.round(state?.health ?? 0), maxHealth: Math.round(state?.maxHealth ?? 0), broken: Boolean(state?.broken) }];
        })),
        position: [Number(sim.player.position.x.toFixed(2)), Number(sim.player.position.z.toFixed(2))],
        speed: Number(sim.player.speed.toFixed(2)),
        yaw: Number(sim.player.yaw.toFixed(3)),
        turretYaw: Number(sim.player.turretYaw.toFixed(3)),
        aim: [Number(sim.playerAim.x.toFixed(2)), Number(sim.playerAim.z.toFixed(2))],
        pitch: Number(sim.player.pitch.toFixed(3)),
        elevation: Number(sim.player.pitch.toFixed(3)),
        aimYaw: Number(sim.player.aimYaw.toFixed(3)),
        aimDistance: Number(sim.player.aimDistance.toFixed(1)),
        aimHeight: Number(sim.player.aimHeight.toFixed(2)),
        range: Number(sim.rangeNow().toFixed(1)),
        enemies: sim.aliveEnemies, total: sim.totalEnemies,
        enemyHealth: sim.enemies.map(enemy => Math.round(enemy.health)),
        enemyDistance: sim.enemies.map(enemy => Math.round(Math.hypot(enemy.position.x - sim.player.position.x, enemy.position.z - sim.player.position.z))),
        enemyPosition: sim.enemies.map(enemy => [Number(enemy.position.x.toFixed(1)), Number(enemy.position.z.toFixed(1))]),
        base: Math.round(sim.base.health), projectiles: sim.projectiles.length,
        shots: sim.shots, hits: sim.hits,
        locked: combat?.locked?.() ?? null, status: run?.status || null,
        // Read-only: the shell's predicted impact, so the HUD probes can assert what the
        // gun-solution ring is supposed to be showing.
        preview: sim.preview ? { x: Number(sim.preview.x.toFixed(1)), y: Number(sim.preview.y.toFixed(1)), z: Number(sim.preview.z.toFixed(1)), kind: sim.preview.kind } : null
      };
    };
    // Normalised screen position of an enemy, so probes can aim at what the player sees.
    window.__steel3d.enemyScreen = index => {
      if (!runtime || runtime.disposed || !levelScene?.units) return null;
      const enemy = run?.level.enemies?.[index];
      const object = enemy ? levelScene.units.enemies.get(enemy.id) : null;
      if (!object || !object.visible) return null;
      const point = new THREE.Vector3(object.position.x, 1.4, object.position.z).project(runtime.camera);
      if (point.z > 1) return null;
      return { x: (point.x + 1) / 2, y: (1 - point.y) / 2, depth: Number(point.z.toFixed(3)) };
    };
    // Diagnostic only: time N fixed steps of the live simulation. The performance probe uses
    // it to separate "AI + collision" cost from "render" cost; it advances the battle, so it
    // is called at the end of a probe run, never by gameplay code.
    window.__steel3d.simCost = ticks => {
      if (!combat) return null;
      const sim = combat.state;
      const count = Math.max(1, Math.min(900, Math.round(Number(ticks) || 300)));
      const start = performance.now();
      for (let index = 0; index < count && sim.active; index++) sim.fixedUpdate(1 / 60, {});
      const ms = performance.now() - start;
      return { ticks: count, ms: Number(ms.toFixed(2)), perTickMs: Number((ms / count).toFixed(3)), active: sim.active };
    };
    // Diagnostic hook: headless Chrome never grants pointer lock, so a probe can force the
    // locked camera/aim branch on. Never wired to a real input.
    window.__steel3d.forceLock = value => combat?.forceLock?.(value) ?? null;
    // B2 read-only snapshot of the projection annotations for probes.
    window.__steel3d.annotations = () => {
      const overlay = document.querySelector('#annotations');
      if (!overlay) return null;
      const ellipse = document.querySelector('#annEllipse');
      const rect = ellipse && ellipse.style.display !== 'none' ? ellipse.getBoundingClientRect() : null;
      const label = document.querySelector('#annPartLabel');
      const lengthLabel = document.querySelector('#annLengthLabel');
      const widthLabel = document.querySelector('#annWidthLabel');
      return {
        visible: !overlay.hidden,
        pointerEvents: getComputedStyle(overlay).pointerEvents,
        ellipse: rect ? { x: Number(rect.left.toFixed(1)), y: Number(rect.top.toFixed(1)), width: Number(rect.width.toFixed(1)), height: Number(rect.height.toFixed(1)) } : null,
        part: label && !label.hidden ? label.textContent : '',
        dims: document.querySelector('#annDims')?.getAttribute('d') || '',
        length: lengthLabel && !lengthLabel.hidden ? lengthLabel.textContent : '',
        width: widthLabel && !widthLabel.hidden ? widthLabel.textContent : ''
      };
    };
  }

  // ---------------------------------------------------------------- report（验收单）
  // Hover preview ("shadow bar"): while the pointer rests on a part in the palette, the
  // dossier answers "what happens if I fit this?" — the value and a hatched extension on the
  // bar — instead of making the player install, read, and undo. Warzone 2100 does the same.
  const PREVIEW_SPECS = {
    alpha: { max: 60, digits: 1, label: '火力' },
    effectiveHealth: { max: 400, digits: 0, label: '有效生命' },
    maxRange: { max: 260, digits: 0, label: '射程' },
    speed: { max: 70, digits: 0, label: '极速' },
    turn: { max: 160, digits: 0, label: '转向' }
  };
  const PREVIEW_VALUES = {
    alpha: value => value.combat.alpha,
    effectiveHealth: value => value.combat.effectiveHealth,
    maxRange: value => value.combat.maxRange,
    speed: value => value.stats.moveSpeed * 3.6,
    turn: value => value.stats.turnSpeed * 180 / Math.PI
  };
  function previewParts(value, preview, key) {
    const spec = PREVIEW_SPECS[key];
    const read = PREVIEW_VALUES[key];
    if (!preview || !spec || !read) return null;
    const now = read(value), later = read(preview);
    if (!Number.isFinite(now) || !Number.isFinite(later) || Math.abs(later - now) < .05) return null;
    const diff = later - now, up = diff > 0;
    const nowPercent = Math.max(0, Math.min(100, now / spec.max * 100));
    const diffPercent = Math.min(100 - nowPercent, Math.abs(diff) / spec.max * 100);
    const start = up ? nowPercent : Math.max(0, nowPercent - diffPercent);
    return {
      arrow: `<i class="delta ${up ? 'up' : 'down'}">${up ? '▲ +' : '▼ −'}${Math.abs(diff).toFixed(spec.digits)}</i>`,
      bar: `<span class="shadow-bar"><u style="width:${nowPercent.toFixed(1)}%"></u><s class="${up ? '' : 'down'}" style="left:${start.toFixed(1)}%;width:${diffPercent.toFixed(1)}%"></s></span>`
    };
  }
  function previewSummary(value, preview) {
    if (!preview) return '';
    const parts = [];
    for (const [key, spec] of Object.entries(PREVIEW_SPECS)) {
      const now = PREVIEW_VALUES[key](value), later = PREVIEW_VALUES[key](preview);
      if (!Number.isFinite(now) || !Number.isFinite(later) || Math.abs(later - now) < .05) continue;
      const sign = later > now ? '+' : '−';
      parts.push(`${spec.label} ${now.toFixed(spec.digits)} → ${later.toFixed(spec.digits)}（${sign}${Math.abs(later - now).toFixed(spec.digits)}）`);
    }
    const name = hoverPart && PARTS[hoverPart] ? PARTS[hoverPart].name : '部件';
    return `<p class="preview-note">预览：装 <b>${escape(name)}</b> ${parts.length ? '· ' + parts.join(' / ') : '· 战斗数值不变'}</p>`;
  }
  // Hypothetical blueprint: the part at its suggested placement, evaluated with every part
  // unlocked, so a locked part still shows what it would be worth. Invalid placements (no
  // room, would overlap) simply produce no preview.
  function previewFor(partId) {
    const part = partId ? PARTS[partId] : null;
    if (!part) return null;
    if (uniqueRoles.has(part.role) && blueprint.parts.some(item => PARTS[item.partId].role === part.role)) return null;
    if (part.role === 'weapon' && blueprint.parts.filter(item => PARTS[item.partId].role === 'weapon').length >= BALANCE.maxWeapons) return null;
    let placement;
    try { placement = suggestPlacement(blueprint, partId, 'preview-part'); } catch { return null; }
    if (!placement) return null;
    const probe = {
      ...blueprint,
      parts: [...blueprint.parts, { id: 'preview-part', partId, parentId: placement.parentId, position: placement.position, yaw: placement.yaw }]
    };
    const value = evaluateTank(probe, Object.keys(PARTS));
    return value.valid ? value : null;
  }
  function setHover(partId) {
    const next = partId || null;
    if (hoverPart === next) return;
    hoverPart = next;
    hoverValue = previewFor(next);
    if (tab === 'workshop') renderReport(assessment(), blueprint, hoverValue);
  }
  const paletteCard = target => (target && typeof target.closest === 'function' ? target.closest('[data-action="addPart"]') : null);
  function onPaletteOver(event) {
    const card = paletteCard(event.target);
    if (!card || card.disabled) return;
    setHover(card.dataset.part || null);
  }
  function onPaletteOut(event) {
    const card = paletteCard(event.target);
    if (!card) return;
    const to = event.relatedTarget;
    // Moving between children of the same row, or straight onto another row, must not clear.
    if (to && (card.contains(to) || paletteCard(to) === card)) return;
    const next = paletteCard(to);
    setHover(next && !next.disabled ? next.dataset.part || null : null);
  }
  function renderReport(value = assessment(), source = blueprint, preview = null) {
    const manufacture = document.querySelector('[data-action="manufacture"]');
    if (manufacture) manufacture.disabled = !value.valid;
    if (!value.valid) {
      report.innerHTML = `<h2>需要调整</h2><p class="subtle">解决以下问题后才能制造；3D 中仍可点选和拖动。</p><ul class="issues">${value.errors.map(e => `<li>${escape(e)}</li>`).join('')}</ul>`;
      return;
    }
    const s = value.stats, m = value.metrics, c = value.combat;
    const size = m.size.map(v => v.toFixed(2));
    const linked = source.parts.filter(p => p.parentId || PARTS[p.partId]?.role === 'hull').length;
    // Combat first. The dossier answers "will it kill and will it survive", not "how heavy is
    // it": mass, footprint and stability still matter, but they live in the engineering detail
    // below instead of taking the top of the sheet.
    const rows = [
      ['火力输出', `<b>${c.alpha.toFixed(1)}<em>伤害/发</em> · ${c.dps.toFixed(1)}<em>DPS</em></b>`, 'alpha'],
      ['装填', `<b>${c.reload.toFixed(2)}<em>s</em></b>`],
      ['有效生命', `<b>${Math.round(c.effectiveHealth)}<em>HP</em></b>`, 'effectiveHealth'],
      ['击毁标准靶', `<b>${c.ttk.toFixed(1)}<em>s</em> · ${c.shotsToKill}<em>发</em></b>`],
      ['最大射程', `<b>${Math.round(c.maxRange)}<em>m</em></b>`, 'maxRange'],
      ['弹道', `<b>${c.direct ? '直射' : '抛射'}<em>${escape(c.kind)}</em></b>`],
      ['极速', `<b>${Math.round(s.moveSpeed * 3.6)}<em>km/h</em></b>`, 'speed'],
      ['转向', `<b>${Math.round(s.turnSpeed * 180 / Math.PI)}<em>车体°/s</em>${s.turretSpeed ? ` · ${Math.round(s.turretSpeed * 180 / Math.PI)}<em>炮塔°/s</em>` : ''}</b>`, 'turn']
    ];
    const detail = [
      ['结构校验', '<b class="ok">通过 ✓</b>'],
      ['连接完整性', `${linked} / ${source.parts.length}`],
      ['整车质量', `${m.mass} <small>t</small>`],
      ['最大外形', `${size[2]} × ${size[0]} <small>m</small>`],
      ['武器挂载', `${value.weapons.length} <small>/ ${BALANCE.maxWeapons}</small>`],
      ['稳定性', `${Math.round(m.stability * 100)} <small>%</small>`],
      ['类型适配', `${Math.round(m.typeFit * 100)} <small>%</small>`],
      ['防御评分', s.defense],
      ['对标准靶 DPS', c.dpsVsReference.toFixed(1)],
      ['子弹初速', `${s.launchSpeed} <small>m/s</small>`],
      ['爆炸半径', `${s.blastRadius} <small>m</small>`],
      ...(s.impactDelay ? [['命中延迟', `${s.impactDelay} <small>s</small>`]] : [])
    ];
    report.innerHTML = `<h2>战斗验收单 <em>GT-03-0117</em></h2>
      <span class="pill">结构通过 · 战斗评估</span>
      ${previewSummary(value, preview)}
      ${rows.map(([k, v, key]) => {
        const parts = previewParts(value, preview, key);
        const cell = parts
          ? `<span class="val-line">${v}${parts.arrow}</span>${parts.bar}`
          : v;
        return `<div class="vrow"><span>${k}</span><span class="val">${cell}</span></div>`;
      }).join('')}
      <p class="review">${escape(TYPES[source.type]?.name || '')} · ${m.hasTurret ? '炮塔独立瞄准' : '无炮塔 · 武器随车体'}，武器 ${value.weapons.length} 件。<br>对标准靶 ${c.dpsVsReference.toFixed(1)} DPS，可承受 ${Math.round(c.effectiveHealth)} 点原始伤害。</p>
      <div class="seal-wrap"><div class="seal">火力合格<small>三 车 间</small></div></div>
      <p class="doc-sign"><span>复核 <i></i></span><span>日期 ${new Date().getMonth() + 1}.${new Date().getDate()}</span></p>
      <details class="dev-tools"><summary>结构与工程数值</summary>
        <dl class="metrics">${detail.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        <p class="subtle">尺寸 ${size.join(' × ')} m</p>
        ${Object.values(value.explanation).map(v => `<p class="subtle">${escape(v)}</p>`).join('')}
        <p class="subtle">${escape(value.warnings.join(' '))}</p>
      </details>
      <svg width="0" height="0" aria-hidden="true"><defs><filter id="roughRing"><feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="2"/><feDisplacementMap in="SourceGraphic" scale="2"/></filter></defs></svg>`;
  }

  // ---------------------------------------------------------------- 平面布置图（手绘）
  function renderSketch(value = assessment()) {
    const host = document.querySelector('#sketch');
    if (!host) return;
    if (!value.valid || tab !== 'workshop') { host.innerHTML = ''; return; }
    const m = value.metrics;
    const width = Math.max(.1, m.size[0]), length = Math.max(.1, m.size[2]);
    const scale = Math.min(330 / length, 128 / width);
    const cx = 300, cy = 74;
    const L = length * scale, W = width * scale;
    const halfL = L / 2, halfW = W / 2;
    const trackW = Math.max(9, W * .2);
    const hullW = Math.max(12, W - trackW * 2 - 7);
    const turret = blueprint.parts.find(p => PARTS[p.partId]?.role === 'turret');
    const weapon = blueprint.parts.find(p => p.id === blueprint.primaryWeaponId) || blueprint.parts.find(p => PARTS[p.partId]?.role === 'weapon');
    const tSize = turret ? PARTS[turret.partId].size : null;
    const tx = turret ? cx + (turret.position[2] || 0) * scale : cx;
    const ty = turret ? cy + (turret.position[0] || 0) * scale : cy;
    const trx = tSize ? tSize[2] * scale / 2 : 0;
    const trY = tSize ? tSize[0] * scale / 2 : 0;
    const barrel = weapon ? (PARTS[weapon.partId].size[2] || 2) * scale * 1.8 : 0;
    const dimY = cy + halfW + 22, dimX = cx - halfL - 24;
    let teeth = '';
    for (let x = cx - halfL + 9; x < cx + halfL - 6; x += 19) {
      teeth += `M${x.toFixed(1)} ${(cy - halfW + 3).toFixed(1)} L ${x.toFixed(1)} ${(cy - halfW + trackW - 3).toFixed(1)} `;
      teeth += `M${x.toFixed(1)} ${(cy + halfW - trackW + 3).toFixed(1)} L ${x.toFixed(1)} ${(cy + halfW - 3).toFixed(1)} `;
    }
    host.innerHTML = `<svg viewBox="0 0 600 176">
      <defs><filter id="roughPlan" x="-12%" y="-12%" width="124%" height="124%">
        <feTurbulence type="fractalNoise" baseFrequency="0.012 0.02" numOctaves="2" seed="4"/>
        <feDisplacementMap in="SourceGraphic" scale="2.6"/>
      </filter></defs>
      <g filter="url(#roughPlan)" fill="none" stroke="#3a3226" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <rect x="${(cx - halfL).toFixed(1)}" y="${(cy - halfW).toFixed(1)}" width="${L.toFixed(1)}" height="${trackW.toFixed(1)}" rx="4"/>
        <rect x="${(cx - halfL).toFixed(1)}" y="${(cy + halfW - trackW).toFixed(1)}" width="${L.toFixed(1)}" height="${trackW.toFixed(1)}" rx="4"/>
        <rect x="${(cx - halfL * .94).toFixed(1)}" y="${(cy - hullW / 2).toFixed(1)}" width="${(L * .94).toFixed(1)}" height="${hullW.toFixed(1)}" rx="5"/>
        ${turret ? `<ellipse cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" rx="${trx.toFixed(1)}" ry="${trY.toFixed(1)}"/>` : ''}
        ${barrel ? `<path d="M${(tx + trx * .4).toFixed(1)} ${(ty - 1.6).toFixed(1)} L ${(tx + trx * .4 + barrel).toFixed(1)} ${(ty - 1.6).toFixed(1)} M ${(tx + trx * .4).toFixed(1)} ${(ty + 1.6).toFixed(1)} L ${(tx + trx * .4 + barrel).toFixed(1)} ${(ty + 1.6).toFixed(1)}"/>` : ''}
        <path d="${teeth}"/>
      </g>
      <g fill="none" stroke="#2f4f7a" stroke-width="1.1" stroke-linecap="round" opacity=".9">
        <path d="M${(cx - halfL).toFixed(1)} ${dimY} L ${(cx + halfL).toFixed(1)} ${dimY}"/>
        <path d="M${(cx - halfL).toFixed(1)} ${dimY - 5} L ${(cx - halfL).toFixed(1)} ${dimY + 5} M ${(cx + halfL).toFixed(1)} ${dimY - 5} L ${(cx + halfL).toFixed(1)} ${dimY + 5}"/>
        <path d="M${dimX} ${(cy - halfW).toFixed(1)} L ${dimX} ${(cy + halfW).toFixed(1)}"/>
        <path d="M${dimX - 5} ${(cy - halfW).toFixed(1)} L ${dimX + 5} ${(cy - halfW).toFixed(1)} M ${dimX - 5} ${(cy + halfW).toFixed(1)} L ${dimX + 5} ${(cy + halfW).toFixed(1)}"/>
      </g>
      <text x="${cx}" y="${dimY + 15}" text-anchor="middle" fill="#2f4f7a" font-family="KaiTi, serif" font-size="13">${length.toFixed(2)} m</text>
      <text x="${dimX - 7}" y="${cy}" text-anchor="middle" fill="#2f4f7a" font-family="KaiTi, serif" font-size="13" transform="rotate(-90 ${dimX - 7} ${cy})">${width.toFixed(2)} m</text>
      <text x="8" y="16" fill="#8a7c63" font-family="KaiTi, serif" font-size="12" letter-spacing="1">图 3-3　平面布置</text>
    </svg>`;
  }

  // ---------------------------------------------------------------- workshop
  function partCard(id, part) {
    const installed = blueprint.parts.some(item => item.partId === id);
    const locked = !profile.unlockedParts.includes(id);
    const unique = uniqueRoles.has(part.role);
    const weaponCount = blueprint.parts.filter(item => PARTS[item.partId].role === 'weapon').length;
    const weaponsFull = part.role === 'weapon' && weaponCount >= BALANCE.maxWeapons;
    const disabled = (unique && installed) || weaponsFull;
    const meta = `${roleLabels[part.role]} · ${part.mass} t${locked ? ` · 解锁 ${part.cost}` : ''}${weaponsFull ? ' · 武器已满' : ''}`;
    return `<button type="button" class="part-card ${unique && installed ? 'installed' : ''}" data-action="addPart" data-part="${id}" ${disabled ? 'disabled' : ''} title="${escape(part.name)}：${roleLabels[part.role]}${locked ? ` · 解锁 ${part.cost} 零件` : ''}">
      <span class="part-icon">${partIcon(part.role)}</span>
      <span class="part-name">${escape(part.name)}</span>
      <span class="part-meta">${meta}</span>
    </button>`;
  }

  function renderWorkshopPanel() {
    const item = blueprint.parts.find(p => p.id === selected);
    const all = Object.entries(PARTS).filter(([, p]) => p.types.includes(blueprint.type));
    // 已装的唯一部件不再列出；武器可多装，继续显示。
    const available = all.filter(([id, p]) => !(uniqueRoles.has(p.role) && blueprint.parts.some(part => part.partId === id)));
    const status = dirty ? '有未保存修改' : '草稿已保存';
    const value = assessment();
    const totalMass = blueprint.parts.reduce((sum, p) => sum + (PARTS[p.partId]?.mass || 0), 0);
    const title = document.querySelector('#docTitle');
    if (title) title.textContent = `${blueprint.name}　改装方案`;
    const sub = document.querySelector('#docSub');
    if (sub) sub.textContent = `${TYPES[blueprint.type].name} · 第 ${blueprint.revision || 1} 稿`;

    const rows = blueprint.parts.map((part, index) => {
      const def = PARTS[part.partId];
      const size = def.size.map(v => Number(v).toFixed(1)).join('×');
      return `<tr><td class="idx">${String(index + 1).padStart(2, '0')}</td>
        <td class="nm">${escape(def.name)}</td><td class="sp">${size}</td>
        <td class="wt">${def.mass} t</td>
        <td class="st${part.id === selected ? ' wait' : ''}">${part.id === selected ? '选中' : '已装'}</td></tr>`;
    }).join('');

    workspace.innerHTML = `<p class="subtle" id="draftState">${status} · ${blueprint.parts.length} 部件</p>
      <details class="ledger-fold">
        <summary>部件清单 · ${String(blueprint.parts.length).padStart(2, '0')} 件 / ${totalMass} t</summary>
        <table class="ledger">
          <thead><tr><th class="idx"></th><th>名 称</th><th>规 格</th><th class="wt">重量</th><th class="st">状态</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="total"><span>合计　${blueprint.parts.length} 件</span><span><b>${totalMass} t</b></span></div>
      </details>

      <h3>可装部件 <span class="subtle" style="font-family:'Ink Free',serif">零件：${profile.currency.parts}</span></h3>
      <div class="palette">${available.map(([id, p]) => partCard(id, p)).join('') || '<p class="subtle">该类型的部件都已装上。</p>'}</div>
      ${!profile.inspectionGrantClaimed ? `<div class="row">${button('grant', '领取 100 测试零件')}</div>` : '<p class="subtle">测试零件已领取 · 与旧模式钱包独立</p>'}

      <div class="selection-card">
        <div class="title"><strong>${item ? escape(PARTS[item.partId].name) : '未选中'}</strong><span class="pill">${item ? roleLabels[PARTS[item.partId].role] : '点击 3D 部件'}</span></div>
        ${item ? `
          ${PARTS[item.partId].role === 'weapon' ? `<div class="row">${button('primary', blueprint.primaryWeaponId === item.id ? '当前主武器' : '设为主武器', blueprint.primaryWeaponId === item.id ? 'disabled' : '')}</div>` : ''}
          <details class="dev-tools"><summary>精确调整（坐标 / 朝向 / 连接）</summary>
            <label class="field">选择部件<select id="selectedPart">${blueprint.parts.map(p => option(p.id, `${PARTS[p.partId].name} · ${p.id.slice(0, 8)}`, selected)).join('')}</select></label>
            <div class="coordinates">${['X', 'Y', 'Z'].map((axis, i) => `<label>${axis}<input type="number" step="0.1" min="-30" max="30" data-coordinate="${i}" value="${item.position[i]}"></label>`).join('')}</div>
            <div class="field"><span>朝向</span><div class="yaw-row"><input id="partYaw" type="range" min="-180" max="180" step="5" value="${Math.round(item.yaw * 180 / Math.PI)}"><output id="yawOutput">${Math.round(item.yaw * 180 / Math.PI)}°</output></div></div>
            <label class="field">连接到<select id="partParent">${option('', '无（车体根节点）', item.parentId || '')}${blueprint.parts.filter(p => p.id !== item.id).map(p => option(p.id, PARTS[p.partId].name + ' · ' + p.id.slice(0, 8), item.parentId)).join('')}</select></label>
          </details>
        ` : '<p class="subtle">在 3D 里点一个部件，或在上面目录里装一个。</p>'}
      </div>

      <details class="dev-tools"><summary>附页：蓝图 / 外观 / 草稿 / 模型仓库</summary>
        <label class="field">蓝图名称<input id="blueprintName" maxlength="60" value="${escape(blueprint.name)}"></label>
        <div class="row"><select id="tankType" aria-label="新建坦克类型">${Object.entries(TYPES).map(([id, t]) => option(id, t.name, blueprint.type)).join('')}</select>${button('new', '新建蓝图')}</div>
        <label class="field">成品外观模型（可选）<select id="boundModel">${option('', '使用部件结构预览', boundModel || '')}${assets.filter(a => a.category === 'player-tank').map(a => option(a.id, a.name, boundModel)).join('')}</select></label>
        <h3>已保存草稿</h3>${profile.blueprints.length ? `<div class="row"><select id="savedDraft" aria-label="已保存草稿">${profile.blueprints.map(b => option(b.id, `${b.name} · ${b.parts.length} 部件`, blueprint.id)).join('')}</select>${button('load', '载入')}</div>` : '<p class="subtle">尚无草稿，点击“保存草稿”保留当前搭建。</p>'}
        <div class="row">${button('openModels', '打开模型仓库')}</div>
      </details>`;

    const foot = document.querySelector('#docFoot');
    if (foot) foot.innerHTML = `<div class="mint-row">${button('save', '保存草稿')}${button('manufacture', '制造并入库', `class="primary" ${value.valid ? '' : 'disabled'}`)}</div>`;

    // Any structural re-render invalidates the hovered part row, so the preview starts clean.
    hoverPart = null; hoverValue = null;
    renderReport(value, blueprint, null);
    renderSketch(value);
    updateHud();
    updateDock();
    // B2: selection / blueprint / geometry may have changed — ask the overlay for a fresh projection.
    annotations?.refresh();
  }
  function updateDock() {
    if (!dock) return;
    dock.hidden = tab !== 'workshop';
    const ops = dock.closest('.ops');
    if (ops) ops.hidden = tab !== 'workshop';
    const undo = dock.querySelector('[data-action="undo"]'), redo = dock.querySelector('[data-action="redo"]');
    if (undo) undo.disabled = !history.length;
    if (redo) redo.disabled = !future.length;
    const snapButton = dock.querySelector('[data-action="snap"]');
    if (snapButton) {
      snapButton.textContent = snap ? `吸附 ${snap} m` : '自由移动';
      snapButton.classList.toggle('active', Boolean(snap));
    }
    // 摆位类按钮只在选中部件时出现，未选中时收起，减少噪音。
    dock.querySelectorAll('[data-action="rotateLeft"], [data-action="rotateRight"], [data-action="raise"], [data-action="lower"], [data-action="duplicate"], [data-action="remove"]').forEach(function (b) { b.hidden = !selected; });
  }
  function updateDraftState() {
    const status = document.querySelector('#draftState');
    if (status) status.textContent = `${dirty ? '有未保存修改' : '草稿已保存'} · ${blueprint.parts.length} 部件`;
    updateDock();
  }

  // ---------------------------------------------------------------- first-run guide
  const GUIDE_KEY = 'steel3d.guide.v1';
  const GUIDE_STEPS = [
    '点一下左侧的部件，它就会装到车上。',
    '在 3D 里拖动它：靠近别的部件时，它会自己吸到连接点上。',
    '数值合格后点「制造并入库」，然后就能开战。'
  ];
  let guideIndex = 0;
  function guideDone() { try { return localStorage.getItem(GUIDE_KEY) === 'done'; } catch { return true; } }
  function showGuide(step = 0) {
    const box = document.querySelector('#guide');
    if (!box) return;
    guideIndex = step;
    const label = document.querySelector('#guideStep'), text = document.querySelector('#guideText');
    if (label) label.textContent = `第 ${step + 1} 步 / 共 3 步`;
    if (text) text.textContent = GUIDE_STEPS[step];
    box.hidden = false;
  }
  function hideGuide(persist = true) {
    const box = document.querySelector('#guide');
    if (box) box.hidden = true;
    if (persist) { try { localStorage.setItem(GUIDE_KEY, 'done'); } catch { /* storage unavailable */ } }
  }

  // ---------------------------------------------------------------- first-battle guide (A3)
  // Same localStorage family as the workshop guide. Only the first battle shows it; finishing
  // or skipping writes "done" and later battles stay clean. The box sits below the objective
  // slip at the top of the viewport, outside the centre 50% where the crosshair lives.
  const COMBAT_GUIDE_KEY = 'steel3d.guide.combat.v1';
  const COMBAT_GUIDE_STEPS = [
    '瞄准与开火：移动鼠标，把准星对到目标上，按左键或空格开火。',
    '驾驶：W/S 前进后退，A/D 转动车体；Q/E 或滚轮调整视距。',
    'V 切换镜头（跟炮口 / 跟车体），F 呼叫炮火支援，M 静音。'
  ];
  let combatGuideIndex = 0;
  function combatGuideDone() { try { return localStorage.getItem(COMBAT_GUIDE_KEY) === 'done'; } catch { return true; } }
  function showCombatGuide(step = 0) {
    const box = document.querySelector('#combatGuide');
    if (!box) return;
    combatGuideIndex = step;
    const label = document.querySelector('#combatGuideStep'), text = document.querySelector('#combatGuideText');
    if (label) label.textContent = `第 ${step + 1} 步 / 共 ${COMBAT_GUIDE_STEPS.length} 步`;
    if (text) text.textContent = COMBAT_GUIDE_STEPS[step];
    const next = document.querySelector('#combatGuideNext');
    if (next) next.textContent = step >= COMBAT_GUIDE_STEPS.length - 1 ? '知道了' : '下一步';
    box.hidden = false;
  }
  function hideCombatGuide(persist = true) {
    const box = document.querySelector('#combatGuide');
    if (box) box.hidden = true;
    if (persist) { try { localStorage.setItem(COMBAT_GUIDE_KEY, 'done'); } catch { /* storage unavailable */ } }
  }

  // ---------------------------------------------------------------- models / garage
  function renderModels() {
    setDocTitle('模型仓库', '本机 GLB 资产');
    const visible = assets.filter(a => !modelFilter || a.category === modelFilter);
    const modelList = visible.map(a => `<article class="card"><strong>${escape(a.name)}</strong><small>${categories[a.category]} · ${(a.byteLength / 1024).toFixed(1)} KB</small><div class="row">${button('previewAsset', '预览', `data-id="${escape(a.id)}"`)}</div></article>`).join('')
      || `<div class="empty-state"><span class="empty-mark" aria-hidden="true">空</span><strong>${modelFilter ? '这个分类还没有模型' : '模型仓库还是空的'}</strong><p>选好分类，导入一个内嵌贴图的 GLB 就能在这里预览；不导入也可以直接回车间，用部件结构预览继续拼装。</p><div class="row">${button('backWorkshop', '← 返回车间')}</div></div>`;
    workspace.innerHTML = `<div class="row">${button('backWorkshop', '← 返回车间')}</div><p class="eyebrow">LOCAL ASSET LIBRARY</p><h1>模型仓库</h1><p class="subtle">内嵌贴图的 GLB，最大 64 MB。先预览，再分类入库；文件仅保存在本机。</p>
      <label class="field">导入分类<select id="modelCategory">${Object.entries(categories).map(([id, n]) => option(id, n, modelCategory)).join('')}</select></label>
      <label class="field">选择 GLB<input id="modelFile" type="file" accept=".glb"></label>
      <p id="pendingName" class="subtle">${pendingFile ? escape(pendingFile.name) : '尚未选择文件'}</p>
      <div class="row">${button('storeModel', '保存到模型仓库', `id="storeModel" class="primary" ${pendingFile ? '' : 'disabled'}`)}${button('clearModel', '恢复部件预览', 'id="clearModel"')}</div>
      <label class="field">浏览分类<select id="modelFilter">${option('', '全部分类', modelFilter)}${Object.entries(categories).map(([id, n]) => option(id, n, modelFilter)).join('')}</select></label>
      ${modelList}`;
    report.innerHTML = '<p class="eyebrow">ASSET WORKFLOW</p><h2>外观与能力</h2><p>模型提供外观，部件蓝图决定能力。</p><p class="subtle">玩家模型入库后，可在车间的“成品外观模型”中绑定。场地与敌方模型目前支持分类存储和预览，地图绑定将在后续接入。</p><p class="subtle">刷新后仓库仍会保留。不同浏览器或站点地址的存储独立。</p>';
  }
  function renderGarage() {
    setDocTitle('坦克仓库', '成品与出战');
    // B4（2026-12-18）：每辆成品是一只贴标签的纸档案袋；空态给一句行动指引 + 去车间制造。
    const bags = profile.tanks.map((t, index) => `<article class="tank-bag ${t.id === selectedTank ? 'active' : ''}">
        <span class="bag-tab">档案袋 · ${String(index + 1).padStart(2, '0')}</span>
        <strong class="bag-name">${escape(t.blueprint.name)}</strong>
        <small>${TYPES[t.blueprint.type].name} · ${t.blueprint.parts.length} 部件${t.modelId ? ' · 已绑定模型' : ''}</small>
        <div class="row">${button('inspectTank', '检验', `data-id="${escape(t.id)}"`)}${button('prepare', '准备出战', `class="primary" data-id="${escape(t.id)}"`)}${button('openLevelMap', '选择关卡', `data-id="${escape(t.id)}"`)}</div>
      </article>`).join('');
    const empty = `<div class="empty-state"><span class="empty-mark" aria-hidden="true">空</span><strong>档案柜还是空的</strong><p>先在车间通过评估，再点「制造并入库」；成品会装进这里的档案袋，然后就能选关卡出战。</p><div class="row">${button('backWorkshop', '去车间制造')}</div></div>`;
    workspace.innerHTML = `<p class="eyebrow">YOUR TANKS</p><h1>坦克仓库</h1><p class="subtle">成品保留制造时的蓝图；入场时重新评估。</p>${bags || empty}`;
    const tank = profile.tanks.find(t => t.id === selectedTank);
    if (tank) {
      renderReport(evaluateTank(tank.blueprint, profile.unlockedParts), tank.blueprint);
      const key = `garage:${tank.id}:${tank.modelId || 'blueprint'}`;
      if (sceneKind !== 'garage' || garageKey !== key) {
        garageKey = key;
        showTankScene(tank.blueprint, 'garage', { pickable: false, reset: true, hudValue: { value: evaluateTank(tank.blueprint, profile.unlockedParts), name: tank.blueprint.name, parts: tank.blueprint.parts.length } });
        if (tank.modelId) previewModelId(tank.modelId, false, { kind: 'garage' });
      }
    } else report.innerHTML = '<h2>检验成品</h2><p class="subtle">选择一辆坦克，查看其数值与外观。</p>';
  }

  // ---------------------------------------------------------------- paper level map (A1)
  // One node per LEVEL_ORDER entry, drawn as a paper operations sheet. Status is read from
  // the profile campaign: cleared = red "已通过" stamp, current = red ring + "当前关",
  // everything else is still selectable (no locks).
  function renderLevelMap() {
    const body = document.querySelector('#levelMapBody');
    if (!body) return;
    const nodes = buildLevelMap(LEVELS, LEVEL_ORDER, profile?.campaign);
    const tank = profile.tanks.find(t => t.id === levelMapTankId) || profile.tanks.find(t => t.id === selectedTank) || profile.tanks[0] || null;
    const hint = document.querySelector('#levelMapHint');
    if (hint) hint.textContent = tank
      ? `出战：${tank.blueprint.name} · 点节点直接准备`
      : '尚无成品坦克 · 先到车间制造一辆';
    const route = nodes.map((node, index) => `${index ? 'L' : 'M'}${node.x} ${node.y}`).join(' ');
    const nodeMarkup = nodes.map(node => {
      const level = LEVELS[node.id];
      const state = node.cleared ? ' · 已通过' : node.current ? ' · 当前关' : '';
      const classes = ['map-node', node.cleared ? 'cleared' : '', node.current ? 'current' : ''].filter(Boolean).join(' ');
      const stamp = node.cleared
        ? `<g class="map-stamp" transform="translate(${node.x + 54} ${node.y - 46}) rotate(-12)"><rect x="-34" y="-16" width="68" height="29" rx="3"/><text x="0" y="4" text-anchor="middle">已通过</text></g>`
        : '';
      const tag = node.current
        ? `<g class="map-current-tag" transform="translate(${node.x - 64} ${node.y - 52}) rotate(-4)"><rect x="-32" y="-13" width="64" height="24" rx="2"/><text x="0" y="4" text-anchor="middle">当前关</text></g>`
        : '';
      return `<g class="${classes}" data-action="chooseLevel" data-level="${escape(node.id)}" role="button" tabindex="0" aria-label="${escape(node.name + state)}，点击选择">
        <circle class="map-node-ring" cx="${node.x}" cy="${node.y}" r="36"/>
        <circle class="map-node-inner" cx="${node.x}" cy="${node.y}" r="26"/>
        <text class="map-node-index" x="${node.x}" y="${node.y + 7}" text-anchor="middle">${String(node.index + 1).padStart(2, '0')}</text>
        <text class="map-node-name" x="${node.x}" y="${node.y + 64}" text-anchor="middle">${escape(node.name)}</text>
        <text class="map-node-meta" x="${node.x}" y="${node.y + 84}" text-anchor="middle">${escape(levelTerrain(level))} · ${node.enemyCount} 敌坦</text>
        ${stamp}${tag}
      </g>`;
    }).join('');
    body.innerHTML = `<svg class="level-map-svg" viewBox="0 0 960 520" role="group" aria-label="作战地图：${nodes.map(node => escape(node.name)).join('、')}">
      <defs>
        <filter id="mapRough" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.018 0.03" numOctaves="2" seed="7"/>
          <feDisplacementMap in="SourceGraphic" scale="2.2"/>
        </filter>
        <pattern id="mapGrid" width="48" height="48" patternUnits="userSpaceOnUse">
          <path d="M48 0H0V48" fill="none" stroke="#9c8d72" stroke-width=".6" opacity=".38"/>
        </pattern>
      </defs>
      <rect x="0" y="0" width="960" height="520" fill="#efe5cd"/>
      <rect x="0" y="0" width="960" height="520" fill="url(#mapGrid)"/>
      <g fill="none" stroke="#9c8d72" stroke-width="1" opacity=".45" filter="url(#mapRough)">
        <path d="M-10 430 C 110 380, 230 470, 360 420 S 610 350, 780 430 S 950 390, 980 410"/>
        <path d="M-10 462 C 110 412, 230 502, 360 452 S 610 382, 780 462 S 950 422, 980 442"/>
        <path d="M30 100 C 170 150, 270 50, 420 92 S 640 160, 820 80"/>
        <path d="M50 130 C 190 180, 290 80, 440 122 S 660 190, 840 110"/>
      </g>
      <path d="M -10 150 C 150 190 190 260 330 285 S 560 250 690 310 S 880 390 980 360" fill="none" stroke="#2f4f7a" stroke-width="2" opacity=".32" stroke-dasharray="1 6" stroke-linecap="round"/>
      <g font-family="KaiTi, serif" fill="#756852">
        <text x="46" y="54" font-size="13" letter-spacing="4">作 战 地 图</text>
        <text x="46" y="74" font-size="10" letter-spacing="2">THEATER OF OPERATIONS · ${nodes.length} 个作战区</text>
        <text x="914" y="54" font-size="11" text-anchor="end" letter-spacing="2">北</text>
        <path d="M914 74 L914 104 M906 84 L914 72 L922 84" fill="none" stroke="#756852" stroke-width="1.2"/>
      </g>
      <g filter="url(#mapRough)">
        <path d="${route}" fill="none" stroke="#2b2620" stroke-width="2.2" stroke-dasharray="3 9" stroke-linecap="round"/>
      </g>
      ${nodeMarkup}
      <g class="map-legend" font-family="KaiTi, serif" font-size="12" fill="#4d4437">
        <text x="46" y="492">图例</text>
        <circle class="legend-cleared" cx="94" cy="488" r="7"/><text x="108" y="492">已通过</text>
        <circle class="legend-current" cx="176" cy="488" r="7"/><text x="190" y="492">当前关</text>
        <circle class="legend-open" cx="252" cy="488" r="7"/><text x="266" y="492">可选（未通关也可重打）</text>
      </g>
    </svg>`;
  }
  function openLevelMap(tankId = null) {
    if (tankId) selectedTank = tankId;
    levelMapTankId = tankId || null;
    levelMapVisible = true;
    renderLevelMap();
    const box = document.querySelector('#levelMap');
    if (box) box.hidden = false;
  }
  function closeLevelMap() {
    levelMapVisible = false;
    levelMapTankId = null;
    const box = document.querySelector('#levelMap');
    if (box) box.hidden = true;
  }

  // ---------------------------------------------------------------- mission
  function renderMission() {
    if (!run) {
      const level = campaignLevel();
      setDocTitle('出击准备', '尚未准备出战坦克');
      workspace.innerHTML = `<p class="eyebrow">STEEL JOURNEY</p><h1>出击准备</h1>
        <p class="subtle">还没有出战坦克。先在仓库里选一辆成品，再回来开战；也可以直接打开作战地图选关。</p>
        <div class="row">${button('goGarage', '选择坦克', 'class="primary brief-start"')}${button('openLevelMap', '选择关卡')}</div>`;
      report.innerHTML = `<p class="eyebrow">MISSION</p><h2>胜利条件</h2>
        <dl class="brief-facts"><div><dt>目标</dt><dd>${level.enemies.length} 辆敌坦 + 敌方基地</dd></div><div><dt>场地</dt><dd>${levelTerrain(level)}</dd></div></dl>`;
      return;
    }
    const labels = { ready: '准备就绪', running: '检验进行中', victory: '胜利条件达成', defeat: '失败条件达成' };
    const running = run.status === 'running';
    const inCombat = Boolean(combat?.state.active);
    const rewardParts = run.level.reward?.parts ?? 0;
    const rewardPaid = Boolean(reward?.claimed) || profile.campaign?.rewards?.[run.level.id] !== undefined;
    const done = run.status === 'victory';
    // 改装单只在「准备就绪」时出现：开打之后再改车会让人分不清是改装生效还是没生效。
    refitCache = run.status === 'ready' ? refitOptions(run.tank.blueprint, profile.unlockedParts) : [];
    const deltaCell = (value, unit = '') => {
      if (!value) return '<span class="refit-flat">—</span>';
      const sign = value > 0 ? '+' : '−';
      return `<span class="${value > 0 ? 'refit-up' : 'refit-down'}">${sign}${Math.abs(value).toFixed(1)}${unit}</span>`;
    };
    const refitRow = option => {
      const delta = option.delta || {};
      const needs = option.needs.length
        ? ` · 需解锁 ${option.needs.map(id => `${PARTS[id].name} ${PARTS[id].cost} 零件`).join('、')}`
        : '';
      return `<tr>
        <td class="nm">${option.label}<small>${escape(option.note)}${needs}</small></td>
        <td class="sp">${deltaCell(delta.attack)}</td>
        <td class="sp">${deltaCell(delta.defense)}</td>
        <td class="sp">${deltaCell(delta.moveSpeed)}</td>
        <td class="st">${button('refit', '换上', `data-id="${option.id}"`)}</td>
      </tr>`;
    };
    const refitBlock = run.status === 'ready' ? `<h3>改装单 <em>${run.tank.blueprint.parts.length} 件 / ${run.tank.assessment?.metrics?.mass ?? '—'} t</em></h3>
      <p class="subtle">换一件东西就是一次取舍：装甲换机动、火炮换射速。数值是换上之后的差。</p>
      <table class="ledger refit">
        <thead><tr><th class="nm">方 案</th><th class="sp">火力</th><th class="sp">防护</th><th class="sp">机动</th><th class="st"></th></tr></thead>
        <tbody>${refitCache.map(refitRow).join('') || '<tr><td class="nm" colspan="5">这辆车暂时没有可选方案：换一辆类型不同的车，或先在车间解锁部件。</td></tr>'}</tbody>
      </table>` : '';
    // 开发自检只在准备页出现一次，两栏共用同一段。
    const devTools = `<details class="dev-tools"><summary>规则自检（开发者）</summary>
        <p class="subtle">直接向状态机发送事件，不经过战斗模拟。</p>
        ${run.level.enemies.map((enemy, i) => `<article class="card"><strong>${enemyName(enemy, i)}</strong><small>${enemyRole(enemy)} · Z = ${enemy.position[2]} m · 触发 ${enemy.triggerZ} m</small><div class="row">${button('destroyEnemy', run.defeatedEnemies.includes(enemy.id) ? '已消灭' : '模拟消灭', `data-id="${enemy.id}" ${!running || run.defeatedEnemies.includes(enemy.id) ? 'disabled' : ''}`)}</div></article>`).join('')}
        <div class="row">${button('destroyBase', run.baseDestroyed ? '基地已摧毁' : '模拟摧毁基地', !running || run.baseDestroyed ? 'disabled' : '')}${button('destroyPlayer', '模拟玩家阵亡', !running ? 'disabled' : '')}</div>
      </details>`;
    setDocTitle(run.level.name, levelTerrain(run.level));
    // 一屏一个主行动：胜利后这一栏只剩「结算 + 下一关」。出击准备、操作说明、首通数字
    // 在结算页全是过期信息，收进右栏的结算单就够了。
    workspace.innerHTML = done
      ? `<p class="eyebrow">STEEL JOURNEY / 0${levelIndex(run.level)}</p><h1>胜利结算</h1>
      <div class="brief-meta"><span class="pill">${labels[run.status]}</span><span>出战 · ${escape(run.tank.blueprint.name)}</span></div>
      <div class="total"><span>关卡奖励</span><span><b>+${rewardParts} 零件</b> · ${rewardPaid ? '已发放' : '发放中'}</span></div>
      <div class="row">${run.level.nextLevelId ? button('next', '下一关', 'class="primary brief-start"') : button('next', '后续关卡待开发', 'disabled')}${button('resetTest', '重新准备')}${button('goGarage', '返回坦克仓库')}</div>
      ${devTools}`
      : `<p class="eyebrow">STEEL JOURNEY / 0${levelIndex(run.level)}</p><h1>出击准备</h1>
      <div class="brief-meta"><span class="pill">${labels[run.status]}</span><span>出战 · ${escape(run.tank.blueprint.name)}</span></div>
      <p class="subtle">${inCombat ? '鼠标瞄准，左键开火；W/S 驾驶，A/D 转车体，V 切镜头，C 回正炮塔。' : `${levelTerrain(run.level)}。点「开战」直接驾驶坦克。`}</p>
      ${refitBlock}
      ${run.status === 'ready' ? button('startTest', '开战', 'class="primary brief-start" id="startBattle"') : ''}
      <div class="row">${button('resetTest', '重新准备')}${button('goGarage', '返回坦克仓库')}</div>
      <dl class="brief-facts">
        <div><dt>目标</dt><dd>${run.level.enemies.length} 敌坦 + 基地</dd></div>
        <div><dt>首通</dt><dd>+${rewardParts} 零件</dd></div>
        ${Number.isFinite(run.level.timeLimit) ? `<div><dt>限时</dt><dd>${Math.floor(run.level.timeLimit / 60)}:${String(run.level.timeLimit % 60).padStart(2, '0')}</dd></div>` : ''}
      </dl>
      <details class="memo-fold"><summary>操作与规则</summary>
        <div class="memo">
          <p><b>W/S</b> 驾驶 · <b>A/D</b> 转车体 · 鼠标瞄准 · <b>左键/空格</b> 开火</p>
          <p><b>Q/E</b> 或滚轮缩放 · <b>C</b> 回正炮塔 · <b>V</b> 切换镜头（跟炮口 / 跟车体） · <b>F</b> 炮火支援 · <b>M</b> 静音</p>
          <p>炮弹是真抛体：准星指方向，地面圆环是落点。击毁敌坦掉维修箱；沙袋、木箱和残骸都能打烂。</p>
        </div>
      </details>
      ${devTools}`;
    report.innerHTML = `<p class="eyebrow">MISSION VALIDATION</p><h2>${labels[run.status]}</h2>
      <dl class="metrics"><div><dt>敌坦消灭</dt><dd>${run.defeatedEnemies.length} / ${run.level.enemies.length}</dd></div><div><dt>敌方基地</dt><dd>${run.baseDestroyed ? '已摧毁' : '存活'}</dd></div><div><dt>关卡奖励</dt><dd>${run.status === 'victory' ? `+${rewardParts} 零件${rewardPaid ? '（已发放）' : '（发放中）'}` : '胜利后发放'}</dd></div></dl>
      <h3>敌情</h3>
      <table class="ledger">
        <thead><tr><th class="idx"></th><th>目 标</th><th class="sp">Z 位</th><th class="st">状态</th></tr></thead>
        <tbody>${run.level.enemies.map((enemy, index) => {
          const down = run.defeatedEnemies.includes(enemy.id);
          return '<tr><td class="idx">' + String(index + 1).padStart(2, '0') + '</td>'
            + '<td class="nm">' + enemyName(enemy, index) + ' · ' + enemyRole(enemy) + '</td>'
            + '<td class="sp">' + enemy.position[2] + ' m</td>'
            + '<td class="st' + (down ? '' : ' wait') + '">' + (down ? '已毁' : '存活') + '</td></tr>';
        }).join('')}
        </tbody>
      </table>
      <div class="total"><span>敌方基地</span><span><b>${run.baseDestroyed ? '已摧毁' : '存活'}</b></span></div>
      <p class="subtle">${run.status === 'victory' ? '胜利条件均已满足。' : run.status === 'defeat' ? (run.defeatReason === 'timeout' ? '超过关卡限时，任务失败。' : '玩家阵亡，关卡失败。') : '按目标清单完成条件后胜利。'}</p>`;
    syncLevelScene();
  }
  function render() {
    if (disposed) return;
    // The battle gets the whole viewport: the archive side columns fold away and the HUD
    // takes over. It is the same page, just a different layout mode.
    const inBattle = Boolean(combat?.state.active);
    document.documentElement.classList.toggle('combat-mode', inBattle);
    // The mission tab names the level the campaign is actually on, not a fixed "第一关".
    const missionTab = document.querySelector('[data-tab="mission"]');
    if (missionTab) missionTab.textContent = run?.level?.name ? run.level.name.split(' · ')[0] : '关卡';
    const hint = document.querySelector('#controlHint');
    if (hint) hint.innerHTML = inBattle
      ? '移动鼠标瞄准 · 左键或空格开火 · W/S 驾驶 · A/D 转车体 · Q/E 或滚轮缩放 · C 回正 · V 镜头 · F 炮火支援 · M 静音'
      : '拖动旋转 · 右键平移 · 滚轮缩放';
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
    if (tab !== 'workshop') {
      const foot = document.querySelector('#docFoot'); if (foot) foot.innerHTML = '';
      const plan = document.querySelector('#sketch'); if (plan) plan.innerHTML = '';
      const guide = document.querySelector('#guide'); if (guide) guide.hidden = true;
    }
    const capsule = document.querySelector('#cameraCapsule');
    if (capsule) capsule.hidden = !(tab === 'mission' && run && !combat?.state.active);
    const crosshair = document.querySelector('#crosshair');
    if (crosshair) crosshair.hidden = !(tab === 'mission' && combat?.state.active);
    // The first-battle guide belongs to a live battle only; leaving combat parks it (without
    // writing "done" — an interrupted first battle should still teach next time).
    const combatGuide = document.querySelector('#combatGuide');
    if (combatGuide && !inBattle) combatGuide.hidden = true;
    if (tab === 'workshop') {
      renderWorkshopPanel();
      if (sceneKind !== 'workshop') showTankScene(blueprint, 'workshop', { reset: true });
      else { interaction?.setSelected(selected); interaction?.refresh(); updateHud(); }
    } else if (tab === 'models') renderModels();
    else if (tab === 'garage') renderGarage();
    else renderMission();
    runtime?.setKeyboardPan(tab === 'mission' && !combat?.state.active);
    interaction?.setEnabled(tab === 'workshop' && sceneKind === 'workshop');
    updateDock();
    // B2: entering/leaving the workshop or rebuilding the scene re-projects the annotations.
    annotations?.refresh();
  }

  // ---------------------------------------------------------------- history and saving
  const snapshot = () => JSON.stringify({ parts: blueprint.parts, primaryWeaponId: blueprint.primaryWeaponId, name: blueprint.name, type: blueprint.type });
  function pushHistory() {
    history.push(snapshot());
    if (history.length > 60) history.shift();
    future.length = 0;
    updateDock();
  }
  function restore(state) {
    const data = JSON.parse(state);
    blueprint = { ...blueprint, ...data };
    if (!blueprint.parts.some(item => item.id === selected)) selected = blueprint.parts[0]?.id || null;
    dirty = true;
    showTankScene(blueprint, 'workshop');
    renderWorkshopPanel();
    updateDraftState();
    scheduleSave();
  }
  function undo() { if (!history.length) return; future.push(snapshot()); restore(history.pop()); notify('已撤销上一步搭建。'); }
  function redo() { if (!future.length) return; history.push(snapshot()); restore(future.pop()); notify('已重做。'); }
  function scheduleSave() {
    dirty = true;
    updateDraftState();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { save(true).catch(error => notify(`自动保存失败：${error.message}`, true)); }, 900);
  }
  async function save(silent = false) {
    if (saving) { saveQueued = true; return; }
    saving = true;
    try {
      const copy = structuredClone(blueprint);
      if (profile.blueprints.some(item => item.id === copy.id)) copy.revision++;
      await app.saveDraft(copy);
      blueprint = copy;
      dirty = false;
      await refresh();
      updateDraftState();
      if (!silent) notify('草稿已保存，刷新后可重新载入。');
    } finally {
      saving = false;
      if (saveQueued) { saveQueued = false; scheduleSave(); }
    }
  }

  // ---------------------------------------------------------------- blueprint mutations
  function commit(messageText) {
    dirty = true;
    showTankScene(blueprint, 'workshop');
    renderWorkshopPanel();
    updateDraftState();
    scheduleSave();
    if (messageText) notify(messageText);
  }
  function addPart(partId) {
    const part = PARTS[partId];
    if (!part) return;
    if (uniqueRoles.has(part.role) && blueprint.parts.some(item => PARTS[item.partId].role === part.role)) {
      notify(`${part.name} 只能安装一个。`, true); return;
    }
    if (!profile.unlockedParts.includes(partId)) {
      const result = app.unlockPart(partId);
      return result.then(async () => { await refresh(); installPart(partId); }).catch(error => notify(error.message, true));
    }
    installPart(partId);
  }
  function installPart(partId) {
    const id = uid('part');
    const placement = suggestPlacement(blueprint, partId, id);
    pushHistory();
    blueprint.parts.push({ id, partId, parentId: placement.parentId, position: placement.position, yaw: placement.yaw });
    selected = id;
    commit(`已安装 ${PARTS[partId].name}，可在 3D 中拖动调整。`);
  }
  function removeSelected() {
    const item = blueprint.parts.find(p => p.id === selected);
    if (!item) return;
    if (PARTS[item.partId].role === 'hull') { notify('车体是根节点，不能移除。', true); return; }
    pushHistory();
    const parentId = item.parentId;
    blueprint.parts = blueprint.parts.filter(p => p.id !== selected);
    for (const child of blueprint.parts) if (child.parentId === item.id) child.parentId = parentId;
    if (blueprint.primaryWeaponId === item.id) {
      const weapon = blueprint.parts.find(p => PARTS[p.partId].role === 'weapon');
      blueprint.primaryWeaponId = weapon?.id || null;
    }
    selected = blueprint.parts[0]?.id || null;
    commit(`已移除 ${PARTS[item.partId].name}。`);
  }
  function duplicateSelected() {
    const item = blueprint.parts.find(p => p.id === selected);
    if (!item) return;
    const role = PARTS[item.partId].role;
    if (uniqueRoles.has(role)) { notify('车体、履带、引擎与炮塔不能复制。', true); return; }
    if (blueprint.parts.length >= BALANCE.maxParts) { notify('部件数量已达上限。', true); return; }
    const id = uid('part');
    const placement = suggestPlacement(blueprint, item.partId, id);
    pushHistory();
    blueprint.parts.push({ id, partId: item.partId, parentId: placement.parentId, position: placement.position, yaw: placement.yaw });
    selected = id;
    commit(`已复制 ${PARTS[item.partId].name}。`);
  }
  function rotateSelected(degrees) {
    const item = blueprint.parts.find(p => p.id === selected);
    if (!item) return;
    pushHistory();
    item.yaw = Math.round((item.yaw + degrees * Math.PI / 180) * 1000) / 1000;
    commit(`朝向已调整为 ${Math.round(item.yaw * 180 / Math.PI)}°。`);
  }
  function nudgeSelected(axis, amount) {
    const item = blueprint.parts.find(p => p.id === selected);
    if (!item) return;
    pushHistory();
    item.position[axis] = Math.max(-BALANCE.maxExtent, Math.min(BALANCE.maxExtent, Number((item.position[axis] + amount).toFixed(3))));
    commit();
  }
  function applyDrag(id, position, yaw) {
    const item = blueprint.parts.find(p => p.id === id);
    if (!item) return;
    const snapped = snapPlacement(blueprint, id, position, snap) || position;
    const result = moveCandidate(blueprint, id, snapped, { grid: null });
    if (!result) return;
    item.position = result.position;
    if (Number.isFinite(yaw)) item.yaw = yaw;
    if (result.parentId && result.parentId !== item.parentId) item.parentId = result.parentId;
    dirty = true;
    showTankScene(blueprint, 'workshop');
    renderWorkshopPanel();
    updateDraftState();
    scheduleSave();
    const attached = result.gap !== null && result.gap !== undefined ? ` · 已连接 ${PARTS[blueprint.parts.find(p => p.id === item.parentId)?.partId]?.name || ''}` : '';
    notify(`${PARTS[item.partId].name} 移动到 ${result.position.map(v => v.toFixed(2)).join(' / ')}${attached}`);
  }
  // Live placement feedback while dragging: where it would land and whether that is legal.
  // It runs the SAME pipeline as the drop (`snapPlacement` then `moveCandidate`), so the ghost
  // and the release cannot disagree. Before 2026-12-14 the preview skipped `snapPlacement`, and
  // the part visibly jumped up to 0.7 m the moment you let go — that was the whole "拖不准".
  function previewDrag(id, position, yaw) {
    const item = blueprint.parts.find(p => p.id === id);
    if (!item) return null;
    const snapped = snapPlacement(blueprint, id, position, snap) || position;
    const result = moveCandidate(blueprint, id, snapped, { grid: null });
    if (!result) return null;
    // Include the re-parented `parentId`: the drop writes it, so the preview must judge the
    // same blueprint or it reports "未连接" for a drop that would actually be legal.
    const probe = { ...blueprint, parts: blueprint.parts.map(part => part.id === id ? { ...part, position: result.position, yaw, parentId: result.parentId } : part) };
    const errors = validateBlueprint(probe, profile.unlockedParts);
    const status = errors.length === 0 ? 'ok' : errors.some(text => text.includes('重叠')) ? 'overlap' : 'invalid';
    return { position: result.position, parentId: result.parentId, status };
  }

  // ---------------------------------------------------------------- model preview
  async function previewModelId(id, notifyUser = true, options = {}) {
    const asset = await app.models.get(id);
    if (!asset) return false;
    const file = new File([asset.blob], `${asset.name}.glb`);
    await previewFile(file, options);
    if (notifyUser) notify(`正在预览：${asset.name}`);
    return true;
  }
  async function previewFile(file, { kind = 'model' } = {}) {
    const version = ++generation;
    const model = await loadLocalModel(file);
    if (disposed || version !== generation) { disposeObject(model); return; }
    if (runtime && !runtime.disposed) {
      runtime.setEnvironment('workshop');
      runtime.replaceContent(model);
      interaction?.setEnabled(false);
      interaction?.setRoot(null);
      runtime.resetCamera();
      sceneKind = kind; sceneKey = `${kind}:${file.name}:${version}`;
    } else disposeObject(model);
    caption.textContent = `模型预览 · ${file.name}`;
    hud.innerHTML = `<strong>${escape(file.name)}</strong> · 外观预览 · 能力仍由部件蓝图决定`;
  }

  // ---------------------------------------------------------------- actions
  // One preparation path for "resume", "next level" and "picked on the map": the only
  // difference is which levelId the caller passes. `prepare()` keeps its default
  // campaign-resume semantics; the map passes an explicit id.
  async function prepareTankLevel(tankId, levelId) {
    playerPose = null;
    reward = null; rewardClaiming = false;
    closeLevelMap();
    run = await app.prepareLevel(tankId, levelId);
    // The application writes campaign.currentLevelId; re-read so the map's "当前关" ring
    // and a later resume both see the level the player just chose.
    await refresh();
    tab = 'mission'; sceneKind = null; garageKey = ''; render();
    notify(`${run.level.name} 已准备。`);
  }
  const actions = {
    async new() {
      const type = document.querySelector('#tankType').value;
      if (dirty) await save(true);
      blueprint = createStarterBlueprint(type, uid('draft')); selected = 'weapon'; boundModel = null; history = []; future = [];
      dirty = true; sceneKind = null; garageKey = ''; render();
      notify('已新建蓝图，之前的修改已保存为草稿。');
    },
    async save() { await save(false); renderWorkshopPanel(); },
    async load() {
      const id = document.querySelector('#savedDraft').value;
      if (dirty) await save(true);
      blueprint = structuredClone(profile.blueprints.find(b => b.id === id));
      selected = blueprint.parts[0]?.id || null; dirty = false; boundModel = null; history = []; future = [];
      sceneKind = null; garageKey = ''; render();
      notify('已载入保存的蓝图。');
    },
    async grant() {
      await repo.updateProfile(p => { if (!p.inspectionGrantClaimed) { p.currency.parts += 100; p.inspectionGrantClaimed = true; } });
      await refresh(); render(); notify('已领取 100 测试零件，仅用于新模式原型检验。');
    },
    addPart(target) { return addPart(target.dataset.part); },
    remove() { removeSelected(); },
    duplicate() { duplicateSelected(); },
    rotateLeft() { rotateSelected(-15); },
    rotateRight() { rotateSelected(15); },
    raise() { nudgeSelected(1, snap || 0.1); },
    lower() { nudgeSelected(1, -(snap || 0.1)); },
    snap() {
      snap = snap === BALANCE.snapGrid ? 0.25 : snap === 0.25 ? 0 : BALANCE.snapGrid;
      updateDock(); notify(snap ? `吸附网格：${snap} 米` : '自由移动：不吸附网格，仍会自动连接最近部件。');
    },
    undo() { undo(); },
    redo() { redo(); },
    primary() { pushHistory(); blueprint.primaryWeaponId = selected; dirty = true; commit('已设为主武器。'); },
    async manufacture() {
      await save(true);
      // B3（2026-12-18）：验收单红章下压 120 ms + 纸面回弹；prefers-reduced-motion 直接跳过。
      if (!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        const seal = document.querySelector('#report .seal');
        const paper = document.querySelector('#report');
        if (seal) {
          seal.classList.remove('stamping'); paper?.classList.remove('rebound');
          void seal.offsetWidth;
          seal.classList.add('stamping'); paper?.classList.add('rebound');
          await new Promise(resolve => setTimeout(resolve, 150));
          seal.classList.remove('stamping'); paper?.classList.remove('rebound');
        }
      }
      const tank = await app.manufacture({ blueprintId: blueprint.id, tankId: uid('tank'), modelId: boundModel });
      await refresh(); tab = 'garage'; selectedTank = tank.id; sceneKind = null; render(); notify('坦克制造完成并已存入仓库，可以准备出战。');
    },
    async storeModel() {
      if (!pendingFile) throw new Error('请先选择 GLB');
      await app.models.save({ id: uid('model'), name: pendingFile.name.replace(/\.glb$/i, ''), category: modelCategory, blob: pendingFile });
      pendingFile = null; await refresh(); renderModels(); notify('模型已保存到本机仓库。');
    },
    clearModel() { pendingFile = null; renderModels(); showTankScene(blueprint, 'workshop', { reset: true }); notify('已恢复部件预览。'); },
    openModels() { tab = 'models'; sceneKind = null; render(); notify('模型仓库：选择 GLB 预览，再按分类保存到本机。'); },
    backWorkshop() { tab = 'workshop'; sceneKind = null; render(); notify('已返回车间。'); },
    async previewAsset(target) { await previewModelId(target.dataset.id); },
    inspectTank(target) { selectedTank = target.dataset.id; sceneKind = null; render(); },
    async prepare(target) {
      // Resume where the campaign stopped; an unknown id (a level removed since the save was
      // written) falls back to the first registered level instead of throwing at the player.
      const levelId = LEVELS[profile.campaign?.currentLevelId] ? profile.campaign.currentLevelId : FIRST_LEVEL.id;
      await prepareTankLevel(target.dataset.id, levelId);
    },
    openLevelMap(target) { openLevelMap(target.dataset.id || null); },
    closeLevelMap() { closeLevelMap(); },
    // A1: pick a node on the paper map. The garage button carries the tank id; opened from
    // the mission tab, fall back to the last inspected / manufactured tank, then to the first
    // finished tank. No tank at all -> send the player back to the garage with the reason.
    async chooseLevel(target) {
      const levelId = target.dataset.level;
      if (!LEVELS[levelId]) { notify('未知关卡。', true); return; }
      const tankId = levelMapTankId || selectedTank || profile.tanks[0]?.id || null;
      if (!tankId || !profile.tanks.some(tank => tank.id === tankId)) {
        closeLevelMap();
        tab = 'garage'; sceneKind = null; garageKey = ''; render();
        notify(`已选「${LEVELS[levelId].name}」：还没有可出战的成品坦克，先在车间制造并入库。`);
        return;
      }
      await prepareTankLevel(tankId, levelId);
    },
    // A2: pause / resume are combat-layer states, not run.status transitions. The pause
    // panel's other two buttons reuse resetTest / goGarage below.
    pauseCombat() { combat?.pause?.(); },
    resumeCombat() { combat?.resume?.(); },
    // Chain the campaign: the level's own `nextLevelId` decides where "下一关" goes, so a new
    // level is a data change (campaign.mjs) and never a UI change.
    async next() {
      if (!run?.level?.nextLevelId) return;
      combat?.stop(); combat = null; combatHud = null;
      await prepareTankLevel(run.tank.id, run.level.nextLevelId);
    },
    startTest() { playerPose = null; startCombat(); },
    // 换装：先解锁缺的部件（钱不够就当场说清楚，不要解锁一半），再写回成品车，最后重算关卡。
    async refit(target) {
      const option = refitCache.find(item => item.id === target.dataset.id);
      if (!option) { notify('这个方案已经过期，刷新一下。', true); return; }
      const cost = option.needs.reduce((sum, id) => sum + (PARTS[id]?.cost || 0), 0);
      if (cost > profile.currency.parts) { notify(`零件不足：需要 ${cost}，现有 ${profile.currency.parts}。`, true); return; }
      for (const partId of option.needs) await app.unlockPart(partId);
      await app.refitTank(run.tank.id, option.blueprint);
      await refresh();
      run = await app.prepareLevel(run.tank.id, run.level.id);
      render();
      notify(`改装完成：${option.label}${option.needs.length ? `（已解锁 ${option.needs.map(id => PARTS[id].name).join('、')}）` : ''}。`);
    },
    destroyEnemy(target) { applyRunEvent({ type: 'enemy-destroyed', id: target.dataset.id }); },
    destroyBase() { applyRunEvent({ type: 'base-destroyed' }); },
    destroyPlayer() { applyRunEvent({ type: 'player-destroyed' }); },
    async resetTest() {
      combat?.stop(); combat = null; combatHud = null;
      reward = null; rewardClaiming = false;
      playerPose = null;
      run = await app.prepareLevel(run.tank.id, run.level.id);
      await refresh();
      render();
      notify(`${run.level.name} 已重新准备。`);
    },
    // Leaving mid-battle discards the run: `run = null` keeps the mission tab from showing
    // a stale "检验进行中" page and makes the next entry a brand-new ready run. Pause is not
    // a win/lose event, so run.status is never touched here (there is no run afterwards).
    goGarage() {
      combat?.stop(); combat = null; combatHud = null;
      run = null; playerPose = null; reward = null; rewardClaiming = false;
      closeLevelMap();
      tab = 'garage'; sceneKind = null; garageKey = '';
      render();
      notify('已返回坦克仓库。');
    },
    camPlayer() { if (combat?.state.active) return notify('战斗中镜头跟随车体。'); focusCamera('player'); },
    camOverview() { if (combat?.state.active) return notify('战斗中镜头跟随车体。'); focusCamera('overview', { duration: 1 }); },
    camBase() { if (combat?.state.active) return notify('战斗中镜头跟随车体。'); focusCamera('base'); },
    camEnemy() { if (combat?.state.active) return notify('战斗中镜头跟随车体。'); focusEnemy(); },
    camEnemyId(target) { if (combat?.state.active) return; focusCamera(target.dataset.id); }
  };
  const setCameraPressed = name => {
    for (const buttonElement of cameraTools) {
      if (['orbit', 'auto'].includes(buttonElement.dataset.camera)) buttonElement.setAttribute('aria-pressed', String(buttonElement.dataset.camera === name));
    }
  };
  const cameraActions = {
    orbit() { runtime?.setAutoRotate(false); setCameraPressed('orbit'); notify('自由视角：左键拖动旋转，右键平移，滚轮缩放；关卡内可用 W/A/S/D 平移。'); },
    auto() { runtime?.setAutoRotate(true); setCameraPressed('auto'); notify('自动环绕：镜头会缓慢绕当前目标旋转，再次点击“自由视角”停止。'); },
    player() { if (!focusCamera('player')) notify('准备关卡后可用。'); },
    overview() { if (!focusCamera('overview', { duration: 1 })) notify('准备关卡后可用。'); },
    base() { if (!focusCamera('base')) notify('准备关卡后可用。'); },
    enemy() { focusEnemy(); }
  };

  // ---------------------------------------------------------------- input plumbing
  function lock(value) {
    busy = value;
    for (const container of [workspace, document.querySelector('.mode-tabs')]) container.inert = value;
    workspace.setAttribute('aria-busy', String(value));
  }
  async function safely(task) {
    if (busy || disposed) return;
    lock(true);
    try { await task(); } catch (error) { notify(error.message, true); }
    finally { lock(false); }
  }
  const onClick = event => {
    // Buttons everywhere, plus the SVG level-map nodes (A1), which are <g data-action>.
    const target = event.target.closest?.('button, [data-action]');
    if (!target || target.disabled) return;
    if (target.id === 'combatGuideNext') { if (combatGuideIndex >= COMBAT_GUIDE_STEPS.length - 1) hideCombatGuide(); else showCombatGuide(combatGuideIndex + 1); return; }
    if (target.id === 'combatGuideSkip') { hideCombatGuide(); return; }
    if (target.id === 'guideNext') { if (guideIndex >= GUIDE_STEPS.length - 1) hideGuide(); else showGuide(guideIndex + 1); return; }
    if (target.id === 'guideSkip') { hideGuide(); return; }
    if (target.dataset.camera) {
      const action = cameraActions[target.dataset.camera];
      if (action) safely(() => action());
      return;
    }
    if (target.dataset.tab) {
      safely(async () => {
        generation++; tab = target.dataset.tab; sceneKind = tab === 'workshop' ? sceneKind : null; render();
        notify({ workshop: '点选 3D 部件，拖动摆位；松开后自动吸附并重新连接。', models: '选择 GLB 预览，再按分类保存到本机仓库。', garage: '选择成品查看评估，或准备出战、选择关卡。', mission: '拖动旋转视角，可对准玩家、敌坦或基地；手动事件只检验胜负规则。' }[tab]);
      });
      return;
    }
    if (target.dataset.action && actions[target.dataset.action]) safely(() => actions[target.dataset.action](target));
  };
  const onChange = event => safely(async () => {
    const input = event.target;
    if (input.id === 'modelFile') {
      const file = input.files[0]; if (!file) return;
      pendingFile = null;
      try { await previewFile(file); pendingFile = file; notify('已加载模型，确认分类后保存入库。'); }
      catch (error) { notify(`导入失败：${error.message}`, true); }
      finally { renderModels(); }
      return;
    }
    if (input.id === 'modelCategory') { modelCategory = input.value; return; }
    if (input.id === 'modelFilter') { modelFilter = input.value; renderModels(); return; }
    if (input.id === 'boundModel') { boundModel = input.value || null; return; }
    if (input.id === 'selectedPart') { selected = input.value; interaction?.setSelected(selected); renderWorkshopPanel(); return; }
    if (input.id === 'blueprintName') { blueprint.name = input.value; dirty = true; updateHud(); updateDraftState(); scheduleSave(); return; }
    const item = blueprint.parts.find(p => p.id === selected); if (!item) return;
    if (input.dataset.coordinate !== undefined) {
      const value = input.valueAsNumber;
      if (!Number.isFinite(value) || Math.abs(value) > BALANCE.maxExtent) { renderWorkshopPanel(); throw new Error('请输入有效坐标（-30～30）'); }
      pushHistory();
      item.position[Number(input.dataset.coordinate)] = value;
      dirty = true; showTankScene(blueprint, 'workshop'); renderReport(); updateHud(); updateDraftState(); scheduleSave();
    }
    if (input.id === 'partYaw') {
      pushHistory();
      item.yaw = Number(input.value) * Math.PI / 180;
      const output = document.querySelector('#yawOutput');
      if (output) output.textContent = `${input.value}°`;
      dirty = true; showTankScene(blueprint, 'workshop'); renderReport(); updateDraftState(); scheduleSave();
    }
    if (input.id === 'partParent') { pushHistory(); item.parentId = input.value || null; dirty = true; commit('已修改连接关系。'); }
  });
  const onInput = event => {
    if (event.target.id === 'partYaw') {
      const output = document.querySelector('#yawOutput');
      if (output) output.textContent = `${event.target.value}°`;
      // Live rotation feedback without rebuilding the whole proxy.
      const group = interaction?.getPart(selected);
      if (group) { group.rotation.y = Number(event.target.value) * Math.PI / 180; interaction.refresh(); runtime?.invalidate(); annotations?.refresh(); }
    }
  };
  const onKeyDown = event => {
    if (disposed) return;
    // A1: the map modal is keyboard-operable too (Esc closes, Enter/Space picks the focused node).
    if (levelMapVisible && event.code === 'Escape') { event.preventDefault(); closeLevelMap(); return; }
    if (levelMapVisible && (event.code === 'Enter' || event.code === 'Space') && event.target?.matches?.('.map-node')) {
      event.preventDefault();
      safely(() => actions.chooseLevel(event.target));
      return;
    }
    if (tab !== 'workshop' || busy || isEditable(event.target)) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.code === 'KeyZ') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
    if (mod && event.code === 'KeyY') { event.preventDefault(); redo(); return; }
    if (mod && event.code === 'KeyD') { event.preventDefault(); duplicateSelected(); return; }
    if (event.code === 'Delete' || event.code === 'Backspace') { event.preventDefault(); removeSelected(); return; }
    if (event.code === 'KeyQ') { event.preventDefault(); rotateSelected(-15); return; }
    if (event.code === 'KeyE') { event.preventDefault(); rotateSelected(15); return; }
    if (event.code.startsWith('Arrow')) {
      event.preventDefault();
      const step = event.shiftKey ? 0.5 : (snap || 0.1);
      if (event.code === 'ArrowLeft') nudgeSelected(0, -step);
      if (event.code === 'ArrowRight') nudgeSelected(0, step);
      if (event.code === 'ArrowUp') nudgeSelected(2, step);
      if (event.code === 'ArrowDown') nudgeSelected(2, -step);
      return;
    }
    if (event.code === 'Escape') { selected = null; interaction?.setSelected(null); renderWorkshopPanel(); }
  };

  try {
    repo = await openRepository(); app = createApplication(repo); await refresh();
    document.querySelector('#storageStatus').textContent = '本机存档已连接';
    const dateBox = document.querySelector('#docDate');
    if (dateBox) { const now = new Date(); dateBox.textContent = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`; }
    if (runtime && !runtime.disposed) {
      interaction = createBuildInteraction({
        runtime,
        getGrid: () => snap,
        onSelect: id => { selected = id; interaction.setSelected(id); renderWorkshopPanel(); },
        onDragMove: () => { if (!dragSnapshot) { pushHistory(); dragSnapshot = true; } },
        onDragEnd: (id, position, yaw) => { dragSnapshot = false; applyDrag(id, position, yaw); },
        // B2: every drag frame moves the part, so the annotation AABB has to be re-projected.
        onPreview: (id, position, yaw) => { annotations?.refresh(); return previewDrag(id, position, yaw); },
        onHover: id => {
          const hint = document.querySelector('#controlHint');
          if (!hint) return;
          const item = id ? blueprint.parts.find(p => p.id === id) : null;
          hint.innerHTML = item
            ? `悬停：<strong>${escape(PARTS[item.partId].name)}</strong> · 拖动移动 · Shift+拖动调整高度<br>拖动中滚轮旋转 15°（Shift 5°） · Q/E 旋转 · Delete 删除 · Ctrl+Z 撤销`
            : '拖动旋转 · 右键平移 · 滚轮缩放<br>点击部件选中并拖动摆位';
        }
      });
      // B2（2026-12-18）：投影标注层。provider 只在帧钩子（相机移动 / invalidate）时被问一次；
      // 它只读当前蓝图、选中部件和 interaction 的部件组，不写任何状态。
      annotations = createAnnotations({ runtime, overlay: document.querySelector('#annotations') });
      annotations.setProvider(() => {
        if (disposed || tab !== 'workshop' || sceneKind !== 'workshop') return { visible: false };
        const value = assessment();
        if (!value.valid) return { visible: false };
        let bounds = null, name = null;
        const part = blueprint.parts.find(p => p.id === selected);
        const group = part ? interaction?.getPart(selected) : null;
        if (group) {
          group.updateWorldMatrix(true, true);
          const box = new THREE.Box3().setFromObject(group);
          if (!box.isEmpty()) bounds = box;
          name = PARTS[part.partId]?.name || null;
        }
        return { visible: true, size: value.metrics.size, selectedId: selected || '', name, bounds, revision: blueprint.revision || 0 };
      });
    }
    document.addEventListener('click', onClick);
    workspace.addEventListener('change', onChange);
    workspace.addEventListener('input', onInput);
    workspace.addEventListener('pointerover', onPaletteOver);
    workspace.addEventListener('pointerout', onPaletteOut);
    workspace.addEventListener('focusin', onPaletteOver);
    workspace.addEventListener('focusout', onPaletteOut);
    window.addEventListener('keydown', onKeyDown);
    render();
    publishBattleState();
    notify('从车间开始：安装部件 → 拖动摆位 → 查看评估 → 制造入库 → 准备开战。');
    if (tab === 'workshop' && !guideDone() && !location.search.includes('noguide')) showGuide(0);
  } catch (error) {
    repo?.close(); document.querySelector('#storageStatus').textContent = '存储不可用';
    workspace.innerHTML = '<h2>无法打开本机仓库</h2><p>请检查浏览器存储权限，或通过本地 HTTP 服务打开后刷新重试。</p>';
    notify(error.message, true);
  }
  return () => {
    disposed = true; generation++;
    clearTimeout(saveTimer);
    document.removeEventListener('click', onClick);
    workspace.removeEventListener('change', onChange);
    workspace.removeEventListener('input', onInput);
    workspace.removeEventListener('pointerover', onPaletteOver);
    workspace.removeEventListener('pointerout', onPaletteOut);
    workspace.removeEventListener('focusin', onPaletteOver);
    workspace.removeEventListener('focusout', onPaletteOut);
    window.removeEventListener('keydown', onKeyDown);
    clearLevelSystem();
    annotations?.dispose(); annotations = null;
    interaction?.dispose(); interaction = null;
    repo?.close();
  };
}
