'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 play.bind url-mismatch heard-alien aroundWin
   SdyPlayBindTrack.apply SdyPlayBindTrack.cutAlien
   活路标改 content/js/tenonrailPlayBindTrack.js work_id
   活路标改 content/js/tenonrailAudioAccess.js SdyPlayBindTrack.apply
   活路标改 content/js/tenonrailMiniPaintNow.js loadMiss
   !/playback_url = data.url */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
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
  const bind = read('content/js/tenonrailPlayBindTrack.js');
  const wrap = read('content/js/tenonrailPlayBindWrap.js');
  const acc = read('content/js/tenonrailAudioAccess.js');
  /* 2026-11-27 方案C：鉴权链 AudioAccess 从 js-07 移回 js-08 首包，绑定器留 js-07。
     清单读全三份，断言认"两个都在首包、绑定器成对"，不钉旧的同一文件内顺序。 */
  const list = read('content/version-lists/js-06-profile.php') + '\n'
    + read('content/version-lists/js-07-sync-library.php') + '\n'
    + read('content/version-lists/js-08-player-shell.php');
  const win = read('content/player-shell/miniPlaylistWindow.js');
  const paint = read('content/js/tenonrailMiniPaintNow.js');
  pass('绑定器与鉴权链都在首包、绑定器成对（方案C后分列 js-07/js-08）',
    list.indexOf("'js/tenonrailAudioAccess.js'") >= 0
    && list.indexOf("'js/tenonrailPlayBindTrack.js'") >= 0
    && list.indexOf("'js/tenonrailPlayBindWrap.js'") > list.indexOf("'js/tenonrailPlayBindTrack.js'"));
  pass('apply 只转绑定', /return global\.SdyPlayBindTrack\.apply\(track, data\)/.test(acc)
    && !/track\.playback_url = data\.url/.test(acc));
  pass('work_id 对不上拒写', /url-mismatch/.test(bind) && /音频与作品不是同一篇/.test(bind));
  pass('heard-alien 停旧声', /heard-alien/.test(bind) && /cutAlien/.test(bind) && /plug\.pause/.test(bind));
  pass('loadMiss 先 cutAlien', /wrapLoadMiss/.test(bind) && /function loadMiss/.test(paint));
  pass('around 层字段', /aroundWin/.test(bind) && /SdyPlayBindTrack\.aroundWin/.test(win)
    && /curId/.test(bind) && /http/.test(bind));
  pass('wrap 新鲜地址与 prepare', /wrapSignedFresh/.test(wrap) && /wrapDoPrepare/.test(wrap)
    && /_audioWorkId/.test(wrap));
  const sandbox = { setTimeout: function () {} };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.TenonRailAudioAccessFresh = {
    signedUrlStillFresh: function () { return true; }
  };
  sandbox.SdyStateWrite = {
    playbackUrl: function (obj, value) { if (obj) obj.playback_url = value; },
    audioExpiresAt: function (obj, value) { if (obj) obj._audioExpiresAt = value; }
  };
  sandbox.SdyNativePlaylistPrepare = {
    doPrepare: function () { return Promise.resolve(1); }
  };
  const ran = vm.runInNewContext([
    bind,
    wrap,
    'var t = { id: 7254 };',
    'var miss = null;',
    'try { SdyPlayBindTrack.apply(t, { work_id: 90, url: "u90", title: "x" }); } catch (e) { miss = e.message; }',
    'var okTrack = { id: 7254 };',
    'var okUrl = SdyPlayBindTrack.apply(okTrack, { work_id: 7254, url: "u7254", title: "宴" });',
    'var freshOk = TenonRailAudioAccessFresh.signedUrlStillFresh(okTrack);',
    'var alien = { id: 7254, _audioWorkId: "90" };',
    'var freshNo = TenonRailAudioAccessFresh.signedUrlStillFresh(alien);',
    '({ miss: miss, kept: t.playback_url || "", okUrl: okUrl, stamped: okTrack._audioWorkId,',
    '   freshOk: freshOk, freshNo: freshNo,',
    '   around: SdyPlayBindTrack.aroundWin("book", "works.php?gid=1", "gid=1", "7254", null, { message: "net" }).curId })'
  ].join('\n'), sandbox);
  pass('错 id 不得写地址', ran.miss === '音频与作品不是同一篇' && ran.kept === '');
  pass('同 id 写出声地址', ran.okUrl === 'u7254' && ran.stamped === '7254');
  pass('新鲜地址核 id', ran.freshOk === true && ran.freshNo === false);
  pass('around curId', ran.around === '7254');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-bind-track', run };
