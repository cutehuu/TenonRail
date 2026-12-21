'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const audit = require('../../scripts/lib/tenonrail-impl-audit.cjs');
const claim = require('../../scripts/lib/tenonrail-plan-claim-audit.cjs');
const how = require('../../scripts/lib/tenonrail-plan-how.cjs');
const chain = require('../../scripts/lib/tenonrail-plan-chain.cjs');
const harden = require('../../scripts/lib/tenonrail-plan-harden.cjs');
const l2 = require('../../scripts/lib/tenonrail-plan-l2.cjs');

/**
 * §4.2-631：归档即免检。本套件原来只 `readdirSync(docs)` 扫顶层，方案一进
 * `docs/历史方案/` 就脱离全部审计（实测：已发版的听单刀 §SHA 关系 里两行占位至今不红，
 * 不是 §4.2-624 写漏，是那份文档压根没被读到）。归档稿继续受审，但带版本门——
 * 不设门限会让数百份旧归档按今天的规则被追判，制造假红风暴。
 */
const ARCHIVE_FLOOR = '2026-10-16f';

function planVerAtLeast(ver, floor) {
  const d1 = String(ver || '').slice(0, 10);
  const l1 = String(ver || '').slice(10) || '';
  const d0 = String(floor || '').slice(0, 10);
  const l0 = String(floor || '').slice(10) || '';
  if (!d1 || !d0) return false;
  if (d1 !== d0) return d1 > d0;
  return l1 >= l0;
}

function isArchivedShellPin(rel, msg) {
  if (String(rel).indexOf('docs/历史方案/') !== 0) return false;
  return /versionCode \d+|versionName "|'version_name' => '|'version_code' => \d+/.test(String(msg));
}

