// 发布前自检：npm run check:release
// 1) 发布包完整性 + 源码↔发布包哈希一致（镜像集合见 MIRROR_DIRS 与 js 规则）
// 2) index.html / mode3d.html 的 ?v= 审计：引用文件存在、js/css 必须带版本号、
//    文件最后一次提交晚于 ?v= 日期则提醒换号（2026-10-31 事故）
// 3) 3D bundle 新鲜度：js/mode、js/three 的源码提交晚于 bundle 则提醒 npm run build:3d
// 退出码：镜像不一致 / 缺文件 = 1；仅警告 = 0（--strict 时警告也算失败）
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const releaseDir = path.join(root, '发布包');
const strict = process.argv.includes('--strict');

const errors = [];
const warnings = [];
const infos = [];

function walk(dir, out = [], filter) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out, filter);
    else if (!filter || filter(full)) out.push(full);
  }
  return out;
}
function relOf(file) {
  return path.relative(root, file).split(path.sep).join('/');
}
function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
// 文本文件按 git 语义比对：CRLF/LF 不算差异（本仓库 autocrlf=true，
// node 写出的文件是 LF、git 检出的是 CRLF，字节级比较会误报）。
const TEXT_EXT = new Set(['.js', '.css', '.html', '.mjs', '.json', '.md', '.txt', '.svg', '.yml', '.yaml']);
function fingerprint(file) {
  const ext = path.extname(file).toLowerCase();
  if (!TEXT_EXT.has(ext)) return sha256(file);
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}
function git(args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}
function gitLastDate(files) {
  // 返回若干路径中最后一次提交的日期 YYYY-MM-DD；取最晚者
  let latest = '';
  for (const f of files) {
    const d = git(['log', '-1', '--format=%cd', '--date=short', '--', f]);
    if (d && d > latest) latest = d;
  }
  return latest;
}

// ---------- 1) 发布包完整性 + 哈希一致 ----------
// 不进发布包的源图：只被 tools/ 的精灵生成脚本当输入，或只用于回滚对照，运行期零引用。
// 与 tools/sync-release.js 的 EXCLUDE_DIRS / EXCLUDE_FILES 必须一致。
const EXCLUDE_DIRS = ['assets/images/tanks/source/'];
const EXCLUDE_FILES = new Set([
  'assets/images/cinematic/leader.jpg',
  'assets/images/cinematic/helicopter-reference-primary.jpg',
  'assets/images/cinematic/helicopter-leader-body-symmetric.png'
]);
function releaseExcluded(rel) {
  return EXCLUDE_FILES.has(rel) || EXCLUDE_DIRS.some((dir) => rel.startsWith(dir));
}

if (!fs.existsSync(releaseDir)) {
  errors.push(`发布包目录不存在：${releaseDir}`);
} else {
  // 镜像集合：css/assets/music/field-skill-icons 全量；js 排除 *.mjs（源码经 build:3d 打包，不进发布包）
  const mirrorDirs = ['css', 'assets', 'music', 'field-skill-icons'];
  const expected = []; // { src, rel }
  for (const d of mirrorDirs) {
    const dir = path.join(root, d);
    if (!fs.existsSync(dir)) { errors.push(`源码目录缺失：${d}/`); continue; }
    for (const file of walk(dir)) {
      if (releaseExcluded(relOf(file))) continue;
      expected.push({ src: file, rel: path.join(releaseDir, relOf(file)) });
    }
  }
  const jsDir = path.join(root, 'js');
  if (fs.existsSync(jsDir)) {
    for (const file of walk(jsDir, [], (f) => !f.endsWith('.mjs'))) {
      expected.push({ src: file, rel: path.join(releaseDir, relOf(file)) });
    }
  } else {
    errors.push('源码目录缺失：js/');
  }
  for (const f of ['index.html', 'mode3d.html']) {
    expected.push({ src: path.join(root, f), rel: path.join(releaseDir, f) });
  }

  // 运行期必需文件（缺了线上直接坏）
  const required = [
    'index.html', 'mode3d.html',
    'css/style.css', 'css/mode3d.css',
    'js/mode/core.bundle.js', 'js/three/scene.bundle.js', 'js/three/THREE-LICENSE.txt',
    'js/vendor/peerjs.min.js', 'js/boot.js', 'js/game.js', 'js/main.js',
  ];
  for (const r of required) {
    if (!fs.existsSync(path.join(releaseDir, r))) errors.push(`发布包缺少必需文件：${r}`);
  }

  let checked = 0;
  const expectedRels = new Set();
  for (const { src, rel } of expected) {
    const relPath = relOf(rel);
    expectedRels.add(relPath);
    if (!fs.existsSync(rel)) { errors.push(`发布包缺失：${relPath}（源码有）`); continue; }
    checked++;
    if (fingerprint(src) !== fingerprint(rel)) errors.push(`内容不一致：${relPath}（跑 npm run sync:release）`);
  }

  // 发布包镜像目录里的多余文件（.mjs 混入是最典型的污染）
  for (const d of mirrorDirs.concat(['js'])) {
    const dir = path.join(releaseDir, d);
    if (!fs.existsSync(dir)) continue;
    for (const file of walk(dir)) {
      const relPath = relOf(file);
      if (!expectedRels.has(relPath)) warnings.push(`发布包多余文件：${relPath}${relPath.endsWith('.mjs') ? '（.mjs 不应进发布包，跑 npm run sync:release 会排除）' : ''}`);
    }
  }
  infos.push(`哈希比对 ${checked} 个文件`);
}

