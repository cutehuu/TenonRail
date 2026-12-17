'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function loadCue() {
  const skip = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/tenonrailRandomCueSkip.js'), 'content/js/tenonrailRandomCueSkip.js'), 'utf8');
  const src = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/tenonrailRandomCue.js'), 'content/js/tenonrailRandomCue.js'), 'utf8');
  const sandbox = { window: {}, global: null };
  sandbox.global = sandbox.window;
  vm.runInNewContext(skip, sandbox, { filename: 'tenonrailRandomCueSkip.js' });
  vm.runInNewContext(src, sandbox, { filename: 'tenonrailRandomCue.js' });
  return sandbox.window.SdyRandomCue;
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
  const cue = loadCue();
  const slots = {
    slotRandom: function () { return { items: [{ id: 'random-1', title: '预存' }] }; },
  };
  const shown = cue.itemsToShow(slots, { items: [{ id: 'mini-1', title: '迷你条' }] });
  pass('有随机格时不用迷你条那首', shown.length === 1 && shown[0].id === 'random-1');
  const same = cue.itemsToShow(slots, null, 'random-1');
  pass('和播放格同一首时不用', same.length === 0);
  const empty = cue.itemsToShow({ slotRandom: function () { return { items: [] }; } }, null);
  pass('随机格空时不拿播放格充数', empty.length === 0);
  const warm = cue.itemsToShow(null, { items: [{ id: 'warm-1' }] });
  pass('没有随机格对象时用已预热的那首', warm.length === 1 && warm[0].id === 'warm-1');
  const rest = cue.itemsToShow({ slotRandom: function () { return { items: [{ id: 'mini-1' }, { id: 'next-1' }] }; } }, null, 'mini-1');
  pass('避开迷你条仍用其余', rest.length === 1 && rest[0].id === 'next-1');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/random-cue-run', run };
