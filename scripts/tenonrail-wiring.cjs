#!/usr/bin/env node
'use strict';
/**
 * 接线体检（tenonrail-wiring）—— 拆家/搬家后，把"断掉的接线"一次全找出来
 *
 * 由来（2026-12-09，P2-11 拆家的真实事故）：
 *   拆家把 scripts/ 从产品仓搬去机器根，但每个仓的 .git/hooks 是本地文件、不入库、不跟仓走，
 *   于是 4 个产品仓钩子 + 2 个机器仓钩子继续指着旧路径：
 *   产品仓 pre-commit/post-commit/post-checkout/post-merge 全断，任何提交都失败；
 *   机器仓 post-checkout/post-merge 指着已不存在的 <PROJECT_HOME>。
 *   这类断线只在下一次 git 操作时才暴露，而且 post-* 失败不回滚，症状极易被误读成"闸没生效"。
 *   本件把「搬完要走一遍接线」从记性变成一条命令。
 *
 * 检查三类接线：
 *   A. .git/hooks/* 里引用的脚本路径（node "...路径..."）
 *   B. .git/hooks/* 里引用的仓根（E:/xxx、G:/xxx 这类绝对路径，除节点自身外）
 *   C. regression/manifests/*.json 的 entry 里点名的 scripts/... 是否存在
 *
 * 用法：
 *   node scripts/tenonrail-wiring.cjs --root=<仓>           默认只看前 3 类，只读
 *   node scripts/tenonrail-wiring.cjs --root=<仓> --all     连 config/*.json 的绝对路径一起看
 *   node scripts/tenonrail-wiring.cjs --self-check          自检（造断线验证能检出）
 *
 * 退出码：0 无断线；1 有断线；2 用法错。
 */

const fs = require('node:fs');
const path = require('node:path');

/** 从一段 shell/js 文本里抽 node 后跟的引号路径。 */
function extractNodePaths(text) {
  const out = [];
  const re = /node(?:\.exe)?\s+(?:"([^"]+)"|'([^']+)'|(\S+))/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const p = m[1] || m[2] || m[3];
    if (p && p !== '--help') out.push(p);
  }
  return out;
}

/** 抽绝对路径引用（盘符开头），用于发现"指到别的仓/已删目录"的接线。 */
function extractAbsPaths(text) {
  const out = [];
  const re = /["']?([A-Za-z]:[\\/][^"'\s>|)]*)["']?/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const p = m[1].replace(/[\\/]+$/, '');
    if (p) out.push(p);
  }
  return out;
}

function norm(p) {
  return String(p).replace(/\\/g, '/').replace(/\/+$/, '');
}

/** 路径存在（兼容 Windows 盘符大小写）。 */
function exists(p) {
  try { return fs.existsSync(p); } catch (e) { return false; }
}

/**
 * 体检一个仓。
 * @returns {{ok:boolean, root:string, hooks:Array, manifestEntries:Array, configPaths:Array, breaks:Array}}
 */
