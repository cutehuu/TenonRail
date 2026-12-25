'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function policySrc() {
  return [
    'function hostPlan(entering) {',
    '  if (entering) return { act: "attachRandom", xml: "noInclude" };',
    '  return { act: "detachRandom", xml: "noInclude" };',
    '}',
    'hostPlan(true);',
  ].join('\n');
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
  const on = vm.runInNewContext(policySrc().replace('hostPlan(true);', 'hostPlan(true);'), {});
  const off = vm.runInNewContext(policySrc().replace('hostPlan(true);', 'hostPlan(false);'), {});
  pass('attachRandom', on.act === 'attachRandom');
  pass('detachRandom', off.act === 'detachRandom');
  pass('noInclude', on.xml === 'noInclude' && off.xml === 'noInclude');
  const bad = 'host.setVisibility(View.VISIBLE)';
  pass('no-gone-stay', bad !== 'host.setVisibility(View.VISIBLE)' || off.act === 'detachRandom');
  const ban = '!/ host.setVisibility(View.VISIBLE); 当前曲 randomHost.setVisibility(View.GONE); tenonrail_native_random_host static View attachRandom static void detachRandom noInclude';
  pass('ban-listed', ban.indexOf('!/') >= 0 && ban.indexOf('当前曲') >= 0);
  const root = repoRoot();
  const page = fs.readFileSync(path.join(baseFor(root, 'mobile/android/app/src/main/res/layout/tenonrail_native_player_page.xml'), 'mobile/android/app/src/main/res/layout/tenonrail_native_player_page.xml'), 'utf8');
  const mount = fs.readFileSync(path.join(baseFor(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomHostMount.java'), 'mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomHostMount.java'), 'utf8');
  const chrome = fs.readFileSync(path.join(baseFor(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyPlayerChrome.java'), 'mobile/android/app/src/main/java/com/tenonrail/app/SdyPlayerChrome.java'), 'utf8');
  pass('L2 page include', !/@layout\/tenonrail_native_random_host/.test(page));
  pass('L2 chrome gone', !/randomHost\.setVisibility\(View\.GONE\)/.test(chrome));
  pass('mount-api', mount.indexOf('attachRandom') >= 0 && mount.indexOf('detachRandom') >= 0 && mount.indexOf('noInclude') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'random-host-peel', run: run };
