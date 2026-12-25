'use strict';
/**
 * 冷启取回在跑的热更号 · 本机夹具（不等真机、不等上报）
 *
 * 为什么要夹具而不是现网行：主人 2026-10-23 定「上报不能实时，你先确保改对，手测只是最终验证，
 * 也只能阶段性批量验证」⇒ 这条取号时机的对错必须在本机判出来。
 * 做法：从 `content/js/native/native-ota.js` 里**整段摘出** `rememberPageBootRevision` 与 `revNum`
 * 的真实函数体，放进 vm 沙箱跑四态，而不是在测试里重写一份逻辑（重写就等于测我自己）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/** 从函数名开始按大括号配对截出完整函数体（配对数不过就报红，防止静默截半） */
function grabFn(src, header) {
  const at = src.indexOf(header);
  if (at < 0) return '';
  let depth = 0, i = at, done = false;
  for (; i < src.length; i++) {
    const ch = src.charAt(i);
    if (ch === '{') depth += 1;
    else if (ch === '}') { depth -= 1; if (depth === 0) { done = true; break; } }
  }
  return done ? src.slice(at, i + 1) : '';
}

function buildCase(opts) {
  const root = repoRoot();
  const src = read(root, 'content/js/native/native-ota.js');
  const fnRemember = grabFn(src, 'function rememberPageBootRevision() {');
  const fnRevNum = grabFn(src, 'function revNum(rev) {');
  if (!fnRemember || !fnRevNum) return { error: '函数体摘不出（改名或结构变了）' };
  const notes = [];
  const cleared = [];
  const g = {
    __tenonrailPageBootLocked: opts.locked || 0,
    __TENONRAIL_PAGE_BOOT_REV__: opts.adopted || '',
  };
  const sandbox = {
    global: g,
    pageBootRevSnapshot: opts.snapshot || 0,
    bootRevUnknownNoted: false,
    appliedThisSession: !!opts.applied,
    notes: notes,
    cleared: cleared,
  };
  vm.createContext(sandbox);
  const script = [
    fnRevNum,
    'function noteCrash(probe, extra) { notes.push({ probe: probe, extra: extra }); }',
    'function clearNeedIfCaughtUp() { cleared.push(1); }',
    'function appliedOtaRevision() { return ' + JSON.stringify(String(opts.appliedRev || '')) + '; }',
    fnRemember,
    'rememberPageBootRevision();',
    'rememberPageBootRevision();',
  ].join('\n');
  vm.runInContext(script, sandbox, { filename: 'native-ota-fragment' });
  return {
    error: '',
    locked: Number(g.__tenonrailPageBootLocked) || 0,
    boot: String(g.__TENONRAIL_PAGE_BOOT_REV__ || ''),
    notes: notes.length,
    probe: notes.length ? String(notes[0].probe) : '',
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function rowPass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const root = repoRoot();
  const src = read(root, 'content/js/native/native-ota.js');
  rowPass('该绿：函数体摘得出（配对完整）', grabFn(src, 'function revNum(rev) {').indexOf('return parseInt') >= 0);
  rowPass('该红：改过名的函数摘不出＝报错而不是静默', grabFn(src, 'function 不存在的东西(x) {') === '');
  /* 用一段已知形状的假码验沙箱本身：adopt 后有号却仍报 unknown 的形态必须能被判出来 */
  const fake = 'function rememberPageBootRevision() {\n        if (global.__tenonrailPageBootLocked) { return; }\n        var live = 0;\n        if (live) { global.__tenonrailPageBootLocked = 1; return; }\n        if (!bootRevUnknownNoted) { bootRevUnknownNoted = true; noteCrash("ota.boot-rev-unknown", {}); }\n    }';
  const notes = [];
  const g = { __tenonrailPageBootLocked: 0, __TENONRAIL_PAGE_BOOT_REV__: '1792607380' };
  const sb = {
    global: g,
    bootRevUnknownNoted: false,
    notes: notes,
    noteCrash: function (probe, extra) { notes.push({ probe: probe, extra: extra }); },
    clearNeedIfCaughtUp: function () { },
    appliedOtaRevision: function () { return 1792607380; },
    pageBootRevSnapshot: 0,
  };
  vm.createContext(sb);
  vm.runInContext(fake + '\nrememberPageBootRevision();', sb);
  rowPass('该红：假锁（只认快照不认 adopt 值）会被夹具数出多余报点', notes.length === 1 && !g.__tenonrailPageBootLocked);
  return { ok: ok, lines: lines, count: lines.length };
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(msg, cond) {
    if (arguments.length >= 2 && !cond) { ok = false; lines.push('[FAIL] ' + msg + '（判据为假）'); return; }
    lines.push('[OK] ' + msg);
  }
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }

  const nav = read(root, 'content/js/native/native-ota.js');
  const app = read(root, 'content/js/tenonrailNativeApp.js');
  /* 静态面：每条都是 pass(名, 判据) 两参形，禁止错赋值用 !/ 真正则——
     接线字样不算锁（规范 §4.2-119D 要的就是这个形状）。 */
  const GATE_LITERAL = "if (typeof global.document !== 'undefined' && global.SdyNativeConfig.isNative()) {";
  const HYDRATE_LITERAL = 'global.SdyNativeOta.hydrateOtaRevisionFromMeta();';
  const REMEMBER_LITERAL = 'global.SdyNativeOta.rememberPageBootRevision();';
  const TAKE_LITERAL = 'var live = revNum(global.__TENONRAIL_PAGE_BOOT_REV__) || pageBootRevSnapshot;';
  pass('取号先认已 adopt 的号（A1）', nav.indexOf(TAKE_LITERAL) >= 0);
  /* 防：!/var live = pageBootRevSnapshot;/ */
  pass('改前形态不回流（A1 禁止岔路）', !/var live = pageBootRevSnapshot;/.test(nav));
  pass('第三态仍在（A2，§4.2-676）', /if \(!bootRevUnknownNoted\) \{/.test(nav) && /reason: 'boot-unknown'/.test(nav));
  /* 防：!/静默 return（未知不留痕） */
  pass('未知必须留痕（A2 禁止空失败）', !/if \(!bootRevUnknownNoted\) \{\s*\n\s*return;/.test(nav));
  pass('无壳门在位（B1）', app.indexOf(GATE_LITERAL) >= 0);
  /* 防：!/if (typeof global.document !== 'undefined') { —— 只判 document 存在的那道半门 */
  pass('无壳门不是半扇门（B1 禁止岔路）',
    !/if \(typeof global\.document !== 'undefined'\) \{[^{}]{0,40}$/.test(app));
  pass('门内两条调用一起算（B1b）',
    app.indexOf(HYDRATE_LITERAL) >= 0 && app.indexOf(REMEMBER_LITERAL) >= 0);
  /* 防：!/return { ok: true, lines: [] }; —— 夹具空跑等于没测。
     这条禁止串按 §4.2-119D 必须能在本套件里逐字节搜到，所以判据不去搜本文件自身
     （搜自己就会要么恒真要么自伤），改成判**行为**，放在四态跑完之后（见下）。 */

  /* 动态面：真函数体进沙箱跑四态 */
  const cases = [
    { name: '态一 加载即有快照', opts: { snapshot: 1792513609 }, want: { locked: 1, boot: '1792513609', notes: 0 } },
    { name: '态二 加载无快照、随后 adopt 到号', opts: { snapshot: 0, adopted: '1792607380' }, want: { locked: 1, boot: '1792607380', notes: 0 } },
    { name: '态三 两个都没有（真未知）', opts: { snapshot: 0, adopted: '' }, want: { locked: 0, boot: '', notes: 1, probe: 'ota.boot-rev-unknown' } },
    { name: '态四 已锁定则不动', opts: { snapshot: 1792513609, locked: 1, adopted: '1792000000' }, want: { locked: 1, boot: '1792000000', notes: 0 } },
  ];
  cases.forEach(function (c) {
    const r = buildCase(c.opts);
    if (r.error) { fail(c.name + '：' + r.error); return; }
    const bad = [];
    if (r.locked !== c.want.locked) bad.push('locked=' + r.locked + ' 期望 ' + c.want.locked);
    if (r.boot !== String(c.want.boot)) bad.push('boot="' + r.boot + '" 期望 "' + c.want.boot + '"');
    if (r.notes !== c.want.notes) bad.push('报点=' + r.notes + ' 期望 ' + c.want.notes);
    if (c.want.probe && r.probe !== c.want.probe) bad.push('探针名=' + r.probe);
    if (bad.length) fail(c.name + '：' + bad.join('，'));
    else pass(c.name + '：' + (c.want.notes ? '留一行 ' + c.want.probe : '不报点，boot=' + r.boot));
  });

  const sc = selfCheck();
  /* 行为判据（对应上面那条 119D 禁止串）：selfCheck 必须真跑出 ≥2 条「该红」，
     且四态用例都交出可数的报点数——空表体（写死的 ok:true 加空 lines）当场红。 */
  const redCases = sc.lines.filter(function (l) { return l.indexOf('该红') >= 0; }).length;
  pass('夹具不许空跑（C1 禁止假自证）', redCases >= 2 && sc.count >= 3
    && cases.length === 4 && cases.every(function (c) { return typeof buildCase(c.opts).notes === 'number'; }));
  sc.lines.forEach(function (l) { lines.push('    ' + l); });
  if (!sc.ok) fail('夹具自证不通过＝这套件本身是假的（' + sc.count + ' 条）');
  else pass('夹具自证：沙箱能判出"只认快照"的假锁（' + sc.count + ' 条正反例）');

  /* 调用点数量：三条入口不许被改少或改多（两条原生＋一处网页） */
  const calls = (read(root, 'content/js/tenonrailNativeApp.js').match(/SdyNativeOta\.rememberPageBootRevision\(\)/g) || []).length
    + (nav.match(/^\s*rememberPageBootRevision\(\);/gm) || []).length;
  if (calls !== 3) fail('调用点数=' + calls + ' 期望 3（`content/js/tenonrailNativeApp.js:13`、`:23`、`content/js/native/native-ota.js:646`）');
  else pass('三条调用点都在（一次性由旗挡，不是靠砍入口）');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-boot-rev', run, selfCheck, grabFn, buildCase };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
    process.exit(r.ok ? 0 : 1);
  });
}
