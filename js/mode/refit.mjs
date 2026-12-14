import { PARTS } from './catalog.mjs';
import { evaluateTank, validateBlueprint } from './evaluation.mjs';
import { suggestPlacement } from './placement.mjs';

// 改装单（2026-12-14，第十一轮）：成品车在**关卡准备页**能做的取舍。
//
// 只动两件事——装甲板数量、主武器——因为它们正好构成火力 / 防护 / 机动的三角，而且用现有规则
// 就能表达：不新增部件类型、不改评估公式、不碰战斗层。每个方案是一份完整蓝图 + 一份与当前
// 数值的差（`delta`），界面只负责把差画出来。
//
// 数值一律按「部件已解锁」评估：方案本身就是给玩家看的「解锁之后值不值」，`needs` 里列出
// 还差哪些解锁，界面据此显示价格。真正换上时由 `application.refitTank()` 再验一遍。
const ARMOR = 'armor';
const WEAPON = 'weapon';
const SUMMARY_KEYS = ['attack', 'defense', 'maxHealth', 'moveSpeed', 'dps', 'mass'];

function summarize(assessment) {
  if (!assessment?.valid) return null;
  return {
    attack: assessment.stats.attack,
    defense: assessment.stats.defense,
    maxHealth: assessment.stats.maxHealth,
    moveSpeed: assessment.stats.moveSpeed,
    dps: assessment.combat.dps,
    mass: assessment.metrics.mass
  };
}
function deltaOf(base, next) {
  if (!base || !next) return null;
  return Object.fromEntries(SUMMARY_KEYS.map(key => [key, Math.round((next[key] - base[key]) * 100) / 100]));
}

export function refitOptions(blueprint, unlockedParts = Object.keys(PARTS)) {
  const all = Object.keys(PARTS);
  const base = summarize(evaluateTank(blueprint, all));
  const options = [];
  const consider = (id, label, note, parts, primaryWeaponId = blueprint.primaryWeaponId) => {
    const probe = { ...blueprint, parts, primaryWeaponId };
    // 结构必须成立（不管解锁）；解锁只影响「能不能立刻装上」，由 `needs` 表达。
    if (validateBlueprint(probe, all).length) return;
    const assessment = evaluateTank(probe, all);
    if (!assessment.valid) return;
    const needs = [...new Set(parts.filter(part => !unlockedParts.includes(part.partId)).map(part => part.partId))];
    options.push({ id, label, note, blueprint: probe, assessment, needs, delta: deltaOf(base, summarize(assessment)) });
  };

  // ① 装甲板：一块 6 t / +18 装甲，是最干净的「防护换机动」旋钮。可加可拆。
  const armor = blueprint.parts.filter(part => PARTS[part.partId].role === ARMOR);
  if (armor.length) {
    const last = armor[armor.length - 1];
    consider('light', '轻装', `拆掉一块${PARTS[last.partId].name}`, blueprint.parts.filter(part => part.id !== last.id));
  }
  // 每块装甲板都要有自己的 id：复用同一个 id 会让第二块被判成重复部件，于是「加装甲」永远
  // 只能做一次。四个挂点（车头 / 右侧 / 左侧 / 车尾，`placementCandidates()` 的装甲分支）
  // 装满之后 `suggestPlacement()` 给出的位置会重叠，方案自然消失——上限是几何决定的。
  const armorId = `refit-armor-${blueprint.parts.length}`;
  const placement = suggestPlacement(blueprint, ARMOR, armorId);
  consider('heavy', '重装', `加一块${PARTS[ARMOR].name}`,
    [...blueprint.parts, { id: armorId, partId: ARMOR, parentId: placement.parentId, position: placement.position, yaw: placement.yaw }]);

  // ② 主武器：只在类型允许、且不是当前这件时列出来。
  const mounted = blueprint.parts.find(part => part.id === blueprint.primaryWeaponId)
    || blueprint.parts.find(part => PARTS[part.partId].role === WEAPON);
  if (mounted) {
    for (const [partId, part] of Object.entries(PARTS)) {
      if (part.role !== WEAPON || partId === mounted.partId) continue;
      if (!part.types.includes(blueprint.type)) continue;
      consider(`weapon-${partId}`, part.name, `主武器换成${part.name}`,
        blueprint.parts.map(entry => entry.id === mounted.id ? { ...entry, partId } : entry));
    }
  }
  return options;
}