function checkRepo(root, opts) {
  const o = opts || {};
  const breaks = [];
  const hooks = [];
  const manifestEntries = [];
  const configPaths = [];

  const hookDir = path.join(root, '.git', 'hooks');
  if (fs.existsSync(hookDir)) {
    for (const name of fs.readdirSync(hookDir)) {
      if (name.endsWith('.sample') || /\.bak-\d{4}-\d{2}-\d{2}$/.test(name)) continue;
      const fp = path.join(hookDir, name);
      let st;
      try { st = fs.statSync(fp); } catch (e) { continue; }
      if (!st.isFile()) continue;
      let text = '';
      try { text = fs.readFileSync(fp, 'utf8'); } catch (e) { continue; }
      const row = { hook: name, nodePaths: [], missing: [], absPaths: [], foreign: [] };

      for (const raw of extractNodePaths(text)) {
        /* shell 变量展开：$ROOT / ${ROOT} 视作仓根（钩子里最常见的写法） */
        const p = raw.replace(/\$\{?ROOT\}?/g, norm(root));
        row.nodePaths.push(p);
        if (!exists(p)) { row.missing.push(p); breaks.push({ kind: 'hook-script-missing', where: '.git/hooks/' + name, target: p }); }
      }
      for (const p of extractAbsPaths(text)) {
        /* 只关心"别的仓/已删目录"的引用；node 自身、当前仓内部不算 */
        const np = norm(p);
        if (!np.includes('/')) continue;
        row.absPaths.push(p);
        const inThisRepo = norm(root).toLowerCase().indexOf(np.toLowerCase()) === 0 || np.toLowerCase().indexOf(norm(root).toLowerCase()) === 0;
        if (!inThisRepo) {
          row.foreign.push(p);
          if (!exists(p)) breaks.push({ kind: 'hook-foreign-gone', where: '.git/hooks/' + name, target: p });
        }
      }
      hooks.push(row);
    }
  }

  /* manifest entry 里点名的 scripts/... 是否存在 */
  const manifestDir = path.join(root, 'regression', 'manifests');
  if (fs.existsSync(manifestDir)) {
    for (const f of fs.readdirSync(manifestDir)) {
      if (!f.endsWith('.json')) continue;
      let j;
      try { j = JSON.parse(fs.readFileSync(path.join(manifestDir, f), 'utf8')); } catch (e) { continue; }
      const items = Array.isArray(j.parts) ? j.parts : Array.isArray(j.intents) ? j.intents : Array.isArray(j.tools) ? j.tools : [];
      if(f==='arch-parts.json'){
        const issues=require('./lib/tenonrail-part-links.cjs').audit(root,items);
        breaks.push(...issues);
      }
      for (const it of items) {
        const entry = String(it.entry || '');
        const rels = entry.match(/(?:^|\s)(scripts\/[A-Za-z0-9_./-]+\.cjs)/g) || [];
        for (const raw of rels) {
          const rel = raw.trim();
          const abs = path.join(root, rel.split('/').join(path.sep));
          manifestEntries.push({ file: f, id: it.id, rel: rel });
          if (!exists(abs)) breaks.push({ kind: 'manifest-entry-missing', where: f + '#' + (it.id || '?'), target: rel });
        }
      }
    }
  }

  /* config/*.json 里的绝对路径（--all 才查，默认不查，避免噪音） */
  if (o.all) {
    const configDir = path.join(root, 'config');
    if (fs.existsSync(configDir)) {
      for (const f of fs.readdirSync(configDir)) {
        if (!f.endsWith('.json')) continue;
        let text = '';
        try { text = fs.readFileSync(path.join(configDir, f), 'utf8'); } catch (e) { continue; }
        for (const p of extractAbsPaths(text)) {
          configPaths.push({ file: f, p: p });
          if (!exists(p)) breaks.push({ kind: 'config-path-gone', where: 'config/' + f, target: p });
        }
      }
    }
  }

  return { ok: breaks.length === 0, root: root, hooks: hooks, manifestEntries: manifestEntries, configPaths: configPaths, breaks: breaks };
}

/* ---------------- 自检 ---------------- */

