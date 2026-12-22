// Paper campaign-map model (A1, 2026-12-18).
//
// The view layer draws the nodes and the route; this module only answers "which levels
// exist, in what order, where does each node sit on the 960 x 520 sheet, and what is its
// status". Keeping that projection here makes "register a third level and the map grows a
// third node" an assertion a Node test can make without a browser.
//
// `levels` / `order` are the LEVELS registry and LEVEL_ORDER from campaign.mjs. Nothing
// here knows any level id, name or count: the first entry of `order` is only the fallback
// for a profile whose `currentLevelId` is null or names a level that no longer exists.
export function buildLevelMap(levels = {}, order = [], campaign = {}) {
  const ids = (Array.isArray(order) ? order : []).filter(id => id && levels && levels[id]);
  const cleared = new Set(Array.isArray(campaign?.cleared) ? campaign.cleared : []);
  const saved = campaign?.currentLevelId;
  const currentId = saved && levels && levels[saved] ? saved : (ids[0] || null);
  const count = ids.length;
  return ids.map((id, index) => {
    const level = levels[id];
    // Deterministic zig-zag along the sheet. Two levels sit low-left / high-right; a third
    // drops back down in between, so the route stays a readable campaign trail.
    const t = count > 1 ? index / (count - 1) : 0.5;
    const x = Math.round(170 + t * 620);
    const y = Math.round(270 + (count > 1 ? (index % 2 === 0 ? 70 : -70) : 0));
    return {
      id,
      index,
      name: String(level?.name || id),
      enemyCount: Array.isArray(level?.enemies) ? level.enemies.length : 0,
      // Every node stays selectable: replaying a cleared level is a feature, and an
      // uncleared level is never locked.
      selectable: true,
      cleared: cleared.has(id),
      current: id === currentId,
      x, y
    };
  });
}
