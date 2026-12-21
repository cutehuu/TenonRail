#!/usr/bin/env node
'use strict';

/**
 * tenonrail-suite-machine —— 套件机（2026-11-20）
 *
 * 主人原话（2026-11-20 01:11）：
 *   「能不能不在提交时才检查，而是写的时候就有一套完整的制度来引导，确保一开始写就是对的。
 *     有没有必要加一个套件机，像写稿机一样，让做套件的时候一开始就按正确的形状让套长出来，
 *     而不是靠闸去拦，靠自己去记。」
 *
 * 为什么：2026-11-19 一晚，套件这一面出的洞全是「形状错」不是「判据错」——
 *   顶层 process.exit 杀了整批 clean、写稿机焊的半成品假锚、漏写 run.cjs 注册行成孤儿、
 *   闸自己少接一条线（noLabel 死变量）。这些形状错了也能写出来、也能提交，
 *   只是十几分钟后才炸。闸只能事后拦，机器能让它一开始就对。
 *
 * 用法：
 *   node scripts/tenonrail-suite-machine.cjs --seed <name> --why="<它锁什么、来历>"
 *   node scripts/tenonrail-suite-machine.cjs --check <name>
 *   node scripts/tenonrail-suite-machine.cjs --self-check
 *
 * --seed 一次长四件（人手不碰后三件，所以「忘了写注册行」不存在）：
 *   regression/local/<name>.cjs  骨架（pass(...,false) 占位，必然红）
 *   regression/ci-subset.json    incloud 加一行
 *   regression/suite-labels.json local/<name> 的 always + reads
 *   regression/run.cjs           MODES.local 加 require 行
 *
 * 方案：docs/03-参考-鲁班锁-套件机方案-2026-11-20.md
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const NAME_RE = /^[a-z][a-z0-9-]{2,48}$/;
const RUN_REL = 'regression/run.cjs';
const SUB_REL = 'regression/ci-subset.json';
const LBL_REL = 'regression/suite-labels.json';
const triad = require('./lib/tenonrail-suite-triad.cjs');

function abs(rel) { return path.join(ROOT, rel.split('/').join(path.sep)); }
function readText(rel) {
  const p = abs(rel);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}
function writeSuite(root,rel,text,before) {
  if (!/^regression\/local\/[a-z][a-z0-9-]{2,48}\.cjs$/.test(rel)) throw Error('套件路径不合法');
  const file=path.join(root,rel);
  const read=()=>fs.existsSync(file)?fs.readFileSync(file,'utf8'):null;
  if(read()!==before || (before!==null && (!fs.lstatSync(file).isFile() || fs.statSync(file).nlink!==1)))
    throw Error('套件原件已变化或为链接');
  if(before===text)return;
  const ledger=require('./lib/tenonrail-machine-ledger.cjs');
  fs.writeFileSync(file,text,{encoding:'utf8',flag:before===null?'wx':'w'});
  try {
    if(read()!==text) throw Error('套件写后变化');
    const row=ledger.record(root,before===null?'seed':'apply',rel,{machine:'tenonrail-suite-machine',why:'tenonrail-suite-machine'});
    if(row?.hash!==ledger.hashOfText(text)) throw Error('套件凭据不符');
  } catch(error) {
    if(read()===text) {
      if(before===null) fs.unlinkSync(file);
      else fs.writeFileSync(file,before,'utf8');
    }
    throw error;
  }
}

/* ── 骨架：形状由机器给，判据内容由人填 ───────────────────────────── */
function skeleton(name, why) {
  const iso = new Date().toISOString();
  const L = [];
  L.push("#!/usr/bin/env node");
  L.push("'use strict';");
  L.push('/* tenonrail:suite-machine seed=' + iso + ' */');
  L.push('/**');
  L.push(' * ' + name + ' —— TODO 一句话说清它锁的是什么');
  L.push(' *');
  L.push(' * 来历：' + String(why || 'TODO 谁在什么时候为什么要求这条').replace(/\*\//g, '* /'));
  L.push(' *');
  L.push(' * 填法（机器只给形状，判据内容必须对着现网读）：');
  L.push(' *   · 每条 pass 都要能在现网找到它锁的字面：路径:行号 + 反引号原文');
  L.push(' *   · 至少两条反锁：!/…/.test(源码)，防「把判据改松」这类回潮');
  L.push(' *   · 读不到盘就判红，不许 if (!x) return 静默跳过');
  L.push(' * 收尾：node scripts/tenonrail-suite-machine.cjs --check ' + name);
  L.push(' */');
  L.push('const fs = require(\'fs\');');
  L.push('const path = require(\'path\');');
  L.push("const { repoRoot } = require('../lib/repo-root.cjs');");
  L.push('');
  L.push('const ROOT = repoRoot();');
  L.push('');
  L.push('function read(rel) {');
  L.push('  const p = path.join(ROOT, String(rel).replace(/\\\\/g, path.sep));');
  L.push('  if (!fs.existsSync(p)) return null;   /* 读不到返回 null，交判据自己判红 */');
  L.push("  return fs.readFileSync(p, 'utf8');");
  L.push('}');
  L.push('');
  L.push('function run() {');
  L.push('  const lines = [];');
  L.push('  let ok = true;');
  L.push('  function pass(name, cond) {');
  L.push("    if (cond) lines.push('[OK] ' + name);");
  L.push("    else { ok = false; lines.push('[FAIL] ' + name); }");
  L.push('  }');
  L.push('');
  L.push('  /* ── 断言槽 1 ────────────────────────────────────────────────');
  L.push('     锁什么：TODO');
  L.push('     现网锚：<path>:<line> `<原文>`');
  L.push('     ---------------------------------------------------------- */');
  L.push("  pass('TODO 断言 1', false);");
  L.push('');
  L.push('  /* ── 反锁 1：不许把判据改松（本件不许静默跳过／写死绿） ── */');
  L.push("  const self = fs.readFileSync(__filename, 'utf8');");
  L.push("  pass('反锁：本件不许 if (!x) return 静默跳过', !/if \\(!\\w+\\) return/.test(self));");
  L.push('');
  L.push('  /* ── 反锁 2：另一形回潮 ────────────────────────────────────── */');
  L.push("  pass('反锁：本件不许把退出码写死为 0', !/process\\.exitCode\\s*=\\s*0/.test(self));");
  L.push('');
  L.push("  return { ok: ok, lines: lines, name: 'local/" + name + "' };");
  L.push('}');
  L.push('');
  L.push("module.exports = { name: 'local/" + name + "', run: run };");
  L.push('');
  L.push('if (require.main === module) {');
  L.push('  const r = run();');
  L.push("  console.log(r.lines.join('\\n'));");
  L.push('  process.exit(r.ok ? 0 : 1);');
  L.push('}');
  return L.join('\n') + '\n';
}


/* ── 预修改负锁：给写稿机 --fill 用（它是唯一该焊套件的地方） ─────────────
   写稿机原来自己拼这段（suiteBody），拼出来的形状有三个真毛病：
     · pass 里 throw（runner 判「异常」不是「FAIL」，clean 里看不见红只看见崩）
     · return { ok: true } 恒真（只要不抛就算过）
     · name 用 slug，可能缺 local/ 前缀
   现在由套件机单点定义形状，写稿机只提供 hits（文件／行号／原文）。 */
function prewriteSkeleton(slug, why, hits) {
  const iso = new Date().toISOString();
  const name = String(slug || '').replace(/^local\//, '');
  const list = (Array.isArray(hits) ? hits : []).filter(function (h) { return h && h.file && h.needle; });
  const L = [];
  L.push('#!/usr/bin/env node');
  L.push("'use strict';");
  L.push('/* tenonrail:suite-machine prewrite seed=' + iso + ' */');
  L.push('/**');
  L.push(' * ' + name + ' —— 预修改负锁（落刀前：现网原文必须还在）');
  L.push(' *');
  L.push(' * 来历：' + String(why || '写稿机 --fill 焊的预修改负锁').replace(/\*\//g, '* /'));
  L.push(' *');
  L.push(' * 翻正锁时机：本刀 --apply 落完之后。翻正＝把每条「仍有现网原文」改成「已是目标形态」，');
  L.push(' *   并重新 --check（node scripts/tenonrail-suite-machine.cjs --check ' + name + '）。');
  L.push(' * 形状由套件机单点给：pass 记结果不抛错、ok 由结果算、name 带 local/、main 保护。');
  L.push(' */');
  L.push("const fs = require('fs');");
  L.push("const path = require('path');");
  L.push("const { repoRoot } = require('../lib/repo-root.cjs');");
  L.push('');
  L.push('const ROOT = repoRoot();');
  L.push('');
  L.push('function read(rel) {');
  L.push('  const p = path.join(ROOT, String(rel).replace(/\\\\/g, path.sep));');
  L.push('  if (!fs.existsSync(p)) return null;');
  L.push("  return fs.readFileSync(p, 'utf8');");
  L.push('}');
  L.push('');
  L.push('function run() {');
  L.push('  const lines = [];');
  L.push('  const results = [];');
  L.push('  function pass(nm, cond) { results.push({ name: nm, ok: !!cond }); }');
  L.push('');
  list.forEach(function (h, i) {
    const v = 's' + i;
    L.push("  /* " + h.file + ':' + (h.line || '?') + ' 预修改负锁 */');
    L.push("  const " + v + " = read(" + JSON.stringify(h.file) + ');');
    L.push('  pass(' + JSON.stringify(h.file + ':' + (h.line || '?') + ' 仍有现网原文（负锁）')
      + ', ' + v + ' !== null && ' + v + '.indexOf(' + JSON.stringify(h.needle) + ') >= 0);');
  });
  L.push('');
  L.push("  const ok = results.every(function (r) { return r.ok; });");
  L.push("  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });");
  L.push("  return { ok: ok, lines: lines, name: 'local/" + name + "' };");
  L.push('}');
  L.push('');
  L.push("module.exports = { name: 'local/" + name + "', run: run };");
  L.push('');
  L.push('if (require.main === module) {');
  L.push('  const r = run();');
  L.push("  console.log(r.lines.join('\\n'));");
  L.push('  process.exit(r.ok ? 0 : 1);');
  L.push('}');
  return L.join('\n') + '\n';
}

/* ── 三道账：seed 同笔做完，人手不碰 ─────────────────────────────── */
function registerSubset(name) {return triad.registerSubset(ROOT,name).err;}
function registerLabel(name,always) {return triad.registerLabel(ROOT,name,always).err;}
function registerRunner(name) {return triad.registerRunner(ROOT,name).err;}

/* ── --check：六项验形（判形状，不判内容对错） ───────────────────── */
/* 三道账只读一次：--next 要遍扫 500+ 件，每件重读 ci-subset/labels/run.cjs 会拖成几十秒。 */
function loadCtx() {
  let sub = {};
  try { sub = JSON.parse(readText(SUB_REL) || '{}'); } catch (e) { sub = {}; }
  let lbl = {};
  try { lbl = JSON.parse(readText(LBL_REL) || '{}'); } catch (e) { lbl = {}; }
  return { sub: sub, lbl: lbl, runner: readText(RUN_REL) || '' };
}

function checkShape(name, ctx) {
  const c = ctx || loadCtx();
  const rel = 'regression/local/' + name + '.cjs';
  const src = readText(rel);
  const rows = [];
  const NAME = name;
  if (src === null) {
    return [{ ok: false, msg: '文件不存在：' + rel,
      next: 'node scripts/tenonrail-suite-machine.cjs --seed ' + NAME + ' --why="<它锁什么、来历>"' }];
  }

  /* 1 形态 */
  const hasExport = new RegExp("module\\.exports\\s*=\\s*\\{[^}]*name:\\s*'local/" + name + "'[^}]*run").test(src);
  const hasMain = /require\.main\s*===\s*module/.test(src);
  const topExit = /^process\.exit\(/m.test(src);
  /* 纯模块形态（只导出 run、没有任何顶层执行）也合规——不需要 main 保护。
     危险的是「顶层直接调 run()」和「顶层 process.exit」：前者 require 即执行，后者直接杀进程。 */
  const topRunCall = /^\s*run\(\);?\s*$/m.test(src);
  rows.push({ ok: hasExport,
    msg: '形态：导出 { name, run }（module.exports = { name: \'local/' + name + '\', run }）',
    next: hasExport ? '' : 'node scripts/tenonrail-suite-machine.cjs --repair ' + NAME + '（补 name 前缀；仍不齐就手写 module.exports = { name, run }）' });
  rows.push({ ok: !topExit && (hasMain || !topRunCall),
    msg: '形态：顶层不得 process.exit；顶层调 run() 必须有 require.main 保护（纯模块形态不需要）',
    next: (!topExit && (hasMain || !topRunCall)) ? ''
      : '改文件：去掉顶层 process.exit(…)；顶层 run() 收进 if (require.main === module)' });

  /* 2 三道账 */
  const sub = c.sub || {};
  const inSub = ((sub.incloud || []).concat(sub.localOnly || [])).some(function (x) {
    return String(typeof x === 'string' ? x : (x && (x.path || x.file))) === rel;
  });
  const lbl = c.lbl || {};
  const inLbl = !!(lbl['local/' + name] || lbl[name]);
  const runner = c.runner || '';
  const inRun = runner.indexOf("require('./local/" + name + ".cjs')") >= 0;
  rows.push({ ok: inSub && inLbl && inRun,
    msg: '三道账：ci-subset ' + (inSub ? '有' : '缺') + '／labels ' + (inLbl ? '有' : '缺') + '／run.cjs ' + (inRun ? '有' : '缺') + '（--seed 会一次做齐）',
    next: (inSub && inLbl && inRun) ? '' : 'node scripts/tenonrail-suite-machine.cjs --repair ' + NAME });

  /* 3 反锁 ≥2 条真 !/…/.test( */
  const lockLines = src.split('\n').filter(function (ln) {
    return /^\s*pass\(/.test(ln) && ln.indexOf('!/') >= 0 && ln.indexOf('.test(') >= 0;
  });
  rows.push({ ok: lockLines.length >= 2,
    msg: '反锁：真 !/…/.test( 形 ≥2 条（现读 ' + lockLines.length + ' 条）',
    next: lockLines.length >= 2 ? ''
      : '改文件：补 ≥2 条真反锁，形如 pass(\'<禁形>\', !/<正则>/.test(src))——锁「这个套件防的那件事」' });

  /* 4 无恒真桩 / 无静默跳过 */
  /* 判「禁形」之前先剔掉注释行：骨架头注里就写着「不许 if (!x) return 静默跳过」，
     不剔除的话判据会抓到自己的说明文字（2026-11-20 实测：seed 出来的套件被自己的注释判红）。 */
  const codeLines = src.split('\n').filter(function (ln) {
    const t = ln.trim();
    return !(t.indexOf('*') === 0 || t.indexOf('/*') === 0 || t.indexOf('//') === 0);
  });
  const truthy = codeLines.filter(function (ln) {
    return ln.indexOf('pass(') >= 0 && ln.indexOf('|' + '|') >= 0 && ln.indexOf('true') >= 0;
  });
  const earlyReturn = /if\s*\(!\w[\w.]*\)\s*return/.test(codeLines.join('\n'));
  rows.push({ ok: truthy.length === 0 && !earlyReturn,
    msg: '禁形：无「pass(... ‖ true)」恒真桩、无「if (!x) return」静默跳过',
    next: (truthy.length === 0 && !earlyReturn) ? '' : '改文件：删掉恒真桩与静默跳过（跳过等于假绿）' });

  /* 5 name 与文件名一致 —— 2026-11-25b（全机审查 A1）：原来 ok 恒 true，
     从不验证 exports 的 name 真等于文件名。复用第 1 条已解析出的 hasExport（它真比对
     `name: 'local/<文件名>'`），恒真项变成真验形。 */
  rows.push({ ok: hasExport === true,
    msg: '命名：文件 ' + rel + ' 与 exports.name local/' + name + ' 一致' + (hasExport ? '' : '（实测不一致）'),
    next: hasExport ? '' : 'node scripts/tenonrail-suite-machine.cjs --repair ' + NAME + '（补 name 前缀）' });

  /* 6 pass 须在 run 内（防 uncaught results） */
  const passScope = require('./lib/tenonrail-suite-pass-scope.cjs').diagnosePassScope(src);
  rows.push({ ok: passScope.ok,
    msg: 'pass 作用域：' + (passScope.ok ? '合规' : '顶层 pass 与 run 内 results[] 冲突（会 uncaught results）'),
    next: passScope.ok ? '' : 'node scripts/tenonrail-suite-machine.cjs --repair ' + NAME + '（自动内嵌 pass）' });

  /* 7 空壳不该绿：占位还在就红 */
  const todo = (src.match(/TODO/g) || []).length;
  /* 占位形只认「第二个参数就是裸 false」：pass('…', false)。
     2026-11-20 实测误伤：pass('…', shLib.staleGuard({ stale: false }, false).ok === true)
     这种「参数里含 false)」的合法断言会被判成占位。所以必须整行匹配到 `, false)` 收尾。 */
  const falseSlots = src.split('\n').filter(function (ln) {
    return /^\s*pass\(\s*'[^']*'\s*,\s*false\s*\)\s*;?\s*$/.test(ln)
      || /^\s*pass\(\s*"[^"]*"\s*,\s*false\s*\)\s*;?\s*$/.test(ln);
  });
  rows.push({ ok: todo === 0 && falseSlots.length === 0,
    msg: '填充：没有 TODO 残留（现读 ' + todo + ' 处）、没有 pass(...,false) 占位（现读 ' + falseSlots.length + ' 条）',
    next: (todo === 0 && falseSlots.length === 0) ? '' : '改文件：把占位判据填成真判据（骨架是红的，填完才绿）' });

  return rows;
}


/* ── 落刀机咬合：按稿件点名的套件逐个验形 ───────────────────────────
   稿的「本刀闸/规范文件清单」里点了 regression/local/*.cjs 的，落刀收口时逐个 checkShape。
   不拦落刀（判据内容对不对不是形状能管的），但形状歪了当场报，别等 clean。 */
function doCheckPlan(planRel) {
  const src = readText(planRel);
  if (src === null) {
    console.error('[suite-machine] 稿不存在：' + planRel);
    return 2;
  }
  const line = (src.match(/本刀闸\/规范文件清单[：:]([^\n]*)/) || [, ''])[1];
  const rels = line.match(/regression\/local\/[A-Za-z0-9_.\-]+\.cjs/g) || [];
  if (!rels.length) {
    console.log('[suite-machine] 本刀没有点名 regression/local 套件，跳过形状验');
    return 0;
  }
  let ok = true;
  rels.forEach(function (rel) {
    const name = path.basename(rel).replace(/\.cjs$/i, '');
    const rows = checkShape(name);
    const bad = rows.filter(function (r) { return !r.ok; });
    console.log((bad.length ? '[FAIL] ' : '[OK] ') + rel + (bad.length ? '（' + bad.length + ' 项未齐）' : ' 形状齐'));
    bad.forEach(function (r) { console.log('    - ' + r.msg); });
    if (bad.length) ok = false;
  });
  return ok ? 0 : 1;
}


/* ── --repair：修形状（锁住对的、修错的） ───────────────────────────
   只修「纯形状、无语义风险」的三类，改不了的一律列出来让人改：
     可自动修  ① 三道账缺件（ci-subset／labels／run.cjs）② name 缺 local/ 前缀 ③ 缺机器标记
     只报不改  断言内容、pass 实现语义、反锁条数 —— 这些改错比不改更坏
   幂等：修完再跑一次不会重复改。 */
/* 2026-12-07：标签死键剪枝。口径自限定——键有 reads，且 reads 里每个目标文件都不存在 ⇒ 死键。
   不猜名字、不碰 locks/ 等别的命名空间；只删「指向的 .cjs 已经不在树里」的标签，
   这类键按 s6-impact S6-F2 的定义就是白写。--dry-run 只列不删。 */
function doPruneLabels(dry) {
  const original=readText(LBL_REL);
  let j;
  try { j = JSON.parse(original || '{}'); } catch (e) {
    console.error('[prune-labels] suite-labels 解析失败：' + e.message);
    return 2;
  }
  const dead = [];
  Object.keys(j).forEach(function (k) {
    const reads = ((j[k] && j[k].reads) || []).filter(Boolean);
    if (!reads.length) return;
    const allMissing = reads.every(function (rel) {
      return !fs.existsSync(path.join(ROOT, String(rel).replace(/\\/g, '/')));
    });
    if (allMissing) dead.push(k);
  });
  if (!dead.length) { console.log('[prune-labels] 无死键，未改动'); return 0; }
  dead.forEach(function (k) { console.log('  [删] ' + k + '   reads=' + JSON.stringify(j[k].reads)); });
  if (dry) { console.log('[prune-labels] --dry-run：以上 ' + dead.length + ' 个未落盘'); return 0; }
  dead.forEach(function (k) { delete j[k]; });
  triad.writeText(ROOT, LBL_REL, JSON.stringify(j, null, 2) + '\n',original);
  console.log('[prune-labels] 已删 ' + dead.length + ' 个死键');
  return 0;
}

/* 2026-12-07：把某件迁进 localOnly（例外表机制的唯一施加入口）。
   适用「环境红」——该件在干净库里本就跑不了（依赖未跟踪工作稿/锁等）。
   义务：理由必须写明分类；迁完只留在 localOnly 一处（两桶互斥），total 重算，
   标签 always 同步置 false，避免 clean 仍按 always 跑它。 */
function doSetLocalOnly(name, why) {
  const rel = 'regression/local/' + name + '.cjs';
  let j;
  const original=readText(SUB_REL);
  try { j = JSON.parse(original || '{}'); } catch (e) {
    console.error('[set-local-only] ci-subset 解析失败：' + e.message);
    return 2;
  }
  const key = function (x) { return typeof x === 'string' ? x : ((x && (x.path || x.file)) || ''); };
  j.incloud = (Array.isArray(j.incloud) ? j.incloud : []).filter(function (x) { return key(x) !== rel; });
  j.localOnly = (Array.isArray(j.localOnly) ? j.localOnly : []).filter(function (x) { return key(x) !== rel; });
  j.localOnly.push({ file: rel, reason: why });
  /* --check 用 JSON.stringify 全等比对，scan() 的 localOnly 按文件名升序生成 ⇒ 同序才不算不一致。 */
  j.localOnly.sort(function (a, b) {
    const x = String(key(a)); const y = String(key(b));
    return x < y ? -1 : (x > y ? 1 : 0);
  });
  j.incloud.sort();
  j.total = j.incloud.length + j.localOnly.length;
  triad.writeText(ROOT, SUB_REL, JSON.stringify(j, null, 2) + '\n',original);
  const e2 = registerLabel(name, false);
  if (e2) { console.error('[set-local-only] 标签没写成功：' + e2); return 2; }
  console.log('[set-local-only] 已迁入 localOnly：' + rel + '   reason=' + why);
  console.log('[set-local-only] incloud=' + j.incloud.length + ' localOnly=' + j.localOnly.length + ' total=' + j.total + '；labels always=false');
  return 0;
}

/* 2026-12-07：账本整合回填。audit-machine 判据「旧账稳定历史全量在册」实测有 47 行（>24h）
   在 8 本旧账里有、真相源里没有 ⇒ 整合基线漏了。设计内修法即 books.backfill({})（幂等）。
   该写落在 docs/_机器账本/（ledger 归属），只有控制台令牌下的机器能写。 */
function doBackfillBooks(dry) {
  const books = require('./lib/tenonrail-machine-books.cjs');
  let r;
  try { r = books.backfill({ dry: !!dry }); } catch (e) {
    console.error('[backfill-books] 失败：' + ((e && e.message) || e));
    return 2;
  }
  console.log('[backfill-books] ' + (dry ? '--dry-run：以上为将写入量，未落盘　' : '完成：') + JSON.stringify(r === undefined ? null : r).slice(0, 500));
  return 0;
}

/* 2026-12-07：给卫生债挂防红类。转调 tenonrail-ship-rail 的 setDebtClass（自带类名校验），
   写 docs/plan-exec/发布记录/ship-hygiene.json（ledger 归属，只有控制台令牌下可写）。
   用途：red-prevention-coverage 要求每条卫生债都挂到在册类上，否则软轨债不闭合。 */


function doRepair(name) {
  if(!NAME_RE.test(name || ''))return 2;
  const rel = 'regression/local/' + name + '.cjs';
  let src = readText(rel);
  if (src === null) {
    console.error('[suite-machine] 文件不存在：' + rel);
    return 2;
  }
  const original=src;
  const did = [];
  const manual = [];
  const rebuilt=triad.rebuildSeed(ROOT,name);
  if(rebuilt.length) did.push('根据已提交套件与原表重新生成 '+rebuilt.join('、'));

  /* ① 机器标记 */
  if (!/tenonrail:suite-machine/.test(src.slice(0, 600))) {
    const m = src.match(/^#!.*\n'use strict';\n/);
    if (m) {
      src = src.replace(m[0], m[0] + '/* tenonrail:suite-machine repaired=' + new Date().toISOString() + ' */\n');
      did.push('补机器标记');
    } else {
      manual.push('头注里没有 tenonrail:suite-machine 标记，且找不到 #! / \'use strict\'; 之后的位置');
    }
  }

  /* ② name 缺 local/ 前缀 */
  const nameRe = /module\.exports\s*=\s*\{([^}]*?)\bname:\s*'([^']*)'/;
  const nm = src.match(nameRe);
  if (nm && !/^local\//.test(nm[2]) && String(nm[2]).indexOf('/') < 0) {
    src = src.replace(nm[0], nm[0].replace("name: '" + nm[2] + "'", "name: 'local/" + nm[2] + "'"));
    did.push("name 补前缀：'" + nm[2] + "' → 'local/" + nm[2] + "'");
  } else if (!nm) {
    manual.push('找不到 module.exports = { …, name: … } —— 导出形状要人看');
  }

  /* ①b pass 作用域（优先于写盘，防 require 即崩） */
  const ps = require('./lib/tenonrail-suite-pass-scope.cjs').fixPassScopeSrc(src);
  if (!ps.ok) throw Error(ps.out || 'pass 作用域修复未通过');
  if (!ps.skipped) {
    did.push('pass 内嵌进 run（' + ps.out + '）');
    src = ps.src;
  }
  if (src!==original) writeSuite(ROOT,rel,src,original);

  /* ③ 三道账 */
  const e1 = registerSubset(name); if (e1) manual.push(e1); else did.push('ci-subset 已登记');
  let inLocalOnly = false;
  try {
    const _sub = JSON.parse(readText(SUB_REL) || '{}');
    inLocalOnly = (_sub.localOnly || []).some(function (x) {
      return (typeof x === 'string' ? x : ((x && (x.path || x.file)) || '')) === rel;
    });
  } catch (e) { /* 解析不了就按常跑处理 */ }
  const e2 = registerLabel(name, !inLocalOnly);
  if (e2) manual.push(e2); else did.push('labels 已登记' + (inLocalOnly ? '（always=false）' : ''));
  const e3 = registerRunner(name); if (e3) manual.push(e3); else did.push('run.cjs 注册行已补');

  /* ④ 报出「机器不敢改」的 */
  const rows = checkShape(name);
  rows.forEach(function (r) {
    if (r.ok) return;
    if (r.msg.indexOf('形态：顶层不得') === 0) {
      manual.push('顶层 process.exit 或无保护的 run() 调用：机器不自动包 main 保护（会改执行顺序），请手工包');
    } else if (r.msg.indexOf('反锁') === 0) {
      manual.push('反锁不足 2 条真 !/…/.test(：机器不代写判据内容');
    } else if (r.msg.indexOf('禁形') === 0) {
      manual.push('有恒真桩或静默跳过：机器不替你决定判据该判什么');
    } else if (r.msg.indexOf('填充') === 0) {
      manual.push('还有 TODO / pass(...,false) 占位：判据内容要人对着现网写');
    } else if (r.msg.indexOf('形态：导出') === 0) {
      manual.push('导出形状不对：module.exports = { name, run } 要人确认');
    }
  });

  console.log('[suite-machine] 修 ' + name + '：');
  did.forEach(function (x) { console.log('  [修] ' + x); });
  if (!did.length) console.log('  [修] 没有可自动修的形状项');
  if (manual.length) {
    console.log('  [待你] 以下机器不代改（改错比不改更坏）：');
    manual.forEach(function (x) { console.log('    - ' + x); });
  }
  const after = checkShape(name);
  const bad = after.filter(function (r) { return !r.ok; });
  console.log('[suite-machine] 修完复查：' + (bad.length ? bad.length + ' 项仍红（见上）' : '形状齐'));
  const commitFiles = [rel, SUB_REL, LBL_REL, RUN_REL].filter(function (p) { return fs.existsSync(abs(p)); });
  if (!bad.length && did.length) {
    try {
      const cm = require('./lib/tenonrail-machine-commit.cjs').commitMachineEdit({
        files: commitFiles,
        message: 'suite-machine: repair ' + name,
      });
      if (cm.ok && cm.sha) console.log('[suite-machine] [入库] ' + cm.sha);
      else if (!cm.ok || !cm.skipped) throw Error(String(cm.why || cm.out || cm.code || '未取得入库凭据').slice(-360));
    } catch (eC) {
      bad.push({msg:'套件登记入库失败 '+eC.message});
      console.error('[suite-machine] [入库失败] '+eC.message);
    }
  }
  /* 收工上报（2026-11-20b）：修过的记 patched，修不掉的记信号给进化机。
     以前这条只活在 console 上，进化机看不见「套件形状一直没补齐」。 */
  try {
    const wr = require('./lib/tenonrail-work-report.cjs');
    const sigs = bad.map(function (r) {
      return {
        kind: 'registry-gap', severity: 'blocking', target: 'regression/local/' + name + '.cjs',
        text: r.msg + (r.next ? '（下一步：' + r.next + '）' : ''), patched: false,
      };
    });
    if (!bad.length && did.length) {
      sigs.push({
        kind: 'registry-gap', severity: 'info', target: 'regression/local/' + name + '.cjs',
        text: '套件机已自动补齐：' + did.join('；'), patched: true, how: '--repair',
      });
    }
    wr.end({
      machine: 'suite', phase: 'repair', ok: bad.length === 0,
      signals: sigs,
      next: bad.length ? 'node scripts/tenonrail-suite-machine.cjs --repair ' + name : '',
    }, {});
  } catch (e) { /* 账写不下不影响修形 */ }
  return bad.length?1:0;
}

function doSeed(name, why) {
  if (!NAME_RE.test(String(name || ''))) {
    console.error('[suite-machine] 名字不合法：' + name + '（小写字母开头，3-49 位，字母数字连字符）');
    return 2;
  }
  const rel = 'regression/local/' + name + '.cjs';
  if (fs.existsSync(abs(rel))) {
    console.error('[suite-machine] 已存在：' + rel + '。改存量件请直接改，不要用 --seed。');
    return 2;
  }
  if (!why || String(why).trim().length < 8) {
    console.error('[suite-machine] --why 必填且 ≥8 字：说清它锁什么、谁在什么时候要求（骨架会把它写进头注）');
    return 2;
  }
  writeSuite(ROOT,rel,skeleton(name, why),null);
  const errs = [registerSubset(name), registerLabel(name), registerRunner(name)].filter(Boolean);
  if (errs.length) {
    console.error('[suite-machine] 三道账没做齐（骨架已落盘，请手工补）：\n  ' + errs.join('\n  '));
    return 1;
  }
  console.log('[suite-machine] 已长出 ' + rel);
  console.log('[suite-machine] 三道账已做齐：ci-subset／suite-labels／run.cjs');
  console.log('[suite-machine] 下一步：把 pass(...,false) 与 TODO 逐条填掉，然后 --check ' + name);
  console.log('[suite-machine] 注意：现在它是红的，这是对的——空壳不许绿。');
  return 0;
}

/** 2026-11-28 主人令「套件所有事归套件机管」：登记造册——一处查全套件相关资产。
 *  四类：造（seed）/改（repair）/注册（ci-subset/labels/run）/跑什么（scope/impact）。
 *  inventory 只读现网，不写；改这些资产仍走各自机器，但"有哪些、谁管"这里一览。 */
function doInventory() {
  const fsx = require('fs');
  const groups = [
    { name: '造/改/管（套件机自身）', paths: ['scripts/tenonrail-suite-machine.cjs', 'scripts/tenonrail-suite-manager.cjs'] },
    { name: '注册表', paths: ['regression/ci-subset.json', 'regression/suite-labels.json', 'regression/run.cjs'] },
    { name: '登记/判据库', paths: ['regression/lib/suite-labels.cjs', 'regression/lib/suite-select.cjs', 'regression/lib/suite-runner.cjs'] },
    { name: '跑什么（影响面）', paths: ['scripts/tenonrail-impact-subset.cjs', 'scripts/lib/tenonrail-machine-scope.cjs', 'scripts/tenonrail-ci-clean-smoke.cjs'] },
    { name: '辅助工具', paths: ['scripts/tenonrail-suite-graduate.cjs', 'scripts/tenonrail-suite-label-fill.cjs', 'scripts/tenonrail-suite-reads.cjs', 'scripts/tenonrail-suite-stats.cjs', 'scripts/tenonrail-qa-ensure-suite-locks.cjs'] },
  ];
  let total = 0;
  groups.forEach(function (g) {
    console.log('[' + g.name + ']');
    g.paths.forEach(function (p) {
      const abs = path.join(__dirname, '..', p);
      const ok = fsx.existsSync(abs);
      if (ok) total += 1;
      console.log('  ' + (ok ? '[在]' : '[缺]') + ' ' + p);
    });
  });
  console.log('[inventory] 受册 ' + total + ' 件；造走 --seed、改走 --repair、跑什么走 --dispatch/--impact');
  return 0;
}

function doCheck(name) {
  const rows = checkShape(name);
  let ok = true;
  rows.forEach(function (r) {
    if (!r.ok) ok = false;
    console.log((r.ok ? '[OK] ' : '[FAIL] ') + r.msg);
    if (!r.ok && r.next) console.log('       下一步：' + r.next);
  });
  console.log('[suite-machine] ' + (ok ? '形状齐' : '形状未齐') + '：' + name
    + (ok ? '' : '（--next 只看缺口，--repair 修形状）'));
  return ok ? 0 : 1;
}

function selfCheck() {
  const rows = [];
  let ok = true;
  function pass(msg, cond) {
    if (!cond) ok = false;
    rows.push((cond ? '[OK] ' : '[FAIL] ') + msg);
  }
  const fixture=fs.mkdtempSync(path.join(require('os').tmpdir(),'tenonrail-suite-tables-'));
  try {
    const env=require('./lib/tenonrail-project-git.cjs').gitTargetEnv();
    const git=(...args)=>require('node:child_process').execFileSync('git',
      ['-c','user.name=Suite Test','-c','user.email=suite@example.invalid','-c','core.autocrlf=false',...args],
      {cwd:fixture,env,windowsHide:true,stdio:'pipe'});
    const name='isolated-test',rel='regression/local/'+name+'.cjs';
    const target=k=>path.join(fixture,k),read=k=>fs.readFileSync(target(k),'utf8');
    fs.mkdirSync(path.join(fixture,'regression/local'),{recursive:true});
    fs.writeFileSync(target(SUB_REL),'{"incloud":[],"localOnly":[],"total":0}\n');
    fs.writeFileSync(target(LBL_REL),'{}\n');
    fs.writeFileSync(target(RUN_REL),"    require('./local/accept-req-gate.cjs'),\n");
    writeSuite(fixture,rel,skeleton(name,'自检套件登记不动实仓'),null);
    git('init','-q');
    git('add','--',rel,SUB_REL,LBL_REL,RUN_REL);
    git('commit','-qm','base');
    const other=fs.mkdtempSync(path.join(fixture,'seed-'));
    fs.mkdirSync(path.join(other,'regression'));
    const keys=[SUB_REL,LBL_REL,RUN_REL];
    for(const k of keys)fs.copyFileSync(target(k),path.join(other,k));
    const ledger=require('./lib/tenonrail-machine-ledger.cjs');
    const exact=(root,k)=>ledger.lastFor(ledger.readLedger(root),k)?.hash===ledger.hashOfFile(root,k);
    triad.ensureTriad(other,name);
    pass('套件和三份登记都从写入端取得当前凭据',exact(fixture,rel) && keys.every(k=>exact(other,k)));
    for(const k of keys)fs.copyFileSync(path.join(other,k),target(k));
    const bad=read(LBL_REL)+' ';
    fs.writeFileSync(target(LBL_REL),bad);
    let refused=false;
    try { triad.rebuildSeed(fixture,name); } catch(e) {refused=/再生成结果不同/.test(e.message);}
    pass('多一个字节拒绝整组，保留原物，不给任一表出凭据',refused && read(LBL_REL)===bad && keys.every(k=>!exact(fixture,k)));
    fs.copyFileSync(path.join(other,LBL_REL),target(LBL_REL));
    pass('原提交重算三个字节流后逐项写入，重复恢复不再写',triad.rebuildSeed(fixture,name).length===3
      && keys.every(k=>exact(fixture,k)) && !triad.rebuildSeed(fixture,name).length);
  } finally {fs.rmSync(fixture,{recursive:true,force:true});}
  /* 骨架必须带四项形状要素 */
  const sk = skeleton('probe-suite', '自检用：验证骨架形状');
  pass('骨架有 tenonrail:suite-machine 标记', /tenonrail:suite-machine seed=/.test(sk));
  pass('骨架导出 { name, run } 且带 local/ 前缀', /module\.exports = \{ name: 'local\/probe-suite', run: run \}/.test(sk));
  pass('骨架有 require.main 保护', /require\.main === module/.test(sk));
  pass('骨架顶层没有 process.exit', !/^process\.exit\(/m.test(sk));
  pass('骨架带两个反锁槽（不是 pass(...,true) 的假槽）', (sk.match(/反锁/g) || []).length >= 2);
  pass('骨架自身是红的（占位 pass(...,false)）', /pass\('TODO 断言 1', false\)/.test(sk));
  /* 名字校验 */
  pass('名字校验：合法名通过', NAME_RE.test('lyric-guard'));
  pass('名字校验：带斜杠/大写/太短一律不通过',
    !NAME_RE.test('local/x') && !NAME_RE.test('Bad') && !NAME_RE.test('ab'));
  /* checkShape 对真实件可跑（纯模块形态不该被判不合规：parity-checker 就是纯模块） */
  /* --next：每行都要有 next 字段（闸得指路），文件不存在要给 --seed 命令 */
  const missing = checkShape('no-such-suite-xyz');
  pass('--next：文件不存在时给 --seed 命令（不是只说一句「文件不存在」）',
    missing.length === 1 && missing[0].ok === false && /--seed/.test(String(missing[0].next || '')));
  const anyRows = checkShape('ship-machine');
  pass('--next：六项验形每行都带 next 字段（缺什么 → 下一步跑什么）',
    anyRows.every(function (r) { return typeof r.next === 'string'; }));

  const realRows = checkShape('parity-checker');
  pass('checkShape 对真实套件可跑且不崩', Array.isArray(realRows) && realRows.length >= 5);
  pass('纯模块形态不判红（无 main 保护、无顶层 run 调用）', realRows.every(function (r) { return r.ok || r.msg.indexOf('形态') !== 0; }));
  /* 2026-11-27 全能入口自证：影响面模块可复用（改件→套件映射在盘），--impact 转调它不自造逻辑 */
  let impactOk = false;
  try {
    const im = require('./tenonrail-impact-subset.cjs');
    const changed = im.changedFiles('HEAD~1');
    const picked = im.selectProduct(changed);
    impactOk = Array.isArray(changed) && Array.isArray(picked)
      && changed.every(function (f) { return typeof f === 'string'; });
  } catch (e) { impactOk = false; }
  pass('--impact：改件→套件子集映射可复用（不跑全量）', impactOk);
  /* 2026-11-28 零件A/B 接入自证：套件机是"该跑哪些/套件有哪些"的唯一查询口 */
  try {
    const scope = require('./lib/tenonrail-machine-scope.cjs');
    const j = scope.selfChecks(['scripts/lib/tenonrail-draft-analyze.cjs']);
    pass('--scope：改机器件按归属挑自检（不跑全套）',
      j.length === 1 && /tenonrail-draft-analyze/.test(j[0]));
  } catch (e) { pass('--scope：影响面闸可复用', false); }
  /* dispatch 自证：读 ci-subset 成功时候选必须非空——防"读失败静默出空计划"（fs未引入那次事故） */
  try {
    const sc = require('./lib/tenonrail-machine-scope.cjs');
    const dp = sc.suites(['content/js/a.js'], { rail: 'all' });
    pass('--dispatch：影响面计划有名有据（不是静默空计划）',
      dp.names.length > 100 && /影响面/.test(dp.reason) && dp.changed.length === 1);
  } catch (e) { pass('--dispatch：总调度可复用', false); }
  const command = require('node:child_process').spawnSync(process.execPath,
    ['regression/run.cjs', 'local', '--only=regression/local/docs-steward.cjs', '--print-selection'],
    { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  pass('跑器真实入口输出所点的一把：空输出即失败，完整路径也能点名', command.status === 0
    && /^TENONRAIL_SELECTION=\["local\/docs-steward"\]$/m.test(command.stdout || ''));
  const runner = path.join(ROOT, 'regression', 'run.cjs');
  const remoteDir = path.join(ROOT, 'regression', 'remote') + path.sep;
  const query = 'const list = require(process.argv[1]).registeredLocal("docs-steward");'
    + 'if (list.filter(suite => suite.name === "local/docs-steward").length !== 1 || Object.keys(require.cache).some(file => file.startsWith(process.argv[2]))) process.exit(1);'
    + 'process.stdout.write("local-without-remote\\n");';
  const preview = require('node:child_process').spawnSync(process.execPath, ['-e', query, runner, remoteDir],
    { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  pass('查看本地货架不提前加载远端用例', preview.status === 0 && /^local-without-remote$/m.test(preview.stdout || ''));

  pass('--inventory：登记造册命令在盘（一处查全套件资产）',
    typeof doInventory === 'function'
    && /--inventory/.test(fs.readFileSync(__filename, 'utf8')));
  pass('--next：指路表覆盖造/改/跑（所有套件事有处问）',
    /造新套件/.test(fs.readFileSync(__filename, 'utf8'))
    && /改存量套件/.test(fs.readFileSync(__filename, 'utf8'))
    && /该跑哪些/.test(fs.readFileSync(__filename, 'utf8')));
  rows.forEach(function (l) { console.log(l); });
  return ok ? 0 : 1;
}

/* ── --next：还缺哪几道账 ＋ 下一步跑什么 ──────────────────────────
   2026-11-20：套件机原来只给 [FAIL] 文案——缺什么说得清，跑哪条命令要人想。
   这里把六项验形翻成「缺什么 → 下一步」，并且**按「该动的／存量的」分层**：
     · 缺 name 导出：clean 里显示 (unnamed)，红了定位不到。新件已被单写者闸第 4 道拦，
       存量是历史债（可批量补，但动几百个文件该单独一轮）。
     · 三道账缺：登记不全 ⇒ clean 根本看不到它。
     · 形状问题（反锁<2／禁形／占位）：存量不追（架构手册 §5「不拿套件机跑存量」）。
   输出一次性 write：Windows 下逐行 console.log 几千行能把命令拖到分钟级（实测 296ms 的活走了 5 分钟）。 */
function doNext(name) {
  const ctx = loadCtx();

  if (name) {
    const fails = checkShape(name, ctx).filter(function (r) { return !r.ok; });
    const L = ['[suite-machine] ' + name + '：' + (fails.length ? '缺 ' + fails.length + ' 项' : '形状齐')];
    fails.forEach(function (f) {
      L.push('  缺：' + f.msg);
      if (f.next) L.push('  下一步：' + f.next);
    });
    if (fails.length) L.push('[suite-machine] 形状能机器补的用 --repair ' + name + '；判据内容仍要人写');
    process.stdout.write(L.join(String.fromCharCode(10)) + String.fromCharCode(10));
    return fails.length ? 1 : 0;
  }

  const dir = abs('regression/local');
  let list = [];
  try {
    list = fs.readdirSync(dir).filter(function (n) { return /\.cjs$/.test(n); })
      .map(function (n) { return n.replace(/\.cjs$/, ''); });
  } catch (e) { list = []; }

  const noName = [];
  const ledgerGap = [];
  const shapeOnly = [];
  list.forEach(function (n) {
    const fails = checkShape(n, ctx).filter(function (r) { return !r.ok; });
    if (!fails.length) return;
    if (fails.some(function (f) { return /^形态：导出/.test(f.msg); })) noName.push(n);
    const acc = fails.filter(function (f) { return /^三道账/.test(f.msg); })[0];
    if (acc) ledgerGap.push({ name: n, msg: acc.msg });
    if (fails.some(function (f) { return !/^形态：导出|^三道账/.test(f.msg); })) shapeOnly.push(n);
  });

  const L = [];
  L.push('[suite-machine] 扫了 ' + list.length + ' 件：缺 name 导出 ' + noName.length
    + '／三道账缺 ' + ledgerGap.length + '／形状问题 ' + shapeOnly.length);
  L.push('');
  if (noName.length) {
    L.push('【缺 name 导出】' + noName.length + ' 件——clean 里会显示 (unnamed)，红了定位不到是哪个');
    L.push('  新件：单写者闸第 4 道已拦（2026-11-20 起，未导 name 提交不了）');
    L.push('  存量：历史债，可批量补（给 module.exports 加 name: local/<文件名>），但要动 '
      + noName.length + ' 个文件，建议单独一轮');
    L.push('  例：' + noName.slice(0, 8).join(', '));
    L.push('');
  } else {
    L.push('【缺 name 导出】0 件');
    L.push('');
  }
  if (ledgerGap.length) {
    L.push('【三道账缺】' + ledgerGap.length + ' 件——登记不全 ⇒ clean 根本看不到它（这个该马上修）');
    ledgerGap.slice(0, 12).forEach(function (b) {
      L.push('  ' + b.name + '：' + b.msg.replace(/^三道账：/, ''));
      L.push('    下一步：node scripts/tenonrail-suite-machine.cjs --repair ' + b.name);
    });
    if (ledgerGap.length > 12) L.push('  …另有 ' + (ledgerGap.length - 12) + ' 件（--next <name> 看单件）');
    L.push('');
  } else {
    L.push('【三道账缺】0 件');
    L.push('');
  }
  if (shapeOnly.length) {
    L.push('【形状问题】' + shapeOnly.length + ' 件（反锁<2／恒真桩／占位）：存量不追（架构手册 §5）');
    L.push('  例：' + shapeOnly.slice(0, 8).join(', '));
    L.push('  要看某件：node scripts/tenonrail-suite-machine.cjs --next <name>');
    L.push('');
  }
  /* 2026-11-28 主人令「所有套件的事套件机管」：指路表——任何套件相关改动，这里说清谁造谁改谁跑。
     机器管的是"调度与指路"，各专用机保留自己的专长（翻向/跟读），不硬搬代码进一个文件。 */
  L.push('');
  L.push('【套件事指路表】（改哪类走哪台，套件机是唯一查询口）');
  L.push('  造新套件（骨架＋三道账）：node scripts/tenonrail-suite-machine.cjs --seed <name> --why="..."');
  L.push('  改存量套件形状/三道账：node scripts/tenonrail-suite-machine.cjs --repair <name>');
  L.push('  改判据字面/翻向：node scripts/tenonrail-heart-drift-fix.cjs --apply');
  L.push('  锁字面跟行号：node scripts/lib/tenonrail-negative-lock-live.cjs');
  L.push('  登记造册一览：node scripts/tenonrail-suite-machine.cjs --inventory');
  L.push('  查本地执行名单：node scripts/tenonrail-suite-machine.cjs --dispatch --base=HEAD~1；机器自检：--scope');
  L.push('[suite-machine] 结论：三道账缺的马上修（clean 看不到）；name 缺的排一轮批量；形状只对新件要求');
  process.stdout.write(L.join(String.fromCharCode(10)) + String.fromCharCode(10));
  return ledgerGap.length ? 1 : 0;
}

function main() {
  const argv = process.argv.slice(2);
  const argVal = function (k) {
    const hit = argv.filter(function (a) { return a.indexOf(k + '=') === 0; })[0];
    return hit ? hit.slice(k.length + 1) : '';
  };
  const pos = argv.filter(function (a) { return a.charAt(0) !== '-'; });
  const name = pos[0] || '';

  if (argv.indexOf('--self-check') >= 0) return selfCheck();
  /* --dispatch 查看与本地跑器同一份货架和计划；--scope 查看零件自检。 */
  if (argv.indexOf('--dispatch') >= 0) {
    const scope = require('./lib/tenonrail-machine-scope.cjs');
    const base = argVal('--base') || 'HEAD~1';
    const rail = argVal('--rail') || 'all';
    const explicit = argv.some(function (item) { return item.startsWith('--changed='); });
    const changed = argVal('--changed') || '';
    const full = argv.includes('--full');
    let filesChanged = null;
    if (explicit) filesChanged = changed.split(/[,，]/).filter(Boolean);
    else if (!full) filesChanged = scope.files(base);
    const plan = scope.suites(filesChanged, { rail: rail, full: full });
    plan.base = base;
    if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(plan, null, 2)); return 0; }
    console.log('[dispatch] base=' + base + ' rail=' + rail + ' mode=' + plan.mode
      + ' names=' + plan.names.length + ' skipped=' + plan.skipped.length);
    console.log('[dispatch] ' + plan.reason);
    plan.names.slice(0, 20).forEach(function (n) { console.log('  RUN ' + n); });
    if (plan.names.length > 20) console.log('  …另 ' + (plan.names.length - 20) + ' 把（--json 看全）');
    plan.skipped.slice(0, 5).forEach(function (s) { console.log('  SKIP ' + s.name + '：' + s.why); });
    return 0;
  }
  if (argv.indexOf('--inventory') >= 0) return doInventory();
  if (argv.indexOf('--scope') >= 0) {
    const scope = require('./lib/tenonrail-machine-scope.cjs');
    const base = argVal('--base') || 'HEAD~1';
    const changed = scope.files(base);
    const selfs = scope.selfChecks(changed);
    console.log('[scope] base=' + base + ' 改件 ' + changed.length + ' 件 → 机器自检 ' + selfs.length + ' 把');
    selfs.forEach(function (f) { console.log('  selfcheck: ' + f); });
    console.log('[scope] 套件收窄：node scripts/tenonrail-impact-subset.cjs --base ' + base);
    return 0;
  }
  /* 2026-11-27 补全能入口：改了什么→自动分析该跑哪几把套件，不再靠人跑全量。
     复用 tenonrail-impact-subset（它已从 changedFiles 算出收窄子集），套件机只做转调+指路。 */
  if (argv.indexOf('--impact') >= 0) {
    const cp = require('child_process');
    const base = argVal('--base') || 'HEAD~1';
    const subArgs = [path.join(__dirname, 'tenonrail-impact-subset.cjs'), '--base', base];
    if (argv.indexOf('--dry-run') >= 0) subArgs.push('--dry-run');
    if (argv.indexOf('--json') >= 0) subArgs.push('--json');
    const r = cp.spawnSync(process.execPath, subArgs, { cwd: path.join(__dirname, '..'), stdio: 'inherit' });
    return r.status == null ? 1 : r.status;
  }
  /* 2026-12-04 主人令（防护一致）：套件机写操作（--seed/--repair 会改 regression/ 骨架与三道账）
     与直写者一样只认中控台派发——裸调 exit 7。只读档（--dispatch/--scope/--next/--check/
     --self-check/--check-plan/--inventory）豁免。写稿机 fill 内部经中控链内令牌调用，照常通行。 */
  if (argv.indexOf('--seed') >= 0 || argv.indexOf('--repair') >= 0 || argv.indexOf('--prune-labels') >= 0
      || argv.indexOf('--set-local-only') >= 0 || argv.indexOf('--backfill-books') >= 0) {
    const dryRun = argv.indexOf('--dry-run') >= 0;
    if (dryRun && ['--seed','--repair','--set-local-only'].some(flag=>argv.includes(flag))) {
      console.error('[套件机] 该操作不支持预演，请用 --check 或 --next 核对');
      return 2;
    }
    if (!dryRun) {
      const gate = require('./lib/tenonrail-console-gate.cjs');
      const v = gate.verify(process.env, 'tenonrail-suite-machine');
      if (!v.ok) {
        console.error('[套件机·令牌门] ' + v.why + '　正路：node scripts/tenonrail-console.cjs "造套件" --exec');
        return 7;
      }
      const act = gate.enterAction(process.cwd(), 'tenonrail-suite-machine', argv);
      if (!act.ok || act.runId !== v.runId || act.runId !== process.env.TENONRAIL_CONSOLE_RUNID) {
        console.error('[套件机] ' + (act.why || '派发号不一致，需同次中控派发'));
        return 7;
      }
    }
  }
  if (argv.indexOf('--seed') >= 0) return doSeed(name, argVal('--why'));
  if (argv.indexOf('--repair') >= 0) {
    if (!name) { console.error('[suite-machine] --repair <name>'); return 2; }
    return doRepair(name);
  }
  if (argv.indexOf('--prune-labels') >= 0) {
    return doPruneLabels(argv.indexOf('--dry-run') >= 0);
  }
  if (argv.indexOf('--set-local-only') >= 0) {
    if (!name) { console.error('[suite-machine] --set-local-only <name> --reason=<分类>'); return 2; }
    const why = argVal('--reason');
    if (!why) { console.error('[suite-machine] 必须写明 --reason=<分类>（如 env:untracked-plans）'); return 2; }
    return doSetLocalOnly(name, why);
  }
  if (argv.indexOf('--backfill-books') >= 0) return doBackfillBooks(argv.indexOf('--dry-run') >= 0);
  if (argv.some(function (a) { return a.indexOf('--check-plan') === 0; })) {
    const p = argVal('--check-plan');
    if (!p) { console.error('[suite-machine] --check-plan=<稿路径>'); return 2; }
    return doCheckPlan(p);
  }
  if (argv.indexOf('--next') >= 0) return doNext(name);
  if (argv.indexOf('--check') >= 0) {
    if (!name) { console.error('[suite-machine] --check <name>'); return 2; }
    return doCheck(name);
  }
  console.log('套件机（2026-11-20）—— 让套件一开始就长成对的形状，别靠闸事后拦');
  console.log('');
  console.log('  node scripts/tenonrail-suite-machine.cjs --inventory          套件相关资产一处查全（造/改/注册/跑什么）');
  console.log('  node scripts/tenonrail-suite-machine.cjs --dispatch [--base=HEAD~1 | --changed=<件,...>] [--rail=ship] [--full] [--json]');
  console.log('      查看本地实际跑器的计划，默认按改件和读集收窄；显式 --full 才强制全量');
  console.log('  node scripts/tenonrail-suite-machine.cjs --scope [--base=HEAD~1]  查看受影响零件的自检');
  console.log('  node scripts/tenonrail-suite-machine.cjs --impact [--base=HEAD~1] [--dry-run]');
  console.log('      自动分析改了什么，调度该跑的套件子集（不跑全量）；--dry-run 只看改件清单');
  console.log('  node scripts/tenonrail-suite-machine.cjs --seed <name> --why="<它锁什么、来历>"');
  console.log('      一次长四件：骨架 ＋ ci-subset ＋ suite-labels ＋ run.cjs 注册行');
  console.log('      骨架是红的（pass(...,false) 占位），填完才会绿');
  console.log('  node scripts/tenonrail-suite-machine.cjs --next [<name>]   还缺哪几道账 ＋ 下一步跑什么（不给名字就遍扫）');
  console.log('  node scripts/tenonrail-suite-machine.cjs --check <name>    六项验形');
  console.log('  node scripts/tenonrail-suite-machine.cjs --repair <name>   修形状（三道账／name 前缀／机器标记；判据内容不代改）');
  console.log('  node scripts/tenonrail-suite-machine.cjs --prune-labels [--dry-run]  剪标签死键（reads 目标已不在树里）');
  console.log('  node scripts/tenonrail-suite-machine.cjs --set-local-only <name> --reason=<分类>  迁进 localOnly（环境红专用）');
  console.log('  node scripts/tenonrail-suite-machine.cjs --backfill-books                    账本整合回填（旧账→真相源，幂等）');
  console.log('  node scripts/tenonrail-suite-machine.cjs --check-plan=<稿> 按稿点名的套件逐个验形（落刀收口用）');
  console.log('  node scripts/tenonrail-suite-machine.cjs --self-check      本机自检');
  console.log('');
  console.log('方案：docs/03-参考-鲁班锁-套件机方案-2026-11-20.md');
  return 0;
}

if (require.main === module) {
  process.exit(main());
}

module.exports = { skeleton: skeleton, prewriteSkeleton: prewriteSkeleton, checkShape: checkShape,
  loadCtx: loadCtx, doNext: doNext, doCheckPlan: doCheckPlan, doRepair: doRepair, NAME_RE: NAME_RE };
