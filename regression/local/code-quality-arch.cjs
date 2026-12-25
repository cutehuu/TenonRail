'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 代码质量健康态（全仓尺，第一块锁原生页组件化）。
 * 未开刀：禁继续变差。开刀后：锁注册表/零件。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function statusLine(md) {
  return (md.match(/^状态：.*$/m) || [])[0] || '';
}

function knifeOpen(md, letter) {
  const s = statusLine(md);
  return s.indexOf('未开刀') < 0
    && s.indexOf('刀 ' + letter) >= 0
    && /已开/.test(s);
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

  const rule = read('.cursor/rules/tenonrail-code-quality.mdc');
  const plan = read('docs/鲁班锁-原生页组件化实施方案.md');
  const bg = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerBg.java');
  const chrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java');
  const attach = read('content/js/nativePlayerAttach.js');
  const enter = read('content/js/tenonrailNativePlayer.js');
  const scan = read('scripts/tenonrail-quality-scan.cjs');
  const baseline = read('regression/domains/quality-scan/quality-baseline.json');
  const composeGate = read('regression/local/native-page-compose.cjs');

  pass('quality rule alwaysApply', /alwaysApply:\s*true/.test(rule));
  pass('quality rule has Q-REG..Q-RATCHET',
    /Q-REG/.test(rule) && /Q-PART/.test(rule) && /Q-KIND/.test(rule)
    && /Q-OWNER/.test(rule) && /Q-BRIDGE/.test(rule) && /Q-MOVE/.test(rule)
    && /Q-RATCHET/.test(rule) && /Q-PEEL/.test(rule));
  pass('quality rule has Q-ADD 改码规范',
    /Q-ADD/.test(rule) && /改码规范/.test(rule)
    && fs.existsSync(path.join(baseFor(repoRoot(), 'docs', '鲁班锁-改码规范.md'), 'docs', '鲁班锁-改码规范.md')));
  pass('quality rule has Q-FAN Q-CONTRACT Q-EMPTY',
    /Q-FAN/.test(rule) && /Q-CONTRACT/.test(rule) && /Q-EMPTY/.test(rule));
  pass('compose plan names health standard', /健康态标准/.test(plan) && /SdyChromePart/.test(plan));
  pass('line ratchet still in scan', /代码质量下降：/.test(scan) && /--write-baseline/.test(scan));
  pass('quality baseline file present', /"version": 1/.test(baseline) && /"files":/.test(baseline));
  pass('compose gate still listed', /PAGE_STATIC_METHOD_MAX|KIND_ROWS|SdyNativeBg/.test(composeGate)
    && /native-page-compose/.test(read('regression/run.cjs')));

  const detachN = (bg.match(/\.I\.detach\(/g) || []).length;
  const BG_DETACH_MAX = 54;
  if (knifeOpen(plan, 'A')) {
    pass('Q-REG knife A ALL table', /SdyNativeBg\[\]\s+ALL/.test(bg) || /static final SdyNativeBg\[\] ALL/.test(bg));
    pass('Q-REG knife A apply no per-kind detach list', detachN <= 8);
  } else {
    pass('Q-REG bg detach count must not grow', detachN > 0 && detachN <= BG_DETACH_MAX);
  }

  const parts = read('mobile/android/app/src/main/java/com/your-project/app/SdyChromeParts.java');
  const partIf = read('mobile/android/app/src/main/java/com/your-project/app/SdyChromePart.java');
  /* 未开刀态的防退化读数：Chrome 里 pinCloud 出现次数。da8f452f0 把这两行换成了刀 B 的断言，
     却留下 knife D 的 else 分支仍在引用 ⇒ 该提交起，只要方案档读不到（knifeOpen 恒 false）就抛
     ReferenceError，整把套件连红都报不出来。补回定义，恢复原意（PIN_MAX 6 与 a10fddf9c 一致）。 */
  const pinN = (chrome.match(/pinCloud/g) || []).length;
  const PIN_MAX = 6;
  if (knifeOpen(plan, 'B')) {
    pass('Q-PART knife B SdyChromePart + ALL',
      /void apply\(SdyNativePlayerSession s\)/.test(partIf) && /SdyChromePart\[\] ALL/.test(parts));
  }
  if (knifeOpen(plan, 'D')) {
    pass('Q-PART knife D no pinCloudStudy in Chrome', !/static void pinCloudStudy\(/.test(chrome));
  } else {
    pass('Q-PART chrome pinCloud count must not grow', pinN > 0 && pinN <= PIN_MAX);
  }

  pass('Q-KIND miss still refuses fillColumnPage',
    /chrome kind miss: do not call fillColumnPage/.test(chrome));
  pass('Q-BRIDGE two JS registries',
    /var ATTACH_MODS = \[/.test(attach) && /var ACCEPT_MODS = \[/.test(attach));
  pass('Q-BRIDGE no ViaPlugin', !/ViaPlugin/.test(enter) && !/ViaPlugin/.test(attach));
  pass('Q-BRIDGE attach no with(env)', !/with\s*\(\s*env\s*\)/.test(attach));

  pass('Q-FAN bg dispatcher has no Chrome', !/SdyPlayerChrome/.test(bg));
  pass('Q-FAN Chrome has no Bg impl',
    !/SdyPlayerBg/.test(chrome) && !/SdyFogBg/.test(chrome) && !/SdyGifBg/.test(chrome));
  const javaDir = path.join(baseFor(repoRoot(), 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'your-project', 'app'), 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'your-project', 'app');
  const CHROME_FANS = {
    'SdyPlayerProbeLayout.java': 1,
    'SdyPageVisual.java': 1,
    'SdyOverlayMetrics.java': 1,
    'SdyActionChrome.java': 1,
    'SdyPageLayout.java': 1,
    'SdyFxChrome.java': 1,
    'SdyLockChrome.java': 1,
    'SdyLyricClicks.java': 1,
    'SdyCloudIcons.java': 1,
  };
  const extraFans = [];
  const bgChrome = [];
  fs.readdirSync(javaDir).forEach(function (name) {
    if (!/\.java$/.test(name)) return;
    const src = read('mobile/android/app/src/main/java/com/your-project/app/' + name);
    if (name !== 'SdyPlayerChrome.java' && /SdyPlayerChrome/.test(src) && !CHROME_FANS[name]) {
      extraFans.push(name);
    }
    if (/Bg\.java$/.test(name) && name !== 'SdyPlayerBg.java' && /SdyPlayerChrome/.test(src)) {
      bgChrome.push(name);
    }
  });
  pass('Q-FAN Chrome 依赖名单不准变长', extraFans.length === 0);
  if (extraFans.length) lines.push('[FAIL] extra Chrome fans: ' + extraFans.join(','));
  pass('Q-FAN *Bg.java 不许依赖 Chrome', bgChrome.length === 0);

  const page = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java');
  const enterJs = read('content/js/nativePlayerEnter.js');
  const hostJs = read('content/js/nativePlayerHost.js');
  pass('Q-CONTRACT show arity frozen',
    /static void show\(Activity activity, String title, String artist, String cuesJson, boolean timed,/.test(page)
    && /boolean pinyin, boolean translation, boolean hasPinyin, boolean hasTrans\)/.test(page));
  pass('Q-CONTRACT enter reasons frozen',
    /reason: !spec.nativeUi \? 'not-native' : 'no-plugin'/.test(enterJs)
    && /reason: 'no-track'/.test(enterJs)
    && /reason: 'open-failed'/.test(enterJs));
  pass('Q-CONTRACT panel.hidden true/false',
    /panel\.hidden = true/.test(hostJs) && /SdyStateWrite\.reveal\(panel\)/.test(hostJs));
  pass('Q-EMPTY kind miss is failure branch',
    /chrome kind miss: do not call fillColumnPage/.test(chrome));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'code-quality-arch', run };
