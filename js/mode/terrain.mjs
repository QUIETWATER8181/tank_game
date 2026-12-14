// 地形高度（2026-12-14，第十二轮）：关卡数据里的「台地」。
//
// 只有一种形状——矩形台地 + 一侧的直线坡道——因为它够表达这一轮要的东西：站得高、看得远、
// 打得远，又不至于把平地上的弹道 / 视线 / AI 全部推翻。单位的高度永远等于脚下地面高度，
// 没有高度场、没有碰撞网格、没有寻路。
//
// 一条 `map.heights` 记录：
//   { id, kind: 'plateau', position: [x, z], size: [w, d], height, ramp: { side, length } }
// `side` 是坡道铺向哪一侧：'-z' 表示从台地的 -z 边往 -z 方向铺，坡顶在台地边、坡脚在外端。
const SIDES = new Set(['-z', '+z', '-x', '+x']);

export function terrainHeightAt(heights, x, z) {
  let best = 0;
  if (!Array.isArray(heights)) return best;
  for (const entry of heights) {
    const height = Number(entry?.height);
    if (!(height > 0) || !Array.isArray(entry.position) || !Array.isArray(entry.size)) continue;
    const [cx, cz] = entry.position, [w, d] = entry.size;
    const halfW = w / 2, halfD = d / 2;
    // 台地本体：矩形内一律是这个高度。
    if (Math.abs(x - cx) <= halfW && Math.abs(z - cz) <= halfD) {
      if (height > best) best = height;
      continue;
    }
    const ramp = entry.ramp;
    if (!ramp || !(ramp.length > 0) || !SIDES.has(ramp.side)) continue;
    const length = ramp.length;
    // 坡道：从台地这一侧的边向外铺 `length` 米，高度从 `height` 线性降到 0。
    if (ramp.side === '-z' || ramp.side === '+z') {
      if (Math.abs(x - cx) > halfW) continue;
      const sign = ramp.side === '-z' ? -1 : 1;
      const span = (z - (cz + sign * halfD)) * sign;
      if (span < 0 || span > length) continue;
      const value = height * (1 - span / length);
      if (value > best) best = value;
    } else {
      if (Math.abs(z - cz) > halfD) continue;
      const sign = ramp.side === '-x' ? -1 : 1;
      const span = (x - (cx + sign * halfW)) * sign;
      if (span < 0 || span > length) continue;
      const value = height * (1 - span / length);
      if (value > best) best = value;
    }
  }
  return best;
}

// 站在坡道上会不会被判定为「爬不上去」：坡度超过 35° 的台地直接不允许上（本轮的坡都是 ~20°）。
export const MAX_RAMP_SLOPE = Math.tan(35 * Math.PI / 180);
export function rampSlope(entry) {
  if (!entry?.ramp || !(entry.ramp.length > 0)) return 0;
  return (Number(entry.height) || 0) / entry.ramp.length;
}
