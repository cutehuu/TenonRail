'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const js = fs.readFileSync(path.join(root, 'content', 'js', 'tenonrailCrashLog.js'), 'utf8');
  const php = fs.readFileSync(path.join(root, 'includes', 'tenonrail_crash_log.php'), 'utf8') + '\n' + fs.readdirSync(path.join(root, 'includes', 'crash-log')).filter(function (n) {
    return n.endsWith('.php');
  }).sort().map(function (n) {
    return fs.readFileSync(path.join(root, 'includes', 'crash-log', n), 'utf8');
  }).join('\n');
  const fv = fs.readFileSync(path.join(root, 'content', 'player-shell', 'fullPlayerView.js'), 'utf8');
  const studySheet = fs.readFileSync(path.join(root, 'content', 'player-shell', 'tenonrailPlayerStudySheet.js'), 'utf8');
  const extrasJs = fs.readFileSync(path.join(root, 'content', 'player-shell', 'fullPlayerStudyExtras.js'), 'utf8');
  const java = fs.readFileSync(path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'your-project', 'app', 'SdyCrashLogStore.java'), 'utf8');
  const settle = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-debug-settle.cjs'), 'utf8');
  const allow = fs.readFileSync(path.join(root, 'regression', 'local', 'accept-sample-allow.json'), 'utf8');
  const rule = fs.readFileSync(path.join(root, '.cursor', 'rules', 'crash-log-version.mdc'), 'utf8');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const q = fs.readFileSync(path.join(root, 'scripts', 'query-crash-logs.cjs'), 'utf8');
  pass('rule requires apk+ota columns', /app_version/.test(rule) && /ota_revision/.test(rule));
  /* K37-a-1 起「当前 OTA 号」不再读全局 __TENONRAIL_OTA_REVISION__，改读崩溃域门牌 crashPart('ota.revision')。
     判据本意不变：两个来源都要认（门牌/全局 ＋ 本地偏好键），只认一个就红。 */
  pass('otaRevision reads pref and global',
    (/__TENONRAIL_OTA_REVISION__/.test(js) || /crashPart\('ota\.revision'\)/.test(js)) && /tenonrail_ota_revision_v1/.test(js));
  const cmt = fs.readFileSync(path.join(root, 'content', 'player-shell', 'tenonrailPlayerWorkComments.js'), 'utf8');
  pass('click overlay still tagged in extra', /via === 'click'/.test(js) || /via: 'click'/.test(fv) || /via: 'click'/.test(cmt));
  pass('js accept fail-only persist', /function acceptIsFailReason/.test(js) && /if \(!acceptIsFailReason\(reason\)\)/.test(js));
  pass('js empty reason is fail', /extra\.reason \? String\(extra\.reason\) : 'fail'/.test(js));
  pass('php fill_versions on insert', /sdy_crash_log_fill_versions/.test(php) && /viaSkip === 'click'/.test(php));
  pass('php fill_versions skips extra.local code', /function sdy_crash_log_ver_blank/.test(php) && !/\$apk = \$local/.test(php));
  pass('js accept treats 0 as missing ver', /function missingVer\(v\)/.test(js) && /!missingVer\(extra\.apk\)/.test(js));
  pass('study extras click+overlay hooks', /via: 'click'/.test(extrasJs) && /via: 'overlay'/.test(extrasJs) && /reason: 'overlay'/.test(extrasJs));
  pass('study open click hook', /player\.study\.open/.test(studySheet) && /study-click/.test(studySheet));
  pass('query dump fills apk_asof ota_asof', /apk_asof/.test(q) && /ota_asof/.test(q) && /created_at <= \?/.test(q));
  pass('js samples fail-only not everyHit', /function acceptIsFailReason/.test(js) && !/var sampled = !everyHit/.test(js));
  pass('php skip only heartbeat', /sdy_crash_log_is_heartbeat/.test(php) && /discover\.feed/.test(php));
  pass('allowlist file has discover.feed', /discover\.feed/.test(allow));
  pass('java crash stamps ota pref', /otaRevision\(/.test(java) && /tenonrail_ota_revision_v1/.test(java));
  pass('js extra miss flags', /apkMiss/.test(js) && /otaMiss/.test(js));
  pass('php extra miss flags', /apkMiss/.test(php) && /otaMiss/.test(php));
  pass('named probe 0 rows undetermined', /点名探针窗内 0 行/.test(settle));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'crash-log-version', run: run };
