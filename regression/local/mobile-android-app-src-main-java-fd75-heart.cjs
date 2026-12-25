#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 播放页收起落刀后的行为判据 */
const fs = require('node:fs');
const path = require('node:path');
const { repoRoot } = require('../lib/repo-root.cjs');
const productRoot = require('../lib/product-root.cjs');
const name = 'local/mobile-android-app-src-main-java-fd75-heart';
const nativePath = 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java';
const webPath = 'content/css/content-app.css';

function webDismissal(css) {
  const clean=css.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\s+/g,' ');
  const normal=/\.panel-player\.is-collapsing \.full-player\s*\{\s*animation:\s*tenonrail-player-sheet-dismiss\s+280ms\s+cubic-bezier\([^)]*\)\s+both;\s*\}/u.test(clean);
  const keyframes=(clean.match(/@keyframes tenonrail-player-sheet-dismiss\s*\{(?:[^{}]|\{[^{}]*\})*\}/) || [''])[0].replace(/\s+/g,'');
  const pathOk=keyframes==='@keyframestenonrail-player-sheet-dismiss{0%{transform:translate3d(0,0,0);opacity:1;}40%{transform:translate3d(0,10vh,0);opacity:1;}100%{transform:translate3d(0,10vh,0);opacity:0;}}';
  const hidden=[...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].some(([,selector,body]) =>
    /\.panel-player\.is-collapsing(?![\w-])/.test(selector) && !selector.includes(':has(') &&
      /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0\b|animation\s*:\s*none|animation-duration\s*:\s*0(?:ms|s)?\b)/.test(body));
  const short=/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*html \.panel-player\.is-collapsing \.full-player\s*\{\s*animation-duration:\s*180ms;\s*transition:\s*none;\s*\}/u.test(clean);
  return {normal,pathOk,fade:short&&!hidden};
}

function run() {
  const root = productRoot(repoRoot());
  const read = file => fs.readFileSync(path.join(root,file),'utf8');
  const native = read(nativePath);
  const css = read(webPath);
  const close = native.slice(native.indexOf('static void hide(boolean notifyJs)'),native.indexOf('static void finishHide()'));
  const phases = close.match(/\.translationY\(closeOffset\)[\s\S]*?\.withEndAction\(\(\) -> \{[\s\S]*?\.alpha\(0f\)[\s\S]*?\.withEndAction\(\(\) -> \{[\s\S]*?finishHide\(\)/);
  const actual=webDismissal(css);
  const legacy=/@media \(prefers-reduced-motion: reduce\)\s*\{\s*html \.panel-player\.is-collapsing \.full-player\s*\{\s*animation: none;\s*transition: none;\s*opacity: 0;/u.test(css);
  const checks = [
    ['原生收起目标为屏高 10%，结束之前不降到底', /sheetHeightPx\(\)\s*\*\s*0\.10f/.test(close) && !/\.translationY\(sheetHeightPx\(\)\)/.test(close)],
    ['原生先位移再淡出，淡出结束后回收页面', !!phases && /SHEET_MS - slideMs/.test(close)],
    ['网页收起绑定 280ms 专用关键帧', actual.normal],
    ['网页从全屏下移 10vh，停在 10vh 淡到透明', actual.pathOk],
    ['减少动态效果时保留短淡出，退场前不得立即隐藏', actual.fade && !legacy],
    ['即时隐藏和强制零时长不能冒充合格动画',
      !webDismissal(css+'\n.panel-player.is-collapsing {display:none!important}').fade
      && !webDismissal(css+'\n.panel-player.is-collapsing .full-player {animation-duration:0ms!important}').fade
      && !webDismissal(css.replace('tenonrail-player-sheet-dismiss 280ms','tenonrail-player-sheet-dismiss 0ms')).normal],
  ];
  return { ok: checks.every(([,ok]) => ok), lines: checks.map(([label,ok]) => (ok ? '[OK] ' : '[FAIL] ')+label) };
}

module.exports = { name, run };
if (require.main === module) {
  const result = run();
  console.log(result.lines.join('\n'));
  process.exitCode = result.ok ? 0 : 1;
}

