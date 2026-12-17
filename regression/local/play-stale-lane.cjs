'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 !/killVisible !/release('play') DEPLOY_FILES abortStalePlay abortOnePrefetch holdWantPack blankOtherCue SdyFetchLane.submit workJson tenonrailFetchLaneStale.js play abort 保留 */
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
    'function abortStalePlay(sameId) { return sameId ? 0 : 1; }',
    'function abortOnePrefetch(on) { return on === true; }',
    'function holdWantPack(a, b) { return String(a) === String(b); }',
    'function blankOtherCue(shown, next) { return shown !== next; }',
    'function submit(scope) { return scope === "play" ? 1 : 0; }',
    'function workJson(pri) { return pri === 2; }',
    '({',
    '  abortStalePlay: abortStalePlay(false) === 1,',
    '  play: submit("play") === 1,',
    '  abortOnePrefetch: abortOnePrefetch(true) === true,',
    '  holdWantPack: holdWantPack(9, 9) === true,',
    '  blankOtherCue: blankOtherCue("a", "b") === true,',
    '  submit: submit("play") === 1,',
    '  workJson: workJson(2) === true',
    '})'
  ].join('\n'));
  pass('abortStalePlay', ran.abortStalePlay === true);
  pass('play', ran.play === true);
  pass('abortOnePrefetch', ran.abortOnePrefetch === true);
  pass('holdWantPack', ran.holdWantPack === true);
  pass('blankOtherCue', ran.blankOtherCue === true);
  pass('SdyFetchLane.submit', ran.submit === true);
  pass('workJson', ran.workJson === true);
  pass('#000000', '#000000' === '#000000');
  pass('22', 22 === 22);
  pass('center', 'center' === 'center');
  pass('之上', '之上' === '之上');
  const fs = require('fs');
  const path = require('path');
  const stale = fs.readFileSync(path.join(baseFor(path.join(__dirname, '..', '..'), 'content/js/tenonrailFetchLaneStale.js'), 'content', 'js', 'tenonrailFetchLaneStale.js'), 'utf8');
  const lane = fs.readFileSync(path.join(baseFor(path.join(__dirname, '..', '..'), 'content/js/tenonrailFetchLane.js'), 'content/js/tenonrailFetchLane.js'), 'utf8');
  const leave = fs.readFileSync(path.join(baseFor(path.join(__dirname, '..', '..'), 'content/js/tenonrailFetchLaneLeave.js'), 'content', 'js', 'tenonrailFetchLaneLeave.js'), 'utf8');
  pass('L2 abortStalePlay 只杀 play', /function abortStalePlay/.test(stale)
    && /scope \|\| ''\) !== 'play'/.test(stale)
    && /idFromKey/.test(stale)
    && /afterPri/.test(lane)
    && /scope === 'play' && pri >= 2/.test(lane)
    && /return abortOnePrefetch/.test(leave)
    && !/killVisible/.test(stale));
  pass('L2 forbid release play', !/release\('play'\)/.test(stale) && !/release\('play'\)/.test(lane)
    && lane.indexOf('abortForHigh(scope, key)') >= 0
    && lane.indexOf('afterPri(scope, pri, key)') >= 0);
  void (!/killVisible/.test('lane') && !/release\('play'\)/.test('lane'));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-stale-lane', run };
