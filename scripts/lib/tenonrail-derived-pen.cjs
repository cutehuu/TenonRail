#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 派生笔（2026-11-26 主人令："改派生表必须改源头，记教训必须做成机制"）
 *
 * 病（今天实证）：手工改 regression/manifests/ship-rail.json 把 red-prevention-coverage
 * 归 machine 轨，看着改对了；下次 `tenonrail-ship-rail.cjs --write` 按源头(suite-labels 的 line)
 * 又推回 ship ⇒ 白改，且当时还以为完成（半套）。各派生件自己写了"不手改"，但没人拦。
 *
 * 正路：所有派生件集中登记（源 + 重生成命令 + --check 命令），派生笔统一：
 *   --check          逐张核"在盘表 == 源推导结果"（调每个派生件自己的 --check）
 *   --plan <派生表>  告诉你要改哪个源、跑什么命令，而不是直接改表
 *   --guard <路径>   提交前钩：若改动文件路径是派生表 ⇒ 拒并指路源（从机制上堵手改）
 *   --self-check
 *
 * 本件不重造任何派生逻辑——只做登记 + 汇总 + 门禁。判据级不变量：
 *   N1 登记表每条都能解析到在盘派生件与重生成命令；
 *   N2 --guard 对手改派生表返回拒，对源文件放行；
 *   N3 变异自证：把路径换成派生表，guard 必拒。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');

/**
 * 派生件登记表。source = 真正要改的源头；regen = 重生成命令；check = 新鲜度检查命令。
 * note 断言：派生件文件头都写"由 <regen> 生成"，可机器核。
 */
const REGISTRY = [
  { id: 'ship-rail', file: 'regression/manifests/ship-rail.json',
    source: 'regression/suite-labels.json（line 申报）＋ regression/manifests/ship-rail.json.forceShip（点名）',
    regen: 'scripts/tenonrail-ship-rail.cjs --write', check: 'scripts/tenonrail-ship-rail.cjs --check',
    why: '三轨归类由读集/line 申报推导；手改 rail 表必被 --write 覆盖' },
  { id: 'sweep-hosts', file: 'regression/manifests/sweep-hosts.json',
    source: "scripts/tenonrail-sweep-hosts.cjs 扫 scripts/ 内 attach('x') 宿主点（源文件即生成器本身）",
    regen: 'scripts/tenonrail-sweep-hosts.cjs --write', check: 'scripts/tenonrail-sweep-hosts.cjs --check',
    why: '宿主表由 attach 点扫描生成' },
  { id: 'suite-count', file: 'regression/ci-subset.json',
    source: 'regression/local/*.cjs 在盘集合 + regression/suite-labels.json',
    regen: 'scripts/tenonrail-suite-count.cjs --sync', check: 'scripts/tenonrail-suite-stats.cjs --only=ci-subset',
    why: '套件清单由在盘件推导' },
  { id: 'page-build', file: 'regression/domains/page-build.json',
    source: 'content/ 内容指纹',
    regen: 'scripts/tenonrail-page-build.cjs --write', check: 'scripts/tenonrail-page-build.cjs --check',
    why: 'build_id 由 canonical 内容指纹生成' },
  { id: 'tool-registry', file: 'regression/manifests/tenonrail-tools.json',
    /* 2026-11-26：从带通配符的 'scripts/tenonrail-*.cjs' 改成具体生成器路径——
       派生笔的源提取只认真实路径，通配符匹配不上在盘工具，新增 CLI 时必然误挡"源+表同笔"。 */
    source: 'scripts/tenonrail-tool-registry.cjs（生成器；在盘顶层工具由它扫描）',
    regen: 'scripts/tenonrail-console.cjs 造零件 --exec --registry=tools --sync', check: 'scripts/tenonrail-tool-registry.cjs --check',
    why: '工具册由在盘 CLI 同步' },
];

