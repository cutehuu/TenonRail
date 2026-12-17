'use strict';

/**
 * tenonrail-plan-how · 方案 A–E（规范 §4.2-119）：实现细节四列、原句对照、L2 从禁止列来、已开刀套件锁错实现。
 * 文档≥2026-09-25g。旧方案不追溯。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');
const l2 = require('./tenonrail-plan-l2.cjs');

function needsHow(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'g') return true;
  return false;
}

function forbidTicks(howSec) {
  const out = [];
  const re = /`([^`]{4,80})`/g;
  let m;
  const s = String(howSec || '');
  while ((m = re.exec(s))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

function needsForbidColumn(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-10-03') return true;
  if (day === '2026-10-03' && letter >= 'a') return true;
  return false;
}

function forbidColumn(howSec) {
  const lines = String(howSec || '').split(/\r?\n/);
  let idx = -1;
  const out = [];
  const re = /`([^`]{4,80})`/g;
  lines.forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return;
    const cells = ln.split('|');
    if (idx < 0 && /禁止的错实现/.test(ln)) {
      cells.forEach(function (c, i) { if (/禁止的错实现/.test(c)) idx = i; });
      return;
    }
    if (idx < 0) return;
    const cell = cells[idx] || '';
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(cell))) {
      if (out.indexOf(m[1]) < 0) out.push(m[1]);
    }
  });
  return out;
}

function forbidPaste(tok) {
  return '补：自测回归写上 `' + tok + '`，套件注释写 防：!/' + tok + '/';
}

function checkHow(md) {
  const fails = [];
  if (!needsHow(planDocVer(md))) return fails;
  const how = extractSection(md, /实现细节/);
  if (!how || !/(主人原句|人原句)/.test(how) || !/对照规格/.test(how)
      || !/要改的赋值/.test(how) || !/禁止的错实现/.test(how)) {
    fails.push('文档≥2026-09-25g 必须有「实现细节」四列：主人原句（旧稿人原句） / 对照规格 / 要改的赋值 / 禁止的错实现（规范 §4.2-119 A / §4.2-532）');
  }
  const map = extractSection(md, /原句对照/);
  if (!map || !/你的原句/.test(map) || !/对照的现网/.test(map) || !/禁止抄/.test(map)) {
    fails.push('文档≥2026-09-25g 必须有「原句对照」三列：你的原句 / 对照的现网 / 禁止抄的邻居；人未点头不准改码（规范 §4.2-119 B）');
  }
  const self = extractSection(md, /自测回归/);
  const ver = planDocVer(md);
  const ticks = needsForbidColumn(ver) ? forbidColumn(how) : forbidTicks(how);
  if (how && ticks.length < 1) {
    fails.push('实现细节禁止的错实现必须有至少一处反引号字面量（规范 §4.2-119 A）');
  }
  ticks.forEach(function (tok) {
    if (!self || self.indexOf(tok) < 0) {
      fails.push('L2 必须从原句禁止列来：`' + tok + '` 未出现在自测回归（规范 §4.2-119 C）。' + forbidPaste(tok));
    }
  });
  if ((l2.statusIsOpened(md) && !l2.statusIsHalf(md)) || l2.needsPreAudit(ver)) {
    const root = path.join(__dirname, '..', '..');
    const suites = l2.suitePathsFromSelfTest(md);
    ticks.forEach(function (tok) {
      const hit = suites.some(function (rel) {
        const abs = path.join(root, rel.replace(/\//g, path.sep));
        if (!fs.existsSync(abs)) return false;
        const body = fs.readFileSync(abs, 'utf8');
        return body.indexOf(tok) >= 0 && /!\//.test(body);
      });
      if (!hit) {
        fails.push((l2.statusIsOpened(md) ? '已开刀未半截' : '写作期预演（§4.2-630）') + '：禁止 `' + tok + '` 必须进域套件且含 !/（规范 §4.2-119 D）。' + forbidPaste(tok));
      }
    });
  }
  return fails;
}

module.exports = {
  needsHow: needsHow,
  forbidTicks: forbidTicks,
  forbidColumn: forbidColumn,
  checkHow: checkHow,
};
