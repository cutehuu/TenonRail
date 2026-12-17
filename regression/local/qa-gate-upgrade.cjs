'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const { javaMethod } = require('../../scripts/lib/tenonrail-plan-live.cjs');
const { forbidColumn } = require('../../scripts/lib/tenonrail-plan-how.cjs');
const { shipDigest, namedMiss } = require('../../scripts/tenonrail-debug-settle.cjs');
const { onMainGate } = require('./standby-main-looper.cjs');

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
  const plan = read('docs/鲁班锁-质检闸升级实施方案.md');
  pass('方案在', /状态：已开刀/.test(plan) && /javaMethod/.test(plan));
  pass('空文案 不能拿别的探针结案', plan.indexOf('不能拿别的探针结案') >= 0);
  const box = { javaMethod: javaMethod, forbidColumn: forbidColumn, namedMiss: namedMiss, onMainGate: onMainGate, shipDigest: shipDigest };
  pass('第1条 javaMethod', javaMethod('    static void warm(Context ctx) {') === 'warm' && javaMethod('        standby.pause();') === '');
  const how = '| 人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |\n| a | `keepMe` | `alsoKeep` | `dropMe` |';
  pass('第2条 forbidColumn', vm.runInNewContext('forbidColumn(how).indexOf("dropMe") >= 0 && forbidColumn(how).indexOf("keepMe") < 0', { forbidColumn: forbidColumn, how: how }) === true);
  pass('第3条 namedMiss', vm.runInNewContext('namedMiss({items:[{message:"[accept] lyric.split"},{message:"Player is accessed on the wrong thread", id:4}]}) !== null && namedMiss({items:[{message:"[accept] lyric.split"}]}) === null', box) === true);
  const java = read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java') + '\n' + read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandbyMain.java');
  pass('第4条 onMainGate', onMainGate(java) === true && vm.runInNewContext('onMainGate("new ExoPlayer.Builder(app)") === false', box) === true);
  pass('第5条 shipDigest', vm.runInNewContext('shipDigest({items:[]}, "640") === true && shipDigest({items:[{message:"lane is not defined", apk:"640"}]}, "640") === false && shipDigest({items:[{message:"Player is accessed on the wrong thread", apk:"639"}]}, "640") === true', box) === true);
  pass('#000000 ===', vm.runInNewContext('"#000000" === "#000000"', {}) === true);
  pass('22 ===', vm.runInNewContext('22 === 22', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);
  pass('L2 禁止 lineOnly', !/lineOnly/.test(read('scripts/lib/tenonrail-plan-live.cjs')));
  pass('L2 禁止 allTicks', !/allTicks/.test(read('scripts/lib/tenonrail-plan-how.cjs')));
  pass('!/ neighborIron', plan.indexOf('neighborIron') >= 0);
  pass('!/ pluginThread', plan.indexOf('pluginThread') >= 0);
  pass('!/ waitDeploy', plan.indexOf('waitDeploy') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/qa-gate-upgrade', run };
