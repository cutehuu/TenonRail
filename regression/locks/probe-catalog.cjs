'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const cat = require('../../scripts/lib/tenonrail-probe-catalog.cjs');

async function run() {
  const root = repoRoot();
  const v = cat.validateCatalog(root);
  const lines = v.lines.slice();
  let ok = v.ok;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const settle = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-debug-settle.cjs'), 'utf8');
  pass('settle uses hookHasLayer not whole-file LAYER', /hookHasLayer/.test(settle) && /fillFilesForProbe/.test(settle));
  pass(
    'qa-change-gate registers probe on the changed file',
    /probeRegisteredOnFile/.test(fs.readFileSync(path.join(root, 'regression', 'local', 'qa-change-gate.cjs'), 'utf8'))
  );
  const extrasJs = fs.readFileSync(path.join(root, 'content', 'player-shell', 'fullPlayerStudyExtras.js'), 'utf8');
  const noSrtHintSrc = fs.readFileSync(path.join(root, 'content', 'player-shell', 'tenonrailPlayerNoSrtHint.js'), 'utf8');
  const extrasPhp = fs.readFileSync(path.join(root, 'api', 'work-extras.php'), 'utf8');
  pass('study.extras JS hook has layer fields', cat.hookHasLayer(extrasJs, 'study.extras'));
  pass('study.extras PHP hook has layer fields', cat.hookHasLayer(extrasPhp, 'study.extras'));
  pass(
    'work-extras empty id still accepts',
    /workId <= 0/.test(extrasPhp)
      && extrasPhp.indexOf('sdy_work_extras_accept($pdo, $userId, 0') !== -1
  );
  pass('work-extras db_connect is api/db_connect.php', extrasPhp.indexOf("__DIR__ . '/db_connect.php'") !== -1);
  const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs').bundle(root);
  pass('lyric.yinduiyi JS hook has layer fields', cat.hookHasLayer(noSrtHintSrc, 'lyric.yinduiyi')
      && cat.hookHasLayer(lyricsPanelSrc, 'lyric.yinduiyi')
      && (cat.hookHasLayer(fs.readFileSync(path.join(root, 'content', 'js', 'nativePlayerPush.js'), 'utf8'), 'lyric.yinduiyi')
        || cat.hookHasLayer(fs.readFileSync(path.join(root, 'content', 'js', 'tenonrailNativeColorLate.js'), 'utf8'), 'lyric.yinduiyi')));
  pass('yinDuiYi paragraphs split crlf like ypb-pc', (function () {
    var shared = '';
    try {
      shared = fs.readFileSync(path.join(root, 'content', 'js', 'tenonrailYinDuiYiSplit.js'), 'utf8');
    } catch (eShare) { /* ignore */ }
    return shared.indexOf('function yinDuiYiParagraphs') !== -1
      && shared.indexOf('\\r\\n') !== -1
      && lyricsPanelSrc.indexOf('SdyYinDuiYiSplit.splitAlignedSentences') !== -1;
  })());
  pass('lyric.split JS hook has layer fields', cat.hookHasLayer(lyricsPanelSrc, 'lyric.split'));
  pass('lyric.split PHP hook has layer fields', cat.hookHasLayer(fs.readFileSync(path.join(root, 'api', 'lyric-split.php'), 'utf8'), 'lyric.split'));
  pass(
    'extractAcceptNames sees bare accept',
    cat.extractAcceptNames("function leave(){ accept('random.page', extra); }").indexOf('random.page') >= 0
  );
  const o = cat.listOrphans(root);
  pass('no unregistered accept hooks', o.orphans.length === 0);
  pass(
    'query-crash-logs runs settle',
    /tenonrail-debug-settle\.cjs/.test(fs.readFileSync(path.join(root, 'scripts', 'query-crash-logs.cjs'), 'utf8'))
      && /spawnSync/.test(fs.readFileSync(path.join(root, 'scripts', 'query-crash-logs.cjs'), 'utf8'))
  );
  const cap = require('../../scripts/lib/tenonrail-capability-items.cjs').validate(root);
  cap.lines.forEach(function (l) { lines.push(l); });
  if (!cap.ok) ok = false;
  pass(
    'tenonrail-req-accept requires 闸 on bug reports',
    /pickSettle/.test(fs.readFileSync(path.join(root, 'scripts', 'tenonrail-req-accept.cjs'), 'utf8'))
      && /table\.kind === 'bug'/.test(fs.readFileSync(path.join(root, 'scripts', 'tenonrail-req-accept.cjs'), 'utf8'))
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/probe-catalog', run };
