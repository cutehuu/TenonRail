'use strict';

/**
 * 已拍板原句里的几何/层级/条数名词必须写进「自测回归」目标或禁止列。
 * tenonrail-plan-claim-audit · 规范 §4.2-118。文档≥2026-09-25f。
 */

const { planDocVer, extractSection, statusIsOpened } = require('./tenonrail-impl-audit.cjs');

const NOUNS = [
  '正下方', '正上方', '全屏', '半页', '同一行', '相关资料',
  '前10', '前50', '前十', '换行', '左右滑动',
];

function needsClaimAudit(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'f') return true;
  return false;
}

function origSentences(md) {
  const sec = extractSection(md, /已拍板/);
  const out = [];
  String(sec || '').split(/\r?\n/).forEach(function (line) {
    const cells = line.split('|');
    if (cells.length < 4) return;
    const orig = String(cells[2] || '').trim();
    if (!orig || orig === '人原句' || orig === '主人原句' || /^-+$/.test(orig)) return;
    out.push(orig);
  });
  return out;
}

function statusLooksClaimable(md) {
  const head = String(md || '').split(/\r?\n/).slice(0, 12).join('\n');
  return /状态：[^\n]*已开刀/.test(head) || /半截|后续见/.test(head);
}

function checkClaimAudit(md) {
  const fails = [];
  if (!needsClaimAudit(planDocVer(md)) || !statusLooksClaimable(md)) return fails;
  const self = extractSection(md, /自测回归/);
  if (!self || self.length < 40) {
    fails.push('已拍板几何/层级/条数必须写入自测回归（规范 §4.2-118）');
    return fails;
  }
  const origs = origSentences(md);
  const seen = {};
  origs.forEach(function (orig) {
    NOUNS.forEach(function (n) {
      if (orig.indexOf(n) < 0) return;
      if (seen[n]) return;
      seen[n] = 1;
      if (self.indexOf(n) < 0) {
        fails.push('已拍板原句有「' + n + '」，自测回归目标/禁止列没有该词，发版会丢位置描述（§4.2-118）');
      }
    });
  });
  return fails;
}

module.exports = {
  needsClaimAudit: needsClaimAudit,
  origSentences: origSentences,
  checkClaimAudit: checkClaimAudit,
};
