'use strict';

/**
 * 实测函数（规范 §4.2-153 · 文档≥2026-09-26）。
 * 自测套件必须 vm 跑函数，并用返回值 === / !== 判断。
 * 已拍板落实里用「和」「、」分开的每一件都要反引号，各自一次返回值判断。
 * 只出现在注释或 .test(read) 里不算。旧方案不追溯。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsRun(ver) {
  if (!ver) return false;
  return ver.slice(0, 10) >= '2026-09-26';
}

function stripComments(src) {
  return String(src || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function rows(sec) {
  return String(sec || '').split(/\r?\n/).filter(function (ln) {
    return /^\|\s*\d+\s*\|/.test(ln);
  });
}

function isVisual(text) {
  return /光圈|光晕|颜色|尺寸|位置|封面|唱片|字号|底色/.test(String(text || ''));
}

function hasColor(list) {
  return list.some(function (t) { return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(t) || /^rgba?\(/.test(t); });
}

function hasSize(list) {
  return list.some(function (t) { return /^-?\d+(\.\d+)?(%|px|dp)?$/.test(t); });
}

function hasPos(list) {
  return list.some(function (t) { return /^(center|top|bottom|left|right|居中)$/.test(t); });
}

function hasLayer(list) {
  return list.some(function (t) { return /^(above|below|under|over|z\d+)$/.test(t) || /之上|之下|最前|最后/.test(t); });
}

function ticks(s) {
  const out = [];
  const re = /`([^`]{1,80})`/g;
  let m;
  while ((m = re.exec(String(s || '')))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

function checkRun(md) {
  const fails = [];
  if (!needsRun(planDocVer(md))) return fails;
  const claims = rows(extractSection(md, /已拍板/));
  if (!claims.length) {
    fails.push('文档≥2026-09-26 已拍板必须有编号行，落实里每件产物一个反引号（规范 §4.2-153）');
    return fails;
  }
  const self = extractSection(md, /自测回归/) || '';
  const suiteRel = (self.match(/regression\/local\/[\w.-]+\.cjs/) || [])[0];
  if (!suiteRel) {
    fails.push('自测回归必须指向 regression/local 套件，套件要 vm 跑函数（规范 §4.2-153）');
    return fails;
  }
  const abs = path.join(__dirname, '..', '..', suiteRel.replace(/\//g, path.sep));
  const raw = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  const body = stripComments(raw);
  if (!/vm\.runInNewContext\(/.test(body)) {
    fails.push('自测套件必须 vm.runInNewContext 跑函数，不能只 .test(read)（规范 §4.2-153）');
  }
  claims.forEach(function (ln) {
    const cells = ln.split('|');
    const n = (cells[1] || '').trim();
    const how = cells[3] || '';
    const parts = how.split(/和|、/).map(function (s) { return s.trim(); }).filter(Boolean);
    parts.forEach(function (part) {
      if (!/`[^`]+`/.test(part)) {
        fails.push('已拍板第 ' + n + ' 条落实有多件产物却没各自反引号，漏画拦不住（规范 §4.2-153）');
      }
    });
    const said = (cells[2] || '') + how;
    const toks = ticks(how);
    if (isVisual(said)) {
      if (!hasColor(toks) || !hasSize(toks) || !hasPos(toks) || !hasLayer(toks)) {
        fails.push('已拍板第 ' + n + ' 条是看见的东西，落实必须写出颜色、尺寸、位置、层级四个反引号值（如 #ffffff、0.95、center、之上）（规范 §4.2-153）');
      }
    }
    toks.forEach(function (tok) {
      const hit = body.split(/\r?\n/).some(function (line) {
        return line.indexOf(tok) >= 0 && /===|!==/.test(line) && !/\.test\(/.test(line);
      });
      if (!hit) {
        fails.push('已拍板第 ' + n + ' 条 `' + tok + '` 没有函数返回值判断（===），只写正则或注释不算（规范 §4.2-153）');
      }
    });
  });
  return fails;
}

module.exports = { needsRun: needsRun, checkRun: checkRun, stripComments: stripComments };