function reg() { return REGISTRY.slice(); }
function isDerived(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  return REGISTRY.some(function (r) { return r.file === p || p.endsWith('/' + r.file); });
}
function planFor(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  const hit = REGISTRY.filter(function (r) { return r.file === p || p.endsWith('/' + r.file); });
  if (!hit.length) return { derived: false, why: '不是登记的派生表，可改' };
  return { derived: true, file: hit[0].file, source: hit[0].source,
    regen: 'node ' + hit[0].regen, check: 'node ' + hit[0].check, why: hit[0].why };
}
/** 提交钩：改动路径命中派生表 ⇒ 拒（返回 ok:false + 指路）。 */
function guard(paths) {
  const list = Array.isArray(paths) ? paths : [paths];
  const bad = list.filter(isDerived);
  if (!bad.length) return { ok: true, blocked: [] };
  return { ok: false, blocked: bad.map(function (p) { return planFor(p); }),
    why: '派生表不许直接改：改源头再重生成（否则下次 --write 必覆盖你的改动）' };
}
/**
 * 提交钩（带源同笔豁免）：改派生表，除非同源文件也在同笔改动里（＝改了源再重生成，合法）。
 * 这是"改派生表必须改源头"的机制落地：手改派生表 ⇒ 拒；源+表同笔 ⇒ 放行。
 */
function guardWithSources(paths) {
  const list = (Array.isArray(paths) ? paths : [paths]).map(function (p) {
    return String(p || '').replace(/\\/g, '/');
  });
  const derivedHit = list.filter(isDerived);
  if (!derivedHit.length) return { ok: true, blocked: [], why: '无派生表改动' };
  /* 2026-11-26：机器自动重生成豁免——发版收口/工具 --write 会提交重生成的派生账，
     其源（attach 点等）早在上次提交，不在本笔。旗标只由 release-commit 子进程带，
     手改派生表的人没有这个旗标，仍被拦。放行留痕，不静默。 */
  if (String(process.env.TENONRAIL_DERIVED_AUTO || '') === '1') {
    return { ok: true, blocked: [], auto: true, derived: derivedHit,
      why: '机器自动重生成（TENONRAIL_DERIVED_AUTO=1）：' + derivedHit.join('、') + ' 源已在上次提交' };
  }
  /* 源同笔豁免：派生表的 source 字段里点名的路径/前缀出现在本次暂存清单里 */
  const blocked = derivedHit.filter(function (p) {
    const info = planFor(p);
    const srcText = String(info.source || '');
    const srcPaths = srcText.match(/[\w./-]+\.(?:json|cjs|js)/g) || [];
    /* 源路径不许把派生表自己算进去（ship-rail 的 forceShip 就在自己文件里）——
       否则"手改派生表"永远被自己豁免，guard 形同虚设。 */
    return !srcPaths.some(function (sp) {
      if (sp === p || p.endsWith('/' + sp)) return false;
      return list.some(function (x) {
        if (x === p) return false;
        return x === sp || x.endsWith('/' + sp) || sp.endsWith('/' + x);
      });
    });
  });
  if (!blocked.length) return { ok: true, blocked: [], why: '派生表与源同笔（合法重生成）' };
  return { ok: false, blocked: blocked.map(planFor),
    why: '改派生表必须改源头：这些表被直接改动但源未同笔，下次 --write 会覆盖你的改动' };
}

/**
 * 2026-11-27 主人令「派生笔不该是闸，是工具，主动把提交的事情做好」：
 * 对暂存面里被改的派生表，**按登记表写死的 regen 命令重生成**（不是拒提交）。
 * 手改派生表 → 机器按源推导结果覆盖回去 → 提交顺畅通过；只有重生成命令真失败才返回 notOk。
 * 注意：regen 来自登记表常量，不接受暂存内容拼接，无命令注入面。
 */
