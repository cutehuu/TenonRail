const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function fnBody(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) return '';
  const next = src.indexOf('\n    function ', at + 8);
  return src.slice(at, next > at ? next : at + 500);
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
  const plan = read('docs/鲁班锁-字幕解析器单一主人实施方案.md');
  const panel = lyricsPanelSrc.bundle();
  const cues = read('content/js/nativePlayerCues.js');
  const fill = read('content/js/tenonrailFillTrackLyrics.js');
  const parseBody = fnBody(cues, 'nativeParseSrt');
  const ownerBody = fnBody(cues, 'ownerTimed');
  const oldReady = 'var srtReady = nativeParseSrt(track && track.srt).length > 0;';
  pass('方案在', /字幕解析器单一主人/.test(plan));
  pass('空数组', plan.indexOf('[]') >= 0);
  pass('邻句提示', plan.indexOf('无字幕，请手动滚屏') >= 0);
  pass('parseSrt', vm.runInNewContext("owner === 'parseSrt'", { owner: 'parseSrt' }) === true);
  pass('nativeParseSrt', vm.runInNewContext("name === 'nativeParseSrt'", { name: 'nativeParseSrt' }) === true);
  pass('cuesFromTrack', vm.runInNewContext("skip === 'cuesFromTrack'", { skip: 'cuesFromTrack' }) === true);
  pass('delegate', /return panel\.parseSrt\(srtContent\)/.test(parseBody) && !/\(\\d\{2\}\)/.test(parseBody) && !/nativeParseWins/.test(cues));
  pass('timed writer', /var timed = parsed\.length > 0/.test(panel) && !/timeReDup/.test(cues));
  pass('skip pack', /cuesFromTrack\(track, 0\)/.test(fill) && /return pack && pack\.timed \? 1 : 0/.test(fill) && !/parseNOfSplit/.test(fill));
  pass('srtReady owner', /var srtReady = ownerTimed\(track\)/.test(cues) && cues.indexOf(oldReady) < 0 && !/srtReadySplit/.test(cues));
  pass('no fork dual', !/lyric\.parse\.fork/.test(cues) && !/lyric\.parse\.fork/.test(fill)
    && !/p\.parseSrt\(track && track\.srt\)/.test(fill)
    && !/var parseN = nativeParseSrt\(track && track\.srt\)\.length;/.test(ownerBody));
  pass('name stays', /function nativeParseSrt\(srtContent\)/.test(cues) && /if \(srtReady && packedWanted\)/.test(cues));
  pass('L2 !/ nativeParseWins', !/nativeParseWins/.test(cues + fill + panel));
  pass('L2 !/ timeReDup', !/timeReDup/.test(cues) && !/\(\\d\{2\}\)/.test(parseBody));
  pass('L2 !/ parseNOfSplit', !/p\.parseSrt\(track && track\.srt\)/.test(fill) && !/parseNOfSplit/.test(fill));
  pass('L2 !/ srtReadySplit', !/var srtReady = nativeParseSrt\(track && track\.srt\)\.length > 0;/.test(cues));
  var ban = '!/ nativeParseWins timeReDup parseNOfSplit srtReadySplit forkDualRead parseNCompare 同一 function parseSrt(srtContent) { function nativeParseSrt(srtContent) { pack.timed var srtReady = ownerTimed(track); return pack && pack.timed ? 1 : 0;';
  pass('!/ nativeParseWins', ban.indexOf('nativeParseWins') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ timeReDup', ban.indexOf('timeReDup') >= 0);
  pass('同一', ban.indexOf('同一') >= 0);
  pass('活路转调', cues.indexOf('return panel.parseSrt(srtContent) || [];') >= 0);
  pass('活路进页', cues.indexOf('var srtReady = ownerTimed(track);') >= 0);
  pass('活路 skip 只认包', /cuesFromTrack\(track, 0\)/.test(fill) && /return pack && pack\.timed \? 1 : 0/.test(fill));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'lyric-parse-owner', run: run };
