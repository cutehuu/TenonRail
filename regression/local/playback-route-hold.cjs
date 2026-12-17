'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// regression/local/playback-route-hold.cjs
// Locks the playback-core route. Green on the current tree, and still green after the paper knives land.
const fs = require('fs');
const path = require('path');
function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const root = path.join(__dirname, '..', '..');
  function load(rel) { return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8'); }
  function exists(rel) { return fs.existsSync(path.join(baseFor(root, rel), rel)); }

  const core = load('content/player-shell/playerCore.js');
  const prefetch = load('content/js/tenonrailPrefetchArmSync.js');
  const next = load('content/player-shell/tenonrailPlayerCoreNext.js');
  const closeFile = load('content/js/tenonrailContentPlayer.js');
  const cover = load('content/player-shell/tenonrailPlayerSyncCover.js');
  const discover = load('content/js/tenonrailDiscoverWorkList.js');
  const keep = load('content/profile-progress-keep-row.php');
  const php = load('content/version-lists/js-08-player-shell.php');
  const host = load('content/js/vue-islands/island-host.js');

  pass('prefetch-url-kept', prefetch.indexOf('core._nativeUrl = url') >= 0);
  pass('prefetch-ready-kept', prefetch.indexOf('core._nativeReady = !!st.ready') >= 0);
  pass('same-track-fast-path', core.indexOf('this._nativeUrl && (this._nativeReady || this._nativePlaying)') >= 0);
  pass('web-fallback-off', core.indexOf('this._usingNative = false') >= 0);
  pass('want-not-playing', core.indexOf('this._wantPlaying = opts.autoplay !== false') >= 0);
  pass('seek-ratio-stays', core.indexOf('PlayerCore.prototype.seekRatio = function') >= 0);
  pass('next-not-in-core', core.indexOf('PlayerCore.prototype.next =') < 0);
  pass('close-not-in-core', core.indexOf('closeFullPlayer') < 0);
  pass('next-owned', next.indexOf('PlayerCore.prototype.next = function') >= 0);
  pass('close-owned', closeFile.indexOf('function closeFullPlayer') >= 0);
  pass('cover-fn-stays', cover.indexOf('function syncCover') >= 0);
  pass('discover-submits', discover.indexOf('ctx.player.submitQueue') >= 0 && !/\.queue\s*=/.test(discover));
  pass('keep-state-node', keep.indexOf('id="progress-keep-state"') >= 0);

  const iNext = php.indexOf("'player-shell/tenonrailPlayerCoreNext.js'");
  const iCore = php.indexOf("'player-shell/playerCore.js'");
  const iSeek = php.indexOf("'player-shell/tenonrailPlayerCoreSeek.js'");
  pass('next-before-core', iNext >= 0 && iCore > iNext);
  if (iSeek >= 0) pass('seek-between-next-and-core', iSeek > iNext && iSeek < iCore);

  const corridor = load('regression/local/corridor-one-way.cjs');
  if (corridor.indexOf("'SdyPlayerCoreSeek'") >= 0) {
    pass('corridor-counts-seek', corridor.indexOf('CEIL[play].length === 24') >= 0);
  }

  const shellNames = [
    'player-progress-view.js',
    'player-playlist-view.js',
    'player-comment-view.js',
    'player-cover-view.js',
    'player-title-view.js',
    'player-duration-view.js',
    'player-loop-view.js',
    'player-transport-view.js',
    'player-mini-view.js',
    'player-act-view.js'
  ];
  shellNames.forEach(function (name) {
    pass('not-in-first-pack-' + name, host.indexOf(name) < 0);
  });

  const islandDir = path.join(root, 'content', 'js', 'vue-islands');
  fs.readdirSync(islandDir).forEach(function (name) {
    if (!/^player-.*\.js$/.test(name)) return;
    const src = fs.readFileSync(path.join(islandDir, name), 'utf8');
    const banned = src.indexOf('submitQueue') >= 0
      || src.indexOf('work-like.php') >= 0
      || src.indexOf('prototype.next') >= 0
      || /\.queue\s*=/.test(src)
      || src.indexOf('progress-keep-state') >= 0
      || src.indexOf('_nativeUrl') >= 0;
    pass('shell-does-not-own-playback-' + name, !banned);
  });

  if (exists('content/js/vue-islands/player-progress-host.js')) {
    pass('progress-not-keep-state', load('content/js/vue-islands/player-progress-host.js').indexOf('progress-keep-state') < 0);
  }
  const uiFlags = [
    'tenonrail-vue-progress', 'tenonrail-vue-playlist', 'tenonrail-vue-comment', 'tenonrail-vue-cover',
    'tenonrail-vue-title', 'tenonrail-vue-duration', 'tenonrail-vue-loop', 'tenonrail-vue-transport', 'tenonrail-vue-act'
  ];
  const ui = load('content/player-shell/tenonrailPlayerSyncUi.js');
  uiFlags.forEach(function (flag) {
    /* 2026-11-29 策略再翻（与 playlist-dual/button 同案）：文字按钮已从产生端拆掉
       （pushVuePlaylist 直接 return，字面不再出现在 tenonrailPlayerSyncUi）。「默认关开关」是旧形态的
       过渡手段，产品已不加载该岛，没有开关这回事。正解：字面不在 = 从产生端停载 = 绿；
       字面还在才要求它默认关。两形态都认，判据跟着产品策略走，不钉死一种实现。
       注意：本分支必须在下面的 `字面不在就 return` 之前——否则停载形态被跳过，快照旧形态反而红。 */
    if (flag === 'tenonrail-vue-playlist') {
      /* 2026-11-29 再修：字面在 tenonrailPlayerSyncUi 有两种形态——
         ① pushVuePlaylist 的加载开关（旧策略要默认关）② TENONRAIL_VUE_ISLANDS 里的列表浮层注册
         （新策略保留，defaultOn:true 是浮层、不是文字按钮）。判据只管①，别把②误判成红。
         正解：抠 pushVuePlaylist 段，段内无该 flag = 从产生端停载 = 绿；段内有才要求默认关。 */
      const at = ui.indexOf('function pushVuePlaylist()');
      const seg = at >= 0 ? ui.slice(at, ui.indexOf('\n  }', at) + 4) : '';
      const inLoader = seg.indexOf(flag) >= 0;
      pass('default-off-or-removed-' + flag,
        !inLoader || /getItem\(['"]tenonrail-vue-playlist['"]\)\s*===\s*['"]vue['"]/.test(seg)
        || /playlistVueOn\s*=\s*global\.localStorage\.getItem\(['"]tenonrail-vue-playlist['"]\)\s*===\s*['"]vue['"]/.test(seg));
      return;
    }
    if (ui.indexOf(flag) < 0) return;
    pass('default-on-' + flag, ui.indexOf("vueFlagOn('" + flag + "')") >= 0 && ui.indexOf("=== 'off'") >= 0);
  });
  const mini = load('content/player-shell/tenonrailMiniSyncTrack.js');
  if (mini.indexOf('tenonrail-vue-mini') >= 0) {
    pass('default-on-tenonrail-vue-mini', mini.indexOf("getItem('tenonrail-vue-mini')") >= 0 && mini.indexOf("=== 'off'") >= 0);
  }
  if (exists('content/js/vue-islands/player-duration-view.js')) {
    const view = load('content/js/vue-islands/player-duration-view.js');
    const copies = view.split('full-time-duration').length - 1;
    pass('duration-one-copy', view.indexOf('player-duration-vue-meta') < 0 && copies <= 1);
  }

  lines.forEach(function (ln) { console.log(ln); });
  /* 2026-11-15 收编准入：两把对产品体的真禁形，旧写法回潮即红。
     扫描面与本件 anchor-held 同源（读本套件声明的产品件原文），不复制判据。 */
  var guardRoot = path.join(__dirname, '..', '..');
  var guardSrc = '';
  ["content/player-shell/playerCore.js","content/js/tenonrailPrefetchArmSync.js","content/player-shell/tenonrailPlayerSyncUi.js"].forEach(function (relG) {
    guardSrc += fs.readFileSync(path.join(guardRoot, relG.replace(/\//g, path.sep)), 'utf8') + '\n';
  });
  pass('L2 禁 播放用户意图被引擎态反向点亮',
    !/_wantPlaying\s*=\s*st\.playing/.test(guardSrc)
    && !/_wantPlaying\s*=\s*this\._nativePlaying/.test(guardSrc));
  pass('L2 禁 动态执行与 DOM 直写入侵',
    !/eval\s*\(/.test(guardSrc)
    && !/document\.write\s*\(/.test(guardSrc)
    && !/getElementById\([^)]*\)\.onclick\s*=/.test(guardSrc));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'playback-route-hold', run: run };