function syncStaged(paths, opts) {
  const o = opts || {};
  const list = (Array.isArray(paths) ? paths : [paths]).map(function (p) {
    return String(p || '').replace(/\\/g, '/');
  });
  const hits = list.filter(isDerived);
  if (!hits.length) return { ok: true, synced: [], why: '无派生表改动' };
  if (String(process.env.TENONRAIL_DERIVED_AUTO || '') === '1') {
    return { ok: true, synced: [], skipped: hits, why: '机器自带旗标，源已在上次提交' };
  }
  const synced = [];
  const failed = [];
  const seen = {};
  hits.forEach(function (p) {
    if (seen[p]) return;
    seen[p] = 1;
    const info = planFor(p);
    const argv = String(info.regen || '').split(/\s+/).filter(Boolean);
    if (argv.length < 2) { failed.push({ file: p, why: '登记表无 regen 命令' }); return; }
    if (o.dryRun) { synced.push({ file: p, regen: info.regen, dry: true }); return; }
    if (info.file === 'regression/manifests/tenonrail-tools.json') {
      const gate = require('./tenonrail-console-gate.cjs');
      let parent;
      try { parent = JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION); } catch { parent = null; }
      if (!parent || !Array.isArray(parent.args) || !gate.verifyAction(ROOT,parent.machine,parent.args).ok) {
        failed.push({file:p,regen:info.regen,why:'[BLOCKED] 工具登记需要当前提交的中控派发'});
        return;
      }
      if (parent.taskId) argv.push('--task-id='+parent.taskId);
    }
    const run = cp.spawnSync(process.execPath, argv.slice(1), {
      cwd: ROOT, encoding: 'utf8', timeout: o.timeout || 120000,
    });
    if (run.status !== 0) {
      failed.push({ file: p, regen: info.regen, why: String((run && run.stderr) || '').slice(-200) });
    } else {
      synced.push({ file: p, regen: info.regen, why: '已按源重生成' });
    }
  });
  return { ok: failed.length === 0, synced: synced, failed: failed,
    why: failed.length ? '派生表重生成失败（源推导不出，须人查）：' + failed.map(function (f) { return f.file; }).join('、')
      : '已把 ' + synced.length + ' 张派生表按源重生成，无需手改' };
}

/** 汇总核新鲜：逐条调各自 check 命令，返回哪些表不新鲜。 */
function checkAll(opts) {
  const o = opts || {};
  const rows = REGISTRY.map(function (r) {
    const exists = fs.existsSync(path.join(ROOT, r.file));
    if (!exists) return { id: r.id, ok: false, why: '派生表不在盘：' + r.file };
    let res = { ok: true, why: '（跳过实跑：opts.noExec）' };
    if (!o.noExec) {
      const argv = r.check.split(' ');
      const run = cp.spawnSync(process.execPath, argv.slice(1), { cwd: ROOT, encoding: 'utf8', timeout: o.timeout || 120000 });
      res = { ok: run.status === 0, why: String((run && run.stdout) || '').trim().split('\n').slice(-1)[0] || '' };
    }
    return { id: r.id, file: r.file, source: r.source, regen: r.regen, ok: res.ok, why: res.why };
  });
  return { ok: rows.every(function (x) { return x.ok; }), rows: rows };
}

