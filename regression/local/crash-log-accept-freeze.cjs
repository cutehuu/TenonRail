'use strict';

/**
 * 一期：crash-log-accept.cjs 停增。
 * 新事故锁写到 regression/locks/<域>.cjs，并在 run.cjs 里 require（或放进 locks 目录由入口加载）。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ACCEPT_REL = 'regression/local/crash-log-accept.cjs';
/** 冻结时的 check( 次数。只许减少，不许增加。 */
const MAX_CHECK = 0;

function countCheck(src) {
  return (String(src || '').match(/^\s*check\s*\(/gm) || []).length;
}

async function run(ctx) {
  const equal=ctx?.assertEqual || ((id,actual,expected)=>Object.is(actual,expected));
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const abs = path.join(root, ACCEPT_REL);
  if (!fs.existsSync(abs)) {
    return { ok: false, lines: ['[FAIL] missing ' + ACCEPT_REL] };
  }
  const src = fs.readFileSync(abs, 'utf8');
  const n = countCheck(src);
  if (!equal('calls',n,MAX_CHECK)) {
    ok = false;
    lines.push('[FAIL] ' + ACCEPT_REL + ' check-calls=' + n + ' > freeze ' + MAX_CHECK + '; add regression/locks/<domain>.cjs instead');
  } else {
    lines.push('[OK] crash-log-accept freeze check-calls=' + n + ' ≤ ' + MAX_CHECK);
  }
  const locksDir = path.join(root, 'regression', 'locks');
  if (!equal('directory',fs.existsSync(locksDir) && fs.statSync(locksDir).isDirectory(),true)) {
    ok = false;
    lines.push('[FAIL] missing regression/locks/ for new domain locks');
  } else {
    lines.push('[OK] regression/locks/ exists');
  }
  if (!equal('header',/停增|DO NOT ADD/i.test(src.slice(0, 800)),true)) {
    ok = false;
    lines.push('[FAIL] crash-log-accept.cjs header must say 停增 / DO NOT ADD');
  } else {
    lines.push('[OK] crash-log-accept header forbids new checks');
  }
  const runJs = fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8');
  if (!equal('options',/--only=/.test(runJs) && /timeoutMs/.test(runJs),true)) {
    ok = false;
    lines.push('[FAIL] run.cjs must support --only= and timeoutMs');
  } else {
    lines.push('[OK] run.cjs --only and timeout');
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/crash-log-accept-freeze', run, MAX_CHECK, countCheck };
