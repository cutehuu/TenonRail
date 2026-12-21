'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const profile = read('content/js/tenonrailProfileUpdate.js');
  const native = read('content/js/tenonrailNativeApp.js') + read('content/js/tenonrailApkGate.js');
  const probes = read('regression/local/accept-node-probes.json');

  pass(
    'check-tap logs need auto pending branch',
    /reason: 'check-tap'[\s\S]*need: needApk \? 1 : 0[\s\S]*auto:[\s\S]*pending:[\s\S]*branch:/.test(profile)
  );
  pass(
    'check-tap force-shows apk prompt',
    /showApkRequiredPrompt\(\{\s*force:\s*true\s*\}\)/.test(profile)
  );
  pass(
    'apk prompt never skips when shell required',
    !/var skip = !!\(dismissed && !opts\.force\)/.test(native)
      && !/tenonrail-apk-required-cancel/.test(native)
      /* 2026-11-14：锚点由文案「必须安装新版本」改为对话框 id（文案已软化为
         「当前版本已停止服务」）。约束不变：对话框存在且无取消入口。 */
      && /tenonrail-apk-required-dialog/.test(native)
      && /reason: !isNative\(\) \? 'web' : 'shown'/.test(native)
  );
  pass('apk-gate.prompt in accept-node-probes', /"apk-gate\.prompt"/.test(probes));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/apk-check-prompt', run };
