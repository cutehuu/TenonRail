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
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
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

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadPlugin.java',
    'follow-read AudioRecord VOICE_COMMUNICATION',
    /pauseStart[\s\S]{0,2200}VOICE_COMMUNICATION[\s\S]{0,400}STATE_INITIALIZED/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/follow-read-debt', run };
