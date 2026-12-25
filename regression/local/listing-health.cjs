'use strict';

/**
 * 上架体检实施方案 · 日常闸。
 * daily：缺口记 [PENDING]，不红。刀 A–I 已落地。
 * 某一刀闭环：node regression/local/listing-health.cjs <刀号> 必须 [OK]，不许 PENDING。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function readRel(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return '';
  return fs.readFileSync(abs, 'utf8');
}

function stripJsComments(src) {
  return String(src || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function gitignoreBlocksAccessKey(src) {
  return /AccessKey\.csv/.test(src || '') || /\*\*\/AccessKey\.csv/.test(src || '');
}

function privacyDisclosesFollowMic(privacy) {
  const p = privacy || '';
  if (/不使用麦克风|不采集麦克风/.test(p)) return false;
  return /麦克风/.test(p) && /跟读/.test(p) && /RECORD_AUDIO/.test(p);
}

function collectDisclosesFollowMic(collect) {
  const c = collect || '';
  if (/不采集麦克风/.test(c)) return false;
  return /麦克风/.test(c) && /跟读/.test(c);
}

function termsDisclosesFollowMic(terms) {
  const t = terms || '';
  if (/不使用麦克风|不采集麦克风/.test(t)) return false;
  return /麦克风/.test(t) && /跟读/.test(t);
}

function knife1RejectsNegation(gateSrc) {
  return /不使用麦克风/.test(gateSrc || '') && /fail\(/.test(gateSrc || '');
}

function micFeatureOptional(manifest) {
  const m = manifest || '';
  if (/android\.hardware\.microphone[\s\S]{0,120}android:required="true"/.test(m)) return false;
  return /<uses-feature\b[^>]*android:name="android\.hardware\.microphone"[^>]*android:required="false"/i.test(m)
    || /<uses-feature\b[^>]*android:required="false"[^>]*android:name="android\.hardware\.microphone"/i.test(m);
}

function micPermString(strings) {
  const s = strings || '';
  return /tenonrail_perm_mic/.test(s) && /跟读/.test(s) && /麦克风|录音/.test(s);
}

function knife8MaterialsFollowMic(review) {
  const r = review || '';
  if (/无麦克风/.test(r) && /权限说明/.test(r)) return false;
  return /跟读/.test(r) && /RECORD_AUDIO/.test(r) && /required=false/.test(r);
}

function deployListsPayCheck(deploySrc, hotSrc) {
  return /pay\/check\.php/.test(deploySrc || '') && /pay\/check\.php/.test(hotSrc || '');
}

function legalHasBeian(privacy, terms, download) {
  return /冀ICP备2025133062/.test(privacy || '')
    && /冀ICP备2025133062/.test(terms || '')
    && /冀ICP备2025133062/.test(download || '');
}

function knifeA(root, lines, fail, mode) {
  const privacy = readRel(root, 'legal/privacy.html');
  const collect = readRel(root, 'legal/collect.html');
  const terms = readRel(root, 'legal/terms.html');
  const manifest = readRel(root, 'mobile/android/app/src/main/AndroidManifest.xml');
  const gate = readRel(root, 'regression/local/store-listing-gates.cjs');
  const hasMic = /android\.permission\.RECORD_AUDIO/.test(manifest);
  const started = hasMic && /不使用麦克风/.test(privacy);
  const ok = hasMic
    && privacyDisclosesFollowMic(privacy)
    && collectDisclosesFollowMic(collect)
    && termsDisclosesFollowMic(terms)
    && knife1RejectsNegation(gate);
  if (mode === 'daily' && started && !ok) {
    lines.push('[PENDING] knifeA privacy still says 不使用麦克风 while Manifest has RECORD_AUDIO（政策未写跟读麦克风）');
    return;
  }
  if (ok) {
    lines.push('[OK] knifeA privacy/collect/terms disclose follow-read mic; knife1 rejects 不使用麦克风');
  } else {
    fail('knifeA legal must disclose 跟读/RECORD_AUDIO and must not say 不使用麦克风');
  }
}

function knifeB(root, lines, fail, mode) {
  const manifest = readRel(root, 'mobile/android/app/src/main/AndroidManifest.xml');
  const strings = readRel(root, 'mobile/android/app/src/main/res/values/strings.xml');
  const review = readRel(root, 'docs/鲁班锁-APP上架审查方案.md');
  const gate = readRel(root, 'content/js/tenonrailNativeApp.js')
    + readRel(root, 'content/js/tenonrailApkGate.js');
  const hasMic = /android\.permission\.RECORD_AUDIO/.test(manifest);
  const started = hasMic && !micFeatureOptional(manifest);
  const apkGateKept = /function resolveApkRequired/.test(gate);
  const ok = hasMic
    && micFeatureOptional(manifest)
    && micPermString(strings)
    && knife8MaterialsFollowMic(review)
    && apkGateKept;
  if (mode === 'daily' && started && !ok) {
    lines.push('[PENDING] knifeB Manifest has RECORD_AUDIO but no microphone required=false（平板会被麦必选过滤）');
    return;
  }
  if (ok) {
    lines.push('[OK] knifeB microphone required=false; tenonrail_perm_mic; knife8 materials follow-read mic; apkGate kept');
  } else {
    fail('knifeB must add uses-feature microphone required=false, tenonrail_perm_mic, knife8 仅跟读, and must keep RECORD_AUDIO/apkGate');
  }
}

function knifeC(root, lines, fail, mode) {
  const gi = readRel(root, '.gitignore');
  const ok = gitignoreBlocksAccessKey(gi);
  if (mode === 'daily' && !ok) {
    lines.push('[PENDING] knifeC AccessKey.csv not gitignored（密钥文件未忽略）');
    return;
  }
  if (ok) lines.push('[OK] knifeC gitignore blocks AccessKey.csv');
  else fail('knifeC .gitignore must mention AccessKey.csv');
}

function knifeD(root, lines, fail, mode) {
  const deploy = readRel(root, 'scripts/deploy-native-app-server.cjs');
  const hot = readRel(root, 'regression/manifests/web-hotfiles.cjs');
  const vipJs = readRel(root, 'content/js/tenonrailVipPay.js');
  const listed = deployListsPayCheck(deploy, hot);
  const vipOk = /pay\/vip\.php/.test(vipJs) && !/contentApiBase\s*\+\s*['"]\/pay/.test(vipJs);
  const ok = listed && vipOk;
  if (mode === 'daily' && !ok) {
    lines.push('[PENDING] knifeD pay/check.php not in DEPLOY_FILES and web-hotfiles（仓库有、线上 nginx HTML 404）');
    return;
  }
  if (ok) lines.push('[OK] knifeD pay/check.php in DEPLOY_FILES + web-hotfiles; vip stays /pay/vip.php');
  else fail('knifeD must list pay/check.php in DEPLOY_FILES and web-hotfiles');
}

function knifeE(root, lines, fail, mode) {
  const privacy = readRel(root, 'legal/privacy.html');
  const terms = readRel(root, 'legal/terms.html');
  const download = readRel(root, 'download/index.html');
  const debt = readRel(root, 'regression/locks/legal-web-debt.cjs');
  const ok = legalHasBeian(privacy, terms, download) && !/checkNot\(/.test(debt);
  if (mode === 'daily' && !ok) {
    lines.push('[PENDING] knifeE ICP 冀ICP备2025133062 not on legal/download（备案号空）');
    return;
  }
  if (ok) lines.push('[OK] knifeE 冀ICP备2025133062 on privacy/terms/download; debt lock flipped');
  else fail('knifeE must print 冀ICP备2025133062 and stop checkNot-ing it');
}

function knifeF(root, lines, fail, mode) {
  const review = readRel(root, 'docs/鲁班锁-APP上架审查方案.md');
  const privacy = readRel(root, 'legal/privacy.html');
  const terms = readRel(root, 'legal/terms.html');
  const paidPrivacy = readRel(root, 'legal/paid/privacy.html');
  const paidTerms = readRel(root, 'legal/paid/terms.html');
  const started = /商店粘贴稿/.test(review);
  const ok = started
    && /听读/.test(review)
    && /14/.test(review)
    && /注销/.test(review)
    && /不是应用商店内购|无商店内购/.test(review)
    && /仅跟读/.test(review)
    && /软著认 000556723/.test(review)
    && /2026SA0148951/.test(review)
    && /软著认 000556723/.test(privacy)
    && /2026SA0148951/.test(privacy)
    && /软著认 000556723/.test(terms)
    && /2026SA0148951/.test(terms)
    && /不满 14 周岁不单独注册/.test(privacy)
    && /不满 14 周岁不单独注册/.test(terms)
    && /不满 14 周岁不单独注册/.test(paidPrivacy)
    && /不满 14 周岁不单独注册/.test(paidTerms)
    && !/不面向 14 周岁/.test(privacy)
    && !/不面向 14 周岁/.test(terms)
    && !/不面向 14 周岁/.test(paidPrivacy)
    && !/不面向 14 周岁/.test(paidTerms);
  if (mode === 'daily' && !started) {
    lines.push('[PENDING] knifeF 商店粘贴稿未写（第 5 轮未写）');
    return;
  }
  if (ok) lines.push('[OK] knifeF store paste + legal pages: 听读/不满14周岁不单独注册/注销/无内购/仅跟读/软著000556723/认证2026SA0148951');
  else fail('knifeF 商店粘贴稿与隐私/协议页 must list 听读、不满14周岁不单独注册、注销、无商店内购、仅跟读、软著认000556723、认证号2026SA0148951，不得写不面向14周岁或社区完善');
}

function knifeG(root, lines, fail, mode) {
  const php = readRel(root, 'includes/tenonrail_app_version.php');
  const strings = readRel(root, 'mobile/android/app/src/main/res/values/strings.xml');
  const code = /'version_code'\s*=>\s*(\d+)/.exec(php);
  const gone = !/'required_code'\s*=>/.test(php);
  const living = /tenonrail_remote_url/.test(strings) && /https:\/\/songdu\.yun\//.test(strings) && !/songduke\.com\/index\.php/.test(strings);
  const started = /tenonrail_remote_url/.test(strings);
  const ok = !!(code && gone && living);
  if (mode === 'daily' && started && !ok) {
    lines.push('[PENDING] knifeG 仍写 required_code 或 tenonrail_remote_url 仍是总站 index.php');
    return;
  }
  if (ok) lines.push('[OK] knifeG 不再写 required_code；tenonrail_remote_url is living room');
  else fail('knifeG must drop required_code and point tenonrail_remote_url at example.invalid not index.php');
}

function knifeH(root, lines, fail, mode) {
  const lyrics = stripJsComments(readRel(root, 'content/player-shell/lyricClockPulse.js'));
  const clock = stripJsComments(
    readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyNativePlayerClock.java')
    + readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/SdyLyricClockAccept.java')
  );
  const webOk = /lyric\.clock/.test(lyrics) && /randomSkip/.test(lyrics);
  const appOk = /lyric\.clock/.test(clock) && /randomSkip/.test(clock);
  const ok = webOk && appOk;
  if (mode === 'daily' && !ok) {
    lines.push('[PENDING] knifeH 字幕不跟进度（no lyric.clock layer fields）');
    return;
  }
  if (ok)     lines.push('[OK] knifeH lyric.clock + randomSkip on web lyricClockPulse and App Clock');
  else fail('knifeH must add lyric.clock extras (nCue/timed/idx/randomSkip) on both lyricClockPulse.js and SdyNativePlayerClock.java');
}

function knifeI(root, lines, fail, mode) {
  const catalog = readRel(root, 'skins/catalog.json');
  const packUrl = readRel(root, 'content/js/tenonrailThemePackUrl.js');
  const engine = readRel(root, 'content/js/tenonrailThemeEngine.js');
  const reg = readRel(root, 'content/player-shell/mode/playerModeRegistry.js');
  const sheet = readRel(root, 'content/player-shell/mode/playerModeSheet.js');
  const ossPack = /aliyuncs\.com|oss-cn-/.test(catalog) || /ossBuildSignedUrl/.test(packUrl);
  const fullFetch = /fetchPackBuffer\(/.test(engine) && !/var packUrl = String\(item\.pack[^;]+split\('\?'\)/.test(engine);
  const skipClosedSuccess = /if \(!playerSurfaceOpen\(\)\) \{\s*return true;/.test(reg);
  const swallowFalse = /enterNativeIfOpen\(id, toOwner\)\.then\(function \(\) \{ return true; \}/.test(reg);
  const nativeEnterStillTrue = /reason:\s*'native-enter'[\s\S]{0,2000}return true;/.test(reg);
  const noForce = /registry\.setMode\(id\)/.test(sheet);
  const ok = ossPack && fullFetch && !skipClosedSuccess && !swallowFalse && !nativeEnterStillTrue && !noForce;
  if (mode === 'daily' && !ok) {
    if (!ossPack) lines.push('[PENDING] knifeI 样式包仍走源站');
    if (skipClosedSuccess) lines.push('[PENDING] knifeI 去看看未切皮肤（native-skip-closed still success）');
    if (swallowFalse) lines.push('[PENDING] knifeI 去看看未切皮肤（applyMode swallows enterNativeIfOpen false）');
    if (nativeEnterStillTrue) lines.push('[PENDING] knifeI 去看看未切皮肤（enterOwner native-enter still return true）');
    if (noForce) lines.push('[PENDING] knifeI 去看看未切皮肤（setMode(id) has no force）');
    if (!fullFetch) lines.push('[PENDING] knifeI fetch still strips query before GET');
    return;
  }
  if (ok) lines.push('[OK] knifeI OSS pack host + skip-closed not success');
  else fail('knifeI must put packs on OSS and must not treat native-skip-closed as switched');
}

const KNIVES = { A: knifeA, B: knifeB, C: knifeC, D: knifeD, E: knifeE, F: knifeF, G: knifeG, H: knifeH, I: knifeI };
const ALL = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];

function runKnives(root, mode, which) {
  const lines = [];
  let ok = true;
  function fail(msg) {
    ok = false;
    lines.push('[FAIL] ' + msg);
  }
  const listing = readRel(root, 'docs/鲁班锁-上架体检实施方案.md');
  const god = readRel(root, 'docs/鲁班锁-上帝类按域整理实施方案.md');
  if (/先本方案，后上帝类/.test(listing) && /先做上架体检/.test(god)) {
    lines.push('[OK] listing health before god-class A–C');
  } else {
    fail('listing before god-class: 上架体检须写先本方案，后上帝类；上帝类须写先做上架体检');
  }
  which.forEach((id) => {
    KNIVES[id](root, lines, fail, mode);
  });
  return { ok, lines };
}

async function run() {
  return runKnives(repoRoot(), 'daily', ALL);
}

function main() {
  const arg = String(process.argv[2] || '').toUpperCase();
  let result;
  if (arg === 'ALL') {
    result = runKnives(repoRoot(), 'strict', ALL);
  } else if (KNIVES[arg]) {
    result = runKnives(repoRoot(), 'strict', [arg]);
  } else {
    result = runKnives(repoRoot(), 'daily', ALL);
  }
  (result.lines || []).forEach((line) => console.log(line));
  if (!result.ok) process.exitCode = 1;
}

if (require.main === module) {
  main();
}

module.exports = { name: 'local/listing-health', run };
