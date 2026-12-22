// 对比度自检（B7，2026-12-18）—— npm run check:contrast
//
// 读 css/tokens.css 的语义变量对，按 gohud 的四档输出合格 / 不合格：
//   正文 4.5 ｜ 大字与图标 3 ｜ 装饰边 2 ｜ 相邻表面 1.12
// 同时检查默认纸色、html[data-theme="night"]、html[data-theme="snow"] 三套主题。
// 只认 tokens.css 里的颜色变量；rgba  washes / 非颜色 token 跳过（它们不是文字/表面）。
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'css/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function parseBlock(selectorPattern) {
  const match = new RegExp(selectorPattern + '\\s*\\{([\\s\\S]*?)\\}').exec(css);
  if (!match) throw new Error('tokens.css 缺少块：' + selectorPattern);
  const map = {};
  for (const line of match[1].split(';')) {
    const m = /^\s*(--[a-z0-9-]+)\s*:\s*([\s\S]+?)\s*$/.exec(line);
    if (m) map[m[1]] = m[2];
  }
  return map;
}

const base = parseBlock(':root');
const themes = {
  '默认纸色': {},
  night: parseBlock('html\\[data-theme="night"\\]'),
  snow: parseBlock('html\\[data-theme="snow"\\]')
};

function resolveVars(theme, name, seen = new Set()) {
  if (seen.has(name)) throw new Error('token 循环引用：' + name);
  seen.add(name);
  const raw = Object.prototype.hasOwnProperty.call(theme, name) ? theme[name] : base[name];
  if (raw === undefined) return undefined;
  const varMatch = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(raw.trim());
  return varMatch ? resolveVars(theme, varMatch[1], seen) : raw.trim();
}

function parseColor(value) {
  if (!value) return null;
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (m) {
    const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  }
  m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/i.exec(value);
  if (m) {
    if (m[4] !== undefined && Number(m[4]) < 1) return null; // 透明 wash 不是表面色
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  return null;
}

function luminance(rgb) {
  const [r, g, b] = rgb.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  return .2126 * r + .7152 * g + .0722 * b;
}
function contrast(a, b) {
  const l1 = luminance(a), l2 = luminance(b);
  return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
}

const TEXT_SURFACES = ['surface-page', 'surface-panel', 'surface-sheet', 'surface-slip'];
const checks = [];
for (const fg of ['text-body', 'text-secondary', 'text-muted', 'accent-danger', 'accent-ok', 'accent-info', 'accent-warn']) {
  for (const bg of TEXT_SURFACES) checks.push({ fg, bg, min: 4.5, kind: '正文' });
}
for (const bg of ['surface-dark', 'surface-night']) checks.push({ fg: 'text-on-dark', bg, min: 4.5, kind: '深底正文' });
checks.push({ fg: 'text-on-note', bg: 'surface-note', min: 4.5, kind: '便签正文' });
checks.push({ fg: 'text-note-muted', bg: 'surface-note', min: 4.5, kind: '便签注释' });
for (const bg of ['surface-page', 'surface-slip']) checks.push({ fg: 'stamp-red', bg, min: 3, kind: '大字/印章' });
for (const bg of TEXT_SURFACES) checks.push({ fg: 'line-rule', bg, min: 2, kind: '装饰边' });
for (const bg of ['surface-panel', 'surface-sheet', 'surface-slip']) checks.push({ fg: 'surface-page', bg, min: 1.12, kind: '相邻表面' });
for (const bg of ['surface-dark', 'surface-night']) checks.push({ fg: 'surface-slip', bg, min: 1.12, kind: '相邻表面' });

let failures = 0, total = 0;
for (const [themeName, override] of Object.entries(themes)) {
  const theme = { ...base, ...override };
  console.log(`\n── ${themeName} ──`);
  for (const check of checks) {
    total += 1;
    const fg = parseColor(resolveVars(theme, '--' + check.fg));
    const bg = parseColor(resolveVars(theme, '--' + check.bg));
    if (!fg || !bg) { console.log(`  ?  ${check.kind} ${check.fg} / ${check.bg}：无法解析颜色`); continue; }
    const ratio = contrast(fg, bg);
    const ok = ratio >= check.min - 1e-9;
    if (!ok) failures += 1;
    console.log(`  ${ok ? '✓' : '✗'} ${check.kind.padEnd(6)} ${ratio.toFixed(2).padStart(5)} ≥ ${check.min.toFixed(2)}  ${check.fg} / ${check.bg}`);
  }
}
console.log(`\n对比度自检：${total - failures}/${total} 通过` + (failures ? `，${failures} 项不合格` : '，全部合格'));
process.exit(failures ? 1 : 0);
