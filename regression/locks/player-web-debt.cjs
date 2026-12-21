'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const norm = String(rel || '').replace(/\\/g, '/');
  if (norm === 'content/player-shell/fullPlayerView.js') return require('../lib/full-player-src.cjs').bundle(root);
  if (norm === 'content/player-shell/lyricsPanel.js') return require('../lib/lyrics-panel-src.cjs').bundle(root);
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'content/css/player-modes.css',
    'mode palette uses 乙项目 rainbow gradient without !important',
    /#full-btn-player-mode i[\s\S]*linear-gradient\(135deg, #ff6b6b/
  );

  check(
    'content/css/player-modes.css',
    'mode palette stroke follows jiaohu black/white',
    /#full-btn-player-mode i::before[\s\S]*-webkit-text-stroke: 0.5px #fff[\s\S]*-webkit-text-stroke: 0.5px #000/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode fab accept if stroke mismatches jiaohu',
    /reason: 'stroke'/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode fab accept if not fa-palette',
    /accept\('mode-fab\.icon'/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'player mode clears cover with pixel not empty src',
    /function clearCoverBg/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover extractor skips index.html as image url',
    /index\\.html/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover extractor proxies cross-origin covers',
    /cover-proxy\.php\?u=/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover extractor keeps natural hex before luminance wash',
    /lastNaturalHex = CoverColorExtractor\.rgbToHex/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover vivid keeps hue instead of mixing teal',
    /saturateKeepHue/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover paint uses natural hex then ensureVivid sat floor',
    /ensureVivid: function[\s\S]*return this\.saturateKeepHue/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'color mode paints lastLightHex not fallback green first',
    /lastLightHex \|\| global\.SdyCoverColorExtractor\.lastNaturalHex/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'color mode lifts cover hex without ensureVivid',
    /colorModePaintHex\(hex\)/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'color-mode.paint accept if still dark or vivid leaked',
    /accept\('color-mode\.paint'/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'color extract resolves lifted light hex like 乙项目',
    /resolve\(CoverColorExtractor\.lastLightHex\)/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'color-mode.lyrics accept if 乙项目 numbers missed',
    /py-weight[\s\S]*accept\('color-mode\.lyrics'[\s\S]*pyFw/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'color-mode.lyrics accept if long lyrics missing 20vh',
    /long-no-20vh/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'color and image long lyrics follow 乙项目 ensureHighlightVisible',
    /isShellLongLyrics\(\)/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'shell long lyrics still use 乙项目 ensureHighlightVisible math',
    /ensureColorHighlightVisible/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'shell long lyrics accept if 38vh top pad comes back',
    /accept\('shell-lyrics\.long-top'/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'color and image lyric set reports parse vs render vs vis counts',
    /function settleShellCueAccept[\s\S]*accept\('shell-lyrics\.set'[\s\S]*parse-drop[\s\S]*vis-drop/
  );

  check(
    'content/css/player-modes.css',
    'color and image long lyrics 20vh bottom like 乙项目',
    /is-bg-image\.is-long-lyrics \.full-lyrics-body/
  );

  check(
    'content/css/player-lyrics-chazuo.css',
    'chazuo css last-load does not 38vh-pad color/image long lyrics',
    /is-long-lyrics:not\(\.is-bg-divine\):not\(\.is-bg-color\):not\(\.is-bg-image\)/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'liftToLightRange matches 乙项目 luminance 240',
    /liftToLightRange: function/
  );

  checkNot(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover vivid must not mix fixed green',
    /20 \* 0\.38/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover proxy encodes decoded pathname once',
    /decodeURIComponent\(path\)/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog theme saturates cover hue',
    /hsv\[1\] = Math\.min\(SAT_CAP, hsv\[1\] \* SAT_BOOST \+ SAT_ADD\)[\s\S]*?setCover/
  );

  checkNot(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog must not dump teal over cover color',
    /TEAL_R \* 0\.82/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog resizes on fake landscape',
    /addEventListener\('divine-screen-rotated'/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog land-half probe',
    /acceptCloud\('land-half'/
  );

  check(
    'content/js/divineModeEarlyInit.js',
    'stage size swaps when fake landscape host still portrait',
    /tenonrail-native-fake-landscape[\s\S]*hw < hh/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover extractor accept probe on extract fail',
    /cover-color\.extract/
  );

  check(
    'content/js/tenonrailYinDuiYiSplit.js',
    'yin split uses linear scanner not global regex match',
    /function yinSplitSentences[\s\S]*yinSplitSentences\(textPara\)/
  );

  check(
    'content/player-shell/tenonrailLyricsYiwen.js',
    'numbered yiwen reuses splitAlignedSentences',
    /function extractNumberedTranslations[\s\S]*SdyYinDuiYiSplit[\s\S]*splitAlignedSentences\(yuanwen, yiwen\)/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'setTrack defers yin and pinyin after first paint',
    /function scheduleLyricHeavy[\s\S]*runLyricHeavy\(track, gen, first \? 'first' : 'rest', false\)[\s\S]*sheetSettled/
  );

  check(
    'content/js/nativePlayerOpen.js',
    'native overlay opens lite then binds lyrics after sheet in',
    /plug\.open\(env\.nativePlayerUiFields\(curOpen, \{ lite: true \}\)\)[\s\S]*function pushLyricHeavy\([\s\S]*nativePlayerCuesPayload[\s\S]*whenSheetIn\(pushLyricHeavy\)/
  );
  check(
    'content/js/nativePlayerPush.js',
    'native cover bind does not rebuild cues',
    /function pushNativeCover\(track, fields\)[\s\S]*coverUrl = String\(fields\.coverUrl/
  );
  check(
    'content/js/nativePlayerCues.js',
    'ensure lyrics reads cuesFromTrack pack',
    /function ensureNativePlayerLyrics[\s\S]*var pack = nativePlayerCuesPayload\(track\)/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'decorateCues writes lyricTextAlign like 乙项目 targetAlign',
    /SdyPoetryForm\.layoutCue\([\s\S]{0,400}cues\[i\]\.align = laid\.align/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'decorateCues always skips SRT title line like web renderLineContent',
    /var skipMeta = global\.SdyLyricsPinyin\.leadingLyricMetaCount\(texts, track\);[\s\S]*buildZhuyinPerLine\(track && track\.zhuyintxt, texts, track && track\.yuanwen, skipMeta\)[\s\S]*if \(i < skipMeta\) \{\s*py = global\.SdyLyricsPinyin\.titlePinyinTokens/
  );

  check(
    'content/css/player-modes.css',
    'web land orient clears camera with sat',
    /divine-screen-rotated #divine-orientation-toggle-btn[\s\S]*--tenonrail-sat/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'nativeTakeover contract points at revealWebPlayerAfterNative',
    /nativeTakeover 不揭 panel[\s\S]*revealWebPlayerAfterNative/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode sheet and preview sync status bar',
    /function syncStatusBar[\s\S]*hidePreviewNow[\s\S]*syncStatusBar\(\)[\s\S]*openPreview[\s\S]*syncStatusBar\(\)[\s\S]*function show[\s\S]*syncStatusBar\(\)/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'closing style sheet does not sync the status bar twice',
    /hidePreviewNow\(\{ skipBar: true \}\)[\s\S]*if \(!releasing\) \{[\s\S]*syncStatusBar/
  );

  check(
    'content/player-shell/sleepTimer.js',
    'sleep timer setSeconds exported for native sheet',
    /setSeconds: setSeconds/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'native mode spec table is the only overlay registry',
    /NATIVE_MODE_SPEC = \{[\s\S]*minimal: \{ nativeUi: true, chrome: 'cream', bg: 'none'[\s\S]*cloud: \{ nativeUi: true, chrome: 'immersive', bg: 'fog'/
  );

  check(
    'content/css/player-lyrics-chazuo.css',
    'all-mode pinyin py-top is 700',
    /\.full-lyric-text \.py-top \{[\s\S]*font-weight: 700/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'earliest color and image thumbs are static png',
    /image: '\/images\/skin-thumbs\/image\.png'[\s\S]*'color', 'image', 'minimal'/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'color kit flips nativeUi with shell color classic vinyl',
    /color: \{ nativeUi: true, chrome: 'shell', bg: 'color', lyric: 'classic', vinyl: true/
  );

  check(
    'content/css/player-lyrics-chazuo.css',
    'color lyrics use Heiti stack not inherit or zhuokai',
    /is-bg-color:not\(\.is-bg-minimal\) \.full-lyrics-body \.lyric-line \{\s*font-family: "Microsoft YaHei"/
  );

  check(
    'content/css/player-lyrics-chazuo.css',
    'color pinyin .py-top is Arial like 乙项目 screenshot',
    /is-bg-color:not\(\.is-bg-minimal\) \.full-lyric-text \.py-top[\s\S]{0,80}font-family: Arial/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'image kit flips nativeUi with shell image zhuokai vinyl',
    /image: \{ nativeUi: true, chrome: 'shell', bg: 'image', lyric: 'zhuokai', vinyl: true/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'decorateCues marks leading meta so ink skips title',
    /cues\[i\]\.meta = i < skipMeta/
  );

  check(
    'content/css/player-modes.css',
    'cream image long lyrics stage takes clicks on empty space',
    /is-long-lyrics:not\(\.is-bg-divine\) \.full-lyrics-stage \{[\s\S]*pointer-events: auto;/
  );

  check(
    'content/player-shell/sleepTimer.js',
    'custom picker keeps native sheet until it is shown',
    /hideTimeMenu\(\{ keepSheet: true \}\)/
  );

  check(
    'content/player-shell/sleepTimer.js',
    'custom picker cancel keeps sheet while returning to the menu',
    /hideCustomTimePicker\(\{ keepSheet: true \}\)/
  );

  check(
    'content/player-shell/sleepTimer.js',
    'custom time picker defaults to 0 hours 30 minutes',
    /CUSTOM_DEFAULT_MINUTE = 30/
  );

  check(
    'content/player-shell/sleepTimer.js',
    'custom picker scroll disables snap before setting scrollTop',
    /scrollSnapType = 'none'/
  );

  check(
    'content/player-shell/sleepTimer.js',
    'custom picker accept if it stays hidden',
    /accept\('sleep-timer\.custom'/
  );

  check(
    'content/player-shell/sleepTimer.js',
    'custom picker accept if default is not 0h30m',
    /accept\('sleep-timer\.custom-default'/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'preview apply closes both layers then hideNow releases native sheet',
    /function applyThemeAndEnter[\s\S]*registry\.setMode\(id,\s*false,\s*true\)[\s\S]*closePreviewAndSheet[\s\S]*function hideNow[\s\S]*scheduleReleaseNativePlayerSheet/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'sheet cats are classic then sleep then immersive',
    /id: 'classic'[\s\S]*id: 'sleep'[\s\S]*ids: \['starfield'\][\s\S]*id: 'immersive'[\s\S]*ids: \['cloud', 'wave'\]/
  );

  check(
    'content/player-shell/mode/immersivePlayerModes.js',
    'cloud label is 云雾升腾 and wave label is 水墨丹青',
    /id: 'cloud'[\s\S]*label: '云雾升腾'[\s\S]*id: 'wave'[\s\S]*label: '水墨丹青'/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode-sheet.list accept if sleep skins leave 助眠',
    /reason: 'sleep-miss'[\s\S]*reason: 'wave-label'[\s\S]*reason: 'cloud-label'[\s\S]*reason: 'thumb-miss'/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode-sheet.list accept fireplace and pond cards',
    /reason: \(fireEl && pondEl\) \? 'hearth-ok' : 'hearth-miss'[\s\S]*fireplace: fireEl \? 1 : 0[\s\S]*pond: pondEl \? 1 : 0/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode pick always writes a surface snapshot',
    /reason: switched \? 'picked' : 'no-switch'/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode pick reports chrome surface after setMode',
    /reportModeSurface\(id\)/
  );

  checkNot(
    'content/player-shell/mode/playerModeRegistry.js',
    'park under native must not strip is-bg-minimal',
    /function parkWebUnderNative[\s\S]{0,280}is-bg-minimal/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'native-enter accept reports bottom-nav when overlay did not open',
    /reason: 'native-enter'[\s\S]{0,500}botH/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode sheet back closer is overlay stack like player-share',
    /st\.push\(MODE_KEY, function \(\) \{ hideNow\(\); \}\)/
  );

  check(
    'content/js/playerDocExport.js',
    'doc export open accept',
    /accept\('player-doc\.open'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc export paginate accept',
    /accept\('player-doc\.paginate'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc preview paginate uses offscreen A4 width',
    /function paginate\(\)[\s\S]{0,80}var paperW = OFFSCREEN_W/
  );

  check(
    'content/js/playerDocExport.js',
    'doc preview scales paper to host',
    /function fitPreviewPapers\([\s\S]{0,200}scale = hostW \/ OFFSCREEN_W/
  );

  check(
    'content/js/playerDocExport.js',
    'doc yiwen strips br before paint',
    /function cleanYiwen\([\s\S]{0,80}<br\\s\*\\\/\?>/
  );

  check(
    'content/js/playerDocExport.js',
    'doc yiwen pairs when yp yinduiyi is on',
    /function yinDuiYiOn\([\s\S]{0,200}Number\(ex\) === 1/
  );

  check(
    'content/js/playerDocExport.js',
    'doc yiwen inline pair or section below',
    /var pairYi = yiOn && yinDuiYiOn\(track\)[\s\S]{0,900}tenonrail-doc-block--yi[\s\S]{0,400}item\.key === 'yiwen' && pairYi && pairedN/
  );

  check(
    'content/js/playerDocExport.js',
    'doc fonts load with hanzi like player face',
    /fonts\.load\(spec, '的'\)/
  );

  check(
    'content/js/playerDocExport.js',
    'doc fonts on native use android_asset file url',
    /file:\/\/\/android_asset\/public\/app\/tenonrail\/fonts\//
  );

  check(
    'content/js/playerDocExport.js',
    'doc fonts load via durable blob then css',
    /getObjectUrl\(href\)[\s\S]{0,180}injectDocFaces\(kind, obj\)[\s\S]{0,80}finish\('blob'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc fonts fall back to site https after capacitor blob fails',
    /ZHUOKAI_URL|songduke\.com\/fonts\/zhuokai/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zhuokai also tries content fonts https',
    /tenonrail\/content\/fonts\/zhuokai\.ttf/
  );

  check(
    'api/audio_proxy.php',
    'audio proxy cors allows example.invalid',
    /songdu\\\\.yun/
  );

  check(
    'content/js/playerDocExport.js',
    'doc fonts try apk asset plugin before https',
    /readBundledFont\(\{ name: kind \}\)/
  );

  check(
    'content/js/playerDocExport.js',
    'doc font accept writes viaZk',
    /viaZk:/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zhuokai uses own face not global RandomFont',
    /SdyDocZhuokai/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom opens at typeset scale not list thumbnail scale',
    /typeset: 1/
  );

  check(
    'content/js/playerDocExport.js',
    'doc body pinyin uses widest py as page advance',
    /applyUniformLinePyAdvance/
  );

  check(
    'content/js/playerDocExport.js',
    'doc py pair accept',
    /accept\('player-doc\.py'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom stage sized to paper plus pad',
    /stage\.style\.width = \(drawW \+ padX \* 2\) \+ 'px'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom pan extra includes slMax',
    /extra\.slMax/
  );

  check(
    'content/js/playerDocExport.js',
    'doc font face spec matches player RandomFont',
    /family === 'RandomFont' \|\| family === 'Dakai'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc font accept',
    /accept\('player-doc\.font'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom accept',
    /accept\('player-doc\.zoom'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom uses overlay stack key',
    /STACK_KEY_ZOOM = 'player-doc-zoom'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc list preview closer is hideDocNow on overlay stack',
    /push\(STACK_KEY, hideDocNow\)/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom tap close blocks ghost reopen',
    /zoomIgnoreOpenUntil/
  );

  check(
    'content/js/playerDocExport.js',
    'doc openFromPlayer opens native web sheet',
    /function openFromPlayer\(track\)[\s\S]{0,600}openNativeWebSheet/
  );

  check(
    'content/player-shell/tenonrailPlayerBindExtras.js',
    'doc from share discards share then opens doc export',
    /discard\('player-share'\)[\s\S]{0,400}openDocExport/
  );

  check(
    'content/js/playerDocExport.js',
    'doc preview slot opens zoom',
    /data-doc-act', 'zoom'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom tap-skip accept',
    /reason: 'tap-skip'/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom tap closes after pinch',
    /requestCloseZoom\(\)/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom drag pans only after 8px',
    /sx \* sx \+ sy \* sy < 64/
  );

  check(
    'content/js/playerDocExport.js',
    'doc zoom pan writes scrollLeft',
    /layer\.scrollLeft \+= panLastX - x/
  );

  checkNot(
    'content/js/playerDocExport.js',
    'doc fonts do not use FontFace constructor',
    /new FontFace\(/
  );

  check(
    'api/get-doc-export.php',
    'doc export uses premium-or-staff groups',
    /listingDocExportForbidden/
  );
  check(
    'includes/tenonrail_listing_free.php',
    'doc export premium groups live in listingDocExportForbidden',
    /function listingDocExportForbidden[\s\S]*永久VIP[\s\S]*高级会员/
  );

  check(
    'api/get-doc-export.php',
    'doc export selects jianxi and shangxi separately',
    /jianxi[\s\S]*shangxi/
  );

  check(
    'api/get-doc-export.php',
    'doc export returns yp yinduiyi switch',
    /yinduiyi/
  );

  check(
    'content/js/playerDocExport.js',
    'doc pdf accept',
    /accept\('player-doc\.pdf'/
  );

  check(
    'content/js/playerDocExportVendors.js',
    'web pdf auto download',
    /a\.download = /
  );
  check(
    'content/js/playerDocExport.js',
    'web pdf auto download via vendors',
    /SdyPlayerDocVendors\.downloadBlob\(blob/
  );

  check(
    'content/js/playerDocExport.js',
    'native foot only after blob shows save and wechat',
    /isNativeApp\(\) && state\.pdfBlob[\s\S]*保存到本地[\s\S]*分享到微信/
  );

  checkNot(
    'content/js/playerDocExport.js',
    'static foot template must not include wechat buttons',
    /tenonrail-doc-export__foot">[\s\S]{0,240}分享到微信/
  );

  check(
    'content/js/playerDocExport.js',
    'dakai downloads only after the chip is picked',
    /function startDakaiDownload[\s\S]*ensureFont\('dakai'[\s\S]*function settleDocFonts\(\)[\s\S]*loadOneFont\('zhuokai'\)/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'onOpen pulls xuandong before entering wave',
    /function onOpen\(\)[\s\S]*ensureFont\('xuandong'\)[\s\S]*enqueueSwitch\(currentId, true, !already\)/
  );

  checkNot(
    'content/player-shell/fullPlayerView.js',
    'share sheet must not open system share panel',
    /navigator\.share/
  );

  check(
    'content/player-shell/tenonrailPlayerShareSheet.js',
    'wechat share button only unhides on native app',
    /wechat\.hidden = !native/
  );

  check(
    'includes/audio-access.php',
    'wechat share work remembered in session',
    /function audioAccessRememberWechatShareWork/
  );

  check(
    'includes/audio-access.php',
    'wechat share play skips login only for session work id',
    /audioAccessWechatShareWorkId[\s\S]*LOGIN_REQUIRED[\s\S]*wxShareOk/
  );

  check(
    'includes/audio-access.php',
    'non-wechat guests still require login',
    /请先登录后再播放/
  );

  checkNot(
    'content/player-shell/fullPlayerView.js',
    'web share url must not use example.com/your-project/?id=',
    /songduke\.com\/tenonrail\/\?id=/
  );

  check(
    'content/player-shell/tenonrailPlayerBindExtras.js',
    'copy link runs before closing share sheet',
    /actShare === 'copy'[\s\S]{0,200}copyShare[\s\S]{0,120}closeShare/
  );

  check(
    'content/player-shell/sleepTimer.js',
    'sleep timer create assigns SdySleepTimer.active',
    /SdySleepTimer\.active = api/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode sheet show accept when pointer-events none',
    /accept\('mode-sheet\.hit'[\s\S]*pe-none/
  );

  check(
    'content/player-shell/mode/playerModePreviewHit.js',
    'skin preview accept on missing overlay or apply fail',
    /accept\('player-skin\.preview'/
  );

  check(
    'content/player-shell/mode/chazuoPluginRunner.js',
    'leaveBackgrounds wraps setNativeGlBg so a void return cannot throw',
    /var stopGl = Promise\.resolve\(/
  );

  check(
    'content/player-shell/mode/chazuoPluginRunner.js',
    'cloud switch uses native GL only when glOn; web activates volumetric plugin',
    /if \(modeId === 'cloud'\) \{[\s\S]*if \(glOn\) \{\s*return takeNativeGlCloud/
  );

  check(
    'content/player-shell/mode/chazuoPluginRunner.js',
    'cloud switch accepts web-plugin vs native-gl',
    /accept\('cloud\.webgl'[\s\S]*web-plugin/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'store last-mode applies only when pack already on disk',
    /function applyPendingStoreIfReady[\s\S]*cardState\(pendingStoreId\) !== 'ready'/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'native enter waits until the player page is already open',
    /function enterNativeIfOpen[\s\S]*reason: 'native-skip-closed'[\s\S]*enterNativeOwner/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'mode apply derives one surface owner then leave/enter',
    /function surfaceOwner\(id\)[\s\S]*function applyMode\(id, force\)/
  );

  check(
    'content/player-shell/fullPlayerView.js',
    'mode change does not start a second native sync',
    /onModeChanged: function \(mode\) \{[\s\S]*keepWorkPlaying\('mode'\);[\s\S]*return undefined;/
  );

  check(
    'content/player-shell/mode/chazuoPluginRunner.js',
    'plugin switch fail accept',
    /accept\('mode-sheet\.plugin'/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'shell mode open activates current mode without a forced rebuild when already live',
    /enqueueSwitch\(currentId, true, !already\)/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'web player waits for mode onOpen before revealing the panel',
    /function revealWebPanel\(\)[\s\S]*modeRegistry\.onOpen\(\)/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode sheet accept only when list is short or missing',
    /missing\.length[\s\S]*?mode-sheet\.list|mode-sheet\.list[\s\S]*?missing/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'style thumbs bind durable cache with stable key',
    /getObjectUrl\(url, \{ stableKey: key \}\)/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'thumb durable miss is accept failure',
    /accept\('player-skin\.thumb'/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'native takeover does not unhide web player sheet',
    /function revealWebPanel\(\) \{\s*if \(!\(typeof ctx\.getIsOpen === 'function' && ctx\.getIsOpen\(\)\) \|\| nativeTakeover \|\| isNativeSurfaceNow\(\)\) return;/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'full player open settle writes overlay and panel hidden',
    /accept\('full-player\.open'/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'full player open extra writes openMs settled sheetOut',
    /openMs:[\s\S]*settled:[\s\S]*sheetOut:/
  );

  check(
    'content/player-shell/miniPlayerBar.js',
    'mini bar hit probe covers dead zone and overlay',
    /acceptMini\('mini-bar\.hit'/
  );

  check(
    'content/player-shell/miniHitDiag.js',
    'mini bar hit diag writes settled sheetOut overlayOn via click',
    /via: 'click'[\s\S]*settled:[\s\S]*sheetOut:[\s\S]*overlayOn:/
  );

  check(
    'content/player-shell/miniPlayerBar.js',
    'mini bar expand click marks pending then calls onExpand',
    /__tenonrailMiniExpandPending[\s\S]*onExpand\(\)/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'full player open settle writes mini-bar.expand when pending blank',
    /pendingMini && !overlayOn && panel\.hidden[\s\S]*mini-bar\.expand/
  );

  check(
    'content/player-shell/mode/immersiveModeBase.js',
    'cloud fog always pushes native gl with cover or vivid',
    /setNativeGlBg\(true, 'cloud', fogHex\)/
  );

  check(
    'content/player-shell/mode/immersiveModeBase.js',
    'web cloud page uses vivid not deepenForDivine',
    /var base = vivid;/
  );

  checkNot(
    'content/player-shell/mode/immersiveModeBase.js',
    'web cloud must not darken page by deepenForDivine',
    /deepenForDivine/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog locks grain+facet combo without test bar',
    /const FOG_COMBO = 6[\s\S]*this\.preset = FOG_COMBO/
  );

  checkNot(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog must not mount test preset buttons',
    /tenonrail-web-fog-presets|pickFogPreset|mountPresetButtons/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'zhuyin skips title and author meta cues like 乙项目',
    /function leadingLyricMetaCount[\s\S]*buildZhuyinPerLine/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'open/mode/close keep playing if wanted',
    /keepWorkPlaying\('open'\)[\s\S]*keepWorkPlaying\('close'\)|keepWorkPlaying\('close'\)[\s\S]*keepWorkPlaying\('open'\)/
  );
  check(
    'content/player-shell/fullPlayerView.js',
    'mode keep playing if wanted',
    /keepWorkPlaying\('mode'\)/
  );

  check(
    'content/player-shell/tenonrailPlayerKeepPlay.js',
    'keep-play accept if wanted play halted',
    /accept\('player-keep\.play'/
  );

  check(
    'content/player-shell/tenonrailPlayerKeepPlay.js',
    'mode keep-play extra names want / usingNative / bgOn',
    /player-keep\.play'[\s\S]*usingNative[\s\S]*bgOn/
  );

  check(
    'content/player-shell/mode/chazuoPluginRunner.js',
    'leftover bg audio readable after immersive switch',
    /getLeftoverBgAudio:\s*function/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'leave native owner only closes overlay, does not pause engine',
    /function leaveNativeOwner\(\) \{\s*var app = global.TenonRailNativeApp;\s*if \(app && typeof app.leaveNativeSurface === 'function'\) \{\s*return Promise.resolve\(app.leaveNativeSurface\(\)\);\s*\}\s*return Promise.resolve\(\);\s*\}/
  );

  checkNot(
    'content/player-shell/playerCore.js',
    'foreground must not pause from isPlaying',
    /hasOutput \? !!st\.isPlaying/
  );

  check(
    'content/player-shell/tenonrailPlayStartAccept.js',
    'first play accept records auth prep wait play ms',
    /player-start\.load[\s\S]*authMs[\s\S]*waitMs/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'onOpen must not force-rebuild an already-active mode',
    /function onOpen\(\)[\s\S]*enqueueSwitch\(currentId, true, !already\)/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'native takeover does not slide a colored web sheet',
    /prepareNativePlayerOpen\(\)[\s\S]*!nativeTakeover[\s\S]*is-expanded/
  );

  check(
    'content/css/player-modes.css',
    'minimal mode has cream thumbnail',
    /full-player-mode-option--minimal/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode sheet splits classic and immersive cats',
    /id: 'classic'[\s\S]*ids: \['color', 'image', 'minimal'\][\s\S]*id: 'immersive'/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'mode sheet cats share one page and tabs only scroll',
    /function scrollToCat[\s\S]*data-mode-block/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'minimal mode is a named shell',
    /SHEET_ORDER = \['color', 'minimal', 'image', 'cloud'/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'scenic bg rolls per track not one global url',
    /SCENIC_BY_TRACK[\s\S]*trackScenicKey[\s\S]*map\[tid\]/
  );

  checkNot(
    'content/player-shell/mode/playerModeRegistry.js',
    'scenic bg must not reuse one localStorage url for all tracks',
    /sdy_scenic_bg_url_v1/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'web sheet hides minimal; App keeps it',
    /function isSheetHidden[\s\S]*id === 'minimal' && !isNativePlayerApp\(\)/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'web stored or picked minimal falls back to color',
    /reason: 'web-hide-minimal'/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'web mode list accepts if minimal still shown',
    /reason: 'web-listed-minimal'/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover extract sets cors before paint',
    /img\.crossOrigin = 'anonymous'/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'native close waits for sheet before web settle',
    /reason: 'sheet-timeout'/
  );

  check(
    'content/player-shell/fullPlayerView.js',
    'full player exposes pinyin for native cloud',
    /setPinyin: function/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover extract uses proxy hex before canvas',
    /function fetchProxyHex/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'decodeHtmlEntities works without document',
    /createElement === 'function'/
  );

  check(
    'content/player-shell/fullPlayerView.js',
    'full player exposes view toggle block',
    /viewToggleBlock: function/
  );

  check(
    'content/player-shell/fullPlayerView.js',
    'full player exposes lyric layout for native chrome',
    /getLyricLayout/
  );

  checkNot(
    'content/player-shell/mode/playerModeRegistry.js',
    'cover color must not paint body behind sliding player',
    /els\.body\.style\.backgroundColor = color/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'player open defers sheet-settled until expand ms',
    /setSettleSheetTimer\(global\.setTimeout\(function \(\) \{[\s\S]*setSheetSettled\(true\)[\s\S]*expandMs/
  );

  checkNot(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'player open must not mark sheet settled when adding open class',
    /classList\.add\(openClass\);\s*\}\s*setSheetSettled\(true\)/
  );

  check(
    'content/player-shell/tenonrailPlayerKeepPlay.js',
    'player sheet open/close accept if body still painted',
    /accept\('player-sheet\.' \+ phase/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'player sheet home-lift probe on open and settled',
    /acceptHomeLiftProbe\('open'\)[\s\S]*acceptHomeLiftProbe\('settled'\)/
  );

  check(
    'content/player-shell/tenonrailPlayerKeepPlay.js',
    'player sheet home-lift accept hook',
    /accept\('player-sheet\.home-lift'/
  );

  check(
    'content/player-shell/tenonrailPlayerOpenClose.js',
    'native close defers chrome so home topbar stays during slide',
    /closeNativePlayerUi\(\{ deferChrome: true \}\)/
  );

  check(
    'content/player-shell/fullPlayerView.js',
    'lyric layout land is true landscape only',
    /if \(mods\.viewport\.isLandscapeViewport\(\)\) \{\s*return 'land';/s
  );

  check(
    'content/player-shell/mode/immersiveChrome.js',
    'app fake landscape does not rotate body',
    /function setPanelLandscape/
  );

  check(
    'content/player-shell/mode/immersiveModeBase.js',
    'cloud base pushes native fog color',
    /setNativeGlBg\(true, 'cloud', fogHex\)/
  );

  check(
    'content/css/player-modes.css',
    'native GL re-shows player shell',
    /#panel-player \.full-player-shell \{\s*visibility: visible;/
  );

  check(
    'content/css/player-modes.css',
    'cloud divine green only while full player is open',
    /body\.tenonrail-mode-cloud\.tenonrail-full-player-open \.panel-player \.full-player/
  );

  checkNot(
    'content/css/player-modes.css',
    'cloud divine green must not paint mini-bar close',
    /body\.tenonrail-mode-cloud \.panel-player \.full-player,/
  );

  check(
    'content/css/player-modes.css',
    'native overlay hides web shell over GL',
    /html\.tenonrail-native-player-ui\.tenonrail-native-gl-bg body\.tenonrail-full-player-open #panel-player \.full-player-shell/
  );

  checkNot(
    'content/css/player-modes.css',
    'native GL does not hide main via app children',
    /#app > \*:not\(#panel-player\)/
  );

  check(
    'content/player-shell/mode/immersiveModeBase.js',
    'cloud base skips fill when native GL is on',
    /classList.contains\('tenonrail-native-gl-bg'\)/
  );

  check(
    'content/player-shell/mode/chazuoPluginRunner.js',
    'cloud mode prefers native GL',
    /setNativeGlBg\(true, 'cloud'\)/
  );

  check(
    'content/player-shell/mode/chazuoPluginRunner.js',
    'native GL cloud deactivates leftover background plugins',
    /function takeNativeGlCloud[\s\S]*deactivateBackgroundPlugins\(pm\)[\s\S]*if \(glOn\) \{\s*return takeNativeGlCloud/
  );

  check(
    'content/player-shell/mode/chazuoPluginRunner.js',
    'native cloud leftover pond audio accept',
    /accept\('native-mode\.audio'/
  );

  check(
    'content/player-shell/mode/chazuoPluginRunner.js',
    'leave backgrounds stops native GL',
    /setNativeGlBg\(false, 'off'\)/
  );

  check(
    'content/css/player-modes.css',
    'native GL punches transparent host',
    /html\.tenonrail-native-gl-bg/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog uses independent-page surge band at 0.4 buffer',
    /uv\.x \* ar[\s\S]*?-time \* 0\.58[\s\S]*?folds = 3\.10[\s\S]*?\(mid - 0\.5\) \* 0\.40 \+ \(fine - 0\.5\) \* 0\.42 \+ \(finer - 0\.5\) \* 0\.22[\s\S]*?mix\(lo, hi, wisp\)[\s\S]*?fogCol = mix\(sh, hi, nFull\)[\s\S]*?mix\(lo, fogCol, wisp\)/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog hash matches Huawei-safe APK hash',
    /fract\(p \* vec2\(0\.1031, 0\.1030\)\)/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog skips canvas when native GL is on',
    /tenonrail-native-gl-bg/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog accept probe on shader/draw fail',
    /TenonRailCrashLog\.accept\('cloud\.webgl'/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog preset 4 uses 0.5 buffer scale',
    /RENDER_SCALE_LO = 0\.4[\s\S]*?RENDER_SCALE_HI = 0\.5[\s\S]*?scale: 0\.5[\s\S]*?renderScaleForPreset[\s\S]*?resizeCanvasBuffer/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog 60fps cap and preset-linked buffer',
    /RENDER_SCALE_LO = 0\.4[\s\S]*?MIN_FRAME_MS = 16[\s\S]*?shaderTime \+= dt \* TIME_PER_SEC/
  );

  check(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog preset buttons dock in long-lyrics bottom band',
    /getElementById\('panel-player'\)[\s\S]*?className = 'tenonrail-fog-preset-btn'[\s\S]*?appendChild\(wrap\)[\s\S]*?isLongLyricsMode[\s\S]*?syncPresetBarVisibility/
  );

  check(
    'content/css/player-modes.css',
    'fog preset active uses cover color, seek thumb stays white',
    /tenonrail-fog-preset-btn\.is-active[\s\S]*?var\(--dominant-color[\s\S]*?\.full-seek-bar::-webkit-slider-thumb[\s\S]*?background: #fff/
  );

  checkNot(
    'content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js',
    'web fog preset UI must not use detail slider',
    /tenonrail-fog-detail-range|uDetail|readDetail|writeDetail/
  );

  check(
    'content/player-shell/mode/immersiveModeBase.js',
    'cloud paint pushes cover hex into native GL',
    /setNativeGlBg\(true, 'cloud', fogHex\)/
  );

  check(
    'content/js/playerDocExport.js',
    'doc export is premium-or-staff group',
    /DOC_GROUPS = \['站长', '管理员', '编辑', '永久VIP', '高级会员'\]/
  );

  check(
    'content/player-shell/followRead.js',
    'follow-read pauses previous cue duration then plays',
    /pausePrev[\s\S]*row\.end[\s\S]*core\.pause\(\)[\s\S]*drainOrResume/
  );

  check(
    'content/player-shell/tenonrailPlayerFollowProbe.js',
    'follow-read ask overlay probe',
    /accept\('follow-read\.ask'/
  );

  check(
    'content/js/tenonrailFollowPlayProbe.js',
    'follow-read play source probe',
    /accept\('follow-read\.play'/
  );

  check(
    'content/js/tenonrailRepairDanRound.js',
    'follow-read fab has probe',
    /accept\('follow-read\.fab'/
  );

  check(
    'content/player-shell/followReadWebMic.js',
    'web follow-read uses getUserMedia',
    /getUserMedia[\s\S]*webkitGetUserMedia[\s\S]*visibilitychange/
  );

  check(
    'content/player-shell/tenonrailPlayerFollowRearm.js',
    'follow-read arm seek 0 probe',
    /acceptFollowRec\('arm'/
  );

  check(
    'content/player-shell/tenonrailPlayerFollowMode.js',
    'follow-read off releases native sheet',
    /scheduleReleaseNativePlayerSheet[\s\S]{0,280}accept\('follow-read\.off'/
  );

  check(
    'content/player-shell/fullPlayerView.js',
    'follow-read exit button calls follow mode exit',
    /function exitFollowRead[\s\S]{0,280}SdyPlayerFollowMode\.exit/
  );

  check(
    'content/player-shell/tenonrailPlayerFollowChrome.js',
    'follow-read nav lock probe',
    /accept\('follow-read\.nav'/
  );

  check(
    'content/player-shell/followRead.js',
    'follow-read skipped cues enqueue',
    /enqueueRange[\s\S]{0,1200}accept\('follow-read\.cue'/
  );

  check(
    'content/player-shell/tenonrailPlayerMyRead.js',
    'follow-read unlock main play when myRead stops',
    /accept\('follow-read\.lock'/
  );

  check(
    'content/player-shell/tenonrailPlayerMainPlay.js',
    'follow-read main play switches to work',
    /accept\('follow-read\.work-play'/
  );

  check(
    'content/player-shell/tenonrailPlayerSource.js',
    'follow-read restore work time',
    /_workTime/
  );

  check(
    'content/player-shell/tenonrailPlayerMainPlay.js',
    'follow-read main play rec glyph',
    /accept\('follow-read\.glyph'/
  );

  check(
    'content/player-shell/tenonrailPlayerFollowChrome.js',
    'follow-read wait-play hint before fan',
    /请点击播放，开始跟读[\s\S]{0,400}范读中/
  );

  check(
    'content/player-shell/tenonrailPlayerFollowSaveSheet.js',
    'follow-read close page asks save',
    /accept\('follow-read\.close-save'/
  );

  check(
    'content/player-shell/playerCore.js',
    'follow-read holds ended so queue does not skip last rec',
    /setHoldEnded[\s\S]*_onTrackEnded[\s\S]*_holdEnded/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'lyric view toggle skips full render when only length changes',
    /shortLyrics === nextShort/
  );

  check(
    'content/player-shell/lyricsPinyinApply.js',
    'pinyin toggle swaps line html not the whole list',
    /host\.textContent/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'classic yin computes first screen before sheet paint',
    /runLyricHeavy\(track, gen, first \? 'first' : 'rest', false\)/
  );

  check(
    'content/js/nativePlayerTrack.js',
    'non-classic modes have no translation chrome',
    /function trackHasTrans[\s\S]*if \(!env\.isClassicShellMode\(\)\) \{\s*return false;/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'lyrics first paint only fills the visible window',
    /function lyricVisWindow[\s\S]*paintOneLine[\s\S]*schedulePaintFill/
  );

  check(
    'content/js/divineModeEarlyInit/divineModeStyles.js',
    'divine lyrics keep Noto/Harmony fallback after RandomFont',
    /RandomFont', '江西拙楷', "Noto Sans SC"/
  );

  check(
    'content/js/divineModeEarlyInit/mixins/char-wrapping.js',
    'createCharSpan falls back when RandomFont lacks the glyph',
    /tenonrail-glyph-sys[\s\S]*lyric-font\.glyph[\s\S]*web-tot/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'web lyric time index keeps the latest overlapping cue',
    /if \(time >= s\.start && time <= s\.end\) found = i/
  );

  check(
    'content/player-shell/lyricsPanel.js',
    'lyric-seek.line accept on next/prev sentence',
    /accept\('lyric-seek\.line'/
  );

  checkNot(
    'content/player-shell/miniPlayerBar.js',
    'queue hide must not force-release native web sheets',
    /scheduleReleaseNativePlayerSheet\(true\)/
  );

  check(
    'content/player-shell/miniPlayerBar.js',
    'idle queue hide does not schedule a native sheet release',
    /var alreadyAway = !queueOpen && !queueClosing && queueSheet\.hidden/
  );

  check(
    'content/player-shell/fullPlayerView.js',
    'full player exports openPlaylist for native queue',
    /openPlaylist: openPlaylist/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover proxy keeps songduke apiBase on native',
    /cfg.apiBase \|\| 'https:\/\/example.com\/tenonrail'/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'cover proxy never uses capacitor localhost',
    /localhost\|127\\\.0\\\.0\\\.1\|capacitor/
  );

  check(
    'content/player-shell/fullPlayerView.js',
    'playlist hides instantly without release when opening share',
    /function hidePlaylistNow/
  );

  check(
    'content/player-shell/mode/coverColorExtractor.js',
    'extracted hex remembers the cover URL',
    /lastNaturalHexUrl/
  );

  check(
    'content/player-shell/nativePlaylistSeek.js',
    'load cut tries seek before pause; miss still pauses then load',
    /trySeekHit[\s\S]*finishSeekHit[\s\S]*pause\(\)[\s\S]*core\.load\(track, opts\)/
  );

  check(
    'content/player-shell/tenonrailPlayerSearchDrop.js',
    'player search uses works-only and pauses before playQueue',
    /works_only=1&title_only=1[\s\S]*core\.pause\(\)[\s\S]*from: 'search'/
  );

  check(
    'content/player-shell/tenonrailPlayerPlaylistSheet.js',
    'player playlist opens on history',
    /function open\(ctx\)[\s\S]*miniBar\.openQueue/
  );

  check(
    'content/player-shell/tenonrailPlayerPlaylistSheet.js',
    'play-all opens playlist on list tab',
    /function open\(ctx\)[\s\S]*miniBar\.openQueue/
  );

  check(
    'content/player-shell/miniPlayerBar.js',
    'play-all mini queue highlights list tab',
    /__TENONRAIL_TINGDAN_FOCUS && types\.indexOf\('tingdan'\) !== -1[\s\S]*return 'tingdan'/
  );

  check(
    'content/player-shell/mode/playerModeRegistry.js',
    'store setMode uses ensureWebTheme when canWebRemote',
    /canWebRemote\(id\)[\s\S]*ensureWebTheme/
  );

  check(
    'content/player-shell/mode/playerModeSheet.js',
    'web remote skins skip themeNeedsDownload',
    /canWebRemote\(id\)[\s\S]*return false/
  );

  check(
    'api/lyric-split.php',
    'lyric split GET uses yp hash',
    /sdy_lyric_split_hash_from_row/
  );
  check(
    'includes/sdy_lyric_split.php',
    'lyric split table keyed by work_id and hash',
    /PRIMARY KEY \(work_id, content_hash\)/
  );
  check(
    'content/player-shell/lyricsPanel.js',
    'lyrics panel prefetches cloud split',
    /function prefetchSplit/
  );
  check(
    'content/player-shell/tenonrailMiniSyncTrack.js',
    'mini bar prefetches split',
    /prefetchSplit\(track, 'click'\)/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/player-web-debt', run };
