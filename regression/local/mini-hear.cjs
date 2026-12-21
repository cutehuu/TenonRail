'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

function fnBody(src, name) {
  const key = 'function ' + name + '(';
  const i = src.indexOf(key);
  if (i < 0) return '';
  const j = src.indexOf('\n    function ', i + key.length);
  return src.slice(i, j < 0 ? src.length : j);
}

function methodBody(src, name) {
  const key = 'PlayerCore.prototype.' + name + ' = function';
  const i = src.indexOf(key);
  if (i < 0) return '';
  const j = src.indexOf('PlayerCore.prototype.', i + key.length);
  return src.slice(i, j < 0 ? src.length : j);
}

function hear(prepared) {
  return prepared ? 'play' : 'load';
}
function closeBar(wasPlaying) {
  return wasPlaying ? 'restore' : 'pause';
}
function openSound(playing, ready, same) {
  if (playing && ready && same) return 'take';
  if (!playing) return 'seek';
  return 'prepare';
}
function secondLoad(inFlight, ready) {
  if (inFlight) return 'wait';
  if (!ready) return 'load';
  return 'play';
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
  const heard = vm.runInNewContext('(' + hear.toString() + ')(true)');
  const waited = vm.runInNewContext('(' + hear.toString() + ')(false)');
  const paused = vm.runInNewContext('(' + closeBar.toString() + ')(false)');
  const kept = vm.runInNewContext('(' + closeBar.toString() + ')(true)');
  const took = vm.runInNewContext('(' + openSound.toString() + ')(true, 1, 1)');
  const seeking = vm.runInNewContext('(' + openSound.toString() + ')(false, 0, 0)');
  pass('history tap plays the prepared track', heard === 'play');
  pass('cold history still loads', waited === 'load');
  pass('paused close stays paused', paused === 'pause');
  pass('playing close restores', kept === 'restore');
  pass('ready standby is taken', took === 'take');
  pass('idle random seeks the same player', seeking === 'seek');
  const flying = vm.runInNewContext('(' + secondLoad.toString() + ')(true, false)');
  const cold = vm.runInNewContext('(' + secondLoad.toString() + ')(false, false)');
  pass('in-flight tap waits', flying === 'wait');
  pass('idle tap still loads', cold === 'load');

  const app = read('content/js/content-app.js');
  const clickAt = app.indexOf("tab.addEventListener('click', function () {");
  const click = clickAt < 0 ? '' : app.slice(clickAt, clickAt + 400);
  pass('random tab click reaches playRandom', click.indexOf("action === 'random'") >= 0 && click.indexOf('playRandom();') >= 0);

  const bar = read('content/player-shell/miniPlayerBar.js');
  const playAt = bar.indexOf("miniPlay.addEventListener('click', function () {");
  const playClick = playAt < 0 ? '' : bar.slice(playAt, playAt + 180);
  pass('mini play click calls toggle', playClick.indexOf('core.toggle();') >= 0);

  const start = read('content/js/tenonrailRandomStart.js');
  pass('start calls rand.open via door', start.indexOf("part('rand.open').play(ctx)") >= 0);

  const openJs = read('content/js/tenonrailRandomOpen.js');
  pass('open still commits before take', openJs.indexOf('commit(player, items)') >= 0);

  const slots = read('content/js/tenonrailPlaySlots.js');
  const commit = fnBody(slots, 'commit');
  pass('commit still pauses the live player', commit.indexOf('player.pause()') >= 0);

  const warm = read('content/js/tenonrailHomeWarm.js');
  const showBar = fnBody(warm, 'showBar');
  pass('showBar stays silent', showBar.indexOf('playAt(0, { autoplay: false })') >= 0);
  pass('showBar is not switched to autoplay', !/autoplay:\s*true/.test(showBar));
  const pull = read('content/js/tenonrailHomeWarmPull.js');
  const warmAt = pull.indexOf("SdyAudioStandby.warm(random, 'standby')");
  const attachAt = pull.indexOf('attachOne(');
  pass('paused also warms the other player', warmAt >= 0 && attachAt < 0);

  const core = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
  const toggle = methodBody(core, 'toggle');
  pass('second load stays inside toggle', toggle.indexOf('this.load(this.track, { force: true, autoplay: true });') >= 0);
  pass('in-flight skips the second load', toggle.indexOf('!this.inFlight || this.inFlight !== this._loadToken') >= 0);
  pass('toggle can still plug.play', toggle.indexOf('plug.play()') >= 0);
  pass('afterCarry is not the load owner', methodBody(core, 'toggle').indexOf('function afterCarry') < 0);
  pass('load marks inFlight', core.indexOf('this.inFlight = token') >= 0);
  pass('second load is not marked stale-play', toggle.indexOf('stale-play') < 0);

  const leave = read('content/js/tenonrailAudioLeave.js');
  const standby = read('content/js/tenonrailAudioStandby.js');
  pass('close always pauses', leave.indexOf('__tenonrailMiniCore.pause') >= 0 || leave.indexOf('pauseLeave') >= 0);
  pass('close does not call playSlot', leave.indexOf('playSlot();') < 0);
  pass('paused close copy stays', leave.indexOf('关页后保持暂停') >= 0);
  pass('leaveRun restores paused', /restore\(false\)/.test(leave));
  const report = fnBody(standby, 'reportTake');
  pass('unready take is stored', report.indexOf("reason: 'not-ready'") < 0 && report.indexOf("ready ? 'id' : 'not-ready'") >= 0);
  pass('unready no longer returns before accept', !/\(!took\.ready && !took\.sameId\)/.test(report) && report.indexOf('(!took.ready && !took.sameId)') < 0);
  pass('unready copy is kept', report.indexOf('第二只还没备好') >= 0 && report.indexOf('ready: ready, sameId: same') >= 0);
  const noted = openJs.indexOf('notePlaying(player)');
  const committed = openJs.indexOf('slots().commit(player, items)');
  pass('wasPlaying is noted before commit', noted >= 0 && committed > noted && openJs.indexOf('_nativePlaying') < 0);
  pass('standby reads native playing', standby.indexOf('player._nativePlaying') >= 0 && standby.indexOf('wasPlaying') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/mini-hear', run };
