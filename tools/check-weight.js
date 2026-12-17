// 首屏重量预算：npm run check:weight
//
// 为什么要有这个脚本：仓库里的性能讨论一直是「绘制次数 / 帧时间」，
// 但玩家最先感受到的是**下载**——落地页要拉多少字节、3D 页要拉多少字节。
// 这些数字以前只散落在文档的散文里，改一个 preload 就可能翻倍而没人发现。
// 这里把「两个入口的首屏预算」写成可执行的断言，超了就非零退出。
//
// 口径（故意保守，只算「进页面就一定会下」的东西）：
// - HTML 里 <script src> / <link rel=stylesheet> / <link rel=preload as=image|audio>
// - js/css 按 gzip -9 计（GitHub Pages 会 gzip 文本；媒体不压）
// - 不算 JS 运行时才发起的请求（音乐、按需音效），那些由 docs/开发与验证.md 的口径单独记
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');

// 预算：gzip 字节 / 请求数 / 原始字节
// index.html 现在是 2 个请求（html 外只有 style.css + boot.js），2D 引擎与精灵图都改成按需加载。
// 这条预算卡的就是「别再把 preload 或脚本塞回首屏」。
const BUDGET = {
  'index.html': { gzip: 80 * 1024, requests: 5, raw: 320 * 1024 },
  'mode3d.html': { gzip: 290 * 1024, requests: 3, raw: 1000 * 1024 }
};
// 发布包（线上根目录）总大小：媒体是大头，超过这个数说明又有人把源图/视频塞进来了
const RELEASE_BUDGET = 16 * 1024 * 1024;

function gzipSize(buffer) {
  return zlib.gzipSync(buffer, { level: 9 }).length;
}

function analyze(htmlFile) {
  const html = fs.readFileSync(path.join(root, htmlFile), 'utf8');
  const tagRe = /<(script|link)\b([^>]*)>/g;
  const rows = [];
  let match;
  while ((match = tagRe.exec(html)) !== null) {
    const attrs = match[2];
    const urlMatch = /\bsrc\s*=\s*"([^"]+)"/.exec(attrs) || /\bhref\s*=\s*"([^"]+)"/.exec(attrs);
    if (!urlMatch) continue;
    const url = urlMatch[1].split('?')[0];
    if (/^(https?:|\/\/|data:)/.test(url)) continue;
    let kind = null;
    if (match[1] === 'script') kind = 'js';
    else if (/stylesheet/.test(attrs)) kind = 'css';
    else if (/as="image"/.test(attrs)) kind = 'image';
    else if (/as="audio"/.test(attrs)) kind = 'audio';
    if (!kind) continue;
    const file = path.join(root, url.split('/').join(path.sep));
    if (!fs.existsSync(file)) {
      rows.push({ url, kind, missing: true, raw: 0, gzip: 0 });
      continue;
    }
    const buffer = fs.readFileSync(file);
    const compressed = kind === 'js' || kind === 'css';
    rows.push({ url, kind, raw: buffer.length, gzip: compressed ? gzipSize(buffer) : buffer.length });
  }
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  return { htmlFile, rows, raw: sum('raw'), gzip: sum('gzip'), requests: rows.length };
}

let failed = false;
for (const htmlFile of Object.keys(BUDGET)) {
  const report = analyze(htmlFile);
  const budget = BUDGET[htmlFile];
  const kb = (bytes) => `${(bytes / 1024).toFixed(0)} KB`;
  const over = [];
  if (report.gzip > budget.gzip) over.push(`gzip ${kb(report.gzip)} > 预算 ${kb(budget.gzip)}`);
  if (report.requests > budget.requests) over.push(`${report.requests} 个请求 > 预算 ${budget.requests}`);
  if (report.raw > budget.raw) over.push(`原始 ${kb(report.raw)} > 预算 ${kb(budget.raw)}`);
  const missing = report.rows.filter((row) => row.missing);
  if (missing.length) over.push(`引用了不存在的文件：${missing.map((row) => row.url).join(', ')}`);

  const byKind = {};
  for (const row of report.rows) byKind[row.kind] = (byKind[row.kind] || 0) + row.gzip;
  const detail = Object.entries(byKind).map(([kind, bytes]) => `${kind} ${kb(bytes)}`).join(' · ');
  console.log(`${over.length ? '✗' : '✓'} ${htmlFile.padEnd(13)} ${String(report.requests).padStart(3)} 个请求 · ${kb(report.raw).padStart(8)} 原始 · ${kb(report.gzip).padStart(8)} gzip   (${detail})`);
  for (const line of over) console.log(`    超预算：${line}`);
  if (over.length) failed = true;

  // 单文件明细：只列超过 40 KB 的，方便一眼看到谁是大头
  const heavy = report.rows.filter((row) => row.raw > 40 * 1024).sort((a, b) => b.raw - a.raw);
  for (const row of heavy) console.log(`      ${kb(row.raw).padStart(7)}  ${row.kind.padEnd(5)} ${row.url}`);
}

const releaseDir = path.join(root, '发布包');
if (fs.existsSync(releaseDir)) {
  let total = 0;
  let count = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else { total += fs.statSync(full).size; count += 1; }
    }
  };
  walk(releaseDir);
  const over = total > RELEASE_BUDGET;
  console.log(`${over ? '✗' : '✓'} 发布包        ${count} 个文件 · ${(total / 1024 / 1024).toFixed(2)} MB（预算 ${(RELEASE_BUDGET / 1024 / 1024).toFixed(0)} MB）`);
  if (over) failed = true;
}

if (failed) {
  console.log('\n首屏预算超了。先看上面的单文件明细：多半是新增了 preload、或把源图/视频放进了 assets/。');
  process.exit(1);
}
console.log('\n首屏预算通过。');
