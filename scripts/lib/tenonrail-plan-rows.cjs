'use strict';

/**
 * 已拍板表与自测回归表按阿拉伯数字逐条对应。
 * 2026-09-25m 起（规范 §4.2-135）。旧方案不追溯。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsNumberedRows(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'm') return true;
  return false;
}

function rowNums(section) {
  const nums = [];
  String(section || '').split(/\r?\n/).forEach(function (line) {
    const m = line.match(/^\|\s*(\d+)\s*\|/);
    if (m) nums.push(Number(m[1]));
  });
  return nums;
}

function checkNumberedRows(md) {
  const fails = [];
  if (!needsNumberedRows(planDocVer(md))) return fails;
  const board = rowNums(extractSection(md, /已拍板/));
  const self = rowNums(extractSection(md, /自测回归/));
  if (!board.length) {
    fails.push('已拍板须从 1 起连续阿拉伯数字编号（规范 §4.2-135）');
    return fails;
  }
  const seen = {};
  board.forEach(function (n) {
    if (seen[n]) fails.push('已拍板编号重复：' + n + '（规范 §4.2-135）');
    seen[n] = 1;
  });
  let i;
  for (i = 1; i <= board.length; i++) {
    if (board.indexOf(i) < 0) fails.push('已拍板缺编号 ' + i + '（规范 §4.2-135）');
  }
  if (board.length && Math.max.apply(null, board) !== board.length) {
    fails.push('已拍板编号必须是 1 到 N 连续，不许跳号（规范 §4.2-135）');
  }
  board.forEach(function (n) {
    if (self.indexOf(n) < 0) fails.push('自测回归缺已拍板第 ' + n + ' 条（规范 §4.2-135）');
  });
  return fails;
}

module.exports = { needsNumberedRows, checkNumberedRows, rowNums };
