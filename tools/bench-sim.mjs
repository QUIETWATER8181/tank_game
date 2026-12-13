// CPU benchmark for the pure combat simulation (AI, collision, ballistics). It is a desktop
// proxy for the "AI / collision cost" line of the performance budget, not a device FPS.
//   node tools/bench-sim.mjs [ticks]
import { createApplication, MemoryRepository, createStarterBlueprint } from '../js/mode/index.mjs';
import { CombatSim } from '../js/three/combat.mjs';

const ticks = Math.max(600, Math.min(60000, Math.round(Number(process.argv[2]) || 6000)));
const app = createApplication(new MemoryRepository());
await app.saveDraft(createStarterBlueprint());
await app.manufacture({ blueprintId: 'starter', tankId: 't' });
const run = await app.prepareFirstLevel('t');
const sim = new CombatSim({ run, random: () => .5 });

// Keep the run alive for the whole sample: this measures the simulation, not the outcome.
sim.player.maxHealth = 1e9; sim.player.health = 1e9;
sim.base.maxHealth = 1e9; sim.base.health = 1e9;
for (const enemy of sim.enemies) { enemy.maxHealth = 1e9; enemy.health = 1e9; enemy.reload = 1; }

// Warm-up: let the enemies engage, the projectiles fly and the barrage fire once.
for (let index = 0; index < 600; index++) sim.fixedUpdate(1 / 60, { throttle: index < 300 ? 1 : 0, fire: index % 20 === 0 });
sim.callStrike();

const start = performance.now();
for (let index = 0; index < ticks; index++) {
  sim.fixedUpdate(1 / 60, {
    throttle: Math.sin(index / 180),
    steer: Math.sin(index / 240) * .4,
    fire: index % 30 === 0,
    pitchDelta: Math.sin(index / 120) * .002
  });
}
const elapsed = performance.now() - start;
const result = {
  ticks,
  totalMs: Number(elapsed.toFixed(1)),
  perTickMs: Number((elapsed / ticks).toFixed(4)),
  ticksPerSecond: Math.round(ticks / (elapsed / 1000)),
  projectiles: sim.projectiles.length,
  pendingImpacts: sim.pendingImpacts.length,
  enemies: sim.aliveEnemies,
  note: 'desktop Node CPU, pure CombatSim: AI + collision + ballistics; render is not included'
};
console.log(JSON.stringify(result, null, 2));
