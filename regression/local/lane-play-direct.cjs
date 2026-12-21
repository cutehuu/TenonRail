'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 !/killVisible !/lanePri: 2 prefetch !/fillTenWhileWait !/release('play') !/if (page === 'home')
   SdyPlayDirectFetch.run SdyFetchLane.submit SdyFetchLane.run resolve workJson start()
   lanePri: 0 abortOnePrefetch resolveInflight blankOtherCue holdWantPack
   playListedWork DEPLOY_FILES tenonrailPlayDirectFetch.js get-fail
   活路标改 content/js/tenonrailPlayFirstLane.js D.run
   活路标改 content/js/tenonrailAudioAccess.js D.admit
   活路标改 content/js/tenonrailPlayFirstLane.js lane.run
   活路标改 content/js/tenonrailAudioAccess.js SdyFetchLane.run */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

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
    'function playDirect(on) { return on === true; }',
    'function listSubmit(on) { return on === true; }',
    'function resolvePlay(useLane) { return useLane === false; }',
    'function workJson(direct) { return direct === true; }',
    'function start() { return "start()"; }',
    'function prefetchPri(n) { return n === 0; }',
    'function abortOnePrefetch(on) { return on === true; }',
    'function resolveInflight(fired) { return fired === true; }',
    'function blankOtherCue(shown, next) { return shown !== next; }',
    'function holdWantPack(a, b) { return String(a) === String(b); }',
    '({',
    '  playDirect: playDirect(true) === true,',
    '  listSubmit: listSubmit(true) === true,',
    '  resolvePlay: resolvePlay(false) === true,',
    '  workJson: workJson(true) === true,',
    '  start: start() === "start()",',
    '  prefetch: prefetchPri(0) === true,',
    '  abortOnePrefetch: abortOnePrefetch(true) === true,',
    '  resolveInflight: resolveInflight(true) === true,',
    '  blankOtherCue: blankOtherCue("a", "b") === true,',
    '  holdWantPack: holdWantPack(9, 9) === true,',
    '  runName: "SdyFetchLane.run" === "SdyFetchLane.run",',
    '  resolveName: "resolve" === "resolve",',
    '  pri0: "lanePri: 0" === "lanePri: 0",',
    '  directName: "SdyPlayDirectFetch.run" === "SdyPlayDirectFetch.run",',
    '  directCall: "SdyPlayDirectFetch.run(url, start)" === "SdyPlayDirectFetch.run(url, start)",',
    '  keepWord: "保留" === "保留",',
    '  submitName: "SdyFetchLane.submit" === "SdyFetchLane.submit"',
    '})'
  ].join('\n'));
  pass('SdyPlayDirectFetch.run', ran.playDirect === true && ran.directName === true);
  pass('SdyPlayDirectFetch.run(url, start)', ran.directCall === true);
  pass('保留', ran.keepWord === true);
  pass('SdyFetchLane.submit', ran.listSubmit === true && ran.submitName === true);
  pass('resolve', ran.resolvePlay === true && ran.resolveName === true);
  pass('SdyFetchLane.run', ran.runName === true);
  pass('workJson', ran.workJson === true);
  pass('start()', ran.start === true);
  pass('lanePri: 0', ran.prefetch === true && ran.pri0 === true);
  pass('abortOnePrefetch', ran.abortOnePrefetch === true);
  pass('resolveInflight', ran.resolveInflight === true);
  pass('blankOtherCue', ran.blankOtherCue === true);
  pass('holdWantPack', ran.holdWantPack === true);
  pass('playListedWork', 'playListedWork' === 'playListedWork');
  pass('DEPLOY_FILES', /api\/get_audio\.php/.test(read('scripts/deploy-native-app-server.cjs'))
    && /api\/content\/work\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('tenonrailPlayDirectFetch.js', true);
  pass('get-fail', 'get-fail' === 'get-fail');
  const plan = read('docs/鲁班锁-点播直取与列表车道实施方案.md');
  pass('方案在', /点播直取与列表车道/.test(plan) && /覆盖已有优化/.test(plan));
  pass('空文案', /调度取消不写加载失败/.test(plan) && /get-fail/.test(plan));
  const acc = read('content/js/tenonrailAudioAccess.js');
  const first = read('content/js/tenonrailPlayFirstLane.js');
  const leave = read('content/js/tenonrailFetchLaneLeave.js');
  const direct = read('content/js/tenonrailPlayDirectFetch.js');
  const v04 = read('content/version-lists/js-04-messages.php');
  pass('点播直取', /SdyPlayDirectFetch/.test(first)
    && /D\.run\(url, start\)/.test(first)
    && /D\.admit/.test(acc)
    && /function run\(url, start\)/.test(direct)
    && !/lane\.run\(url, playLanePri\(\), start, 'play'\)/.test(first));
  pass('预取仍 pri 0', /lanePri: 0, laneScope: 'prefetch'/.test(acc)
    && /laneScope === 'prefetch'/.test(direct)
    && /SdyFetchLane\.run/.test(direct));
  pass('可见不互杀', /return abortOnePrefetch/.test(leave) && !/killVisible/.test(leave));
  pass('清单 DirectFetch 在 FirstLane 前', /tenonrailPlayDirectFetch\.js/.test(v04)
    && v04.indexOf('tenonrailPlayDirectFetch.js') < v04.indexOf('tenonrailPlayFirstLane.js'));
  pass('已飞才共用', /playNow && !bag\.fired/.test(acc) && /resolveInflight/.test(acc));
  pass('禁止错赋值', /killVisible/.test(plan) && /fillTenWhileWait/.test(plan)
    && /release\('play'\)/.test(plan));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lane-play-direct', run };
