// 一键同步运行期文件进 发布包/（交接文档 7.1 的固化版）：npm run sync:release
// - css/ assets/ music/ field-skill-icons/ 全量镜像
// - js/ 镜像但排除 *.mjs：js/mode 与 js/three 的源码经 npm run build:3d 打包成 bundle，不进发布包
//   （发布包/js 的 git 跟踪清单从来只有 20 个运行期文件，多出的 .mjs 属于污染）
// - assets/ 里排除「只给生成脚本当输入」的原图（见 RELEASE_EXCLUDE）：它们留在源码里，
//   但运行时没有任何代码引用，发上去只是白占 Pages 流量与仓库体积。
// - index.html / mode3d.html 单独复制（历史坑：只复制 index.html 漏掉 mode3d.html）
// - 发布包顶层的其他文件（如 leader-body-preview.png）不动，也不负责重建：它们是只存在于
//   发布包的内容，靠 git 跟踪；若整个发布包目录丢失，先 `git restore -- 发布包` 再跑本脚本。
// 为什么不用 robocopy：/XF *.mjs 只阻止复制、/MIR 也不清理目标里被排除的文件；
// 且中文路径 + Windows PowerShell 5.1 的 BOM 问题太容易再踩。逻辑放 Node，与 build-3d.js 同链路。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const releaseDir = path.join(root, '发布包');
const MIRROR_DIRS = ['css', 'assets', 'music', 'field-skill-icons'];
const HTML_FILES = ['index.html', 'mode3d.html'];

// 不进发布包的源图：只被 tools/ 的精灵生成脚本当输入，或只用于回滚对照，运行期零引用。
// 与 tools/check-release.js 的 RELEASE_EXCLUDE 必须一致，否则自检会互相打架。
const EXCLUDE_DIRS = ['assets/images/tanks/source/'];
const EXCLUDE_FILES = new Set([
  'assets/images/cinematic/leader.jpg',                       // build_leader_sprite.ps1 的输入
  'assets/images/cinematic/helicopter-reference-primary.jpg', // build_helicopter_sprite.py 的输入
  'assets/images/cinematic/helicopter-leader-body-symmetric.png' // 只留作回滚对照，已无引用
]);
function releaseExcluded(rel) {
  return EXCLUDE_FILES.has(rel) || EXCLUDE_DIRS.some((dir) => rel.startsWith(dir));
}

// 与 tools/check-release.js 的 fingerprint 保持一致：文本文件忽略 CRLF/LF 差异
// （本仓库 autocrlf=true，node 写出的是 LF、git 检出的是 CRLF，字节级比较会误报）
const TEXT_EXT = new Set(['.js', '.css', '.html', '.mjs', '.json', '.md', '.txt', '.svg', '.yml', '.yaml']);
function fingerprint(file) {
  const ext = path.extname(file).toLowerCase();
  if (!TEXT_EXT.has(ext)) return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function listFiles(dir, filter, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, filter, prefix + entry.name + '/'));
    else if (!filter || filter(full)) out.push(prefix + entry.name);
  }
  return out;
}

// 0) 先把 HTML 里的 ?v= 按内容哈希对齐（幂等；这一步在复制之前，
//    否则镜像进发布包的是旧版本号）
execFileSync(process.execPath, [path.join(__dirname, 'stamp-versions.js')], { cwd: root, stdio: 'inherit' });

// 1) 期望集合：relPath -> 源码绝对路径
const expected = new Map();
for (const d of MIRROR_DIRS) {
  if (!fs.existsSync(path.join(root, d))) throw new Error(`源码目录缺失：${d}/`);
  for (const rel of listFiles(path.join(root, d))) {
    if (releaseExcluded(`${d}/${rel}`)) continue;
    expected.set(`${d}/${rel}`, path.join(root, d, rel));
  }
}
if (!fs.existsSync(path.join(root, 'js'))) throw new Error('源码目录缺失：js/');
for (const rel of listFiles(path.join(root, 'js'), (f) => !f.endsWith('.mjs'))) expected.set(`js/${rel}`, path.join(root, 'js', rel));
for (const f of HTML_FILES) expected.set(f, path.join(root, f));

// 2) 补缺 / 更新
let copied = 0;
for (const [rel, src] of expected) {
  const dst = path.join(releaseDir, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (!fs.existsSync(dst) || fingerprint(src) !== fingerprint(dst)) {
    fs.copyFileSync(src, dst);
    copied++;
    console.log(`+ ${rel}`);
  }
}

// 3) 清理发布包镜像目录里的多余文件（.mjs 污染等）；顶层不动
let removed = 0;
for (const d of MIRROR_DIRS.concat(['js'])) {
  const dir = path.join(releaseDir, d);
  if (!fs.existsSync(dir)) continue;
  for (const rel of listFiles(dir)) {
    if (!expected.has(`${d}/${rel}`)) {
      fs.rmSync(path.join(dir, rel));
      removed++;
      console.log(`- 移除多余：${d}/${rel}`);
    }
  }
}

console.log(`同步完成：更新 ${copied} 个，移除 ${removed} 个。`);

// 4) 收尾自检：直接复用 check:release 的完整规则（镜像一致性 / ?v= / bundle 新鲜度）
try {
  execFileSync(process.execPath, [path.join(__dirname, 'check-release.js')], { cwd: root, stdio: 'inherit' });
} catch (e) {
  console.error('同步后自检未通过，请检查上面的输出。');
  process.exit(e.status || 1);
}
