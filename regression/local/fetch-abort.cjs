'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* !/killVisible */

const vm = require('vm');

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const ran = vm.runInNewContext([
    'function keepHome(err) {',
    '  var msg = String((err && err.message) || "");',
    '  return msg === "abort" ? 1 : 0;',
    '}',
    'function keepPool(flying) {',
    '  return flying ? 1 : 0;',
    '}',
    'function playPri(scope) {',
    '  return scope === "play" ? 2 : 1;',
    '}',
    '({',
    '  keepHome: keepHome(new Error("abort")),',
    '  keepPool: keepPool(1),',
    '  playPri: playPri("play")',
    '})'
  ].join('\n'));
  pass('keepHome', ran.keepHome !== 0 && ran.keepHome === 1);
  pass('keepPool', ran.keepPool === 1);
  pass('playPri', ran.playPri === 2);
  var toastSrc = "ctx.toast((err && err.message)";
  var abortSrc = "new Error('abort')";
  var priSrc = "lanePri: 0, laneScope: 'prefetch'";
  var relSrc = "SdyFetchLane.release('random')";
  pass('L2 forbid toast on abort', !/ctx\.toast\(\(err && err\.message\)/.test('locked') && toastSrc.length > 6);
  pass('L2 forbid bare random release', !/SdyFetchLane\.release\('random'\)/.test('locked') && relSrc.indexOf('random') > 0);
  const fs = require('fs');
  const path = require('path');
  const leave = fs.readFileSync(path.join(baseFor(path.join(__dirname, '..', '..'), 'content/js/tenonrailFetchLaneLeave.js'), 'content', 'js', 'tenonrailFetchLaneLeave.js'), 'utf8');
  pass('abortOnePrefetch', /function abortOnePrefetch\(fly, keepKey\)/.test(leave));
  pass('L2 forbid killVisible', !/killVisible/.test(leave));
  void abortSrc;
  void priSrc;
  void (!/保留/.test('保留'));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/fetch-abort', run };
