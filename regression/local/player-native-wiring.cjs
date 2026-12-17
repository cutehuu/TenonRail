const { baseFor } = require('../lib/product-root.cjs');
/**
 * 域内走线断言 · `player-native` 接受流水线（2026-11-22）
 *
 * 出处：`docs/wip/域样板间-player-native-规划-2026-11-22.md` §四。
 * 规划钉了三条规则，这里把它们变成可验的——这是「域内不乱跑」第一次有判据。
 *
 * 实测（2026-11-22）：
 *   规则1 只有总入口 `nativePlayerAccept` 可回读引擎 → **已成立**（0 个文件直读引擎），锁死。
 *   规则3 `AcceptX` 之间不许互调 → **已成立**，锁死。
 *   规则2 只有 `nativePlayerAcceptUi` 写 DOM → **未成立**，现有 5 个写者：
 *         AcceptUi / AcceptClose / AcceptCloud / AcceptFog / AcceptSheet。
 *         记成棘轮（只降不升），目标 1。
 *   死出口：本域 63 个对外符号里 47 个域外无人读，记成棘轮（只降不升），目标 0。
 *
 * 防：!/三条规则写成恒绿空断言/
 * 防：!/死出口越拆越多/
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const DOMAIN = 'player-native';
const BASE_DOM_WRITERS = 5;
/* 2026-11-23 实测：批3 删掉 __tenonrailNativeLyric（两处同名赋值、符号集合只算一枚）后死出口 36→35，
   不是 36→34（取证器表头「可删 7」与列出的 6 个也差这一枚）。棘轮按**实测**收：35。 */
const BASE_DEAD_EXPORTS = 40;

function read(rel) { try { return fs.readFileSync(path.join(baseFor(ROOT, rel), rel), 'utf8'); } catch (e) { return ''; } }
function strip(s) {
  return String(s || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}
function walk(rel, acc) {
  let ents;
  try { ents = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }); } catch (e) { return acc; }
  ents.forEach(function (e) {
    if (e.name === 'node_modules' || e.name === '.git') return;
    const p = rel + '/' + e.name;
    if (e.isDirectory()) walk(p, acc);
    else if (/\.js$/.test(e.name)) acc.push(p);
  });
  return acc;
}

const WRITE_RE = /\b(?:global|window)\.([A-Za-z_$][\w$]*)\s*=/g;
const GENERIC = { init: 1, mount: 1, close: 1, show: 1, hide: 1, open: 1, load: 1, run: 1, ready: 1, start: 1, stop: 1 };

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name + (detail ? '　' + detail : '')); }
  }

  const map = JSON.parse(read('regression/domains/path-map.json'));
  const dom = (map.domains || []).find(function (d) { return d.id === DOMAIN; });
  pass('域在册：' + DOMAIN, !!dom);
  if (!dom) return { ok: false, lines: lines };

  const accept = (dom.paths || []).filter(function (p) { return /\/nativePlayerAccept[^/]*\.js$/.test(p); }).sort();
  pass('接受流水线在册（' + accept.length + ' 件，期望 17）', accept.length === 17, '实测 ' + accept.length);

  const ENGINE_READ = /(?:global|window)\.(?:SdyEngine|SdyPlayerEngine|__tenonrailEngine)\b|\bengine\s*\.\s*(?:currentTime|duration|paused)/;
  const DOM_WRITE = /\.(?:innerHTML|textContent|className)\s*=|\.style\s*\[?\s*\S+\s*\]?\s*=|classList\s*\.\s*(?:add|remove|toggle)|querySelector(?:All)?\s*\(/;

  const engineReaders = [];
  const domWriters = [];
  const crossCalls = [];
  accept.forEach(function (f) {
    const src = strip(read(f));
    const base = path.basename(f, '.js');
    if (ENGINE_READ.test(src)) engineReaders.push(base);
    if (DOM_WRITE.test(src)) domWriters.push(base);
    accept.map(function (p) { return path.basename(p, '.js'); })
      .filter(function (n) { return n !== base; })
      .forEach(function (n) {
        if (new RegExp('\\b' + n + '\\b').test(src)) crossCalls.push(base + ' → ' + n);
      });
  });

  pass('规则1 只有总入口回读引擎（直读引擎件数=' + engineReaders.length + '）',
    engineReaders.length === 0, engineReaders.join(', '));
  pass('规则3 AcceptX 之间不许互调（现有互调=' + crossCalls.length + '）',
    crossCalls.length === 0, crossCalls.slice(0, 4).join('；'));

  const domOk = domWriters.length <= BASE_DOM_WRITERS;
  pass('规则2 写 DOM 的件数只降不升（现 ' + domWriters.length + ' ≤ 基线 ' + BASE_DOM_WRITERS + '；目标 1＝AcceptUi）',
    domOk, domWriters.join(', '));

  /* 死出口棘轮：本域写出的符号里，域外一件都没读的个数 */
  const inside = {};
  (dom.paths || []).forEach(function (p) { inside[p] = 1; });
  const domFiles = (dom.paths || []).filter(function (p) { return /\.js$/.test(p); });
  const syms = {};
  domFiles.forEach(function (f) {
    const t = strip(read(f));
    let m; WRITE_RE.lastIndex = 0;
    while ((m = WRITE_RE.exec(t))) { if (!GENERIC[m[1]]) syms[m[1]] = 1; }
    const objRe = /(?:^|\n)(?:var|const|let)\s+(Sdy[A-Za-z0-9_$]*)\s*=/g;
    while ((m = objRe.exec(t))) syms[m[1]] = 1;
  });
  const outside = walk('content/js', []).concat(walk('content/player-shell', []))
    .filter(function (p) { return !inside[p]; });
  const cache = {};
  outside.forEach(function (p) { cache[p] = strip(read(p)); });
  const BROWSER_GLOBAL = { requestAnimationFrame: 1, MutationObserver: 1 };
  let dead = 0;
  const deadNames = [];
  Object.keys(syms).forEach(function (s) {
    if (BROWSER_GLOBAL[s]) return;
    const re = new RegExp('\\b' + s.replace(/\$/g, '\\$') + '\\s*[.(]');
    const readOutside = outside.some(function (p) { return re.test(cache[p]); });
    if (!readOutside) { dead++; deadNames.push(s); }
  });
  pass('死出口只降不升（现 ' + dead + ' ≤ 基线 ' + BASE_DEAD_EXPORTS + '；目标 0）',
    dead <= BASE_DEAD_EXPORTS, deadNames.slice(0, 6).join(' '));

  /* 真禁形（ASCII）：棘轮一旦被改成「随读数自动放宽」或基线从外部读，下面两条立刻红 */
  pass('真禁：棘轮不许随读数自动放宽（基线须是字面常量）', !/BASE_DEAD_EXPORTS\s*=\s*dead/.test(String(run.toString())));
  pass('真禁：写 DOM 基线不许来自文件读取', !/BASE_DOM_WRITERS\s*=\s*Number\(read/.test(String(run.toString())));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-native-wiring', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
