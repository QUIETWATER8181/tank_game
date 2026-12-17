// 把 index.html / mode3d.html 里 js/css 引用的 ?v= 换成该文件的 8 位内容哈希：npm run stamp:versions
//
// 为什么要有这一步：以前 ?v= 是手写的日期标签（20261214-audio 之类），改完 js 忘了升号
// 就是「线上还在跑旧文件」——2026-10-31 为此白排查一轮，交接文档 §9.2 记着这笔账。
// 内容哈希是自证的：文件变一个字节，版本号就变；没变就不用变。
// 浏览器侧同时受益：URL 与内容一一对应，缓存里不会出现「同名不同内容」。
//
// 约定：
// - 只管 js/css（HTML 里引用的运行期代码）。图片/音频的版本号在 config.js 的 resolveMediaPath
//   里按 releaseVersion 统一加，不在这里动。
// - 哈希取 sha256 前 8 位；文本文件先按 LF 归一化，避免 autocrlf 让同一份内容算出两个号。
// - 幂等：内容没变就不改写文件，`git status` 保持干净。
// - 2D 引擎是按需加载的（js/boot.js 动态插 <script>），那些脚本拿不到 HTML 里的 ?v=，
//   所以这里还要把它们的哈希写进 boot.js 的 VERSIONS 表。顺序很重要：先写 boot.js，再算 HTML。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const HTML_FILES = ['index.html', 'mode3d.html'];
const TEXT_EXT = new Set(['.js', '.css', '.mjs', '.json', '.html', '.md', '.txt', '.svg']);

function contentHash(file) {
  const ext = path.extname(file).toLowerCase();
  const buffer = TEXT_EXT.has(ext)
    ? Buffer.from(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), 'utf8')
    : fs.readFileSync(file);
  return crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 8);
}

// 只匹配本地 js/css 引用：src="x.js" / href="x.css"（可带 ?query），跳过 http(s)、//、data:
const REF_RE = /(\b(?:src|href)\s*=\s*")([^"]+?\.(?:js|css))(\?[^"]*)?"/g;

function stampHtml(file) {
  const full = path.join(root, file);
  const before = fs.readFileSync(full, 'utf8');
  let stamped = 0;
  let missing = 0;
  const after = before.replace(REF_RE, (match, head, refPath, query) => {
    if (/^(?:https?:|\/\/|data:)/.test(refPath)) return match;
    const target = path.join(root, refPath.split('/').join(path.sep));
    if (!fs.existsSync(target)) {
      missing += 1;
      console.warn(`  ⚠ ${file}: 引用的 ${refPath} 在源码里不存在，跳过`);
      return match;
    }
    const version = contentHash(target);
    const params = new URLSearchParams((query || '').replace(/^\?/, ''));
    if (params.get('v') === version) return match;
    params.set('v', version);
    stamped += 1;
    return `${head}${refPath}?${params.toString()}"`;
  });
  if (after !== before) fs.writeFileSync(full, after, 'utf8');
  console.log(`  ${file}: ${stamped} 处升号${missing ? `，${missing} 处引用缺失` : ''}`);
  return stamped;
}

// js/boot.js 里 FILES 列出的脚本，按内容哈希写进 VERSIONS 表（动态加载用得上）。
// 这张表一变，boot.js 自身的哈希就变，index.html 里 boot.js 的 ?v= 也跟着变——链路是闭合的。
const BOOT_FILE = 'js/boot.js';
function stampBoot() {
  const full = path.join(root, BOOT_FILE);
  if (!fs.existsSync(full)) return 0;
  const source = fs.readFileSync(full, 'utf8');
  const listMatch = /var FILES = \[([\s\S]*?)\];/.exec(source);
  if (!listMatch) {
    console.warn(`  ⚠ ${BOOT_FILE}: 找不到 FILES 列表，跳过`);
    return 0;
  }
  const files = [...listMatch[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const versions = {};
  let missing = 0;
  for (const rel of files) {
    const target = path.join(root, rel.split('/').join(path.sep));
    if (!fs.existsSync(target)) { missing += 1; console.warn(`  ⚠ ${BOOT_FILE}: ${rel} 不存在`); continue; }
    versions[rel] = contentHash(target);
  }
  const block = [
    '// @generated-begin 由 tools/stamp-versions.js 写入（内容哈希），不要手改',
    `  var VERSIONS = ${JSON.stringify(versions, null, 2).replace(/\n/g, '\n  ')};`,
    '  // @generated-end'
  ].join('\n');
  const next = source.replace(/\/\/ @generated-begin[\s\S]*?\/\/ @generated-end/, block);
  const changed = next !== source;
  if (changed) fs.writeFileSync(full, next, 'utf8');
  console.log(`  ${BOOT_FILE}: ${files.length} 个脚本的版本号${changed ? '已更新' : '已是最新'}${missing ? `，${missing} 个缺失` : ''}`);
  return changed ? 1 : 0;
}

let total = 0;
stampBoot();
for (const file of HTML_FILES) {
  if (!fs.existsSync(path.join(root, file))) continue;
  total += stampHtml(file);
}
console.log(total ? `版本号已按内容哈希更新：${total} 处。` : '版本号已是最新，无需改动。');
