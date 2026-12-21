'use strict';

/**
 * 频道切换病毒库（纯函数，供 listing-switch-gate 与 ship-listing-mode 共用）
 * 挡住：只升一半号、只跑 vip 套件、可取消安装、壳落后仍热更、付费不写 flag=0、日常误切频道。
 */

// 判据单一来源：转调 tenonrail-shell-version.cjs（旧实现在此重复一份且只认三段号；第四刀升到 1.5.89.1 后下次升号会算不出）
function nextShellVersionName(name) {
  return require('./tenonrail-shell-version.cjs').nextShellVersionName(name);
}

function parseGradleVersion(src) {
  const codeM = /versionCode\s+(\d+)/.exec(String(src || ''));
  const nameM = /versionName\s+"([^"]+)"/.exec(String(src || ''));
  return {
    code: codeM ? codeM[1] : '',
    name: nameM ? nameM[1] : '',
  };
}

function parsePhpVersion(src) {
  const nameM = /'version_name'\s*=>\s*'([^']+)'/.exec(String(src || ''));
  const codeM = /'version_code'\s*=>\s*(\d+)/.exec(String(src || ''));
  return {
    code: codeM ? codeM[1] : '',
    name: nameM ? nameM[1] : '',
  };
}

function parseIronVersion(src) {
  const nameM = /versionName is ([\d.]+) and versionCode is (\d+)/.exec(String(src || ''));
  if (nameM) return { name: nameM[1], code: nameM[2] };
  const codeM = /versionCode\s+(\d+)/.exec(String(src || ''));
  const nameEsc = /versionName "1\\\.5\\\.(\d+)"/.exec(String(src || ''));
  return {
    code: codeM ? codeM[1] : '',
    name: nameEsc ? '1.5.' + nameEsc[1] : '',
  };
}

function versionsAligned(gradleSrc, phpSrc, ironSrc) {
  const g = parseGradleVersion(gradleSrc);
  const p = parsePhpVersion(phpSrc);
  const i = parseIronVersion(ironSrc);
  if (!g.code || !g.name || !p.code || !p.name) return false;
  if (g.code !== p.code || g.name !== p.name) return false;
  if (i.code && i.code !== g.code) return false;
  if (i.name && i.name !== g.name) return false;
  return true;
}

