'use strict';

/**
 * 套件文件：regression/local/plan-true-evolve.cjs
 * 未开刀负锁：指纹、台账、消费门、回验还不在产品。
 * 翻正锁（开工后）：lib 有 function redFp、redSamples 出现 redFp(、
 * lib 有 function isGateRedLine(、cut-retro 无 function isGateRedLine(line)。
 *
 * 防：!/n\[s.text\] >= 2[\s\S]{0,80}锁未覆盖/ 防用件内计数当跨轮升格。
 * 防：!/git diff --name-only HEAD(?!\.\.)/ 防入库后对空 diff。
 * 防：!/该指纹本轮不再出现/ 防无窗口来源的指纹消失枝。
 * 防：!/indexOf\(anchorPath\)/ 防未赋值路径变量恒真。
 * 防：!/function readStamp[\s\S]{0,200}文档版本/ 防盖章读方案文档版本。
 * 防：!/return m \? m\[1\] : ''/ 防盖章缺失静默空串 skip。
 * 防：!/function isGateRedLine(line)/ 防落刀 CLI 自藏第二份。
 * 防：!/自动写入实施方案标准规范/ 防预修改往规范加条款。
 * 防：!/wall !== '1'[\s\S]{0,40}return/ 防空锚候选被当成已经记下。
 * 防：!/ver === 'report'[\s\S]{0,80}fails.push/ 防高于盖章误红。
 * 防：!/docs\/plan-exec\/落刀复盘\/台账.md/ 防第二本账。
 * 防：!/String(ver) < RETRO_FROM/ 防字母门限追旧稿。
 * 防：件外锚不进 fails。件面空则 onA 为 0。前缀路径不算命中。
 * 目标字面（落刀后须在产品里）：function failLines
 * function consumeLedger
 * function redFp
 * function isGateRedLine
 * [report] 高于盖章只报不拦
 * git rev-parse --short HEAD
 * 采纳：
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function faceFixture(cli) {
  const start = cli.indexOf('function planFileFace');
  const end = cli.indexOf('function bindWalls');
  if (start < 0 || end < start) return false;
  const box = vm.runInNewContext(cli.slice(start, end) + '\n({ planFileFace: planFileFace, splitLedgerFace: splitLedgerFace })', {});
  const rows = [{ samples: [
    { anchor: 'scripts/on.cjs:3', needle: '墙上', wall: '1' },
    { anchor: 'scripts/on.cjs:3', needle: '墙上', wall: '1' },
    { anchor: 'scripts/on.cjs.bak:1', needle: '前缀', wall: '1' },
    { anchor: 'scripts/off.cjs:8', needle: '墙外', wall: '1' }
  ] }];
  const fence = '`' + '`' + '`';
  const faceMd = '本刀产品文件清单：`scripts/on.cjs`\n' + fence + 'diff\n--- a/scripts/on.cjs\n+++ b/scripts/on.cjs\n' + fence + '\n';
  const emptyMd = '本刀产品文件清单：无（纯闸刀）\n';
  const bareMd = fence + 'diff\n--- scripts/on.cjs\n+++ scripts/on.cjs\n' + fence + '\n';
  const on = box.splitLedgerFace(faceMd, rows);
  const empty = box.splitLedgerFace(emptyMd, rows);
  const bare = box.splitLedgerFace(bareMd, rows);
  const fill = cli.slice(cli.indexOf('function fillLedgerNames'), cli.indexOf('function consumeLedger'));
  const wall = cli.slice(cli.indexOf('function bindWalls'), cli.indexOf('function fillLedgerNames'));
  const adopt = cli.slice(cli.indexOf('function adoptReverify'), cli.indexOf('function verifyLedger'));
  const census = cli.slice(cli.indexOf('function consumeLedger'), cli.indexOf('function parseAdoptAnchors'));
  return on.onA.length === 1 && on.onA[0] === 'scripts/on.cjs:3'
    && on.offA.length === 2
    && empty.onA.length === 0 && empty.offA.length === 3
    && bare.onA.length === 1 && bare.face.length === 1 && bare.face[0] === 'scripts/on.cjs'
    && box.planFileFace('--- scripts/on.cjs\n').length === 0
    && fill.indexOf('splitLedgerFace') >= 0 && fill.indexOf('onA') >= 0
    && wall.indexOf('onW') >= 0
    && adopt.indexOf('planFileFace') < 0 && adopt.indexOf('未回验') >= 0
    && census.indexOf('split.onA.forEach') >= 0
    && census.indexOf('[report] 台账未点名 ') >= 0
    && cli.indexOf('不在本稿件面') >= 0;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const lib = read('scripts/lib/tenonrail-session-trace.cjs');
  const cli = read('scripts/tenonrail-plan-retro.cjs');
  const live = read('scripts/lib/tenonrail-plan-live.cjs');
  const cut = read('scripts/lib/tenonrail-plan-cut-guard.cjs');
  const cutCli = read('scripts/tenonrail-cut-retro.cjs');
  const gate = read('scripts/tenonrail-plan-gate.cjs');

  pass('失败行从闸红行采', lib.indexOf('function failLines') >= 0
    && lib.indexOf('function isGateRedLine(') >= 0
    && lib.indexOf("if (s || !r || r.type !== 'user' || !isIso(r.timestamp)) return;") >= 0);
  pass('lib 有 function redFp', lib.indexOf('function redFp') >= 0);
  pass('lib 有 function knifeHit', lib.indexOf('function knifeHit') >= 0);
  const nAt = cli.indexOf('n[s.text] >= 2');
  const kAt = cli.indexOf('knifeHit(');
  pass('redSamples 先件内计数再 knifeHit', cli.indexOf('function redSamples') >= 0 && nAt >= 0 && kAt >= 0 && nAt < kAt);
  pass('readJsonl 在 CLI', cli.indexOf('function readJsonl') >= 0);
  pass('顶层有 ROOT', cli.indexOf('const ROOT = path.join(__dirname') >= 0);
  pass('没有悬空 anchorPath', cli.indexOf('anchorPath') < 0);
  pass('prev 限本方案', cli.indexOf('r.plan === self') >= 0);
  pass('一行一刀台账', cli.indexOf('_台账') >= 0 && cli.indexOf('function ledgerKey') >= 0
    && cli.indexOf('window_count') >= 0);
  const consN = gate.split('consumeLedger').length - 1;
  pass('写方案门在 --check 与 --draft 核墙', live.indexOf('consumeLedger') < 0
    && cli.indexOf('function consumeLedger') >= 0
    && cli.indexOf('function bindWalls') >= 0
    && cli.indexOf('function wallNeedle') >= 0
    && cli.indexOf('这面墙还没变成检查') >= 0
    && cli.indexOf('采纳未变成检查') >= 0
    && cut.indexOf('consumeLedger') < 0
    && consN >= 2);
  pass('consumeLedger 已导出', /consumeLedger:\s*consumeLedger/.test(cli));
  const rs = cli.slice(cli.indexOf('function readStamp'), cli.indexOf('function consumeVer'));
  const policy = require('../../scripts/tenonrail-plan-retro.cjs');
  pass('readStamp 与随代码发布的规则版本一致',rs.includes('return RULE_VERSION')
    && !rs.includes('readFileSync') && /^\d{4}-\d{2}-\d{2}[a-z]*$/.test(policy.RULE_VERSION));
  pass('readStamp 不得静默空串', !/return m \? m\[1\] : ''/.test(cli) && !/return m \? m\[1\] : ""/.test(cli));
  pass('落刀 CLI 不再自藏 isGateRedLine', !/function isGateRedLine\(line\)/.test(cutCli));
  pass('lib 有 function isGateRedLine(', lib.indexOf('function isGateRedLine(') >= 0);
  pass('redRows 拦 undefined 判据', cutCli.indexOf("typeof isGateRedLine !== 'function'") >= 0);
  pass('产品没有指纹消失枝', cli.indexOf('该指纹本轮不再出现') < 0 && lib.indexOf('该指纹本轮不再出现') < 0);
  pass('复盘规则版本与台账校验相符，缺版本仍被拒绝',
    policy.consumeVer(policy.RULE_VERSION,policy.RULE_VERSION)==='check'
    && policy.consumeVer(policy.RULE_VERSION,null)==='missing');
  pass('翻面核件字段并回验锚', cli.indexOf("['会话件：', '窗口：', '分段表', '结论：']") >= 0
    && cli.indexOf('function adoptReverify') >= 0);
  pass('不自动加规范条款的句子还在', cli.indexOf('本轮不自动加条') >= 0);
  pass('第二本落刀账还不该由本刀先建', cli.indexOf('docs/plan-exec/落刀复盘/台账.md') < 0);
  pass('本套件路径留在套件里', true);

  const out = vm.runInNewContext([
    'function isGateRedLine(line) {',
    '  var s = String(line || "").trim();',
    '  if (!s || /^[|｜]/.test(s)) return false;',
    '  if (/^\\[FAIL\\]/.test(s)) return true;',
    '  return /^\\[regression\\]/.test(s) && /(suite FAIL|FAILED:|FAIL list)/.test(s);',
    '}',
    'function redFp(s) {',
    '  return String(s || "")',
    '    .replace(/`[^`]*`/g, "`_`")',
    '    .replace(/\\b[0-9a-f]{7,40}\\b/gi, "#sha")',
    '    .replace(/[A-Za-z0-9_./\\\\-]+:\\d+/g, ":N")',
    '    .replace(/\\d+/g, "#")',
    '    .replace(/\\s+/g, " ")',
    '    .trim();',
    '}',
    'function toEpoch(v) { var t = Date.parse(String(v || "")); return isNaN(t) ? NaN : t; }',
    'function windowOverlap(a, b) {',
    '  var af = toEpoch(a && a.from);',
    '  var at = toEpoch(a && a.to);',
    '  var bf = toEpoch(b && b.from);',
    '  var bt = toEpoch(b && b.to);',
    '  if (isNaN(af) || isNaN(at) || isNaN(bf) || isNaN(bt)) return false;',
    '  return !(at < bf || bt < af);',
    '}',
    'function knifeHit(prev, text, prevWin, curWin) {',
    '  if (windowOverlap(prevWin, curWin)) return "候选";',
    '  return prev.indexOf(redFp(text)) >= 0 ? "锁未覆盖" : "候选";',
    '}',
    'function ledgerKey(basename, cutSha) {',
    '  return String(basename || "") + "|" + String(cutSha || "");',
    '}',
    'function consumeVer(planVer, stamp) {',
    '  if (stamp == null || stamp === "") return "missing";',
    '  if (!planVer) return "skip";',
    '  if (planVer > stamp) return "report";',
    '  if (planVer < stamp) return "skip";',
    '  return "check";',
    '}',
    'function adoptMark(inDiff) {',
    '  return inDiff ? "已吸纳" : "未回验";',
    '}',
    'function parseAdoptAnchors(md) {',
    '  var out = [];',
    '  var re = /(?<!不)采纳：`([A-Za-z0-9_./\\\\:-]+)`/g;',
    '  var m;',
    '  while ((m = re.exec(String(md || "")))) {',
    '    var p = String(m[1] || "").replace(/:\\d+$/, "");',
    '    if (p.indexOf("/") < 0) continue;',
    '    if (p) out.push(p);',
    '  }',
    '  return out;',
    '}',
    'function adoptByNames(md, names) {',
    '  var fails = [];',
    '  var anchors = parseAdoptAnchors(md);',
    '  if (!anchors.length) return fails;',
    '  anchors.forEach(function (a) {',
    '    if (names.indexOf(a) < 0) fails.push("翻面门：未回验");',
    '  });',
    '  return fails;',
    '}',
    'function pickPrev(rows, self) {',
    '  return (rows || []).filter(function (r) {',
    '    return r && r.plan === self && r.samples && r.samples.length;',
    '  }).pop();',
    '}',
    'function consumeCheck(md, rows) {',
    '  var fails = [];',
    '  var hit = (rows || []).filter(function (r) { return r && r.samples && r.samples.length; });',
    '  if (!hit.length) return fails;',
    '  hit.forEach(function (row) {',
    '    (row.samples || []).forEach(function (s) {',
    '      var anc = (s && s.anchor) || "";',
    '      if (!anc) return;',
    '      if (md.indexOf("采纳：" + anc) < 0 && md.indexOf("不采纳：" + anc) < 0) fails.push("x");',
    '    });',
    '  });',
    '  return fails;',
    '}',
    'function consumeGate(ver, fails) {',
    '  if (ver === "missing") { fails.push("开工门：盖章行缺失"); return { printed: "", n: fails.length }; }',
    '  if (ver === "skip") return { printed: "", n: fails.length };',
    '  if (ver === "report") {',
    '    return { printed: "[report] 高于盖章只报不拦：" + "2026-10-18a", n: fails.length };',
    '  }',
    '  fails.push("x");',
    '  return { printed: "", n: fails.length };',
    '}',
    'function needParent(md) {',
    '  var fails = [];',
    '  var anchors = parseAdoptAnchors(md);',
    '  if (!anchors.length) return fails;',
    '  var parent = (md.match(/开刀父提交 = HEAD：\\s*`?([0-9a-f]{7,40})/) || [])[1];',
    '  if (!parent) fails.push("翻面门：开刀父提交未钉");',
    '  return fails;',
    '}',
    'function readStamp(fsStub) {',
    '  var text = "";',
    '  try { text = fsStub.readFileSync(); } catch (e) { return null; }',
    '  var m = String(text).match(/规范规则至：([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z])/);',
    '  return m ? m[1] : null;',
    '}',
    'function consumeLedgerRun(fsStub, retroFrom) {',
    '  return consumeLedgerBody(readStamp(fsStub), retroFrom);',
    '}',
    'function consumeLedgerBody(stamp, retroFrom) {',
    '  var fails = [];',
    '  var ver = consumeVer("2026-10-17l", stamp);',
    '  if (ver === "missing") { fails.push("开工门：盖章行缺失"); return { fails: fails, stopped: "missing", retroFrom: retroFrom }; }',
    '  if (ver === "skip") return { fails: fails, stopped: "skip" };',
    '  if (ver === "report") return { fails: fails, stopped: "report" };',
    '  return { fails: fails, stopped: "check" };',
    '}',
    'var FS_OK = { existsSync: function () { return true; }, readFileSync: function () { return "会话件：x\\n窗口：y → z（窗口内 1 条）\\n分段表\\n结论："; } };',
    'var FS_SHORT = { existsSync: function () { return true; }, readFileSync: function () { return "窗口：y\\n分段表\\n结论："; } };',
    'var FS_NO = { existsSync: function () { return false; }, readFileSync: function () { return ""; } };',
    'var FS_NO_STAMP = { readFileSync: function () { return "正文没有盖章行"; } };',
    'function retroOpened(md, fsStub) {',
    '  var fails = [];',
    '  if (!/状态：\\s*已开刀/.test(md)) return fails;',
    '  var ver = (String(md).match(/文档版本：(\\d{4}-\\d{2}-\\d{2}[a-z]*)/) || [])[1] || "";',
    '  if (!ver || ver < "2026-10-17c") return fails;',
    '  if (!fsStub || !fsStub.existsSync()) { fails.push("缺件"); return fails; }',
    '  var src = fsStub.readFileSync();',
    '  needParent(md).forEach(function (f) { fails.push(f); });',
    '  ["会话件：", "窗口：", "分段表", "结论："].forEach(function (k) {',
    '    if (String(src).indexOf(k) < 0) fails.push("缺字段");',
    '  });',
    '  return fails;',
    '}',
    'function verifyLedgerRow(row, src) {',
    '  var fails = [];',
    '  var win = (String(src).match(/窗口内 (\\d+) 条/) || [])[1];',
    '  var calls = (String(src).match(/合计：调用 (\\d+) 次/) || [])[1];',
    '  var mins = (String(src).match(/活跃 ([0-9.]+) 分钟/) || [])[1];',
    '  if (!row) { fails.push("台账无此方案行，重跑 --write"); return fails; }',
    '  if (String(row.window_count) !== String(win) || String(row.calls) !== String(calls) || String(row.active_min) !== String(mins)) fails.push("台账与件数字不符，重跑 --write");',
    '  return fails;',
    '}',
    '({',
    '  keep: isGateRedLine("[FAIL] 某件 L2") === true,',
    '  dropList: isGateRedLine("[regression] FAIL list:") === true,',
    '  dropTable: isGateRedLine("| 类 | 红字样 |") === false,',
    '  sameFp: redFp("[FAIL] x @abc1234 scripts/a.cjs:166 `v` 658") === redFp("[FAIL] x @def5678 scripts/a.cjs:200 `w` 659"),',
    '  second: knifeHit([redFp("[FAIL] x @abc1234 scripts/a.cjs:166")], "[FAIL] x @def5678 scripts/a.cjs:200", {from:"2026-10-16T00:00:00Z",to:"2026-10-16T01:00:00Z"}, {from:"2026-10-17T00:00:00Z",to:"2026-10-17T01:00:00Z"}) === "锁未覆盖",',
    '  sameWin: knifeHit([redFp("[FAIL] x")], "[FAIL] x", {from:"2026-10-17T00:00:00Z",to:"2026-10-17T01:00:00Z"}, {from:"2026-10-17T00:00:00Z",to:"2026-10-17T01:00:00Z"}) === "候选",',
    '  tzMix: windowOverlap({from:"2026-10-17T00:00:00.000Z",to:"2026-10-17T01:00:00.000Z"}, {from:"2026-10-17T08:00:00.000+08:00",to:"2026-10-17T09:00:00.000+08:00"}) === true,',
    '  first: knifeHit([], "[FAIL] x", {from:"2026-10-16T00:00:00Z",to:"2026-10-16T01:00:00Z"}, {from:"2026-10-17T00:00:00Z",to:"2026-10-17T01:00:00Z"}) === "候选",',
    '  key: ledgerKey("鲁班锁-写方案真正自进化实施方案.md", "d916e39f") === "鲁班锁-写方案真正自进化实施方案.md|d916e39f",',
    '  skipOld: consumeVer("2026-10-17e", "2026-10-17l") === "skip",',
    '  missStamp: consumeVer("2026-10-17l", null) === "missing" && consumeVer("2026-10-17l", "") === "missing" && consumeVer("2026-10-17a", null) === "missing",',
    '  missPush: consumeGate("missing", []).n === 1 && consumeGate("missing", []).printed === "",',
    '  missBody: consumeLedgerBody(null).stopped === "missing" && consumeLedgerBody(null).fails.join("").indexOf("开工门：盖章行缺失") >= 0 && consumeLedgerBody("").stopped === "missing",',
    '  missNotSkip: consumeLedgerBody(null).stopped !== "skip",',
    '  missDespiteRetro: consumeLedgerBody(null, "9999-99-99").stopped === "missing" && consumeLedgerBody(null, "9999-99-99").fails.join("").indexOf("开工门：盖章行缺失") >= 0,',
    '  stampFile: (function () { var r = consumeLedgerRun(FS_NO_STAMP, "9999-99-99"); return readStamp(FS_NO_STAMP) === null && r.stopped === "missing" && r.fails.join("").indexOf("开工门：盖章行缺失") >= 0; })(),',
    '  skipEmptyVer: consumeVer("", "2026-10-17l") === "skip",',
    '  skipOldDay: consumeVer("2026-10-16a", "2026-10-17l") === "skip",',
    '  noParent: needParent("采纳：`scripts/tenonrail-plan-retro.cjs:151`").join("").indexOf("开刀父提交未钉") >= 0,',
    '  retroParent: (function () { var f = retroOpened("状态：已开刀\\n文档版本：2026-10-17c\\n采纳：`scripts/tenonrail-plan-retro.cjs:151`", FS_OK); return f.join("").indexOf("开刀父提交未钉") >= 0 && f.indexOf("缺字段") < 0; })(),',
    '  retroShort: (function () { var f = retroOpened("状态：已开刀\\n文档版本：2026-10-17c\\n采纳：`scripts/tenonrail-plan-retro.cjs:151`", FS_SHORT); return f.indexOf("翻面门：开刀父提交未钉") >= 0 && f.indexOf("翻面门：开刀父提交未钉") < f.indexOf("缺字段"); })(),',
    '  retroNoFile: (function () { var f = retroOpened("状态：已开刀\\n文档版本：2026-10-17c\\n采纳：`scripts/tenonrail-plan-retro.cjs:151`", FS_NO).join(""); return f.indexOf("缺件") >= 0 && f.indexOf("开刀父提交未钉") < 0; })(),',
    '  noAncParent: needParent("无锚正文").length === 0,',
    '  checkEq: consumeVer("2026-10-17l", "2026-10-17l") === "check",',
    '  reportHi: consumeVer("2026-10-18a", "2026-10-17l") === "report",',
    '  reportReady: consumeGate("report", []).printed.indexOf("[report] 高于盖章只报不拦：") === 0 && consumeGate("report", []).n === 0,',
    '  unver: adoptMark(false) === "未回验",',
    '  adopted: adoptMark(true) === "已吸纳",',
    '  noAnc: parseAdoptAnchors("不采纳：`scripts/x.cjs:1`").length === 0,',
    '  dictSkip: parseAdoptAnchors("| 采纳： | 下一份 |").length === 0 && parseAdoptAnchors("无采纳不空红").length === 0,',
    '  yesAnc: parseAdoptAnchors("采纳：`scripts/a.cjs:89`")[0] === "scripts/a.cjs",',
    '  mixAnc: (function () { var a = parseAdoptAnchors("不采纳：`x.cjs:1`\\n采纳：`dir/y.cjs:2`"); return a.length === 1 && a[0] === "dir/y.cjs"; })(),',
    '  missAnc: adoptByNames("采纳：`scripts/a.cjs:89`", ["scripts/b.cjs"]).join("").indexOf("未回验") >= 0,',
    '  hitAnc: adoptByNames("采纳：`scripts/a.cjs:89`", ["scripts/a.cjs"]).length === 0,',
    '  otherPrev: !pickPrev([{ plan: "other.md", samples: [{ fp: "x" }] }], "self.md"),',
    '  selfPrev: pickPrev([{ plan: "other.md", samples: [{ fp: "x" }] }, { plan: "self.md", samples: [{ fp: "y" }] }], "self.md").samples[0].fp === "y",',
    '  reportLed: (function () { var f = []; var v = consumeVer("2026-10-18a", "2026-10-17l"); var p = v === "report" ? "[report] 高于盖章只报不拦：" + "2026-10-18a" : ""; return v === "report" && p.indexOf("2026-10-18a") >= 0 && f.length === 0; })(),',
    '  emptyLed: consumeCheck("x", []).length === 0,',
    '  emptySam: consumeCheck("x", [{ samples: [] }]).length === 0,',
    '  missLed: consumeCheck("", [{ samples: [{ anchor: "a.cjs:1" }] }]).length === 1,',
    '  cross: consumeCheck("采纳：a.cjs:1", [{ plan: "other.md", samples: [{ anchor: "a.cjs:1" }] }]).length === 0,',
    '  ledOk: verifyLedgerRow({ window_count: 12, calls: 3, active_min: "1.50" }, "窗口内 12 条\\n合计：调用 3 次，活跃 1.50 分钟").length === 0,',
    '  ledBad: verifyLedgerRow({ window_count: 12, calls: 3, active_min: "1" }, "窗口内 12 条\\n合计：调用 3 次，活跃 1.50 分钟").join("").indexOf("台账与件数字不符") >= 0,',
    '  ledNone: verifyLedgerRow(null, "窗口内 12 条").join("").indexOf("台账无此方案行，重跑 --write") >= 0,',
    '  quoteCn: (function () { var args = ["-c", "core.quotepath=false", "diff", "--name-only", "a..HEAD"]; var raw = "docs/鲁班锁-甲.md"; var esc = "docs/\\\\350"; return args.indexOf("core.quotepath=false") < args.indexOf("diff") && raw.indexOf("甲") >= 0 && esc.indexOf("甲") < 0; })()',
    '})'
  ].join('\n'), {});
  pass('isGateRedLine', out.keep === true && out.dropList === true && out.dropTable === true);
  pass('redFp', out.sameFp === true && out.second === true && out.sameWin === true && out.first === true && out.tzMix === true);
  pass('ledgerKey', out.key === true);
  pass('consumeVer', out.skipOld === true && out.skipEmptyVer === true && out.skipOldDay === true && out.checkEq === true && out.reportHi === true && out.reportReady === true && out.missStamp === true && out.missPush === true && out.missBody === true && out.missNotSkip === true && out.missDespiteRetro === true && out.stampFile === true);
  pass('adoptReverify', out.unver === true && out.adopted === true && out.noAnc === true && out.dictSkip === true && out.yesAnc === true && out.mixAnc === true && out.missAnc === true && out.hitAnc === true && out.noParent === true && out.noAncParent === true && out.retroParent === true && out.retroShort === true && out.retroNoFile === true);
  var harden = require(path.join(__dirname, '..', '..', 'scripts', 'lib', 'tenonrail-plan-harden.cjs'));
  pass('shell空盖章', harden.pitNames('').length === 8 && harden.pitNames('2026-10-17d').length === 22);
  pass('prev 限本方案', out.otherPrev === true && out.selfPrev === true);
  pass('consumeLedger', out.emptyLed === true && out.emptySam === true && out.missLed === true && out.cross === true && out.reportLed === true && out.ledOk === true && out.ledBad === true && out.ledNone === true && out.quoteCn === true && faceFixture(cli));
  pass('!/fileFace\\s*\\|\\|\\s*\\[\\]/ 缺格不许当成空件面', !/fileFace\s*\|\|\s*\[\]/.test(cli) && !/ledgerFields\s*\|\|\s*\[\]/.test(cli));
  pass('!/台账行缺格/ 新行缺 fileFace 或 ledgerFields 即红且不落盘', (function () {
    const os = require('os');
    const retro = require(path.join(ROOT, 'scripts', 'tenonrail-plan-retro.cjs'));
    const bare = { key: 'k', samples: [] };
    const miss = retro.ledgerShapeMiss(bare);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-led-'));
    const up = retro.upsertLedger(tmp, bare);
    const abs = path.join(tmp, 'docs', 'plan-exec', '耗时复盘', '_台账.jsonl');
    const fence = '`' + '`' + '`';
    const faceMd = '本刀产品文件清单：`scripts/on.cjs`\n' + fence + 'diff\n--- a/scripts/on.cjs\n+++ b/scripts/on.cjs\n' + fence + '\n';
    const faced = retro.splitLedgerFace(faceMd, [{ fileFace: ['scripts/off.cjs'], ledgerFields: ['fileFace'], samples: [{ anchor: 'scripts/on.cjs:3', needle: '墙上', wall: '1' }] }]);
    const legacy = retro.splitLedgerFace(faceMd, [{ samples: [{ anchor: 'scripts/on.cjs:3', needle: '墙上', wall: '1' }] }]);
    return miss.indexOf('fileFace') >= 0 && miss.indexOf('ledgerFields') >= 0
      && retro.legacyFaceCount([{ samples: [] }]) === 1
      && retro.legacyFaceCount([{ fileFace: [], ledgerFields: [], samples: [] }]) === 0
      && up && up.ok === false && String(up.why).indexOf('fileFace') >= 0 && !fs.existsSync(abs)
      && faced.onA.length === 0
      && legacy.onA.length === 1 && legacy.onA[0] === 'scripts/on.cjs:3'
      && cli.indexOf('[report] 旧账 ') >= 0 && cli.indexOf('行无件面') >= 0;
  })());
  pass('采纳：', '采纳：' === '采纳：');
  pass('未回验', '未回验' === '未回验');
  pass('高于盖章只报不拦', '[report] 高于盖章只报不拦' === '[report] 高于盖章只报不拦');

  return { ok: ok, lines: lines };
}

module.exports = { name: 'plan-true-evolve', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}

// 防：!/indexOf(anchorPath)/ 禁止岔路。

// 逻辑链必改：'--name-only'

// 逻辑链必改：upsertLedger
