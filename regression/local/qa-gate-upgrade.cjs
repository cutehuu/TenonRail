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
  pass('无方法声明时不认调用为定义',javaMethod('warm(ctx);')==='');
  pass('不能拿其他版本的异常给当前版本结案',shipDigest({items:[{message:'lane is not defined',apk:'640'}]},'641')===true);
  const box = { javaMethod: javaMethod, forbidColumn: forbidColumn, namedMiss: namedMiss, onMainGate: onMainGate, shipDigest: shipDigest };
  pass('第1条 javaMethod', javaMethod('    static void warm(Context ctx) {') === 'warm' && javaMethod('        standby.pause();') === '');
  const how = '| 人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |\n| a | `keepMe` | `alsoKeep` | `dropMe` |';
  pass('第2条 forbidColumn', vm.runInNewContext('forbidColumn(how).indexOf("dropMe") >= 0 && forbidColumn(how).indexOf("keepMe") < 0', { forbidColumn: forbidColumn, how: how }) === true);
  pass('第3条 namedMiss', vm.runInNewContext('namedMiss({items:[{message:"[accept] lyric.split"},{message:"Player is accessed on the wrong thread", id:4}]}) !== null && namedMiss({items:[{message:"[accept] lyric.split"}]}) === null', box) === true);
  const calls = ['adopt','restore','playAudible','pauseAudible','seekAudible','gainAudible','releaseStandby','warmCall'];
  const sample = 'setLooper(Looper.getMainLooper());\n'+calls.map(n=>'void '+n+'() { onMain(); }').join('\n');
  pass('缺一个入口不能通过主线程判据',onMainGate(sample) && !onMainGate(sample.replace('warmCall','absent')));
  const java = require('../lib/project-cases.cjs').productCases('qa-gate-upgrade')
    ? read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java') + '\n' + read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandbyMain.java') : sample;
  pass('第4条 onMainGate', onMainGate(java) === true && vm.runInNewContext('onMainGate("new ExoPlayer.Builder(app)") === false', box) === true);
  pass('第5条 shipDigest', vm.runInNewContext('shipDigest({items:[]}, "640") === true && shipDigest({items:[{message:"lane is not defined", apk:"640"}]}, "640") === false && shipDigest({items:[{message:"Player is accessed on the wrong thread", apk:"639"}]}, "640") === true', box) === true);
  pass('错误线程和普通调用有别',!onMainGate(sample.replace('getMainLooper','otherLoop')));
  pass('L2 禁止 lineOnly', !/lineOnly/.test(read('scripts/lib/tenonrail-plan-live.cjs')));
  pass('L2 禁止 allTicks', !/allTicks/.test(read('scripts/lib/tenonrail-plan-how.cjs')));
  pass('空探针不构成命中',namedMiss({items:[]})===null);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/qa-gate-upgrade', run };
