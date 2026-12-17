'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const m = require('../../scripts/lib/tenonrail-qa-path-map.cjs');
const pc = require('../../scripts/lib/tenonrail-probe-catalog.cjs');
const { parseMonolithChecks } = require('../../scripts/lib/tenonrail-parse-crash-checks.cjs');
const { formatRoundReport } = require('../../scripts/lib/tenonrail-qa-round-report.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const map = m.loadPathMap(root);
  const exempt = m.loadExempt(root);
  const catalog = m.loadProbeCatalog(root);
  const changed = m.gitChanged(root);
  const cached = m.gitChanged(root, true);
  let anyProduct = false;
  const hooked = [];
  const missHookFiles = [];
  const exemptFiles = [];
  const probesOk = [];
  const probesMiss = [];
  const missProbe = {};
  const hit = {};
  const unmapped = [];
  cached.forEach(function (rel) {
    if (m.skipRel(rel, map) || m.isCssOnly(rel)) return;
    if (!/^(content|api|includes|mobile\/android)\//.test(rel) && rel.indexOf('.cursor/rules/') !== 0) return;
    m.domainsFor(rel, map).forEach(function (id) { hit[id] = 1; });
  });

  changed.forEach(function (rel) {
    if (m.skipRel(rel, map)) return;
    if (m.mustMapRel(rel, map) && !m.domainsFor(rel, map).length) {
      unmapped.push(rel);
      pass('未入质检域： ' + rel, false);
      return;
    }
    if (m.isCssOnly(rel)) {
      exemptFiles.push(rel);
      lines.push('[OK] 纯样式豁免 ' + rel);
      return;
    }
    if (!m.isProductJs(rel)) return;
    anyProduct = true;
    if (m.isExemptFile(m.canonicalProductRel(rel), exempt)) {
      exemptFiles.push(rel);
      lines.push('[OK] 纯样式豁免 ' + rel);
      return;
    }
    const abs = pc.probeFile(root, rel);
    const src = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    if (!m.hasAcceptHook(src)) {
      missHookFiles.push(rel);
      pass('挂钩 ' + rel, false);
      return;
    }
    hooked.push(rel);
    pass('挂钩 ' + rel, true);
    m.extractProbeNamesFromDiff(root, rel).forEach(function (probe) {
      if (!catalog[probe]) {
        missProbe[probe] = 1;
        if (probesMiss.indexOf(probe) < 0) probesMiss.push(probe);
      } else if (!pc.probeRegisteredOnFile(root, probe, rel)) {
        missProbe[probe + '@' + rel] = 1;
        if (probesMiss.indexOf(probe + ' 须登记在 ' + rel) < 0) {
          probesMiss.push(probe + ' 须登记在 ' + rel);
        }
      } else if (probesOk.indexOf(probe) < 0) {
        probesOk.push(probe);
      }
    });
  });

  Object.keys(missProbe).forEach(function (p) {
    pass('缺目录：' + p, false);
  });

  if (!anyProduct) {
    lines.push('[OK] 本轮没有须挂钩的 JS');
  }
  if (!missHookFiles.length && !Object.keys(missProbe).length) {
    lines.push('[OK] 本轮质检缺项空');
  }

  const hitIds = Object.keys(hit);
  const pendingByDomain = {};
  hitIds.forEach(function (id) { pendingByDomain[id] = 0; });
  if (hitIds.length) {
    lines.push('[OK] 命中域 ' + hitIds.join(','));
    const mono = fs.readFileSync(path.join(root, 'regression', 'local', 'crash-log-accept.cjs'), 'utf8');
    const calls = parseMonolithChecks(mono);
    calls.forEach(function (c) {
      let best = '';
      let bestLen = -1;
      (map.domains || []).forEach(function (d) {
        if (!hit[d.id]) return;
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
    hitIds.forEach(function (id) {
      const n = pendingByDomain[id] || 0;
      if (n === 0) {
        lines.push('[OK] 该域巨石无对得上的 check · ' + id);
        return;
      }
      ok = false;
      lines.push('[FAIL] 域 ' + id + ' 巨石仍有 ' + n + ' 条 check，跑 node scripts/tenonrail-split-domain-debt.cjs --domain=' + id);
    });
  } else {
    lines.push('[OK] 本轮未命中质检域，不拆巨石');
  }

  pass('tenonrail-qa-changed.cjs exists', fs.existsSync(path.join(root, 'scripts', 'tenonrail-qa-changed.cjs')));
  pass('tenonrail-split-domain-debt.cjs exists', fs.existsSync(path.join(root, 'scripts', 'tenonrail-split-domain-debt.cjs')));
  pass('path-map exists', fs.existsSync(path.join(root, 'regression', 'domains', 'path-map.json')));

  const report = formatRoundReport(root, {
    hooked: hooked,
    missHook: missHookFiles,
    exempt: exemptFiles,
    probesOk: probesOk,
    probesMiss: probesMiss,
    hitIds: hitIds,
    pendingByDomain: pendingByDomain,
    unmapped: unmapped,
  });
  report.lines.forEach(function (l) { lines.push('[OK] ' + l); });

  const scanJs = path.join(root, 'scripts', 'tenonrail-quality-scan.cjs');
  pass('tenonrail-quality-scan.cjs exists', fs.existsSync(scanJs));
  if (fs.existsSync(scanJs)) {
    const { spawnSync } = require('child_process');
    const scan = spawnSync(process.execPath, [scanJs, '--changed'], {
      encoding: 'utf8',
      cwd: root,
      timeout: 120000,
    });
    if (scan.error && scan.error.code === 'ETIMEDOUT') {
      pass('扫描超时', false);
    } else {
      String(scan.stdout || '').split(/\r?\n/).forEach(function (l) {
        if (l) lines.push(l);
      });
      if (scan.status !== 0) ok = false;
    }
  }

  const deploySrc = fs.readFileSync(path.join(root, 'scripts', 'deploy-native-app-server.cjs'), 'utf8');
  const { WEB_HOTFILES } = require('../manifests/web-hotfiles.cjs');
  const hotSet = {};
  WEB_HOTFILES.forEach(function (p) { hotSet[p] = 1; });
  changed.forEach(function (rel) {
    const r = m.normRel(rel);
    if (!/\.php$/i.test(r)) return;
    if (!/^(api|includes)\//.test(r)) return;
    if (/\.local\.php$/i.test(r)) return;
    pass('DEPLOY_FILES ' + r, deploySrc.indexOf("'" + r + "'") !== -1);
    if (/^api\//.test(r)) {
      pass('WEB_HOTFILES ' + r, !!hotSet[r]);
    }
  });

  // 自身源码反锁：门必须跑完整轮且不吞异常，否则质量扫描失败会被放过。
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  pass('!/ 闸不许吞异常（空 catch 会吞掉扫描失败）', !/catch\s*\([^)]*\)\s*\{\s*\}/.test(selfSrc));
  pass('!/ 闸本体不许提前 exit（扫描没跑完就报绿）', !/process\.exit\(/.test(selfSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/qa-change-gate', run };
