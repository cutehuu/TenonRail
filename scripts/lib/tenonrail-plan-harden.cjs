'use strict';

/**
 * tenonrail-plan-harden · 2026-09-25j（规范 §4.2-127）：
 * L2 正锁逻辑链必改；实现审计逐环点名；已知漏类清单必须逐条已查或标不做。
 * 穷举的是规范写死的漏类，不是未知事故（§4.3）。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');
const l2 = require('./tenonrail-plan-l2.cjs');
const chain = require('./tenonrail-plan-chain.cjs');

const KNOWN_PITS = [
  '关层未卸遮罩',
  '只改一维位置',
  '状态与切池不同步',
  '只存本机',
  '榜不对照邻居链路',
  '只改一枝',
  '空失败吞掉',
  '层级盖错',
];

const PITS_K = [
  '抄邻居多列',
  '探针前缀当成功',
  'catch吞掉仍200',
];

const PITS_L = [
  '列同名语义错',
  'GET catch 200 空数组无失败行',
  '抄邻居表写到 yp',
  '必改字样调用方绑错',
];

function needsLetterL(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'l') return true;
  return false;
}

function needsSqlNeighbor(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'k') return true;
  return false;
}

/**
 * 产品面判据的对象门（§4.2-129／130，2026-11-16f 落）。
 *
 * 这两族判据的对象是「本刀改动的产品 SQL 写路」：`duration`、邻居 SELECT 列、`yp`/`ypf` 表、
 * GET catch 失败行、调用方绑错——全部只在「你动了产品面、且自认复用写路」时才有对象。
 * 零产品件的刀（稿里现网明写 `本刀产品文件清单：无`）没有这个对象，对它施判只会产出
 * 五条永远补不上的假红：实测 2026-11-16 的纯闸刀方案稿，仅因正文写了「复用 `deriveSlots()`」
 * 命中 `/对照作者|复用|同一写路/`，就被要求点名 `duration`／`yp`／`ypf` 与 get-fail。
 *
 * 口径只认一处：稿里显式声明 `本刀产品文件清单：无` 才关门。其余一律照旧全考——
 * 未写清单、写成空标题、解析出 0 条都按「有产品面」处理（宁可多考，不可放过；
 * 清单格式另有 `tenonrail-lock-registry.listParseHealth` 报 629 红）。
 *
 * 这不是放宽阈值：产品刀一行不减，改的是「对不存在的对象不再施判」。
 */
function hasProductSurface(md) {
  const src = String(md || '');
  // 只有「显式声明无产品面」才关门。其余一律开门照考——
  // 未写清单、写成空标题、解析出 0 条，全部按有产品面处理（宁可多考，不可放过）。
  if (/本刀产品文件清单[：:]\s*无/.test(src)) return false;
  if (/## 本刀产品文件清单[^\n]*\n+\s*无/.test(src)) return false;
  return true;
}

function pitNames(ver) {
  const out = KNOWN_PITS.slice();
  if (needsSqlNeighbor(ver)) {
    PITS_K.forEach(function (n) { out.push(n); });
  }
  if (needsLetterL(ver)) {
    PITS_L.forEach(function (n) { out.push(n); });
  }
  if (require('./tenonrail-plan-reveal.cjs').needsRevealState(ver)) {
    require('./tenonrail-plan-reveal.cjs').ORDER_PITS.forEach(function (n) { out.push(n); });
  }
  if (require('./tenonrail-plan-keep.cjs').needsKeep(ver)) {
    out.push(require('./tenonrail-plan-keep.cjs').PIT);
  }
  return out;
}

function needsHarden(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'j') return true;
  return false;
}