// ---------- 2) ?v= 审计 ----------
const STAMP_TEXT_EXT = new Set(['.js', '.css', '.mjs', '.json', '.html', '.md', '.txt', '.svg']);
function contentHash(file) {
  const ext = path.extname(file).toLowerCase();
  const buffer = STAMP_TEXT_EXT.has(ext)
    ? Buffer.from(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), 'utf8')
    : fs.readFileSync(file);
  return crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 8);
}
function auditVersions(htmlFile) {
  const html = fs.readFileSync(path.join(root, htmlFile), 'utf8');
  const refRe = /(?:src|href)\s*=\s*"([^"]+)"/g;
  let m, total = 0, tagged = 0;
  while ((m = refRe.exec(html)) !== null) {
    const ref = m[1];
    if (/^(https?:|\/\/|data:|#|mailto:)/.test(ref)) continue;
    const [filePart, query = ''] = ref.split('?');
    if (!/\.(js|css)$/i.test(filePart)) continue; // 规则只管 js/css
    total++;
    const srcPath = path.join(root, filePart.split('/').join(path.sep));
    const relPath = path.join(releaseDir, filePart.split('/').join(path.sep));
    if (!fs.existsSync(srcPath)) { warnings.push(`${htmlFile}: ${filePart} 被引用但源码中不存在`); continue; }
    if (!fs.existsSync(relPath)) errors.push(`${htmlFile}: 引用的 ${filePart} 不在发布包中`);
    const vMatch = /(?:^|[?&])v=([^&]+)/.exec(query);
    if (!vMatch) { warnings.push(`${htmlFile}: ${filePart} 没有 ?v= 版本号`); continue; }
    const vTag = vMatch[1];
    tagged++;
    // 判据是可复算的等式：版本号 == 文件内容哈希（由 tools/stamp-versions.js 写入）。
    // 以前比的是「日期晚于最后提交」，只能猜；改了 js 忘了升号就漏过去了。
    const expectedVersion = contentHash(srcPath);
    if (vTag !== expectedVersion) {
      warnings.push(`${htmlFile}: ${filePart} 的 ?v=${vTag} 与内容哈希 ${expectedVersion} 不符，跑 npm run stamp:versions`);
    }
  }
  infos.push(`${htmlFile}: ${total} 处 js/css 引用，其中 ${tagged} 处带 ?v=`);
}
auditVersions('index.html');
auditVersions('mode3d.html');

// ---------- 2.5) js/boot.js 的 VERSIONS 表（2D 引擎按需加载用） ----------
// 这些脚本不在 HTML 里，拿不到 ?v=，版本号写在 boot.js 的 VERSIONS 表里，
// 由 tools/stamp-versions.js 生成。表里的哈希对不上 = 改了 2D 脚本没跑 stamp。
const bootPath = path.join(root, 'js/boot.js');
if (fs.existsSync(bootPath)) {
  const bootSource = fs.readFileSync(bootPath, 'utf8');
  const mapMatch = /var VERSIONS = (\{[\s\S]*?\});/.exec(bootSource);
  if (!mapMatch) {
    warnings.push('js/boot.js: 找不到 VERSIONS 表（跑 npm run stamp:versions）');
  } else {
    let versions = {};
    try { versions = JSON.parse(mapMatch[1]); } catch { warnings.push('js/boot.js: VERSIONS 表不是合法 JSON'); }
    let stale = 0;
    for (const [rel, version] of Object.entries(versions)) {
      const file = path.join(root, rel.split('/').join(path.sep));
      if (!fs.existsSync(file)) { warnings.push(`js/boot.js: VERSIONS 里的 ${rel} 不存在`); continue; }
      if (contentHash(file) !== version) stale += 1;
    }
    if (stale) warnings.push(`js/boot.js: ${stale} 个脚本的版本号与内容不符（跑 npm run stamp:versions）`);
    infos.push(`js/boot.js: ${Object.keys(versions).length} 个按需加载脚本的版本号已核对`);
  }
}

// ---------- 3) 3D bundle 新鲜度 ----------
for (const [srcGlob, bundleRel] of [
  ['js/mode', 'js/mode/core.bundle.js'],
  ['js/three', 'js/three/scene.bundle.js'],
]) {
  const srcDir = path.join(root, srcGlob);
  if (!fs.existsSync(srcDir)) continue;
  const sources = walk(srcDir, [], (f) => f.endsWith('.mjs')).map(relOf);
  const srcDate = gitLastDate(sources);
  const bundleDate = gitLastDate([bundleRel]);
  if (srcDate && bundleDate && srcDate > bundleDate) {
    warnings.push(`${srcGlob}/ 的源码提交（${srcDate}）晚于 ${bundleRel}（${bundleDate}），跑 npm run build:3d`);
  }
  const dirty = git(['status', '--porcelain', '--', srcGlob]);
  if (dirty) warnings.push(`${srcGlob}/ 有未提交改动，提交前记得 build:3d 并把 bundle 一起提交`);
}

// ---------- 汇总 ----------
for (const i of infos) console.log(`  · ${i}`);
for (const w of warnings) console.log(`⚠ ${w}`);
for (const e of errors) console.log(`✖ ${e}`);
if (errors.length) {
  console.log(`\n自检失败：${errors.length} 个错误，${warnings.length} 个警告`);
  process.exit(1);
}
if (warnings.length && strict) {
  console.log(`\n自检失败（--strict）：${warnings.length} 个警告`);
  process.exit(1);
}
console.log(warnings.length ? `\n自检通过，但有 ${warnings.length} 个警告` : '\n自检通过 ✓');
