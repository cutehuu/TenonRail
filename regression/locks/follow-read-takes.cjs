'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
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

  const fr = read('content/player-shell/followRead.js');
  const php = read('includes/sdy_follow_read.php');
  const upload = read('api/follow-read/upload.php');
  const list = read('api/follow-read/list.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const chrome = read('content/player-shell/tenonrailPlayerFollowChrome.js');
  const savePart = read('content/player-shell/tenonrailPlayerFollowSaveSheet.js');
  const saveResult = read('content/player-shell/tenonrailPlayerFollowSaveResult.js');
  const index = require('../lib/index-src.cjs').bundle();

  pass('holdTime second cue minus 1s', /if \(i > 0\) hold -= 1/.test(fr));
  pass('last pause +2s', /duration \+= 2000/.test(fr));
  pass('no unique user work', !/UNIQUE\s*\(\s*user_id\s*,\s*work_id/.test(php));
  pass('insert kind parent', /function sdy_follow_read_insert/.test(php) && /kind VARCHAR\(16\)/.test(php));
  pass('upload insert take', /sdy_follow_read_insert/.test(upload) && /compare_fail/.test(upload));
  pass('list take id', /take_id/.test(list) && /sdy_follow_read_kind_label/.test(list));
  pass('study aloud act', /data-act="aloud"/.test(index));
  pass('enterReadAloudMode', /function enterReadAloudMode/.test(view));
  pass('aloud hint copy', /请点击录制键，开始录制/.test(chrome));
  const bindX = read('content/player-shell/tenonrailPlayerBindExtras.js');
  const viewOrBind = view + bindX;
  pass('study aloud skips rec dialog', /if \(act === 'aloud'\) \{[\s\S]{0,1400}beginFollowOrAloud\(true\)/.test(viewOrBind));
  pass('study aloud does not askFollowReadRec', !/if \(act === 'aloud'\) \{[\s\S]{0,800}askFollowReadRec\(\)/.test(viewOrBind));
  pass('compare fail toast', /对照生成失败/.test(saveResult)
    && /SdyPlayerFollowSaveResult\.afterSave/.test(savePart));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/follow-read-takes', run };