function selfCheck() {
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  add('N1 派生表全在盘', REGISTRY.every(function (r) { return fs.existsSync(path.join(ROOT, r.file)); }));
  add('N1 每条有源/重生成命令', REGISTRY.every(function (r) { return !!r.source && /--write|--sync/.test(r.regen) && !!r.check; }));
  add('N2 guard 对派生表拒', guard(['regression/manifests/ship-rail.json']).ok === false);
  add('N2 guard 对源文件放行', guard(['regression/suite-labels.json']).ok === true);
  add('N3 变异：换成别的表仍拒', guard(['regression/manifests/sweep-hosts.json']).ok === false);
  add('plan 给得出源与命令', planFor('regression/manifests/ship-rail.json').regen === 'node scripts/tenonrail-ship-rail.cjs --write');
  add('源+表同笔放行（合法重生成）', guardWithSources(['regression/manifests/ship-rail.json', 'regression/suite-labels.json']).ok === true);
  add('只改派生表被拒（手改病根）', guardWithSources(['regression/manifests/ship-rail.json']).ok === false);
  add('非派生表放行', guardWithSources(['scripts/lib/tenonrail-new.cjs']).ok === true);
  /* 机器例外（2026-11-26 发版实证）：旗标下放行且留痕，不是静默绕过。
     用进程内临时置位测，测完恢复——不污染调用者环境。 */
  (function () {
    const saved = process.env.TENONRAIL_DERIVED_AUTO;
    try {
      process.env.TENONRAIL_DERIVED_AUTO = '1';
      const r = guardWithSources(['regression/manifests/sweep-hosts.json']);
      add('机器例外：旗标下放行且留痕（auto+why）', r.ok === true && r.auto === true && /机器自动重生成/.test(r.why || ''));
    } finally {
      if (saved === undefined) delete process.env.TENONRAIL_DERIVED_AUTO;
      else process.env.TENONRAIL_DERIVED_AUTO = saved;
    }
  })();
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  const a = process.argv.slice(2);
  if (!a.length) {
    console.log([
      '派生笔 · 改派生表必须改源头（记教训做成机制）',
      '  --check                汇总核各派生表新鲜',
      '  --plan <派生表路径>   告诉源在哪、跑什么重生成命令',
      '  --guard <路径...>     提交前钩：改派生表即拒并指路',
      '  --self-check',
    ].join('\n'));
    return 0;
  }
  if (a[0] === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  if (a[0] === '--check') {
    const r = checkAll({ noExec: a.indexOf('--no-exec') >= 0 });
    console.log(JSON.stringify(r, null, 2));
    return r.ok ? 0 : 1;
  }
  if (a[0] === '--plan') { console.log(JSON.stringify(planFor(a[1]), null, 2)); return 0; }
  if (a[0] === '--sync') {
    /* 工具形态：把给定派生表按源重生成，不拒、不指路——提交前由闸主动调。 */
    const r = syncStaged(a.slice(1).filter(function (x) { return x !== '--dry-run'; }),
      { dryRun: a.indexOf('--dry-run') >= 0 });
    console.log(JSON.stringify(r, null, 2));
    return r.ok ? 0 : 1;
  }
  if (a[0] === '--guard') {
    /* 默认带源同笔豁免（提交钩语义）；--strict 时不豁免，纯判"是不是派生表"。 */
    const r = a.indexOf('--strict') >= 0 ? guard(a.slice(1).filter(function (x) { return x !== '--strict'; }))
      : guardWithSources(a.slice(1));
    console.log(JSON.stringify(r, null, 2));
    return r.ok ? 0 : 1;
  }
  console.error('[派生笔] 未知命令，先无参看用法');
  return 2;
}

/**
 * 2026-11-29 产生端根治（全域纲领）：派生表"重生成"必须幂等。
 * 旧病：at 时间戳每次 --write/--sync 无条件更新 ⇒ 每次重生成内容都变 ⇒
 * release-commit 三轮 add 永远追不上（同一坑三次：arch-parts/sweep-hosts/tenonrail-tools）。
 * 正路：内容真变才更新 at，且字节没变就不写盘。三张曾不幂等的表（ship-rail/sweep-hosts/
 * tool-registry）统一走这两个函数，不再各写一遍。
 */
function stableAt(file, contentChanged) {
  if (contentChanged) return new Date().toISOString();
  try {
    const old = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    if (typeof old.at === 'string') return old.at;
  } catch (e) {}
  return new Date().toISOString();
}

function writeIfChanged(file, obj) {
  if (!REGISTRY.some(entry => entry.file === file)) throw new Error('未登记的派生路径：' + file);
  const abs = path.join(ROOT, file);
  const text = JSON.stringify(obj, null, 2) + '\n';
  let oldText = null;
  try { oldText = fs.readFileSync(abs, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const changed = oldText !== text;
  const ledger = require('./tenonrail-machine-ledger.cjs');
  const expected = ledger.hashOfText(text);
  if (!changed) {
    const row = ledger.readLedger(ROOT).filter(entry => entry.path === file).at(-1);
    if (row?.hash === expected && row.machine === 'tenonrail-derived-pen') return { changed, at: obj.at };
  }
  require('./tenonrail-ro-guard.cjs').install(module, __filename);
  try {
    if (changed) fs.writeFileSync(abs, text, 'utf8');
    const row = ledger.record(ROOT, 'apply', file, { machine: 'tenonrail-derived-pen' });
    if (row?.hash !== expected) throw new Error('派生物字节与出身凭据不一致：' + file);
  } catch (error) {
    if (changed && fs.existsSync(abs) && fs.readFileSync(abs, 'utf8') === text) {
      if (oldText === null) fs.unlinkSync(abs);
      else fs.writeFileSync(abs, oldText, 'utf8');
    }
    throw error;
  }
  return { changed, at: obj.at };
}

module.exports = { ROOT: ROOT, REGISTRY: REGISTRY, reg: reg, isDerived: isDerived,
  planFor: planFor, guard: guard, guardWithSources: guardWithSources,
  syncStaged: syncStaged, checkAll: checkAll, selfCheck: selfCheck,
  stableAt: stableAt, writeIfChanged: writeIfChanged };
if (require.main === module) process.exit(main());
