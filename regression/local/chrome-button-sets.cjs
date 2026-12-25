'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const javaFollow = fs.readFileSync(path.join(baseFor(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyFollowReadChrome.java'), 'mobile/android/app/src/main/java/com/tenonrail/app/SdyFollowReadChrome.java'), 'utf8');
  const javaPage = fs.readFileSync(path.join(baseFor(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerPage.java'), 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerPage.java'), 'utf8');
  const javaSession = fs.readFileSync(path.join(baseFor(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerSession.java'), 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerSession.java'), 'utf8');
  const javaAction = fs.readFileSync(path.join(baseFor(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyActionChrome.java'), 'mobile/android/app/src/main/java/com/tenonrail/app/SdyActionChrome.java'), 'utf8');
  const java = javaFollow + '\n' + javaPage + '\n' + javaSession + '\n' + javaAction;
  const xml = fs.readFileSync(path.join(baseFor(root, 'mobile/android/app/src/main/res/layout/tenonrail_native_player_page.xml'), 'mobile/android/app/src/main/res/layout/tenonrail_native_player_page.xml'), 'utf8');
  const js = require('../lib/full-player-src.cjs').bundle()
    + '\n' + fs.readFileSync(path.join(baseFor(root, 'content/player-shell/tenonrailPlayerBind.js'), 'content/player-shell/tenonrailPlayerBind.js'), 'utf8')
    + '\n' + fs.readFileSync(path.join(baseFor(root, 'content/player-shell/tenonrailPlayerFollowChrome.js'), 'content/player-shell/tenonrailPlayerFollowChrome.js'), 'utf8');
  const php = require('../lib/index-src.cjs').bundle(root);
  const book = fs.readFileSync(path.join(baseFor(root, 'docs/鲁班锁-运维维护手册.md'), 'docs/鲁班锁-运维维护手册.md'), 'utf8');
  const script = path.join(root, 'scripts', 'tenonrail-req-accept.cjs');
  pass('xml has short follow hint', /tenonrail_native_follow_read_hint"/.test(xml));
  pass('xml has long follow hint', /tenonrail_native_follow_read_hint_long/.test(xml));
  pass('xml has land follow hint', /tenonrail_native_follow_read_hint_land/.test(xml));
  pass('java paints short/long/land kinds', /"short"\.equals\(kind\)/.test(java) && /"long"\.equals\(kind\)/.test(java) && /"land"\.equals\(kind\)/.test(java));
  pass('web has three hint ids', /full-follow-read-hint-long/.test(php) && /full-follow-read-hint-land/.test(php));
  pass('web has three exit ids', /full-btn-follow-exit-long/.test(php) && /full-btn-follow-exit-land/.test(php));
  pass('web short exit not in transport', /full-btn-follow-exit" class="full-follow-exit full-follow-exit--short/.test(php));
  pass('web paints three exit els', /btnFollowExitLong/.test(js) && /btnFollowExitLand/.test(js));
  pass('xml has short follow exit', /tenonrail_native_follow_exit"/.test(xml));
  pass('xml has long follow exit', /tenonrail_native_follow_exit_long/.test(xml));
  pass('xml has land follow exit', /tenonrail_native_follow_exit_land/.test(xml));
  pass('java followOff click', /emitAction\("followOff"\)/.test(java));
  pass('js exitFollowRead', /exitFollowRead/.test(js));
  pass('handbook ㉙ button sets', /写在最前 · 按钮布局逐套定制/.test(book));
  const probe = spawnSync(process.execPath, [script, '--text', '改播放钮位置'], { encoding: 'utf8' });
  pass('tenonrail-req-accept reminds ㉙', /逐个单独定制/.test(probe.stdout || ''));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/chrome-button-sets', run };
