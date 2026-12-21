'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function miss(rel, name) {
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  checkNot(
    'regression/local/accept-node-probes.json',
    'probe catalog must not register chazuo probes',
    /"probe":\s*"chazuo\./
  );
  check(
    '.cursor/rules/crash-log-first.mdc',
    'empty extra is not a determined cause',
    /只复述现象/
  );
  check(
    '.cursor/rules/no-guess-without-probe.mdc',
    'undetermined cause adds all layer probes in one round',
    /推演到头仍不能从分支得到，才加探针/
  );
  check(
    'scripts/tenonrail-agent-boot.cjs',
    'boot index forbids treating empty as why',
    /tenonrail-debug-settle\.cjs/
  );
  check(
    'scripts/tenonrail-debug-settle.cjs',
    'settle forbids reply without fill',
    /不准回人/
  );
  check(
    'scripts/tenonrail-debug-settle.cjs',
    'settle exit 2 when undetermined',
    /process\.exit\(r\.ok \? 0 : 2\)/
  );
  check(
    'scripts/query-crash-logs.cjs',
    'query tells agent to run settle',
    /tenonrail-debug-settle\.cjs/
  );

  /* 2026-11-22 防红：全仓域债锁的 check(rel, …) 所指件必须存在。
     件迁走/删掉后锁还读旧路径，就会从「锁住了债」变成「红得没人知道是迁走」
     （本仓踩过 tenonrailNativeApp.js → native-ota.js，splash-boot-debt 白红一轮）。 */
  const debtDir = path.join(root, 'regression', 'locks');
  const deadRefs = [];
  try {
    fs.readdirSync(debtDir).filter(function (f) { return /-debt\.cjs$/.test(f); }).forEach(function (f) {
      const src = fs.readFileSync(path.join(debtDir, f), 'utf8');
      (src.match(/check\(\s*'([^']+)'/g) || []).forEach(function (m) {
        const rel = m.replace(/^check\(\s*'/, '').replace(/'$/, '');
        if (rel && !fs.existsSync(path.join(root, rel))) deadRefs.push(f + '→' + rel);
      });
    });
  } catch (eScan) { /* 扫不到不挡 */ }
  if (deadRefs.length) {
    ok = false;
    lines.push('[FAIL] 域债锁所指件有 ' + deadRefs.length + ' 处不在盘（件迁走了，改 check 的 rel）：' + deadRefs.slice(0, 6).join('，'));
  } else {
    lines.push('[OK] 域债锁 check(rel) 所指件都在盘');
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/qa-process-debt', run };
