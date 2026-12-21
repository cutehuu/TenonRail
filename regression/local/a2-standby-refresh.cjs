'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/if \(!track \|\| global\.__tenonrailStandbyHandoff \|\| \(global\.SdyAudioStandby/；防：!/function drop\(\)[\s\S]{0,200}return Promise\.resolve\(true\)/；防：!/return Promise\.resolve\(true\);\s*\}\)\.catch/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const BASE = 'regression/domains/a2-standby-baseline.json';
const EVIDENCE = 'regression/emu/evidence/a2-standby-403-2026-10-31.json';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
function maybe(rel) { try { return JSON.parse(read(rel)); } catch (e) { return null; } }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const native = read('content/player-shell/tenonrailPlayerNative.js');
  const standby = read('content/js/tenonrailAudioStandby.js');
  const core = read('content/player-shell/playerCore.js');
  const base = JSON.parse(read(BASE));
  const ev = maybe(EVIDENCE);
  const guardGone = !/if \(!track \|\| global\.__tenonrailStandbyHandoff \|\| \(global\.SdyAudioStandby/.test(native);
  const dropBeforeLoad = native.indexOf('global.SdyAudioStandby.drop()') >= 0 && native.indexOf('global.SdyAudioStandby.drop()') < native.indexOf('self.load(track, { autoplay: shouldPlay })');
  const failStays = native.indexOf("}).catch(function (err) {") >= 0 && native.indexOf('throw err;') >= 0;
  const caller403 = native.indexOf("if (ok === false) self.emit('error', '这首暂时播不了')") >= 0 && native.indexOf("reason: 'yp403-reload'") >= 0;
  const noEmptyCatch = native.indexOf('Promise.resolve(global.SdyAudioStandby.drop()).then(null, function () { return null; })') >= 0;
  const blocked = (base['known-red'] || []).some(function (b) { return b.check === 'standby-403-unverified'; });
  pass('S1 旧 standby 早退已删', guardGone);
  pass('S2 先 drop 再 load', dropBeforeLoad);
  pass('S3 失败仍抛错', failStays);
  pass('S4 403 调用侧仍报失败', caller403);
  pass('S5 真实 403 未采到入 known-red', !!ev || blocked);
  pass('S6 基线非空', Array.isArray(base['known-red']) && base['known-red'].length >= 1);
  pass('S7 产品锚', standby.indexOf('function drop()') >= 0 && core.indexOf('_isSignedUrlStale') >= 0 && native.indexOf('_reloadNativeFreshUrl') >= 0);
  pass('L2 禁 standby 早退', !/if \(!track \|\| global\.__tenonrailStandbyHandoff \|\| \(global\.SdyAudioStandby/.test(native));
  pass('L2 禁 drop 假成功', !/function drop\(\)[\s\S]{0,200}return Promise\.resolve\(true\)/.test(standby));
  pass('L2 禁失败吞成 true', !/return Promise\.resolve\(true\);\s*\}\)\.catch/.test(native));
  pass('S8 注册', read('regression/run.cjs').indexOf("require('./local/a2-standby-refresh.cjs'),") >= 0);
  pass('S9 不新增空 catch', noEmptyCatch);
  /* ---------- A2-RETRY-RESID：判定＝不加第二次重试（实测第一因是取址把同一条 URL 塞回），把三条既有行为钉进本件 ---------- */
  const access = read('content/js/tenonrailAudioAccess.js');
  const arm = read('content/js/tenonrailPrefetchArm.js');
  const armNoInvalidate = /var urls = \{\};/.test(arm) && !/delete urls\[/.test(arm) && !/urls\[String\([^)]*\)\] = ''/.test(arm);
  const armRefill = (access.match(/arm\.urlOf\(track\.id\)/g) || []).length;
  const reloadSlice = native.slice(
    native.indexOf('if (is403 && authId && self._yp403Id !== authId'),
    native.indexOf('var msg = (ev && ev.message)')
  );
  const standbySlice = native.slice(
    native.indexOf('if (ev && (ev.standbyFail === 1'),
    native.indexOf('var code = ev ? Number(ev.errorCode) : 0;')
  );
  const reloadHits = (reloadSlice.match(/_reloadNativeFreshUrl\(/g) || []).length;
  pass('S10 403 恢复腿＝一次换签即止：体内 _reloadNativeFreshUrl( 只许一枚，ok === false 两行照旧落错并返回 false',
    reloadHits === 1 && reloadSlice.length > 200
      && reloadSlice.indexOf("if (ok === false) self.emit('error', '这首暂时播不了');") >= 0
      && reloadSlice.indexOf('if (ok === false) return false;') >= 0);
  pass('S11 catch 腿同样一次即止：.catch(function () { self.emit(...) }) 逐字在盘，体内不再取第二次签',
    /\.catch\(function \(\) \{ self\.emit\('error', '这首暂时播不了'\); \}\);/.test(reloadSlice)
      && (reloadSlice.slice(reloadSlice.indexOf('.catch(function ()')).match(/_reloadNativeFreshUrl\(/g) || []).length === 0);
  pass('S12 standby 腿仍走下一拍轮询：那一句逐字在、体内不落错（两腿分工＝一条立刻报错、一条等下一拍）',
    native.indexOf('Promise.resolve(self._reloadNativeFreshUrl(failTrack)).catch(function () { /* 下一拍轮询会再认 */ });') >= 0
      && standbySlice.length > 100 && standbySlice.indexOf("self.emit('error'") < 0);
  pass('S13 取址层已有的那一次重试只吃网络类：isNetTransient 明确把鉴权/额度/登录与 AUTH_TIMEOUT/BAD_JSON 排除在外',
    /if \(isNetTransient\(err\)\) \{[\s\S]{0,140}track\._authRetry = \(Number\(track\._authRetry\) \|\| 0\) \+ 1;/.test(core)
      && /if \(err\.code === 'AUTH_TIMEOUT' \|\| err\.code === 'BAD_JSON'\) return false;/.test(core)
      && core.indexOf('if (/需鉴权|额度|登录/.test(msg)) return false;') >= 0);
  pass('S14 判「不该加」的机器依据在盘：取址三处 arm.urlOf 回灌＋两条「原样返回」出口（时间新鲜不等于签名有效）',
    armRefill === 3
      && /if \(signedUrlStillFresh\(track\)\) return Promise\.resolve\(armed\);/.test(access)
      && /if \(raw && armed && armed === raw && signedUrlStillFresh\(track\)\) return Promise\.resolve\(raw\);/.test(access));
  /* 防：!/while\s*\([^)]{0,60}\)\s*\{[\s\S]{0,200}_reloadNativeFreshUrl/ —— 循环重取＝挨爆签名接口 */
  pass('S15 真反锁：恢复腿里出现 while/for 包住 _reloadNativeFreshUrl（＝循环重取）即红',
    !/while\s*\([^)]{0,60}\)\s*\{[\s\S]{0,200}_reloadNativeFreshUrl/.test(native)
      && !/for\s*\([^)]{0,60}\)\s*\{[\s\S]{0,200}_reloadNativeFreshUrl/.test(native));
  /* 防：!/self\.emit\('error',\s*'(?!这首暂时播不了)/ —— 用户可见文案被改掉 */
  pass('S16 真反锁：恢复腿内 emit(error, …) 的文案字面被改掉即红（这首暂时播不了 逐字不动）',
    reloadSlice.length > 200 && !/self\.emit\('error',\s*'(?!这首暂时播不了)/.test(reloadSlice));
  /* 防：!/delete urls\[/ —— 预取表今天没有失效口；加失效口属「该修取址」那一把，须同笔改 S14/S17 */
  pass('S17 真反锁（冻结形）：预取 URL 表今天无失效口——!/delete urls\[/ 成立且表本体仍是 var urls = {}',
    armNoInvalidate && /var urls = \{\};/.test(arm));
  /* 自读一格：本刀断言的作用域就写在本件里（防锁面被整段搬空，与 ota-matrix 的 M20 同族） */
  pass('S18 本件自读在：`regression/local/a2-standby-refresh.cjs` 正文里读得到 reloadSlice 与 armRefill',
    read('regression/local/a2-standby-refresh.cjs').indexOf('reloadSlice') >= 0
      && read('regression/local/a2-standby-refresh.cjs').indexOf('armRefill') >= 0);
  /* 2026-11-12 BUG-2026-11-004：字段收成一个。原断言钉的是旧名 _nativeIsPlaying，
     现在读与写都必须是 _nativePlaying（出声回调写它，轮询也写它）。 */
  pass('B5 App 内 playing 只读出声位（与出声回调同一字段）',
    /playing: !!this\._nativePlaying/.test(core)
      && /self\._nativePlaying = (?:enginePlaying|!!\(st && st\.isPlaying\))/.test(native));
  pass('B5 反锁 原生枝不再用宽限补成在播',
    !/playing: this\._playingTruth\(this\._nativePlaying\)/.test(core)
      && /playing: this\._playingTruth\(this\.audio\.src && !this\.audio\.paused\)/.test(core));
  const seek = read('content/player-shell/nativePlaylistSeek.js');
  /* 防：!/_nativePlaying = !!\(st\.playing \|\| st\.isPlaying\)/ —— 接会话再或上缓冲位 */
  pass('B1 接会话只认出声位', /self\._nativePlaying = !!st\.isPlaying/.test(native)
    && !/_nativePlaying = !!\(st\.playing \|\| st\.isPlaying\)/.test(native));
  /* 防：!/_nativePlaying = true/ —— play() 的 then 里自称在播 */
  pass('B1 play then 不再自称在播', !/_nativePlaying = true/.test(core));
  /* 防：!/_nativePlaying = sessionPlaying/ —— 轮询用缓冲位盖掉回调 */
  pass('B1 轮询不再把缓冲位写进播放态', !/_nativePlaying = sessionPlaying/.test(native)
    && /宽限只延后这一拍的判定/.test(native));
  pass('B1 已在播时宽限不再留在播', /var notStartedYet = inGrace && self\._wantPlaying && !enginePlaying && !sessionPlaying && !wasPlaying/.test(native)
    && /if \(!notStartedYet\) \{\s*self\._nativePlaying = enginePlaying;/.test(native));
  pass('B1 宽限内不停掉切曲想播', /if \(!inGrace\) \{\s*self\._wantPlaying = !!self\._nativePlaying;/.test(native)
    && !/if \(!inGrace \|\| !self\._nativePlaying\)/.test(native));
  /* 防：!/self\._nativePlaying = on/ —— 出声回调被摘掉 */
  pass('B1 出声回调仍写 on', /self\._nativePlaying = on/.test(native)
    && /if \(wasPlaying !== on\) self\.emit\('playstate', on\)/.test(native));
  pass('B1 待机与命中不再自称在播', !/player\._nativePlaying = true/.test(standby)
    && !/core\._nativePlaying = true/.test(seek));
  const prep = read('content/player-shell/nativePlaylistPrepare.js');
  const sync = read('content/js/tenonrailPrefetchArmSync.js');
  /* 防：!/_nativeReady = !!st\.ready \|\| !!st\.playing/ —— 正在播被当成准备好 */
  pass('B1b 接会话和轮询只抄 ready', /self\._nativeReady = !!st\.ready;/.test(native)
    && !/_nativeReady = !!st\.ready \|\| !!st\.playing/.test(native)
    && !/_nativeReady = st\.ready !== false/.test(native));
  /* 防：!/_nativeReady = true/ —— prepare 或 play 成功时自称准备好 */
  pass('B1b 不再自称准备好', !/_nativeReady = true/.test(native)
    && !/_nativeReady = true/.test(seek)
    && !/core\._nativeReady = true/.test(sync));
  /* 防：!/this\._nativeUrl = U\.toNativeEngineUrl\(url\)/ —— 交给 prepare 之前先写影子地址 */
  pass('B1b 地址影子不写在 prepare 前', native.indexOf('this._nativeUrl = U.toNativeEngineUrl(url)') < 0
    && !/core\._nativeUrl = prepUrl/.test(prep)
    && /url: prepUrl,/.test(prep)
    && /core\._nativeUrl = url/.test(sync)
    && /this\._nativeUrl = ''/.test(native));
  const playerHost = read('content/js/vue-islands/player-host.js');
  const playerBridge = read('content/js/vue-islands/player-bridge.js');
  const playerIsland = read('content/js/vue-islands/player-island.js');
  pass('播放页岛：默认 vue，只按需注入宿主',
    playerHost.indexOf("var DEFAULT_FLAG = 'vue'") >= 0
      && playerHost.indexOf("var FLAG_KEY = 'tenonrail-vue-player'") >= 0
      && playerHost.indexOf("不进首包清单") >= 0);
  pass('播放页岛：桥的白名单只有 togglePlay（迷你条和字幕不接管）',
    /var ALLOW = \{ togglePlay: true \};/.test(playerBridge)
      && playerBridge.indexOf('mini-player') < 0
      && playerBridge.indexOf('full-lyrics-body') < 0
      && playerIsland.indexOf('full-lyrics-body') < 0
      && playerIsland.indexOf('mini-player') < 0);
  pass('播放页岛：只投影 playLabel，点击去点旧 #full-btn-play',
    playerBridge.indexOf('setPlayLabel') >= 0
      && playerBridge.indexOf("getElementById('full-btn-play')") >= 0
      && playerIsland.indexOf("state.playLabel") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/a2-standby-refresh', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
