'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function loadFollowRead() {
  const src = read('content/player-shell/followRead.js');
  const sandbox = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Date: Date,
    globalThis: null,
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox.SdyFollowRead;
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

  const api = loadFollowRead();
  pass('SdyFollowRead.create', !!(api && typeof api.create === 'function'));
  const fr = api.create({
    core: {
      setHoldEnded: function () {},
      pause: function () {},
      audio: { playbackRate: 1 },
    },
    getCues: function () {
      return [{ start: 0, end: 1, text: '一' }];
    },
  });
  pass('enter on', fr.enter() === true);
  fr.holdPass();
  pass('holdPass sets held', fr.isHeld() === true);
  fr.leave();
  pass('leave clears passHeld', fr.isHeld() === false && fr.isOn() === false);
  fr.enter();
  fr.holdPass();
  fr.reset();
  pass('reset clears passHeld', fr.isHeld() === false && fr.isOn() === false);

  const view = require('../lib/full-player-src.cjs').bundle();
  const modePart = read('content/player-shell/tenonrailPlayerFollowMode.js');
  const savePart = read('content/player-shell/tenonrailPlayerFollowSaveSheet.js');
  const saveResult = read('content/player-shell/tenonrailPlayerFollowSaveResult.js');
  const armPart = read('content/player-shell/tenonrailPlayerFollowArm.js');
  pass('enter toast not gated on load', /跟读已开启：点播放开始/.test(modePart)
    && /return Promise\.resolve\(true\);/.test(modePart)
    && /holdPass/.test(modePart));
  pass('srcP followRace 8000', !/followRace\(srcP,\s*8000/.test(modePart));
  pass('stale releasePass', /releasePass\(\)/.test(modePart));
  pass('begin-timeout not success', /setPendingRec\(0\)/.test(armPart)
    && /begin-timeout/.test(armPart)
    && /麦克风没就绪，先跟读不录音/.test(armPart)
    && /return false/.test(armPart));
  pass('hasParts followRace 4000', /hasParts\(\)[\s\S]{0,120}4000/.test(savePart)
    && /没问到录音，已退出/.test(savePart)
    && /hasParts-timeout/.test(savePart));
  pass('save followRace 30000', /p\.save\(/.test(savePart)
    && /30000/.test(savePart)
    && /没保存成功/.test(savePart)
    && /save-timeout/.test(saveResult)
    && /SdyPlayerFollowSaveResult\.afterSave/.test(savePart));
  const recPart = read('content/player-shell/tenonrailPlayerFollowRecSheet.js');
  pass('isClosing still leave', /next: 'leave-closing'/.test(recPart)
    && !/next: 'skip'/.test(recPart));

  const native = read('content/js/nativePlayerWebSheet.js');
  pass('force release ignores liveKind', native.indexOf("liveKind !== 'queue' && !force") >= 0
    && native.indexOf("release-force") >= 0);

  const php = read('includes/tenonrail_follow_read.php');
  pass('busy processing uses updated_at 120s', /SELECT status, updated_at/.test(php)
    && /\(time\(\) - \$updated\) < 120/.test(php)
    && /\$st === 'recording'/.test(php));
  pass('empty updated_at not busy', /\$updated <= 0/.test(php));

  const up = read('api/follow-read/upload.php');
  pass('upload busy probe', /'follow-read\.upload'/.test(up) && /'busy'/.test(up));

  const java = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyFollowReadChrome.java');
  const pin = java.slice(java.indexOf('void pinFollowExitHome'), java.indexOf('void pinFollowExitHome') + 1800);
  pass('native follow-exit home has no clock', pin.indexOf('tenonrail_follow_exit_home') >= 0
    && pin.indexOf('tenonrail_cloud_sleep_off') < 0
    && fs.existsSync(path.join(baseFor(repoRoot(), 'mobile/android/app/src/main/res/drawable/tenonrail_follow_exit_home.xml'), 'mobile/android/app/src/main/res/drawable/tenonrail_follow_exit_home.xml')));
  pass('web sleep hidden cannot show clock', /full-tool-btn--sleep\[hidden\]/.test(read('content/css/content-app.css')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/follow-read-state', run };
