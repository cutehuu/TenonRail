'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 播放前统一鉴权取址锁（下一刀：随机页 403）。
 * 活路动作：resolveTrackUrl / ensurePlayable / mapItems
 * 改后应绿；改前红（入口不取址 / 快照带签名）。
 * 防：!/_audioExpiresAt > Date\.now\(\)/（只按时间判可播）
 * 防：只用 _audioExpiresAt > Date.now() 判鲜（时间新鲜不等于签名有效）
 * 防：!/url: raw/ 直递（loadCut 入口不取址就把队列 URL 交给引擎）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ACCESS = 'content/js/tenonrailAudioAccess.js';
const LOADCUT = 'content/js/tenonrailLoadCut.js';
const LIST = 'content/player-shell/nativePlaylist.js';
const CUTMISS = 'content/js/tenonrailCutMissHit.js';
const QUEUE = 'content/js/tenonrailQueueActivate.js';
const NATIVE = 'content/player-shell/tenonrailPlayerNative.js';

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const access = fs.readFileSync(path.join(baseFor(root, ACCESS), ACCESS), 'utf8');
  const loadCut = fs.readFileSync(path.join(baseFor(root, LOADCUT), LOADCUT), 'utf8');
  const list = fs.readFileSync(path.join(baseFor(root, LIST), LIST), 'utf8');
  const cutMiss = fs.readFileSync(path.join(baseFor(root, CUTMISS), CUTMISS), 'utf8');
  const queue = fs.readFileSync(path.join(baseFor(root, QUEUE), QUEUE), 'utf8');
  const native = fs.readFileSync(path.join(baseFor(root, NATIVE), NATIVE), 'utf8');

  pass('现网 取址函数在盘', /function resolveTrackUrl\(/.test(access));
  pass('L2 须 统一取址函数', /function ensurePlayable\(/.test(access)
    && /_audioAccess && signedUrlStillFresh/.test(access)
    && /function ensurePlayable[\s\S]{0,600}blob:/.test(access)
    && /function ensurePlayable[\s\S]{0,900}square_share_id/.test(access)
    && /ensurePlayable:\s*ensurePlayable/.test(access)
    && !/_audioExpiresAt > Date\.now\(\)/.test(access));
  pass('L2 禁 切曲入口不取址', /ensurePlayable[\s\S]{0,600}trySeekHit\(core, plugCut, track\)/.test(loadCut)
    && !/url\s*:\s*raw/.test(loadCut));
  pass('L2 须 预备入口取址', /ensurePlayable[\s\S]{0,600}afterSeekHit/.test(list));
  pass('L2 须 miss 前取址', /ensurePlayable/.test(cutMiss));
  pass('L2 须 列表项去签名', /delete it\.playback_url/.test(queue)
    && /delete it\._audioExpiresAt/.test(queue)
    && /stripSignedCutUrl/.test(queue)
    && /seedItems/.test(queue)
    && /mapItems/.test(queue));
  pass('现网 403 事件在盘', /yp403-reload/.test(native));

  /* ---------- A2-RETRY-RESID：取址侧判定钉进本件（不加第二次重试的机器依据＋禁循环重取） ---------- */
  const coreText = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/playerCore.js'), 'content/player-shell/playerCore.js'), 'utf8');
  const arm = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailPrefetchArm.js'), 'content/js/tenonrailPrefetchArm.js'), 'utf8');
  pass('L2 须 判「不加第二次重试」的依据在盘：预取表无失效口（无 delete urls[）＋取址三处回灌同一条 URL',
    /var urls = \{\};/.test(arm) && !/delete urls\[/.test(arm)
      && (access.match(/arm\.urlOf\(track\.id\)/g) || []).length === 3
      && /if \(signedUrlStillFresh\(track\)\) \{/.test(access));
  /* 防：!/while\s*\([^)]{0,80}\)\s*\{[\s\S]{0,200}_resolvePlayUrl/ —— 取址层循环重取＝挨爆签名接口 */
  pass('L2 禁 取址层出现 while/for 包住 _resolvePlayUrl（循环重取）',
    !/while\s*\([^)]{0,80}\)\s*\{[\s\S]{0,200}_resolvePlayUrl/.test(coreText)
      && !/for\s*\([^)]{0,80}\)\s*\{[\s\S]{0,200}_resolvePlayUrl/.test(coreText));
  /* 自读一格：本件是取址侧那两格的家（与 a2-standby-refresh 的 S18 同族） */
  pass('L2 须 本件自读在：regression/local/cut-url-auth-refresh.cjs 正文里读得到本刀那两格的 coreText 锚',
    fs.readFileSync(path.join(root, 'regression/local/cut-url-auth-refresh.cjs'), 'utf8').indexOf('coreText') >= 0);

  /* ---------- B4-RESUME-SAME-SIGN-FRESH：两条快路径先判签名鲜度（位置锁＋真 !/re/ 反锁＋B1 边界锁） ---------- */
  const seekText = fs.readFileSync(path.join(baseFor(root, 'content/player-shell/nativePlaylistSeek.js'), 'content/player-shell/nativePlaylistSeek.js'), 'utf8');
  function regionOf(text, startNeedle, endNeedle) {
    const s = text.indexOf(startNeedle);
    if (s < 0) return '';
    const e = text.indexOf(endNeedle, s + startNeedle.length);
    return e < 0 ? text.slice(s) : text.slice(s, e);
  }
  const resumeRegion = regionOf(seekText, 'function resumeSame(', '\n    function ');
  const playAtRegion = regionOf(coreText, 'PlayerCore.prototype.playAt = function', '\n    };');
  const toggleRegion = regionOf(coreText, 'PlayerCore.prototype.toggle = function', '\n    };');
  pass('B4 形一 地址鲜才起播：resumeSame 区内 signedUrlStillFresh 判断在 nPlug.play() 之前', (function () {
    const f = resumeRegion.indexOf('signedUrlStillFresh');
    const p = resumeRegion.indexOf('nPlug.play()');
    return f >= 0 && p >= 0 && f < p;
  })());
  pass('B4 形二 地址过期不进旧 return：resumeSame 过期枝逐字回 _reloadNativeFreshUrl(track)',
    /signedUrlStillFresh\(track\)\)\s*\{\s*return core\._reloadNativeFreshUrl\(track\);/.test(resumeRegion));
  pass('B4 形三 playAt 同曲快路径在 toggle() 之前判鲜度、过期枝回 _reloadNativeFreshUrl(sameTrack)', (function () {
    const f = playAtRegion.indexOf('signedUrlStillFresh');
    const t = playAtRegion.indexOf('this.toggle()');
    return f >= 0 && t >= 0 && f < t
      && /signedUrlStillFresh\(sameTrack\)\)\s*\{\s*return this\._reloadNativeFreshUrl\(sameTrack\);/.test(playAtRegion);
  })());
  /* 防：!/core\._nativePlaying = true;[\s\S]{0,80}core\.emit\('playstate', true\)/ —— 续播成功回调自写播放态那一形回潮（本刀摘掉的那两行） */
  pass('B4 反锁 续播成功回调里自写播放态那一形不许回来（真 !/re/）',
    !/core\._nativePlaying = true;[\s\S]{0,80}core\.emit\('playstate', true\)/.test(resumeRegion));
  /* 防：!/_nativePlaying = true/ —— toggle 里自称在播那一形回潮 */
  pass('B1 已摘 toggle() 里的播放态自写', !/_nativePlaying = true/.test(toggleRegion));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/cut-url-auth-refresh', run: run };
