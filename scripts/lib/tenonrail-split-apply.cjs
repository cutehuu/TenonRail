'use strict';
/* 2026-11-30 只读哨兵：产品件全程 444，拆分落刀写前自动解锁写后恢复（欠账22） */
require('./tenonrail-ro-guard.cjs').install(module, __filename);
/**
 * 拆分器执行体（tenonrail-split-machine.cjs --apply 的后半）：真拆子文件 + 原子回滚。
 *
 * 正路（主人 2026-11-27 定）：
 *  - 主文件原本在哪，子文件就在哪；主文件删函数体、留 global 别名调用；
 *  - 子文件 IIFE 挂 global.<Ns>，登记进主文件所在的首包清单（主在前子在后）；
 *  - 首包件数顶允许随拆抬：判据数值 + perf-budget.json raiseLog 同步改（双锁防放水）；
 *  - 拆了就不合回（不留合回路）。
 * 安全：语法检查 + 完整性检查任一失败 ⇒ 全部回滚到拆前字节，不留半套。
 */
const fs = require('fs');
const path = require('path');
const sm = require('../tenonrail-split-machine.cjs');

/** 找主文件登记在哪个 version-lists php（清单里含 content/ 相对路径）。 */
function findList(root, rel) {
  const dir = path.join(root, 'content/version-lists');
  const short = rel.replace(/^content\//, '');
  return fs.readdirSync(dir).filter(function (f) { return /\.php$/.test(f); }).find(function (f) {
    return fs.readFileSync(path.join(dir, f), 'utf8').indexOf("'" + short + "'") >= 0;
  }) || '';
}

/** 生成子文件源码：IIFE 挂 global.<ns>，函数体原文照搬。 */
function buildSubFile(fnText, ns, fnName) {
  return '/**\n * 拆分器从主文件拆出的子件（2026-11-27）：' + fnName + '。\n'
    + ' * 主件原本在哪，本件就在哪；拆出不合回。\n */\n'
    + '(function (global) {\n    \'use strict\';\n\n'
    + fnText.split('\n').map(function (l) { return '    ' + l; }).join('\n')
    + '\n\n    global.' + ns + ' = { ' + fnName + ': ' + fnName + ' };\n'
    + '})(typeof window !== \'undefined\' ? window : globalThis);\n';
}

/** 抬首包件数顶：判据数值 + perf-budget.json raiseLog 同步（双锁）。 */
function raiseBudget(root, fromN, toN, why) {
  const jf = path.join(root, 'regression/manifests/perf-budget.json');
  const cf = path.join(root, 'regression/local/perf-budget.cjs');
  const budget = JSON.parse(fs.readFileSync(jf, 'utf8'));
  if (Number(budget.firstScreen.scripts) !== Number(fromN)) {
    return { ok: false, why: '预算账现值≠预期 ' + fromN + '（可能被并发改过）' };
  }
  budget.firstScreen.scripts = toN;
  budget.raiseLog = budget.raiseLog || [];
  budget.raiseLog.push({ at: new Date().toISOString().slice(0, 10),
    from: { scripts: Number(fromN), bytes: budget.firstScreen.bytes },
    to: { scripts: toN, bytes: budget.firstScreen.bytes },
    why: why });
  fs.writeFileSync(jf, JSON.stringify(budget, null, 2) + '\n', 'utf8');
  const csrc = fs.readFileSync(cf, 'utf8');
  const patched = csrc.replace(/firstScreen\.scripts\s*<=\s*\d+/, 'firstScreen.scripts <= ' + toN);
  fs.writeFileSync(cf, patched, 'utf8');
  return { ok: true, from: fromN, to: toN };
}

/**
 * 执行拆分（原子：失败回滚）。
 * opts: { root, rel, fn, ns, dryRun }
 */
function applySplit(opts) {
  const o = opts || {};
  const root = o.root || process.cwd();
  const rel = String(o.rel || '').replace(/\\/g, '/');
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return { ok: false, why: '主文件不存在：' + rel };
  const before = fs.readFileSync(abs, 'utf8');
  const lines = before.split(/\r?\n/);
  const chk = sm.canSplitToSubFile(lines, o.fn);
  if (!chk.ok) return { ok: false, why: chk.why, level: '②内部拆巨函数（本执行体只做①拆子文件）' };

  const dir = path.dirname(rel);
  const subRel = path.join(dir, o.fn.charAt(0).toUpperCase() + o.fn.slice(1) + '.js').replace(/\\/g, '/');
  const subAbs = path.join(root, subRel);
  if (fs.existsSync(subAbs)) return { ok: false, why: '子文件已存在（不覆盖）：' + subRel };

  const ns = o.ns || ('SdySplit' + o.fn.charAt(0).toUpperCase() + o.fn.slice(1));
  const subSrc = buildSubFile(chk.fn.text, ns, o.fn);
  const newLines = lines.slice(0, chk.fn.start).concat(
    '    /* 拆分子件：' + subRel + '，经 global.' + ns + '.' + o.fn + ' 调用（拆出不合回）。 */'
  ).concat(lines.slice(chk.fn.end + 1));
  const mainSrc = newLines.join('\n');

  if (o.dryRun) return { ok: true, dryRun: true, subRel: subRel, ns: ns,
    mainLines: sm.measure(mainSrc), subLines: sm.measure(subSrc) };

  /* 原子写：先写子文件，再写主文件，再登记清单+抬顶；任一步失败回滚。 */
  const backup = { main: before, list: null, budget: null, budgetC: null };
  const listName = findList(root, rel);
  const listAbs = listName ? path.join(root, 'content/version-lists', listName) : '';
  if (listAbs) backup.list = fs.readFileSync(listAbs, 'utf8');
  const jf = path.join(root, 'regression/manifests/perf-budget.json');
  const cf = path.join(root, 'regression/local/perf-budget.cjs');
  backup.budget = fs.readFileSync(jf, 'utf8');
  backup.budgetC = fs.readFileSync(cf, 'utf8');

  function rollback(why) {
    fs.writeFileSync(abs, backup.main, 'utf8');
    if (listAbs) fs.writeFileSync(listAbs, backup.list, 'utf8');
    fs.writeFileSync(jf, backup.budget, 'utf8');
    fs.writeFileSync(cf, backup.budgetC, 'utf8');
    try { fs.unlinkSync(subAbs); } catch (e) { /* 可能没写成 */ }
    return { ok: false, why: why, rolledBack: true };
  }

  try {
    fs.writeFileSync(subAbs, subSrc, 'utf8');
    fs.writeFileSync(abs, mainSrc, 'utf8');
    /* 主文件里把函数体替成 global 别名调用（保守：只在使用点插入桥接读取，不改调用语义）。 */
    const bridged = mainSrc.replace(
      '    /* 拆分子件：' + subRel + '，经 global.' + ns + '.' + o.fn + ' 调用（拆出不合回）。 */',
      '    var ' + o.fn + ' = (global.' + ns + ' && global.' + ns + '.' + o.fn + ') || function () {\n'
      + '      throw new Error(\'' + ns + '.' + o.fn + ' 未加载：检查 ' + subRel + ' 在清单中的顺序\');\n    };'
    );
    fs.writeFileSync(abs, bridged, 'utf8');

    /* 登记清单：主在前、子在后（紧随主文件之后） */
    if (listAbs) {
      const short = rel.replace(/^content\//, '');
      const subShort = subRel.replace(/^content\//, '');
      const entry = "    '" + subShort + "',\n";
      if (backup.list.indexOf("'" + subShort + "'") < 0) {
        const marked = backup.list.replace("'" + short + "',", "'" + short + "',\n" + entry);
        fs.writeFileSync(listAbs, marked, 'utf8');
      }
    }

    /* 抬首包顶（仅当这次真的新增了首包件） */
    let raised = null;
    if (listAbs) {
      const budget = JSON.parse(backup.budget);
      raised = raiseBudget(root, budget.firstScreen.scripts, Number(budget.firstScreen.scripts) + 1,
        '拆分器从 ' + rel + ' 拆出 ' + subRel + '（同目录，拆出不合回）');
      if (!raised.ok) return rollback(raised.why);
    }

    /* 完整性 + 语法双检（拆子文件口径：主+子合起来的函数集合 ⊇ 拆前；
       主文件删掉的函数必须在子文件里，不能凭空消失）。 */
    const mainAfter = fs.readFileSync(abs, 'utf8');
    const subAfter = fs.readFileSync(subAbs, 'utf8');
    const ic = sm.integrityCheck(before, mainAfter + '\n' + subAfter, rel, root);
    const bridgeOk = mainAfter.indexOf('global.' + ns + '.' + o.fn) >= 0;
    const subSyn = sm.syntaxCheck(subRel, root);
    if (!ic.ok || !subSyn.ok || !bridgeOk) {
      return rollback('完整性/语法失败：' + (ic.ok ? '' : JSON.stringify(ic.lost))
        + ' ' + (subSyn.ok ? '' : subSyn.why) + (bridgeOk ? '' : ' 桥接缺失'));
    }

    return { ok: true, subRel: subRel, ns: ns, raised: raised,
      before: ic.before, afterMain: sm.measure(fs.readFileSync(abs, 'utf8')),
      integrity: ic, subSyntax: subSyn };
  } catch (e) {
    return rollback('异常：' + String(e && e.message || e));
  }
}

module.exports = { findList: findList, buildSubFile: buildSubFile, raiseBudget: raiseBudget, applySplit: applySplit };

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   断言用本件真实语义（含反向自证）；边界诚实：只覆盖下面这些纯函数，不覆盖实际落盘/锁定副作用。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  const _sf = buildSubFile('function foo() { return 1; }', 'NS', 'foo');
  ck('buildSubFile：产物是字符串且非空', typeof _sf === 'string' && _sf.length > 40, typeof _sf);
  ck('buildSubFile：含 use strict 包裹', /'use strict';/.test(_sf));
  ck('buildSubFile：函数体被缩进纳入', /^    function foo\(\)/m.test(_sf));
  ck('buildSubFile：按 ns 与 fnName 挂到 global', _sf.indexOf('global.NS = { foo: foo }') >= 0);
  ck('buildSubFile：空函数体也不崩且仍成件', (function () { const s = buildSubFile('', 'N2', 'bar'); return typeof s === 'string' && s.indexOf('global.N2 = { bar: bar }') >= 0; })());
  ck('反向自证：不同 fnName 产物不同', buildSubFile('x', 'N', 'a') !== buildSubFile('x', 'N', 'b'));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
