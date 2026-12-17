'use strict';

/**
 * HTML 链切换契约锁（阶段 4-1）。
 * 活路动作：return self._loadHtml(track, playUrl, token, autoplay);
 * 改后应绿；改前红（无单次闸/无切换函数/多写）。
 * 防：!/catch\(function \(err\)[\s\S]{0,400}_loadHtml\(track/ 与直写 _usingNative = true。
 * 防：受保护件里仍有 self._usingNative = true; / core._usingNative = true; 直写
 * 防：!/(self|this|core)\._usingNative\s*=\s*(true|false)/
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const CORE = 'content/player-shell/playerCore.js';
const NAT = 'content/player-shell/tenonrailPlayerNative.js';
const SEEK = 'content/player-shell/nativePlaylistSeek.js';
const ARM = 'content/js/tenonrailPrefetchArmSync.js';
const ENGINE = 'content/js/native/native-engine.js';
const BUILD = 'content/js/tenonrailAppBuildInfo.js';

function count(src, re) {
  var m = String(src || '').match(re);
  return m ? m.length : 0;
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const core = fs.readFileSync(path.join(root, CORE), 'utf8');
  const nat = fs.readFileSync(path.join(root, NAT), 'utf8');
  const seek = fs.readFileSync(path.join(root, SEEK), 'utf8');
  const arm = fs.readFileSync(path.join(root, ARM), 'utf8');
  const engine = fs.readFileSync(path.join(root, ENGINE), 'utf8');
  const build = fs.readFileSync(path.join(root, BUILD), 'utf8');

  pass('现网 兜底动作在盘', /return self\._loadHtml\(track, playUrl, token, autoplay\);/.test(core));
  pass('L2 须 切换函数', /_switchToHtml/.test(core)
    && /_htmlFallbackFor\s*===\s*track\.id[\s\S]{0,300}_loadHtml/.test(core)
    && /_switchToHtml[\s\S]{0,900}_htmlFallbackFor/.test(core)
    && /_switchToHtml[\s\S]{0,400}_setUsingNative\(false\)/.test(core)
    && /_setUsingNative\(false\)[\s\S]{0,400}_stopNativeEngine\(\)/.test(core));
  pass('L2 禁 兜底可重复', /_htmlFallbackFor/.test(core)
    && !/catch\(function \(err\)[\s\S]{0,400}_loadHtml\(track/.test(core));
  pass('L2 禁 转 HTML 不停原生', /_stopNativeEngine\(\)[\s\S]{0,600}_loadHtml/.test(core));
  pass('L2 禁 _usingNative 多写', /_setUsingNative/.test(nat)
    && count(nat, /_usingNative\s*=/g) <= 1
    && count(core, /_usingNative\s*=/g) === 1
    && !/(self|this|core)\._usingNative\s*=\s*(true|false)/.test(seek)
    && !/(self|this|core)\._usingNative\s*=\s*(true|false)/.test(arm)
    && /_setUsingNative/.test(seek) && /_setUsingNative/.test(arm));
  pass('L2 须 停 HTML 链', /hushHtmlAudio/.test(engine) && /pause/.test(engine));
  pass('L2 须 旗标重启生效', /function setNativeEngineFlag/.test(engine)
    && !/location\.replace\(/.test(engine) && !/stopEngine\(/.test(engine));
  pass('L2 须 旗标提示重启', /app\.setNativeEngineFlag\(next\)/.test(build)
    && /重启生效/.test(build));
  pass('现网 兜底事件', /html-fallback[\s\S]{0,240}trackId/.test(core) || /html-fallback[\s\S]{0,240}trackId/.test(nat));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/html-chain-contract', run: run };