function shipRunsFullLocal(shipSrc) {
  const s = String(shipSrc || '');
  const hasRun = /run\.cjs/.test(s) && /['"]local['"]/.test(s) && /regression/.test(s);
  const onlyVip = /vip-pay-free-strip\.cjs['"]\)\.run/.test(s);
  return hasRun && !onlyVip;
}

function bumpRewritesAllLocks(shipSrc, libSrc) {
  const s = String(shipSrc || '');
  const lib = String(libSrc || '');
  // 号只由唯一入口写盘：切频道脚本必须转调 lib，四把锁的完整性由 lib 保证
  const delegates = /require\('\.\/lib\/tenonrail-shell-version\.cjs'\)/.test(s)
    && /sv\.bumpShell\(/.test(s)
    && !/function bumpShellVersion/.test(s)
    && !/writeFileSync\(gradlePath/.test(s)
    && !/writeFileSync\(phpPath/.test(s);
  const libCarriesLocks = /GRADLE_REL/.test(lib)
    && /PHP_REL/.test(lib)
    && /rewriteLockFile/.test(lib)
    && /mode === 'enforce'/.test(lib);
  return delegates && libCarriesLocks;
}

function paidWritesZeroFlag(shipSrc) {
  const s = String(shipSrc || '');
  return /writeFileSync\(FLAG,\s*on \? '1\\n' : '0\\n'/.test(s)
    || /writeFileSync\(FLAG, on \? '1\\n' : '0\\n'/.test(s)
    || /on \? '1\\n' : '0\\n'/.test(s);
}

function forceApkNoDismiss(apkGateSrc) {
  const s = String(apkGateSrc || '');
  /* 2026-11-14：锚点从文案「必须安装新版本」换成对话框 id —— 文案已软化为
     「当前版本已停止服务」，用文案当锚点会让判据随文案漂移。
     约束不变：对话框存在、且不许出现取消按钮 / dismiss 记忆键。 */
  return s.indexOf('tenonrail-apk-required-cancel') < 0
    && /tenonrail-apk-required-dialog/.test(s)
    && !/var skip = !!\(dismissed && !opts\.force\)/.test(s)
    && !/APK_DISMISS_KEY/.test(s);
}

function skipOtaWhenRequired(nativeSrc) {
  const s = String(nativeSrc || '').replace(/\r/g, '');
  if (!/skip-ota/.test(s)) return false;
  if (!/function stageOtaHotReload[\s\S]*apkGate\.required[\s\S]*return;[\s\S]*applyOtaDiskStay/.test(s)) {
    return false;
  }
  if (/needApk\)[\s\S]{0,220}ensureUpdated/.test(s) && /reason: 'continue'/.test(s)) {
    return false;
  }
  return true;
}

function stickyDaily(shipSrc, orchSrc) {
  const ship = String(shipSrc || '');
  const orch = String(orchSrc || '');
  if (!/延续本态|延续当前|channel-sticky/.test(ship)) return false;
  if (orch && /ship-listing-mode\.cjs/.test(orch)) return false;
  return true;
}

function deployHasListingFlag(deploySrc) {
  const s = String(deploySrc || '');
  return /tenonrail_listing_free\.php/.test(s)
    && /tenonrail_listing_free\.flag/.test(s)
    && /tenonrail_listing_refuse\.php/.test(s);
}

function packageHasListingCmds(pkgSrc) {
  const s = String(pkgSrc || '');
  return /ship:listing-free/.test(s) && /ship:listing-paid/.test(s)
    && /ship-listing-mode\.cjs free/.test(s)
    && /ship-listing-mode\.cjs paid/.test(s);
}

function switchForbidsOtaOnlyNext(shipSrc) {
  const s = String(shipSrc || '');
  return /deploy:fast/.test(s)
    && /禁止只 ota-only/.test(s)
    && !/下一步.*ota-only/.test(s);
}

function fnBody(src, name) {
  const s = String(src || '');
  const start = s.indexOf('function ' + name + '(');
  if (start < 0) return '';
  const open = s.indexOf('{', start);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const ch = s.charAt(i);
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return s.slice(open + 1, i);
    }
  }
  return '';
}

function callsInOrder(body, names) {
  let at = -1;
  for (let i = 0; i < names.length; i++) {
    const p = body.indexOf(names[i]);
    if (p < 0 || p <= at) return false;
    at = p;
  }
  return true;
}

/** 锚差异的每一行加减，都必须是成对 fact 锚。锚外多一个字就不许自动入库。 */
function factAnchorDiffOnly(diff) {
  const lines = String(diff || '').split(/\r?\n/);
  let saw = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const mark = line.charAt(0);
    if (mark !== '+' && mark !== '-') continue;
    if (line.indexOf('+++') === 0 || line.indexOf('---') === 0) continue;
    saw = true;
    if (!/<!--fact:[\w.]+-->[^<]*<!--\/fact-->/.test(line.slice(1))) return false;
  }
  return saw;
}

function shipMainOrder(shipSrc) {
  const body = fnBody(shipSrc, 'switchThenShip');
  if (!body) return false;
  return callsInOrder(body, [
    'writeFlag(',
    'bumpShellNumber()',
    'assertShellAligned()',
    'syncMirrors()',
    'commitSwitch()',
    'bumpClock()',
    'refreshDocFacts()',
    'commitFactAnchors()',
    'runSuite()',
    'deployRelease()',
  ]);
}

/** 修红后续发：同步、刷锚、全套、打包。这个函数里不许再写开关或升号。 */
function resumeShipOrder(shipSrc) {
  const body = fnBody(shipSrc, 'resumeShip');
  if (!body) return false;
  if (body.indexOf('bumpShellNumber') >= 0 || body.indexOf('writeFlag') >= 0) return false;
  if (!callsInOrder(body, [
    'syncMirrors()',
    'refreshDocFacts()',
    'commitFactAnchors()',
    'runSuite()',
    'deployRelease()',
  ])) return false;
  const dep = fnBody(shipSrc, 'deployRelease');
  if (!/deploy-release\.cjs/.test(dep)) return false;
  if (/promote_stable|ota_fast/.test(dep)) return false;
  return true;
}

function apkGateUsesLatestCode(apkGateSrc) {
  const s = String(apkGateSrc || '');
  if (/required_code/.test(s) && /apkGate\.required\s*=/.test(s)) {
    return /version_code/.test(s) && !/required\s*=\s*.*required_code/.test(s);
  }
  return /version_code/.test(s) && /remoteCode/.test(s);
}

module.exports = {
  nextShellVersionName,
  parseGradleVersion,
  parsePhpVersion,
  parseIronVersion,
  versionsAligned,
  shipRunsFullLocal,
  bumpRewritesAllLocks,
  paidWritesZeroFlag,
  forceApkNoDismiss,
  skipOtaWhenRequired,
  stickyDaily,
  deployHasListingFlag,
  packageHasListingCmds,
  switchForbidsOtaOnlyNext,
  shipMainOrder,
  resumeShipOrder,
  factAnchorDiffOnly,
  apkGateUsesLatestCode,
};
