'use strict';
/* 防：!/known-red/；防：!/未注册/；防：!/songdu\.yun/（改写后不得仍指死域） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const ENGINE = 'content/js/tenonrailThemeEngine.js';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function grab(src, name) {
  var i = String(src).indexOf('function ' + name + '(');
  if (i < 0) return '';
  var d = 0;
  for (var j = i; j < String(src).length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (!d) return String(src).slice(i, j + 1); }
  }
  return '';
}
function constLine(src) {
  var s = String(src);
  var i = s.indexOf('var DEAD_SKIN_HOST = ');
  if (i < 0) return '';
  var j = s.indexOf(';', i);
  return j > i ? s.slice(i, j + 1) : '';
}
function load(src) {
  var head = constLine(src);
  if (!head) return null;
  var code = head + '\n' + grab(src, 'bareItemUrl') + '\n' + grab(src, 'sameSiteSkinUrl');
  if (code.indexOf('function sameSiteSkinUrl') < 0) return null;
  return new Function('siteBase', code + '\nreturn sameSiteSkinUrl;')(function () { return 'https://example.com/your-project'; });
}
function judge(s) {
  var t = String(s), f = [];
  if (t.indexOf('var DEAD_SKIN_HOST = /^https?:') < 0) f.push('缺 DEAD_SKIN_HOST 定义');
  if (t.indexOf('.replace(DEAD_SKIN_HOST, siteBase() + \'/skins/\')') < 0) f.push('缺死域改写');
  return f;
}
function judgeBaseline(src) {
  const data = JSON.parse(String(src));
  const list = (data && data.knownRed) || [];
  if (!Array.isArray(list)) return ['known-red 不是数组'];
  const bad = list.filter(function (x) { return !x || !x.id || !x.check || !x.evidence || !x.expires; });
  if (bad.length) return ['known-red 条目缺编号/证据/到期'];
  const reentry = list.filter(function (x) { return x && (x.id === 'A13' || x.check === 'preview-cover-invisible'); });
  return reentry.length ? ['A13 known-red 回潮'] : [];
}
async function run() {
  const lines = []; let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const src = read(ENGINE);
  pass('X1 源码含死域改写', judge(src).length === 0);
  pass('X2 负向：空源码红', judge('').length > 0);
  const fn = load(src);
  const rewritten = fn ? String(fn('https://example.invalid/skins/previews/yuetan.jpg')) : '';
  pass('X3 example.invalid 改写到 siteBase', rewritten === 'https://example.com/your-project/skins/previews/yuetan.jpg');
  pass('L2 禁 改写后仍指死域', !/songdu\.yun/.test(rewritten));
  pass('L2 禁 改写空返回', rewritten.length > 0 && !/undefined/.test(rewritten));
  const legacy = fn ? String(fn('https://example.com/skins/thumbs/yuetan.jpg')) : '';
  pass('X4 旧 example.com 仍归一到 siteBase', legacy === 'https://example.com/your-project/skins/thumbs/yuetan.jpg' && !/songduke\.com\/skins\/thumbs/.test(legacy));
  pass('X5 known-red 退场且不回潮', judgeBaseline(read('regression/domains/ui-smoke-baseline.json')).length === 0);
  pass('X6 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/a13-immersive-cover.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/a13-immersive-cover', run: run, judge: judge, judgeBaseline: judgeBaseline };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