function selfCheck() {
  const checks = [];
  const ck = function (n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading == null ? '' : reading).slice(0, 70) }); };
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-wiring-'));
  try {
    const repo = path.join(tmp, 'repo');
    fs.mkdirSync(path.join(repo, '.git', 'hooks'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'regression', 'manifests'), { recursive: true });

    /* 活的钩子：指向本仓真实存在的脚本 */
    fs.writeFileSync(path.join(repo, 'scripts', 'ok.cjs'), '', 'utf8');
    fs.writeFileSync(path.join(repo, '.git', 'hooks', 'pre-commit'),
      '#!/bin/sh\nnode "' + path.join(repo, 'scripts', 'ok.cjs').replace(/\\/g, '/') + '" --pre\n', 'utf8');
    ck('健康钩子不报断线', checkRepo(repo).ok === true);

    /* 断的钩子：指向不存在的脚本 */
    fs.writeFileSync(path.join(repo, '.git', 'hooks', 'post-commit'),
      '#!/bin/sh\nnode "' + path.join(repo, 'scripts', 'gone.cjs').replace(/\\/g, '/') + '" --x\n', 'utf8');
    const r1 = checkRepo(repo);
    ck('缺脚本的钩子被检出', r1.breaks.some(function (b) { return b.kind === 'hook-script-missing' && b.where.endsWith('post-commit'); }), r1.breaks.length + ' 条');

    /* 指向已不存在的别的仓 */
    fs.writeFileSync(path.join(repo, '.git', 'hooks', 'post-merge'),
      '#!/bin/sh\nnode "Z:/nowhere-xyz/scripts/x.cjs" --once\n', 'utf8');
    const r2 = checkRepo(repo);
    ck('指到已删外仓被检出', r2.breaks.some(function (b) { return b.kind === 'hook-foreign-gone'; }));

    /* .bak 不算断线 */
    fs.writeFileSync(path.join(repo, '.git', 'hooks', 'pre-commit.bak-2026-12-09'), 'node "Z:/x.cjs"\n', 'utf8');
    const r3 = checkRepo(repo);
    ck('备份钩子被跳过', !r3.breaks.some(function (b) { return b.where.indexOf('.bak-') >= 0; }));

    /* manifest entry 缺脚本 */
    fs.writeFileSync(path.join(repo, 'regression', 'manifests', 'arch-parts.json'),
      JSON.stringify({ parts: [{ id: 'p1', entry: 'node scripts/nope.cjs --x' }, { id: 'p2', entry: 'node scripts/ok.cjs' }] }), 'utf8');
    const r4 = checkRepo(repo);
    ck('manifest entry 缺脚本被检出', r4.breaks.some(function (b) { return b.kind === 'manifest-entry-missing' && b.target === 'scripts/nope.cjs'; }));

    /* 全绿仓 */
    const clean = path.join(tmp, 'clean');
    fs.mkdirSync(path.join(clean, '.git', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(clean, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nexit 0\n', 'utf8');
    ck('空钩子仓判绿', checkRepo(clean).ok === true);

    /* 本仓绝对路径不算 foreign */
    const within = path.join(repo, '.git', 'hooks', 'post-checkout');
    fs.writeFileSync(within, '#!/bin/sh\nnode "' + path.join(repo, 'scripts', 'ok.cjs').replace(/\\/g, '/') + '"\n', 'utf8');
    const r5 = checkRepo(repo);
    ck('本仓绝对路径不算外仓', !r5.breaks.some(function (b) { return b.where.endsWith('post-checkout'); }));
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 夹具不构成判据 */ }
  }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

/* ---------------- CLI ---------------- */

function main(argv) {
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
    console.log('[接线体检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    return r.ok ? 0 : 1;
  }
  const rootArg = (argv.find(function (a) { return a.indexOf('--root=') === 0; }) || '').slice(7);
  const root = rootArg ? path.resolve(rootArg) : process.cwd();
  if (!fs.existsSync(root)) { console.error('仓不存在：' + root); return 2; }
  const r = checkRepo(root, { all: argv.indexOf('--all') >= 0 });

  console.log('[接线体检] 仓=' + norm(root));
  console.log('  钩子 ' + r.hooks.length + ' 个，manifest entry ' + r.manifestEntries.length + ' 条' + (r.configPaths.length ? '，config 路径 ' + r.configPaths.length + ' 条' : ''));
  if (r.ok) { console.log('  ✓ 无断线'); return 0; }
  console.log('  ✗ 断线 ' + r.breaks.length + ' 条：');
  r.breaks.forEach(function (b) { console.log('    [' + b.kind + '] ' + b.where + ' → ' + b.target + (b.why?'　'+b.why:'')); });
  return 1;
}

module.exports = { checkRepo: checkRepo, selfCheck: selfCheck, extractNodePaths: extractNodePaths };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