function checkHarden(md) {
  const fails = [];
  const ver = planDocVer(md);
  if (!needsHarden(ver)) return fails;
  const pits = extractSection(md, /已知漏类/);
  if (!pits || !/已查|不做/.test(pits)) {
    fails.push('文档≥2026-09-25j 必须有独立节「已知漏类」：每条已查或未点名不做（规范 §4.2-127）');
  } else {
    pitNames(ver).forEach(function (name) {
      if (pits.indexOf(name) < 0) {
        fails.push('已知漏类缺行：' + name + '（规范 §4.2-127/129）');
      }
    });
  }
  const chainSec = extractSection(md, /逻辑链/);
  const self = extractSection(md, /自测回归/);
  const auditEarly = extractSection(md, /实现审计/) || '';
  const rows = chain.dataRows(chainSec);
  const mustToks = [];
  const ringNames = [];
  const head = String(chainSec || '').split(/\r?\n/).filter(function (ln) { return /必改/.test(ln) && /\|/.test(ln); })[0] || '';
  const headCells = head.split('|').map(function (c) { return c.trim(); });
  const mustAt = headCells.indexOf('必改') > 0 ? headCells.indexOf('必改') : 3;
  const ringAt = headCells.indexOf('环') > 0 ? headCells.indexOf('环') : 1;
  rows.forEach(function (ln) {
    const cols = ln.split('|').map(function (c) { return c.trim(); });
    if (cols[ringAt] && cols[ringAt].length >= 2 && cols[ringAt] !== '环') ringNames.push(cols[ringAt].replace(/`/g, ''));
    chain.ticks(cols[mustAt] || '').forEach(function (t) {
      if (t.length >= 6 && /[A-Za-z_]{4,}/.test(t) && mustToks.indexOf(t) < 0) mustToks.push(t);
    });
  });
  mustToks.forEach(function (tok) {
    if (!self || self.indexOf(tok) < 0) {
      fails.push('L2 正锁：逻辑链必改 `' + tok + '` 必须出现在自测回归目标列（规范 §4.2-127）');
    }
  });
  if (needsSqlNeighbor(ver) && hasProductSurface(md)) {
    const claim = (extractSection(md, /已拍板/) || '') + chainSec + (extractSection(md, /实现细节/) || '');
    if (/对照作者|复用|同一写路/.test(claim)) {
      if (!/`duration`/.test(chainSec) && !/`y\.duration`/.test(chainSec)) {
        fails.push('对照邻居写路：逻辑链禁止岔路必须点名抄多的列 `duration`（规范 §4.2-129）');
      }
      if (!/SELECT|zid/.test(chainSec)) {
        fails.push('对照邻居写路：逻辑链必须写邻居 SELECT 列（如 zid）（规范 §4.2-129）');
      }
      if (!self || self.indexOf('duration') < 0) {
        fails.push('对照邻居写路：自测回归禁止列必须有 duration（规范 §4.2-129）');
      }
    }
    if (needsLetterL(ver) && /对照作者|复用|同一写路/.test(claim)) {
      if (!/`yp`/.test(chainSec) || !/`ypf`/.test(chainSec)) {
        fails.push('对照邻居写路：逻辑链必须点名表 `yp` 与 `ypf`（规范 §4.2-130）');
      }
      if (!/`yp\./.test(chainSec) && !/`yp\.[A-Za-z]/.test(chainSec) && chainSec.indexOf('yp.') < 0) {
        fails.push('对照邻居写路：逻辑链必须写 `表.列`（如 yp.zid）（规范 §4.2-130）');
      }
      if (!/get-fail|get-empty/.test(chainSec + pits)) {
        fails.push('GET catch 后须有失败行：逻辑链或已知漏类须 get-fail/get-empty（规范 §4.2-130）');
      }
      if (!/调用方|绑错/.test(auditEarly + pits + chainSec)) {
        fails.push('必改字样须点名调用方，禁止只写文件有函数（规范 §4.2-130）');
      }
    }
  }
  const opened = l2.statusIsOpened(md) && !l2.statusIsHalf(md);
  if (!opened && !l2.needsPreAudit(planDocVer(md))) return fails;
  const audit = extractSection(md, /实现审计/);
  ringNames.forEach(function (name) {
    const key = name.slice(0, 24);
    if (!audit || audit.indexOf(key) < 0) {
      fails.push('实现审计必须逐环点名：缺「' + key + '」（规范 §4.2-127）');
    }
  });
  if (audit && !/网页枝/.test(audit)) fails.push('实现审计逐环仍须写网页枝（规范 §4.2-127）');
  if (audit && !/App 枝|App枝/.test(audit)) fails.push('实现审计逐环仍须写 App 枝（规范 §4.2-127）');
  const root = path.join(__dirname, '..', '..');
  const suites = l2.suitePathsFromSelfTest(md);
  const suiteBody = suites.map(function (rel) {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  }).join('\n');
  mustToks.forEach(function (tok) {
    if (suiteBody.indexOf(tok) < 0) {
      fails.push('L2 正锁：逻辑链必改 `' + tok + '` 必须进域套件（规范 §4.2-127）');
    }
  });
  if (needsSqlNeighbor(ver) && hasProductSurface(md) &&
      /对照作者|复用|同一写路/.test(chainSec + (extractSection(md, /已拍板/) || ''))) {
    if (!audit || !/SELECT|duration|列/.test(audit)) {
      fails.push('对照邻居写路：实现审计必须核对 SELECT 列（规范 §4.2-129）');
    }
  }
  return fails;
}

module.exports = {
  needsHarden: needsHarden,
  needsSqlNeighbor: needsSqlNeighbor,
  hasProductSurface: hasProductSurface,
  needsLetterL: needsLetterL,
  checkHarden: checkHarden,
  pitNames: pitNames,
  KNOWN_PITS: KNOWN_PITS,
  PITS_K: PITS_K,
  PITS_L: PITS_L,
};
