#!/usr/bin/env node
'use strict';

/**
 * 本轮 git 质检缺项（验收第 5 条）。不编产品需求原文。
 *
 *   node scripts/tenonrail-qa-changed.cjs
 * 无缺项打印：本轮质检缺项空
 * 无产品 JS：本轮没有须挂钩的 JS
 */

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
const m = require('./lib/tenonrail-qa-path-map.cjs');
const { formatRoundReport } = require('./lib/tenonrail-qa-round-report.cjs');
const { parseMonolithChecks } = require('./lib/tenonrail-parse-crash-checks.cjs');

function main() {
  const root = repoRoot();
  const map = m.loadPathMap(root);
  const exempt = m.loadExempt(root);
  const catalog = m.loadProbeCatalog(root);
  const changed = m.gitChanged(root);
  const lines = [];
  let missingJs = false;
  let anyProduct = false;
  const missingProbes = [];
  const hooked = [];
  const missHook = [];
  const exemptFiles = [];
  const probesOk = [];
  const domains = {};

  changed.forEach(function (rel) {
    if (m.skipRel(rel, map)) return;
    if (m.isCssOnly(rel)) {
      exemptFiles.push(rel);
      lines.push('纯样式豁免 ' + rel);
      return;
    }
    m.domainsFor(rel, map).forEach(function (id) { domains[id] = 1; });
    if (!m.isProductJs(rel)) return;
    anyProduct = true;
    if (m.isExemptFile(m.canonicalProductRel(rel), exempt)) {
      exemptFiles.push(rel);
      lines.push('纯样式豁免 ' + rel);
      return;
    }
    const kind = m.classifyProductJsChange(root, rel);
    if (kind === 'deleted') {
      lines.push('[SKIP] 删除件 ' + rel);
      return;
    }
    if (kind === 'exempt') {
      exemptFiles.push(rel);
      lines.push('豁免（' + (m.exemptWhyFor(rel, root) || '未写理由') + '）' + rel);
      return;
    }
    if (kind === 'needs-hook') {
      missingJs = true;
      missHook.push(rel);
      lines.push('[FAIL] 缺挂钩 ' + rel);
      return;
    }
    if (kind !== 'hooked') return;
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    const src = fs.readFileSync(abs, 'utf8');
    hooked.push(rel);
    m.extractProbeNamesFromDiff(root, rel).forEach(function (probe) {
      if (!catalog[probe]) missingProbes.push(probe);
      else if (probesOk.indexOf(probe) < 0) probesOk.push(probe);
    });
  });

  missingProbes.forEach(function (p) {
    lines.push('[FAIL] 缺目录：' + p);
  });

  const hit = Object.keys(domains);
  if (hit.length) {
    lines.push('命中域 ' + hit.join(','));
  } else if (changed.length) {
    lines.push('本轮未命中质检域，不拆巨石');
  }

  if (!anyProduct) {
    lines.push('本轮没有须挂钩的 JS');
  }
  if (!missingJs && missingProbes.length === 0) {
    lines.push('本轮质检缺项空');
  }

  const pendingByDomain = {};
  hit.forEach(function (id) { pendingByDomain[id] = 0; });
  if (hit.length) {
    const calls = parseMonolithChecks(fs.readFileSync(path.join(root, 'regression', 'local', 'crash-log-accept.cjs'), 'utf8'));
    calls.forEach(function (c) {
      let best = '';
      let bestLen = -1;
      (map.domains || []).forEach(function (d) {
        if (hit.indexOf(d.id) < 0) return;
        (d.paths || []).forEach(function (p) {
          if (!m.pathHitsPrefix(c.rel, p)) return;
          if (String(p).length > bestLen) {
            bestLen = String(p).length;
            best = d.id;
          }
        });
      });
      if (best) pendingByDomain[best] += 1;
    });
  }

  const report = formatRoundReport(root, {
    hooked: hooked,
    missHook: missHook,
    exempt: exemptFiles,
    probesOk: probesOk,
    probesMiss: missingProbes,
    hitIds: hit,
    pendingByDomain: pendingByDomain,
  });
  report.lines.forEach(function (l) { lines.push(l); });

  lines.forEach(function (l) { console.log(l); });
  if (missingJs || missingProbes.length) process.exit(1);
}

main();
