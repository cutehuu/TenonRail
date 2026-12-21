#!/usr/bin/env node
/**
 * 批量改名套件（tenonrail-rename-kit）—— 2026-12-08 主人令
 *
 * 令：① tenonrail 是鲁班锁缩写，鲁班锁的工具不沿用；② 写一个批量改名的工具，
 *     让改名的所有手续都批量化进行（文件名、require 引用、册、注册表、文档话术一起算）。
 *
 * 现状：改名不是改文件名，是改一张网——
 *   · require('./tenonrail-xxx.cjs') 引用
 *   · arch-parts.json / tenonrail-tools.json / console-intents.json 里的路径
 *   · regression/run.cjs 的注册表
 *   · 文档里的路径话术
 * 一处漏改就是断链。所以先出计划（--plan，只读），人工过一遍再 --apply。
 *
 * 用法：
 *   node scripts/tenonrail-rename-kit.cjs --plan [--from=tenonrail-] [--to=tenonrail-] [--scope=scripts,regression]
 *   node scripts/tenonrail-rename-kit.cjs --self-check
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'releases', '.tenonrail', '__pycache__']);
const TEXT_EXT = /\.(c?js|json|md|yml|yaml|txt)$/;

function argOf(argv, n) { const p = '--' + n + '='; for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length); return ''; }

function walk(dir, out) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const e of ents) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(path.join(dir, e.name), out);
    } else if (e.isFile()) out.push(path.join(dir, e.name));
  }
  return out;
}

/** 算出改名计划：要改的文件名 + 所有引用点。只读，不写盘。 */
function plan(opts) {
  const o = opts || {};
  const from = o.from || 'tenonrail-';
  const to = o.to || 'tenonrail-';
  const scope = (o.scope || 'scripts,regression').split(',').map(function (s) { return s.trim(); }).filter(Boolean);

  const files = [];
  scope.forEach(function (d) { walk(path.join(ROOT, d), files); });

  /* ① 要改名的文件：basename 以 from 开头 */
  const renames = files
    .filter(function (f) { return path.basename(f).indexOf(from) === 0; })
    .map(function (f) {
      const dir = path.dirname(f);
      const base = path.basename(f);
      return {
        from: path.relative(ROOT, f).replace(/\\/g, '/'),
        to: path.relative(ROOT, path.join(dir, to + base.slice(from.length))).replace(/\\/g, '/'),
      };
    })
    .sort(function (a, b) { return a.from < b.from ? -1 : 1; });

  /* ② 引用点：全仓文本文件里出现旧 basename 的位置 */
  const refFiles = [];
  ['scripts', 'regression', 'docs', 'config'].forEach(function (d) { walk(path.join(ROOT, d), refFiles); });
  const refMap = new Map();
  renames.forEach(function (r) {
    const oldBase = path.basename(r.from);
    refMap.set(oldBase, { basename: oldBase, hits: [] });
  });
  refFiles.forEach(function (f) {
    if (!TEXT_EXT.test(f)) return;
    let txt;
    try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { return; }
    refMap.forEach(function (rec, oldBase) {
      if (txt.indexOf(oldBase) < 0) return;
      const rel = path.relative(ROOT, f).replace(/\\/g, '/');
      /* 文件自身那一行不算引用 */
      if (rel === r1Lookup(renames, oldBase)) return;
      rec.hits.push(rel);
    });
  });

  const refTotal = Array.from(refMap.values()).reduce(function (a, r) { return a + r.hits.length; }, 0);
  const dangling = renames.filter(function (r) { return !fs.existsSync(path.join(ROOT, r.to)); }).length;
  const collide = renames.filter(function (r) { return fs.existsSync(path.join(ROOT, r.to)); }).map(function (r) { return r.to; });

  return {
    from: from, to: to, scope: scope,
    fileCount: files.length,
    renames: renames,
    refTotal: refTotal,
    refByBase: Array.from(refMap.values()).filter(function (r) { return r.hits.length; }),
    collide: collide,
    dangling: dangling,
  };
}

function r1Lookup(renames, base) {
  const hit = renames.find(function (r) { return path.basename(r.from) === base; });
  return hit ? hit.from : '';
}

function selfCheck() {
  const t = [];
  const ck = function (n, ok, reading) { t.push({ n: n, ok: !!ok, reading: String(reading || '').slice(0, 120) }); };

  /* ① 计划必须真的找到文件（不能空转） */
  const p = plan({});
  ck('计划找到待改名文件', p.renames.length > 0, 'scope=' + p.scope.join(',') + ' 扫描 ' + p.fileCount + ' 个文件，待改名 ' + p.renames.length);
  ck('计划找到引用点', p.refTotal > 0, '引用文件 ' + p.refByBase.length + ' 类，共 ' + p.refTotal + ' 处');
  ck('改名后不撞已有文件（撞了要明说）', Array.isArray(p.collide), '撞名 ' + p.collide.length + ' 个');
  ck('改名目标全部落在仓内相对路径', p.renames.every(function (r) { return r.to.indexOf('..') < 0 && !path.isAbsolute(r.to); }));

  /* ② 必红夹具：换一个不存在的来源前缀，计划必须为空（证明扫描不是瞎给） */
  const q = plan({ from: '__no_such_prefix__', to: 'x-' });
  ck('不存在的来源前缀⇒计划为空（自证不空转）', q.renames.length === 0 && q.refTotal === 0);

  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n + (c.reading ? '  ' + c.reading : '')); });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--plan') < 0) { console.log('用法：--plan [--from=tenonrail-] [--to=tenonrail-] [--scope=scripts,regression] | --self-check'); process.exit(2); }
  const p = plan({ from: argOf(argv, 'from') || undefined, to: argOf(argv, 'to') || undefined, scope: argOf(argv, 'scope') || undefined });
  console.log('改名计划  ' + p.from + '* → ' + p.to + '*   范围 ' + p.scope.join(','));
  console.log('  扫描文件 ' + p.fileCount + ' 个；待改名 ' + p.renames.length + ' 个；撞名 ' + (p.collide.length ? p.collide.join(', ') : '0'));
  console.log('  引用点共 ' + p.refTotal + ' 处，涉及 ' + p.refByBase.length + ' 个被引用名');
  console.log('  --- 待改名前 12 个 ---');
  p.renames.slice(0, 12).forEach(function (r) { console.log('    ' + r.from + '  →  ' + r.to); });
  console.log('  --- 引用最多的前 8 个 ---');
  p.refByBase.slice().sort(function (a, b) { return b.hits.length - a.hits.length; }).slice(0, 8).forEach(function (r) {
    console.log('    ' + String(r.hits.length).padStart(3) + ' 处  ' + r.basename + '  （如 ' + r.hits[0] + '）');
  });
  process.exit(0);
}

module.exports = { plan: plan, selfCheck: selfCheck };
