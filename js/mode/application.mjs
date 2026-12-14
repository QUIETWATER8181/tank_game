import { PARTS, createStarterBlueprint, RULES_VERSION } from './catalog.mjs';
import { evaluateTank } from './evaluation.mjs';
import { ModelLibrary } from './models.mjs';
import { createRun, generateLevel, FIRST_LEVEL } from './campaign.mjs';

// Enemy templates are level data too: a level may only use a `templateId` listed here, and an
// unknown one throws instead of silently handing the enemy the player's stats (which is what
// `combat.mjs` does when a template is missing — a typo would look like a balance bug).
const ENEMY_TEMPLATES = {
  'basic-infantry': 'infantry',
  'base-guard': 'heavy',
  'river-skirmisher': 'assassin',
  'river-guard': 'heavy'
};

export function createApplication(repository) {
  const models = new ModelLibrary(repository);
  const prepareLevel = async (tankId, levelId = FIRST_LEVEL.id) => {
    const profile = await repository.readProfile();
    const tank = profile.tanks.find(item => item.id === tankId);
    if (!tank) throw new Error('坦克不存在');
    // Never trust a saved assessment: recompute before entering a run.
    const assessment = evaluateTank(tank.blueprint, profile.unlockedParts);
    if (!assessment.valid) throw new Error('坦克需要返回车间修正');
    const level = generateLevel(levelId);
    const templateIds = [...new Set(level.enemies.map(enemy => enemy.templateId))];
    level.enemyTemplates = Object.fromEntries(templateIds.map(id => {
      const type = ENEMY_TEMPLATES[id];
      if (!type) throw new Error(`未知敌坦模板：${id}`);
      const blueprint = createStarterBlueprint(type, id);
      return [id, { blueprint, assessment: evaluateTank(blueprint), modelId: null }];
    }));
    // Remember where the campaign is, so a refresh can resume instead of restarting level 01.
    if (profile.campaign?.currentLevelId !== levelId) {
      await repository.updateProfile(state => { state.campaign.currentLevelId = levelId; return levelId; });
    }
    return createRun({ ...tank, assessment, rulesVersion: RULES_VERSION }, level);
  };
  return {
    models,
    profile: () => repository.readProfile(),
    unlockPart: partId => repository.updateProfile(profile => {
      if (!Object.hasOwn(PARTS, partId)) throw new Error('未知部件');
      if (profile.unlockedParts.includes(partId)) return { unlocked: true, charged: 0 };
      const cost = PARTS[partId].cost;
      if (profile.currency.parts < cost) throw new Error('零件不足');
      profile.currency.parts -= cost; profile.unlockedParts.push(partId);
      return { unlocked: true, charged: cost };
    }),
    // Drafts may be structurally incomplete, but must be JSON-serializable.
    saveDraft: blueprint => repository.updateProfile(profile => {
      if (!blueprint || blueprint.schemaVersion !== 1 || typeof blueprint.id !== 'string' || !blueprint.id || !Number.isInteger(blueprint.revision) || blueprint.revision < 1) throw new Error('草稿标识或版本无效');
      const existing = profile.blueprints.find(item => item.id === blueprint.id);
      if (existing && blueprint.revision <= existing.revision) throw new Error('草稿版本冲突，请重新读取');
      const copy = JSON.parse(JSON.stringify(blueprint));
      profile.blueprints = profile.blueprints.filter(item => item.id !== copy.id); profile.blueprints.push(copy);
      return copy;
    }),
    evaluate: async blueprint => evaluateTank(blueprint, (await repository.readProfile()).unlockedParts),
    manufacture: async ({ blueprintId, tankId, modelId = null }) => {
      if (typeof tankId !== 'string' || !tankId) throw new Error('坦克 ID 无效');
      if (modelId !== null) {
        const model = await models.get(modelId);
        if (!model || model.category !== 'player-tank') throw new Error('需要仓库中的玩家坦克模型');
      }
      return repository.updateProfile(profile => {
        if (profile.tanks.some(tank => tank.id === tankId)) throw new Error('坦克 ID 已存在');
        const blueprint = profile.blueprints.find(item => item.id === blueprintId);
        const assessment = evaluateTank(blueprint, profile.unlockedParts);
        if (!assessment.valid) throw new Error(`制造失败：${assessment.errors.join('；')}`);
        const tank = { schemaVersion: 1, id: tankId, blueprint: structuredClone(blueprint), modelId, assessment };
        profile.tanks.push(tank); return tank;
      });
    },
    prepareLevel,
    // Kept as a compatibility wrapper: probes and tests call it to mean "level 01".
    prepareFirstLevel: tankId => prepareLevel(tankId, FIRST_LEVEL.id),
    // 改装（2026-12-14）：把一份改装后的蓝图写回成品车。评估当场重算，绝不信任传入的数值；
    // 关卡准备（`prepareLevel`）进来时还会再算一遍，所以改装结果不会漏到战斗里。
    refitTank: (tankId, blueprint) => repository.updateProfile(profile => {
      const tank = profile.tanks.find(item => item.id === tankId);
      if (!tank) throw new Error('坦克不存在');
      if (!blueprint || typeof blueprint !== 'object' || !Array.isArray(blueprint.parts)) throw new Error('改装蓝图无效');
      const next = JSON.parse(JSON.stringify({ ...blueprint, id: tank.blueprint.id }));
      const assessment = evaluateTank(next, profile.unlockedParts);
      if (!assessment.valid) throw new Error(`改装未通过：${assessment.errors.join('；')}`);
      tank.blueprint = next;
      tank.assessment = assessment;
      return tank;
    }),
    // Pay a cleared level once. The wallet, the unlock list and the "already paid" marker are
    // written by one reducer, i.e. one IndexedDB transaction: a crash can never leave the
    // parts in the wallet without the level marked as paid (or the other way round).
    claimReward: ({ levelId, parts = 0, unlockParts = [] } = {}) => repository.updateProfile(profile => {
      if (typeof levelId !== 'string' || !levelId) throw new Error('关卡 ID 无效');
      if (profile.campaign.rewards[levelId] !== undefined) return { claimed: false, duplicate: true, parts: 0, unlocked: [], total: profile.currency.parts };
      const reward = Math.max(0, Math.round(Number(parts) || 0));
      profile.currency.parts += reward;
      profile.campaign.rewards[levelId] = reward;
      if (!profile.campaign.cleared.includes(levelId)) profile.campaign.cleared.push(levelId);
      const unlocked = [];
      for (const partId of Array.isArray(unlockParts) ? unlockParts : []) {
        if (!Object.hasOwn(PARTS, partId) || profile.unlockedParts.includes(partId)) continue;
        profile.unlockedParts.push(partId);
        unlocked.push(partId);
      }
      return { claimed: true, duplicate: false, parts: reward, unlocked, total: profile.currency.parts };
    }),
    close: () => repository.close()
  };
}
