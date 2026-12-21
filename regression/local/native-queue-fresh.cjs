'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * N1：快照行带过期时刻（秒）＋切歌后回填当前行时同步刷新过期时刻。
 * 判据只有两层：源码字面（删了就红）＋ vm 行为（行内值对不对）。
 * 防：!/ossBuildSignedUrl(/（原生接续不得自己再签一次，第二套来源）
 * 防：!/presign(/（同上）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function boot() {
  const sandbox = {
    console: console,
    JSON: JSON,
    Math: Math,
    Number: Number,
    String: String,
    Object: Object,
    Array: Array,
    Date: Date,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    localStorage: {
      getItem: function () { return '1'; },
      setItem: function () {},
      removeItem: function () {}
    },
    TenonRailNativeApp: {
      isNativeEngineFlagOn: function () { return true; }
    },
    Capacitor: {
      Plugins: {
        TenonRailPlayback: {
          setQueueSnapshot: function (arg) {
            sandbox.__sent = arg;
            return Promise.resolve();
          }
        }
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('content/js/tenonrailStateWrite.js'), sandbox);
  vm.runInContext(read('content/player-shell/tenonrailPlayerUtils.js'), sandbox);
  return sandbox;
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

  const utils = read('content/player-shell/tenonrailPlayerUtils.js');
  const state = read('content/js/tenonrailStateWrite.js');

  pass('写入口 playbackExpires 在 tenonrailStateWrite', /function playbackExpires\(obj, value\)/.test(state));
  pass('compactQueueTrack 写 expiresAt', utils.indexOf('global.SdyStateWrite.playbackExpires(row,') >= 0);
  pass('当前行回填同时刷过期时刻', utils.indexOf('playbackExpires(payload.queue[payload.index],') >= 0);

  const s = boot();
  const row = s.SdyPlayerUtils.compactQueueTrack({ id: 7, playback_url: 'https://x/a.mp3', _audioExpiresAt: 1793300000 });
  pass('行内 expiresAt 是秒', !!(row && row.expiresAt === 1793300000));
  const msRow = s.SdyPlayerUtils.compactQueueTrack({ id: 8, playback_url: 'https://x/b.mp3', _audioExpiresAt: 1793300000123 });
  pass('毫秒归一成秒', !!(msRow && msRow.expiresAt === 1793300000));
  const zeroRow = s.SdyPlayerUtils.compactQueueTrack({ id: 9, playback_url: 'https://x/c.mp3' });
  pass('无过期时刻写 0（旧行为）', !!(zeroRow && zeroRow.expiresAt === 0));
  const fr = s.SdyPlayerUtils.compactQueueTrack({ id: 10, playback_url: 'https://x/follow-read/1.mp3', _audioExpiresAt: 1793300000 });
  pass('follow-read 仍不写播放地址', !!(fr && !fr.playback_url));

  const queueItem = { id: 11, playback_url: 'https://x/cached.mp3', _audioExpiresAt: 1793300000 };
  const track = { id: 11, playback_url: 'https://x/fresh.mp3', _audioExpiresAt: 1793300300 };
  const core = {
    queue: [queueItem],
    index: 0,
    track: track,
    _nativeTrackId: '11',
    _nativeUrl: 'https://x/fresh.mp3',
    _nativeTime: 3,
    getLoopMode: function () { return 'list'; }
  };
  function snapshot(player) {
    s.__sent = null;
    s.SdyPlayerUtils.writeQueueSnapshot(player);
    try { return JSON.parse(s.__sent.json); } catch (e) { return null; }
  }
  const payload = snapshot(core);
  pass('快照送到插件', !!(payload && Array.isArray(payload.queue) && payload.queue[0]));
  pass('切歌后当前行刷新过期时刻', !!(payload && payload.queue[0] && payload.queue[0].expiresAt === 1793300300));
  pass('当前行 URL 仍来自 core', !!(payload && payload.queue[0] && payload.queue[0].playback_url === 'https://x/fresh.mp3'));
  pass('绑定曲顶层 URL 与回填行一致', !!(payload && payload.url === core._nativeUrl));
  function retainsCachedRow(p) {
    const r = p && p.queue && p.queue[0];
    return !!r && r.playback_url === 'https://x/cached.mp3' && r.expiresAt === 1793300000;
  }
  const absent = Object.assign({}, core);
  delete absent._nativeTrackId;
  const unknown = snapshot(absent);
  pass('缺原生曲号不认领地址、不覆盖过期时刻', retainsCachedRow(unknown) && unknown.url === '');
  const previous = snapshot(Object.assign({}, core, { _nativeTrackId: '10' }));
  pass('原生仍在上一曲时不回填地址和过期时刻', retainsCachedRow(previous) && previous.url === '');
  const noUrl = snapshot(Object.assign({}, core, { _nativeUrl: '' }));
  pass('原生尚未取到地址时不只刷新过期时刻', retainsCachedRow(noUrl) && noUrl.url === '');
  const other = snapshot(Object.assign({}, core, { queue: [Object.assign({}, queueItem, { id: 12 })] }));
  pass('队列行已换号时不写其他曲的地址和时刻', retainsCachedRow(other) && other.queue[0].id === 12);
  const milliseconds = snapshot(Object.assign({}, core, { track: Object.assign({}, track, { _audioExpiresAt: 1793300300999 }) }));
  pass('原生回填时也将毫秒归一成秒', !!(milliseconds && milliseconds.queue[0].expiresAt === 1793300300));

  pass('防：player-shell 不新增第二处签名', !/ossBuildSignedUrl\(|presign\(/.test(utils));
  pass('防：不许绕过 SdyStateWrite 直写 row.expiresAt', !/row\.expiresAt\s*=/.test(utils));
  pass('防：写点基线字段未被改签名', /function playbackUrl\(obj, value\)/.test(state) && /function playbackExpires\(obj, value\)/.test(state));

  /* N2：待机预排判鲜（Java）。未开刀时锁「错走法仍在」，开刀同轮把 N2_OPENED 改 true。 */
  const queueJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayQueue.java');
  /* 必改：!SdyLockEnd.urlStale(url, row.optLong("expiresAt", 0)) */
  const N2_OPENED = true;
  if (!N2_OPENED) {
    pass('N2 错走法仍在：neighborOk 还只判空与 follow-read',
      /follow-read/i.test(queueJava) && !/SdyLockEnd\.urlStale/.test(queueJava));
  } else {
    pass('N2 预排判鲜：neighborOk 含 SdyLockEnd.urlStale',
      /SdyLockEnd\.urlStale\(url, row\.optLong\("expiresAt", 0\)\)/.test(queueJava));
    pass('N2 nextSigned 仍只经 neighborOk', /if \(!neighborOk\(row\)\) \{/.test(queueJava));
    pass('N2 不新增第二处签名', !/ossBuildSignedUrl\(|presign\(/.test(queueJava));
  }

  pass('防：rowUrl 不许判鲜（防递归）', !/static String rowUrl\(JSONObject row\) \{[\s\S]{0,240}urlStale/.test(queueJava));
  pass('防：neighborOk 不许改用 rowStale', !/static boolean neighborOk[\s\S]{0,300}rowStale/.test(queueJava));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-queue-fresh', run };
