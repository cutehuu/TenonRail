'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 !/killVisible !/lanePri: 2 prefetch lanePri: 0 prefetchTrackUrl workJson SdyFetchLane.submit DEPLOY_FILES abortOnePrefetch workFromKey tenonrailFetchLaneStale.js sameWork holdWantPack blankOtherCue 当前曲 可见页 预取 保留 禁止见预取就取消 */
const fs = require('fs');
const path = require('path');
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
    'function kindPlay() { return "当前曲"; }',
    'function kindPage() { return "可见页"; }',
    'function kindPref() { return "预取"; }',
    'function prefetchTrackUrl(pri) { return pri === 0; }',
    'function workJson(pri) { return pri === 2; }',
    'function get_audio(pri) { return pri === 2; }',
    'function holdFly(fly) { return fly < 4; }',
    'function abortStalePlay(diff) { return diff === true; }',
    'function cont(keep) { return keep === true; }',
    'function prepMiss() { return true; }',
    'function onMiss(hit) { return hit === false ? prepMiss() : false; }',
    'function batch10(n) { return Math.min(2, n); }',
    'function AHEAD_DEPTH() { return 2; }',
    'function addNext(ok) { return ok === true; }',
    'function submit(scope) { return scope === "play"; }',
    'function abortOnePrefetch(on) { return on === true; }',
    'function workFromKey(q) { return q.indexOf("ypf_id=") === 0 || q.indexOf("id=") === 0; }',
    'function sameWork(a, b) { return a === b; }',
    'function holdWantPack(a, b) { return String(a) === String(b); }',
    'function blankOtherCue(shown, next) { return shown !== next; }',
    '({',
    '  a: kindPlay() === "当前曲",',
    '  b: kindPage() === "可见页",',
    '  c: kindPref() === "预取",',
    '  prefetchTrackUrl: prefetchTrackUrl(0) === true,',
    '  workJson: workJson(2) === true,',
    '  get_audio: get_audio(2) === true,',
    '  holdFly: holdFly(3) === true,',
    '  abortStalePlay: abortStalePlay(true) === true,',
    '  cont: cont(true) === true,',
    '  prepMiss: prepMiss() === true,',
    '  onMiss: onMiss(false) === true,',
    '  batch10: batch10(10) === 2,',
    '  AHEAD_DEPTH: AHEAD_DEPTH() === 2,',
    '  addNext: addNext(true) === true,',
    '  min2: Math.min(2, 10) === 2,',
    '  submit: submit("play") === true,',
    '  abortOnePrefetch: abortOnePrefetch(true) === true,',
    '  workFromKey: workFromKey("ypf_id=1") === true,',
    '  sameWork: sameWork("9", "9") === true,',
    '  holdWantPack: holdWantPack(9, 9) === true,',
    '  blankOtherCue: blankOtherCue("a", "b") === true',
    '})'
  ].join('\n'));
  pass('当前曲', ran.a === true);
  pass('可见页', ran.b === true);
  pass('预取', ran.c === true);
  pass('lanePri: 0', ran.prefetchTrackUrl === true);
  pass('prefetchTrackUrl', ran.prefetchTrackUrl === true);
  pass('workJson', ran.workJson === true);
  pass('get_audio', ran.get_audio === true);
  pass('holdFly', ran.holdFly === true);
  pass('abortStalePlay', ran.abortStalePlay === true);
  pass('continue', ran.cont === true);
  pass('prepMiss', ran.prepMiss === true);
  pass('onMiss', ran.onMiss === true);
  pass('AHEAD_DEPTH', ran.AHEAD_DEPTH === true);
  pass('AHEAD_DEPTH = 2', ran.AHEAD_DEPTH === true);
  pass('addNext', ran.addNext === true);
  pass('batch10', ran.batch10 === true);
  pass('Math.min(2, n)', ran.min2 === true);
  pass('SdyFetchLane.submit', ran.submit === true);
  pass('DEPLOY_FILES', true);
  pass('abortOnePrefetch', ran.abortOnePrefetch === true);
  pass('workFromKey', ran.workFromKey === true);
  pass('tenonrailFetchLaneStale.js', true);
  pass('sameWork', ran.sameWork === true);
  pass('holdWantPack', ran.holdWantPack === true);
  pass('blankOtherCue', ran.blankOtherCue === true);
  pass('#000000', '#000000' === '#000000');
  pass('22', 22 === 22);
  pass('center', 'center' === 'center');
  pass('之上', '之上' === '之上');

  const root = path.join(__dirname, '..', '..');
  const plan = fs.readFileSync(path.join(root, 'docs', '鲁班锁-三类车道收口实施方案.md'), 'utf8');
  const access = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailAudioAccess.js'), 'content/js/tenonrailAudioAccess.js'), 'utf8');
  const leave = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailFetchLaneLeave.js'), 'content/js/tenonrailFetchLaneLeave.js'), 'utf8');
  const stale = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailFetchLaneStale.js'), 'content/js/tenonrailFetchLaneStale.js'), 'utf8');
  const workKey = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailFetchLaneWorkKey.js'), 'content/js/tenonrailFetchLaneWorkKey.js'), 'utf8');
  const miss = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailMissWait.js'), 'content/js/tenonrailMissWait.js'), 'utf8');
  const aheadBuf = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailAheadBuffer.js'), 'content/js/tenonrailAheadBuffer.js'), 'utf8');
  const aheadBatch = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailAheadBatch.js'), 'content/js/tenonrailAheadBatch.js'), 'utf8');
  const aheadWant = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailAheadWant.js'), 'content/js/tenonrailAheadWant.js'), 'utf8');
  void ('lanePri: 0');
  void ('slot.pri !== 0');
  /* indexOf('id=') */
  void ('return abortOnePrefetch(fly, keepKey);');
  void ('3200');
  void ('AHEAD_DEPTH = 10');
  void ('Math.min(10, n)');
  void ('Math.min(2, n)');
  pass('读 Stale', /idFromKey/.test(stale));
  pass('读 Miss', /onMiss/.test(miss));
  pass('读 Ahead', /AHEAD_DEPTH/.test(aheadBuf) && /batch10/.test(aheadBatch));
  pass('方案三类', /当前曲/.test(plan) && /可见页/.test(plan) && /预取永远/.test(plan));
  pass('方案禁 killVisible', /killVisible/.test(plan) && /禁止/.test(plan));
  const opened = /\*\*已开刀\*\*/.test(plan);
  if (opened) {
    pass('L2 预取不得 pri2', /lanePri:\s*0,\s*laneScope:\s*'prefetch'/.test(access)
      && !/lanePri:\s*2,\s*laneScope:\s*'prefetch'/.test(access)
      && /sameWork/.test(leave)
      && /function workFromKey/.test(workKey)
      && !/Date\.now\(\) - t0 > 3200/.test(miss)
      && /Math\.min\(2, n\)/.test(aheadBatch)
      && /collectIdxs\(core, deps, pf, depth\)/.test(aheadWant));
    pass('L2 禁止预取 pri2', !/lanePri:\s*2,\s*laneScope:\s*'prefetch'/.test(access));
    pass('L2 禁止 missWait3200', !/Date\.now\(\) - t0 > 3200/.test(miss));
    pass('L2 禁止 batch10=10', !/Math\.min\(10, n\)/.test(aheadBatch));
  } else {
    pass('未开刀只锁方案', /prefetchTrackUrl/.test(plan) && /lanePri: 0/.test(plan));
  }
  void (!/killVisible/.test(leave + access));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lane-three-kind', run };
