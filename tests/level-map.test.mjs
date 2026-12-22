import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLevelMap, LEVELS, LEVEL_ORDER } from '../js/mode/index.mjs';

test('the paper map has one selectable node per registered level, in LEVEL_ORDER', () => {
  const nodes = buildLevelMap(LEVELS, LEVEL_ORDER, { cleared: [], currentLevelId: null });
  assert.deepEqual(nodes.map(node => node.id), LEVEL_ORDER);
  assert.deepEqual(nodes.map(node => node.name), LEVEL_ORDER.map(id => LEVELS[id].name));
  assert.deepEqual(nodes.map(node => node.index), LEVEL_ORDER.map((_, index) => index));
  assert.ok(nodes.every(node => node.selectable === true), 'a level node must never be locked');
  assert.ok(nodes.every(node => node.enemyCount === LEVELS[node.id].enemies.length));
});

test('cleared and current states come from profile.campaign', () => {
  const nodes = buildLevelMap(LEVELS, LEVEL_ORDER, { cleared: ['steel-journey-01'], currentLevelId: 'steel-journey-02' });
  const first = nodes.find(node => node.id === 'steel-journey-01');
  const second = nodes.find(node => node.id === 'steel-journey-02');
  assert.equal(first.cleared, true);
  assert.equal(first.current, false);
  assert.equal(second.cleared, false);
  assert.equal(second.current, true);
  assert.equal(second.selectable, true, 'the current level must still be replayable');
});

test('a null or stale currentLevelId highlights the first registered level', () => {
  for (const currentLevelId of [null, undefined, 'removed-level']) {
    const nodes = buildLevelMap(LEVELS, LEVEL_ORDER, { cleared: [], currentLevelId });
    assert.equal(nodes.filter(node => node.current).length, 1);
    assert.equal(nodes[0].current, true);
  }
});

test('registering a third level adds a third node without touching the map code', () => {
  const levels = {
    ...LEVELS,
    'steel-journey-03': { id: 'steel-journey-03', name: '第三关 · 试验场', enemies: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }
  };
  const order = [...LEVEL_ORDER, 'steel-journey-03'];
  const nodes = buildLevelMap(levels, order, { cleared: [], currentLevelId: 'steel-journey-02' });
  assert.equal(nodes.length, 3);
  assert.equal(nodes[2].id, 'steel-journey-03');
  assert.equal(nodes[2].name, '第三关 · 试验场');
  assert.equal(nodes[2].enemyCount, 3);
  assert.equal(new Set(nodes.map(node => `${node.x},${node.y}`)).size, 3, 'third node overlaps an existing node');
});

test('unknown ids in LEVEL_ORDER are skipped rather than drawn as blank nodes', () => {
  const nodes = buildLevelMap(LEVELS, ['steel-journey-01', 'not-a-level', 'steel-journey-02'], { cleared: [], currentLevelId: 'steel-journey-01' });
  assert.deepEqual(nodes.map(node => node.id), ['steel-journey-01', 'steel-journey-02']);
  assert.equal(nodes[1].current, false);
});
