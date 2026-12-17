'use strict';

/**
 * 方案预演（规范 §4.2-630 的可执行面）。
 *
 * 一条命令跑完「翻面才会激活」的四条开刀门 + 自报清单差集 + path:line 回读核，
 * 并吐出落刀轮要逐文件 Read 的清单。判据一律 require lib 里那四个函数——
 * 本脚本不写第二套判据（同一个判据出现两份实现、各自演化，正是本刀要治的病）。
 *
 * 用法：node scripts/tenonrail-plan-preflight.cjs docs/某实施方案.md
 * 退出码：0 = 无红；1 = 有红（红项逐条打印）。
 */

const fs = require('fs');
const path = require('path');

const audit = require('./lib/tenonrail-impl-audit.cjs');
const how = require('./lib/tenonrail-plan-how.cjs');
const chain = require('./lib/tenonrail-plan-chain.cjs');
const harden = require('./lib/tenonrail-plan-harden.cjs');
const cite = require('./lib/tenonrail-plan-cite-verify.cjs');
const deepRoot = require('./lib/tenonrail-plan-deep-root.cjs');
const diffCheck = require('./lib/tenonrail-plan-diff-check.cjs');
require('./lib/tenonrail-docs-read.cjs').installFsFallback();

const ROOT = path.join(__dirname, '..');

/** 只在内存里翻面，不改盘上的方案。 */
function asOpened(md) {
  return String(md || '').replace(/状态：\s*未开刀/, '状态：已开刀');
}

