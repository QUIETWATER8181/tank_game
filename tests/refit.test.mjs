import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication, MemoryRepository, createStarterBlueprint, evaluateTank, validateBlueprint, refitOptions, PARTS } from '../js/mode/index.mjs';

const ALL = Object.keys(PARTS);

test('the refit sheet offers a real trade for a starter tank: armour for mobility', () => {
  const blueprint = createStarterBlueprint('infantry');
  const options = refitOptions(blueprint, Object.keys(PARTS).filter(id => PARTS[id].cost === 0));
  const heavy = options.find(option => option.id === 'heavy');
  assert.ok(heavy, 'no armour option for the starter tank');
  assert.deepEqual(heavy.needs, ['armor'], 'the armour option must say what has to be unlocked first');
  assert.ok(heavy.delta.defense > 0, 'adding armour did not raise defence');
  assert.ok(heavy.delta.moveSpeed <= 0, 'adding armour did not cost mobility');
  assert.equal(options.some(option => option.id === 'light'), false, 'a tank without armour cannot be lightened');
  // 步坦只能装火炮，所以没有武器方案。
  assert.equal(options.some(option => option.id.startsWith('weapon-')), false);
});

test('every refit option is a blueprint that validates and evaluates on its own', () => {
  for (const type of ['infantry', 'heavy', 'assassin', 'artillery', 'exotic']) {
    const blueprint = createStarterBlueprint(type);
    for (const option of refitOptions(blueprint, ALL)) {
      assert.deepEqual(validateBlueprint(option.blueprint, ALL), [], `${type}/${option.id} does not validate`);
      assert.equal(evaluateTank(option.blueprint, ALL).valid, true, `${type}/${option.id} does not evaluate`);
      assert.ok(option.assessment && option.delta, `${type}/${option.id} has no numbers`);
    }
  }
});

test('a mounted armour plate can be taken back off, and the delta reverses', () => {
  const blueprint = createStarterBlueprint('infantry');
  const heavy = refitOptions(blueprint, ALL).find(option => option.id === 'heavy');
  const armoured = heavy.blueprint;
  assert.equal(armoured.parts.filter(part => part.partId === 'armor').length, 1);
  const light = refitOptions(armoured, ALL).find(option => option.id === 'light');
  assert.ok(light, 'an armoured tank offers no way back');
  assert.equal(light.blueprint.parts.some(part => part.partId === 'armor'), false);
  assert.ok(light.delta.defense < 0 && light.delta.moveSpeed > 0, 'removing armour must trade back the other way');
  // 一来一回回到原点：轻装的蓝图与原始蓝图部件一致。
  assert.deepEqual(light.blueprint.parts.map(part => part.partId), blueprint.parts.map(part => part.partId));
});

test('a weapon swap appears only when the type allows it and the gun is unlocked', () => {
  const assassin = createStarterBlueprint('assassin');
  const locked = refitOptions(assassin, ALL.filter(id => PARTS[id].cost === 0));
  const rapid = locked.find(option => option.id === 'weapon-rapid');
  assert.ok(rapid, 'the assassin cannot switch to the rapid cannon');
  assert.deepEqual(rapid.needs, ['rapid']);
  assert.ok(rapid.delta.attack !== 0 || rapid.delta.dps !== 0, 'a weapon swap must change the numbers');
  // 步兵不能装速射炮：类型不允许的方案不该出现。
  const infantry = refitOptions(createStarterBlueprint('infantry'), ALL);
  assert.equal(infantry.some(option => option.id === 'weapon-rapid'), false);
});

test('armour hardpoints run out instead of stacking forever', () => {
  let blueprint = createStarterBlueprint('infantry');
  let added = 0;
  for (let guard = 0; guard < 8; guard++) {
    const heavy = refitOptions(blueprint, ALL).find(option => option.id === 'heavy');
    if (!heavy) break;
    blueprint = heavy.blueprint;
    added++;
  }
  // 四个挂点：车头 / 右侧 / 左侧 / 车尾（`placementCandidates()` 的装甲分支），装满就没有方案了。
  assert.equal(added, 4, 'expected four armour hardpoints, added ' + added);
  assert.equal(blueprint.parts.filter(part => part.partId === 'armor').length, 4);
  assert.deepEqual(validateBlueprint(blueprint, ALL), []);
});

test('refitting writes the tank, recomputes its numbers, and rejects an illegal blueprint', async () => {
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint());
  await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  // 界面上的「解锁并换上」就是这两步：先解锁，再写回。零件不够时界面会先拦下。
  await app.claimReward({ levelId: 'test-level', parts: 100 });
  await app.unlockPart('armor');
  const before = (await app.profile()).tanks[0].assessment.stats.defense;
  const heavy = refitOptions((await app.profile()).tanks[0].blueprint, ALL).find(option => option.id === 'heavy');
  const tank = await app.refitTank('t', heavy.blueprint);
  assert.equal(tank.assessment.valid, true);
  assert.ok(tank.assessment.stats.defense > before, 'the refit did not reach the stored assessment');
  assert.equal((await app.profile()).tanks[0].blueprint.parts.some(part => part.partId === 'armor'), true);
  // 关卡准备用的是改装后的车。
  const run = await app.prepareFirstLevel('t');
  assert.ok(run.tank.assessment.stats.defense > before, 'the level did not pick up the refit');
  // 非法蓝图（部件重叠）必须被拒绝，不能悄悄写进去。
  const broken = structuredClone(heavy.blueprint);
  broken.parts.push({ ...broken.parts.find(part => part.id === 'refit-armor') });
  await assert.rejects(app.refitTank('t', broken), /改装未通过|无效/);
});
