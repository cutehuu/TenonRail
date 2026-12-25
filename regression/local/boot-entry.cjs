'use strict';

const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const { runCases } = require('../../scripts/boot-entry-cases.cjs');
const fs = require('fs');
const path = require('path');

function readRel(root, rel) {
  const abs = path.join(baseFor(root, rel), rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

function javaMethodBody(src, name) {
  const start = src.search(new RegExp('static\\s+\\w+\\s+' + name + '\\s*\\('));
  if (start < 0) return '';
  const brace = src.indexOf('{', start);
  if (brace < 0) return '';
  let n = 0;
  for (let i = brace; i < src.length; i += 1) {
    if (src[i] === '{') n += 1;
    else if (src[i] === '}') {
      n -= 1;
      if (n === 0) return src.slice(brace, i + 1);
    }
  }
  return '';
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;

  const cases = runCases();
  cases.lines.forEach((line) => lines.push(line));
  if (!cases.ok) ok = false;

  const javaRel = 'mobile/android/app/src/main/java/com/your-project/app/SdyBootEntry.java';
  const java = readRel(root, javaRel);
  if (java == null) {
    ok = false;
    lines.push('[FAIL] missing ' + javaRel);
    return { ok, lines };
  }

  if (/asset-index\.json/.test(java)) {
    lines.push('[OK] SdyBootEntry reads asset-index.json');
  } else {
    ok = false;
    lines.push('[FAIL] SdyBootEntry must contain asset-index.json');
  }

  const bundledBody = javaMethodBody(java, 'readBundledRev');
  if (bundledBody && /BUNDLED_ASSET_INDEX|asset-index\.json/.test(bundledBody) && !/ota-manifest/.test(bundledBody)) {
    lines.push('[OK] readBundledRev does not use ota-manifest');
  } else {
    ok = false;
    lines.push('[FAIL] readBundledRev must read asset-index only (no ota-manifest)');
  }

  const chooseBody = javaMethodBody(java, 'choose');
  /* 换锁 2026-10-21 主人确认：不再正锁 activeRev > bundledRev。开工后由 load-alloc-repair 禁止虚高枝。 */
  if (chooseBody && /otaRev\s*>=\s*bundledRev/.test(chooseBody)) {
    lines.push('[OK] choose uses otaRev >= bundledRev (disk true rev)');
  } else {
    ok = false;
    lines.push('[FAIL] choose must use otaRev >= bundledRev');
  }

  const main = readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java') || '';
  if (/registerPlugin\(SdyBootPlugin\.class\)/.test(main)) {
    lines.push('[OK] MainActivity registers SdyBootPlugin');
  } else {
    ok = false;
    lines.push('[FAIL] MainActivity must registerPlugin(SdyBootPlugin.class)');
  }
  if (/SdyBootEntry\.livingRoomServerPath/.test(main) && /setServerPath/.test(main) && !/ensureUpdated/.test(main)) {
    lines.push('[OK] MainActivity first load uses SdyBootEntry.setServerPath');
  } else {
    ok = false;
    lines.push('[FAIL] MainActivity must setServerPath(SdyBootEntry.livingRoomServerPath) and must not ensureUpdated');
  }
  const bootJs = readRel(root, 'mobile/www/bootstrap.js') || '';
  if (/TenonRailBoot/.test(bootJs) && /openLivingRoomFromGate/.test(bootJs) && !/function boot\([\s\S]*enterExistingApp/.test(bootJs)) {
    lines.push('[OK] gate accept/boot uses TenonRailBoot, not enterExistingApp');
  } else {
    ok = false;
    lines.push('[FAIL] bootstrap boot/accept must call openLivingRoomFromGate, not enterExistingApp');
  }
  if (/function showPrivacyGate\([\s\S]*gateEl\.hidden = false[\s\S]*hideNativeSplash/.test(bootJs)) {
    lines.push('[OK] privacy gate is shown before splash hide');
  } else {
    ok = false;
    lines.push('[FAIL] showPrivacyGate must unhide gate before hideNativeSplash');
  }
  if (/privacy-gate\.show/.test(bootJs) && /privacy-gate\.accept/.test(bootJs) && /privacy-gate\.decline/.test(bootJs) && /privacy-gate\.skip/.test(bootJs)) {
    lines.push('[OK] privacy gate accept probes hooked');
  } else {
    ok = false;
    lines.push('[FAIL] bootstrap must hook privacy-gate.show/accept/decline/skip');
  }
  if (/App\.exitApp/.test(bootJs)) {
    lines.push('[OK] privacy decline exits app');
  } else {
    ok = false;
    lines.push('[FAIL] privacy decline must call App.exitApp');
  }

  const gateHtml = readRel(root, 'mobile/www/index.html') || '';
  if (/id="privacy-decline">暂不使用</.test(gateHtml) && /id="privacy-accept">我同意</.test(gateHtml) && /《使用条款》/.test(gateHtml) && /《隐私政策》/.test(gateHtml) && !/同意并继续/.test(gateHtml) && !/<ul>/.test(gateHtml)) {
    lines.push('[OK] privacy gate is a compact dialog');
  } else {
    ok = false;
    lines.push('[FAIL] privacy gate html must be compact card with 暂不使用 / 我同意');
  }
  if (/max-width:\s*312px/.test(gateHtml) && /btn-decline[\s\S]*border-right/.test(gateHtml)) {
    lines.push('[OK] privacy sheet is a small split-button card');
  } else {
    ok = false;
    lines.push('[FAIL] privacy sheet css must stay a small dialog');
  }

  const webBody = javaMethodBody(java, 'toWebUrl');
  const stripBody = javaMethodBody(java, 'stripQueryHash');
  if (stripBody && /indexOf\('#'\)/.test(stripBody) && /indexOf\('\?'\)/.test(stripBody)) {
    lines.push('[OK] stripQueryHash peels hash then query');
  } else {
    ok = false;
    lines.push('[FAIL] stripQueryHash must peel # then ?');
  }
  if (webBody && /BUNDLED_PATH/.test(webBody) && !/\+\s*['"]\?/.test(webBody) && !/app\/tenonrail\/app\/your-project/.test(webBody)) {
    lines.push('[OK] toWebUrl bundled is literal, no query, no double path');
  } else {
    ok = false;
    lines.push('[FAIL] toWebUrl must use BUNDLED_PATH without ? or double app/tenonrail');
  }
  if (webBody && /FileUtils\.getPortablePath/.test(webBody)) {
    lines.push('[OK] toWebUrl uses Capacitor FileUtils.getPortablePath');
  } else {
    ok = false;
    lines.push('[FAIL] toWebUrl must call FileUtils.getPortablePath (not a hand-rolled file://)');
  }

  return { ok, lines };
}

module.exports = { name: 'local/boot-entry', run };
