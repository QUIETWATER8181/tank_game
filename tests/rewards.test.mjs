import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplication, MemoryRepository, createStarterBlueprint, transitionRun, newProfile, FIRST_LEVEL, PARTS } from '../js/mode/index.mjs';

async function victoryRun() {
  const app = createApplication(new MemoryRepository());
  await app.saveDraft(createStarterBlueprint());
  await app.manufacture({ blueprintId: 'starter', tankId: 't' });
  let run = await app.prepareFirstLevel('t');
  run = transitionRun(run, { type: 'start' });
  for (const enemy of run.level.enemies) run = transitionRun(run, { type: 'enemy-destroyed', id: enemy.id });
  run = transitionRun(run, { type: 'base-destroyed' });
  return { app, run };
}

test('the first level carries a real parts reward', () => {
  assert.ok(Number.isFinite(FIRST_LEVEL.reward.parts) && FIRST_LEVEL.reward.parts > 0, 'reward.parts is still 0');
  assert.ok(Array.isArray(FIRST_LEVEL.reward.unlockParts));
});

test('a victory pays reward.parts once and records the clear', async () => {
  const { app, run } = await victoryRun();
  assert.equal(run.status, 'victory');
  const before = (await app.profile()).currency.parts;
  const first = await app.claimReward({ levelId: run.level.id, parts: run.level.reward.parts, unlockParts: run.level.reward.unlockParts });
  assert.equal(first.claimed, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.parts, run.level.reward.parts);
  const paid = await app.profile();
  assert.equal(paid.currency.parts, before + run.level.reward.parts, 'the wallet did not receive the reward');
  assert.equal(paid.campaign.rewards[run.level.id], run.level.reward.parts, 'the reward marker was not written');
  assert.ok(paid.campaign.cleared.includes(run.level.id), 'the level was not recorded as cleared');

  const again = await app.claimReward({ levelId: run.level.id, parts: run.level.reward.parts });
  assert.equal(again.claimed, false);
  assert.equal(again.duplicate, true);
  assert.equal((await app.profile()).currency.parts, paid.currency.parts, 'replaying the level farmed the wallet');
});

test('a reward can unlock a part in the same transaction, and a bad level id is rejected', async () => {
  const app = createApplication(new MemoryRepository());
  assert.equal((await app.profile()).unlockedParts.includes('rapid'), false);
  const result = await app.claimReward({ levelId: 'test-level', parts: 5, unlockParts: ['rapid', 'not-a-part'] });
  assert.deepEqual(result.unlocked, ['rapid']);
  const profile = await app.profile();
  assert.ok(profile.unlockedParts.includes('rapid'));
  assert.equal(profile.currency.parts, 5);
  assert.equal(profile.campaign.rewards['test-level'], 5);
  await assert.rejects(app.claimReward({ parts: 10 }), /关卡 ID/);
  assert.equal(PARTS.rapid.cost, 40);
});

test('profiles written before the campaign block are migrated on read', async () => {
  const legacy = newProfile();
  delete legacy.campaign;
  const repo = new MemoryRepository(legacy);
  const profile = await repo.readProfile();
  assert.deepEqual(profile.campaign, { cleared: [], rewards: {}, currentLevelId: null });
});
