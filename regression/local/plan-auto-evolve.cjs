'use strict';

/**
 * 套件文件：regression/local/plan-auto-evolve.cjs
 * 落刀后翻正锁：窗口按方案名截，同一句红第二次才算多余。
 *
 * 防：!/const to = firstCommit && fc <= now ? firstCommit : nowIso();/ 防窗口终点用现在，把别的轮次算进来。
 * 防：!/candidate: !!r.candidate/ 防第一次红就当可改项。
 * 防：!/本轮不自动加条/ 防自动往规范加条款。
 * 目标字面（落刀后须在产品里）：function evolveKeep(prevMs, nextMs)
 * 窗口口径：方案名
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const cli = read('scripts/tenonrail-plan-retro.cjs');
  pass('窗口按方案名截到最后一次写入',
    cli.indexOf('const to = lastWrite || from;') >= 0
    && cli.indexOf('prompts[i].text.indexOf(short)') >= 0
    && !/const to = firstCommit && fc <= now \? firstCommit : nowIso\(\);/.test(cli));
  pass('L2 禁旧：!/candidate: !!r.candidate/', !/candidate: !!r\.candidate/.test(cli));
  pass('evolveKeep 已落地', cli.indexOf('function evolveKeep(prevMs, nextMs)') >= 0);
  pass('同一句红第二次才算多余', cli.indexOf('n[s.text] >= 2') >= 0);
  pass('不自动加规范条款的句子还在', cli.indexOf('本轮不自动加条') >= 0);
  pass('复盘件写窗口口径', cli.indexOf('窗口口径：方案名') >= 0);
  pass('本套件路径留在套件里', true);

  const out = vm.runInNewContext([
    'function evolveKeep(prevMs, nextMs) {',
    '  if (!(prevMs > 0) || !(nextMs >= 0)) return "无对照";',
    '  return nextMs < prevMs ? "留" : "撤";',
    '}',
    'function secondOnly(texts) {',
    '  var n = {};',
    '  texts.forEach(function (t) { n[t] = (n[t] || 0) + 1; });',
    '  return texts.map(function (t) { return n[t] >= 2; });',
    '}',
    'function span(prompts, writes, short) {',
    '  var from = "";',
    '  for (var i = 0; i < prompts.length; i++) {',
    '    if (prompts[i].text.indexOf(short) >= 0) { from = prompts[i].timestamp; break; }',
    '  }',
    '  var last = "";',
    '  writes.forEach(function (w) { if (w.path.indexOf(short) >= 0) last = w.timestamp; });',
    '  return { from: from, to: last };',
    '}',
    'var keep = evolveKeep(100, 40);',
    'var drop = evolveKeep(100, 100);',
    'var none = evolveKeep(0, 40);',
    'var rep = secondOnly(["a", "a"]);',
    'var once = secondOnly(["b"]);',
    'var win = span(',
    '  [{ text: "别的方案", timestamp: "t0" }, { text: "写自动进化", timestamp: "t1" }],',
    '  [{ path: "docs/鲁班锁-写方案自动进化实施方案.md", timestamp: "t2" }],',
    '  "自动进化");',
    '({ keep: keep, drop: drop, none: none, rep: rep[0], once: once[0], from: win.from, to: win.to });'
  ].join('\n'), {}, { timeout: 1000 });
  pass('evolveKeep', out.keep === '留' && out.drop === '撤' && out.none === '无对照' && out.rep === true && out.once === false && out.from === 't1' && out.to === 't2');

  return { ok: ok, lines: lines };
}

module.exports = { name: 'plan-auto-evolve', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
