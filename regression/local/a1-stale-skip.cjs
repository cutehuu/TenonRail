'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
var fs = require('fs');
var path = require('path');
var root = path.join(__dirname, '..', '..');
function read(rel) { return fs.readFileSync(path.join(baseFor(root, rel || ''), rel), 'utf8'); }
function run() {
  var lock = read('mobile/android/app/src/main/java/com/your-project/app/SdyLockEnd.java');
  var eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyEngineQueue.java');
  var plug = read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java');
  var ready = read('mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java');
  var js = read('content/player-shell/tenonrailPlayerNative.js');
  var lines = [];
  var ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  pass('two-arg', lock.indexOf('skipFromSnap(String dir, boolean fallback)') >= 0);
  pass('no-bounce-on-fallback', lock.indexOf('if (!fallback && randomLive') >= 0);
  pass('store-pending', lock.indexOf('pendingDir = d;') >= 0);
  pass('fallback-true', eng.indexOf('skipFromSnap(dir, true)') >= 0);
  pass('plugin-keeps-call', plug.indexOf('SdyEngineQueue.skipFromSnap(dir)') >= 0);
  pass('engine-forward', eng.indexOf('skipFromSnap(dir, fallback)') >= 0);
  pass('ack', plug.indexOf('void ackPendingSkip') >= 0);
  pass('state', ready.indexOf('"pendingSkip"') >= 0);
  pass('resume', js.indexOf('st.pendingSkip') >= 0);
  pass('forbid-old-bounce', lock.indexOf('if (randomLive && !"ended".equals(d) && PlaybackKeepAlivePlugin.canDeliver())') < 0);
  return Promise.resolve({ ok: ok, lines: lines });
}
module.exports = { name: 'local/a1-stale-skip', run: run };

