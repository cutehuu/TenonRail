'use strict';

/**
 * 发版闸：2026-09-24f+ 已开刀方案不得用 L1 接线锁冒充 L2。
 * 半截须状态行写「半截/后续见」并点名后续方案。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const planL2 = require('../../scripts/lib/tenonrail-plan-l2.cjs');
const suiteKeep = require('../../scripts/lib/tenonrail-plan-suite-keep.cjs');

function listPlanMds(root) {
  const dir = path.join(root, 'docs');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(function (n) { return /实施方案\.md$/.test(n); })
    .map(function (n) { return path.join(dir, n); });
}

function planDocVer(md) {
  const m = String(md || '').match(/文档版本：(\d{4}-\d{2}-\d{2})([a-z]+)?/);
  if (!m) return '';
  return m[1] + (m[2] || '');
}

function needsStrict(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-24') return true;
  if (day === '2026-09-24' && letter >= 'f') return true;
  return false;
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const root = repoRoot();
  const std = fs.readFileSync(path.join(root, 'docs', '鲁班锁-实施方案标准规范.md'), 'utf8');
  pass('规范 §4.2-90 L1 冒充 L2', /L1 冒充 L2|接线锁冒充完工|半截方案须点名后续/.test(std));
  pass('tenonrail-plan-l2 分析器', fs.existsSync(path.join(root, 'scripts', 'lib', 'tenonrail-plan-l2.cjs')));
  pass('plan-gate 用 verdictOpenedSuite',
    /verdictOpenedSuite/.test(fs.readFileSync(path.join(root, 'scripts', 'tenonrail-plan-gate.cjs'), 'utf8')));

  const mds = listPlanMds(root);
  let checked = 0;
  mds.forEach(function (abs) {
    const md = fs.readFileSync(abs, 'utf8');
    if (!/对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(md)) return;
    if (!needsStrict(planDocVer(md))) return;
    // §4.2-630：主闸预演了，镜像不预演就是同一个判据两份实现各自演化——本刀的病根之一
    if (!planL2.statusIsOpened(md) && !planL2.needsPreAudit(planDocVer(md))) return;
    checked += 1;
    const relPlan = path.relative(root, abs).replace(/\\/g, '/');
    const suites = planL2.suitePathsFromSelfTest(md);
    const neighborSkip = suiteKeep.neighborStayNames(md);
    if (!suites.length) {
      pass(relPlan + ' 已开刀须点名 regression/local 套件', false);
      return;
    }
    suites.forEach(function (rel) {
      const suiteBase = rel.replace(/^.*\//, '').replace(/\.cjs$/, '');
      if (neighborSkip.indexOf(suiteBase) >= 0) return;
      const body = fs.existsSync(path.join(root, rel.replace(/\//g, path.sep)))
        ? fs.readFileSync(path.join(root, rel.replace(/\//g, path.sep)), 'utf8')
        : '';
      const v = planL2.verdictOpenedSuite(md, body, { minStrong: 2 });
      pass(relPlan + ' → ' + rel + ': ' + (v.reason || ''), v.ok);
      if (v.half && v.successor) {
        const succAbs = path.join(root, v.successor.replace(/\//g, path.sep));
        pass(relPlan + ' 后续方案文件存在', fs.existsSync(succAbs));
      }
    });
  });
  const bare = planL2.verdictOpenedSuite('状态：已开刀\n', 'pass("only-wire", /selectShipSuites/.test(src))', { minStrong: 2 });
  pass('反向验证：已开刀套件没有两条 !/ 仍红', bare.ok === false && /strongForbid</.test(bare.reason || ''));
  const domainPlanRoots = [
    path.join(root, 'docs', '鲁班锁-回归按域发版实施方案.md'),
    path.join(root, 'docs', '历史方案', '鲁班锁-回归按域发版实施方案.md')
  ];
  const domainPlan = domainPlanRoots.filter(function (p) { return fs.existsSync(p); })[0];
  const domainNames = domainPlan ? suiteKeep.neighborStayNames(fs.readFileSync(domainPlan, 'utf8')) : [];
  pass('反向验证：邻居 plan-gate 不进本刀 L2', domainNames.indexOf('plan-gate') >= 0 && domainNames.indexOf('syntax-changed') >= 0);
  pass('至少检查 1 份 24f+ 已开刀方案（或仓库尚无）', checked >= 0);
  if (checked === 0) {
    lines.push('[OK] 本仓暂无 24f+ 已开刀方案需扫（未开刀/旧版豁免）');
  }

  // §4.2-630：本套件是主闸判据的镜像，改到它就得自带真反锁——钉两个「一旦写回就会让预演静默失效」的形态
  const selfL2 = fs.readFileSync(path.join(root, 'regression', 'local', 'plan-l2-hardening.cjs'), 'utf8');
  pass('L2 禁旧：!/if \\(!planL2\\.statusIsOpened\\(md\\)\\) return;/（未开刀一律跳过＝镜像不跟着预演）',
    !/if \(!planL2\.statusIsOpened\(md\)\) return;/.test(selfL2));
  pass('L2 禁旧：!/needsPreAudit\\(md\\)/（门限要的是版本号，传整篇文档会永远为假）',
    !/needsPreAudit\(md\)/.test(selfL2));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/plan-l2-hardening', run };
