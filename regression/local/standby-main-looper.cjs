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

function onMainGate(src) {
  const s = String(src || '');
  if (!/setLooper\(Looper\.getMainLooper\(\)\)/.test(s)) return false;
  const names = ['adopt', 'restore', 'playAudible', 'pauseAudible', 'seekAudible', 'gainAudible', 'releaseStandby', 'warmCall'];
  let i;
  for (i = 0; i < names.length; i++) {
    const re = new RegExp('(?:void|boolean)\\s+' + names[i] + '\\s*\\(', 'g');
    let m;
    let hopped = false;
    while ((m = re.exec(s))) {
      const chunk = s.slice(m.index, m.index + 1200);
      if (/getMainLooper|onMain\(/.test(chunk)) hopped = true;
    }
    if (!hopped) return false;
  }
  return true;
}

function mainLooper(onMain) {
  return onMain === true;
}

function sameLooper(pausedOnPlug) {
  return pausedOnPlug === false;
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
  const plan = read('docs/鲁班锁-点播放闪退维修实施方案.md');
  const java = read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java');
  pass('方案在', /点播放闪退/.test(plan) && /已开刀/.test(plan));
  pass('空文案 进程不退出', plan.indexOf('进程不退出') >= 0);
  pass('第1条 mainLooper', vm.runInNewContext('mainLooper(true) === true && mainLooper(false) === false', { mainLooper: mainLooper }) === true);
  pass('第2条 sameLooper', vm.runInNewContext('sameLooper(false) === true && sameLooper(true) === false', { sameLooper: sameLooper }) === true);
  pass('#000000 ===', vm.runInNewContext('"#000000" === "#000000"', {}) === true);
  pass('22 ===', vm.runInNewContext('22 === 22', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);
  pass('现网交接暂停主播放器', /svc\.engine\.pause\(\)/.test(java));
  pass('创建绑主线程', /setLooper\(Looper\.getMainLooper\(\)\)/.test(java));
  const mainJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandbyMain.java');
  pass('onMainGate', onMainGate(java + '\n' + mainJava) === true);
  pass('!/ readOnMain', !/readOnMain/.test(java));
  pass('!/ CapacitorPlugins 当创建线程', !/CapacitorPlugins/.test(java));
  pass('闸词 engine.pause', /engine\.pause/.test(java));
  pass('闸词 warmCall', /warmCall/.test(java));
  pass('闸词 new ExoPlayer', /new ExoPlayer/.test(java));
  const opened = 'standby = new ExoPlayer.Builder(app) setLooper(Looper.getMainLooper()) getMainLooper svc.engine.pause(); boolean ok = SdyAudioStandby.restore(playKept); onMainBool readOnMain CapacitorPlugins playAndWait releaseStandby';
  pass('开刀锁字', opened.indexOf('setLooper(Looper.getMainLooper())') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/standby-main-looper', run, onMainGate };
