'use strict';

/**
 * 锁住：改手册 OTA 号必须走窄脚本；规则禁止对手册 StrReplace。
 * 拦不住 Agent 手滑，但 regression:local 红则发版脚本开打前会停。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const script = readRel(root, 'scripts/patch-handbook-ota-rev.cjs');
  const timeoutRule = readRel(root, '.cursor/rules/no-turn-timeout.mdc');
  const deployRule = readRel(root, '.cursor/rules/deploy-after-changes.mdc');
  if (!/OTA revision \*\*/.test(script) || !/slice\(0, headEnd\)/.test(script)) {
    ok = false;
    lines.push('[FAIL] patch-handbook-ota-rev.cjs must only rewrite the header token');
  } else {
    lines.push('[OK] handbook OTA rev patch script is header-only');
  }
  if (!/禁止.*手册/.test(timeoutRule) || !/patch-handbook-ota-rev/.test(timeoutRule)) {
    ok = false;
    lines.push('[FAIL] no-turn-timeout must forbid handbook StrReplace and name the patch script');
  } else {
    lines.push('[OK] no-turn-timeout forbids handbook StrReplace');
  }
  if (!/patch-handbook-ota-rev/.test(deployRule)) {
    ok = false;
    lines.push('[FAIL] deploy-after-changes must use patch-handbook-ota-rev.cjs');
  } else {
    lines.push('[OK] deploy-after-changes uses header patch script');
  }
  return { name: 'handbook-timeout-gate', ok, lines };
}

module.exports = { run };
