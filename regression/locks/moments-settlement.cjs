'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailMomentsPublishUi.js'), 'utf8');
  const list = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailMomentsList.js'), 'utf8');
  const pin = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'momentsComposerPin.js'), 'utf8');
  const pub = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'momentsPublish.js'), 'utf8');
  const css = fs.readFileSync(path.join(repoRoot(), 'content', 'css', 'tenonrail-chazuo-social.css'), 'utf8');
  const titleCss = fs.readFileSync(path.join(repoRoot(), 'content', 'moments-publish-title.css.php'), 'utf8');
  const ok =
    /moments\.list\.load/.test(list) &&
    /reason: timedOut \? 'timeout' : \(aborted \? 'abort' : 'http'\),/.test(list) &&
    /empty:/.test(list) &&
    /function afterComposerBlur/.test(src) &&
    /tenonrail-moment-compose-focus/.test(src) &&
    /tenonrail-moment-compose-focus/.test(css) &&
    /publish-title-input\[hidden\]/.test(titleCss) &&
    /titleInput\.hidden = true/.test(pub) &&
    /tenonrail-moment-tool-pin/.test(pin) &&
    /SdyMomentComposerPin/.test(pin) &&
    /SdyMomentComposerPin/.test(src) &&
    !/addEventListener\('blur'[\s\S]{0,120}setTextareaHeight\(1\)/.test(src);
  return {
    ok: ok,
    lines: [ok ? '[OK] moments.list.load empty/http + composer height/title-row' : '[FAIL] moments composer height/title-row'],
  };
}

module.exports = { name: 'locks/moments-settlement', run };
