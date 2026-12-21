'use strict';

/**
 * 方案细度（规范 §4.2-148 · 文档≥2026-09-25q）。
 * 实现细节的对照规格必须是仓库路径:行号加反引号原文，原文须落在该行附近。
 * 已拍板每一号必须有同号逻辑链环。自测回归禁止列不准写「须 / 先换 / 改为」。
 * 文里写了离开、关页、关掉，逻辑链必须有恢复或还原。旧方案不追溯。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsFine(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'q') return true;
  return false;
}

function rows(sec) {
  return String(sec || '').split(/\r?\n/).filter(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return false;
    if (/主人原句|人原句|对照规格|目标赋值|禁止的错赋值/.test(ln) && /\|/.test(ln)) return false;
    return ln.split('|').length >= 4;
  });
}

function claimNums(sec) {
  const nums = [];
  rows(sec).forEach(function (ln) {
    const m = ln.match(/^\|\s*(\d+)\s*\|/);
    if (m) nums.push(m[1]);
  });
  return nums;
}

function checkFine(md) {
  const fails = [];
  if (!needsFine(planDocVer(md))) return fails;
  const root = path.join(__dirname, '..', '..');
  const how = extractSection(md, /实现细节/) || '';
  const howRows = rows(how);
  if (!howRows.length) {
    fails.push('文档≥2026-09-25q 实现细节必须有数据行，对照规格写路径:行号和反引号原文（规范 §4.2-148）');
  }
  howRows.forEach(function (ln) {
    const spec = (ln.split('|')[2] || '').trim();
    const cited = spec.match(/((?:content|api|includes|mobile)\/[\w./-]+\.(?:js|php|java|css)):(\d+)/);
    const tick = spec.match(/`([^`]{6,160})`/);
    if (!cited || !tick) {
      fails.push('实现细节对照规格必须是 路径:行号 加反引号原文，不能只写函数名（规范 §4.2-148）');
      return;
    }
    const abs = path.join(root, cited[1].replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) {
      fails.push('实现细节对照文件不存在：' + cited[1]);
      return;
    }
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    const n = Number(cited[2]);
    const slice = lines.slice(Math.max(0, n - 3), n + 2).join('\n');
    if (slice.indexOf(tick[1]) < 0) {
      fails.push('实现细节原文不在 ' + cited[1] + ':' + n + ' 附近：`' + tick[1] + '`（规范 §4.2-148）');
    }
  });
  const chain = extractSection(md, /逻辑链/) || '';
  claimNums(extractSection(md, /已拍板/)).forEach(function (n) {
    if (!new RegExp('^\\|\\s*' + n + '\\s*\\|', 'm').test(chain)) {
      fails.push('已拍板第 ' + n + ' 条没有同号逻辑链环（规范 §4.2-148）');
    }
  });
  rows(extractSection(md, /自测回归/)).forEach(function (ln) {
    const forbid = (ln.split('|')[3] || '');
    if (/须|先换|改为/.test(forbid)) {
      fails.push('自测回归禁止列不准写须/先换/改为，正向做法只写在目标列（规范 §4.2-148）');
    }
  });
  const talk = (extractSection(md, /已拍板/) || '') + (extractSection(md, /分刀/) || '');
  if (/离开|关页|关掉/.test(talk) && !/恢复|还原/.test(chain)) {
    fails.push('写了离开/关页/关掉，逻辑链必须有一环写恢复或还原（规范 §4.2-148）');
  }
  return fails;
}

module.exports = { needsFine: needsFine, checkFine: checkFine };
