#!/usr/bin/env node
'use strict';

/**
 * 鲁班锁 · 落刀前体检单一判据（落刀提速刀 ②③）
 *
 * 一份判据两个出口：`scripts/tenonrail-plan-preflight.cjs`（翻面前预演，格式问题报红）与
 * `scripts/tenonrail-lock-values.cjs`（撞锁表，全量列出来给人看）。
 * 三件事都是 2026-10-17 第四刀实测踩过、当场才看见的：
 * ① 两份清单写成「反引号包路径」时闸一条都读不到 ⇒ --cut-guard 判「须有闸清单」（§4.2-629 新变体）；
 * ② §4.2-625 回读条数 < 标改文件数，翻面后才红；
 * ③ 产品文件没进 `path-map.json` 字面清单 / `quality-baseline.json` ⇒ 该文件根本不受棘轮。
 * ② 只报不拦：在写作期逼「已 Read」会诱导出自证字面（§4.2-624 禁止）。
 */
const fs = require('fs');
const path = require('path');

const PATH_MAP_REL = 'regression/domains/path-map.json';
const BASE_REL = 'regression/domains/quality-scan/quality-baseline.json';

function readRel(root, rel) {
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return '';
  return fs.readFileSync(abs, 'utf8');
}

/** 两份清单的可解析性：标题在但解析出 0 条 = 格式错（闸看不见你写了什么） */
function listParseHealth(md) {
  const cg = require('./tenonrail-plan-cut-guard.cjs');
  const products = cg.parseProductList(md);
  const gates = cg.parseGateList(md);
  const hasProdHead = /本刀产品文件清单/.test(String(md || ''));
  const hasGateHead = /本刀闸\/规范文件清单/.test(String(md || ''));
  // 纯闸刀明写「无」是合法零产品：不能因为解析出 0 条就判格式错
  const prodZero = /本刀产品文件清单[：:]\s*无/.test(String(md || '')) ||
    /## 本刀产品文件清单[^\n]*\n+\s*无/.test(String(md || ''));
  const formatFails = [];
  const hint = '须写成单行「标签：路径、路径」，路径不要包反引号、不要加括号注释（parseProductList/parseGateList 只认行首前缀，§4.2-629）';
  if (hasProdHead && !products.length && !prodZero) formatFails.push('[629 清单格式] 产品清单有标题但闸解析出 0 条：' + hint);
  if (hasGateHead && !gates.length) formatFails.push('[629 清单格式] 闸/规范清单有标题但闸解析出 0 条：' + hint);
  return { products: products, gates: gates, hasProdHead: hasProdHead, hasGateHead: hasGateHead, formatFails: formatFails };
}

/** §4.2-625 回读条数 vs 标改文件数（只报，够不够由已开刀态的 --cut-guard 拦） */
function readbackHealth(md) {
  const cg = require('./tenonrail-plan-cut-guard.cjs');
  const need = cg.parseProductList(md).length;
  const cites = cg.countPathLineCites(md);
  return { cites: cites, need: need, enough: cites >= need };
}

/** 产品文件的域与基线登记态：字面没登记 = 不受质量棘轮 */
function registrationGaps(root, products) {
  const pmText = readRel(root, PATH_MAP_REL);
  let baseFiles = {};
  try {
    const b = JSON.parse(readRel(root, BASE_REL) || '{}');
    baseFiles = (b && b.files) ? b.files : {};
  } catch (e) { baseFiles = {}; }
  let map = null;
  try { map = JSON.parse(pmText || '{}'); } catch (e) { map = null; }
  const m = require('./tenonrail-qa-path-map.cjs');
  return (products || []).map(function (rel) {
    const literal = pmText.indexOf('"' + rel + '"') >= 0;
    return {
      rel: rel,
      literal: literal,
      inBaseline: !!baseFiles[rel],
      domains: literal && map ? m.domainsFor(rel, map) : [],
    };
  });
}

/** 壳号写死位与落后位（判据在 tenonrail-shell-version，本处只转发，避免第二份实现） */
function shellHealth(root) {
  return require('./tenonrail-shell-version.cjs').scanShell(root);
}

module.exports = {
  PATH_MAP_REL: PATH_MAP_REL,
  BASE_REL: BASE_REL,
  listParseHealth: listParseHealth,
  readbackHealth: readbackHealth,
  registrationGaps: registrationGaps,
  shellHealth: shellHealth,
};
