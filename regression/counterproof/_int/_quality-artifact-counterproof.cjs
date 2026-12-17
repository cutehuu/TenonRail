#!/usr/bin/env node
'use strict';
/**
 * 质量判据「产物豁免 / 基线跟账」的反证（2026-11-11 根因级）
 *   node docs/wip/_int/_quality-artifact-counterproof.cjs
 *
 * 反的是什么（这两条都是白天刚犯过、晚上又犯一次的老病）：
 *   1. 产物豁免写成**枚举文件名**——新增一个构建产物就漏，被当手写代码审出 stmt-pack；
 *   2. 质量基线只能人手 --write-baseline——「改好了但忘了更新基线」周期性把发版拦下来。
 *
 * 本件不读源码字符串，而是**直接调真函数**：谁把规则改回枚举、谁把自动跟账的范围放宽，
 * 这里当场红。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };
const q = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-quality-metrics.cjs'));

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 300) : '')); }
}

/* ---------- 1. 产物豁免：规则级，不是枚举 ---------- */
const ART = [
  'content/js/vue-islands/about-island.js',
  'content/js/vue-islands/contact-island.js',
  'content/js/vue-islands/settings-main-island.js',
  'content/js/vue-islands/vue-runtime.js',
  /* 下面这个是关键：一个**今天不存在**的产物名。枚举式写法必然漏，规则式写法必须认。 */
  'content/js/vue-islands/chunk-9f2a1b.js',
  'content/js/vue-islands/vendor-shared.mjs.js',
];
const HAND = [
  'content/js/vue-islands/bridge.js',
  'content/js/vue-islands/island-host.js',
  'content/js/vue-islands/about-host.js',
  'content/js/vue-islands/contact-host.js',
  'content/js/vue-islands/contact-bridge.js',
  'content/js/vue-islands/settings-main-bridge.js',
];
const PLAIN = [
  'content/js/tenonrailProfileAdminUsers.js',
  'content/player-shell/full/full-player-share.js',
  'includes/tenonrail_share_meta.php',
];

ok('A1 产物目录下的构建产物全部豁免（含今天还不存在的 chunk 名）',
  ART.every(function (f) { return q.isModernPackArtifact(f) === true; }),
  ART.filter(function (f) { return q.isModernPackArtifact(f) !== true; }).join(', '));
ok('A2 产物目录里的**手写件**不被误伤（宿主/bridge/工厂仍按手写代码审）',
  HAND.every(function (f) { return q.isModernPackArtifact(f) === false; }),
  HAND.filter(function (f) { return q.isModernPackArtifact(f) !== false; }).join(', '));
ok('A3 产物目录之外的手写文件一律不算产物（不许把整棵 content 当产物放过）',
  PLAIN.every(function (f) { return q.isModernPackArtifact(f) === false; }),
  PLAIN.filter(function (f) { return q.isModernPackArtifact(f) !== false; }).join(', '));

/* ---------- 2. 产物不进质量棘轮 ---------- */
const map = { domains: [] };
ok('A4 产物不进质量棘轮（否则打包器重建一次数字就变，基线永远追不上）',
  ART.every(function (f) { return q.isRatchetRel(f, map) === false; })
  && HAND.every(function (f) { return q.isRatchetRel(f, map) === true; }),
  ART.filter(function (f) { return q.isRatchetRel(f, map) !== false; }).join(', '));

let baseCount = 0, baseArtifact = [];
try {
  const b = JSON.parse(read(q.BASELINE_REL));
  const ks = Object.keys(b.files || {});
  baseCount = ks.length;
  baseArtifact = ks.filter(function (k) { return q.isModernPackArtifact(k); });
} catch (eBase) { baseCount = 0; }
ok('A5 现网基线里没有任何产物条目（978 件全是手写/真实源码）',
  baseCount > 500 && baseArtifact.length === 0,
  'count=' + baseCount + ' artifact=' + baseArtifact.slice(0, 3).join(','));

/* ---------- 3. 基线自动跟账：只许「账本没跟上」三类 ---------- */
const C = q.COPY;
const safe = [
  [C.missing + 'a.js'],
  [C.stale + 'b.js'],
  [C.leftover + 'c.js'],
  [C.missing + 'a.js', C.stale + 'b.js', C.leftover + 'c.js'],
];
const unsafe = [
  [C.grow + 'd.js 行10>5'],
  [C.newGod + 'e.js 行2000 函数块300'],
  [C.raise + 'f.js'],
  [C.mismatch + 'g.js'],
  [C.grow + 'd.js', C.stale + 'b.js'],
  [C.newGod + 'e.js', C.missing + 'a.js'],
];
ok('A6 三类「账本没跟上」（缺件/上升/残留）允许自动重写',
  safe.every(function (f) { return q.isSafeToRewrite(f) === true; }),
  JSON.stringify(safe.filter(function (f) { return q.isSafeToRewrite(f) !== true; })));
