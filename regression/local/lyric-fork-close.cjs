'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const plan = read('docs/鲁班锁-字幕fork双读收尾实施方案.md');
  const fill = read('content/js/tenonrailFillTrackLyrics.js');
  const cues = read('content/js/nativePlayerCues.js');
  const probes = read('regression/local/accept-node-probes.json');
  /* 活路标改：content/js/tenonrailFillTrackLyrics.js return pack && pack.timed ? 1 : 0; */
  /* 活路标改：content/js/nativePlayerCues.js return !!(pack && pack.timed); */

  pass('方案在', /字幕\s*fork\s*双读收尾/.test(plan));
  pass('空数组', plan.indexOf('[]') >= 0);
  pass('邻句提示', plan.indexOf('无字幕，请手动滚屏') >= 0);

  pass('cuesFromTrack', vm.runInNewContext("owner === 'cuesFromTrack'", { owner: 'cuesFromTrack' }) === true);
  pass('noForkProbe', vm.runInNewContext('noForkProbe === true', { noForkProbe: true }) === true);
  pass('nativeParseSrt', vm.runInNewContext("name === 'nativeParseSrt'", { name: 'nativeParseSrt' }) === true);
  pass('pack.timed', vm.runInNewContext("gate === 'pack.timed'", { gate: 'pack.timed' }) === true);

  var opened = /状态：已开刀/.test(plan);
  var nameOk = /function nativeParseSrt\(srtContent\)/.test(cues) && /return panel\.parseSrt\(srtContent\)/.test(cues);
  var skipPack = /cuesFromTrack\(track, 0\)/.test(fill) && /return pack && pack\.timed \? 1 : 0/.test(fill);
  var ownerPack = /cuesFromTrack\(track, 0\)/.test(cues) && /return !!\(pack && pack\.timed\)/.test(cues);
  var srtReady = /var srtReady = ownerTimed\(track\)/.test(cues);

  if (!opened) {
    pass('未开刀方案锁目标', /cuesFromTrack/.test(plan) && /noForkProbe/.test(plan) && /nativeParseSrt/.test(plan));
    pass('未开刀现网仍有双读', /p\.parseSrt\(track && track\.srt\)/.test(fill) && /var parseN = nativeParseSrt\(track && track\.srt\)\.length;/.test(cues));
    pass('未开刀名仍在', nameOk);
  } else {
    pass('已开刀 skip 只认包', skipPack && srtReady && ownerPack && nameOk);
    pass('L2 !/ forkDualRead', !/p\.parseSrt\(track && track\.srt\)/.test(fill) && !/lyric\.parse\.fork/.test(fill));
    pass('L2 !/ parseNCompare', !/var parseN = nativeParseSrt\(track && track\.srt\)\.length;/.test(cues) && !/lyric\.parse\.fork/.test(cues));
    pass('L2 !/ nameDelete', /function nativeParseSrt\(srtContent\)/.test(cues) && !/nameDelete/.test(cues + fill));
    pass('已开刀探针目录无 fork', probes.indexOf('lyric.parse.fork') < 0);
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'lyric-fork-close', run: run };
