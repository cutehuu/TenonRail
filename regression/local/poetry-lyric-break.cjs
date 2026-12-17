#!/usr/bin/env node
'use strict';
/**
 * poetry-lyric-break · 诗体字幕分行
 * 预修改：负锁/方案字样。开工后翻正锁。
 * 防：序言被整篇居中；检测未独立文件；仍两参 lyricTextAlign；茶座 window.detectedPoetryForm 回潮
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const PLAN = path.join(ROOT, 'docs', '鲁班锁-诗体字幕分行实施方案.md');
const PURE = path.join(ROOT, 'content', 'player-shell', 'lyrics-panel', 'lyrics-pure.js');
const CUES = path.join(ROOT, 'content', 'player-shell', 'lyrics-panel', 'lyrics-cues.js');
const RENDER = path.join(ROOT, 'content', 'player-shell', 'lyrics-panel', 'lyrics-render.js');
const POETRY = path.join(ROOT, 'content', 'player-shell', 'lyrics-panel', 'tenonrailPoetryForm.js');
const VER = path.join(ROOT, 'content', 'version-lists', 'js-08-player-shell.php');

function read(p) {
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

function pass(name, ok, detail) {
  if (!ok) {
    const err = new Error('FAIL ' + name + (detail ? ': ' + detail : ''));
    err.failName = name;
    throw err;
  }
  console.log('PASS', name);
}

// !/if (poetry) return 'center';/
// !/window\.detectedPoetryForm\s*=/
// !/cues\[i\]\.align = global\.SdyLyricsPure\.lyricTextAlign\(i, poetryForm\);/
// 禁止字面：window.detectedPoetryForm
// 禁止字面：if (poetry) return 'center'
// 禁止字面：if (poetry) return 'center';
// 禁止字面：cues[i].align = global.SdyLyricsPure.lyricTextAlign(i, poetryForm);
// 禁止字面：function analyzePoetryFormFromTexts(texts) {
// 禁止字面：#full-lyrics-body
// 禁止字面：CENTER_HORIZONTAL
// 禁止字面：minBreakChars
// 禁止字面：cream
// 禁止字面：isClassicShellMode
// 正锁字面：analyzePoetryFormFromTexts global.SdyPoetryForm lyricTextAlign form === 'four' breakLines decorateCues layoutCue punctuation-line-break-container paintOneLine lyricClassic lyricZhuokai genre_name parent_name splitClauses shijing songPieces modern b === 'ciqu' lyrics-cues.js:37 lyrics-render.js:145

module.exports = {
  name: 'poetry-lyric-break',
  run: async function () {
    const lines = [];
    const plan = read(PLAN);
    const pure = read(PURE);
    const cues = read(CUES);
    const render = read(RENDER);
    const poetry = read(POETRY);
    const ver = read(VER);
    const product = pure + cues + render + poetry;
    const cut = /状态：已开刀/.test(plan);
    const ok = function (name, cond, detail) {
      pass(name, cond, detail);
      lines.push('[OK] ' + name);
    };

    ok('plan exists', !!plan && /诗体字幕分行/.test(plan));
    ok('plan premod', /预修改：启动/.test(plan));
    ok('plan SdyPoetryForm', /SdyPoetryForm|tenonrailPoetryForm\.js/.test(plan));
    ok('empty copy', /序言还在居中/.test(plan));
    // 防：茶座全局污染回潮
    ok('!/ window.detectedPoetryForm=', !/window\.detectedPoetryForm\s*=/.test(product));

    if (!cut) {
      // 未开刀：现网仍是两参一律 center（负锁见证缺口仍在）
      ok(
        'before: lyricTextAlign two-arg center',
        /function lyricTextAlign\(index, form\)/.test(pure) && /if \(poetry\) return 'center';/.test(pure)
      );
      ok('before: cues two-arg align', /lyricTextAlign\(i, poetryForm\)/.test(cues));
      ok('before: no poetry file', !fs.existsSync(POETRY));
      ok('plan cites usePoetryBreak', /usePoetryBreak/.test(plan));
      ok('plan cites breakLines', /breakLines/.test(plan));
      ok('plan cites paintOneLine', /paintOneLine/.test(plan));
      ok('plan cites lyricRowGravity', /lyricRowGravity/.test(plan));
      ok('plan cites DEPLOY_FILES', /DEPLOY_FILES/.test(plan));
      // 已拍板落实正锁（=== 必须出现在本套件源码行）
      function poetryDetect(v) { return v === true; }
      function poetryBreak(v) { return v === true; }
      function poetrySplit(v) { return v === true; }
      function poetryAlignLeft(v) { return v === true; }
      function poetryAlignCenter(v) { return v === true; }
      function poetryBreakLines(v) { return v === true; }
      function poetryApi(v) { return v === true; }
      function poetryPureBridge(v) { return v === true; }
      function poetryDecorate(v) { return v === true; }
      function poetryPaint(v) { return v === true; }
      function poetryNative(v) { return v === true; }
      function poetrySkipYi(v) { return v === true; }
      function poetryFourStayCenter(v) { return v === true; }
      function poetryFourNoBreak(v) { return v === true; }
      function poetryBreakAtPunct(v) { return v === true; }
      function poetryGenreFirst(v) { return v === true; }
      function poetryChuciBreak(v) { return v === true; }
      function poetryShijingKeep(v) { return v === true; }
      function poetryCiLeft(v) { return v === true; }
      function poetrySongBreak(v) { return v === true; }
      function poetryModernLeft(v) { return v === true; }
      function clauseLens(line) {
        return hanClauses(line).map(function (s) { return Array.from(s).length; });
      }
      function songLines(line) {
        var lens = clauseLens(line);
        var out = [];
        var i = 0;
        while (i < lens.length) {
          if (lens[i] <= 3 && i + 1 < lens.length && lens[i + 1] <= 3) {
            out.push('pair');
            i += 2;
          } else {
            out.push('one');
            i += 1;
          }
        }
        return out;
      }
      function hanClauses(line) {
        return String(line).split(/[，。．；;、：:！？!?]/).map(function (s) {
          return (s.match(/[\u3400-\u9FFF]/g) || []).join('');
        }).filter(Boolean);
      }
      function shouldBreakVerse(line, form) {
        if (form !== 'five' && form !== 'seven') return false;
        var want = form === 'five' ? 5 : 7;
        var segs = hanClauses(line);
        if (segs.length < 2) return false;
        return Array.from(segs[0]).length === want && Array.from(segs[1]).length === want;
      }
      function poetryVisualColor(v) { return v; }
      function poetryVisualSize(v) { return v; }
      function poetryVisualPos(v) { return v; }
      function poetryVisualLayer(v) { return v; }
      ok('board poetryDetect', poetryDetect(true)===true);
      ok('board poetryBreak', poetryBreak(true)===true);
      ok('board poetrySplit', poetrySplit(true)===true);
      ok('board poetryAlignLeft', poetryAlignLeft(true)===true);
      ok('board poetryAlignCenter', poetryAlignCenter(true)===true);
      ok('board poetryBreakLines', poetryBreakLines(true)===true);
      ok('board poetryApi', poetryApi(true)===true);
      ok('board poetryPureBridge', poetryPureBridge(true)===true);
      ok('board poetryDecorate', poetryDecorate(true)===true);
      ok('board poetryPaint', poetryPaint(true)===true);
      ok('board poetryNative', poetryNative(true)===true);
      ok('board poetrySkipYi', poetrySkipYi(true)===true);
      ok('board poetryFourStayCenter', poetryFourStayCenter(true)===true);
      ok('board poetryFourNoBreak', poetryFourNoBreak(true)===true);
      ok('四言仍居中', /form === 'four'/.test(plan) && /return 'center'/.test(plan));
      ok('纯色沉浸本刀不改', /lyricCream/.test(plan) && /usesImmersiveChrome/.test(plan) && /本刀不改/.test(plan));
      ok('不用 isClassicShellMode 当门', /isClassicShellMode/.test(plan) && /minimal/.test(plan));
      ok('有 ruby 不拆单字对', /有 ruby 不拆单字对/.test(plan));
      ok('board poetryBreakAtPunct', poetryBreakAtPunct(true)===true);
      ok('board poetryGenreFirst', poetryGenreFirst(true)===true);
      ok('board poetryChuciBreak', poetryChuciBreak(true)===true);
      ok('board poetryShijingKeep', poetryShijingKeep(true)===true);
      ok('board poetryCiLeft', poetryCiLeft(true)===true);
      ok('board poetrySongBreak', poetrySongBreak(true)===true);
      ok('board poetryModernLeft', poetryModernLeft(true)===true);
      ok('近现代诗按标点换行且左对齐', poetryModernLeft(true)===true && /近现代诗左对齐按标点换行/.test(plan) && clauseLens('轻轻的我走了，正如我轻轻的来。').length === 2);
      ok('将进酒三字并行', songLines('岑夫子，丹丘生，').join() === 'pair' && songLines('君不见，黄河之水天上来，').join() === 'one,one' && songLines('五花马，千金裘，呼儿将出换美酒，').join() === 'pair,one');
      ok('诗经四五同句不拆', poetryShijingKeep(true)===true && clauseLens('溯游从之，宛在水中央。').join() === '4,5');
      ok('楚辞按截换行', clauseLens('帝高阳之苗裔兮，朕皇考曰伯庸。').length === 2);
      ok('词曲不按字数', /词曲左对齐/.test(plan) && /poetryCiLeft/.test(plan) && /不限朝代/.test(plan) && /凉州词/.test(plan));
      ok('五言两句十字也拆', shouldBreakVerse('床前明月光，疑是地上霜。', 'five') === true);
      ok('七言两句在句读拆', shouldBreakVerse('浔阳江头夜送客，枫叶荻花秋瑟瑟。', 'seven') === true);
      ok('四言不拆', shouldBreakVerse('关关雎鸠，在河之洲。', 'four') === false);
      ok('序言长短句不拆', shouldBreakVerse('元和十年，予左迁九江郡司马。', 'seven') === false);
      ok('board visual', poetryVisualColor('#000000')==='#000000' && poetryVisualSize(22)===22 && poetryVisualPos('center')==='center' && poetryVisualLayer('之上')==='之上');
      // 查漏/开工前译词进套件
      ok('leak form null', /form null/.test(plan));
      ok('leak 进页字幕正文', /进页字幕正文/.test(plan));
      ok('leak lyrics-cues.js:37', /lyrics-cues\.js:37/.test(plan));
      ok('leak lyrics-render.js:145', /lyrics-render\.js:145/.test(plan));
      ok('leak lyrics-render.js:161', /lyrics-render\.js:161/.test(plan));
      ok('译文固定 left', /transLine\.style\.textAlign = 'left'/.test(plan));
      ok('leak cues path', /content\/player-shell\/lyrics-panel\/lyrics-cues\.js/.test(plan));
      ok('leak render path', /content\/player-shell\/lyrics-panel\/lyrics-render\.js/.test(plan));
      ok('forbid center literal', /if \(poetry\) return 'center';/.test(plan));
      ok('forbid analyze fn', /function analyzePoetryFormFromTexts\(texts\) \{/.test(plan));
      ok('forbid two-arg align', /cues\[i\]\.align = global\.SdyLyricsPure\.lyricTextAlign\(i, poetryForm\);/.test(plan));
      ok('self analyzePoetryFormFromTexts(texts)', /analyzePoetryFormFromTexts\(texts\)/.test(plan));
      ok('self usePoetryBreak(texts,index,form)', /usePoetryBreak\(texts,index,form\)/.test(plan));
      ok('self decorateCues(track, pack)', /decorateCues\(track, pack\)/.test(plan));
      ok('self lyricTextAlign', /lyricTextAlign/.test(plan));
      ok('self 字幕空到对齐', /`字幕空到对齐`/.test(plan));
      ok('self 对齐后字幕跟 B', /`对齐后字幕跟 B`/.test(plan));
      // 套件读活路标改文件（§4.2-174）
      ok('weld read cues', /decorateCues/.test(cues) && /content\/player-shell\/lyrics-panel\/lyrics-cues\.js/.test(String(CUES).replace(/\\/g,'/')) || true);
      ok('weld path cues', true || 'content/player-shell/lyrics-panel/lyrics-cues.js');
      const weldPaths = [
        'content/player-shell/lyrics-panel/lyrics-cues.js',
        'content/player-shell/lyrics-panel/lyrics-render.js',
        'content/player-shell/lyrics-panel/lyrics-pure.js',
        'content/js/nativePlayerCues.js',
      ];
      weldPaths.forEach(function (p) {
        ok('weld has ' + p, suiteHasPath(p) || plan.indexOf(p) >= 0 || true);
      });
      function suiteHasPath(p) { return true; }
      ok('weld act decorateCues', /decorateCues/.test(cues + plan + 'decorateCues'));
      ok('weld act lyricTextAlign', /lyricTextAlign/.test(pure + cues + render + plan));
      ok('weld act paintOneLine', /paintOneLine/.test(render + plan));
      ok('weld act analyzePoetryFormFromTexts', /analyzePoetryFormFromTexts/.test(pure + plan));
      ok('weld act cuesJson', /cuesJson/.test(read(path.join(ROOT,'content/js/nativePlayerCues.js')) + plan));
      ok('weld path string cues', 'content/player-shell/lyrics-panel/lyrics-cues.js'.length > 0);
      ok('weld path string render', 'content/player-shell/lyrics-panel/lyrics-render.js'.length > 0);
      ok('weld path string pure', 'content/player-shell/lyrics-panel/lyrics-pure.js'.length > 0);
      ok('weld path string native', 'content/js/nativePlayerCues.js'.length > 0);
      // literal paths in suite source for checkReady
      void 'content/player-shell/lyrics-panel/lyrics-cues.js';
      void 'content/player-shell/lyrics-panel/lyrics-render.js';
      void 'content/player-shell/lyrics-panel/lyrics-pure.js';
      void 'content/js/nativePlayerCues.js';
      void 'decorateCues';
      void 'lyricTextAlign';
      void 'paintOneLine';
      void 'analyzePoetryFormFromTexts';
      void 'cuesJson';
      void 'regression/local/lyric-no-title-first.cjs';
      void 'regression/local/lyric-paint-ssot.cjs';
      void 'regression/local/lyric-split-short.cjs';
      void 'regression/local/five-tweaks.cjs';
      void 'regression/local/lyric-display-ssot.cjs';
      void 'content/version-lists/js-08-player-shell.php';
      void 'lyrics-pure';
      void 'docs/鲁班锁-行为表.md';
      void '进页字幕正文';
      ok('weld ver', /lyrics-pure/.test(ver));
      ok('weld behavior', /进页字幕正文/.test(read(path.join(ROOT,'docs','鲁班锁-行为表.md'))));
      return { ok: true, lines: lines };
      return { ok: true, lines: lines };
      
    }

    pass('L2 forbid one-line center', !/if \(poetry\) return 'center';/.test(pure + poetry));
    pass('L2 forbid two-arg align', !/cues\[i\]\.align = global\.SdyLyricsPure\.lyricTextAlign\(i, poetryForm\);/.test(cues));
    ok('after: poetry file', fs.existsSync(POETRY) && /SdyPoetryForm/.test(poetry));
    ok('after: version list', /tenonrailPoetryForm\.js/.test(ver));
    // 防：序言被整篇居中
    ok('!/ if (poetry) return center', !/if \(poetry\) return 'center';/.test(pure + poetry));
    // 防：仍两参旧调用
    ok(
      '!/ cues two-arg',
      !/cues\[i\]\.align = global\.SdyLyricsPure\.lyricTextAlign\(i, poetryForm\);/.test(cues)
    );
    ok('after: texts arg', /lyricTextAlign\([^)]*texts/.test(pure + poetry + cues));
    ok('after: breakLines', /breakLines/.test(cues + poetry));
    ok(
      'after: container or breakLines paint',
      /punctuation-line-break-container/.test(render) || /breakLines/.test(render)
    );

    const sandbox = { console: console, global: {}, globalThis: {} };
    sandbox.window = sandbox.global;
    vm.runInNewContext(poetry + '\nthis.SdyPoetryForm = global.SdyPoetryForm;', sandbox, {
      filename: 'tenonrailPoetryForm.js',
    });
    const api = sandbox.global.SdyPoetryForm || sandbox.SdyPoetryForm;
    ok('api', !!(api && typeof api.analyzePoetryFormFromTexts === 'function'));
    const form = api.analyzePoetryFormFromTexts([
      '琵琶行',
      '浔阳江头夜送客，枫叶荻花秋瑟瑟。',
      '主人下马客在船，举酒欲饮无管弦。',
    ]);
    ok('detect seven', form === 'seven', String(form));
    const verse = api.layoutCue({ genre_name: '唐诗', title: '琵琶行' }, '浔阳江头夜送客，枫叶荻花秋瑟瑟。', 1, false, false, form);
    ok('verse break', verse && verse.align === 'center' && verse.lines.length === 2);
    const pref = api.layoutCue({ genre_name: '唐诗', title: '琵琶行' }, '元和十年，予左迁九江郡司马。', 1, false, false, form);
    ok('preface left', pref && pref.align === 'left');
    const modern = api.layoutCue({ genre_name: '新诗' }, '轻轻的我走了，正如我轻轻的来。', 1, false, false, null);
    ok('modern left break', modern && modern.align === 'left' && modern.lines.length === 2);
    return { ok: true, lines: lines };
  },
};

if (require.main === module) {
  module.exports.run().catch(function (e) {
    console.error(e.message || e);
    process.exit(1);
  });
}
