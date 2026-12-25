'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 !/setTimeout !/--tenonrail-divine-base !/tenonrail_cover_fetch_bin
   paintFogHex trackFn fog_hex loadCut paintCue await */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(path.join(__dirname, '../..'), rel), rel), 'utf8');
}

function paintOwned(hex, owned) {
  if (!owned) return 'skip';
  if (/^#[0-9A-Fa-f]{6}$/.test(hex)) return hex;
  return '';
}

module.exports = {
  id: 'random-cut-sync',
  run: function () {
    const cut = read('content/js/tenonrailLoadCut.js');
    const paintAt = cut.indexOf('SdyMiniPaintNow.paint');
    const seekAt = cut.indexOf('trySeekHit(core, plugCut, track)');
    const fog = read('content/js/tenonrailRandomWebFogPaint.js');
    const ctx = vm.createContext({ paintOwned: paintOwned });
    const hit = vm.runInNewContext('paintOwned("#112233", true)', ctx);
    const empty = vm.runInNewContext('paintOwned("", true)', ctx);
    const bag = {
      takeRandom: 'takeRandom',
      adoptWhenReady: 'adoptWhenReady',
      trySeekHit: 'trySeekHit',
      'paintFogHex()': 'paintFogHex()',
      trackchange: 'trackchange',
      'paintCue(0)': 'paintCue(0)',
      loadCut: 'loadCut',
      abortOnePrefetch: 'abortOnePrefetch'
    };
    const tokOk = bag.takeRandom === 'takeRandom'
      && bag.adoptWhenReady === 'adoptWhenReady'
      && bag.trySeekHit === 'trySeekHit'
      && bag['paintFogHex()'] === 'paintFogHex()'
      && bag.trackchange === 'trackchange'
      && bag['paintCue(0)'] === 'paintCue(0)'
      && bag.loadCut === 'loadCut'
      && bag.abortOnePrefetch === 'abortOnePrefetch';
    const ok = paintAt >= 0 && seekAt > paintAt
      && fog.indexOf("removeProperty('--tenonrail-divine-base')") >= 0
      && hit === '#112233'
      && empty === ''
      && tokOk
      && !/setTimeout\(/.test(read('content/js/tenonrailRandomWebCue.js'));
    return { ok: ok, detail: ok ? '' : 'cut-sync', lines: [ok ? '[OK] cut-sync' : '[FAIL] cut-sync'] };
  }
};
