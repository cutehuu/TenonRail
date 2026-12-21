'use strict';

const fs = require('fs');
const path = require('path');
const { parseMonolithChecks } = require('./tenonrail-parse-crash-checks.cjs');

function countCheckParen(src) {
  return (String(src || '').match(/^\s*check\s*\(/gm) || []).length;
}

function readFreezeMax(root) {
  const abs = path.join(root, 'regression', 'local', 'crash-log-accept-freeze.cjs');
  const txt = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  const m = txt.match(/const MAX_CHECK = (\d+)/);
  return m ? Number(m[1]) : 0;
}

function listDebtLocks(root) {
  const dir = path.join(root, 'regression', 'locks');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(function (f) {
    return /-debt\.cjs$/.test(f);
  }).sort();
}

/**
 * @param {{
 *   hooked: string[],
 *   missHook: string[],
 *   exempt: string[],
 *   probesOk: string[],
 *   probesMiss: string[],
 *   hitIds: string[],
 *   pendingByDomain: Record<string, number>,
 *   unmapped: string[],
 *   securityHits: string[],
 *   godFiles: string[],
 * }} info
 */
function formatRoundReport(root, info) {
  const monoAbs = path.join(root, 'regression', 'local', 'crash-log-accept.cjs');
  const src = fs.existsSync(monoAbs) ? fs.readFileSync(monoAbs, 'utf8') : '';
  const checkN = countCheckParen(src);
  const parsed = parseMonolithChecks(src);
  const notN = parsed.filter(function (c) { return c.kind === 'checkNot'; }).length;
  const freeze = readFreezeMax(root);
  const locks = listDebtLocks(root);
  const hitIds = info.hitIds || [];
  const pending = info.pendingByDomain || {};
  let pendingN = 0;
  hitIds.forEach(function (id) { pendingN += pending[id] || 0; });

  const lines = [];
  lines.push('—— 本轮质检报告 ——');
  const hooked = info.hooked || [];
  const missHook = info.missHook || [];
  const exempt = info.exempt || [];
  if (!hooked.length && !missHook.length) {
    lines.push('质检挂钩：本轮没有须挂钩的 JS');
  } else {
    lines.push('质检挂钩：已有 ' + hooked.length + ' 个文件，缺挂钩 ' + missHook.length + ' 个');
    missHook.forEach(function (r) { lines.push('  缺挂钩 ' + r); });
  }
  if (exempt.length) {
    lines.push('纯样式/豁免：' + exempt.length + ' 个');
  }

  const probesOk = info.probesOk || [];
  const probesMiss = info.probesMiss || [];
  if (!probesOk.length && !probesMiss.length) {
    lines.push('探针：本轮未新增探针名');
  } else {
    if (probesOk.length) {
      lines.push('探针已进目录：' + probesOk.join(', '));
    }
    if (probesMiss.length) {
      lines.push('探针缺目录：' + probesMiss.join(', '));
    }
  }

  const unmapped = info.unmapped || [];
  if (unmapped.length) {
    lines.push('未入图：' + unmapped.length + ' 个');
    unmapped.forEach(function (r) { lines.push('  未入质检域： ' + r); });
  } else {
    lines.push('未入图：无');
  }
  const securityHits = info.securityHits || [];
  if (securityHits.length) {
    lines.push('安全命中：' + securityHits.join(', '));
  } else {
    lines.push('安全命中：无');
  }
  const godFiles = info.godFiles || [];
  if (godFiles.length) {
    lines.push('上帝类：' + godFiles.join(', '));
  } else {
    lines.push('上帝类：无');
  }
  const ratchetHits = info.ratchetHits || [];
  if (ratchetHits.length) {
    lines.push('质量棘轮：' + ratchetHits.join(' | '));
  } else {
    lines.push('质量棘轮：未下降');
  }

  if (!hitIds.length) {
    lines.push('巨石迁移：本轮未命中质检域，不拆巨石');
  } else if (pendingN === 0) {
    lines.push('巨石迁移：命中域 ' + hitIds.join(',') + '，对得上的 check 已不在巨石（或本来就没有）');
  } else {
    lines.push('巨石迁移：命中域 ' + hitIds.join(',') + '，待迁 ' + pendingN + ' 条');
    hitIds.forEach(function (id) {
      const n = pending[id] || 0;
      if (n) lines.push('  跑 node scripts/tenonrail-split-domain-debt.cjs --domain=' + id + ' （' + n + ' 条）');
    });
  }
  lines.push('巨石剩余：check(' + checkN + ')/上限' + freeze + '，checkNot ' + notN);
  if (!locks.length) {
    lines.push('已迁出的域债锁：无');
  } else {
    lines.push('已迁出的域债锁：' + locks.join(', '));
  }
  lines.push('—— 报告完 ——');
  return {
    lines: lines,
    checkN: checkN,
    freeze: freeze,
    notN: notN,
  };
}

module.exports = { formatRoundReport, countCheckParen, readFreezeMax, listDebtLocks };
