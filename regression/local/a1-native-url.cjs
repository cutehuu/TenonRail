'use strict';
/* 防：!/known-red/；防：!/writeQueueSnapshot/；防：!/_reloadNativeFreshUrl/；防：!/return true;/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const BASE = 'regression/domains/a1-native-url-baseline.json';
const NATIVE = 'content/player-shell/tenonrailPlayerNative.js';
const UTILS = 'content/player-shell/tenonrailPlayerUtils.js';
const JAVA = 'mobile/android/app/src/main/java/com/your-project/app/SdyPlayQueue.java';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const native = read(NATIVE);
  const utils = read(UTILS);
  const java = read(JAVA);
  const base = JSON.parse(read(BASE));
  const errStart = native.indexOf('PlayerCore.prototype._onNativeEngineError = function (ev) {');
  const errEnd = native.indexOf('PlayerCore.prototype._onNativeEngineEnded', errStart);
  const handler = errStart >= 0 ? native.slice(errStart, errEnd > errStart ? errEnd : errStart + 5000) : '';
  const urlPersist = handler.indexOf('global.SdyStateWrite.playbackUrl(recoverTrack, String(freshUrl))') >= 0;
  const snapshot = handler.indexOf('U.writeQueueSnapshot(self)') >= 0;
  const failKept = handler.indexOf("if (ok === false) self.emit('error', '这首暂时播不了');") >= 0 && handler.indexOf('if (ok === false) return false;') >= 0;
  const utilPersist = utils.indexOf('global.SdyStateWrite.playbackUrl(payload.queue[payload.index], String(core._nativeUrl))') >= 0;
  const javaReads = java.indexOf('String url = row.optString("playback_url", "");') >= 0;
  const reloadAnchor = native.indexOf('PlayerCore.prototype._reloadNativeFreshUrl = function (track) {') >= 0;
  const blocked = Array.isArray(base['known-red']) && base['known-red'].some(function (b) { return b && b.check === 'native-url-403-unverified'; });
  pass('X1 403 换签成功后落盘新 URL', urlPersist);
  pass('X2 403 换签成功后重提队列快照', snapshot);
  pass('X3 换签失败仍报错，不当成功', failKept);
  pass('X4 队列快照落盘读产品', utilPersist);
  pass('X5 原生队列读 playback_url', javaReads);
  pass('X6 换签入口仍在', reloadAnchor);
  pass('X7 基线非空且含 403 未采到', blocked);
  pass('X8 注册', read('regression/run.cjs').indexOf("require('./local/a1-native-url.cjs'),") >= 0);
  pass('L2 禁换签失败当成功', !/if \(ok === false\) \{ self\.emit\('error', '这首暂时播不了'\); return true; \}/.test(native));
  pass('L2 禁删队列快照落盘', !/function writeQueueSnapshot\(core\) \{\s*return;\s*\}/.test(utils));
  pass('L2 禁原生队列读旧字段', !/row\.optString\("playback_url_old"/.test(java));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/a1-native-url', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
