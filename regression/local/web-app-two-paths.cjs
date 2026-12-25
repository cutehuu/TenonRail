'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const rule = path.join(root, '.cursor', 'rules', 'web-app-two-paths.mdc');
  const book = path.join(root, 'docs', '鲁班锁-运维维护手册.md');
  pass('web-app-two-paths rule exists', fs.existsSync(rule));
  const ruleTxt = fs.existsSync(rule) ? fs.readFileSync(rule, 'utf8') : '';
  pass('rule is alwaysApply', /alwaysApply:\s*true/.test(ruleTxt));
  pass('rule requires 两枝', /网页走哪几个函数/.test(ruleTxt) && /分别改/.test(ruleTxt) && /行为表视觉列也要两枝/.test(ruleTxt));
  const bookTxt = fs.existsSync(book) ? fs.readFileSync(book, 'utf8') : '';
  pass('handbook has ㉘', /㉘/.test(bookTxt) && /写在最前 · 网页和 App 要分别对/.test(bookTxt));
  const src = require('../lib/video-pager-src.cjs').bundle(root);
  pass('pager keeps native vs html kick', /nativeOn\) runNativeAnim/.test(src) && /runStripAnim\(\)/.test(src));
  const app = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailContentNav.js'), 'content', 'js', 'tenonrailContentNav.js'), 'utf8')
    + fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailContentBoot.js'), 'content', 'js', 'tenonrailContentBoot.js'), 'utf8');
  const index = require('../lib/index-src.cjs').bundle(root);
  pass('web tab persist skips native hash', /function persistWebTab[\s\S]*if \(box\.isNativeApp\(\)\) return/.test(app)
    && /replaceState/.test(app));
  pass('web tab hold hides home first paint', /tenonrail-web-tab-hold/.test(index)
    && /tenonrail_web_tab/.test(index)
    && /html\.tenonrail-web-tab-hold #panel-home/.test(index));
  pass('boot restores tab before home show', /readPersistedWebTab/.test(app)
    && /acceptWebTabRestore/.test(app)
    && /web\.tab-restore/.test(app));
  pass('native cold home still switchTab', /SdyWebTabBoot/.test(app)
    && /ensureHome/.test(app)
    && /if \(!restored\) restored =/.test(app)
    && /function persistWebTab[\s\S]*if \(box\.isNativeApp\(\)\) return/.test(app));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/web-app-two-paths', run };
