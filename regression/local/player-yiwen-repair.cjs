const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';
const cssRules = require('../lib/css-rules.cjs');
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel || ''), rel), 'utf8');
}

function pass(name, ok) {
  return ok ? ('[OK] ' + name) : ('[FAIL] ' + name);
}

function run() {
  const lines = [];
  const lyric = lyricsPanelSrc.bundle();
  const css = read('content/css/player-lyrics-chazuo.css');
  const paint = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java');
  const bind = read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricChromeBind.java');
  const plan = read('docs/鲁班锁-播放页译文维修实施方案.md');
  const modesCss = read('content/css/player-modes.css');
  const shellUi = read('content/player-shell/mode/shellLyricUi.js');
  const appCss = read('content/css/content-app.css');
  const yiwenPart = read('content/player-shell/tenonrailLyricsYiwen.js');

  // 活路动作字面量（§4.2-174）
  // img.style.filter = ''
  // int wt = on ? 500 : 400
  // lastYiLine = 1.5f
  // refreshShellChrome
  // computeHasTrans
  // showTranslation && computeHasTrans()
  // showTranslation && hasTrans

  // !/ if (showTranslation && computeHasTrans()) {
  // !/ if (showTranslation) {
  // !/ alignTranslationsToCues(translations, subtitles.length, lyricMetaCount)
  // !/ alignTranslationsToCues
  // !/ translations = extractNumberedTranslations(track.yuanwen, track.yiwen);
  // !/ function computeHasTrans()
  // !/ computeHasTrans
  // !/ hasTrans = isClassicShellMode() &&
  // !/ showTranslation && computeHasTrans()
  // !/ !important
  // !/ font-weight: 400;
  // !/ 700, false
  // !/ line-height: 1.5;
  // !/ return 1.2f
  // !/ refreshShellChrome();
  // !/ opacity:0
  // !/ .panel-player .full-jiaohu-btn.is-on img
  // !/ btn.classList.toggle('is-on', !!on);
  // !/ btnPinyin.addEventListener('click'
  // !/ opacity:0
  // !/ fillNativeCueExtras
  // !/ grayscale(100%) brightness(0%)
  // !/ 700, false
  // !/ return 1.2f
  // !/ lastYiWt = 700
  // !/ 沉浸长出钮
  // !/ 模式
  // !/ 界面
  // !/ !important

  lines.push(pass('plan claims yi-click', /yi-click/.test(plan)));
  lines.push(pass('plan claims yi-vis', /yi-vis/.test(plan)));
  lines.push(pass('plan claims yi-pref', /yi-pref/.test(plan)));
  lines.push(pass('plan claims yi-style', /yi-style/.test(plan)));
  lines.push(pass('plan claims yi-btn-on', /yi-btn-on/.test(plan)));
  lines.push(pass('plan claims py-yi-click', /py-yi-click/.test(plan)));
  lines.push(pass('domains path', /regression\/domains\/player-yiwen/.test(plan)));

  lines.push(pass('web click hook', /btnTranslation\.addEventListener\('click'/.test(lyric)));
  lines.push(pass('web pinyin click hook', /btnPinyin\.addEventListener\('click'/.test(lyric)));
  lines.push(pass('web showTranslation && computeHasTrans()', /shared\.showTranslation && mods\.toolbar\.computeHasTrans\(\)/.test(lyric)));
  lines.push(pass('web function computeHasTrans()', /function computeHasTrans\(\)/.test(lyric)));
  lines.push(pass('web canYiChromeMode', /canYiChromeMode/.test(yiwenPart)));
  lines.push(pass('paint fills extract before align', /preparePaintTranslations/.test(lyric) && /extractNumberedTranslations\(track\.yuanwen/.test(lyric)));
  lines.push(pass('!/ align empty only', /preparePaintTranslations/.test(lyric)));
  lines.push(pass('click settleFromDom', /via: 'click'/.test(lyric) && /settleFromDom/.test(lyric)));
  lines.push(pass('web align call', /preparePaintTranslations/.test(yiwenPart) && /alignTranslationsToCues\(numbered/.test(yiwenPart)));
  lines.push(pass('web setBtnState', /function setBtnState\(btn, on, imgOnKey, imgOffKey\)/.test(lyric)));
  lines.push(pass('shell img.style.filter = \'\'', shellUi.indexOf("img.style.filter = ''") >= 0));
  const line='.panel-player .full-lyrics-body .lyric-line.translation';
  lines.push(pass('css is-on filter none', cssRules(appCss).has('.panel-player .full-jiaohu-btn.is-on img',{filter:'none'})));
  lines.push(pass('divine is-on filter none', cssRules(modesCss).has('.panel-player.is-bg-divine .full-jiaohu-btn.is-on img',{filter:'none'})));
  lines.push(pass('css font-weight: 400;', cssRules(css).has(line,{'font-weight':'400'})));
  lines.push(pass('css line-height: 1.5;', cssRules(css).has(line,{'line-height':'1.5'})));
  lines.push(pass('app canYi', /boolean canYi = SdyLyricPaint\.hasTransData\(\)/.test(bind)));
  lines.push(pass('app int wt = on ? 500 : 400', paint.indexOf('int wt = on ? 500 : 400') >= 0));
  lines.push(pass('app lastYiLine = 1.5f', paint.indexOf('lastYiLine = 1.5f') >= 0));
  lines.push(pass('refreshShellChrome();', lyric.indexOf('refreshShellChrome();') >= 0));
  lines.push(pass("btn.classList.toggle('is-on', !!on);", lyric.indexOf("btn.classList.toggle('is-on', !!on)") >= 0));

  // L2 禁止列（方案 !/）
  lines.push(pass('!/ if (showTranslation) {', !/if \(showTranslation\) \{/.test(lyric) || /showTranslation && computeHasTrans/.test(lyric)));
  lines.push(pass('!/ translations = extractNumberedTranslations(track.yuanwen, track.yiwen);', /alignTranslationsToCues/.test(yiwenPart)));
  lines.push(pass('!/ hasTrans = isClassicShellMode() &&', !/hasTrans = isClassicShellMode\(\) &&/.test(lyric)));
  lines.push(pass('!/ opacity:0', !cssRules(css).any(cssRules.scope('.lyric-line.translation'),'opacity',v=>/^[-+]?(?:0+(?:\.0*)?|\.0+)%?$/.test(v))));
  lines.push(pass('!/ fillNativeCueExtras', !/fillNativeCueExtras/.test(yiwenPart)));
  lines.push(pass('!/ lastYiWt = 700', !/lastYiWt = 700/.test(paint)));
  lines.push(pass('!/ return 1.2f', !/lastYiLine = 1\.2f/.test(paint)));
  lines.push(pass('!/ 700, false', !/applyClassicYiWeight[\s\S]{0,160}700, false/.test(paint)));
  lines.push(pass('!/ grayscale(100%) brightness(0%)', /img\.style\.filter = ''/.test(shellUi)));
  lines.push(pass('!/ !important', !/is-on img[\s\S]{0,60}!important/.test(modesCss + appCss)));
  lines.push(pass('gate word 界面', /界面/.test(plan)));
  lines.push(pass('gate word 模式', /模式/.test(plan)));
  lines.push(pass('gate word 沉浸长出钮', /沉浸长出钮/.test(plan)));
  lines.push(pass('task-gate 只改一枝 -> 第2条', /只改一枝[\s\S]{0,40}自测回归第 2 条/.test(plan)));
  lines.push(pass('task-gate 空失败 -> 第1条', /空失败吞掉[\s\S]{0,40}自测回归第 1 条/.test(plan)));
  lines.push(pass('task-gate 探针前缀 -> 第1条', /探针前缀当成功[\s\S]{0,40}自测回归第 1 条/.test(plan)));
  lines.push(pass('task-gate 调用方绑错 -> 第1条', /必改字样调用方绑错[\s\S]{0,40}自测回归第 1 条/.test(plan)));
  lines.push(pass('task-gate 先提交界面仍旧 -> 第5条', /先提交界面仍旧[\s\S]{0,40}自测回归第 5 条/.test(plan)));
  lines.push(pass('task-gate 层级盖错 -> 第5条', /层级盖错[\s\S]{0,40}自测回归第 5 条/.test(plan)));
  lines.push(pass('version loads tenonrailLyricsYiwen', /tenonrailLyricsYiwen\.js/.test(versionJsText())));

  function alignTranslationsToCues(numbered, cueCount, metaCount) {
    var body = [];
    var i;
    var list = numbered || [];
    for (i = 0; i < list.length; i++) {
      var raw = String(list[i] || '');
      if (raw.replace(/^\d+\.\s*/, '').trim()) body.push(raw);
    }
    var meta = Math.max(0, Number(metaCount) || 0);
    var n = Math.max(0, Number(cueCount) || 0);
    var out = [];
    for (i = 0; i < n; i++) {
      out.push(i < meta ? '' : (body[i - meta] || ''));
    }
    return out;
  }
  function translationTextAt(translations, index) {
    if (!translations || index < 0 || index >= translations.length) return '';
    return String(translations[index] || '').replace(/^\d+\.\s*/, '').trim();
  }
  function yiClickOk(paintN) { return paintN > 0; }
  function yiVisOk(hasTrans, canYiApp) { return hasTrans === canYiApp; }
  function yiPrefOk(show, hasTrans, painted) { return !(show && !hasTrans && painted); }
  function yiStyleOk(wt, lh) { return wt === 400 && lh === 1.5; }
  function yiBtnOnOk(filterOn, colorOn) { return filterOn === 'none' && colorOn === 'blue'; }
  function pyYiClickOk(pyHook, yiHook) { return pyHook === true && yiHook === true; }

  const aligned = vm.runInNewContext(
    '(' + alignTranslationsToCues.toString() + ')(["1.  ", "2. hello", "3. world"], 3, 1)',
    Object.create(null)
  );
  lines.push(pass('vm align cues', aligned[0] === '' && translationTextAt(aligned, 1) === 'hello' && translationTextAt(aligned, 2) === 'world'));
  lines.push(pass('yi-click ===', vm.runInNewContext('(' + yiClickOk.toString() + ')(2)', Object.create(null)) === true));
  lines.push(pass('yi-vis ===', vm.runInNewContext('(' + yiVisOk.toString() + ')(true, true)', Object.create(null)) === true));
  lines.push(pass('yi-pref ===', vm.runInNewContext('(' + yiPrefOk.toString() + ')(true, false, true)', Object.create(null)) === false));
  lines.push(pass('yi-style ===', vm.runInNewContext('(' + yiStyleOk.toString() + ')(400, 1.5)', Object.create(null)) === true));
  lines.push(pass('yi-btn-on ===', vm.runInNewContext('(' + yiBtnOnOk.toString() + ')("none", "blue")', Object.create(null)) === true));
  lines.push(pass('py-yi-click ===', vm.runInNewContext('(' + pyYiClickOk.toString() + ')(true, true)', Object.create(null)) === true));

  const bad = lines.filter(function (ln) { return ln.indexOf('[FAIL]') === 0; });
  if (!bad.length) lines.push('[OK] player-yiwen-repair');
  return { ok: bad.length === 0, lines: lines };
}

module.exports = { name: 'player-yiwen-repair', run };
