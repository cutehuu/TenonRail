#!/usr/bin/env node
'use strict';
/**
 * poetry-lyric-break · 诗体字幕分行
 * 核对接管项目中的实际播放器、版本清单与换行行为。
 * 防：序言被整篇居中；检测未独立文件；仍两参 lyricTextAlign；乙项目 window.detectedPoetryForm 回潮
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function readProduct() {
  const ROOT = require('../lib/product-root.cjs')(path.join(__dirname, '..', '..'));
  const dir = path.join(ROOT, 'content', 'player-shell', 'lyrics-panel');
  const files = ['lyrics-pure.js','lyrics-cues.js','lyrics-render.js','tenonrailPoetryForm.js'].map(name=>path.join(dir,name));
  files.push(path.join(ROOT, 'content', 'version-lists', 'js-08-player-shell.php'));
  return files.map(file => {
    const source = fs.readFileSync(file, 'utf8');
    if (!source.trim()) throw Error('空产品文件 ' + path.basename(file));
    return source;
  });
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
    const [pure,cues,render,poetry,ver] = readProduct();
    const product = pure + cues + render + poetry;
    const ok = function (name, cond, detail) {
      pass(name, cond, detail);
      lines.push('[OK] ' + name);
    };

    ok('不向 window 泄露诗体识别状态', !/window\.detectedPoetryForm\s*=/.test(product));
    pass('L2 forbid one-line center', !/if \(poetry\) return 'center';/.test(pure + poetry));
    pass('L2 forbid two-arg align', !/cues\[i\]\.align = global\.SdyLyricsPure\.lyricTextAlign\(i, poetryForm\);/.test(cues));
    ok('after: poetry file', /SdyPoetryForm/.test(poetry));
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
    const four = api.layoutCue({ genre_name: '诗经' }, '关关雎鸠，在河之洲。', 1, false, false, 'four');
    ok('诗经四言不拆', four.align === 'center' && four.lines.length === 1);
    const ruby = api.layoutCue({ genre_name: '唐诗' }, '浔阳江头夜送客，枫叶荻花秋瑟瑟。', 1, false, true, form);
    ok('注音句不拆', ruby.align === 'center' && ruby.lines.length === 1);
    const meta = api.layoutCue({ genre_name: '新诗' }, '轻轻的我走了，正如我轻轻的来。', 1, true, false, null);
    ok('元数据不拆', meta.align === 'left' && meta.lines.length === 1);
    const ci = api.layoutCue({ genre_name: '宋词' }, '明月几时有，把酒问青天。', 1, false, false, null);
    ok('词曲左对齐', ci.align === 'left' && ci.lines.length === 1);
    return { ok: true, lines: lines };
  },
};

if (require.main === module) {
  module.exports.run().catch(function (e) {
    console.error(e.message || e);
    process.exit(1);
  });
}
