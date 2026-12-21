'use strict';

/**
 * 套件计数的现读口径。
 *
 * 旧做法：把 `534/493/41` 写死在十几个套件断言里，由 `tenonrail-suite-count.cjs --write`
 * 一处改、十四处跟。每加一个套件都要先把十几个文件刷一遍，漏一处就在 clean 最后一刻红
 * （2026-11-08／11-01／11-02 各咬过一次）。
 *
 * 现做法：套件不再断言「数字等于某个魔法值」，而是现读 ci-subset.json + 现扫
 * regression/local 目录，断四条结构自洽：
 *   ① total = incloud + localOnly
 *   ② 无一稿两处登记（incloud ∩ localOnly 为空，且内部无重复）
 *   ③ 每条登记项在盘上真实存在（无幽灵）
 *   ④ 盘上每个 *.cjs 都被登记（无孤儿）
 * ③④ 是硬编码数字做不到的：数字对得上、但有套件漏登时，旧的绿是假的
 * （2026-11-16 实证：五个新套件没进 ci-subset，--shards 判它们「不存在」）。
 */

const fs = require('fs');
const path = require('path');

const SUB_REL = 'regression/ci-subset.json';
const DIR_REL = 'regression/local';

function readSub(root) {
  const abs = path.join(root, SUB_REL.split('/').join(path.sep));
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

function pathsOf(sub) {
  const incloud = (sub && sub.incloud) || [];
  /* localOnly 是 `{file, reason}`（历史上也出现过裸字符串与 path 键，都认） */
  const localOnly = ((sub && sub.localOnly) || []).map(function (x) {
    if (typeof x === 'string') return x;
    return (x && (x.file || x.path)) || '';
  });
  return { incloud: incloud, localOnly: localOnly };
}

function diskSuites(root) {
  const dir = path.join(root, DIR_REL.split('/').join(path.sep));
  let ents = [];
  try { ents = fs.readdirSync(dir); } catch (e) { return []; }
  return ents.filter(function (f) { return /\.cjs$/.test(f); })
    .sort()
    .map(function (f) { return DIR_REL + '/' + f; });
}

/* 2026-12-06 主人令：退役件要从在册里摘得掉。原实现一律「保留原登记」，
   结果「已正式退役」的件永远留在册上，既是假覆盖又挡住生成器——变成死锁。
   正路：只认写账里有 clean-unaccounted 凭据的件，其它缺盘仍拒绝（保护不变）。 */
function retiredSet(root) {
  const rows = require('./tenonrail-machine-ledger.cjs').readLedger(root);
  return new Set(rows.filter(row => row.path && /clean-unaccounted/.test(String(row.why || '')))
    .map(row => String(row.path)));
}

function assertRegisteredSuites(root, sub) {
  const {incloud,localOnly} = pathsOf(sub);
  const disk = new Set(diskSuites(root));
  const missingOnDisk = Array.from(new Set([...incloud,...localOnly])).filter(rel => !disk.has(rel));
  if (!missingOnDisk.length) return;
  const retired = retiredSet(root);
  const missing = missingOnDisk.filter(rel => !retired.has(rel));
  if (missing.length) throw Error('在册套件缺盘上实物，保留原登记：' + missing.join('、'));
}

function counts(sub) {
  const p = pathsOf(sub);
  return { total: Number(sub && sub.total), incloud: p.incloud.length, localOnly: p.localOnly.length };
}

function triple(c) { return c.total + '/' + c.incloud + '/' + c.localOnly; }

/** 四条结构自洽。只读盘，不改任何东西。 */
function verify(root) {
  const fails = [];
  let sub = null;
  try { sub = readSub(root); } catch (e) { return { ok: false, fails: ['读不到 ' + SUB_REL + '：' + e.message], counts: null }; }
  const p = pathsOf(sub);
  const c = counts(sub);
  if (!(c.total >= 0)) fails.push(SUB_REL + ' 缺 total 或不是数字');
  else if (c.total !== c.incloud + c.localOnly) {
    fails.push('total ' + c.total + ' ≠ incloud ' + c.incloud + ' + localOnly ' + c.localOnly);
  }
  const seen = {};
  p.incloud.forEach(function (x) { if (seen[x]) fails.push('incloud 内重复登记：' + x); seen[x] = 1; });
  p.localOnly.forEach(function (x) {
    if (!x) { fails.push('localOnly 有一条读不出路径'); return; }
    if (seen[x]) fails.push('既在 incloud 又在 localOnly：' + x);
    seen[x] = 1;
  });
  Object.keys(seen).forEach(function (rel) {
    if (!fs.existsSync(path.join(root, rel.split('/').join(path.sep)))) fails.push('登记项在盘上不存在（幽灵）：' + rel);
  });
  diskSuites(root).forEach(function (rel) {
    if (!seen[rel]) fails.push('盘上有未登记套件（孤儿）：' + rel + '（node scripts/tenonrail-suite-count.cjs --add ' + rel + '）');
  });
  return { ok: fails.length === 0, fails: fails, counts: c };
}

/** 断言用的短句：绿时给一句人话，红时把前几条带出来。 */
function assertLine(root, label) {
  const v = verify(root);
  return {
    ok: v.ok,
    text: (label || '计数自洽') + (v.ok ? '（现读 ' + triple(v.counts) + '）' : '：' + v.fails.slice(0, 3).join('；'))
  };
}

function selfCheck() {
  const os = require('os');
  const lines = [];
  let ok = true;
  function pass(name, cond) { lines.push((cond ? '[OK] ' : '[FAIL] ') + name); if (!cond) ok = false; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-cnt-'));
  const local = path.join(dir, DIR_REL.split('/').join(path.sep));
  fs.mkdirSync(local, { recursive: true });
  fs.writeFileSync(path.join(local, 'a.cjs'), '// a\n');
  fs.writeFileSync(path.join(local, 'b.cjs'), '// b\n');
  function put(obj) { fs.writeFileSync(path.join(dir, SUB_REL.split('/').join(path.sep)), JSON.stringify(obj)); }
  put({ total: 2, incloud: [DIR_REL + '/a.cjs', DIR_REL + '/b.cjs'], localOnly: [] });
  pass('登记齐、无孤儿 ⇒ 绿', verify(dir).ok);
  put({ total: 3, incloud: [DIR_REL + '/a.cjs', DIR_REL + '/b.cjs'], localOnly: [] });
  pass('total 与数组不符 ⇒ 红', !verify(dir).ok);
  put({ total: 1, incloud: [DIR_REL + '/a.cjs'], localOnly: [] });
  pass('盘上有套件未登记（孤儿）⇒ 红', !verify(dir).ok && /孤儿/.test(verify(dir).fails.join('|')));
  put({ total: 2, incloud: [DIR_REL + '/a.cjs', DIR_REL + '/ghost.cjs'], localOnly: [] });
  pass('登记了盘上没有的（幽灵）⇒ 红', !verify(dir).ok && /幽灵/.test(verify(dir).fails.join('|')));
  put({ total: 2, incloud: [DIR_REL + '/a.cjs'], localOnly: [{ path: DIR_REL + '/a.cjs', reason: 'x' }] });
  pass('同一件两处登记 ⇒ 红', !verify(dir).ok);
  fs.rmSync(dir, { recursive: true, force: true });
  return { ok: ok, lines: lines };
}

module.exports = {
  SUB_REL: SUB_REL,
  DIR_REL: DIR_REL,
  readSub: readSub,
  pathsOf: pathsOf,
  assertRegisteredSuites,
  diskSuites: diskSuites,
  counts: counts,
  triple: triple,
  verify: verify,
  assertLine: assertLine,
  selfCheck: selfCheck
};