function readInput(input, root) {
  const rel = String(input || '').replace(/\\/g, '/');
  const abs = path.isAbsolute(input) ? input : path.join(root, rel.replace(/\//g, path.sep));
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
    return { rel: rel, md: fs.readFileSync(abs, 'utf8') };
  }
  return { rel: '', md: String(input || '') };
}

function runPreflight(input, opts) {
  const root = (opts && opts.root) || ROOT;
  const got = readInput(input, root);
  const md = got.md;
  const flipped = asOpened(md);
  const fails = [];
  const fastLane = require('./lib/tenonrail-plan-fast-lane.cjs');
  if (fastLane.isSmallMark(md)) {
    fastLane.checkFastLane(md, root).fails.forEach(function (f) { fails.push(f); });
    fastLane.checkSmallSubstance(md, root).forEach(function (f) { fails.push(f); });
    take('diff 预检', diffCheck.checkPlanDiff(md, { root: root }));
    const phpPaths = require('./lib/tenonrail-plan-cut-guard.cjs').planPhpPaths(md);
    if (phpPaths.length) {
      const phpFails = [];
      require('./lib/tenonrail-plan-cut-guard.cjs').checkPhpLists(phpPaths, phpFails);
      take('575 PHP 两处在册', phpFails);
    }
    return {
      ok: fails.length === 0,
      plan: got.rel,
      fails: fails,
      small: true,
      l2Report: [],
      stampOk: true,
      kit: { products: 0, gates: 0, readbackCites: 0, readbackNeed: 0, shellLags: [], unregistered: [] },
      readList: [],
    };
  }

  function take(tag, list) {
    (list || []).forEach(function (f) { fails.push('[' + tag + '] ' + f); });
  }

  /* 2026-11-16v：对象门（§4.2-116/119/127/硬化的同一条病）——这四条判据考的都是
     「改哪一行、改坏什么、哪条环断」，对**显式声明零产品面**的稿（取证件、纯闸面刀）
     没有对象可考。原先对象门只挂在 `needsSqlNeighbor` 一个族上，于是照 `--shell --genre=取证件`
     写出来的稿必红 5 条，取证件永远到不了六项绿——「普适所有稿」就卡在这里。
     关门条件与 f拍同一条：只有稿里**显式写**「本刀产品文件清单：无」才关；
     未写／空标题／解析零条一律照旧全考（`hasProductSurface` 里判，不在这里判）。 */
  const hasProduct = harden.hasProductSurface(md);
  if (hasProduct) {
    take('116 实现审计', audit.checkImplAudit(flipped));
    take('119 实现细节/原句对照/119D', how.checkHow(flipped));
    take('127 逻辑链逐环', chain.checkChain(flipped));
    take('硬化 环名对齐', harden.checkHarden(flipped));
  } else {
    /* 只印不记红：这是「不施判」的显形，不是一条新红。 */
    console.log('[对象门] 稿内显式声明「本刀产品文件清单：无」⇒ 116／119／127／硬化 四族无对象，不施判（不是放宽：产品刀永远不会写这一句）');
  }
  take('633 自报清单差集', deepRoot.checkSelfDeclaredHeads(md));
  take('快稿通道', require('./lib/tenonrail-plan-fast-lane.cjs').checkFastLane(md, root).fails);
  take('537 path:line 回读', cite.checkCiteVerify(md, { root: root, maxFail: (opts && opts.maxFail) || 60 }));
  take('diff 预检', diffCheck.checkPlanDiff(md, { root: root }));
  const phpPaths = require('./lib/tenonrail-plan-cut-guard.cjs').planPhpPaths(md);
  if (phpPaths.length) {
    const phpFails = [];
    require('./lib/tenonrail-plan-cut-guard.cjs').checkPhpLists(phpPaths, phpFails);
    take('575 PHP 两处在册', phpFails);
  }

  // §4.2-630 补：两把镜像闸里的判据也要在写作期可见——
  // ① 点名套件的 L2 强度（verdictOpenedSuite，过去只有 plan-l2-hardening 在已开刀后才查）
  // ② 规范盖章是否盖住文首最新「日期起」（ruleStampCovers，写条文时常忘）
  const l2 = require('./lib/tenonrail-plan-l2.cjs');
  const suiteKeep = require('./lib/tenonrail-plan-suite-keep.cjs');
  const l2Report = [];
  if (l2.statusIsOpened(flipped) || l2.needsPreAudit(audit.planDocVer(md))) {
    const skip = suiteKeep.neighborStayNames(md);
    l2.suitePathsFromSelfTest(md).forEach(function (rel) {
      const base = rel.replace(/^.*\//, '').replace(/\.cjs$/, '');
      if (skip.indexOf(base) >= 0) return;
      const abs = path.join(root, rel.replace(/\//g, path.sep));
      if (!fs.existsSync(abs)) {
        l2Report.push({ suite: rel, ok: false, reason: '套件文件读不到' });
        return;
      }
      const v = l2.verdictOpenedSuite(flipped, fs.readFileSync(abs, 'utf8'));
      l2Report.push({ suite: rel, ok: !!v.ok, reason: v.reason || '' });
    });
  }
  l2Report.forEach(function (r) {
    if (!r.ok) fails.push('[119D L2 强度] ' + r.suite + '：' + r.reason);
  });

  let stampOk = true;
  try {
    const lock = require('../regression/local/ship-spec-lock.cjs');
    const stdPath = path.join(root, 'docs', '鲁班锁-实施方案标准规范.md');
    if (typeof lock.ruleStampCovers === 'function' && fs.existsSync(stdPath)) {
      stampOk = lock.ruleStampCovers(fs.readFileSync(stdPath, 'utf8')) === true;
      if (!stampOk) {
        fails.push('[423 盖章] 规范「规范规则至：」盖不住文首最新一条「日期起」（抬盖章，别改条文日期）');
      }
    }
  } catch (eLock) { /* 闸夹具可无该导出 */ }

  // 落刀前体检（落刀提速刀 ②）：清单格式闸读不到＝当场报，不必等翻面后 --cut-guard；
  // 回读条数、撞锁位、域/基线缺登记只列不拦——在写作期逼「已 Read」会诱导出 §4.2-624 禁止的自证字面。
  let health = { products: [], gates: [], formatFails: [] };
  let readback = { cites: 0, need: 0, enough: true };
  let shellLags = [];
  let unregistered = [];
  try {
    const reg = require('./lib/tenonrail-lock-registry.cjs');
    health = reg.listParseHealth(md);
    health.formatFails.forEach(function (f) { fails.push(f); });
    readback = reg.readbackHealth(md);
    const sc = reg.shellHealth(root);
    shellLags = (sc && sc.lags) || [];
    unregistered = reg.registrationGaps(root, health.products).filter(function (g) {
      return !g.literal || !g.inBaseline;
    });
  } catch (eReg) { /* 闸夹具可无该 lib */ }

  const set = {};
  (String(md).match(/[\w./-]+\.(?:js|cjs|php|java|css|json|mjs):\d+(?:-\d+)?/g) || []).forEach(function (c) {
    set[c] = 1;
  });
  return {
    ok: fails.length === 0,
    plan: got.rel,
    fails: fails,
    l2Report: l2Report,
    stampOk: stampOk,
    kit: {
      products: health.products.length,
      gates: health.gates.length,
      readbackCites: readback.cites,
      readbackNeed: readback.need,
      shellLags: shellLags.map(function (h) { return h.rel + ':' + h.line + '=' + h.found; }),
      unregistered: unregistered.map(function (g) { return g.rel; }),
    },
    readList: Object.keys(set).sort(),
  };
}

module.exports = {
  runPreflight: runPreflight,
  asOpened: asOpened,
};

if (require.main === module) {
  const arg = process.argv[2];
  if (!arg) {
    process.stderr.write('[tenonrail-plan-preflight] 用法：node scripts/tenonrail-plan-preflight.cjs docs/某实施方案.md\n');
    process.exit(2);
  }
  const r = runPreflight(arg);
  process.stdout.write('[入口] 写作顺序与空骨架：node scripts/tenonrail-plan-gate.cjs --text 与 --shell\n');
  if (r.ok && r.small) {
    process.stdout.write('[OK] 快稿小改：六节、产品清单、diff 或落刀正文、一把已挂上的套件。三审三核／116／119／127／域预言不跑（方案 ' + (r.plan || 'inline') + '）\n');
  } else if (r.ok) {
    process.stdout.write('[OK] 预演无红：四条开刀门 + 自报清单差集 + path:line 回读 + 点名套件 L2 强度 + 规范盖章 全过（方案 ' + (r.plan || 'inline') + '）\n');
    process.stdout.write('[L2 强度] 已核 ' + r.l2Report.length + ' 把点名套件；[盖章] ruleStampCovers=' + (r.stampOk ? 'ok' : 'fail') + '\n');
  } else {
    process.stdout.write('[FAIL] 预演红 ' + r.fails.length + ' 条：\n');
    r.fails.forEach(function (f) { process.stdout.write('  ' + f + '\n'); });
  }
  const k = r.kit || {};
  process.stdout.write('[体检] 清单可解析：产品 ' + k.products + ' 条 / 闸 ' + k.gates + ' 条；§4.2-625 回读 ' +
    k.readbackCites + ' 处 vs 标改 ' + k.readbackNeed + ' 个（条数不够只报，翻面后由 --cut-guard 拦）；壳号落后 ' +
    (k.shellLags || []).length + ' 处' + ((k.shellLags || []).length ? '（' + k.shellLags.slice(0, 3).join(' , ') + '）' : '') +
    '；域/基线未登记 ' + (k.unregistered || []).length + ' 个' + ((k.unregistered || []).length ? '（' + k.unregistered.slice(0, 3).join(' , ') + '）' : '') + '\n');
  process.stdout.write('[体检] 全量撞锁表：node scripts/tenonrail-lock-values.cjs ' + (r.plan || 'docs/某实施方案.md') +
    '；升壳号一处带齐：node scripts/tenonrail-shell-version.cjs --apply\n');
  process.stdout.write('[体检] 写完方案的分段耗时与可吸纳候选：node scripts/tenonrail-plan-retro.cjs --plan='
    + (r.plan || 'docs/某实施方案.md') + ' --write（无候选它写「本轮无可吸纳」；本轮没写方案则跳过）\n');
  process.stdout.write('[体检] 落刀收尾的成本账与候选三档：node scripts/tenonrail-cut-retro.cjs --plan='
    + (r.plan || 'docs/某实施方案.md') + ' --write（区间按本刀文件面过滤，差集非空即标「污染」；本轮没落刀则跳过）\n');
  process.stdout.write('[回读清单] 落刀轮须逐文件 Read 的 ' + r.readList.length + ' 处：\n');
  r.readList.forEach(function (c) { process.stdout.write('  ' + c + '\n'); });
  process.exit(r.ok ? 0 : 1);
}
