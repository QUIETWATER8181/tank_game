// 跑 tests/*.test.js / *.test.mjs：每个文件一个独立 node 进程，超时就杀掉并记 FAIL。
//
// 为什么需要超时：有几个用例会碰 Audio / 音轨，那里面用 setInterval 做循环音效，
// 在 node 里没人 stop 就会一直挂着（浏览器里是正常的）。表现是「已经打印了 PASS，
// 但进程不退出」，手工跑套件时会被卡住十几分钟，还以为是游戏代码死循环。
//
// 双层防御（2026-12-12）：
// 1) spawn 带 --test-force-exit：node:test 文件（3D 的 *.test.mjs）跑完全部用例后强制退出，
//    消掉「用例全过但残留句柄」的偶发挂起（mode-core 曾一次跑 180s 超时；真实失败的退出码
//    仍为非零，已验证不会掩盖失败）。注意该 flag 对纯脚本式 2D 测试无效。
// 2) js/audio.js 的定时器已加 unref 守卫（与 multiplayer.js 心跳同款），纯脚本 2D 测试的
//    循环音效残留不再吊住进程。
// 超时仍是最后兜底：真正卡死的用例（Promise 不 resolve 等）依旧会被杀掉记 FAIL。
//
// 2026-12-22 追加（假超时复跑）：全量跑里偶发某个文件 180s 超时且日志 0 字节，隔离单跑
// 立刻通过（2026-12-13 shop-weapons；2026-12-22 shop-weapons / tank-model；隔一次又过）。
// 根因未定位（环境层嫌疑：Windows 文件/杀毒扫描让子进程启动或读文件停顿），不要写成已修复。
// runner 现在对「超时 + 输出为空」的第一次超时自动隔离复跑一次（就是交接文档里那句
// 「先隔离复跑再怀疑代码」的自动化）：复跑通过记 ok 并标注；仍失败或非空日志超时照常记 FAIL。
//
// 用法：node tools/run-tests.js [--timeout=180000] [关键字]
"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");
var spawn = require("child_process").spawn;

var root = path.resolve(__dirname, "..");
var testsDir = path.join(root, "tests");
var timeoutMs = Number(process.env.TEST_TIMEOUT_MS || 180000);
var filter = null;

process.argv.slice(2).forEach(function (arg) {
  var match = /^--timeout=(\d+)$/.exec(arg);
  if (match) { timeoutMs = Number(match[1]); return; }
  if (arg.indexOf("--") !== 0) { filter = arg; }
});

var files = fs.readdirSync(testsDir)
  .filter(function (name) { return /\.test\.(?:js|mjs)$/.test(name); })
  .filter(function (name) { return !filter || name.indexOf(filter) !== -1; })
  .sort();

if (!files.length) {
  console.error("没有匹配到测试文件");
  process.exit(1);
}

var results = [];
var attempts = Object.create(null);   // name -> 已启动次数（1 = 原跑，2 = 隔离复跑）
var retryNames = [];
var startedAll = Date.now();

function runNext(index) {
  if (index >= files.length) { return report(); }
  var name = files[index];
  attempts[name] = (attempts[name] || 0) + 1;
  var logPath = path.join(os.tmpdir(), "tank-test-" + process.pid + "-" + index + ".log");
  var out = fs.openSync(logPath, "w");
  var started = Date.now();
  var settled = false;
  var child = spawn(process.execPath, ["--test-force-exit", path.join(testsDir, name)], {
    cwd: root,
    stdio: ["ignore", out, out]   // 走文件描述符，不建管道
  });

  var timer = setTimeout(function () {
    if (settled) { return; }
    settled = true;
    try { child.kill("SIGKILL"); } catch (error) { /* 已经退出 */ }
    finish(index, name, null, Date.now() - started, logPath, "超时 " + Math.round(timeoutMs / 1000) + "s 未退出", out);
  }, timeoutMs);

  child.on("exit", function (code, signal) {
    if (settled) { return; }
    settled = true;
    clearTimeout(timer);
    finish(index, name, signal ? null : code, Date.now() - started, logPath, null, out);
  });

  child.on("error", function (error) {
    if (settled) { return; }
    settled = true;
    clearTimeout(timer);
    finish(index, name, null, Date.now() - started, logPath, error.message, out);
  });
}

function finish(index, name, code, elapsed, logPath, note, out) {
  fs.closeSync(out);
  var passed = code === 0 && !note;
  var output = "";
  try { output = fs.readFileSync(logPath, "utf8"); } catch (error) { /* 没日志就算了 */ }
  try { fs.unlinkSync(logPath); } catch (error) { /* 忽略 */ }

  var timedOut = Boolean(note && note.indexOf("超时") === 0);
  var attempt = attempts[name] || 1;

  // 已知假超时签名：超时 + 日志 0 字节。只对第一次超时自动隔离复跑一次；
  // 复跑仍失败 / 非空日志超时 / 非零退出都照常记 FAIL（不掩盖真实失败）。
  if (!passed && timedOut && !output.trim() && attempt === 1) {
    retryNames.push(name);
    console.log("  retry " + name + "  空日志超时 → 隔离复跑一次");
    runNext(index);
    return;
  }

  if (passed && attempt > 1) { note = "空日志超时后隔离复跑通过"; }
  else if (!passed && attempt > 1) { note = (note || "退出码 " + code) + "（隔离复跑仍失败）"; }

  results.push({ name: name, passed: passed, elapsed: elapsed, note: note, output: output, attempt: attempt });
  console.log((passed ? "  ok  " : "  FAIL ") + name + "  " + (elapsed / 1000).toFixed(1) + "s" +
    (note ? "  (" + note + ")" : ""));
  if (!passed) {
    var lines = output.trim().split(/\r?\n/);
    lines.slice(-8).forEach(function (line) { console.log("        " + line); });
  }
  runNext(index + 1);
}

function report() {
  var failed = results.filter(function (item) { return !item.passed; });
  console.log("");
  console.log("tests=" + results.length + " failures=" + failed.length +
    (retryNames.length ? " 复跑=" + retryNames.length + "（" + retryNames.join("、") + "）" : "") +
    " 总耗时 " + ((Date.now() - startedAll) / 1000).toFixed(1) + "s");
  if (failed.length) {
    failed.forEach(function (item) { console.log("  FAIL " + item.name + (item.note ? "：" + item.note : "")); });
    process.exit(1);
  }
  process.exit(0);
}

runNext(0);