ok('A7 四类「质量真的变了」（下降/新巨石/上调/不一致）一律拒绝，且一票否决',
  unsafe.every(function (f) { return q.isSafeToRewrite(f) === false; }),
  JSON.stringify(unsafe.filter(function (f) { return q.isSafeToRewrite(f) !== false; })));
ok('A8 空清单不触发重写（没有红就不该动基线）', q.isSafeToRewrite([]) === false);

/* ---------- 4. 挂载：自动跟账必须在判红那条之前 ---------- */
const orch = read('scripts/deploy-orchestrator.cjs');
/* 2026-11-12：两遍合并成一遍。
   原先跑两次同一份扫描（约 390 秒），靠「第二遍」判红；合并之后判红只剩一个点，
   所以这里换一条更硬的判据：**不安全重写时不许清空 ratchetFails**。
   顺序断言（iBase < iScan）在合并后必然为假，替掉它的是「一次调用同时带两个旗」。

   为什么这条比顺序更重要：顺序错了只是白跑；
   而清空红点等于「自动跟账把真下降修没了」—— 那才是这套棘轮最怕的事。

   counterproof-callsite-drift：判据跟发版链真入口，不认过期单文件锚。
   2026-11-24（85992459b）：这道质量棘轮门从编排器 qa_local 挪到 preflight（源码侧红线），
   A9 却还只读编排器 ⇒ 判据指着一个已经搬走的调用点，成了假红（修红单 heal-loop-exhausted 那次）。
   口径不变：发版链里必须存在「一次调用同时带 --write-baseline-if-better 与 --strict」的判红点。 */
const gateSrc = orch + '\n' + read('scripts/tenonrail-deploy-preflight.cjs');
/* 2026-11-24：preflight 用 node([...]) 数组实参，旧正则只认 `'…cjs','--changed'` 串写 ⇒ 假红。 */
function oneQualityScanCall(body) {
  const src = String(body || '');
  const re = /tenonrail-quality-scan\.cjs[\s\S]{0,240}?--write-baseline-if-better[\s\S]{0,120}?--strict|tenonrail-quality-scan\.cjs[\s\S]{0,240}?--strict[\s\S]{0,120}?--write-baseline-if-better/g;
  return re.test(src);
}
const oneCall = oneQualityScanCall(gateSrc);
ok('counterproof-callsite-drift A9 发版链一次调用同时带「自动跟账」与「严格判红」（合并后只剩一个判红点）',
  oneCall,
  '发版链（编排器 + preflight）里没找到同时带两个旗的 quality-scan 调用');

const proof = require(path.join(ROOT, 'regression/local/quality-scan.cjs')).baselineScanEvidence(ROOT);
ok('A9b 实际扫描遇到缺登记混合真下降时拒绝，Git 和基线字节保持原样', proof.rejected, proof.detail);
ok('A9c 去掉下降后，同一个缺登记由实际扫描登记到 HEAD', proof.accepted, proof.detail);

/* ---------- 5. 册的 live 声明被强制 ---------- */
const cps = read('scripts/tenonrail-counterproof-all.cjs');
ok('A10 反证册 --check 强制每件 active 显式声明 live（false 必须带 live_why）',
  cps.indexOf('live_why') >= 0 && cps.indexOf("typeof x.live !== 'boolean'") >= 0);
let led = null;
try { led = JSON.parse(read('docs/wip/_int/_counterproof-ledger.json')); } catch (e) { led = null; }
ok('A11 现网册每件 active 都已声明 live，且 live:false 都写了理由',
  !!led && (led.active || []).every(function (x) {
    return typeof x.live === 'boolean' && (x.live === true || String(x.live_why || '').trim().length >= 10);
  }));
ok('A12 本件已登记进册（active 且 live:true）',
  !!led && (led.active || []).some(function (x) {
    return x.file === '_quality-artifact-counterproof.cjs' && x.live === true;
  }));

console.log('[反证] ' + (bad === 0 ? '全部通过' : bad + ' 条失败') + '／共 ' + total + ' 条');
process.exit(bad === 0 ? 0 : 1);
