'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 闸①对账账本（CRASH-M3-FIX）。真读：manifest＋对账器＋两套栈夹具。
   防：!/return String(sig.exception).indexOf(String(fp.exception)) >= 0;/；防：!/status": "ignored"/；防：!/log_table === 'console'/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-crash-fingerprint.cjs');

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }

function fixtureKnown() {
  return [{
    id: 1, created_at: '2026-10-31 21:05:20', user_id: 1, app_version: '2.0.6', ota_revision: '1793421058',
    log_table: 'crash', source: 'android', level: 'crash', message: 'java.lang.IllegalStateException',
    stack: 'java.lang.IllegalStateException\n  at androidx.media3.common.util.Assertions.checkState(Assertions.java:85)\n  at androidx.media3.session.PlayerInfo$Builder.build(PlayerInfo.java:381)\n  at androidx.media3.session.MediaSessionImpl$PlayerListener.onTimelineChanged(MediaSessionImpl.java:1565)'
  }];
}
function fixtureUnknown() {
  return [{
    id: 2, created_at: '2026-11-02 09:00:00', user_id: 9, app_version: '2.0.7', ota_revision: '1799999999',
    log_table: 'crash', source: 'android', level: 'crash', message: 'java.lang.IndexOutOfBoundsException',
    stack: 'java.lang.IndexOutOfBoundsException\n  at com.tenonrail.app.MadeUpFrame(MadeUpFrame.java:1)\n  at com.tenonrail.app.MadeUpCaller.run(MadeUpCaller.java:2)'
  }];
}
function fixtureNotCrash() {
  return [
    { id: 3, created_at: '2026-11-01 09:00:00', user_id: 9, log_table: 'crash', source: 'console', level: 'error', message: 'Failed to load IMG https://example.com/x.png', stack: '' },
    { id: 4, created_at: '2026-11-01 09:00:01', user_id: 9, log_table: 'accept', source: 'accept', level: 'error', message: '[accept] playlist.book-tab dot', stack: 'at whatever Thing (x.js:1)' }
  ];
}

async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const manifestText = read('regression/manifests/crash-fingerprints.json');
  const manifest = JSON.parse(manifestText);
  const toolText = read('scripts/tenonrail-crash-fingerprint.cjs');
  const sessionText = read('mobile/android/app/src/main/java/com/your-project/app/SdySessionPlayer.java');
  const keepText = read('mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java');

  pass('C1 manifest 形状合规', tool.validateManifest(manifest).length === 0);
  const m3 = manifest.fingerprints.filter(function (x) { return x.id === 'FP-M3-PLAYERINFO-INDEX'; })[0];
  pass('C2 本刀指纹已登记且带链', !!m3 && m3.fix === 'CRASH-M3-FIX'
    && m3.frame === 'androidx.media3.session.PlayerInfo$Builder.build(PlayerInfo.java:381)'
    && m3.chain[0] === 'androidx.media3.common.util.Assertions.checkState(Assertions.java:85)'
    && !!m3.firstSeen && !!m3.evidence);
  const evidenceRoot=require('../../scripts/lib/tenonrail-paths.cjs').projectHome(m3.evidenceProject);
  const evidence=require('../../scripts/lib/tenonrail-project-git.cjs').gitAt(evidenceRoot,['rev-parse','--verify',m3.evidence]);
  pass('已撤稿的原证可由登记产品的提交及原路径定位，且 blob 一致',m3.evidenceProject==='your-project'
    && /^[0-9a-f]{40}:docs\/wip\/_drafts\/.+\.md$/.test(m3.evidence)
    && evidence.status===0 && evidence.stdout.trim()===m3.evidenceBlob);
  /* C2b＝收口态的凭据形状（CRASH-AVD-EVID 2026-11-02）：翻 fixed 必须带对账窗＋窗内带栈行读数
     ＋「只证到 686 内测、现网仍是 685」这条范围声明。裸翻状态由 C10 拦（缺 verifiedAt）。 */
  pass('C2b fixed 态带对账窗、窗内读数与范围声明', m3.status === 'fixed' && !!m3.verifiedAt
    && String(m3.verifiedWindow || '').indexOf('2026-11-02 03:29:43') >= 0
    && String(m3.verifiedReadings || '').indexOf('带栈行 0 条') >= 0
    && String(m3.verifiedScope || '').indexOf('内测未发货') >= 0);
  const kn = tool.judge(fixtureKnown(), manifest);
  pass('C3 已知栈⇒零未知', kn.fails.length === 0 && kn.unknown.length === 0 && kn.known.length === 1 && kn.known[0].hits === 1);
  const un = tool.judge(fixtureUnknown(), manifest);
  pass('C4 未登记栈⇒红并点名', un.unknown.length === 1 && un.unknown[0].exception.indexOf('IndexOutOfBoundsException') >= 0
    && un.unknown[0].top === 'com.tenonrail.app.MadeUpFrame(MadeUpFrame.java:1)');
  pass('C5 IMG 空栈与 accept 行不算崩溃', tool.crashRows(fixtureNotCrash()).length === 0);
  const mixed = tool.judge(fixtureKnown().concat(fixtureNotCrash()), manifest);
  pass('C6 混窗里只数带栈的 crash 行', mixed.total === 1 && mixed.known.length === 1);
  const realWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = function () { return true; };
  const missingDump = tool.main(['--dump=definitely-not-here-0000.json']);
  process.stdout.write = realWrite;
  pass('C7 缺对账件⇒退 2（不是 0）', missingDump === 2);
  pass('C8 manifest 空⇒判据红', tool.validateManifest({ version: 1, fingerprints: [] }).length > 0
    && tool.validateManifest({ version: 2, fingerprints: [{ id: 'X' }] }).length > 0);
  const dup = JSON.parse(JSON.stringify(manifest));
  dup.fingerprints.push(JSON.parse(JSON.stringify(dup.fingerprints[0])));
  pass('C9 负向：id 重复红', tool.validateManifest(dup).filter(function (x) { return x.indexOf('id 重复') >= 0; }).length === 1);
  const fakeFixed = JSON.parse(JSON.stringify(manifest));
  fakeFixed.fingerprints[0].status = 'fixed';
  delete fakeFixed.fingerprints[0].verifiedAt;
  pass('C10 负向：标 fixed 没凭据红', tool.validateManifest(fakeFixed).filter(function (x) { return x.indexOf('verifiedAt') >= 0; }).length === 1);
  pass('C11 状态白名单不含 ignored/wontfix', tool.STATES.indexOf('ignored') < 0 && tool.STATES.indexOf('wontfix') < 0);
  pass('C12 套件已注册', read('regression/run.cjs').indexOf("require('./local/crash-fingerprint-ledger.cjs'),") >= 0
    && read('regression/ci-subset.json').indexOf('regression/local/crash-fingerprint-ledger.cjs') >= 0);
  pass('C13 崩溃刀两收口点在位', sessionText.indexOf('snap < super.getMediaItemCount()') >= 0
    && keepText.indexOf('safeQueueIndex(queue,') >= 0);
  pass('L2 禁只看异常名就当已知', !/return String\(sig\.exception\)\.indexOf\(String\(fp\.exception\)\) >= 0;/.test(toolText));
  pass('L2 禁把新栈标成 ignored 洗白', !/"status": "ignored"/.test(manifestText));
  pass('L2 禁把 console 行当崩溃', !/log_table === 'console'/.test(toolText));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/crash-fingerprint-ledger', run: run };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