function archivedDocsToAudit(root, floor) {
  const dir = path.join(root, 'docs', '历史方案');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(function (n) { return /实施方案\.md$/.test(n); })
    .map(function (n) {
      const rel = 'docs/历史方案/' + n;
      const abs = path.join(root, rel.replace(/\//g, path.sep));
      let md = '';
      try { md = fs.readFileSync(abs, 'utf8'); } catch (e) { return null; }
      if (!/对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(md)) return null;
      return planVerAtLeast(audit.planDocVer(md), floor || ARCHIVE_FLOOR) ? rel : null;
    })
    .filter(Boolean);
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
  pass('规范 §4.2-119 实现细节四列', /禁止的错实现/.test(std) && /原句对照/.test(std));
  pass('规范 §4.2-126 逻辑链正反表', /逻辑链正反闸/.test(std) && /禁止岔路/.test(std));
  pass('规范 §4.2-129 对照邻居 SELECT', /抄邻居多列/.test(std) && /needsSqlNeighbor/.test(fs.readFileSync(path.join(root, 'scripts', 'lib', 'tenonrail-plan-harden.cjs'), 'utf8')));
  pass('规范 §4.2-130 表名 catch 调用方', /列同名语义错/.test(std) && /needsLetterL/.test(fs.readFileSync(path.join(root, 'scripts', 'lib', 'tenonrail-plan-harden.cjs'), 'utf8')));
  pass('plan-gate 调 checkHarden', /checkHarden/.test(fs.readFileSync(path.join(root, 'scripts', 'tenonrail-plan-gate.cjs'), 'utf8')));
  pass('plan-gate 调 checkChain', /checkChain/.test(fs.readFileSync(path.join(root, 'scripts', 'tenonrail-plan-gate.cjs'), 'utf8')));
  pass('plan-gate 调 checkHow', /checkHow/.test(fs.readFileSync(path.join(root, 'scripts', 'tenonrail-plan-gate.cjs'), 'utf8')));
  pass('plan-gate 调 checkImplAudit', /checkImplAudit/.test(fs.readFileSync(path.join(root, 'scripts', 'tenonrail-plan-gate.cjs'), 'utf8')));
  pass('plan-gate 规则写实现审计', /实现审计/.test(fs.readFileSync(path.join(root, '.cursor', 'rules', 'plan-gate.mdc'), 'utf8')));
  pass('plan-leak-audit 挂 local', /plan-leak-audit/.test(fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8')));
  const dir = path.join(root, 'docs');
  const top = fs.readdirSync(dir).filter(function (n) { return /实施方案\.md$/.test(n); }).map(function (n) { return 'docs/' + n; });
  top.concat(archivedDocsToAudit(root, ARCHIVE_FLOOR)).forEach(function (rel) {
    const n = rel.replace(/^docs\//, '');
    const md = fs.readFileSync(path.join(root, rel.replace(/\//g, path.sep)), 'utf8');
    if (!/对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(md)) return;
    if (audit.needsImplAudit(audit.planDocVer(md)) && (audit.statusIsOpened(md) || l2.needsPreAudit(audit.planDocVer(md)))) {
      const fails = audit.checkImplAudit(md);
      pass(n + ' 实现审计', fails.length === 0);
      fails.forEach(function (f) { lines.push('[FAIL] ' + n + ' ' + f); });
      if (fails.length) ok = false;
    }
    const cf = claim.checkClaimAudit(md);
    if (claim.needsClaimAudit(audit.planDocVer(md))) {
      pass(n + ' 已拍板名词进自测回归', cf.length === 0);
      cf.forEach(function (f) { lines.push('[FAIL] ' + n + ' ' + f); });
      if (cf.length) ok = false;
    }
    const hf = how.checkHow(md);
    if (how.needsHow(audit.planDocVer(md))) {
      pass(n + ' 实现细节/原句对照', hf.length === 0);
      hf.forEach(function (f) { lines.push('[FAIL] ' + n + ' ' + f); });
      if (hf.length) ok = false;
    }
    const ch = chain.checkChain(md).filter(function (f) { return !isArchivedShellPin(rel, f); });
    if (chain.needsChain(audit.planDocVer(md))) {
      pass(n + ' 逻辑链', ch.length === 0);
      ch.forEach(function (f) { lines.push('[FAIL] ' + n + ' ' + f); });
      if (ch.length) ok = false;
    }
    const hd = harden.checkHarden(md).filter(function (f) { return !isArchivedShellPin(rel, f); });
    if (harden.needsHarden(audit.planDocVer(md))) {
      pass(n + ' 正锁逐环已知漏类', hd.length === 0);
      hd.forEach(function (f) { lines.push('[FAIL] ' + n + ' ' + f); });
      if (hd.length) ok = false;
    }
  });
  // §4.2-630/631：本套件既是 116 的镜像又是归档范围的持有者，改到就得钉住两个会静默失效的形态
  const selfPia = fs.readFileSync(path.join(root, 'regression', 'local', 'plan-impl-audit.cjs'), 'utf8');
  pass('L2 禁旧：!/&& audit\\.statusIsOpened\\(md\\)\\) \\{/（开刀门不收预演门＝归档前的旧形态）',
    !/&& audit\.statusIsOpened\(md\)\) \{/.test(selfPia));
  pass('L2 禁旧：!/archivedDocsToAudit\\(root\\)/（不传门限＝数百份旧归档一次涌入造假红）',
    !/archivedDocsToAudit\(root\)/.test(selfPia));
  pass('历史方案壳号字面不钉活号', isArchivedShellPin('docs/历史方案/x.md', '逻辑链必改未进代码：`versionCode 100`'));
  pass('历史方案非壳号仍钉', !isArchivedShellPin('docs/历史方案/x.md', '逻辑链必改未进代码：`dropStaleHost`'));
  pass('顶层方案壳号仍钉', !isArchivedShellPin('docs/x.md', '逻辑链必改未进代码：`versionCode 100`'));

  /* ── PLAN-CHAIN-EISDIR（11-02 13:53 写窗三撞）：逻辑链把目录写进反引号 ⇒ 旧形状 existsSync
     对目录也为真 ⇒ readFileSync 抛 EISDIR ⇒ preflight 崩退、stdout 一条 FAIL 都不打印。
     现在目录／非常规文件／读失败一律显形点名，且退出码那条红清单必须逐条看得见。 ── */
  const chainSrc = fs.readFileSync(path.join(root, 'scripts', 'lib', 'tenonrail-plan-chain.cjs'), 'utf8');
  const CHAIN_DIR_FIXTURE = [
    '# 夹具 · PLAN-CHAIN-EISDIR 目录形（标题不带节名，免得抢走 extractSection 的锚）',
    '对照标准：docs/鲁班锁-实施方案标准规范.md',
    '文档版本：2026-11-02a',
    '状态：已开刀',
    '',
    '## 逻辑链',
    '',
    '| 环 | 文件 | 必改 | 禁止岔路 | 空失败或问你 |',
    '|---|---|---|---|---|',
    '| 环 1 | `regression/local/` | `plainFileOrFlag` | `statSync` | 问你 |',
    '| 环 2 | `scripts/lib/tenonrail-plan-chain.cjs` | `plainFileOrFlag` | `statSync` | 空失败 |',
  ].join('\n');
  let dirFails = [];
  let dirThrew = '';
  try {
    dirFails = chain.checkChain(CHAIN_DIR_FIXTURE);
  } catch (eDir) {
    dirThrew = String((eDir && eDir.code) || eDir);
  }
  pass('目录夹具＝红且点名（不抛 EISDIR，FAIL 命名到 路径:行号）', dirThrew === ''
    && dirFails.some(function (f) {
      return /指到目录，不是一件文件/.test(f) && f.indexOf('regression/local/') >= 0
        && /本稿第 \d+ 行/.test(f);
    }));

  const absChain = path.join(root, 'scripts', 'lib', 'tenonrail-plan-chain.cjs');
  const realRead = fs.readFileSync;
  const unreadFails = [];
  let unreadGot = '没有被调用';
  fs.readFileSync = function (p) {
    if (String(p) === absChain) {
      const err = new Error('EACCES: permission denied, read');
      err.code = 'EACCES';
      throw err;
    }
    return realRead.apply(fs, arguments);
  };
  try {
    unreadGot = chain.plainFileOrFlag(absChain, 'scripts/lib/tenonrail-plan-chain.cjs', 9, unreadFails, '逻辑链引用');
  } finally {
    fs.readFileSync = realRead;
  }
  pass('不可读＝红且点名（返回 null，不返回空串）', unreadGot === null
    && unreadFails.length === 1 && /读不到（read EACCES）/.test(unreadFails[0])
    && unreadFails[0].indexOf('scripts/lib/tenonrail-plan-chain.cjs') >= 0);

  const CHAIN_FILE_FIXTURE = CHAIN_DIR_FIXTURE.replace('`regression/local/`', '`scripts/lib/tenonrail-plan-chain.cjs`');
  const fileFails = chain.checkChain(CHAIN_FILE_FIXTURE);
  pass('正常件＝不新增红（真文件路径不产生目录/读不到点名）', !fileFails.some(function (f) {
    return /指到目录|读不到|不是普通文件/.test(f);
  }));

  pass('防：!/existsSync(abs) ? readFileSync(abs/ —— productBody 裸读不许回潮',
    !/fs\.existsSync\(abs\)\s*\?\s*fs\.readFileSync\(abs/.test(chainSrc));
  pass('防：!/existsSync(abs)) return false; 紧跟裸读 —— 套件清单那一形',
    !/existsSync\(abs\)\)\s*return false;\s*\n\s*(const body = )?fs\.readFileSync\(abs/.test(chainSrc));
  pass('防：!/catch (e) { return ’’; } —— 吞异常把判据藏进空串（catch 体内出现 return 空串即红）',
    !/catch\s*\([^)]*\)\s*\{[^{}]*return ''/.test(chainSrc));
  pass('防：!/continue/ —— 遇目录或读不到不许跳过不报（本刀两处取数都不用 continue）',
    !/continue/.test(chainSrc));
  pass('正锁：statSync＋isDirectory＋plainFileOrFlag＋lineNoOf 四形在位',
    /fs\.statSync\(abs\)/.test(chainSrc) && /st\.isDirectory\(\)/.test(chainSrc)
      && chainSrc.indexOf('function plainFileOrFlag(abs, clean, lineNo, fails, what)') >= 0
      && chainSrc.indexOf('function lineNoOf(md, row)') >= 0);
  pass('正锁：两处取数都走显形口（productBody 与套件清单各一枚）',
    chainSrc.indexOf('productBody(root, clean, rowLine, fails)') >= 0
      && chainSrc.indexOf('plainFileOrFlag(abs, clean, rowLine, fails, ') >= 0);
  pass('锚：显形口与调用形参逐字在位（fs.statSync、st.isDirectory、两枚调用点、降级那一行）',
    chainSrc.indexOf('fs.statSync(abs)') >= 0 && chainSrc.indexOf('st.isDirectory()') >= 0
      && chainSrc.indexOf("plainFileOrFlag(abs, clean, lineNo, fails, '逻辑链引用')") >= 0
      && chainSrc.indexOf("plainFileOrFlag(abs, clean, rowLine, fails, '自测回归套件')") >= 0
      && chainSrc.indexOf('if (!body) return false;') >= 0);
  pass('锚：本件自核面按仓内路径读得回（regression/local/plan-impl-audit.cjs 里真有 CHAIN_DIR_FIXTURE）',
    fs.readFileSync(path.join(root, 'regression/local/plan-impl-audit.cjs'), 'utf8')
      .indexOf('CHAIN_DIR_FIXTURE') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = {
  name: 'local/plan-impl-audit',
  run: run,
  planVerAtLeast: planVerAtLeast,
  archivedDocsToAudit: archivedDocsToAudit,
  ARCHIVE_FLOOR: ARCHIVE_FLOOR,
};
