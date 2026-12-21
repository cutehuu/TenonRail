#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** Hero 展开网页枝：300ms、SdyPlayerHeroExpand、CSS 半透明 sheet */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
function pass(name, ok, lines, results) {
  results.push({ name: name, ok: !!ok });
  lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
}
function run() {
  const lines = [];
  const results = [];
  const oc = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerOpenClose.js'), 'content/player-shell/tenonrailPlayerOpenClose.js'), 'utf8');
  pass('openClose 默认 expandMs 300', (oc.match(/ctx\.EXPAND_MS != null \? ctx\.EXPAND_MS : 300/g) || []).length >= 2, lines, results);
  pass('open 走 SdyPlayerHeroExpand.runOpen', oc.indexOf('SdyPlayerHeroExpand.runOpen(ctx') >= 0, lines, results);
  const fv = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8');
  pass('fullPlayerView EXPAND_MS 300', /EXPAND_MS:\s*300/.test(fv), lines, results);
  pass('tenonrailPlayerHeroExpand.js 存在', fs.existsSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'content/player-shell/tenonrailPlayerHeroExpand.js')), lines, results);
  const hero = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'utf8');
  pass('Hero runOpen/runClose 导出', hero.indexOf('runOpen: runOpen') >= 0 && hero.indexOf('runClose: runClose') >= 0, lines, results);
  const css = fs.readFileSync(path.join(baseFor(ROOT, 'content/css/content-app.css'), 'content/css/content-app.css'), 'utf8');
  pass('CSS tenonrail-hero-expand-active', css.indexOf('html.tenonrail-hero-expand-active .panel-player.is-hero-opening .full-player') >= 0, lines, results);
  pass('CSS #tenonrail-hero-cover-fly', css.indexOf('#tenonrail-hero-cover-fly') >= 0, lines, results);
  pass('Hero 件移出首包、按需加载（openClose 里有 loader）', fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/js-08-player-shell.php'), 'content/version-lists/js-08-player-shell.php'), 'utf8')
    .indexOf("player-shell/tenonrailPlayerHeroExpand.js") < 0
    && /loadHeroExpand/.test(oc) && oc.indexOf('content/player-shell/tenonrailPlayerHeroExpand.js') >= 0, lines, results);
  // 防：!/不把 content/css/content-app.css 留给邻居/
  // 防：!/不把 setSheetSettled(true) 留给邻居/
  const ok = results.every(function (r) { return r.ok; });
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/hero-heart', run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}