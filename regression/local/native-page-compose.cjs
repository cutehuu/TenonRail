'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 原生页组件化：未开刀只锁现网接口与正门；刀 A 起把 Bg.apply 改成 ALL 注册表时同步改本闸。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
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

  const plan = read('docs/鲁班锁-原生页组件化实施方案.md');
  const bgIf = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativeBg.java');
  const bg = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerBg.java');
  const chrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerChrome.java');
  const layout = read('mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java');
  const session = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java');
  const page = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java');
  const attach = read('content/js/nativePlayerAttach.js');
  const enter = read('content/js/tenonrailNativePlayer.js');
  const plugin = read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java');

  pass('compose plan exists', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('compose plan knives A-G', /刀 A/.test(plan) && /刀 G/.test(plan));
  pass('SdyNativeBg attach/detach/setLand/setCoverHex',
    /void attach\(View overlay, String hex\)/.test(bgIf)
    && /void detach\(\)/.test(bgIf)
    && /void setLand\(boolean on\)/.test(bgIf)
    && /void setCoverHex\(String hex\)/.test(bgIf));
  pass('SdyPlayerBg.of + apply', /static SdyNativeBg of\(/.test(bg) && /static void apply\(\)/.test(bg));
  pass('Chrome KIND_ROWS miss 不调 fillColumnPage',
    /KIND_ROWS/.test(chrome) && /chrome kind miss: do not call fillColumnPage/.test(chrome));
  pass('PageLayout parkGoneChrome + adoptInto',
    /static void parkGoneChrome/.test(layout) && /static void adoptInto/.test(layout));
  pass('Session.current LIVE', /static SdyNativePlayerSession current\(\)/.test(session) && /LIVE/.test(session));
  pass('Page Plugin 入口 show/updateTrack/hide/pageView',
    /static void show\(/.test(page)
    && /static void updateTrack\(/.test(page)
    && /static void hide\(/.test(page)
    && /static <T extends View> T pageView\(/.test(page));
  pass('attach ATTACH_MODS + ACCEPT_MODS',
    /var ATTACH_MODS = \[/.test(attach) && /var ACCEPT_MODS = \[/.test(attach));
  pass('JS 正门 attach/enterNativeSurface',
    /function attach\(/.test(enter) && /function enterNativeSurface\(/.test(enter));
  pass('无 ViaPlugin', !/ViaPlugin/.test(enter) && !/ViaPlugin/.test(attach));
  pass('PlayerUiPlugin 仍调 Page.show', /SdyNativePlayerPage\.show/.test(plugin) || /NativePlayerPage\.show/.test(plugin));

  const statusLine = (plan.match(/^状态：.*$/m) || [])[0] || '';
  const planOpenA = /刀 A/.test(statusLine) && /已开/.test(statusLine) && !/未开刀/.test(statusLine);
  const planOpenB = /刀 B/.test(statusLine) && /已开/.test(statusLine);
  const planOpenD = /刀 D/.test(statusLine) && /已开/.test(statusLine);
  const planOpenG = /刀 G/.test(statusLine) && /已开/.test(statusLine);
  if (planOpenA) {
    pass('刀 A 后 Bg ALL 注册表', /static final SdyNativeBg\[\] ALL/.test(bg) || /SdyNativeBg\[\] ALL/.test(bg));
    pass('刀 A 后 apply 禁止 per-kind detach 清单', !/if \(spec\.usesFog\(\)\) \{[\s\S]*SdyGifBg\.I\.detach/.test(bg));
  } else {
    pass('未开刀 A：of() 仍按 usesFog 等分发', /spec\.usesFog\(\)/.test(bg) && /spec\.usesGif\(\)/.test(bg));
  }
  if (planOpenB) {
    const partIf = read('mobile/android/app/src/main/java/com/your-project/app/SdyChromePart.java');
    const parts = read('mobile/android/app/src/main/java/com/your-project/app/SdyChromeParts.java');
    const fab = read('mobile/android/app/src/main/java/com/your-project/app/SdyFabChromePart.java');
    pass('刀 B SdyChromePart.apply(Session)', /void apply\(SdyNativePlayerSession s\)/.test(partIf));
    pass('刀 B 零件 ALL 注册表', /SdyChromePart\[\] ALL/.test(parts));
    pass('刀 B FAB_SLOT_ROWS 在零件', /FAB_SLOT_ROWS/.test(fab));
    pass('刀 B layout-miss 零件 GONE', /layout-miss/.test(fab));
  }
  if (planOpenD) {
    pass('刀 D Chrome 无 pinCloudStudy 业务钉', !/static void pinCloudStudy\(/.test(chrome));
    pass('刀 D Layout 无 study pin', !/pinCloudStudy/.test(layout));
  }
  if (planOpenG) {
    const jsDir = path.join(baseFor(repoRoot(), 'content', 'js'), 'content', 'js');
    const allow = { 'nativePlayerAttach.js': 1, 'nativePlayerEnter.js': 1, 'nativePlayerCloseClosed.js': 1 };
    const listed = {};
    const modRe = /mod:\s*'TenonRailNativePlayer([^']+)'/g;
    let m;
    while ((m = modRe.exec(attach))) {
      listed['nativePlayer' + m[1] + '.js'] = 1;
    }
    const stray = [];
    fs.readdirSync(jsDir).forEach(function (name) {
      if (!/^nativePlayer.*\.js$/.test(name)) return;
      if (allow[name] || listed[name] || /^nativePlayerEnter/.test(name)) return;
      stray.push(name);
    });
    pass('刀 G nativePlayer JS 只进两张表或 enter 链', stray.length === 0);
    if (stray.length) lines.push('[FAIL] unregistered nativePlayer JS: ' + stray.join(','));
    const enterNames = fs.readdirSync(jsDir).filter(function (name) {
      return /^nativePlayerEnter.+\.js$/.test(name);
    });
    const enterBlob = ['nativePlayerEnter.js'].concat(enterNames).map(function (name) {
      return read('content/js/' + name);
    }).join('\n');
    enterNames.forEach(function (name) {
      const token = name.replace(/^nativePlayerEnter/, '').replace(/\.js$/, '');
      const own = read('content/js/' + name);
      const others = enterBlob.split(own).join('');
      pass('刀 G Enter 链点名 ' + name, token.length > 0 && others.indexOf(token) >= 0);
    });
    pass('刀 G 主文件仍 attach/enterNativeSurface',
      /function attach\(/.test(enter) && /function enterNativeSurface\(/.test(enter));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'native-page-compose', run };
