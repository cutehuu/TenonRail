'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 发版质检按实施方案规范 §4.2 / §3.1 的精度锁现网赋值。
 * 不把上架未开刀项（法务麦、pay/check 白名单）改成日常 FAIL。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { aheadPair } = require('../lib/ahead-window.cjs');
const m = require('../../scripts/lib/tenonrail-qa-path-map.cjs');
const { assertNativeApkVersion } = require('../../scripts/assert-native-apk-version.cjs');
const { collectJsFiles } = require('../../scripts/lib/tenonrail-version-js-files.cjs');

function readRel(root, rel) {
  const { resolveDocsMd } = require('../../scripts/lib/tenonrail-docs-rel.cjs');
  /* 2026-12-10（拆家后读根）：产品面一律读产品仓——机器根留着 build.gradle 等旧副本，按机器根读会把
     「两处同号 781」判成 780/781 不同，也会漏掉产品仓新加的 js（three 系列）。docs 走 resolveDocsMd。 */
  let abs;
  if (/^(?:content|api|includes|mobile|pay|download|share|legal|tools)\//.test(String(rel).replace(/\\/g, '/'))) {
    try {
      const h = require('../lib/product-root.cjs').productRoot(root);
      abs = h ? path.join(h, String(rel).replace(/\\/g, '/')) : path.join(root, rel);
    } catch (ePh) { abs = path.join(root, rel); }
  } else {
    abs = resolveDocsMd(rel, root);
  }
  const norm = rel.replace(/\\/g, '/');
  if (norm === 'content/js/homeShell.js') {
    return require('../lib/home-shell-src.cjs').bundle(root);
  }
  if (norm === 'content/index.php') {
    return require('../lib/index-src.cjs').bundle(root);
  }
  if (norm === 'content/js/messageDetailModule.js') {
    return require('../lib/message-detail-src.cjs').bundle(root);
  }
  if (norm === 'content/player-shell/fullPlayerView.js') {
    return require('../lib/full-player-src.cjs').bundle(root);
  }
  if (norm === 'content/js/divineModeEarlyInit/plugins/background/starfieldBackgroundPlugin.js') {
    return require('../lib/starfield-src.cjs').bundle(root);
  }
  if (norm === 'content/player-shell/lyricsPanel.js') {
    return require('../lib/lyrics-panel-src.cjs').bundle(root);
  }
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function parseJsFiles(root) {
  return collectJsFiles(root);
}

function specKeys(registry) {
  const block = String(registry || '').match(/var NATIVE_MODE_SPEC = \{([\s\S]*?)\n    \};/);
  if (!block) return [];
  const keys = [];
  const re = /^\s{8}([a-z]+): \{/gm;
  let hit;
  while ((hit = re.exec(block[1]))) keys.push(hit[1]);
  return keys;
}

function crlf(s) {
  return String(s || '').replace(/\r\n/g, '\n');
}

function gitUntracked(root, rels) {
  const r = spawnSync('git', ['ls-files', '--others', '--exclude-standard', '--'].concat(rels), {
    cwd: root,
    encoding: 'utf8',
  });
  return String(r.stdout || '')
    .split(/\r?\n/)
    .map(function (s) { return s.trim().replace(/\\/g, '/'); })
    .filter(Boolean);
}

const virusClock = require('../../scripts/tenonrail-virus-clock.cjs');

function cmpRuleDay(a, b) {
  const da = String(a || '').slice(0, 10);
  const db = String(b || '').slice(0, 10);
  if (da !== db) return da < db ? -1 : 1;
  const la = String(a || '').slice(10);
  const lb = String(b || '').slice(10);
  if (la === lb) return 0;
  return la < lb ? -1 : 1;
}

function ruleStampCovers(std) {
  const text = String(std || '');
  const at = text.search(/规范规则至：/);
  if (at < 0) return false;
  const stamp = text.slice(at).match(/规范规则至：(\d{4}-\d{2}-\d{2}[a-z]*)/);
  if (!stamp) return false;
  const head = text.slice(0, at);
  const re = /(\d{4}-\d{2}-\d{2}[a-z]*) 起/g;
  let m;
  let newest = '';
  while ((m = re.exec(head))) {
    if (!newest || cmpRuleDay(newest, m[1]) < 0) newest = m[1];
  }
  if (!newest) return false;
  return cmpRuleDay(stamp[1], newest) >= 0;
}

function gitTracked(root, rel) {
  const r = spawnSync('git', ['ls-files', '--', rel], { cwd: root, encoding: 'utf8' });
  return String(r.stdout || '').trim().length > 0;
}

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

  const verSrc = readRel(root, 'content/version.php');
  const jsFiles = parseJsFiles(root);
  pass('$jsFiles 能解析', jsFiles.length > 20);
  pass('version.php 走 version-lists merge', /function jsFiles\(/.test(verSrc) && /version-lists/.test(verSrc));
  pass('version-lists/manifest.php 存在', fs.existsSync(path.join(baseFor(root, 'content/version-lists/manifest.php'), 'content', 'version-lists', 'manifest.php')));
  const missing = [];
  jsFiles.forEach(function (rel) {
    const abs = path.join(baseFor(root,'content/'+rel), 'content', rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) missing.push(rel);
  });
  pass('$jsFiles 每个文件都在 content/', missing.length === 0);
  if (missing.length) lines.push('[FAIL] $jsFiles 缺文件：' + missing.slice(0, 8).join(','));

  function idx(rel) {
    return jsFiles.indexOf(rel);
  }
  const appIdx = idx('js/content-app.js');
  pass('content-app.js 在 $jsFiles', appIdx >= 0);
  [
    'js/tenonrailRandomPage.js',
    'js/tenonrailRandomStart.js',
    'js/tenonrailRandomQueue.js',
    'js/discoverSquareRow.js',
    'js/discoverSquareFill.js',
    'js/discoverSquareLoad.js',
    'js/discoverRank.js',
    'js/searchPage.js',
    'js/tenonrailVipPay.js',
    'js/tenonrailHomeVideo.js',
    'js/homeShell.js',
    'js/tenonrailThemeEngine.js',
    'js/tenonrailThemePackFetch.js',
    'js/tenonrailThemePackNative.js',
    'js/tenonrailThemePackChunk.js',
    'js/nativePlayerEnterGifHold.js',
    'js/nativePlayerEnterFog.js',
    'player-shell/mode/playerModeRegistry.js',
    'player-shell/lyricsPanel.js'
  ].forEach(function (rel) {
    const i = idx(rel);
    pass(rel + ' 排在 content-app.js 之前', i >= 0 && appIdx >= 0 && i < appIdx);
  });
  const iHold = idx('js/nativePlayerEnterGifHold.js');
  const iFog = idx('js/nativePlayerEnterFog.js');
  const iFetch = idx('js/tenonrailThemePackFetch.js');
  const iNat = idx('js/tenonrailThemePackNative.js');
  const iChunk = idx('js/tenonrailThemePackChunk.js');
  const iEng = idx('js/tenonrailThemeEngine.js');
  pass('EnterGifHold 排在 EnterFog 之前', iHold >= 0 && iFog >= 0 && iHold < iFog);
  pass('PackChunk 排在 PackNative 之前', iChunk >= 0 && iNat >= 0 && iChunk < iNat);
  pass('PackNative 排在 PackFetch 之前', iNat >= 0 && iFetch >= 0 && iNat < iFetch);
  pass('PackFetch 排在 ThemeEngine 之前', iFetch >= 0 && iEng >= 0 && iFetch < iEng);

  const changed = m.gitChanged(root);
  const listed = {};
  jsFiles.forEach(function (rel) { listed[rel] = 1; });
  const newMiss = [];
  changed.concat(gitUntracked(root, ['content/js', 'content/player-shell'])).forEach(function (rel) {
    const n = String(rel || '').replace(/\\/g, '/');
    if (!/^content\/(js|player-shell)\//.test(n) || !/\.js$/i.test(n)) return;
    if (n === 'content/js/divineModeEarlyInit.js' || n.indexOf('content/js/divineModeEarlyInit/') === 0) return;
    /* 2026-11-20：vue-islands/ 是 host 按需注入的岛产物（settings-main-host.js 的
       scripts:[{name,src}] 动态加载），不进首包 $jsFiles——首包硬线是 ≤535，
       塞进去就是拿硬线换一个错误的设计。所以这一层不算「该进首包的漏登记」。 */
    if (n.indexOf('content/js/vue-islands/') === 0) return;
    /* 2026-12-10：同口径（docs/wip/_托管交接归档-2026-10-31.md:1469 已列过同一批）——
       js/three/* 与 js/vendor/* 由 resolveChazuoAsset/loadScript 按需拉；player-shell/mode/bg* 由模式装配加载；
       都不是首包脚本。实测：塞进 js-12 块后 +1.5MB ⇒ 快照镜像装不下（missingBC=js/tenonrail-list/js-12-app-tail.js），发版停链。 */
    if (n.indexOf('content/js/three/') === 0 || n.indexOf('content/js/vendor/') === 0) return;
    if (/^content\/player-shell\/mode\/bg[A-Z]/.test(n)) return;
    if (!fs.existsSync(path.join(baseFor(root, n.replace(/\//g, path.sep)), n.replace(/\//g, path.sep)))) return;
    const key = n.replace(/^content\//, '');
    if (!listed[key]) newMiss.push(key);
  });
  pass('本轮新 content JS 已进 $jsFiles', newMiss.length === 0);
  if (newMiss.length) lines.push('[FAIL] 新脚本未进 $jsFiles：' + newMiss.join(','));

  const wwwOnly = [];
  const changedSet = {};
  changed.forEach(function (rel) { changedSet[rel.replace(/\\/g, '/')] = 1; });
  changed.forEach(function (rel) {
    const n = String(rel || '').replace(/\\/g, '/');
    if (!/^mobile\/www\/app\/tenonrail\/(js|player-shell)\//.test(n) || !/\.js$/i.test(n)) return;
    const contentRel = m.canonicalProductRel(n);
    if (contentRel === n) return;
    if (changedSet[contentRel]) return;
    const wwwAbs = path.join(baseFor(root, n.replace(/\//g, path.sep)), n.replace(/\//g, path.sep));
    const contentAbs = path.join(baseFor(root, contentRel.replace(/\//g, path.sep)), contentRel.replace(/\//g, path.sep));
    if (!fs.existsSync(wwwAbs) || !fs.existsSync(contentAbs)) return;
    if (crlf(fs.readFileSync(wwwAbs, 'utf8')) !== crlf(fs.readFileSync(contentAbs, 'utf8'))) {
      wwwOnly.push(n);
    }
  });
  pass('禁止只改 www 拷贝（content 未动且内容不同）', wwwOnly.length === 0);
  if (wwwOnly.length) lines.push('[FAIL] 改错仓库拷贝：' + wwwOnly.slice(0, 6).join(','));

  const appJs = readRel(root, 'content/js/content-app.js');
  const queueJs = readRel(root, 'content/js/tenonrailRandomQueue.js');
  pass('vip 不走 contentApiBase+/pay', !/contentApiBase\s*\+\s*['"]\/pay\//.test(appJs));
  const rankJs = readRel(root, 'content/js/discoverRank.js');
  pass('发现榜不走 contentApiBase+/api/discover', !/contentApiBase\s*\+\s*['"]\/api\/discover/.test(appJs + rankJs));
  pass('随机池字面量 /api/random/pool.php', /\/api\/random\/pool\.php/.test(queueJs));

  const deploySrc = readRel(root, 'scripts/deploy-native-app-server.cjs');
  const hotSrc = readRel(root, 'regression/manifests/web-hotfiles.cjs');
  const phpMiss = [];
  changed.forEach(function (rel) {
    const n = String(rel || '').replace(/\\/g, '/');
    if (!/\.php$/i.test(n) || /\.local\.php$/i.test(n)) return;
    if (!/^(api|includes|pay)\//.test(n)) return;
    if (deploySrc.indexOf(n) < 0 || hotSrc.indexOf(n) < 0) phpMiss.push(n);
  });
  pass('本轮改的 PHP 在 DEPLOY_FILES 与 web-hotfiles', phpMiss.length === 0);
  if (phpMiss.length) lines.push('[FAIL] 仓库有、线上 nginx HTML 404：' + phpMiss.join(','));

  const reg = readRel(root, 'content/player-shell/mode/playerModeRegistry.js');
  const engine = readRel(root, 'content/js/tenonrailThemeEngine.js');
  pass('setMode 三参含 force', /function setMode\(\s*id\s*,\s*silent\s*,\s*force\s*\)/.test(reg));
  const sheet = readRel(root, 'content/player-shell/mode/playerModeSheet.js');
  pass('预览去看看 setMode(id, false, true)', /setMode\(\s*id\s*,\s*false\s*,\s*true\s*\)/.test(sheet));
  const hold = readRel(root, 'content/js/nativePlayerEnterGifHold.js');
  const fogJs = readRel(root, 'content/js/nativePlayerEnterFog.js');
  pass('GifHold overlayLive 才 applyNativeVisual', /overlayLive/.test(hold) && /applyNativeVisual/.test(hold));
  pass('EnterFog 调用 GifHold.beforeVisual', /GifHold\.beforeVisual/.test(fogJs));
  const debt = readRel(root, 'regression/locks/player-native-debt.cjs');
  pass('债务 concat 含 EnterGifHold', /nativePlayerEnterGifHold\.js/.test(debt));
  const std = readRel(root, 'docs/鲁班锁-实施方案标准规范.md');
  pass('规范病毒库持续成长进流程', /质检系统持续成长/.test(std) && /病毒资料库/.test(std));
  pass('规范论证节与只改不发版', /## 2\. 必须有的章节/.test(std) && /论证/.test(std) && /只改不发版/.test(std) && /不问人/.test(std));
  pass('规范 §4.2-41 中途热更问人打 APK', /中途热更、问人打 APK/.test(std));
  pass('规范 §4.2-42 方案无论证就开刀', /方案无论证就开刀/.test(std));
  pass('规范 §4.2-43 改完 bug 写回病毒库', /改完 bug 不写回规范/.test(std));
  pass('规范 §4.2-44 兑换缺列泄 SQL', /sdy_referrals[\s\S]*referrer_name/.test(std) && /SQLSTATE/.test(std));
  pass('规范 §4.2-45 先堆上帝类', /改码规范/.test(std) && /Q-ADD/.test(std));
  pass('规范 §4.2-52 播放键高度挡住铺色', /chromePlayVisH/.test(std) && /color-missing/.test(std));
  pass('规范 §4.2-53 预热把函数源码当基址', /typeof base === 'function'/.test(std) && /status=404/.test(std));
  pass('规范 §4.2-54 动态列表先解析再合并', /return r\.json\(\)/.test(std) && /body stream already read/.test(std));
  const otaJs = readRel(root, 'mobile/www/tenonrailNativeOta.js');
  pass('规范 §4.2-55 已装用户也走签名整包', /if \(zipReady\(remote\)\)/.test(otaJs) && !/freshInstall && zipReady/.test(otaJs) && /热更目录私有/.test(std));
  const exportHtml = readRel(root, 'scripts/content-export-html.cjs');
  const indexPhp = require('../lib/index-src.cjs').bundle();
  pass('规范 §4.2-56 导出内联 require', /\(\?:include\|require\)/.test(exportHtml) && /profile-playback-row\.php/.test(readRel(root, 'content/partials/profile-overlays/settings.php')) && /导出只内联 include/.test(std));
  const playCore = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n');
  pass('规范 §4.2-57 过期 play 要停', /SdyNativePlayStale\.drop\(self, plug, track, token\)/.test(playCore) && /SdyNativePlayStale\.drop\(self, null, track, token\)/.test(playCore) && /连点下一首后标题换了/.test(std));
  pass('规范 §4.2-58 切曲带着旧秒数', /reason: 'cut-carry'/.test(readRel(root, 'content/js/nativePlayDiagProbe.js')) && /pendingSeekSec = null/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java')) && /切到下一首仍从上一首的秒数起播/.test(std));
  pass('规范 §4.2-59 雾公式不报障', /kind: 'not-bug'/.test(readRel(root, 'scripts/tenonrail-repair-table.cjs')) && /fog-hollow/.test(readRel(root, 'scripts/tenonrail-repair-table.cjs')) && /雾公式 lum 被维修单标成能修/.test(std) && /fogFormula/.test(readRel(root, 'content/js/nativePlayerAcceptCloud.js')));
  pass('规范 §4.2-60 短进度没量到', /layout-zero/.test(readRel(root, 'content/js/nativePlayerAcceptSplit.js')) && /短进度没量到也报 progress-stack/.test(std));
  pass('规范 §4.2-61 OSS 403 过期才重签', /expiresAt = SdyLockEnd\.expiresUnix/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java')) && /OSS 403 看不出签名/.test(std));
  pass('规范 §4.2-62 几何 0 不当定时缺', /nav-zero/.test(readRel(root, 'content/js/nativePlayerAcceptFollow.js')) && /screenH/.test(readRel(root, 'content/js/nativePlayerAcceptFollow.js')) && /几何全 0 报定时钮没了/.test(std));
  pass('规范 §4.2-63 加行不得顶掉上一行', /切到下一首仍从上一首的秒数起播/.test(std) && /雾公式 lum 被维修单标成能修/.test(std));
  pass('规范 §4.2-735 枢纽倒置不许以另一符号重建同一条边',
    /同读第三方纯数据源/.test(std)
      && !/global\.TENONRAIL_CONTENT_CONFIG/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && /global\.TENONRAIL_CFG_BOOT/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && !/global\.TENONRAIL_APP_CONFIG/.test(readRel(root, 'content/js/cfg-boot.js')));
  pass('规范 §4.2-736 预演须含反证夹具跑通',
    /反证夹具本身能不能跑通/.test(std));
  pass('规范 §4.2-737 计数类断言用相对量且锚开刀父提交',
    /计数类断言一律用相对量/.test(std) && /开刀父提交/.test(std) && /tenonrail-counterproof-lint/.test(std));
  pass('规范 §4.2-738 读数可疑也写待补',
    /跑得通但读数可疑/.test(std) && /core.quotepath/.test(std));
  pass('规范 §4.2-739 三类坑两条通道',
    /当场改代码/.test(std) && /不进「下一刀检查项」/.test(std) && /为什么不能当场改/.test(std));
  pass('规范 §4.2-740 预演须含结构发现',
    /结构发现/.test(std) && /按环内边分布排序/.test(std));
  pass('规范 §4.2-742 门牌前缀须在册且一前缀一 Door',
    /DOOR_PREFIX_FLOOR/.test(std) && /一个前缀只许对应一个 Door/.test(std)
      && /tenonrail-door-register-scan|_door-register-scan/.test(std));
  pass('规范 §4.2-741 反证取改前版须锚开刀父提交',
    /必须锚开刀父提交/.test(std) && /不许用/.test(std) && /tenonrail-counterproof-lint/.test(std));
  /* §4.2-760：判据锁「取实例」不锁「碰名字」。判据取全仓零 window.SdyPlayerCore.getCore。 */
  pass(
    '规范 §4.2-760 取 core 实例只走一个入口（全仓零 window.SdyPlayerCore.getCore）',
    (function (root2) {
      const fs2 = require('fs');
      const p2 = require('path');
      const bad = [];
      (function walk(d) {
        fs2.readdirSync(d, { withFileTypes: true }).forEach(function (e) {
          const a = p2.join(d, e.name);
          if (e.isDirectory()) { if (e.name !== 'node_modules') walk(a); return; }
          if (!/\.js$/.test(e.name)) return;
          if (fs2.readFileSync(a, 'utf8').indexOf('window.SdyPlayerCore.getCore') >= 0) bad.push(a);
        });
      })(p2.join(baseFor(root2,'content'), 'content'));
      return bad.length === 0;
    })(root)
  );
  /* §4.2-759：兜底降阈值必须与补现场同笔。判据取 cut-stuck 段里的字段字面。 */
  pass(
    '规范 §4.2-759 兜底降阈值须与补现场同笔（cut-stuck 段含 cutFromId/engTid）',
    (function (pn) {
      const i = pn.indexOf("reason: 'cut-stuck'");
      const seg = i < 0 ? '' : pn.slice(Math.max(0, i - 300), i + 700);
      /* 2026-11-27：超时块拆进 cutGuard.noteCutTimeout（函数块159→131过质量棘轮）。
         判据钉「1 秒阈值还在」的语义，不钉 `if (cutPMs >= 1000) {` 字面形态。 */
      const timeoutAlive = /if \(cutPMs >= 1000\) \{/.test(pn)
        || (/noteCutTimeout/.test(pn) && /\bms\s*<\s*1000\b/.test(pn));
      return /cutFromId:/.test(seg) && /engTid:/.test(seg) && timeoutAlive;
    })(readRel(root, 'content/player-shell/tenonrailPlayerNative.js'))
  );
  /* §4.2-758：起播门槛只是下界，不许当成整条路径耗时。判据取两条链的实参现值：
     主引擎 300、备用 750，且主引擎重缓冲 1500 未被一起改小。 */
  pass(
    '规范 §4.2-758 起播门槛只是下界（主 300／备 750，重缓冲 1500 不动）',
    /\.setBufferDurationsMs\(15_000, 50_000, 300, 1_500\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /\.setBufferDurationsMs\(15_000, 50_000, 750, 1_500\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java'))
  );
  // §4.2-757. Exercise the production step judge with an actual file and the draft IR.
  {
    const knife=require('../../scripts/lib/tenonrail-knife-machine.cjs');
    const {stepsSection}=require('../../scripts/lib/tenonrail-step-ir.cjs');
    const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ship-spec-757-'));
    const file='content/spec757.js', disk=path.join(tmp,file);
    const state=(text,oldText,newText)=>{
      fs.writeFileSync(disk,text,'utf8');
      const md='本刀产品文件清单：'+file+'\n'+stepsSection([{op:'replace',file,oldText,newText,count:1}]);
      const result=knife.inspect(md,tmp);
      return result.judged.length===1 ? result.judged[0].state : 'unknown';
    };
    const old='alpha\nbeta', enlarged='added\n'+old;
    try {
      fs.mkdirSync(path.dirname(disk));
      pass('规范 §4.2-757 落刀步判定须认「换成的块已在盘上」',
        state(old,old,enlarged)==='pending' && state(enlarged,old,enlarged)==='done'
        && state(enlarged.replace(/\n/g,'\r\n'),old,enlarged)==='done');
      pass('规范 §4.2-757 删行时原文已包含目标，删前不能认作完成，删后不得再落刀',
        state(enlarged,enlarged,old)==='pending' && state(old,enlarged,old)==='done');
      pass('规范 §4.2-757 插入块重复或块外仍有原文不能认作完成',
        state(enlarged+'\n'+enlarged,old,enlarged)==='bad' && state(enlarged+'\n'+old,old,enlarged)==='bad');
    } finally {
      if (fs.existsSync(disk)) fs.unlinkSync(disk);
      fs.rmdirSync(path.dirname(disk));
      fs.rmdirSync(tmp);
    }
  }
  const virusFresh = virusClock.virusFresh(root).ok;
  pass(
    '规范 §4.2-64 产品提交不得晚于病毒库',
    virusFresh && /产品提交晚于病毒库|产品提交不得晚于病毒库/.test(std)
      && /发版时钟在整包回归之前/.test(std)
      && /--bump/.test(readRel(root, 'scripts/tenonrail-virus-clock.cjs'))
      && /无新坑就不带/.test(std)
      && /tenonrail-virus-clock/.test(readRel(root, 'scripts/deploy-orchestrator.cjs'))
      && readRel(root, 'scripts/deploy-orchestrator.cjs').indexOf('tenonrail-virus-clock') < readRel(root, 'scripts/deploy-orchestrator.cjs').indexOf("regression', 'run.cjs'")
      && /tenonrail-virus-clock/.test(readRel(root, 'scripts/ship-native-app.cjs'))
      /* 2026-11-25（发版链改走 ship 轨入口后）：这条原来拿 `regression/run.cjs` 当「回归门」的位置，
         但船坞已经不再直调它，改成 clean 的 ship 轨入口——位置判据跟着入口走，不钉文件名。 */
      && (function () {
        const s = readRel(root, 'scripts/ship-native-app.cjs');
        const reg = s.indexOf('tenonrail-ci-clean-smoke.cjs') >= 0 ? s.indexOf('tenonrail-ci-clean-smoke.cjs') : s.indexOf('regression/run.cjs');
        return reg > 0 && s.indexOf('tenonrail-virus-clock') < reg;
      })()
  );
  pass('反向验证：产品提交晚于病毒库仍红', virusClock.clockOk([], [], 200, 100) === false);
  pass('反向验证：规则日盖不住文首仍红', ruleStampCovers('2026-10-09d 起\n规范规则至：2026-10-09c。') === false);
  pass('规则日盖住文首', ruleStampCovers(std) === true);
  if (!virusFresh) {
    lines.push('[FAIL] 改了产品码却没把 §4.2 + ship-spec-lock 一起更新（先 commit 再发版也要病毒库提交更晚或同刻）');
  }
  const slideCss = readRel(root, 'content/css/content-app.css');
  // 同一轮样式只读一次，保持规范的原文要求，属性值还要能在目标组件上取到。
  const appRules = cssRules(slideCss || '');
  const modeRules = cssRules(readRel(root, 'content/css/player-modes.css') || '');
  const actions = ['like', 'favorite'];
  const actionMask = (sheet, prefix, value) => actions.every(action =>
    sheet.has(prefix + '#full-btn-' + action + '.has-count i', { 'mask-image': value }, ''));
  const playerMask = value => actionMask(appRules, '.panel-player ', value);
  const randomMask = value => actionMask(modeRules, 'body.tenonrail-mode-random ', value);
  pass(
    '规范 §4.2-517 推荐动态幻灯标题最多两行',
    appRules.has('.home-slide[data-kind="moment"] .home-slide-caption h3', { '-webkit-line-clamp': '2' }, '')
      && appRules.has('.home-slide-caption h3', { 'white-space': 'nowrap' }, '')
      && /几种幻灯共用一条单行省略/.test(std)
  );
  pass(
    '规范 §4.2-518 推荐横条 App 标题按内容宽度居中',
    appRules.has('html:not(.tenonrail-web) #home-heji-rec-scroller .home-work-title', { width: 'auto', 'max-width': '100%' }, '')
      && appRules.has('#home-heji-rec-scroller .home-work-title', { width: '100%', 'text-align': 'center' }, '')
      && /推荐横条标题居中只写在按钮子级上/.test(std)
  );
  const otaPub = readRel(root, 'scripts/publish-mobile-native-ota.cjs');
  const orch = readRel(root, 'scripts/deploy-orchestrator.cjs');
  const preflight = readRel(root, 'scripts/tenonrail-deploy-preflight.cjs');
  const packZip = readRel(root, 'scripts/deploy-pack-zip.cjs');
  pass(
    '规范 §4.2-519 热更不重复质检、不 cap sync、不按字节打整包',
    /热更把同一件事做两遍/.test(std)
      /* 2026-11-12：两遍合并成一遍，旗标变成 --changed --all --write-baseline-if-better --strict。
         判据认「同一次调用里既有 --changed 又有 --strict」，不钉旗标顺序 ——
         钉字面量的写法每次调参都要跟着改一次，而这里真正要守的是「必须按改动收窄、必须严格判」。 */
      /* 2026-11-23（O-2）：质检入口从 orchestrator 挪到 preflight 的源码侧红线；
         判据仍是「同一次调用既有 --changed 又有 --strict」。 */
      && /tenonrail-quality-scan\.cjs'[^\]]*'--changed'[^\]]*'--strict'/.test(preflight)
      && !/tenonrail-quality-scan\.cjs', '--all', '--strict'/.test(orch)
      && /sync-content-bundle\.cjs/.test(otaPub)
      && !/build-mobile-app\.cjs/.test(otaPub)
      && !/too many bytes/.test(packZip)
      && !/FULL_BYTES/.test(packZip)
  );
  const suiteRunner = readRel(root, 'regression/lib/suite-runner.cjs');
  const shipApp = readRel(root, 'scripts/ship-native-app.cjs');
  pass(
    '规范 §4.2-529 发版质检记齐子闸与套件 FAIL list',
    /发版质检卡一处就停/.test(std)
      && /qa_local 记齐/.test(orch)
      && /gate FAIL:/.test(orch)
      && /async function gate\(/.test(orch)
      && orch.indexOf("gate('virus-clock'") >= 0
      && /healQualityRedline/.test(preflight)
      && orch.indexOf("gate('door1'") >= 0
      && orch.indexOf("'regression-local'") >= 0
      && /FAIL list/.test(suiteRunner)
      && !/stop: .+ suite\(s\) not run/.test(suiteRunner)
      && !/suite FAIL:[\s\S]{0,220}break;/.test(suiteRunner)
      && /ship 记齐/.test(shipApp)
      && /function runSoft\(/.test(shipApp)
  );
  pass(
    '反向验证：首个套件 FAIL 就 break 仍红',
    /suite FAIL:[\s\S]{0,220}break;/.test(
      "console.log('[regression] suite FAIL: ' + name);\n      var left = 1;\n      if (left > 0) console.log('[regression] stop: ' + left + ' suite(s) not run');\n      break;"
    ) === true
  );
  const liveGate = readRel(root, 'scripts/lib/tenonrail-plan-live.cjs');
  const kickGate = readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs');
  const lockTruth = readRel(root, 'scripts/lib/tenonrail-plan-lock-truth.cjs');
  const suiteKeep = readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs');
  pass(
    '规范 §4.2-520 过程方案不凑点击站，未触发不算触发，共享调用方含回归与脚本',
    /非点击驱动的过程方案/.test(std)
      && /非点击驱动/.test(liveGate)
      && /regression\|scripts/.test(liveGate)
      && /非点击驱动/.test(kickGate)
      && /未触发/.test(lockTruth)
      && /regression\|scripts/.test(suiteKeep)
  );
  const titleBodies = [];
  function walkTitleJs(dir) {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'node_modules') return;
        walkTitleJs(abs);
        return;
      }
      if (!/\.js$/.test(ent.name)) return;
      titleBodies.push(fs.readFileSync(abs, 'utf8'));
    });
  }
  walkTitleJs(path.join(baseFor(root, 'content/js'), 'content', 'js'));
  walkTitleJs(path.join(baseFor(root, 'content/player-shell'), 'content', 'player-shell'));
  const titleJoined = titleBodies.join('\n');
  const titlePushRe = /rows\.push\(\{ start: 0, end: 999999, text: (?:title|global\.SdyLyricsPure\.escapeHtml\(title\)) \}\)/;
  let titleGuardOk = true;
  titleBodies.forEach(function (src) {
    const pushAt = src.search(titlePushRe);
    if (pushAt < 0) return;
    const guardAt = src.search(/if \(!yuanwen\) \{ return rows; \}|if \(!split\.texts\.length\) return \{ rows: \[\], translations: \[\] \}/);
    if (guardAt < 0 || guardAt > pushAt) titleGuardOk = false;
  });
  pass(
    '规范 §4.2-521 无正文不得先放标题，旗不得写在 playAt 上',
    /只挡住晚到再推，挡不住第一次绘制/.test(std)
      && titleGuardOk
      && !/playAt\._[A-Za-z0-9]+\s*=/.test(titleJoined)
  );
  const homeTabs = readRel(root, 'content/js/home/home-tabs.js');
  const overlayIndex = readRel(root, 'content/partials/profile-overlays/_index.php');
  const buildInfo = readRel(root, 'content/js/tenonrailAppBuildInfo.js');
  const shellSplash = readRel(root, 'content/js/tenonrailShellSplash.js');
  const contentNav = readRel(root, 'content/js/tenonrailContentNav.js');
  const nativeOta = readRel(root, 'content/js/native/native-ota.js');
  const shellExport = require(path.join(root, 'scripts/content-export-html.cjs'));
  const shellDoc = shellExport.shellIndexAfterStrip(baseFor(root,'content/index.php'));
  const loginAt = shellDoc.indexOf('id="loginModal"');
  const settingsAt = shellDoc.indexOf('id="profile-settings-overlay"');
  const quickAt = shellDoc.indexOf('id="quickRegisterForm"');
  const logoutAt = shellDoc.indexOf('id="logoutConfirmOverlay"');
  const eaten = shellExport.stripRemainingPhp('<?php\nrequire x;\n<div id="loginModal"></div><?php if (0): ?><div id="quickRegisterForm">');
  const userWorks = readRel(root, 'content/js/tenonrailUserWorks.js');
  const histFn = userWorks.slice(userWorks.indexOf('function refreshHistoryPanel'), userWorks.indexOf('function refreshFavoritesPanel'));
  const favFn = userWorks.slice(userWorks.indexOf('function refreshFavoritesPanel'), userWorks.indexOf('function refreshMyReadPanel'));
  const readFn = userWorks.slice(userWorks.indexOf('function refreshMyReadPanel'), userWorks.indexOf('function refreshProfilePanels'));
  const listPhp = readRel(root, 'api/follow-read/list.php');
  pass(
    '规范 §4.2-485 已登录列表先本机再增量',
    /已登录收藏、历史、录音等整表才画/.test(std)
      && histFn.indexOf('readLocalHistory') >= 0
      && histFn.indexOf('readLocalHistory') < histFn.indexOf('loadHistory')
      && /history\.php\?ids_only=1/.test(userWorks)
      && /history\.php\?fill=/.test(userWorks)
      && /keepLocalOnEmpty: true/.test(userWorks)
      && favFn.indexOf('readJsonList(favKey())') >= 0
      && favFn.indexOf('readJsonList(favKey())') < favFn.indexOf('loadFavorites')
      && /favorites\.php\?ids_only=1/.test(userWorks)
      && /favorites\.php\?fill=/.test(userWorks)
      && readFn.indexOf('readJsonList(readKey())') >= 0
      && readFn.indexOf('readJsonList(readKey())') < readFn.indexOf('loadMyReads')
      && /list\.php\?ids_only=1/.test(userWorks)
      && /list\.php\?fill=/.test(userWorks)
      && /isset\(\$_GET\['ids_only'\]\)/.test(listPhp)
      && /\$_GET\['fill'\]/.test(listPhp)
      && !/fetchJson\(api \+ '\/history\.php'\)/.test(userWorks)
      && !/fetchJson\(api \+ '\/favorites\.php'\)/.test(userWorks)
  );
  const favToggle = userWorks.slice(userWorks.indexOf('function toggleFavorite'), userWorks.indexOf('function stageRead'));
  const followSaveSheet = readRel(root, 'content/player-shell/tenonrailPlayerFollowSaveSheet.js');
  const followSaveProbe = readRel(root, 'content/player-shell/tenonrailPlayerFollowSaveProbe.js');
  const followSaveOrder = readRel(root, 'content/version-lists/js-08-player-shell.php');
  pass(
    '规范 §4.2-486 差额更新且先写本机',
    /差额被整表盖掉，收藏先等云端/.test(std)
      && /function syncQuiet/.test(userWorks)
      && !/opts\.write\(\[\]\)/.test(userWorks)
      && favToggle.indexOf('rememberFav') >= 0
      && favToggle.indexOf('rememberFav') < favToggle.indexOf('postForm')
      && /syncQuiet\(logged\)/.test(contentNav)
      && contentNav.indexOf('refreshProfile') < contentNav.indexOf('syncQuiet')
      && /stageRead\(/.test(followSaveSheet)
      && followSaveSheet.indexOf('stageRead') < followSaveSheet.indexOf('p.save({')
      && /function noteSaved/.test(followSaveProbe)
      && /SdyPlayerFollowSaveProbe\.noteSaved/.test(readRel(root, 'content/player-shell/tenonrailPlayerFollowSaveResult.js'))
      && followSaveOrder.indexOf('tenonrailPlayerFollowSaveProbe.js') >= 0
      && followSaveOrder.indexOf('tenonrailPlayerFollowSaveResult.js') > followSaveOrder.indexOf('tenonrailPlayerFollowSaveProbe.js')
      && followSaveOrder.indexOf('tenonrailPlayerFollowSaveResult.js') < followSaveOrder.indexOf('tenonrailPlayerFollowSaveSheet.js')
  );
  const followPending = readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadPending.java');
  const followPlug = readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadPlugin.java');
  const followBridge = readRel(root, 'content/js/native/native-follow-read.js');
  pass(
    '规范 §4.2-487 录音上传失败可再补传',
    /录音上传失败丢掉文件，个人中心补不回/.test(std)
      && /class SdyFollowReadPending/.test(followPending)
      && /uploadPending/.test(followPlug)
      && /SdyFollowReadPending\.keep/.test(followPlug)
      && /uploadPending/.test(followBridge)
      && /function flushPendingReads/.test(userWorks)
      && /function patchRead/.test(userWorks)
      && /clientKey: clientKey/.test(followSaveSheet)
      && /SdyPlayerFollowSaveResult\.afterSave/.test(followSaveSheet)
      && /st\.ok === 0 \|\| st\.pending/.test(readRel(root, 'content/player-shell/tenonrailPlayerFollowSaveResult.js'))
  );
  const armJs = readRel(root, 'content/js/tenonrailPrefetchArm.js');
  const armSyncJs = readRel(root, 'content/js/tenonrailPrefetchArmSync.js');
  const playWorkJs = readRel(root, 'content/js/tenonrailPlayWork.js');
  const playWorkSettleJs = readRel(root, 'content/js/tenonrailPlayWorkSettle.js');
  const js12Tail = readRel(root, 'content/version-lists/js-12-app-tail.php');
  pass(
    '规范 §4.2-488 按下 prepare 须写回 JS 就绪旗',
    /按下 prepare 成功却不写 JS 就绪旗/.test(std)
      && /SdyPrefetchArmSync/.test(armJs)
      && /Sync\.apply/.test(armJs)
      && /core\._armToken/.test(armJs)
      && /plug\.getState/.test(armJs)
      && /core\._nativeReady = !!st\.ready/.test(armSyncJs)
      && !/_nativeReady = true/.test(armSyncJs)
      && /engineReuse/.test(playWorkSettleJs)
      && /urlSame/.test(playWorkSettleJs)
      && /durValid/.test(playWorkSettleJs)
      && !/,\s*prepMs:\s*0,/.test(playWorkSettleJs)
      && js12Tail.indexOf('tenonrailPrefetchArmSync.js') >= 0
      && js12Tail.indexOf('tenonrailPrefetchArmSync.js') < js12Tail.indexOf('tenonrailPrefetchArm.js')
  );
  pass(
    '规范 §4.2-492 点第二首角标不得留在第一首',
    /点第二首后格子三竖条仍留在第一首/.test(std)
      && /reason: 'stale'/.test(readRel(root, 'content/js/tenonrailQueueActivate.js'))
      /* 2026-11-21 14fe4f719 同笔把锁改成 livePlayId／live !== cur／activate-stale-tok，
         five-tweaks 已跟，本册同一条漏跟 ⇒ 主树红。同步为同形，判据只严不松。 */
      && /livePlayId/.test(readRel(root, 'content/js/tenonrailQueueActivate.js'))
      && /live !== cur/.test(readRel(root, 'content/js/tenonrailQueueActivate.js'))
      && /activate-stale-tok/.test(readRel(root, 'content/js/tenonrailQueueActivate.js'))
      && /notifyHomePlaying\(!!box\.player\._wantPlaying, track\)/.test(readRel(root, 'content/js/tenonrailContentPlayer.js'))
      && /arguments\.length > 1 \? track/.test(readRel(root, 'content/js/tenonrailContentPlayer.js'))
      && /激活链过期不写回旧曲/.test(readRel(root, 'regression/local/five-tweaks.cjs'))
  );
  pass(
    '规范 §4.2-493 推荐冷启动先 setFocus 且每页 12',
    /首页幻灯片\/推荐格子冷启动后到/.test(std)
      && (function () {
        var boot = readRel(root, 'content/js/tenonrailContentBoot.js');
        var a = boot.indexOf("setFocus('home')");
        var b = boot.indexOf('SdyHomeShell.init');
        return a >= 0 && b >= 0 && a < b;
      })()
      && /return 12/.test(readRel(root, 'content/js/home/home-recommend.js'))
      && !/return 6/.test(readRel(root, 'content/js/home/home-recommend.js'))
      && /boot 先 setFocus 再 init/.test(readRel(root, 'regression/local/page-live-direct.cjs'))
  );
  pass(
    '规范 §4.2-494 连点作品字幕不得停在上一首',
    /连点作品字幕\/角标停在上一首/.test(std)
      && /_cutNextId/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /defer-cut/.test(readRel(root, 'content/js/tenonrailQueueActivate.js'))
      && /flushAfterAlign/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      /* 2026-10-24：D 刀主人已开，releaseCut 退出口调 flushPending 是被批准的目标；
         release 本体仍不得调它（切曲对齐只走 flushAfterAlign） */
      && (function () {
        var s = readRel(root, 'content/js/tenonrailCutAlign.js');
        var atCut = s.indexOf('function releaseCut(core, reason) {');
        var atFlush = s.indexOf('SdyQueueActivate.flushPending');
        return atCut > 0 && atFlush > atCut;
      })()
      && /self\.track = adopted/.test(readRel(root, 'content/player-shell/tenonrailPlayerNative.js'))
      && /sameSlot/.test(readRel(root, 'content/js/tenonrailContentPlay.js'))
      && /切曲中激活已拆 flush/.test(readRel(root, 'regression/local/five-tweaks.cjs'))
  );
  pass(
    '规范 §4.2-538 对齐后 settle 不得 clear 冲掉 packLanded',
    /对齐后 settle 仍 clearNative，空包晚到冲掉 packLanded/.test(std)
      && /var\s+aligned\s*=\s*!!\(eng\s*&&\s*String\(eng\)\s*===\s*next\)/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /!\s*aligned\s*&&\s*typeof\s+clearNative/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /updateNativePlayerUi\(src0,\s*\{\s*forceRepush:\s*true,\s*lyricsPack:\s*packFirst/.test(readRel(root, 'content/js/tenonrailLyricPaintLand.js'))
      && /pushOnce/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /verifyNatLanded/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /L2 blankOtherCue 对齐不 clear/.test(readRel(root, 'regression/local/lyric-release-flush.cjs'))
  );
  pass(
    '规范 §4.2-539 clear 等落地再装且推前比 want',
    /clear 火后即装 \/ 飞链旧包压新曲/.test(std)
      && /clearP\.then\(function/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /function wantStill/.test(readRel(root, 'content/js/tenonrailLyricPaintLand.js'))
      && /staleDrop/.test(readRel(root, 'content/js/tenonrailLyricPaintLand.js'))
      && /blankP\.then\(function\s*\(\)\s*\{\s*return\s*proceed/.test(readRel(root, 'content/js/tenonrailLyricPaintWait.js'))
      && /blankRet\.then\(afterBlank\)/.test(readRel(root, 'content/js/tenonrailLyricPaintAfter.js'))
      && /return \(pushed && typeof pushed\.then/.test(readRel(root, 'content/js/tenonrailNextLaneClear.js'))
  );
  pass(
    '规范 §4.2-540 方案审核标准结构性硬锚',
    /§4\.2-540/.test(std)
      && /方案审核标准只靠写后人工审/.test(std)
      && fs.existsSync(path.join(root, 'docs', '鲁班锁-方案审核标准.md'))
      && /checkPlanAuditStd/.test(readRel(root, 'scripts/lib/tenonrail-plan-audit-std.cjs'))
      && /checkPlanAuditStd/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-540/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /方案审核标准/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-audit-std.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-541 禁止窄扫冒充整份审',
    /§4\.2-541/.test(std)
      && /窄扫冒充整份审/.test(std)
      && /checkClaimFullScan|needsAuditStdK/.test(readRel(root, 'scripts/lib/tenonrail-plan-audit-std.cjs'))
      && /§4\.2-541/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && fs.existsSync(path.join(root, '.cursor', 'rules', 'plan-audit-selfcheck.mdc'))
      && /审法：|不等于全量扫|十六类表/.test(readRel(root, '.cursor/rules/plan-audit-selfcheck.mdc'))
      && /禁止窄扫冒充/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-audit-std.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-542 齐须先译硬锚再审',
    /§4\.2-542/.test(std)
      && /先译硬锚|齐.*硬锚/.test(std)
      && /checkQiTranslated|needsAuditStdL|rowHasVerifiableAnchor/.test(readRel(root, 'scripts/lib/tenonrail-plan-audit-std.cjs'))
      && /§4\.2-542/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /先译硬锚|齐须先译/.test(readRel(root, '.cursor/rules/plan-audit-selfcheck.mdc'))
      && /先译再审/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-audit-std.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-544 共享函数耗时须译 probe 与两行毫秒',
    /§4\.2-544/.test(std)
      && /needsSharedMs544/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /needsLeakShared544/.test(readRel(root, 'scripts/lib/tenonrail-plan-leak.cjs'))
      && /开刀前 Nms/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /§4\.2-544/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /10s 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs')).selfTest().length === 0
      && require(path.join(root, 'scripts/lib/tenonrail-plan-leak.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-556 未开刀也要执行记录与节清单',
    /§4\.2-556/.test(std)
      && /checkDeepRoot/.test(readRel(root, 'scripts/lib/tenonrail-plan-deep-root.cjs'))
      && /needsDeepRoot/.test(readRel(root, 'scripts/lib/tenonrail-plan-deep-root.cjs'))
      && /未开刀须有/.test(readRel(root, 'scripts/lib/tenonrail-plan-exec-log.cjs'))
      && /checkDeepRoot/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-deep-root.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-562 红点后台落私信正文',
    /§4\.2-562/.test(std)
      && /SdyMessageListAbsorb/.test(readRel(root, 'content/js/message-list-absorb.js'))
      && /saveMessagesToCache/.test(readRel(root, 'content/js/message-list-absorb.js'))
      && /SdyFetchLane\.run\(url, 0, start, 'prefetch'\)/.test(readRel(root, 'content/js/message-list-absorb.js'))
      && /message-list-absorb\.js/.test(readRel(root, 'content/version-lists/js-04-messages.php'))
      && /SdyMessageListAbsorb/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /SdyMessageListAbsorb/.test(readRel(root, 'docs/鲁班锁-全站车道说明.md'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-563 画列桩先于封装',
    /§4\.2-563/.test(std)
      && readRel(root, 'content/version-lists/js-04-messages.php').indexOf("'js/tenonrailMessagePaint.js',")
        < readRel(root, 'content/version-lists/js-04-messages.php').indexOf("'js/message-detail/message-render.js',")
      && /peel-inject/.test(readRel(root, 'regression/run.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-578 切曲 miss 一律 pause 且 flush 验落包',
    /§4\.2-578/.test(std)
      && /void wasOn/.test(readRel(root, 'content/js/tenonrailMiniPaintNow.js'))
      && /!wasOn\)\s*return Promise\.resolve\(core\.load/.test(readRel(root, 'content/js/tenonrailMiniPaintNow.js')) === false
      && /if \(!played\) return false/.test(readRel(root, 'content/js/tenonrailPlayWork.js'))
      && /flush-nat-miss/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /verifyNatLanded/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /function flushAfterAlign/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /_nativeTrackId\) !== String\(track\.id/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && /loadMiss 原生一律 pause/.test(readRel(root, 'regression/local/play-start-speed.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-579 行数涨+maxFn略降不得 stale',
    /§4\.2-579/.test(std)
      && /now\.lines > old\.lines\) return false/.test(readRel(root, 'scripts/lib/tenonrail-quality-metrics.cjs'))
      && /line grow \+ maxFn dip is not stale/.test(readRel(root, 'regression/local/quality-scan.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-580 首页先画缓存须有 REC_CACHE_KEY',
    /§4\.2-580/.test(std)
      && /var REC_CACHE_KEY\s*=\s*['"]sdy_rec_paint_v2['"]/.test(readRel(root, 'content/js/home/home-recommend.js'))
      && /localStorage\.getItem\(REC_CACHE_KEY\)/.test(readRel(root, 'content/js/home/home-recommend.js'))
      && /hadSlideFail/.test(readRel(root, 'content/js/tenonrailHomeRecommendApply.js'))
      && /SdyHomeRecommendApply/.test(readRel(root, 'content/js/tenonrailHomeRecommend.js'))
      && /现网 REC_CACHE_KEY 常量/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-581 为你推荐同级先起且横条限并发',
    /§4\.2-581/.test(std)
      && /poolLimit/.test(readRel(root, 'content/js/tenonrailHomePageLoad.js'))
      && /loadForYou/.test(readRel(root, 'content/js/tenonrailHomePageLoad.js'))
      && /loadForYou/.test(readRel(root, 'content/js/home/home-dirs.js'))
      && /sdy_foryou_paint_v1/.test(readRel(root, 'content/js/home/home-strips.js'))
      && /absorbForYouCache/.test(readRel(root, 'content/js/home/home-strips.js'))
      && /横条限并发2 \+ 为你同级/.test(readRel(root, 'regression/local/page-live-direct.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-587 目录 abort 与屏外横条误报门',
    /§4\.2-587/.test(std)
      && /err\.message\s*\|\|\s*err\.name/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
      && /r\.bottom\s*>\s*0/.test(readRel(root, 'content/js/tenonrailHomeRecStripVis.js'))
      && /tenonrailVipPay\.js/.test(readRel(root, 'regression/local/listing-health.cjs'))
      && /phase = 'opened'/.test(readRel(root, 'regression/local/near48-fault-repair.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-586 动态再进空列表重拉与 abort 入库',
    /§4\.2-586/.test(std)
      && /abortScope/.test(readRel(root, 'content/js/tenonrailPageDirectFetch.js'))
      && /empty-state/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && /reloadMomentsList/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && /__tenonrailMomentsInited = true/.test(readRel(root, 'content/js/momentsModule.js'))
      && /reason: timedOut \? 'timeout' : \(aborted \? 'abort' : 'http'\),/.test(readRel(root, 'content/js/tenonrailMomentsList.js'))
      && /reason: timedOut/.test(readRel(root, 'regression/locks/moments-settlement.cjs'))
      && /'timeout'/.test(readRel(root, 'regression/locks/moments-settlement.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-607 幻灯后再点须进刚点那首',
    /§4\.2-607/.test(std)
      && !/if \(!flying\) return onceSeek\(plug, id\)/.test(readRel(root, 'content/js/tenonrailCutMissHit.js'))
      && /if \(!still \|\| Date.now\(\) - t0 >= maxMs\)/.test(readRel(root, 'content/js/tenonrailCutMissHit.js'))
      && /(engId|playingId) === String\(item.id\)/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /var hadEng = !!\(core\._nativeTrackId/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /SdyMissWait\.note\(core\._cutNextId\)/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /(SdyPrefetchReady\.start\(track,\s*\{\s*armEngine:\s*1\s*\}\)|SdyLyricRetry\.warm\(nxWarm\))/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /hadEng/.test(std)
      && /!still/.test(std)
      && /if \(!ok && packCueN >= 1 && tid === want\) \{\s*noteFlushMiss/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /phase = 'after'/.test(readRel(root, 'regression/local/slide-press-miss.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-623 同一显层控件须同一标识符',
    /§4\.2-623/.test(std)
      && /checkOverlayIdent/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /同一显层控件须同一标识符/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-exact.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-622 失败显层须藏且缓存须有调用点',
    /§4\.2-622/.test(std)
      && /checkOverlayHide/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /checkCacheWrite/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /失败显层须写成功\/重试时藏/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-exact.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-621 选用最优不得只写超时关圈',
    /§4\.2-621/.test(std)
      && /needsBestNotFloor/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /选用行业最优解不得只写超时关圈/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /句读\|排印/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /选用行业最优不得只写超时关圈/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-audio-best.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-620 开刀清单分行且不得删并列失败枝',
    /§4\.2-620/.test(std)
      && /checkKeepFailBranch/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /checkCutLineRole/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /checkKeepFailBranch\(md, fails, exact\)/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /checkPageFailToast/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /开刀清单须标清签名行与要改赋值行/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-619 完结方案进历史方案目录',
    /§4\.2-619/.test(std)
      && /archiveIfLastKnife/.test(readRel(root, 'scripts/lib/tenonrail-plan-archive.cjs'))
      && /function pureGateClosePending\(/.test(readRel(root, 'scripts/lib/tenonrail-plan-archive.cjs'))
      && /成本件未写完/.test(std)
      && /docs\/历史方案/.test(readRel(root, 'scripts/lib/tenonrail-plan-archive.cjs'))
      && /作废归档/.test(readRel(root, 'scripts/lib/tenonrail-plan-archive.cjs'))
      && /DISPOSE_ARCHIVE/.test(readRel(root, 'scripts/lib/tenonrail-plan-archive.cjs'))
      && /docs根旧稿处置/.test(readRel(root, 'docs/鲁班锁-docs根旧稿处置.md'))
      && /migrateDocsRoot/.test(readRel(root, 'scripts/lib/tenonrail-plan-archive.cjs'))
      && /resolveDocsMd/.test(readRel(root, 'scripts/lib/tenonrail-docs-rel.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-archive.cjs')).selfCheck().ok === true
      && fs.existsSync(path.join(root, 'docs', '历史方案', 'README.md'))
      && ruleStampCovers(std)
  );
  pass(
    '方案归位口径统一：已发版按 ship-base 事实判，不靠「源码已落」文本留根',
    (function () {
      const arch = require(path.join(root, 'scripts/lib/tenonrail-plan-archive.cjs'));
      return /shippedByBase/.test(readRel(root, 'scripts/lib/tenonrail-plan-archive.cjs'))
        && /effectivePendingShip/.test(readRel(root, 'scripts/lib/tenonrail-plan-archive.cjs'))
        && /resolveDocsMdReal/.test(readRel(root, 'scripts/lib/tenonrail-docs-rel.cjs'))
        && /resolveDocsMdReal\(planRel, root\)/.test(readRel(root, 'scripts/tenonrail-plan-retro.cjs'))
        && /planIsArchived/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-copy.cjs'))
        && (readRel(root, 'scripts/lib/tenonrail-plan-review-copy.cjs').match(/planIsArchived\(planRel, root\)/g) || []).length >= 2
        && !/fs\.rmSync\(dir, \{ recursive: true, force: true \}\)/.test(readRel(root, 'scripts/lib/tenonrail-plan-archive.cjs'))
        && /installFsFallback/.test(readRel(root, 'scripts/tenonrail-plan-preflight.cjs'))
        && /installFsFallback/.test(readRel(root, 'scripts/tenonrail-plan-selfcheck.cjs'))
        && /installFsFallback/.test(readRel(root, 'scripts/tenonrail-cut-retro.cjs'))
        && arch.effectivePendingShip('状态：已开刀\n发版状态：源码已落未发\n', true) === false
        && arch.effectivePendingShip('状态：已开刀\n发版状态：源码已落未发\n', false) === true
        && arch.effectivePendingShip('状态：已开刀\n发版状态：已发版 OTA `1`\n', false) === false
        && /ship-base/.test(readRel(root, 'docs/鲁班锁-docs根旧稿处置.md'));
    })()
  );
  pass(
    '规范 §4.2-618 发版闸红须吸纳不得只重打',
    /§4\.2-618/.test(std)
      && /--bump/.test(readRel(root, 'scripts/tenonrail-virus-clock.cjs'))
      && /virus-stamp\.txt/.test(readRel(root, 'scripts/tenonrail-virus-clock.cjs'))
      && /产品提交晚于病毒库/.test(readRel(root, 'scripts/lib/tenonrail-plan-cut-guard.cjs'))
      && /deploy-gate-absorb/.test(readRel(root, '.cursor/rules/deploy-gate-absorb.mdc'))
      && /挡不住先读后声明/.test(readRel(root, '.cursor/rules/deploy-gate-absorb.mdc'))
      && /mustTicks\.indexOf\(tok\)/.test(readRel(root, 'scripts/lib/tenonrail-plan-chain.cjs'))
      && /VIRUS_CORE/.test(readRel(root, 'scripts/tenonrail-virus-clock.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-617 待核夹已退役（审方案改用 git diff）',
    /§4\.2-617/.test(std)
      && /REVIEW_COPY_RETIRED/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-copy.cjs'))
      && /checkReviewCopy/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-copy.cjs'))
      && /ensureReviewCopies/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-copy.cjs'))
      && /待核夹工序退役/.test(readRel(root, 'docs/鲁班锁-方案审后开刀固定流程-2026-10-29.md'))
      && /git diff <开刀父>\.\.<开刀 commit>/.test(readRel(root, 'docs/鲁班锁-方案审后开刀固定流程-2026-10-29.md'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-616 执行记录 diff 须对真文件',
    /§4\.2-616/.test(std)
      && /checkExecDiffTruth/.test(readRel(root, 'scripts/lib/tenonrail-plan-exec-log.cjs'))
      && /仍在真文件/.test(readRel(root, 'scripts/lib/tenonrail-plan-exec-log.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-exec-log.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-615 已开刀须发版状态且不落地本轮不消',
    /§4\.2-615/.test(std)
      && /needsShipState/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /发版状态：/.test(readRel(root, 'scripts/lib/tenonrail-plan-exec-log.cjs'))
      && /checkShelveClaim/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-614 写方案复现不上模拟器',
    /§4\.2-614/.test(std)
      && /needsRepro/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /--repro/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /写实施方案（未开工/.test(readRel(root, '.cursor/rules/emu-judge.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-613 未达终点不准发版',
    /§4\.2-613/.test(std)
      && /needsCloseLoop/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /发版：不准/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-612 先身份后写入不进 --check',
    /§4\.2-612/.test(std)
      && /needsKnifeFirst/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /听见：/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && /最后写入/.test(readRel(root, '.cursor/rules/plan-argue-self.mdc'))
      && /第一尺/.test(readRel(root, '.cursor/rules/plan-audio-best.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-611 刀心自证不进 --check',
    /§4\.2-611/.test(std)
      && /needsArgueSelf/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /checkArgueWalk/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /--argue/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /自证五步/.test(readRel(root, '.cursor/rules/plan-argue-self.mdc'))
      && !/611/.test((readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs').split('function checkPlanLeakOnly')[1] || '').split('function checkWriteShell')[0])
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-610 写作先成稿 --check 只拦执行漏',
    /§4\.2-610/.test(std)
      && /needsLeakOnlyCheck/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /--draft/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /写作成稿/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-609 三问须现网附近原文且套件读第二入口',
    /§4\.2-609/.test(std)
      && /needsNineTenthsCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /citeNearProduct/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /tenonrailSocialPlay\.js/.test(readRel(root, 'regression/local/slide-press-miss.cjs'))
      && /2c\./.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-608 过闸前完善三问闸只核标签',
    /§4\.2-608/.test(std)
      && /needsNineTenths/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /过闸前完善：/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /无飞：/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && /过闸前完善/.test(readRel(root, '.cursor/rules/plan-end-is-goal.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-606 修法对照表每刀比较后选用',
    /§4\.2-606/.test(std)
      && /needsPerKnifeBest/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /修法对照缺刀/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /分析比较后选最优/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /## 修法对照/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /不审哪边更好/.test(readRel(root, '.cursor/rules/plan-audio-best.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-audio-best.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-704 探测收成 ok 时留下 enabled',
    /§4\.2-704/.test(std)
      && /其余字段可以删/.test(std)
      && /put\("ok"/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java'))
      && /put\("enabled"/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java'))
  );
  pass(
    '规范 §4.2-696 不会轻易超时就当轮改对',
    /§4\.2-696/.test(std)
      && /不会轻易超时/.test(std)
      && /不会轻易超时就当轮改对/.test(readRel(root, '.cursor/rules/no-turn-timeout.mdc'))
      && /不会轻易超时就改对/.test(readRel(root, '.cursor/rules/deploy-no-block-chat.mdc'))
      && /当轮改对/.test(readRel(root, '.cursor/rules/deploy-gate-absorb.mdc'))
      && !/停下原因：可能超时/.test(readRel(root, '.cursor/rules/no-turn-timeout.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-695 闸红不是漏因',
    /§4\.2-695/.test(std)
      && /闸红不是漏因/.test(std)
      && /闸红不是漏因/.test(readRel(root, '.cursor/rules/no-turn-timeout.mdc'))
      && /闸红不是漏因/.test(readRel(root, '.cursor/rules/deploy-no-block-chat.mdc'))
      && /闸红不是漏因/.test(readRel(root, '.cursor/rules/deploy-gate-absorb.mdc'))
      && /禁止把「停下原因：闸红」写成漏因/.test(readRel(root, '.cursor/rules/no-turn-timeout.mdc'))
      && /禁止把「停下原因：闸红」写成漏因/.test(readRel(root, '.cursor/rules/deploy-no-block-chat.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-694 审核对照块须行锚且按开刀父可 apply',
    /§4\.2-694/.test(std)
      && /function checkReviewBlocksReplay\(/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /ref: reviewDiff\.planRef\(md\)/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /function replayBlockToHead\(/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-diff.cjs'))
      && /function checkHunkApplied\(/.test(readRel(root, 'scripts/lib/tenonrail-plan-cut-guard.cjs'))
      && /不可 apply/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && /无行号/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && /裸 @@ 不算/.test(std)
      && /裸 @@ 不算/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && /裸 @@ 不算/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-diff.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-694 两支反锁：无行锚红语不许退成单支、裸 @@ 判据不许各写一份（本件正文自带两支字面）',
    !/fails\.push\('第 ' \+ n \+ ' 个 diff 块无行锚：块内无 @@/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-diff.cjs'))
      && /function hasBareAt\(/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-diff.cjs'))
      && /hasBareAt: hasBareAt/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-diff.cjs'))
      && /reviewDiff\.hasBareAt\(b\.text\)/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs').indexOf('reviewDiff.hasBareAt(b.text)') >= 0
      && readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs').indexOf('/^@@(?!') < 0
      && /裸 @@ 不算/.test(readRel(root, 'regression/unit/plan-review-diff.test.cjs'))
      && /块内无 @@/.test(readRel(root, 'regression/unit/plan-review-diff.test.cjs'))
      && /裸 @@ 不算/.test(readRel(root, 'regression/local/ship-spec-lock.cjs'))
      && /块内无 @@/.test(readRel(root, 'regression/local/ship-spec-lock.cjs'))
  );

  pass(
    '规范 §4.2-693 回主人须真演回滚情况',
    /§4\.2-693/.test(std)
      && /needsTwentyOneD/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /真演回滚：/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /真演回滚：/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && /真演回滚：/.test(readRel(root, '.cursor/rules/plan-argue-self.mdc'))
      && /回主人必须有「真演回滚：」/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-692 产品刀回滚须真演过闸',
    /§4\.2-692/.test(std)
      && /checkRollbackDrilled/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /checkRollbackDrilled/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && /真演回滚/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-690 从有到无须分母与多少算过',
    /§4\.2-690/.test(std)
      && /needsTwentyOneB/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /从有到无须写分母/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /口径三要素/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-691 探针合同 key 须赋值原文',
    /§4\.2-691/.test(std)
      && /key: 赋值原文/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /key: 赋值原文/.test(readRel(root, 'scripts/lib/tenonrail-plan-audit-std.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-687 修法对照须选中的证伪条件',
    /§4\.2-687/.test(std)
      && /needsFalsifyChosen/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /选中的证伪条件：/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /选中的证伪条件：/.test(readRel(root, '.cursor/rules/plan-audio-best.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-audio-best.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-688 回滚须演练结果列',
    /§4\.2-688/.test(std)
      && /needsTwentyOneA/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /演练结果/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /演练结果/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && /needsShipRunbook/.test(readRel(root, 'scripts/lib/tenonrail-plan-assembly.cjs'))
      && /deploy:ota-only/.test(readRel(root, 'scripts/lib/tenonrail-plan-assembly.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-write-shell.cjs')).selfCheck().ok === true
      && require(path.join(root, 'scripts/lib/tenonrail-plan-assembly.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-689 跨窗认领或不适用',
    /§4\.2-689/.test(std)
      && /跨窗认领/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /跨窗认领/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-673 方案完美标准四维结论穷扫',
    /§4\.2-673/.test(std)
      && /checkPlanPerfection/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /方案完美标准/.test(readRel(root, 'scripts/lib/tenonrail-plan-perfection.cjs'))
      && /方案完美标准/.test(readRel(root, '.cursor/rules/plan-perfection-standard.mdc'))
      && /方案完美标准/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && /刀心/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && /无漏洞/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-684 闸挂口行号须对上函数',
    /§4\.2-684/.test(std)
      && /checkHangLineLive/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkHangLineLive/.test(readRel(root, 'scripts/lib/tenonrail-plan-audit-std.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-683 返回空须写调用方是否停下',
    /§4\.2-683/.test(std)
      && /checkCaseSplit/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkCaseSplit/.test(readRel(root, 'scripts/lib/tenonrail-plan-perfection.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-682 异步形参须写取数时机',
    /§4\.2-682/.test(std)
      && /checkCallOrderCite/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkCallOrderCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-perfection.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-681 漏因类不得写这一次的序号个数和量',
    /§4\.2-681/.test(std)
      && /LEAK_CLASS_NARROW_SHAPE/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /第几个参数/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && /先点一套本方案正文没有的名词/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-680 同一新动作一个写入主人',
    /§4\.2-680/.test(std)
      && /checkSameActionOneWriter/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkSameActionOneWriter/.test(readRel(root, 'scripts/lib/tenonrail-plan-perfection.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-679 写方案过闸当轮 git 入库',
    /§4\.2-679/.test(std)
      && /写实施方案/.test(readRel(root, '.cursor/rules/commit-every-change.mdc'))
      && /过闸即入库/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && /--check` 绿后当轮入库/.test(readRel(root, 'docs/鲁班锁-运维维护手册.md'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-605 安全开刀发版须病毒库与真 L2',
    /§4\.2-605/.test(std)
      && /strongForbid/.test(readRel(root, 'scripts/lib/tenonrail-plan-l2.cjs'))
      && /实现审计必须逐环点名/.test(readRel(root, 'scripts/lib/tenonrail-plan-harden.cjs'))
      && /listOrphans/.test(readRel(root, 'scripts/lib/tenonrail-probe-catalog.cjs'))
      && readRel(root, 'scripts/tenonrail-free-id.cjs').indexOf('=>\\s*\\{') >= 0
      && /pay\.notify/.test(readRel(root, 'regression/local/accept-node-probes.json'))
      && /hash_equals\(tenonrail_private_secret\(\)/.test(readRel(root, 'regression/local/security-cache-lockout.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-604 记账与现象金路径拆开',
    /§4\.2-604/.test(std)
      && /needsLedgerSep/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /needsFlagWindow/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /needsAcceptKind/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /探针从有到无/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /金路径不得把记账探针/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /LEDGER/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /extra\\\.\\w\+/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /§4\.2-604/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-603 日常与写方案两脚本须来源',
    /§4\.2-603/.test(std)
      && /来源：修过没修好/.test(readRel(root, 'scripts/tenonrail-daily-debug.cjs'))
      && /本脚本不调方案闸/.test(readRel(root, 'scripts/tenonrail-daily-debug.cjs'))
      && /needsOrigin/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /两条脚本/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-602 填格即闸能核根因不进闸',
    /§4\.2-602/.test(std)
      && /根因确认：/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /needsPreGate/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /闸绿写成根因/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /根因\/刀心\/能否消现象不进闸/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /根因确认：/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && /§4\.2-602/.test(readRel(root, '.cursor/rules/plan-end-is-goal.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-601 闸只查漏禁止红项当提纲',
    /§4\.2-601/.test(std)
      && /checkWriteShell/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /不准用红项当写作提纲/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /邻居套件须仍绿/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /问你：无/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /不等于\(整份审\|全量扫\)/.test(readRel(root, 'scripts/lib/tenonrail-plan-audit-std.cjs'))
      && /不改 five-tweaks\|未换锁/.test(readRel(root, 'scripts/lib/tenonrail-plan-full-scan-gap.cjs'))
      && /§4\.2-601/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-600 随机睡眠底须对 App 且进对照表',
    /§4\.2-600/.test(std)
      && /background: rgba\(255, 255, 255, 0\.22\)/.test(readRel(root, 'content/css/player-modes.css'))
      && modeRules.has('body.tenonrail-mode-random .full-tool-btn--sleep', { background: 'rgba(255, 255, 255, 0.22)' }, '')
      && /0x38FFFFFF/.test(readRel(root, 'regression/local/visual-same-spec.json'))
      && /sleep-bg/.test(readRel(root, 'regression/local/visual-same-spec.json'))
      && /color: #000/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('.full-tool-btn--sleep', { color: '#000' }, '')
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-599 三问须函数走完闸只拦错',
    /§4\.2-599/.test(std)
      && /走完判据：/.test(readRel(root, 'scripts/lib/tenonrail-plan-walk.cjs'))
      && /checkGoalPath/.test(readRel(root, 'scripts/lib/tenonrail-plan-walk.cjs'))
      && /闸只拦错，不是终点/.test(readRel(root, '.cursor/rules/plan-end-is-goal.mdc'))
      && /闸只拦已知错/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-585 方案终点不是过闸',
    /§4\.2-585/.test(std)
      && /过闸≠达到预期|终点三问/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /终点三问|过闸当唯一目标|plan-end-is-goal/.test(readRel(root, '.cursor/rules/plan-end-is-goal.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-584 维修论证须窗内层字段',
    /§4\.2-584/.test(std)
      && /aheadHit\|authMs\|seekHit/.test(readRel(root, 'scripts/lib/tenonrail-plan-argue-loop.cjs'))
      && /改完后层字段怎么变/.test(readRel(root, 'scripts/lib/tenonrail-plan-argue-loop.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-583 幻灯片后切曲 waitHit 轮询与幻灯席位',
    /§4\.2-583/.test(std)
      && /SdyAheadWant\.bump\(core\)/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /c\s*&&\s*c\._cutPending/.test(readRel(root, 'content/js/tenonrailHomeIdleAhead.js'))
      && /SLIDE_CAP/.test(readRel(root, 'content/js/tenonrailHomeIdleAhead.js'))
      && /maxMs\s*=\s*600/.test(readRel(root, 'content/js/tenonrailCutMissHit.js'))
      && !/playingId\)[\s\S]{0,80}SdyAheadWant\.bump\(core\)/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /phase\s*=\s*'opened'/.test(readRel(root, 'regression/local/slide-cut-lag.cjs'))
      && /正锁-waitHit 飞行轮询/.test(readRel(root, 'regression/local/slide-cut-lag.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-582 缺口补证漏因须错误完成标准',
    /§4\.2-582/.test(std)
      && /错误完成标准|证据闭合|刀心偏置/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /错误完成标准/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && /§4\.2-582/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-588 吸纳深锚只认区禁止全文放行窄读',
    /§4\.2-588/.test(std)
      && /needsZoneOnlyDeep|未贴行号/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /§4\.2-588/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-589 删掉少做了强制字样',
    /§4\.2-589/.test(std)
      && /!needsDeepLeak\(ver\) && !\/少做了/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /禁止靠「少做了」字样过闸|已删该强制/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-590 少做了须同行深锚禁止区级放行',
    /§4\.2-590/.test(std)
      && /needsPerBulletDeep/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /同行深锚|区级一词放行/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /§4\.2-590/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-591 真吸纳须仓内落点禁同质深句',
    /§4\.2-591/.test(std)
      && /needsTrueAbsorb/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /checkTrueAbsorbLanded|同质句/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /§4\.2-591/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-594 开刀清单与开刀父提交 HEAD',
    /§4\.2-594/.test(std)
      && /needsCutSheet/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /checkCutSheet/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /开刀清单/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /§4\.2-594/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-593 精确实现须审核对照完整 diff',
    /§4\.2-593/.test(std)
      && /needsReviewHunk/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /checkReviewHunks/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /审核对照/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /§4\.2-593/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-592 权宜/止血须不选行业最优句',
    /§4\.2-592/.test(std)
      && /needsBestNotHemo/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /不选：/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /§4\.2-592/.test(readRel(root, '.cursor/rules/plan-audio-best.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-577 查原因先穷扫现网才探针',
    /§4\.2-577/.test(std)
      && /查原因顺序/.test(readRel(root, '.cursor/rules/no-guess-without-probe.mdc'))
      && /探针是最后一招/.test(readRel(root, '.cursor/rules/no-guess-without-probe.mdc'))
      && /禁止加探针/.test(readRel(root, '.cursor/rules/no-guess-without-probe.mdc'))
      && /先穷扫现网代码/.test(readRel(root, 'docs/鲁班锁-运维维护手册.md'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-576 离开随机页 meta 须插回搜索前',
    /§4\.2-576/.test(std)
      && /insertBefore\(meta, before\)/.test(readRel(root, 'content/js/tenonrailRandomWebUi.js'))
      && /player-search-container/.test(readRel(root, 'content/js/tenonrailRandomWebUi.js'))
      && !/else if \(hdr && meta\.parentNode !== hdr\) hdr\.appendChild\(meta\)/.test(readRel(root, 'content/js/tenonrailRandomWebUi.js'))
      && /leave-random meta before search/.test(readRel(root, 'regression/local/random-page.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-575 开刀守卫 --cut-guard',
    /§4\.2-575/.test(std)
      && /function checkCutGuard/.test(readRel(root, 'scripts/lib/tenonrail-plan-cut-guard.cjs'))
      && /--cut-guard/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-cut-guard.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-574 列表 LIST_TIMEOUT 与私信有行不 toast',
    /§4\.2-574/.test(std)
      && /LIST_TIMEOUT/.test(readRel(root, 'content/js/tenonrailAbortFetch.js'))
      && /after_id/.test(readRel(root, 'api/get-messages.php'))
      && /flying < 2/.test(readRel(root, 'content/js/homeHejiTypeRec.js'))
      && !/Promise\.all\(KINDS\.map/.test(readRel(root, 'content/js/homeHejiTypeRec.js'))
      && /home-list-timeout/.test(readRel(root, 'regression/run.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-573 调用原文与已吸纳须贴行',
    /§4\.2-573/.test(std)
      && /调用原文：/.test(readRel(root, 'scripts/lib/tenonrail-plan-cite-full.cjs'))
      && /闸行号：/.test(readRel(root, 'scripts/lib/tenonrail-plan-cite-full.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-cite-full.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-572 被调签名与调用方穷扫',
    /§4\.2-572/.test(std)
      && /被调签名：/.test(readRel(root, 'scripts/lib/tenonrail-plan-cite-full.cjs'))
      && /调用方穷扫：/.test(readRel(root, 'scripts/lib/tenonrail-plan-cite-full.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-cite-full.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-571 教训按根因类，窄闸不当根因',
    /§4\.2-571/.test(std)
      && /根因类（2026-10-12g）/.test(std)
      && /checkCiteFull/.test(std)
      && /只核行号附近原文/.test(std)
      && /新号必须写进这张表/.test(std)
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-570 任何反馈都走吸收',
    /§4\.2-570/.test(std)
      && /主人反馈/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /任何反馈/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-569 行号片段不算现网对齐',
    /§4\.2-569/.test(std)
      && /从签名读到函数结束/.test(std)
      && /审读摘录/.test(std)
      && /禁止全文/.test(std)
      && /checkCiteFull/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /函数签名：/.test(readRel(root, 'scripts/lib/tenonrail-plan-cite-full.cjs'))
      && /现网没有/.test(readRel(root, '.cursor/rules/plan-cite-full.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-cite-full.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-568 修法对照主流音频或行业最优',
    /§4\.2-568/.test(std)
      && /checkAudioBest/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /选用：主流音频APP/.test(readRel(root, 'scripts/lib/tenonrail-plan-audio-best.cjs'))
      && /外厂不是现网/.test(readRel(root, '.cursor/rules/plan-audio-best.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-audio-best.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-567 未登录警告、目录取消、现签原文',
    /§4\.2-567/.test(std)
      && /login-required/.test(readRel(root, 'includes/crash-log/crash-log-issues.php'))
      && /return 'warn'/.test(readRel(root, 'includes/crash-log/crash-log-issues.php'))
      && /AbortError/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
      && /code: data && data\.code/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-566 免费导出、切曲有正文、发现榜取消',
    /§4\.2-566/.test(std)
      /* 2026-11-23a：导出不再按 flag 出免费形态（§4.2-605 只打带开关的付费版），
         旧判据「必须能出 true/false」随口径一起作废，改判「恒 paid 且不按 flag 分支」。 */
      && /"listing_free":false};<\/script>/.test(readRel(root, 'scripts/content-export-html.cjs'))
      && !/listingFreeExport\(\)\s*\?/.test(readRel(root, 'scripts/content-export-html.cjs'))
      && /§4\.2-605/.test(std)
      && /updateNativePlayerUi\(track, \{ forceRepush: true \}\)/.test(readRel(root, 'content/js/tenonrailNextLaneClear.js'))
      && /AbortError/.test(readRel(root, 'content/js/discoverRank.js'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-565 进详情不 persist disk-zero 未量不报叠行',
    /§4\.2-565/.test(std)
      && /classList\.contains\('hidden'\)/.test(readRel(root, 'content/js/message-list-unread.js'))
      && /getElementById\('message-list-container'\)/.test(readRel(root, 'content/js/message-list-unread.js'))
      && /progressGap != null/.test(readRel(root, 'content/js/nativePlayerAcceptSeek.js'))
      && /eight-hour-repair/.test(readRel(root, 'regression/run.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-564 点开不写列表时间为现在',
    /§4\.2-564/.test(std)
      && /updated_at:\s*updateData\.last_message_time/.test(readRel(root, 'content/js/messageListModule.js'))
      && readRel(root, 'content/js/messageListModule.js').indexOf('updated_at: updateData.last_message_time || new Date().toISOString()') < 0
      && /不得变成「刚刚」/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-561 画列 AvatarHelper 须注入',
    /§4\.2-561/.test(std)
      && /var AvatarHelper = ctx\.AvatarHelper/.test(readRel(root, 'content/js/tenonrailMessagePaint.js'))
      && /SdyMessageUtils\.AvatarHelper/.test(readRel(root, 'content/js/message-detail/message-render.js'))
      && /AvatarHelper/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-560 详情零件禁止裸 debugSystem 等标识',
    /§4\.2-560/.test(std)
      && (/SdyMessageLoad && global\.SdyMessageLoad\.debugSystem/.test(readRel(root, 'content/js/message-detail/message-render.js'))
        || /SdySocialDoor\.get\(\s*['"]messages\.load['"]\s*\)/.test(readRel(root, 'content/js/message-detail/message-render.js'))
        || /SdyMessageUtils\.messagePart\(\s*['"]messages\.load['"]\s*\)/.test(readRel(root, 'content/js/message-detail/message-render.js')))
      && /SdyMessageUtils\.checkUserLogin/.test(readRel(root, 'content/js/message-detail/message-composer.js'))
      && (/SdyMessageSend\.sendMessage/.test(readRel(root, 'content/js/message-detail/message-composer.js'))
        || /SdySocialDoor\.get\(\s*['"]messages\.send['"]\s*\)/.test(readRel(root, 'content/js/message-detail/message-composer.js'))
        || /SdyMessageUtils\.messagePart\(\s*['"]messages\.send['"]\s*\)/.test(readRel(root, 'content/js/message-detail/message-composer.js')))
      && /SdyMessageRead\.handleRecipientReadStatusEvent/.test(readRel(root, 'content/js/message-detail/message-poll.js'))
      && /const loadStartTime = performance\.now\(\)/.test(readRel(root, 'content/js/message-detail/message-load.js'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-559 检查更新有 pending 不得先打壳号',
    /§4\.2-559/.test(std)
      && /pending0 \? Promise\.resolve\(false\)/.test(readRel(root, 'content/js/tenonrailProfileUpdate.js'))
      && /不得先 `resolveApkRequired/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-558 近窗红点点赞货架误报',
    /§4\.2-558/.test(std)
      && /self-unread-badge/.test(readRel(root, 'content/js/message-list-unread.js'))
      && /panel\.hidden/.test(readRel(root, 'content/js/tenonrailActCommit.js'))
      && /listing_free/.test((readRel(root, 'content/js/vipIntroModule.js').match(/function load\(forceNet\) \{[\s\S]{0,180}/) || [''])[0])
      && /无徽标不 persist/.test(readRel(root, 'regression/local/hour-log-repair.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-557 窗内行须归刀探针或不是故障',
    /§4\.2-557/.test(std)
      && /窗内归类/.test(readRel(root, 'scripts/lib/tenonrail-plan-deep-root.cjs'))
      && /不是故障/.test(readRel(root, 'scripts/lib/tenonrail-plan-deep-root.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-555 MediaSession/通知跟引擎正在响',
    /§4\.2-555/.test(std)
      && /stMs && stMs.playing === true/.test(readRel(root, 'content/js/tenonrailContentPlayer.js'))
      && /want-not-eng/.test(readRel(root, 'content/js/tenonrailMediaSession.js'))
      && /if \(!liveCh\) return/.test(readRel(root, 'content/player-shell/tenonrailPlayerNative.js'))
      && /getCurrentMediaItem\(\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-554 点播不挂未发预取袋且 loadCut 本机出字',
    /§4\.2-554/.test(std)
      && /playNow && !bag\.fired/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /arm\.urlOf/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /staleApply/.test(readRel(root, 'content/player-shell/lyricSplitMiss.js'))
      && /load-cut-local/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-553 私信详情先本地再增量且 8s 超时',
    /§4\.2-553/.test(std)
      && /function resolveCachedMessages/.test(readRel(root, 'content/js/messageCacheResolve.js'))
      && /function fetchMessageApi/.test(readRel(root, 'content/js/message-detail/message-load.js'))
      && /pickLocalMessages/.test(readRel(root, 'content/js/message-detail/message-load.js'))
      && /message\.detail\.load/.test(readRel(root, 'content/js/message-detail/message-load.js'))
      && /8000/.test(readRel(root, 'content/js/message-detail/message-load.js'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-552 私信详情 toast 禁止裸 showToast',
    /§4\.2-552/.test(std)
      && /SdyMessageUtils\.showToast/.test(readRel(root, 'content/js/message-detail/message-block.js'))
      && !/showToast:\s*showToast/.test(readRel(root, 'content/js/message-detail/message-block.js'))
      && /SdyMessageUtils\.showToast/.test(readRel(root, 'content/js/message-detail/message-composer.js'))
      && !/showToast:\s*showToast/.test(readRel(root, 'content/js/message-detail/message-composer.js'))
      && /详情拉黑无裸 showToast/.test(readRel(root, 'regression/local/free-id.cjs'))
      && /§4\.2-552/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-551 动态筛选须 absApi 同站车道',
    /§4\.2-551/.test(std)
      && /get_users/.test(readRel(root, 'content/js/tenonrailMomentsFilter.js'))
      && /absApi/.test(readRel(root, 'content/js/tenonrailMomentsFilter.js'))
      && /SdyFetchLane\.run/.test(readRel(root, 'content/js/tenonrailMomentsFilter.js'))
      && !/fetch\('\/api\/moments\.php\?action=get_users'/.test(readRel(root, 'content/js/tenonrailMomentsFilter.js'))
      && /tenonrailAbsApi/.test(readRel(root, 'content/js/native/native-config.js'))
      && /SdyNativeConfig\.absApi/.test(readRel(root, 'content/js/momentsPublish.js'))
      && !/fetch\(['`]\/api\//.test(readRel(root, 'content/js/momentsPublish.js'))
      && !/fetch\(['`]\/api\//.test(readRel(root, 'content/js/tenonrailMomentsFeed.js'))
      && !/fetch\(['`]\/api\//.test(readRel(root, 'content/js/momentDetailModule.js'))
      && /§4\.2-551/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-550 邻曲 403 不 toast 要点曲',
    /§4\.2-550/.test(std)
      && /yp403-leave/.test(readRel(root, 'content/player-shell/tenonrailPlayerNative.js'))
      && /yp403-reload/.test(readRel(root, 'content/player-shell/tenonrailPlayerNative.js'))
      && /exp - Date.now\(\) \/ 1000 < 90/.test(readRel(root, 'content/player-shell/tenonrailPlayerNative.js'))
      && /§4\.2-550/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-549 方案须链索引看见行',
    /§4\.2-549/.test(std)
      && /checkChainIndexCite/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkChainIndexCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-chain-index.cjs'))
      && /§4\.2-549/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /链索引：§/.test(readRel(root, 'docs/鲁班锁-查根因链索引.md'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-chain-index.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-548 过期签不得 seek 死链',
    /§4\.2-548/.test(std)
      && /seek-stale-exp/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /\[Ee\]xpires=/.test(readRel(root, 'content/js/tenonrailAudioAccessFresh.js'))
      && /seek-stale-exp/.test(std)
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-547 play 外过期预取不得杀 play',
    /§4\.2-547/.test(std)
      && /function abortStalePrefetch/.test(readRel(root, 'content/js/tenonrailFetchLaneStale.js'))
      && /scope !== 'play'/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
      && /abortStalePrefetch/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
      && /String\(slot\.scope \|\| ''\) === 'play'/.test(readRel(root, 'content/js/tenonrailFetchLaneStale.js'))
      && !/killVisible/.test(readRel(root, 'content/js/tenonrailFetchLaneStale.js'))
      && /§4\.2-547/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-546 日常查根因须证伪已选层',
    /§4\.2-546/.test(std)
      && /checkDailyFalsify|needsDailyFalsify/.test(readRel(root, 'scripts/tenonrail-debug-settle.cjs'))
      && /§4\.2-546/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /证伪已选层/.test(readRel(root, '.cursor/rules/no-guess-without-probe.mdc'))
      && /checkDailyFalsify/.test(readRel(root, '.cursor/rules/crash-log-first.mdc'))
      && require(path.join(root, 'scripts/tenonrail-debug-settle.cjs')).checkDailyFalsify('只有 extra').verdict === 'falsify-missing'
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-545 审须证伪已选层禁止只圆已选刀',
    /§4\.2-545/.test(std)
      && /checkFalsifyChosen|needsAuditStd11/.test(readRel(root, 'scripts/lib/tenonrail-plan-audit-std.cjs'))
      && /§4\.2-545/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /证伪已选层|禁止只圆已选刀/.test(readRel(root, '.cursor/rules/plan-audit-selfcheck.mdc'))
      && /证伪已选层|主人看见/.test(readRel(root, 'docs/鲁班锁-方案审核标准.md'))
      && /checkFalsifyChosen/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-audit-std.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-543 审核闸挂口与探针合同硬锚',
    /§4\.2-543/.test(std)
      && /checkHangCiteAudit|checkProbeContractDetail|needsAuditStdM/.test(readRel(root, 'scripts/lib/tenonrail-plan-audit-std.cjs'))
      && /§4\.2-543/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /失败判据|挂口/.test(readRel(root, '.cursor/rules/plan-audit-selfcheck.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-audit-std.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  pass(
    '字幕首屏切曲窗解绑（§4.2-756）',
    /cutHead: true, lite: true/.test(readRel(root, 'content/js/tenonrailContentPlayer.js'))
      && /_cutHeadPushedFor/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && !/color: #999;\s*\n\}/.test((readRel(root, 'content/css/content-app.css').match(/\.mini-player\.is-cut-loading \.mini-title \{[^}]*\}/) || [''])[0])
  );
  pass(
    '一期 voice-lyric-lift 加载态与 hydrate',
    /is-cut-loading/.test(readRel(root, 'content/player-shell/tenonrailMiniSyncTrack.js'))
      && /SdyFillTrackLyrics\.run/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /core\._wantPlaying = false/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /mini-bar\.loading/.test(readRel(root, 'content/js/tenonrailContentPlayer.js'))
      && /loading-on/.test(readRel(root, 'content/player-shell/tenonrailMiniSyncTrack.js'))
      && /loading-off/.test(readRel(root, 'content/player-shell/tenonrailMiniSyncTrack.js'))
      && /wantPlaying && mini && !mini.hidden && !extra.loadingOn/.test(readRel(root, 'content/js/tenonrailContentPlayer.js'))
      && /acceptSampleSkip/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && /is-cut-loading/.test(readRel(root, 'content/css/content-app.css'))
  );
  pass(
    '规范 §4.2-491 work 探针读袋 mark 且 foryou/search 挂签',
    /work 探针 authMs 恒 0|残差冒充 firstByte/.test(std)
      && /_lastLoadMark/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && /trackId:/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && /SdyPlayWorkSettle\.settlePlayWorkAccept/.test(playWorkJs)
      && /mark\.auth/.test(playWorkSettleJs)
      && /mark\.wait/.test(playWorkSettleJs)
      && !/authX && authX\.authMs/.test(playWorkSettleJs)
      && /tenonrailListAttachSignedPlayUrl/.test(readRel(root, 'api/library/home-foryou.php'))
      && /tenonrailSearchSignWorks/.test(readRel(root, 'api/content/search.php'))
      && /play-probe-sign/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-484 壳导出结果里要有登录层和设置层',
    /壳上的页只核对 PHP 源文件/.test(std)
      && loginAt >= 0
      && settingsAt >= 0
      && quickAt > loginAt
      && logoutAt > quickAt
      && eaten.indexOf('id="loginModal"') < 0
  );
  pass(
    '规范 §4.2-483 进首页不再强制换页到个人中心',
    /进首页强制换页再落到个人中心/.test(std)
      && /checkOtaHotUpdate\(\{ from: 'auto-behind' \}\)/.test(buildInfo)
      && !/kickOtaEscape\('splash-home'\)/.test(buildInfo)
      && !/kickOtaEscape\(fromHome \? 'splash-home' : 'splash-timeout'\)/.test(shellSplash)
      && !/kickOtaEscape\('profile-dead'\)/.test(contentNav)
      && !/opts\.reloadAfter \|\| hotUpdateEntryDead\(\)/.test(nativeOta)
      && /if \(opts\.reloadAfter && \(settingsTap \|\| !global\.SdyNativeApk\.apkGate\.required\)\)/.test(nativeOta)
  );
  const profileUpdateJs = readRel(root, 'content/js/tenonrailProfileUpdate.js');
  pass(
    '规范 §4.2-489 设置检查更新壳落后仍可热更刷新',
    /设置检查更新壳落后独占 APK 不刷新/.test(std)
      && /function continueOtaOrLatest\(/.test(profileUpdateJs)
      && /continueOtaOrLatest\(\)/.test(profileUpdateJs)
      && /reason: settingsTap \? 'apk-and-ota' : 'skip-ota'/.test(nativeOta)
      && /\(global\.SdyNativeApk\.apkGate\.required \|\| global\.SdyNativeApk\.apkGate\.optional\) && from !== 'settings-tap'/.test(nativeOta)
      && /if \(opts\.reloadAfter && \(settingsTap \|\| !global\.SdyNativeApk\.apkGate\.required\)\)/.test(nativeOta)
      && /skip-ota/.test(nativeOta)
  );
  pass(
    '规范 §4.2-490＋§4.2-676 新壳 boot=0 不凭空造 pending；未知按已应用号判且必留痕',
    /新壳后 boot=0 假 pending 红点仍刷新/.test(std)
      && /本页开机号未知时，不准用磁盘号凭空写成待刷新/.test(nativeOta)
      && /if \(!boot\) \{\s*return pack;/.test(nativeOta.replace(/\r/g, ''))
      && /开机号未知/.test(nativeOta)
      && /发版／热更效果的复验/.test(std)
      && /判据必须取\*\*正在跑的那一代代码\*\*的指纹/.test(std)
      && /两桶各给一次数/.test(std)
      && /function appliedOtaRevision\(\)/.test(nativeOta)
      && /ota\.pending-unknown/.test(nativeOta)
      && /ota\.boot-rev-unknown/.test(nativeOta)
      && /if \(global\.__tenonrailPageBootLocked \|\| appliedThisSession\)/.test(nativeOta)
      && /activeNow >= remoteNow && !pendingNow/.test(profileUpdateJs)
      && /var ref = boot > 0 \? boot : appliedOtaRevSafe\(\);/.test(profileUpdateJs)
  );
  pass(
    '反向：§4.2-490 那两形一静默一装最新，都不许回到码里',
    !/if \(!boot\) \{[\s\S]{0,220}return false;/.test(nativeOta)
      && !/if \(!live\) \{\s*return;/.test(nativeOta.replace(/\r/g, ''))
      && !/var showReload = !!\(bootNow/.test(profileUpdateJs)
      && !/return !!\(pack && pack.entryUrl && want\)/.test(nativeOta)
      && !/live >= want && \(!remote \|\| live >= remote\)/.test(nativeOta)
  );
  pass(
    '规范 §4.2-482 壳静态页保留登录层和设置层',
    /壳静态页把登录层和设置层剥掉/.test(std)
      && /<\?php require __DIR__ \. '\/settings\.php'; \?>/.test(overlayIndex)
      && !/^<\?php\s*\n/.test(overlayIndex)
  );
  pass(
    '规范 §4.2-481 雾缓冲半边长不得再拧成四分之一',
    /雾半边长之后间隔仍是 50 毫秒/.test(std)
      && /不得再拧成四分之一边长/.test(std)
      && /Math\.max\(1, width \/ 2\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java'))
      && !/Math\.max\(1, width \/ 4\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java').replace(/width \/ 4 - 8/g, ''))
  );
  pass(
    '规范 §4.2-533 雾四分之一缓冲观感稀碎改回半边长',
    /雾四分之一缓冲观感稀碎/.test(std)
      && /ensureHalf.*width \/ 2|Math\.max\(1, width \/ 2\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java'))
      && /Math\.max\(1, width \/ 2\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java'))
      && /Math\.max\(1, height \/ 2\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java'))
  );
  pass(
    '规范 §4.2-535 开刀状态自洽',
    /文首未开刀与执行记录/.test(std)
      && /checkPlanOpenState/.test(std)
      && fs.existsSync(path.join(root, 'scripts', 'lib', 'tenonrail-plan-open-state.cjs'))
      && /checkPlanOpenState/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-534 雾 blit 禁止 Y 翻',
    /雾 blit Y 翻升腾变下沉/.test(std)
      && /texture2D\(uTex,vUv\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java'))
      && !/1\.0-vUv\.y/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlCloudRenderer.java'))
  );
  pass(
    '规范 §4.2-480 拙楷不在主线程解析',
    /开随机页在主线程解析整份拙楷/.test(std)
      && /SdyBg\.ioTag\("tenonrail-cmap", \(\) -> runParse\(app\)\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyFontCmap.java'))
  );
  pass(
    '规范 §4.2-479 动态地址与出声不再空等',
    /动态相对地址、出声空等 4 秒/.test(std)
      && /SdyNativeConfig\.absApi/.test(readRel(root, 'content/js/tenonrailMomentsList.js'))
      && /var waitP = Promise\.resolve\(true\)/.test(readRel(root, 'content/player-shell/nativePlaylistTimeout.js'))
      && /TenonRailLoginModal\.hide/.test(readRel(root, 'content/js/tenonrailProfileView.js'))
      && /progress-keep-row/.test(readRel(root, 'content/js/tenonrailProgressKeep.js'))
      && /fogLumSampled !== 0/.test(readRel(root, 'content/js/nativePlayerAcceptCloud.js'))
  );
  pass(
    '规范 §4.2-478 关预取仍要认播放器里已有的曲',
    /关预取仍要认播放器里已有的曲/.test(std)
      && /播放器里已有这首就 seek/.test(std)
      && !/3200/.test(readRel(root, 'content/js/tenonrailCutMissHit.js'))
  );
  pass(
    '规范 §4.2-477 日志只是信号',
    /日志只是信号却当成根因/.test(std)
      && /日志只是信号，要写明优化失效、被覆盖、被删还是走错枝/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /日志只是信号，告诉该打开哪条链/.test(readRel(root, '.cursor/rules/repair-dan.mdc'))
  );
  pass(
    '规范 §4.2-476 不能保证却停笔',
    /不能保证却停笔/.test(std)
      && /整份维修方案除变更日志/.test(std)
      && /后半段也不能停：不能保证就继续查根因/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /split\(\/\\n## 变更日志\/\)/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /必须保证改完就能改好/.test(readRel(root, '.cursor/rules/repair-dan.mdc'))
      && /方案正文除变更日志外不准写没走到/.test(readRel(root, '.cursor/rules/repair-dan.mdc'))
  );
  pass(
    '规范 §4.2-475 还有分支却算查完',
    /还有分支却算查完/.test(std)
      && /还有尽头或分支没查完，不能算查完/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /还有分支没有查完，就不能算查完/.test(readRel(root, '.cursor/rules/repair-dan.mdc'))
  );
  pass(
    '规范 §4.2-474 没走完写成不可抗力',
    /没走完写成不可抗力/.test(std)
      && /不可抗力只许现有科技无法达到/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /现有硬件无法做到，代码逻辑不成立/.test(readRel(root, '.cursor/rules/repair-dan.mdc'))
  );
  pass(
    '规范 §4.2-473 不可抗力停在记账行',
    /不可抗力停在记账行/.test(std)
      && /不可抗力停在记账行，调用方没打开/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /调用方那一行是 `accept`/.test(readRel(root, '.cursor/rules/repair-dan.mdc'))
  );
  pass(
    '规范 §4.2-472 记账行写成能修好',
    /记账行写成能修好/.test(std)
      && /只改记账行不算改好/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /现象还在，不算改好/.test(readRel(root, '.cursor/rules/repair-dan.mdc'))
  );
  pass(
    '规范 §4.2-471 是错误只写要改',
    /是错误只写要改/.test(std)
      && /是错误必须写进修改实施方案的分刀/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /每一条都写进修改实施方案/.test(readRel(root, '.cursor/rules/repair-dan.mdc'))
  );
  pass(
    '规范 §4.2-470 设置短绑定抢了点击',
    /设置短绑定抢了点击/.test(std)
      && (function () {
        var nav = readRel(root, 'content/js/tenonrailContentNav.js');
        var show = nav.slice(nav.indexOf('function showProfileTab'), nav.indexOf('function switchTab'));
        return show.indexOf('setAttribute') < 0
          && /isAppLoggedIn\(\) && \(name === 'profile'/.test(nav)
          && /box\.closeLogin\(\)/.test(nav);
      })()
      && /openBtn\.addEventListener\('click'/.test(readRel(root, 'content/js/tenonrailProfileUpdate.js'))
      && /body:not\(\.show-moment-detail\) \.bottom-login-prompt/.test(readRel(root, 'content/css/tenonrail-chazuo-social.css'))
  );
  /* 2026-11-27 只读体检 P3：原判据把 716 写死，每次升号都要手改，漏改即假红脆断。
     本意是"§4.2-469 那次旧页换不上⇒必须升过壳号"，基线是 commit 29418de1 的 645。
     改成现读两号 + 同号 + ≥645：既保住"升过号"语义，又不随升号脆断。 */
  const code469Gradle = parseInt((readRel(root, 'mobile/android/app/build.gradle').match(/versionCode\s+(\d+)/) || [])[1] || '0', 10);
  const code469Php = parseInt((readRel(root, 'includes/tenonrail_app_version.php').match(/'version_code'\s*=>\s*(\d+)/) || [])[1] || '0', 10);
  pass(
    '规范 §4.2-469 旧页换不上就升壳号',
    /旧页换不上就升壳号/.test(std)
      && code469Gradle >= 645 && code469Gradle === code469Php
      && /apkGate\.required = !!\(local > 0 && minSup > 0 && local < minSup\)/.test(readRel(root, 'content/js/tenonrailApkGate.js'))
  );
  pass(
    '规范 §4.2-468 快速注册浮层垫在页底',
    /快速注册浮层垫在页底/.test(std)
      && /id="loginModal"[\s\S]*hidden/.test(readRel(root, 'content/partials/modals.php'))
      && /SdyStateWrite\.reveal\(m\)/.test(readRel(root, 'content/js/tenonrailLoginModal.js'))
      && /login\.hidden = true/.test(readRel(root, 'content/js/profileCenterModule.js'))
  );
  pass(
    '规范 §4.2-467 无法正常热更仍只落盘',
    /无法正常热更仍只落盘/.test(std)
      && /function hotUpdateEntryDead\(\)/.test(readRel(root, 'content/js/native/native-ota.js'))
      && !/opts\.reloadAfter \|\| hotUpdateEntryDead\(\)/.test(readRel(root, 'content/js/native/native-ota.js'))
      && /if \(opts\.reloadAfter && \(settingsTap \|\| !global\.SdyNativeApk\.apkGate\.required\)\)/.test(readRel(root, 'content/js/native/native-ota.js'))
  );
  pass(
    '规范 §4.2-466 设置点了没反应却不走救急',
    /设置点了没反应却不走救急/.test(std)
      && !/function settingsClickDead\(\)/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && !/kickOtaEscape\('profile-dead'\)/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
  );
  pass(
    '规范 §4.2-465 进首页版本落后只落盘不换页',
    /进首页版本落后只落盘不换页/.test(std)
      && /checkOtaHotUpdate\(\{ from: 'auto-behind' \}\)/.test(readRel(root, 'content/js/tenonrailAppBuildInfo.js'))
      && !/kickOtaEscape\('splash-home'\)/.test(readRel(root, 'content/js/tenonrailAppBuildInfo.js'))
      && /data-tenonrail-settings-bound/.test(readRel(root, 'content/js/tenonrailProfileUpdate.js'))
  );
  pass(
    '规范 §4.2-464 设置点不了却不走救急',
    /设置点不了却不走救急/.test(std)
      && !/function settingsUnclickable\(\)/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && !/kickOtaEscape\('profile-dead'\)/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
  );
  pass(
    '规范 §4.2-463 拆分后同名对象互相盖掉',
    /拆分后同名对象互相盖掉/.test(std)
      && /install: prev\.install, create: create/.test(readRel(root, 'content/js/profileOverlay.js'))
      && /message-detail-container/.test(readRel(root, 'content/js/message-detail/message-utils.js'))
      && /moments-container/.test(readRel(root, 'content/js/tenonrailMomentsFeed.js'))
      && /moment-detail-container/.test(readRel(root, 'content/js/momentDetailModule.js'))
  );
  /* 2026-11-12：这条原先钉的是 `/readyState === 'complete'/`——把「只认 complete」当成了正确修法。
     可 js-06-profile 是按需包，动态插 script 时页面常处在 DOMContentLoaded 之后、load 之前，
     只认 complete 会让 init 永不执行（整张资料卡点不动）。判据改为「三段式 + 不许再等一个
     不会来的事件」，并保留本条真正的主判据：四个零件脚本必须排在模块前面。 */
  const profileInitGate = function (src) {
    return /document\.readyState === 'loading'/.test(src)
      && /addEventListener\('DOMContentLoaded'/.test(src)
      && !/readyState === 'complete'/.test(src);
  };
  const profileCenterSrc = readRel(root, 'content/js/profileCenterModule.js');
  pass(
    '规范 §4.2-462 个人中心拆分后零件还没装上就 init',
    /个人中心拆分后邀请码浮层露在外面/.test(std)
      && /按需包在 DOMContentLoaded 之后执行/.test(std)
      && profileInitGate(profileCenterSrc)
      && /tenonrailProfileRedeem\.js[\s\S]*profileCenterModule\.js/.test(readRel(root, 'content/version-lists/js-06-profile.php'))
      && /sealClosedOverlays/.test(readRel(root, 'content/js/profileCenterModule.js'))
  );
  pass(
    '反向验证：个人中心 init 只认 complete（按需包上必死）仍红',
    profileInitGate("if (document.readyState === 'complete') { init(); } else { document.addEventListener('DOMContentLoaded', init); }") === false
  );
  /* 2026-11-12 主人定：发版手册只记发版链，产品修复不进——否则手册退化成变更日志，
     真正查链时要先翻过十几条无关项。判据窄到「路径前缀」：链侧只会有
     scripts/ regression/ docs/plan-exec，出现 content/ api/ includes/ 就说明写的是产品改动。 */
  const manualChainOnly = function (mk) {
    const i = String(mk || '').indexOf('## 十一、');
    if (i < 0) return false;
    return !/(content\/(js|css|partials)\/|(^|\s)api\/|includes\/)/.test(String(mk).slice(i));
  };
  pass(
    '规范 §4.2-743 发版手册只记发版链（第十一节不含产品路径）',
    /发版手册被产品修复污染/.test(std) && manualChainOnly(readRel(root, 'docs/鲁班锁-发版手册-2026-11-12.md'))
  );
  pass(
    '反向验证：手册第十一节写产品路径仍红',
    manualChainOnly('## 十一、修复记录\n\n| 修 | content/js/profileCenterModule.js |') === false
  );
  /* 2026-11-14 主人拍板「先亮页面、再补脚本」：预热层从 .55/none 改成 1/auto，
     两条历史反证钉旧口径把 web_fast 拦下。进化闸不是删 FAIL：判据翻转到新口径，
     正反共用同一函数，旧写法仍必红（§4.2-363 / §4.2-745）。 */
  const warmStyleOk = function (css) {
    const m = String(css).match(/#app > main > #panel-profile\.tenonrail-panel-warming\s*\{([^}]*)\}/);
    if (!m) return false;
    const body = m[1];
    return /opacity\s*:\s*1\b/.test(body)
      && /pointer-events\s*:\s*auto\b/.test(body)
      && !/opacity\s*:\s*0?\.\d+/.test(body)
      && !/pointer-events\s*:\s*none/.test(body);
  };
  const warmCss = readRel(root, 'content/css/content-app.css');
  pass(
    '规范 §4.2-745 预热层判据随口径翻转（规范在册 + 真 CSS 新口径 + 两条反证含反向夹具）',
    /产品视觉口径合法变更后/.test(std)
      && warmStyleOk(warmCss)
      && /反向验证：旧浅灰/.test(readRel(root, 'docs/wip/_int/_profile-warm-counterproof.cjs'))
      && /反向验证：旧浅灰/.test(readRel(root, 'docs/wip/_int/_update-prompt-backdrop-counterproof.cjs'))
  );
  pass(
    '反向验证：预热层改回 .55/none、半回退、删规则仍红（旧错不因进化闸被放过）',
    warmStyleOk('#app > main > #panel-profile.tenonrail-panel-warming { opacity: .55; pointer-events: none; }') === false
      && warmStyleOk('#app > main > #panel-profile.tenonrail-panel-warming { opacity: .55; pointer-events: auto; }') === false
      && warmStyleOk('#app > main > #panel-profile.tenonrail-panel-warming { opacity: 1; pointer-events: none; }') === false
      && warmStyleOk('/* 预热规则整段删掉了 */') === false
  );
  pass(
    '规范 §4.2-461 个人中心设置点不中',
    /个人中心设置点不中/.test(std)
      && /panel-player/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && /player\.hidden = true/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && /z-index: 2/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('.profile-left', { position: 'relative', 'z-index': '2' }, '')
  );
  pass(
    '规范 §4.2-460 热更被挡住走救急刷新',
    /开屏卡住或个人中心点不了时热更只能等人去点刷新/.test(std)
      && /function kickOtaEscape\(from\)/.test(readRel(root, 'content/js/native/native-ota.js'))
      && !/kickOtaEscape\('profile-dead'\)/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && !/kickOtaEscape\(fromHome \? 'splash-home' : 'splash-timeout'\)/.test(readRel(root, 'content/js/tenonrailShellSplash.js'))
  );
  pass(
    '规范 §4.2-459 函数块不到 150 不拦',
    /函数块不到 150 行仍被棘轮拦住/.test(std)
      && /if \(now\.maxFn <= godFn\) return false;/.test(readRel(root, 'scripts/lib/tenonrail-quality-metrics.cjs'))
      && /maxFn under 150 grow is green/.test(readRel(root, 'regression/local/quality-scan.cjs'))
      && /maxFn cross 150 is red/.test(readRel(root, 'regression/local/quality-scan.cjs'))
  );
  pass(
    '规范 §4.2-458 关页后个人中心钮还能点',
    /关播放页后个人中心钮点不动/.test(std)
      && /var lyricPaintJob = null;/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && /function showProfileTab\(box\)/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && /classList\.remove\('tenonrail-native-sheet-out'\)/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && /#app > main > #panel-profile \{\s*visibility: visible;\s*pointer-events: auto;/.test(readRel(root, 'content/css/content-app.css'))
      && /html\.tenonrail-native-sheet-out body\.tenonrail-full-player-open #app > main > #panel-profile/.test(readRel(root, 'content/css/content-app.css'))
  );
  pass(
    '规范 §4.2-598 flush 验槽须 engTid 对 want 且 Retry 有声明',
    /槽非空当落对/.test(std)
      && /(ok = !empty && tid && tid === want|table === 0 && drawn !== 0 && tid && tid === want)/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /var (LyricRetry|Retry) = global\.SdyLyricRetry/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && !/return Retry\.uiAfterPush/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
  );
  pass(
    '规范 §4.2-597 关 sheet 须按当前模式重进且 flush 再推',
    /关列表\/sheet 后不按当前模式重进 native/.test(std)
      && /env\.syncNativePlayerUiForMode\(modeId\)/.test(readRel(root, 'content/js/nativePlayerWebSheet.js'))
      && /function scheduleFlushRetry\(core, want\)/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /enqueueSwitch\(currentId, true, !already\)/.test(readRel(root, 'content/player-shell/mode/playerModeRegistry.js'))
      && /already && isNativeOwner\(surfaceOwner\(currentId\)\) && !playerSurfaceOpen\(\)/.test(readRel(root, 'content/player-shell/mode/playerModeRegistry.js'))
  );
  pass(
    '规范 §4.2-596 播放页 settle 不得露个人中心',
    /播放页 settle 时露 `#panel-profile`/.test(std)
      && !/tenonrail-player-sheet-settled\.tenonrail-full-player-open:not\(\.tenonrail-native-sheet-out\) #app > main > #panel-profile/.test(readRel(root, 'content/css/content-app.css'))
      && /html\.tenonrail-native-sheet-out body\.tenonrail-full-player-open #app > main > #panel-profile/.test(readRel(root, 'content/css/content-app.css'))
  );
  pass(
    '规范 §4.2-457 开屏抛错从首页揭开',
    /开屏探测抛错把揭开屏的表停掉/.test(std)
      && /setSplashHideFrom\(fromHome \? 'home' : 'timeout'\)/.test(readRel(root, 'content/js/tenonrailShellSplash.js'))
      && !/kickOtaEscape\(fromHome \? 'splash-home' : 'splash-timeout'\)/.test(readRel(root, 'content/js/tenonrailShellSplash.js'))
  );
  pass(
    '规范 §4.2-456 小文件行数不加进棘轮',
    /300 行文件加一两行被行数基线拦住/.test(std)
      && /function lineGrowthBlocked\(/.test(readRel(root, 'scripts/lib/tenonrail-quality-metrics.cjs'))
      && /small file line grow is green/.test(readRel(root, 'regression/local/quality-scan.cjs'))
      && /cross 1500 lines is red/.test(readRel(root, 'regression/local/quality-scan.cjs'))
      && /maxFn over 150 grow is red/.test(readRel(root, 'regression/local/quality-scan.cjs'))
  );
  pass(
    '规范 §4.2-455 冷启动空 state 不抛',
    /function syncVideoTabPages\(\) \{ if \(!state \|\| !state\.PAGE_IDS\) return;/.test(homeTabs)
      && /return !!\(state && state\.homeModSettled && state\.homeModSettled\.slide/.test(homeTabs)
      && /冷启动先画登录态，首页 state 还是空就读 PAGE_IDS/.test(std)
  );
  const avatarPhp = readRel(root, 'api/upload_avatar.php');
  const avatarJs = readRel(root, 'content/js/tenonrailProfileAccount.js');
  pass(
    '规范 §4.2-177 头像上限 2MB 挡掉压缩',
    /头像上限 2MB，大图到不了压缩/.test(std)
      && /10 \* 1024 \* 1024/.test(avatarPhp)
      && /sdy_compress_avatar\(/.test(avatarPhp)
      && /10 \* 1024 \* 1024/.test(avatarJs)
      && !/file\.size > 2 \* 1024 \* 1024/.test(avatarJs)
  );
  pass(
    '规范 §4.2-180 转正式进度是已复制字节',
    /转正式只有「请稍候」/.test(std)
      && /fill\.style\.width = pct \+ '%'/.test(readRel(root, 'content/js/tenonrailReleasePromoteBar.js'))
      && /session_write_close/.test(readRel(root, 'includes/tenonrail_release_promote_run.php'))
      && /已复制 0%/.test(readRel(root, 'content/js/tenonrailReleasePromoteBar.js'))
  );
  pass(
    '规范 §4.2-179 转正式确认后刷新',
    /站长转正式是系统确认框/.test(std)
      && /promote-stable-modal\.php/.test(require('../lib/index-src.cjs').bundle())
      && /id="promote-stable-modal"/.test(readRel(root, 'content/promote-stable-modal.php'))
      && /location\.reload\(/.test(readRel(root, 'content/js/tenonrailReleasePromoteDialog.js'))
      && !/global\.confirm\(/.test(readRel(root, 'content/js/tenonrailReleasePromote.js'))
      && /reason: ms >= 8000 \? 'slow' : 'ok'/.test(readRel(root, 'content/js/tenonrailReleasePromoteBar.js'))
      && /fill\.style\.width = pct \+ '%'/.test(readRel(root, 'content/js/tenonrailReleasePromoteBar.js'))
  );
  pass(
    '规范 §4.2-178 头像目录警告冲坏 JSON',
    /头像目录被 open_basedir 挡住/.test(std)
      && /!@is_dir\(\$uploadDir\) && !@mkdir\(\$uploadDir/.test(avatarPhp)
  );
  pass(
    '规范 §4.2-182 小说回目留在书名号后',
    /小说列表把书名号里的字当成标题/.test(std)
      && /《\(\.\+\?\)》\(\.\*\)\$/.test(readRel(root, 'includes/media/category_query.php'))
      && /full\.indexOf\('》'\)/.test(readRel(root, 'content/js/homeShell.js'))
      && /full\.slice\(at \+ 1\)\.trim\(\)/.test(readRel(root, 'content/js/homeShell.js'))
  );
  pass(
    '规范 §4.2-183 合集二级直接列出',
    /没有下级的一级被做成标题/.test(std)
      && /var sole = kind === 'collection'/.test(readRel(root, 'content/js/homeShell.js'))
      && /openCatalogFromList\(kind, group\.id\)/.test(readRel(root, 'content/js/homeShell.js'))
      && !/#home-collection-grid \.home-dynasty-list\.is-collapsed \{\s*display:\s*flex/.test(readRel(root, 'content/css/content-app.css'))
  );
  pass(
    '规范 §4.2-185 VIP 角标与收听门槛',
    /VIP 作品点了就进迷你条/.test(std)
      && /这是VIP作品，请升级会员等级收听。/.test(readRel(root, 'content/js/tenonrailVipGate.js'))
      && /管理员', '编辑', '永久VIP', '高级会员'/.test(readRel(root, 'content/js/tenonrailVipGate.js'))
      && /SdyVipGate/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
      && /allowPlay|canPlayVipWork/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
      && /\.is-vip::after/.test(readRel(root, 'content/css/content-app.css'))
      && /vips\.jpg/.test(readRel(root, 'content/css/content-app.css'))
      && ['.catalog-work-row', '.work-row', '.home-work-item'].every(sel =>
        appRules.has(sel + '.is-vip::after', { background: /vips\.jpg\b/ }, ''))
  );
  pass(
    '规范 §4.2-188 补队 fillNative 禁止空 deps',
    /补队 fillNative 空 deps 锁死 tried/.test(std)
      && /SdyAheadFillDeps\.of/.test(readRel(root, 'content/js/tenonrailRandomRefillAhead.js'))
      && /randomNextIndex/.test(readRel(root, 'content/js/tenonrailAheadFillDeps.js'))
      && !/fillNative\(player,\s*\{\}\)/.test(readRel(root, 'content/js/tenonrailRandomRefillAhead.js'))
      && /fillNative\(player, \{\}\)/.test(readRel(root, 'docs/鲁班锁-随机顺序播切曲预拉实施方案.md'))
  );
  pass(
    '规范 §4.2-187 旧壳 addNext 拒裸 yp',
    /旧壳 addNext 仍吃裸 \/yp\//.test(std)
      && /SdyUnsignedYp\.isUrl\(target\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /indexOf\("\/yp\/"\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyUnsignedYp.java'))
      && aheadPair(readRel(root, 'content/js/tenonrailAheadBuffer.js'), readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
  );
  pass(
    '规范 §4.2-186 随机补队 10 不是引擎窗 10',
    /把补队 10 首当成引擎已预拉/.test(std)
      && /要 10 首/.test(readRel(root, 'content/js/tenonrailRandomRefill.js'))
      && aheadPair(readRel(root, 'content/js/tenonrailAheadBuffer.js'), readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /extra\.qN = q\.length/.test(readRel(root, 'content/player-shell/nativePlaylistSeekQueue.js'))
      && /extra\.randomLive = live/.test(readRel(root, 'content/player-shell/nativePlaylistSeekQueue.js'))
  );
  pass(
    '规范 §4.2-184 古典小说不加入听单',
    /古典小说每条都有加入听单/.test(std)
      && /parent_name === '古典小说'/.test(readRel(root, 'content/js/homeShell.js'))
      && /jibie = ' \. \(\$level - 1\)/.test(readRel(root, 'includes/media/catalog_query.php'))
      && /add\.hidden = true/.test(readRel(root, 'content/js/homeShell.js'))
  );
  pass(
    '规范 §4.2-181 无下级的一级合集被跳过',
    /没有下级的一级合集被整组跳过/.test(std)
      && /if \(\!\$items && \$attachNonLevel1\)/.test(readRel(root, 'includes/media/catalog_directory_group.php'))
  );
  pass(
    '规范 §4.2-180 头像写进子目录',
    /头像写进 tenonrail\/avatar/.test(std)
      && /substr\(\$docRoot, -10\) === '\/tenonrail'/.test(readRel(root, 'includes/tenonrail_site_base.php'))
  );
  pass(
    '规范 §4.2-179 头像成功后 img 未定义',
    /头像上传成功后 img 未定义/.test(std)
      && /avatarUrl[\s\S]{0,280}getElementById\('profile-avatar-img'\)/.test(avatarJs)
      && !/if \(img\) \{\s*img\.src = url/.test(avatarJs)
  );
  pass(
    '规范 §4.2-65 皮肤 zip 分段耗时',
    /皮肤能用慢却没有分段 ms/.test(std)
      && /timedEnsure/.test(readRel(root, 'content/js/tenonrailThemePackFetch.js'))
      && /settle\(accept, 'timing'\)/.test(readRel(root, 'content/js/tenonrailThemePackFetch.js'))
      && /player-skin\.pack/.test(readRel(root, 'scripts/tenonrail-repair-table.cjs'))
      && /r === 'timing'/.test(readRel(root, 'scripts/tenonrail-repair-table.cjs'))
  );
  pass(
    '规范 §4.2-66 皮肤 zip 不进 StatusBarPlugin',
    /皮肤 zip 写进 StatusBarPlugin|误把 apk HTTP 当皮肤主人/.test(std)
      && /SdySkinZipPlugin/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdySkinZipPlugin.java'))
      && /HttpURLConnection/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdySkinZipPlugin.java'))
      && !/DownloadManager/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdySkinZipPlugin.java'))
      && !/tenonrail-skin-/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java'))
      && /registerPlugin\('SdySkinZip'\)/.test(readRel(root, 'content/js/tenonrailThemePackNative.js'))
      && /SdySkinZipPlugin/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java'))
  );
  pass(
    '规范 §4.2-67 缓存 status 0 与 native 签 OSS',
    /原生 zip 已写入仍 native-empty/.test(std)
      && /function wantsSign/.test(readRel(root, 'content/js/tenonrailThemePackUrl.js'))
      && /hasPlugin\(\)/.test(readRel(root, 'content/js/tenonrailThemePackFetch.js'))
  );
  pass(
    '规范 §4.2-68 皮肤 zip 不靠 WebView 读 cache',
    /WebView 读 cache zip 必 onerror/.test(std)
      && /readChunk/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdySkinZipPlugin.java'))
      && /readChunks/.test(readRel(root, 'content/js/tenonrailThemePackChunk.js'))
      && /readVia/.test(readRel(root, 'content/js/tenonrailThemePackChunk.js'))
  );
  const lane = readRel(root, 'content/js/tenonrailFetchLane.js');
  const momentsPhp = readRel(root, 'api/moments/helpers.php');
  pass(
    '规范 §4.2-69 在飞上限且列表一次汇总',
    /优先请求取消全站预取/.test(std)
      && /var MAX = 4/.test(lane)
      && !/dropUnsent/.test(lane)
      && /\(SELECT COUNT\(\*\) FROM sdy_moment_likes WHERE moment_id = m\.id\) as like_count/.test(momentsPhp)
  );
  pass(
    '规范 §4.2-70 连点不叠切换且离开取消见 95',
    /连点把切模式和歌词重画按次数叠长/.test(std)
      && /if \(switchBusy\) return switchQueue/.test(readRel(root, 'content/player-shell/mode/playerModeRegistry.js'))
      && /var target = desiredId/.test(readRel(root, 'content/player-shell/mode/playerModeRegistry.js'))
      && /lyricPaintJob/.test(readRel(root, 'content/player-shell/lyricsPanel.js'))
      && /离开页取消本 scope 在飞见 §4\.2-95/.test(std)
  );
  pass(
    '规范 §4.2-71 登录勾选协议',
    /登录注册没有协议勾选/.test(std)
      && /loginAgreeCheck/.test(readRel(root, 'content/js/tenonrailLoginModal.js'))
      && /我已阅读并同意/.test(readRel(root, 'content/js/tenonrailLoginModal.js'))
  );
  const parseCues = readRel(root, 'content/js/nativePlayerCues.js');
  const playerBgOf = readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerBg.java');
  const ofAt = playerBgOf.indexOf('static SdyNativeBg of');
  const hexAt = playerBgOf.indexOf('static String attachHex');
  const ofBody = playerBgOf.slice(ofAt, hexAt > ofAt ? hexAt : ofAt + 900);
  pass(
    '规范 §4.2-288 解析器两套与背景认爹',
    /nativeParseSrt 转调/.test(std)
      && /return panel\.parseSrt\(srtContent\)/.test(parseCues)
      && /want\.equals\(ALL\[i\]\.bgId\(\)\)/.test(ofBody)
      && !/if \(spec\.usesFog\(\)\)/.test(ofBody)
  );
  const audioExport = readRel(root, 'content/player-shell/tenonrailPlayerAudioExport.js');
  const audioView = readRel(root, 'content/player-shell/fullPlayerView.js');
  const js08 = readRel(root, 'content/version-lists/js-08-player-shell.php');
  const audioPartAt = js08.indexOf("'player-shell/tenonrailPlayerAudioExport.js',");
  const audioViewAt = js08.indexOf("'player-shell/fullPlayerView.js',");
  pass(
    '规范 §4.2-289 音频导出留在上帝类',
    /函数体只在 tenonrailPlayerAudioExport/.test(std)
      && /function exportTrackAudio\(mode, ctx\)/.test(audioExport)
      && !/function exportTrackAudio/.test(audioView)
      && audioPartAt >= 0
      && audioViewAt > audioPartAt
      && /runPlayerAudioExport\(/.test(audioView)
  );
  const sharePart = readRel(root, 'content/player-shell/tenonrailPlayerShareSheet.js');
  const shareAt = js08.indexOf("'player-shell/tenonrailPlayerShareSheet.js',");
  const openAt = audioView.indexOf('function openShare() {');
  const openBody = openAt >= 0 ? audioView.slice(openAt, openAt + 280) : '';
  pass(
    '规范 §4.2-290 分享层留在上帝类',
    /打开和链接只在 tenonrailPlayerShareSheet/.test(std)
      && /function open\(ctx\)/.test(sharePart)
      && /SdyStateWrite\.reveal\(square\)/.test(sharePart)
      && /function openShare\(\)/.test(audioView)
      && openBody.indexOf('hideCommentsNow') < 0
      && shareAt >= 0
      && audioViewAt > shareAt
  );
  const studyPart = readRel(root, 'content/player-shell/tenonrailPlayerStudySheet.js');
  const studyAt = js08.indexOf("'player-shell/tenonrailPlayerStudySheet.js',");
  const studyOpenAt = audioView.indexOf('function openStudy() {');
  const studyBody = studyOpenAt >= 0 ? audioView.slice(studyOpenAt, studyOpenAt + 900) : '';
  pass(
    '规范 §4.2-291 学习层留在上帝类',
    /打开和藏层只在 tenonrailPlayerStudySheet/.test(std)
      && /function open\(ctx\)/.test(studyPart)
      && /player\.study\.open/.test(studyPart)
      && /function openStudy\(\)/.test(audioView)
      && /请先登录会员账号/.test(readRel(root, 'content/player-shell/tenonrailPlayerOpenStudy.js'))
      && /SdyPlayerOpenStudy\.openStudy/.test(audioView)
      && studyBody.indexOf('hideCommentsNow') < 0
      && studyAt >= 0
      && audioViewAt > studyAt
  );
  const followSavePart = readRel(root, 'content/player-shell/tenonrailPlayerFollowSaveSheet.js');
  const followSaveAt = js08.indexOf("'player-shell/tenonrailPlayerFollowSaveSheet.js',");
  const askAt = audioView.indexOf('function maybeAskSaveRec(done) {');
  const askBody = askAt >= 0 ? audioView.slice(askAt, askAt + 500) : '';
  pass(
    '规范 §4.2-292 跟读保存层留在上帝类',
    /询问和保存只在 tenonrailPlayerFollowSaveSheet/.test(std)
      && /function maybeAsk\(ctx, done\)/.test(followSavePart)
      && /follow-read\.close-save/.test(followSavePart)
      && /录音已保存/.test(readRel(root, 'content/player-shell/tenonrailPlayerFollowSaveResult.js'))
      && /SdyPlayerFollowSaveResult\.afterSave/.test(followSavePart)
      && /function maybeAskSaveRec\(done\)/.test(audioView)
      && askBody.indexOf('follow-read.close-save') < 0
      && followSaveAt >= 0
      && audioViewAt > followSaveAt
  );
  const followRecPart = readRel(root, 'content/player-shell/tenonrailPlayerFollowRecSheet.js');
  const followRecAt = js08.indexOf("'player-shell/tenonrailPlayerFollowRecSheet.js',");
  const recAskAt = audioView.indexOf('function askFollowReadRec() {');
  const recAskBody = recAskAt >= 0 ? audioView.slice(recAskAt, recAskAt + 400) : '';
  pass(
    '规范 §4.2-293 跟读授权层留在上帝类',
    /询问和开层只在 tenonrailPlayerFollowRecSheet/.test(std)
      && /function ask\(ctx\)/.test(followRecPart)
      && /hideCommentsNow/.test(followRecPart)
      && /function askFollowReadRec\(\)/.test(audioView)
      && /function armFollowRecMic\(\)/.test(audioView)
      && recAskBody.indexOf('leaveFollowReadMode') < 0
      && followRecAt >= 0
      && audioViewAt > followRecAt
  );
  const searchDropPart = readRel(root, 'content/player-shell/tenonrailPlayerSearchDrop.js');
  const searchDropAt = js08.indexOf("'player-shell/tenonrailPlayerSearchDrop.js',");
  const searchRunAt = audioView.indexOf('function runPlayerSearch(q) {');
  const searchRunBody = searchRunAt >= 0 ? audioView.slice(searchRunAt, searchRunAt + 400) : '';
  pass(
    '规范 §4.2-294 播放页搜索留在上帝类',
    /打开、关闭、拉结果只在 tenonrailPlayerSearchDrop/.test(std)
      && /function run\(ctx, q\)/.test(searchDropPart)
      && /搜索失败/.test(searchDropPart)
      && /搜索中…/.test(searchDropPart)
      && /function runPlayerSearch\(q\)/.test(audioView)
      && searchRunBody.indexOf('contentFetch(') < 0
      && searchDropAt >= 0
      && audioViewAt > searchDropAt
  );
  const playlistSheetPart = readRel(root, 'content/player-shell/tenonrailPlayerPlaylistSheet.js');
  const playlistSheetAt = js08.indexOf("'player-shell/tenonrailPlayerPlaylistSheet.js',");
  const playlistOpenAt = audioView.indexOf('function openPlaylist() {');
  const playlistOpenBody = playlistOpenAt >= 0 ? audioView.slice(playlistOpenAt, playlistOpenAt + 400) : '';
  pass(
    '规范 §4.2-295 播放页播放列表留在上帝类',
    /打开、关闭、藏层只在 tenonrailPlayerPlaylistSheet/.test(std)
      && /function open\(ctx\)/.test(playlistSheetPart)
      && /miniBar\.openQueue/.test(playlistSheetPart)
      && /player\.queue\.open/.test(playlistSheetPart)
      && /function openPlaylist\(\)/.test(audioView)
      && playlistOpenBody.indexOf('miniBar.openQueue') < 0
      && playlistSheetAt >= 0
      && audioViewAt > playlistSheetAt
  );
  const docExportPart = readRel(root, 'content/js/playerDocExport.js');
  const docOpenAt = audioView.indexOf('function openDocExport() {');
  const docOpenBody = docOpenAt >= 0 ? audioView.slice(docOpenAt, docOpenAt + 400) : '';
  const docFromAt = docExportPart.indexOf('function openFromPlayer(track) {');
  const docFromBody = docFromAt >= 0 ? docExportPart.slice(docFromAt, docFromAt + 500) : '';
  pass(
    '规范 §4.2-296 播放页文档导出开门留在上帝类',
    /开门只在 `playerDocExport\.js` 的 `openFromPlayer`/.test(std)
      && /function openFromPlayer\(track\)/.test(docExportPart)
      && /openNativeWebSheet/.test(docFromBody)
      && /function openDocExport\(\)/.test(audioView)
      && docOpenBody.indexOf('openNativeWebSheet') < 0
      && /SdyPlayerDocExport\.openFromPlayer/.test(docOpenBody)
      && /api\/get-doc-export\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
  );
  const followModePart = readRel(root, 'content/player-shell/tenonrailPlayerFollowMode.js');
  const followModeAt = js08.indexOf("'player-shell/tenonrailPlayerFollowMode.js',");
  const followEnterAt = audioView.indexOf('function enterFollowReadMode() {');
  const followEnterBody = followEnterAt >= 0 ? audioView.slice(followEnterAt, followEnterAt + 400) : '';
  pass(
    '规范 §4.2-297 播放页跟读进退留在上帝类',
    /进入、退出、点关闭只在 tenonrailPlayerFollowMode/.test(std)
      && /function enter\(ctx\)/.test(followModePart)
      && /function leave\(ctx\)/.test(followModePart)
      && /follow-read\.off/.test(followModePart)
      && /跟读已开启：点播放开始/.test(followModePart)
      && /function enterFollowReadMode\(\)/.test(audioView)
      && followEnterBody.indexOf('followRead.enter') < 0
      && /SdyPlayerFollowMode\.enter/.test(followEnterBody)
      && followModeAt >= 0
      && audioViewAt > followModeAt
  );
  const followChromePart = readRel(root, 'content/player-shell/tenonrailPlayerFollowChrome.js');
  const followChromeAt = js08.indexOf("'player-shell/tenonrailPlayerFollowChrome.js',");
  const syncHintAt = audioView.indexOf('function syncFollowReadHint() {');
  const syncHintEnd = audioView.indexOf('function myReadCtx() {') >= 0
    ? audioView.indexOf('function myReadCtx() {')
    : audioView.indexOf('function myReadSourceOn() {');
  const syncHintBody = syncHintAt >= 0 && syncHintEnd > syncHintAt
    ? audioView.slice(syncHintAt, syncHintEnd) : '';
  pass(
    '规范 §4.2-303 播放页跟读退出 chrome 留在上帝类',
    /提示、互换、倒计时只在 tenonrailPlayerFollowChrome/.test(std)
      && /function sync\(ctx\)/.test(followChromePart)
      && /function swap\(ctx/.test(followChromePart)
      && /请点击播放，开始跟读/.test(followChromePart)
      && /关闭跟读/.test(followChromePart)
      && /function syncFollowReadHint\(\)/.test(audioView)
      && syncHintBody.indexOf('请点击播放，开始跟读') < 0
      && /SdyPlayerFollowChrome\.sync/.test(syncHintBody)
      && followChromeAt >= 0
      && audioViewAt > followChromeAt
  );
  const myReadPart = readRel(root, 'content/player-shell/tenonrailPlayerMyRead.js');
  const myReadAt = js08.indexOf("'player-shell/tenonrailPlayerMyRead.js',");
  const myToggleAt = audioView.indexOf('function toggleMyRead() {');
  const myToggleEnd = audioView.indexOf('function runPlayerAudioExport(') >= 0
    ? audioView.indexOf('function runPlayerAudioExport(')
    : myToggleAt + 400;
  const myToggleBody = myToggleAt >= 0 && myToggleEnd > myToggleAt
    ? audioView.slice(myToggleAt, myToggleEnd) : '';
  pass(
    '规范 §4.2-306 播放页我的跟读切源留在上帝类',
    /切源、锁态、sourceOn 只在 tenonrailPlayerMyRead/.test(std)
      && /function toggle\(ctx\)/.test(myReadPart)
      && /function lockMainPlay\(ctx\)/.test(myReadPart)
      && /function sourceOn\(ctx\)/.test(myReadPart)
      && /还没有录音/.test(myReadPart)
      && /follow-read\.lock/.test(myReadPart)
      && /function toggleMyRead\(\)/.test(audioView)
      && myToggleBody.indexOf('还没有录音') < 0
      && /SdyPlayerMyRead\.toggle/.test(myToggleBody)
      && myReadAt >= 0
      && audioViewAt > myReadAt
      && /SdyMyReadFabSync/.test(readRel(root, 'content/player-shell/tenonrailMyReadFabSync.js'))
  );
  const overlaySettlePart = readRel(root, 'content/player-shell/tenonrailPlayerOverlaySettle.js');
  const overlaySettleAt = js08.indexOf("'player-shell/tenonrailPlayerOverlaySettle.js',");
  const settleDoorAt = audioView.indexOf('function settlePlayerOverlay(probe, el, sheetKind) {');
  const settleDoorEnd = audioView.indexOf('var closeAnimTimer') >= 0
    ? audioView.indexOf('var closeAnimTimer')
    : settleDoorAt + 200;
  const settleDoorBody = settleDoorAt >= 0 && settleDoorEnd > settleDoorAt
    ? audioView.slice(settleDoorAt, settleDoorEnd) : '';
  const fillDoorAt = audioView.indexOf('function fillOverlayChrome(el, sheetKind) {');
  const fillDoorEnd = settleDoorAt >= 0 ? settleDoorAt : fillDoorAt + 200;
  const fillDoorBody = fillDoorAt >= 0 && fillDoorEnd > fillDoorAt
    ? audioView.slice(fillDoorAt, fillDoorEnd) : '';
  pass(
    '规范 §4.2-307 播放页浮层 settle 留在上帝类',
    /fill\/settle 只在 tenonrailPlayerOverlaySettle/.test(std)
      && /function fill\(el, sheetKind\)/.test(overlaySettlePart)
      && /function settle\(probe, el, sheetKind\)/.test(overlaySettlePart)
      && /'no-el'/.test(overlaySettlePart)
      && /requestAnimationFrame/.test(overlaySettlePart)
      && /function settlePlayerOverlay\(/.test(audioView)
      && settleDoorBody.indexOf('requestAnimationFrame') < 0
      && /SdyPlayerOverlaySettle\.settle/.test(settleDoorBody)
      && /SdyPlayerOverlaySettle\.fill/.test(fillDoorBody)
      && fillDoorBody.indexOf("'no-el'") < 0
      && overlaySettleAt >= 0
      && audioViewAt > overlaySettleAt
  );
  const openClosePart = readRel(root, 'content/player-shell/tenonrailPlayerOpenClose.js');
  const openCloseAt = js08.indexOf("'player-shell/tenonrailPlayerOpenClose.js',");
  const openDoorAt = audioView.indexOf('function open() {');
  const openDoorEnd = audioView.indexOf('function close(skipNav)') >= 0
    ? audioView.indexOf('function close(skipNav)')
    : openDoorAt + 200;
  const openDoorBody = openDoorAt >= 0 && openDoorEnd > openDoorAt
    ? audioView.slice(openDoorAt, openDoorEnd) : '';
  pass(
    '规范 §4.2-308 播放页 open/close 留在上帝类',
    /open\/close\/finishClose\/settleClose 只在 tenonrailPlayerOpenClose/.test(std)
      && /function open\(ctx\)/.test(openClosePart)
      && /function close\(ctx, skipNav\)/.test(openClosePart)
      && /function finishClose\(ctx, runOnClose\)/.test(openClosePart)
      && /function settleClose\(ctx, runOnClose\)/.test(openClosePart)
      && /full-player\.open/.test(openClosePart)
      && /is-expanded/.test(openClosePart)
      && /function open\(\)/.test(audioView)
      && openDoorBody.indexOf('is-expanded') < 0
      && /SdyPlayerOpenClose\.open/.test(openDoorBody)
      && openCloseAt >= 0
      && audioViewAt > openCloseAt
  );
  const bindExtrasPart = readRel(root, 'content/player-shell/tenonrailPlayerBindExtras.js');
  const bindExtrasAt = js08.indexOf("'player-shell/tenonrailPlayerBindExtras.js',");
  const bindExtrasDoorAt = audioView.indexOf('function bindExtras() {');
  const bindExtrasDoorBody = bindExtrasDoorAt >= 0
    ? audioView.slice(bindExtrasDoorAt, bindExtrasDoorAt + 350) : '';
  pass(
    '规范 §4.2-309 播放页 bindExtras 留在上帝类',
    /bindExtras 只在 tenonrailPlayerBindExtras/.test(std)
      && /function bind\(ctx\)/.test(bindExtrasPart)
      && /player\.study\.pick/.test(bindExtrasPart)
      && /player-share\.moments/.test(bindExtrasPart)
      && /btnOpenPlaylist/.test(bindExtrasPart)
      && /function bindExtras\(\)/.test(audioView)
      && bindExtrasDoorBody.indexOf('player.study.pick') < 0
      && /SdyPlayerBindExtras\.bind/.test(bindExtrasDoorBody)
      && bindExtrasAt >= 0
      && audioViewAt > bindExtrasAt
  );
  const bindCorePart = readRel(root, 'content/player-shell/tenonrailPlayerBind.js');
  const bindCoreAt = js08.indexOf("'player-shell/tenonrailPlayerBind.js',");
  const bindCoreDoorAt = audioView.indexOf('function bind() {');
  const bindCoreDoorBody = bindCoreDoorAt >= 0
    ? audioView.slice(bindCoreDoorAt, bindCoreDoorAt + 350) : '';
  const bindCoreOpened = /timeupdate/.test(bindCorePart) && /btnPlay/.test(bindCorePart);
  // §4.2-310：开刀后体在零件；未开刀预态仍锁 js-08 前排 + 主文件自有体
  pass(
    '规范 §4.2-310 播放页 bind 核心留在上帝类',
    /bind 只在 tenonrailPlayerBind/.test(std)
      && /SdyPlayerBind/.test(bindCorePart)
      && bindCoreAt >= 0
      && audioViewAt > bindCoreAt
      && /function bind\(\)/.test(audioView)
      && (bindCoreOpened
        ? (bindCoreDoorBody.indexOf('timeupdate') < 0
            && /SdyPlayerBind\.bind/.test(bindCoreDoorBody)
            && /btnClose/.test(bindCorePart)
            && /bindExtras/.test(bindCorePart))
        : (/timeupdate/.test(audioView)
            && /btnClose/.test(audioView)
            && !/SdyPlayerBind\.bind/.test(bindCoreDoorBody)))
  );
  const followArmPart = readRel(root, 'content/player-shell/tenonrailPlayerFollowArm.js');
  const followArmAt = js08.indexOf("'player-shell/tenonrailPlayerFollowArm.js',");
  const followArmDoorAt = audioView.indexOf('function armFollowRecMic() {');
  const followArmDoorBody = followArmDoorAt >= 0
    ? audioView.slice(followArmDoorAt, followArmDoorAt + 350) : '';
  const followArmOpened = /follow-read\.mic/.test(followArmPart)
    && /requestMic/.test(followArmPart)
    && /function settleAloudNoSheet/.test(followArmPart);
  pass(
    '规范 §4.2-311 播放页开麦武装留在上帝类',
    /begin\/arm\/settleAloud 只在 tenonrailPlayerFollowArm/.test(std)
      && /SdyPlayerFollowArm/.test(followArmPart)
      && followArmAt >= 0
      && audioViewAt > followArmAt
      && /function armFollowRecMic\(\)/.test(audioView)
      && (followArmOpened
        ? (followArmDoorBody.indexOf('requestMic') < 0
            && /SdyPlayerFollowArm\.armFollowRecMic/.test(followArmDoorBody)
            && /follow-read\.mic/.test(followArmPart)
            && /function beginFollowOrAloud/.test(followArmPart)
            && /function settleAloudNoSheet/.test(followArmPart)
            && /begin-timeout/.test(followArmPart))
        : (/requestMic/.test(audioView)
            && /follow-read\.mic/.test(audioView)
            && !/SdyPlayerFollowArm\.armFollowRecMic/.test(followArmDoorBody)))
  );
  const syncUiPart = readRel(root, 'content/player-shell/tenonrailPlayerSyncUi.js');
  const syncUiAt = js08.indexOf("'player-shell/tenonrailPlayerSyncUi.js',");
  const syncUiDoorAt = audioView.indexOf('function syncUi() {');
  const syncUiDoorBody = syncUiDoorAt >= 0
    ? audioView.slice(syncUiDoorAt, syncUiDoorAt + 350) : '';
  const syncUiOpened = /is-long-lyrics/.test(syncUiPart) && /getLoopMeta/.test(syncUiPart);
  pass(
    '规范 §4.2-312 播放页 syncUi 簇留在上帝类',
    /sync\/apply\/toggle\/loop 只在 tenonrailPlayerSyncUi/.test(std)
      && /SdyPlayerSyncUi/.test(syncUiPart)
      && syncUiAt >= 0
      && audioViewAt > syncUiAt
      && /function syncUi\(\)/.test(audioView)
      && (syncUiOpened
        ? (syncUiDoorBody.indexOf('is-long-lyrics') < 0
            && /SdyPlayerSyncUi\.syncUi/.test(syncUiDoorBody)
            && /is-long-lyrics/.test(syncUiPart)
            && /function applyViewMode/.test(syncUiPart)
            && /loop\.icon/.test(syncUiPart))
        : (/is-long-lyrics/.test(audioView)
            && /getLoopMeta/.test(audioView)
            && !/SdyPlayerSyncUi\.syncUi/.test(syncUiDoorBody)))
  );
  const followRearmPart = readRel(root, 'content/player-shell/tenonrailPlayerFollowRearm.js');
  const followRearmAt = js08.indexOf("'player-shell/tenonrailPlayerFollowRearm.js',");
  const followRearmDoorAt = audioView.indexOf('function rearmFollowPass() {');
  const followRearmDoorBody = followRearmDoorAt >= 0
    ? audioView.slice(followRearmDoorAt, followRearmDoorAt + 350) : '';
  const followRearmOpened = /holdPass/.test(followRearmPart) && /follow-read\.arm/.test(followRearmPart);
  const followRearmArmDoorAt = audioView.indexOf('function armAtZero(fromMyRead) {');
  const followRearmArmDoorBody = followRearmArmDoorAt >= 0
    ? audioView.slice(followRearmArmDoorAt, followRearmArmDoorAt + 280) : '';
  pass(
    '规范 §4.2-313 播放页跟读重装备战留在上帝类',
    /rearm\/armAtZero\/followRace 只在 tenonrailPlayerFollowRearm/.test(std)
      && /SdyPlayerFollowRearm/.test(followRearmPart)
      && followRearmAt >= 0
      && audioViewAt > followRearmAt
      && /function rearmFollowPass\(\)/.test(audioView)
      && (followRearmOpened
        ? (followRearmDoorBody.indexOf('holdPass') < 0
            && /SdyPlayerFollowRearm\.rearmFollowPass/.test(followRearmDoorBody)
            && /SdyPlayerFollowRearm\.armAtZero/.test(followRearmArmDoorBody)
            && /holdPass/.test(followRearmPart)
            && /function armAtZero/.test(followRearmPart)
            && /function followRace/.test(followRearmPart)
            && /follow-read\.arm/.test(followRearmPart))
        : (/holdPass/.test(audioView)
            && /follow-read\.arm/.test(audioView)
            && !/SdyPlayerFollowRearm\.rearmFollowPass/.test(followRearmDoorBody)))
  );
  const mainPlayPart = readRel(root, 'content/player-shell/tenonrailPlayerMainPlay.js');
  const mainPlayAt = js08.indexOf("'player-shell/tenonrailPlayerMainPlay.js',");
  const mainPlayDoorAt = audioView.indexOf('function paintMainPlayBtn() {');
  const mainPlayDoorBody = mainPlayDoorAt >= 0
    ? audioView.slice(mainPlayDoorAt, mainPlayDoorAt + 350) : '';
  const mainPlayOpened = /is-rec-dot/.test(mainPlayPart) && /follow-read\.glyph/.test(mainPlayPart);
  pass(
    '规范 §4.2-314 播放页主播放键留在上帝类',
    /paint\/toggle 只在 tenonrailPlayerMainPlay/.test(std)
      && /SdyPlayerMainPlay/.test(mainPlayPart)
      && mainPlayAt >= 0
      && audioViewAt > mainPlayAt
      && /function paintMainPlayBtn\(\)/.test(audioView)
      && (mainPlayOpened
        ? (mainPlayDoorBody.indexOf('is-rec-dot') < 0
            && /SdyPlayerMainPlay\.paintMainPlayBtn/.test(mainPlayDoorBody)
            && /SdyPlayerMainPlay\.toggleWorkPlay/.test(audioView)
            && /is-rec-dot/.test(mainPlayPart)
            && /function toggleWorkPlay/.test(mainPlayPart)
            && /follow-read\.glyph/.test(mainPlayPart)
            && /follow-read\.work-play/.test(mainPlayPart))
        : (/is-rec-dot/.test(audioView)
            && /follow-read\.glyph/.test(audioView)
            && !/SdyPlayerMainPlay\.paintMainPlayBtn/.test(mainPlayDoorBody)))
  );
  const noSrtPart = readRel(root, 'content/player-shell/tenonrailPlayerNoSrtHint.js');
  const noSrtAt = js08.indexOf("'player-shell/tenonrailPlayerNoSrtHint.js',");
  const noSrtDoorAt = audioView.indexOf('function syncNoSrtHint() {');
  const noSrtDoorBody = noSrtDoorAt >= 0
    ? audioView.slice(noSrtDoorAt, noSrtDoorAt + 350) : '';
  const noSrtOpened = /lyric\.yinduiyi/.test(noSrtPart) && /noSrtYinHint/.test(noSrtPart);
  // §4.2-317 无字幕提示：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-317 播放页无字幕提示留在上帝类',
    /toolbar\/hint\/paint 只在 tenonrailPlayerNoSrtHint/.test(std)
      && /SdyPlayerNoSrtHint/.test(noSrtPart)
      && noSrtAt >= 0
      && audioViewAt > noSrtAt
      && /function syncNoSrtHint\(/.test(audioView)
      && (noSrtOpened
        ? (noSrtDoorBody.indexOf('lyric.yinduiyi') < 0
            && /SdyPlayerNoSrtHint\.syncNoSrtHint/.test(noSrtDoorBody)
            && /SdyPlayerNoSrtHint\.syncLyricToolbar/.test(audioView)
            && /lyric\.yinduiyi/.test(noSrtPart)
            && /function syncLyricToolbar/.test(noSrtPart)
            && /function paintNoSrtHintEl/.test(noSrtPart)
            && /noSrtYinHint/.test(noSrtPart))
        : (/lyric\.yinduiyi/.test(audioView)
            && /noSrtYinHint/.test(audioView)
            && !/SdyPlayerNoSrtHint\.syncNoSrtHint/.test(noSrtDoorBody)))
  );
  const followProbePart = readRel(root, 'content/player-shell/tenonrailPlayerFollowProbe.js');
  const followProbeAt = js08.indexOf("'player-shell/tenonrailPlayerFollowProbe.js',");
  const followProbeDoorAt = audioView.indexOf('function probeEnter(extra) {');
  const followProbeDoorBody = followProbeDoorAt >= 0
    ? audioView.slice(followProbeDoorAt, followProbeDoorAt + 350) : '';
  const followProbeOpened = /follow-read\.enter/.test(followProbePart) && /follow-read\.tap/.test(followProbePart);
  // §4.2-318 跟读探针：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-318 播放页跟读探针留在上帝类',
    /ask\/rec\/enter\/tap\/plug 只在 tenonrailPlayerFollowProbe/.test(std)
      && /SdyPlayerFollowProbe/.test(followProbePart)
      && followProbeAt >= 0
      && audioViewAt > followProbeAt
      && /function probeEnter\(/.test(audioView)
      && (followProbeOpened
        ? (followProbeDoorBody.indexOf('follow-read.enter') < 0
            && /SdyPlayerFollowProbe\.probeEnter/.test(followProbeDoorBody)
            && /SdyPlayerFollowProbe\.probeFollowTap/.test(audioView)
            && /follow-read\.enter/.test(followProbePart)
            && /follow-read\.tap/.test(followProbePart)
            && /function acceptFollowAsk/.test(followProbePart)
            && /function followRecPlug/.test(followProbePart))
        : (/follow-read\.enter/.test(audioView)
            && /follow-read\.tap/.test(audioView)
            && !/SdyPlayerFollowProbe\.probeEnter/.test(followProbeDoorBody)))
  );
  const shareActPart = readRel(root, 'content/player-shell/tenonrailPlayerShareAct.js');
  const shareActAt = js08.indexOf("'player-shell/tenonrailPlayerShareAct.js',");
  const shareActDoorAt = audioView.indexOf('function shareWorkToSquare() {');
  const shareActDoorBody = shareActDoorAt >= 0
    ? audioView.slice(shareActDoorAt, shareActDoorAt + 350) : '';
  const shareActOpened = /SdyShareSquare/.test(shareActPart) && /链接已复制/.test(shareActPart);
  // §4.2-319 分享动作：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-319 播放页分享动作留在上帝类',
    /广场\/复制只在 tenonrailPlayerShareAct/.test(std)
      && /SdyPlayerShareAct/.test(shareActPart)
      && shareActAt >= 0
      && audioViewAt > shareActAt
      && /function shareWorkToSquare\(/.test(audioView)
      && (shareActOpened
        ? (shareActDoorBody.indexOf('SdyShareSquare') < 0
            && /SdyPlayerShareAct\.shareWorkToSquare/.test(shareActDoorBody)
            && /SdyPlayerShareAct\.copyShare/.test(audioView)
            && /SdyShareSquare/.test(shareActPart)
            && /链接已复制/.test(shareActPart)
            && /发布失败/.test(shareActPart)
            && /function copyShare/.test(shareActPart))
        : (/SdyShareSquare/.test(audioView)
            && /链接已复制/.test(audioView)
            && !/SdyPlayerShareAct\.shareWorkToSquare/.test(shareActDoorBody)))
  );
  const openStudyPart = readRel(root, 'content/player-shell/tenonrailPlayerOpenStudy.js');
  const openStudyAt = js08.indexOf("'player-shell/tenonrailPlayerOpenStudy.js',");
  const openStudyDoorAt = audioView.indexOf('function openStudy() {');
  const openStudyDoorBody = openStudyDoorAt >= 0
    ? audioView.slice(openStudyDoorAt, openStudyDoorAt + 350) : '';
  const openStudyOpened = /请先登录会员账号/.test(openStudyPart) && /access\.deny/.test(openStudyPart);
  // §4.2-320 打开学习：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-320 播放页打开学习留在上帝类',
    /打开只在 tenonrailPlayerOpenStudy/.test(std)
      && /SdyPlayerOpenStudy/.test(openStudyPart)
      && openStudyAt >= 0
      && audioViewAt > openStudyAt
      && /function openStudy\(/.test(audioView)
      && (openStudyOpened
        ? (openStudyDoorBody.indexOf('请先登录会员账号') < 0
            && /SdyPlayerOpenStudy\.openStudy/.test(openStudyDoorBody)
            && /请先登录会员账号/.test(openStudyPart)
            && /access\.deny/.test(openStudyPart)
            && /study\.gate/.test(openStudyPart)
            && /SdyPlayerStudySheet/.test(openStudyPart))
        : (/请先登录会员账号/.test(audioView)
            && /access\.deny/.test(audioView)
            && !/SdyPlayerOpenStudy\.openStudy/.test(openStudyDoorBody)))
  );
  const playGainPart = readRel(root, 'content/player-shell/tenonrailPlayerPlayGain.js');
  const playGainAt = js08.indexOf("'player-shell/tenonrailPlayerPlayGain.js',");
  const playGainDoorAt = audioView.indexOf('function setPlayGain(g) {');
  const playGainDoorBody = playGainDoorAt >= 0
    ? audioView.slice(playGainDoorAt, playGainDoorAt + 350) : '';
  const playGainOpened = /core\.audio\.volume/.test(playGainPart) && /setGain/.test(playGainPart);
  // §4.2-321 播放增益：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-321 播放页播放增益留在上帝类',
    /增益只在 tenonrailPlayerPlayGain/.test(std)
      && /SdyPlayerPlayGain/.test(playGainPart)
      && playGainAt >= 0
      && audioViewAt > playGainAt
      && /function setPlayGain\(/.test(audioView)
      && (playGainOpened
        ? (playGainDoorBody.indexOf('core.audio.volume') < 0
            && /SdyPlayerPlayGain\.setPlayGain/.test(playGainDoorBody)
            && /core\.audio\.volume/.test(playGainPart)
            && /setGain/.test(playGainPart)
            && /gain:/.test(playGainPart))
        : (/core\.audio\.volume/.test(audioView)
            && /setGain/.test(audioView)
            && !/SdyPlayerPlayGain\.setPlayGain/.test(playGainDoorBody)))
  );
  const fabPart = readRel(root, 'content/player-shell/tenonrailPlayerMyReadFab.js');
  const fabAt = js08.indexOf("'player-shell/tenonrailPlayerMyReadFab.js',");
  const fabDoorAt = audioView.indexOf('function syncMyReadFab() {');
  const fabDoorBody = fabDoorAt >= 0
    ? audioView.slice(fabDoorAt, fabDoorAt + 800) : '';
  const fabOpened = /SdyMyReadFabSync\.run/.test(fabPart) && /lockMainPlayForMyRead/.test(fabPart);
  // §4.2-322 跟读钮显隐：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-322 播放页跟读钮显隐留在上帝类',
    /显隐门只在 tenonrailPlayerMyReadFab/.test(std)
      && /SdyPlayerMyReadFab/.test(fabPart)
      && fabAt >= 0
      && audioViewAt > fabAt
      && /function syncMyReadFab\(/.test(audioView)
      && (fabOpened
        ? (fabDoorBody.indexOf('SdyMyReadFabSync.run') < 0
            && /SdyPlayerMyReadFab\.syncMyReadFab/.test(fabDoorBody)
            && /lockMainPlayForMyRead/.test(fabPart)
            && /readAloudOn/.test(fabPart))
        : (/SdyMyReadFabSync\.run/.test(fabDoorBody)
            && /lockMainPlayForMyRead/.test(fabDoorBody)
            && !/SdyPlayerMyReadFab\.syncMyReadFab/.test(fabDoorBody)))
  );
  const dimPart = readRel(root, 'content/player-shell/tenonrailPlayerDim.js');
  const dimAt = js08.indexOf("'player-shell/tenonrailPlayerDim.js',");
  const dimDoorAt = audioView.indexOf('function setDim(on) {');
  const dimDoorBody = dimDoorAt >= 0
    ? audioView.slice(dimDoorAt, dimDoorAt + 450) : '';
  const dimOpened = /els\.dim/.test(dimPart) && /commentOpen/.test(dimPart);
  // §4.2-323 遮罩：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-323 播放页遮罩留在上帝类',
    /遮罩只在 tenonrailPlayerDim/.test(std)
      && /SdyPlayerDim/.test(dimPart)
      && dimAt >= 0
      && audioViewAt > dimAt
      && /function setDim\(/.test(audioView)
      && (dimOpened
        ? (dimDoorBody.indexOf('els.dim') < 0
            && /SdyPlayerDim\.setDim/.test(dimDoorBody)
            && /commentOpen/.test(dimPart)
            && /shareOpen/.test(dimPart))
        : (/els\.dim/.test(dimDoorBody)
            && /commentOpen/.test(dimDoorBody)
            && !/SdyPlayerDim\.setDim/.test(dimDoorBody)))
  );
  const prefPart = readRel(root, 'content/player-shell/tenonrailPlayerLyricPref.js');
  const prefAt = js08.indexOf("'player-shell/tenonrailPlayerLyricPref.js',");
  const prefDoorAt = audioView.indexOf('function readLyricModePref() {');
  const prefDoorBody = prefDoorAt >= 0
    ? audioView.slice(prefDoorAt, prefDoorAt + 500) : '';
  const prefOpened = /getItem\('lyricMode'\)/.test(prefPart) && /setItem\('lyricMode'/.test(prefPart);
  // §4.2-324 长短偏好：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-324 播放页长短偏好留在上帝类',
    /读写只在 tenonrailPlayerLyricPref/.test(std)
      && /SdyPlayerLyricPref/.test(prefPart)
      && prefAt >= 0
      && audioViewAt > prefAt
      && /function readLyricModePref\(/.test(audioView)
      && /function writeLyricModePref\(/.test(audioView)
      && (prefOpened
        ? (prefDoorBody.indexOf("getItem('lyricMode')") < 0
            && /SdyPlayerLyricPref\.readLyricModePref/.test(prefDoorBody)
            && /getItem\('lyricMode'\)/.test(prefPart)
            && /setItem\('lyricMode'/.test(prefPart))
        : (/getItem\('lyricMode'\)/.test(prefDoorBody)
            && /setItem\('lyricMode'/.test(audioView)
            && !/SdyPlayerLyricPref\.readLyricModePref/.test(prefDoorBody)))
  );
  const landPart = readRel(root, 'content/player-shell/tenonrailPlayerFakeLand.js');
  const landAt = js08.indexOf("'player-shell/tenonrailPlayerFakeLand.js',");
  const landDoorAt = audioView.indexOf('function isFakeLandscape() {');
  const landDoorBody = landDoorAt >= 0
    ? audioView.slice(landDoorAt, landDoorAt + 450) : '';
  const landOpened = /divine-screen-rotated/.test(landPart) && /tenonrail-native-fake-landscape/.test(landPart);
  // §4.2-325 假横屏判断：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-325 播放页假横屏判断留在上帝类',
    /判断只在 tenonrailPlayerFakeLand/.test(std)
      && /SdyPlayerFakeLand/.test(landPart)
      && landAt >= 0
      && audioViewAt > landAt
      && /function isFakeLandscape\(/.test(audioView)
      && (landOpened
        ? (landDoorBody.indexOf('divine-screen-rotated') < 0
            && /SdyPlayerFakeLand\.isFakeLandscape/.test(landDoorBody)
            && /divine-screen-rotated/.test(landPart)
            && /tenonrail-native-fake-landscape/.test(landPart))
        : (/divine-screen-rotated/.test(landDoorBody)
            && /tenonrail-native-fake-landscape/.test(landDoorBody)
            && !/SdyPlayerFakeLand\.isFakeLandscape/.test(landDoorBody)))
  );
  const viewPart = readRel(root, 'content/player-shell/tenonrailPlayerViewport.js');
  const viewPortAt = js08.indexOf("'player-shell/tenonrailPlayerViewport.js',");
  const viewPortDoorAt = audioView.indexOf('function isLandscapeViewport() {');
  const viewPortDoorBody = viewPortDoorAt >= 0
    ? audioView.slice(viewPortDoorAt, viewPortDoorAt + 350) : '';
  const viewPortOpened = /innerWidth/.test(viewPart) && /innerHeight/.test(viewPart);
  // §4.2-326 宽大于高：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-326 播放页宽大于高留在上帝类',
    /宽高判断只在 tenonrailPlayerViewport/.test(std)
      && /SdyPlayerViewport/.test(viewPart)
      && viewPortAt >= 0
      && audioViewAt > viewPortAt
      && /function isLandscapeViewport\(/.test(audioView)
      && (viewPortOpened
        ? (viewPortDoorBody.indexOf('innerWidth') < 0
            && /SdyPlayerViewport\.isLandscapeViewport/.test(viewPortDoorBody)
            && /innerWidth/.test(viewPart)
            && /innerHeight/.test(viewPart))
        : (/innerWidth/.test(viewPortDoorBody)
            && /innerHeight/.test(viewPortDoorBody)
            && !/SdyPlayerViewport\.isLandscapeViewport/.test(viewPortDoorBody)))
  );
  const lyricPart = readRel(root, 'content/player-shell/tenonrailPlayerSyncLyrics.js');
  const lyricAt = js08.indexOf("'player-shell/tenonrailPlayerSyncLyrics.js',");
  const lyricDoorAt = audioView.indexOf('function syncLyrics(track) {');
  const lyricDoorBody = lyricDoorAt >= 0
    ? audioView.slice(lyricDoorAt, lyricDoorAt + 400) : '';
  const lyricOpened = /setTrack/.test(lyricPart) && /updateTime/.test(lyricPart);
  // §4.2-327 进页字幕同步：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-327 播放页进页字幕同步留在上帝类',
    /同步只在 tenonrailPlayerSyncLyrics/.test(std)
      && /SdyPlayerSyncLyrics/.test(lyricPart)
      && lyricAt >= 0
      && audioViewAt > lyricAt
      && /function syncLyrics\(/.test(audioView)
      && (lyricOpened
        ? (lyricDoorBody.indexOf('setTrack') < 0
            && /SdyPlayerSyncLyrics\.syncLyrics/.test(lyricDoorBody)
            && /setTrack/.test(lyricPart)
            && /updateTime/.test(lyricPart))
        : (/setTrack/.test(lyricDoorBody)
            && /updateTime/.test(lyricDoorBody)
            && !/SdyPlayerSyncLyrics\.syncLyrics/.test(lyricDoorBody)))
  );
  const immerPart = readRel(root, 'content/player-shell/tenonrailPlayerImmersive.js');
  const immerAt = js08.indexOf("'player-shell/tenonrailPlayerImmersive.js',");
  const immerDoorAt = audioView.indexOf('function isImmersiveMode() {');
  const immerDoorBody = immerDoorAt >= 0
    ? audioView.slice(immerDoorAt, immerDoorAt + 350) : '';
  const immerOpened = /getMode/.test(immerPart) && /immersive/.test(immerPart);
  // §4.2-328 沉浸判断：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-328 播放页沉浸判断留在上帝类',
    /判断只在 tenonrailPlayerImmersive/.test(std)
      && /SdyPlayerImmersive/.test(immerPart)
      && immerAt >= 0
      && audioViewAt > immerAt
      && /function isImmersiveMode\(/.test(audioView)
      && (immerOpened
        ? (immerDoorBody.indexOf('getMode()') < 0
            && /SdyPlayerImmersive\.isImmersiveMode/.test(immerDoorBody)
            && /getMode/.test(immerPart)
            && /immersive/.test(immerPart))
        : (/getMode/.test(immerDoorBody)
            && /immersive/.test(immerDoorBody)
            && !/SdyPlayerImmersive\.isImmersiveMode/.test(immerDoorBody)))
  );
  const timedPart = readRel(root, 'content/player-shell/tenonrailPlayerFollowTimed.js');
  const timedAt = js08.indexOf("'player-shell/tenonrailPlayerFollowTimed.js',");
  const timedDoorAt = audioView.indexOf('function hasFollowTimed() {');
  const timedDoorBody = timedDoorAt >= 0
    ? audioView.slice(timedDoorAt, timedDoorAt + 280) : '';
  const timedOpened = /hasTimedLyrics/.test(timedPart);
  // §4.2-329 有无时间轴：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-329 播放页有无时间轴留在上帝类',
    /判断只在 tenonrailPlayerFollowTimed/.test(std)
      && /SdyPlayerFollowTimed/.test(timedPart)
      && timedAt >= 0
      && audioViewAt > timedAt
      && /function hasFollowTimed\(/.test(audioView)
      && (timedOpened
        ? (timedDoorBody.indexOf('hasTimedLyrics') < 0
            && /SdyPlayerFollowTimed\.hasFollowTimed/.test(timedDoorBody)
            && /hasTimedLyrics/.test(timedPart))
        : (/hasTimedLyrics/.test(timedDoorBody)
            && !/SdyPlayerFollowTimed\.hasFollowTimed/.test(timedDoorBody)))
  );
  const coverPart = readRel(root, 'content/player-shell/tenonrailPlayerSyncCover.js');
  const coverAt = js08.indexOf("'player-shell/tenonrailPlayerSyncCover.js',");
  const coverDoorAt = audioView.indexOf('function syncCover(track) {');
  const coverDoorBody = coverDoorAt >= 0
    ? audioView.slice(coverDoorAt, coverDoorAt + 520) : '';
  const coverOpened = /setCoverUrl/.test(coverPart) && /onTrack/.test(coverPart);
  // §4.2-330 封面同步：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-330 播放页封面同步留在上帝类',
    /封面只在 tenonrailPlayerSyncCover/.test(std)
      && /SdyPlayerSyncCover/.test(coverPart)
      && coverAt >= 0
      && audioViewAt > coverAt
      && /function syncCover\(/.test(audioView)
      && (coverOpened
        ? (coverDoorBody.indexOf('setCoverUrl') < 0
            && /SdyPlayerSyncCover\.syncCover/.test(coverDoorBody)
            && /setCoverUrl/.test(coverPart)
            && /onTrack/.test(coverPart))
        : (/setCoverUrl/.test(coverDoorBody)
            && /onTrack/.test(coverDoorBody)
            && !/SdyPlayerSyncCover\.syncCover/.test(coverDoorBody)))
  );
  const seekPart = readRel(root, 'content/player-shell/tenonrailPlayerSeekLyric.js');
  const cmtPart = readRel(root, 'content/player-shell/tenonrailPlayerWorkComments.js');
  const fetchPart = readRel(root, 'content/player-shell/tenonrailPlayerTrackFetch.js');
  const seekAt = js08.indexOf("'player-shell/tenonrailPlayerSeekLyric.js',");
  const cmtAt = js08.indexOf("'player-shell/tenonrailPlayerWorkComments.js',");
  const fetchAt = js08.indexOf("'player-shell/tenonrailPlayerTrackFetch.js',");
  const seekDoorAt = audioView.indexOf('function seekLyric(delta) {');
  const seekDoorBody = seekDoorAt >= 0 ? audioView.slice(seekDoorAt, seekDoorAt + 280) : '';
  const seekOpened = /seekLine/.test(seekPart);
  const cmtOpened = /SdyWorkCommentPage/.test(cmtPart);
  const fetchOpened = /contentApiBase/.test(fetchPart);
  pass(
    '规范 §4.2-332 壳开屏与热更拆成两次热更',
    /壳并一轮/.test(std)
      && /SdyShellSplash/.test(readRel(root, 'content/js/tenonrailShellSplash.js'))
      && /SdyShellOtaStay/.test(readRel(root, 'content/js/tenonrailShellOtaStay.js'))
      && readRel(root, 'content/version-lists/js-03-app-shell.php').indexOf("'js/tenonrailShellSplash.js',") >= 0
      && readRel(root, 'content/version-lists/js-03-app-shell.php').indexOf("'js/tenonrailShellSplash.js',")
        < readRel(root, 'content/version-lists/js-03-app-shell.php').indexOf("'js/tenonrailNativeApp.js',")
      && (/SdyShellSplash\.scheduleHideSplashWhenHomeReady/.test(readRel(root, 'content/js/native/native-splash.js'))
        || /get\('splash\.hide'\)/.test(readRel(root, 'content/js/native/native-splash.js')))
      && /splashHideScheduled/.test(readRel(root, 'content/js/tenonrailShellSplash.js'))
      && !/splashHideFrom = 'timeout'/.test(readRel(root, 'content/js/tenonrailNativeApp.js'))
      && /persistEntryMetaHot/.test(readRel(root, 'content/js/tenonrailShellOtaStay.js'))
      && !/persistEntryMetaHot\(\{/.test(readRel(root, 'content/js/tenonrailNativeApp.js'))
  );
  pass(
    '规范 §4.2-335 神光四块拆成四次热更',
    /神光并一轮/.test(std)
      && /SdyDivineApply/.test(readRel(root, 'content/js/divineModeEarlyInit/tenonrailDivineApply.js'))
      && /SdyStarfieldGlow/.test(readRel(root, 'content/js/divineModeEarlyInit/tenonrailStarfieldGlow.js'))
      && /SdyPluginCharColor/.test(readRel(root, 'content/js/divineModeEarlyInit/tenonrailPluginCharColor.js'))
      && /SdyScreenUnlock/.test(readRel(root, 'content/js/divineModeEarlyInit/tenonrailScreenUnlock.js'))
      && /function applyDivineModeFull\(\)/.test(readRel(root, 'content/js/divineModeEarlyInit/mixins/apply-mode.js'))
      && /SdyDivineApply\.applyDivineModeFull/.test(readRel(root, 'content/js/divineModeEarlyInit/mixins/apply-mode.js'))
      && /确保神光模式标识已设置/.test(readRel(root, 'content/js/divineModeEarlyInit/tenonrailDivineApply.js'))
      && !/确保神光模式标识已设置/.test(readRel(root, 'content/js/divineModeEarlyInit/divineModeManager.js'))
      && !/确保神光模式标识已设置/.test(readRel(root, 'content/js/divineModeEarlyInit/mixins/apply-mode.js'))
      && /SdyStarfieldGlow\.createGlowEffect/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfieldBackgroundPlugin.js'))
      && /await loadThreeJS\(\)/.test(readRel(root, 'content/js/divineModeEarlyInit/tenonrailStarfieldGlow.js'))
      && !/await loadThreeJS\(\)/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfieldBackgroundPlugin.js'))
      && /divine-peel/.test(readRel(root, 'regression/run.cjs'))
      && /hb\.maxFn <= 20/.test(readRel(root, 'scripts/lib/tenonrail-quality-metrics.cjs'))
  );
  pass(
    '规范 §4.2-338 个人主页四块拆成四次热更',
    /个人主页并一轮/.test(std)
      && /SdyPersonalHero/.test(readRel(root, 'content/js/tenonrailPersonalHero.js'))
      && /SdyPersonalFollow/.test(readRel(root, 'content/js/tenonrailPersonalFollow.js'))
      && /SdyPersonalMoments/.test(readRel(root, 'content/js/tenonrailPersonalMoments.js'))
      && /SdyPersonalBehavior/.test(readRel(root, 'content/js/tenonrailPersonalBehavior.js'))
      && /function renderUserInfo\(\) \{/.test(readRel(root, 'content/js/personal-home/personal-home-init.js'))
      && (/SdyPersonalHero\.renderUserInfo/.test(readRel(root, 'content/js/personal-home/personal-home-init.js'))
        || /get\('social\.hero'\)/.test(readRel(root, 'content/js/personal-home/personal-home-init.js')))
      && readRel(root, 'content/js/tenonrailPersonalHero.js').indexOf('欢迎来到我的个人主页') >= 0
      && readRel(root, 'content/js/personal-home/personal-home-init.js').indexOf('欢迎来到我的个人主页') < 0
      && readRel(root, 'content/version-lists/js-06-profile.php').indexOf("'js/personalHomeModule.js',")
        < readRel(root, 'content/version-lists/js-06-profile.php').indexOf("'js/vipIntroModule.js',")
      && readRel(root, 'content/version-lists/js-06-profile.php').indexOf("'js/vipIntroModule.js',")
        < readRel(root, 'content/version-lists/js-06-profile.php').indexOf("'js/tenonrailPersonalHero.js',")
      && /personal-home-peel/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-339 进页与关页拆开或只改 www',
    /进页与关页并一轮/.test(std)
      && /function bindNativePlayerUiClosed\(\) \{/.test(readRel(root, 'content/js/nativePlayerClose.js'))
      && /SdyNativeCloseBind\.bindNativePlayerUiClosed/.test(readRel(root, 'content/js/nativePlayerClose.js'))
      && readRel(root, 'content/js/tenonrailNativeCloseBind.js').indexOf('已关闭定时') >= 0
      && readRel(root, 'content/js/nativePlayerClose.js').indexOf('已关闭定时') < 0
      && /function afterBg\(env, global, id, spec, extras, track, coverUrl\) \{/.test(readRel(root, 'content/js/nativePlayerEnterColor.js'))
      && /SdyNativeEnterColor\.afterBg/.test(readRel(root, 'content/js/nativePlayerEnterColor.js'))
      && readRel(root, 'content/js/tenonrailNativeEnterColor.js').indexOf('chrome-not-shell') >= 0
      && readRel(root, 'content/js/nativePlayerEnterColor.js').indexOf('chrome-not-shell') < 0
      && /已退役/.test(readRel(root, 'scripts/restore-www-twins.cjs'))
      && !/copyTwins/.test(readRel(root, 'scripts/restore-www-twins.cjs'))
      && !/copyTwins\(repoRoot\)/.test(readRel(root, 'scripts/deploy-orchestrator.cjs'))
      && !/copyTwins\(repoRoot\)/.test(readRel(root, 'scripts/ship-native-app.cjs'))
      && /禁止只改 www 拷贝（content 未动且内容不同）/.test(readRel(root, 'regression/local/ship-spec-lock.cjs'))
      && /enter-close-www/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-337 消息四块拆成四次热更',
    /消息并一轮/.test(std)
      && /SdyMessagePaint/.test(readRel(root, 'content/js/tenonrailMessagePaint.js'))
      && /SdyMessageComposer/.test(readRel(root, 'content/js/tenonrailMessageComposer.js'))
      && /SdyMessageBlock/.test(readRel(root, 'content/js/tenonrailMessageBlock.js'))
      && /SdyMessagePoll/.test(readRel(root, 'content/js/tenonrailMessagePoll.js'))
      && /function renderMessages\(messages, myUserId/.test(readRel(root, 'content/js/messageDetailModule.js'))
      && /SdyMessagePaint\.renderMessages/.test(readRel(root, 'content/js/messageDetailModule.js'))
      && readRel(root, 'content/js/tenonrailMessagePaint.js').indexOf('用户信息错误</div>') >= 0
      && readRel(root, 'content/js/messageDetailModule.js').indexOf('用户信息错误</div>') < 0
      && readRel(root, 'content/version-lists/js-04-messages.php').indexOf("'js/messageDetailModule.js',")
        < readRel(root, 'content/version-lists/js-04-messages.php').indexOf("'js/tenonrailMessagePoll.js',")
      && /message-peel/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-336 个人中心四块拆成四次热更',
    /个人中心并一轮/.test(std)
      && /SdyProfileRedeem/.test(readRel(root, 'content/js/tenonrailProfileRedeem.js'))
      && /SdyProfilePassword/.test(readRel(root, 'content/js/tenonrailProfilePassword.js'))
      && /SdyProfilePhone/.test(readRel(root, 'content/js/tenonrailProfilePhone.js'))
      && /SdyProfileApply/.test(readRel(root, 'content/js/tenonrailProfileApply.js'))
      && /function initRedemption\(\) \{/.test(readRel(root, 'content/js/profileCenterModule.js'))
      && /SdyProfileRedeem\.initRedemption/.test(readRel(root, 'content/js/profileCenterModule.js'))
      && /selectedCardType/.test(readRel(root, 'content/js/tenonrailProfileRedeem.js'))
      && !/selectedCardType/.test(readRel(root, 'content/js/profileCenterModule.js'))
      && readRel(root, 'content/version-lists/js-06-profile.php').indexOf("'js/tenonrailProfileApply.js',")
        < readRel(root, 'content/version-lists/js-06-profile.php').indexOf("'js/profileCenterModule.js',")
      && /profile-peel/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-334 主文件只留转调和上下文',
    /主文件只留转调和上下文/.test(std)
      && /新开的主文件也只留转调和上下文/.test(std)
      && /主文件只留转调和上下文/.test(readRel(root, '.cursor/rules/tenonrail-code-quality.mdc'))
      && /新开的主文件也只留转调和上下文/.test(readRel(root, '.cursor/rules/tenonrail-code-quality.mdc'))
      && /新行为的函数体写进新零件/.test(readRel(root, '.cursor/rules/tenonrail-code-quality.mdc'))
  );
  pass(
    '规范 §4.2-333 首页推荐与动态列表拆成两次热更',
    /首页并一轮/.test(std)
      && /SdyHomeRecommend/.test(readRel(root, 'content/js/tenonrailHomeRecommend.js'))
      && /SdyMomentsList/.test(readRel(root, 'content/js/tenonrailMomentsList.js'))
      /* 2026-11-29 策略翻向：放弃懒加载后 homeShell 已提到 js-01 真首包（切后台闪根治），
         不再钉"homeShell 必须在 js-09 且在 recommend 之后"。只要 recommend 在册即认新形态。 */
      && readRel(root, 'content/version-lists/js-09-home.php').indexOf("'js/tenonrailHomeRecommend.js',") >= 0
      && readRel(root, 'content/version-lists/js-05-moments.php').indexOf("'js/tenonrailMomentsList.js',")
        < readRel(root, 'content/version-lists/js-05-moments.php').indexOf("'js/momentsModule.js',")
      && /SdyHomeRecommend\.loadRecommend/.test(readRel(root, 'content/js/homeShell.js'))
      && /ensureRecommendOpen/.test(readRel(root, 'content/js/tenonrailHomeRecommend.js'))
      && !/__tenonrailHomeRecBusy = true/.test(readRel(root, 'content/js/homeShell.js'))
      && /暂无动态/.test(readRel(root, 'content/js/tenonrailMomentsList.js'))
      && /SdyMomentsList\.loadMoments/.test(readRel(root, 'content/js/momentsModule.js'))
  );
  // §4.2-331 三轮不并刀：未开刀体仍主文件
  pass(
    '规范 §4.2-331 播放页剩余三块并成一刀',
    /三轮不并刀/.test(std)
      && /SdyPlayerSeekLyric/.test(seekPart)
      && /SdyPlayerWorkComments/.test(cmtPart)
      && /SdyPlayerTrackFetch/.test(fetchPart)
      && seekAt >= 0 && cmtAt > seekAt && fetchAt > cmtAt && audioViewAt > fetchAt
      && (seekOpened ? (seekDoorBody.indexOf('seekLine') < 0 && /seekLine/.test(seekPart))
        : (/seekLine/.test(seekDoorBody) && !/seekLine/.test(seekPart)))
      && (cmtOpened ? /SdyWorkCommentPage/.test(cmtPart) : /SdyWorkCommentPage/.test(audioView))
      && (fetchOpened ? /contentApiBase/.test(fetchPart) : (/contentApiBase/.test(audioView) && !/contentApiBase/.test(fetchPart)))
  );
  const studyGatePart = readRel(root, 'content/player-shell/tenonrailPlayerStudyGate.js');
  const studyGateAt = js08.indexOf("'player-shell/tenonrailPlayerStudyGate.js',");
  const studyGateDoorAt = audioView.indexOf('function syncStudyFab() {');
  const studyGateDoorBody = studyGateDoorAt >= 0
    ? audioView.slice(studyGateDoorAt, studyGateDoorAt + 350) : '';
  const studyGateOpened = /setNativeActionChrome/.test(studyGatePart) && /data-act="extras"/.test(studyGatePart);
  // §4.2-316 学习门禁：已开刀体在零件，主文件只转调
  pass(
    '规范 §4.2-316 播放页学习门禁留在上帝类',
    /门禁\/FAB\/层内钮只在 tenonrailPlayerStudyGate/.test(std)
      && /SdyPlayerStudyGate/.test(studyGatePart)
      && studyGateAt >= 0
      && audioViewAt > studyGateAt
      && /function syncStudyFab\(/.test(audioView)
      && (studyGateOpened
        ? (studyGateDoorBody.indexOf('setNativeActionChrome') < 0
            && /SdyPlayerStudyGate\.syncStudyFab/.test(studyGateDoorBody)
            && /SdyPlayerStudyGate\.syncStudySheetButtons/.test(audioView)
            && /setNativeActionChrome/.test(studyGatePart)
            && /function syncStudySheetButtons/.test(studyGatePart)
            && /function canStudy/.test(studyGatePart)
            && /data-act="extras"/.test(studyGatePart))
        : (/setNativeActionChrome/.test(audioView)
            && /data-act="extras"/.test(audioView)
            && !/SdyPlayerStudyGate\.syncStudyFab/.test(studyGateDoorBody)))
  );
  const keepPlayPart = readRel(root, 'content/player-shell/tenonrailPlayerKeepPlay.js');
  const keepPlayAt = js08.indexOf("'player-shell/tenonrailPlayerKeepPlay.js',");
  const keepPlayDoorAt = audioView.indexOf('function keepWorkPlaying(phase) {');
  const keepPlayDoorBody = keepPlayDoorAt >= 0
    ? audioView.slice(keepPlayDoorAt, keepPlayDoorAt + 350) : '';
  const keepPlayOpened = /player-keep\.play/.test(keepPlayPart) && /tenonrail-player-sheet-settled/.test(keepPlayPart);
  pass(
    '规范 §4.2-315 播放页开页续播留在上帝类',
    /keep\/settled\/sheet 探针只在 tenonrailPlayerKeepPlay/.test(std)
      && /SdyPlayerKeepPlay/.test(keepPlayPart)
      && keepPlayAt >= 0
      && audioViewAt > keepPlayAt
      && /function keepWorkPlaying\(/.test(audioView)
      && (keepPlayOpened
        ? (keepPlayDoorBody.indexOf('player-keep.play') < 0
            && /SdyPlayerKeepPlay\.keepWorkPlaying/.test(keepPlayDoorBody)
            && /SdyPlayerKeepPlay\.settleKeepPlayAccept/.test(audioView)
            && /player-keep\.play/.test(keepPlayPart)
            && /function settleKeepPlayAccept/.test(keepPlayPart)
            && /function setSheetSettled/.test(keepPlayPart)
            && /player-sheet\.home-lift/.test(keepPlayPart))
        : (/player-keep\.play/.test(audioView)
            && /tenonrail-player-sheet-settled/.test(audioView)
            && !/SdyPlayerKeepPlay\.keepWorkPlaying/.test(keepPlayDoorBody)))
  );
  const readAloudPart = readRel(root, 'content/player-shell/tenonrailPlayerReadAloud.js');
  const readAloudAt = js08.indexOf("'player-shell/tenonrailPlayerReadAloud.js',");
  const aloudEnterAt = audioView.indexOf('function enterReadAloudMode() {');
  const aloudEnterBody = aloudEnterAt >= 0 ? audioView.slice(aloudEnterAt, aloudEnterAt + 400) : '';
  pass(
    '规范 §4.2-298 播放页朗读进退留在上帝类',
    /进入、退出、开始录、停止录只在 tenonrailPlayerReadAloud/.test(std)
      && /function enter\(ctx\)/.test(readAloudPart)
      && /function leave\(ctx\)/.test(readAloudPart)
      && /朗读已开启/.test(readAloudPart)
      && /需要字幕才能使用朗读/.test(readAloudPart)
      && /function enterReadAloudMode\(\)/.test(audioView)
      && aloudEnterBody.indexOf('朗读已开启') < 0
      && /SdyPlayerReadAloud\.enter/.test(aloudEnterBody)
      && readAloudAt >= 0
      && audioViewAt > readAloudAt
  );
  const lyricPanelSplit = readRel(root, 'content/player-shell/lyricSplitPrefetch.js');
  const lyricPanelWrap = readRel(root, 'content/player-shell/lyricsPanel.js');
  const js08Player = readRel(root, 'content/version-lists/js-08-player-shell.php');
  pass(
    '规范 §4.2-299 列表 stub 无正文就本机拆句',
    /列表 stub `ywLen=0` 时 `prefetchSplit` 禁止本机拆/.test(std)
      && /reason: 'wait-yuanwen'/.test(lyricPanelSplit)
      && /var hasYuan = !!String\(\(track && track\.yuanwen\) \|\| ''\)\.trim\(\);/.test(lyricPanelSplit)
      && /if \(hasYuan\) \{[\s\S]{0,160}prefetch-local/.test(lyricPanelSplit)
      && /splitMem\[key\]\.full && splitMem\[key\]\.fp === fpNow/.test(lyricPanelSplit)
      && /part\('web\.lyricSplitPrefetch'\)\.run/.test(lyricPanelWrap)
      && /lyricSplitPrefetch\.js/.test(js08Player)
      && js08Player.indexOf('lyricSplitPrefetch.js') < js08Player.indexOf('lyricsPanel.js')
  );
  pass(
    '规范 §4.2-300 切曲页仍上一首须 id 闸与 forceRepush',
    /点 A 再点 B，B 在播页仍 A/.test(std)
      && /trackIdGate/.test(readRel(root, 'content/js/tenonrailNativeColorLate.js'))
      && /forceRepush/.test(
        readRel(root, 'content/js/tenonrailLyricPaintRepush.js')
        + readRel(root, 'content/js/tenonrailLyricPaintAfter.js')
      )
      && /lastNativeUiPushKey\s*=\s*['"]{2}/.test(readRel(root, 'content/js/nativePlayerPush.js'))
      && /tenonrailNativeColorLate\.js/.test(readRel(root, 'content/version-lists/js-02-native-player.php'))
      && /tenonrailLyricPaintSettleCut\.js/.test(readRel(root, 'content/version-lists/js-02-native-player.php'))
      && /player-cut-page-stale/.test(readRel(root, 'regression/run.cjs'))
  );
  const fillFork = readRel(root, 'content/js/tenonrailFillTrackLyrics.js');
  const cuesFork = readRel(root, 'content/js/nativePlayerCues.js');
  const probesFork = readRel(root, 'regression/local/accept-node-probes.json');
  pass(
    '规范 §4.2-301 skip 不得第二次 parse 写 fork',
    /skip \/ srtReady 仍第二次 parse 比长度写 fork/.test(std)
      && /cuesFromTrack\(track, 0\)/.test(fillFork)
      && !/p\.parseSrt\(track && track\.srt\)/.test(fillFork)
      && !/lyric\.parse\.fork/.test(fillFork)
      && !/var parseN = nativeParseSrt\(track && track\.srt\)\.length;/.test(cuesFork)
      && !/lyric\.parse\.fork/.test(cuesFork)
      && /function nativeParseSrt\(srtContent\)/.test(cuesFork)
      && /return panel\.parseSrt\(srtContent\)/.test(cuesFork)
      && probesFork.indexOf('lyric.parse.fork') < 0
      && /lyric-fork-close/.test(readRel(root, 'regression/run.cjs'))
  );
  const colorLate302 = readRel(root, 'content/js/tenonrailNativeColorLate.js');
  const colorApply302 = readRel(root, 'content/js/tenonrailNativeColorLateApply.js');
  const repush302 = readRel(root, 'content/js/tenonrailLyricPaintRepush.js');
  const settle302 = readRel(root, 'content/js/tenonrailLyricPaintSettleCut.js');
  const after302 = readRel(root, 'content/js/tenonrailLyricPaintAfter.js');
  const plug302 = readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java');
  const cueGate302 = readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativeTrackCueGate.java');
  const titleGate302 = readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativeTitleGate.java');
  pass(
    '规范 §4.2-302 切曲错字幕粘住禁空题 updateTrack 与清表',
    /点 B 字幕仍 A/.test(std)
      && !/plug\.updateTrack\(\{/.test(colorLate302 + colorApply302)
      && /setVisual/.test(colorLate302 + colorApply302)
      && /didAwait/.test(repush302 + settle302 + after302)
      && /afterNatEmpty/.test(repush302 + settle302 + after302)
      && /clearOnTrackId/.test(plug302 + cueGate302)
      && /shownTitle/.test(titleGate302)
      && /player-cut-cue-stale/.test(readRel(root, 'regression/run.cjs'))
  );
  const after304 = readRel(root, 'content/js/tenonrailLyricPaintAfter.js');
  const push304 = readRel(root, 'content/js/nativePlayerPush.js');
  const seek304 = readRel(root, 'content/player-shell/nativePlaylistSeekHit.js');
  pass(
    '规范 §4.2-304 切曲推空假 pushCueN 与出声 engReadyDur',
    /切曲再推后/.test(std)
      && !/info2\.pushCueN = lyricsPack\.cues\.length/.test(after304)
      && /\bpackCueN\b/.test(after304)
      && /\bafterBoxN\b/.test(after304)
      && /repush-nat-miss/.test(after304)
      && /if \(!opts\.forceRepush\)/.test(push304)
      && /engReadyDur/.test(seek304)
      && /player-cut-repush-empty/.test(readRel(root, 'regression/run.cjs'))
      && /awaitRepush/.test(after304)
  );
  pass(
    '规范 §4.2-347 点名的现象不准搁置',
    /点名的现象被留在方案外面/.test(std)
      && /不准搁置/.test(readRel(root, '.cursor/rules/no-shelve.mdc'))
      && /不准搁置/.test(readRel(root, 'docs/鲁班锁-随机闪退与车道实施方案.md'))
  );
  pass(
    '规范 §4.2-348 包与引擎不是同一首不装字幕',
    /包与引擎不是同一首就不装入/.test(std)
      && /packLanded/.test(readRel(root, 'content/js/tenonrailLyricPaintAfter.js'))
      && /shownCueTid/.test(readRel(root, 'content/js/tenonrailNextLane.js'))
      && /readyTimeoutExtra/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java'))
      && /authPhase/.test(readRel(root, 'content/player-shell/tenonrailPlayStartAccept.js'))
      && /ready-timeout/.test(readRel(root, 'content/player-shell/nativePlaylistTimeout.js'))
      && /音频加载超时/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java'))
  );
  pass(
    '规范 §4.2-349 正文到了仍等云拆句',
    /正文到了仍等云拆句/.test(std)
      && /reason: 'yuanwen-arrived'/.test(readRel(root, 'content/player-shell/lyricSplitArrived.js'))
      && /bodyN <= 1/.test(readRel(root, 'content/player-shell/lyricSplitArrived.js'))
      && /reason: 'wait-yuanwen'/.test(lyricPanelSplit)
  );
  pass(
    '规范 §4.2-350 首页预取地址 lane 未定义',
    /首页预取地址 lane 未定义/.test(std)
      && /function prefetchTrackUrl\(track, lane\)/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
  );
  pass(
    '规范 §4.2-351 改过的函数没声明就用',
    /改过的函数没声明就用/.test(std)
      && /scanSource/.test(readRel(root, 'scripts/tenonrail-free-id.cjs'))
      && /local\/free-id/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-352 调用不写形参',
    /调用不写形参、上线后才发现没定义/.test(std)
      && /checkCallSig/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /qa-miss/.test(readRel(root, 'scripts/tenonrail-debug-settle.cjs'))
      && /形参不得少于实参/.test(readRel(root, '.cursor/rules/plan-leak-audit.mdc'))
      && /crossArity/.test(readRel(root, 'scripts/tenonrail-free-id.cjs'))
  );
  pass(
    '规范 §4.2-353 点播放插件线程',
    /点播放在插件线程碰主播放器/.test(std)
      && /setLooper\(Looper\.getMainLooper\(\)\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java'))
      && /onMainBool/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandbyMain.java'))
  );
  pass(
    '规范 §4.2-354 质检闸认字面量',
    /质检闸只认字面量/.test(std)
      && /function javaMethod/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && /function forbidColumn/.test(readRel(root, 'scripts/lib/tenonrail-plan-how.cjs'))
      && /function namedMiss/.test(readRel(root, 'scripts/tenonrail-debug-settle.cjs'))
      && /function onMainGate/.test(readRel(root, 'regression/local/standby-main-looper.cjs'))
  );
  pass(
    '规范 §4.2-355 频道切换旧壳',
    /频道切换后旧壳仍可关掉安装提示并先吃新热更/.test(std)
      && /bumpShellNumber\(\)|sv\.bumpShell\(/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && /skip-ota/.test(readRel(root, 'content/js/native/native-ota.js'))
      && !/tenonrail-apk-required-cancel/.test(readRel(root, 'content/js/tenonrailApkGate.js'))
      && /当前版本已停止服务/.test(readRel(root, 'content/js/tenonrailApkGate.js'))
      && !/必须安装新版本/.test(readRel(root, 'content/js/tenonrailApkGate.js'))
  );
  pass(
    '规范 §4.2-355 频道切换升壳号',
    /口令只写 flag 不升号/.test(std)
      && /bumpShellNumber\(\)/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && /sv\.bumpShell\(/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && !/function bumpShellVersion/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && /GRADLE_REL/.test(readRel(root, 'scripts/lib/tenonrail-shell-version.cjs'))
      && /PHP_REL/.test(readRel(root, 'scripts/lib/tenonrail-shell-version.cjs'))
      && /rewriteLockFile/.test(readRel(root, 'scripts/lib/tenonrail-shell-version.cjs'))
  );
  pass(
    '规范 §4.2-356 频道切换不过全套质检闸',
    /频道切换不过全套质检闸/.test(std)
      && /listing-switch-gate/.test(std)
      && /shipRunsFullLocal/.test(readRel(root, 'scripts/lib/tenonrail-listing-switch-virus.cjs'))
      && /versionsAligned/.test(readRel(root, 'scripts/lib/tenonrail-listing-switch-virus.cjs'))
      && /regression[/\\]run\.cjs|run\.cjs/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && /['"]local['"]/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && /assertShellAligned/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && /listing-switch-gate/.test(readRel(root, 'regression/run.cjs'))
      && /shipMainOrder/.test(readRel(root, 'scripts/lib/tenonrail-listing-switch-virus.cjs'))
      && /apkGateUsesLatestCode/.test(readRel(root, 'scripts/lib/tenonrail-listing-switch-virus.cjs'))
  );
  pass(
    '规范 §4.2-357 画完格子灌第二只导致出声极慢',
    /画完格子灌第二只导致出声极慢/.test(std)
      && /armEngine:\s*0/.test(readRel(root, 'content/js/homeWorkGridItem.js'))
      && /armEngine:\s*1/.test(readRel(root, 'content/js/homeWorkGridItem.js'))
      && !/warm\(item,\s*'standby'\)/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js') + readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /if \(arm\) laneBag\.cardLane = 1/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /prefetchTrackUrl\(item, laneBag\)/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /pressPrefetch\(found \|\| \{ id: id \}/.test(readRel(root, 'content/js/home/home-recommend.js'))
      && !/addEventListener\('pointerdown'/.test(readRel(root, 'content/js/homeWorkGridItem.js'))
      && /priorStart\.call\(null,\s*item,\s*opts\)/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && /play-slow-repair/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-346 连点下一首旧句留在屏上',
    /连点下一首旧句留在屏上/.test(std)
      && /laneForNext/.test(readRel(root, 'content/js/tenonrailAheadBuffer.js'))
      && /blankOtherCue/.test(readRel(root, 'content/js/tenonrailLyricPaintAfter.js'))
      && /dropStaleFetch/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && /authFailCode/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
      && /paintBoxN/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLyricPaint.java'))
  );
  pass(
    '规范 §4.2-345 列表返回带可播地址',
    /列表返回后再打 get_audio 签地址/.test(std)
      && /tenonrailWorksSignPayload/.test(readRel(root, 'api/content/works.php'))
      && /tenonrailRandomPackSigned/.test(readRel(root, 'includes/sdy_random_pool.php'))
      && /function tenonrailListAttachSignedPlayUrl/.test(readRel(root, 'includes/sdy_list_signed_url.php'))
  );
  pass(
    '规范 §4.2-344 seek 没命中仍等同一首预取',
    /seek 没命中就把正在预取的这一首扔掉/.test(std)
      && /SdyMissWait/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /function onMiss/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && /reason: 'miss'/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
  );
  pass(
    '规范 §4.2-343 全面加速不许扔掉正在下的开头',
    /全面加速把正在下的开头扔掉/.test(std)
      && /paintPrefetch/.test(readRel(root, 'content/js/homeShell.js'))
      && /static void insertAfter\(/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyInsertAfter.java'))
      && /function keepSource\(wantId,\s*tidNow\)/.test(readRel(root, 'content/player-shell/tenonrailKeepSource.js'))
      && /SdyKeepSource\.keepSource/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /SdyKeepSource\.pageKeep/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /function ownerTimed\(track\)/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && /if \(srtReady && packedWanted\)/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && /fillTrackLyrics\(w,\s*index\)/.test(readRel(root, 'content/js/tenonrailPlayWork.js'))
  );
  pass(
    '规范 §4.2-358 包装层丢掉 armEngine 导致画完仍进引擎',
    /包装层丢掉 armEngine 导致画完仍进引擎/.test(std)
      && /function start\(item,\s*opts\)/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && /priorStart\.call\(null,\s*item,\s*opts\)/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && !/prev\(item\)\s*;/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && /if \(arm\) laneBag\.cardLane = 1/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /prefetchTrackUrl\(item, laneBag\)/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && !/lyricsOnCard/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js') + readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && !/include_lyrics/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js') + readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /readZipNativeRevision/.test(readRel(root, 'scripts/upload-native-deploy-fast.cjs'))
      && /上传前 zip revision 不一致/.test(readRel(root, 'scripts/upload-native-deploy-fast.cjs'))
      && /play-slow-repair/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-360 加速出声错漏未穷举进闸',
    /加速出声错漏未穷举进闸/.test(std)
      && /play-speed-exhaust/.test(readRel(root, 'regression/run.cjs'))
      && (function () {
        var ex = readRel(root, 'regression/local/play-speed-exhaust.cjs');
        var must = [
          'paintWarmAll', 'dropArmOpts', 'uncondCardLane', 'wait200SameId', 'missWaitTooShort',
          'seekSkipMissWait', 'laneMaxRaise', 'dropUnsentBack', 'insertAtWrong', 'cuesSkipTimedGate',
          'zipRevStale', 'armEngineTruthyFlip', 'warmPullCardLane', 'packNoAssertRev'
        ];
        return must.every(function (t) {
          return ex.indexOf("'" + t + "'") >= 0 && ex.indexOf('!/' + t) >= 0;
        });
      })()
      && /assertZipMatchesFolder/.test(readRel(root, 'scripts/deploy-pack-zip.cjs'))
      && /priorStart\.call\(null,\s*item,\s*opts\)/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && !/warm\s*\(\s*item\s*,\s*'standby'\s*\)/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js'))
  );
  pass(
    '规范 §4.2-361 加速出声封闭穷举集未锁关键值',
    /加速出声封闭穷举集未锁关键值/.test(std)
      && /const VALUES = \[/.test(readRel(root, 'regression/local/play-speed-exhaust.cjs'))
      && /id: 'armEnginePaint0'/.test(readRel(root, 'regression/local/play-speed-exhaust.cjs'))
      && /id: 'waitSameId3200'/.test(readRel(root, 'regression/local/play-speed-exhaust.cjs'))
      && /id: 'laneMax4'/.test(readRel(root, 'regression/local/play-speed-exhaust.cjs'))
      && /id: 'priorStartOpts'/.test(readRel(root, 'regression/local/play-speed-exhaust.cjs'))
      && /id: 'readyCap4000'/.test(readRel(root, 'regression/local/play-speed-exhaust.cjs'))
      && /id: 'insertAtPlus1'/.test(readRel(root, 'regression/local/play-speed-exhaust.cjs'))
      && /VALUES\.forEach/.test(readRel(root, 'regression/local/play-speed-exhaust.cjs'))
      && /armEngine:\s*0/.test(readRel(root, 'content/js/homeWorkGridItem.js'))
      && /tidNow === wantId \? 3200 : 200/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /var MAX = 4/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
  );
  pass(
    '规范 §4.2-362 被拦同一闸同轮连打须熔断',
    /被拦回路震荡/.test(std)
      && /熔断/.test(std)
      && /第 3 次/.test(std)
      && /禁止摘要/.test(std)
      && /熔断：/.test(readRel(root, 'docs/鲁班锁-质检被拦处理实施方案.md'))
      && /同一对话轮第 3 次红/.test(readRel(root, 'docs/鲁班锁-质检被拦处理实施方案.md'))
      && /禁止摘要/.test(readRel(root, 'docs/鲁班锁-质检被拦处理实施方案.md'))
  );
  pass(
    '规范 §4.2-363 进化闸须反向验证旧合理拦截',
    /进化闸只放宽到当前代码绿/.test(std)
      && /反向验证：/.test(std)
      && /退役条件/.test(std)
      && /反向验证：/.test(readRel(root, 'docs/鲁班锁-质检被拦处理实施方案.md'))
      && /禁止只删 FAIL/.test(readRel(root, 'docs/鲁班锁-质检被拦处理实施方案.md'))
      && /退役条件/.test(readRel(root, 'docs/鲁班锁-质检被拦处理实施方案.md'))
  );
  pass(
    '规范 §4.2-364 发版前先 regression 再 commit',
    /先 commit 再跑 regression:local 污染发版候选/.test(std)
      && /发版前顺序/.test(std)
      && /regression\/run\.cjs local/.test(std)
      && /--only=/.test(std)
      && /regression:local/.test(readRel(root, '.cursor/rules/deploy-after-changes.mdc'))
      && /绿 → commit/.test(readRel(root, '.cursor/rules/deploy-after-changes.mdc'))
  );
  pass(
    '规范 §4.2-365 病毒库跟刀落地走',
    /病毒库攒到发版前才补/.test(std)
      && /每把刀落地/.test(std)
      && /5\.0b \*\*病毒库跟刀走/.test(std)
  );
  pass(
    '规范 §4.2-366 分刀点名上帝类须先拆',
    /上帝类到 --ready 才拆导致分刀回炉/.test(std)
      && /checkGodSplit/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && /checkGodSplit/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /分刀点名上帝类/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
  );
  pass(
    '规范 §4.2-367 发版须本轮摘要',
    /发版只报 SHA 不记本轮闸与刀/.test(std)
      && /本轮摘要：/.test(std)
      && /本轮摘要：/.test(readRel(root, '.cursor/rules/deploy-after-changes.mdc'))
  );
  pass(
    '规范 §4.2-368 论证只写可修就筛掉已有优化',
    /论证只写可修就筛掉已有优化/.test(std)
      && /function checkKeep/.test(readRel(root, 'scripts/lib/tenonrail-plan-keep.cjs'))
      && /覆盖已有优化/.test(readRel(root, 'scripts/lib/tenonrail-plan-keep.cjs'))
      && /效果和实现路径优于/.test(readRel(root, 'scripts/lib/tenonrail-plan-keep.cjs'))
      && /tenonrail-plan-keep/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /lyric-cut-regress/.test(readRel(root, 'regression/run.cjs'))
      && /覆盖已有优化/.test(readRel(root, 'docs/鲁班锁-连点字幕回归维修实施方案.md'))
      && /实现路径优于/.test(readRel(root, 'docs/鲁班锁-连点字幕回归维修实施方案.md'))
      && !/include_lyrics/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js'))
  );
  pass(
    '规范 §4.2-370 查漏十条只在发版前口头勾齐',
    /查漏十条只在发版前口头勾齐/.test(std)
      && /function checkLeakTranslate/.test(readRel(root, 'scripts/lib/tenonrail-plan-leak.cjs'))
      && /查漏补缺译闸/.test(readRel(root, 'scripts/lib/tenonrail-plan-leak.cjs'))
      && /checkLeakTranslate/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /查漏补缺译闸/.test(readRel(root, '.cursor/rules/plan-leak-audit.mdc'))
      && /checkLeakTranslate/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /写方案时译查漏/.test(readRel(root, 'regression/local/plan-leak-audit.cjs'))
  );
  pass(
    '规范 §4.2-372 现网零件打开了却不进刀',
    /现网零件打开了却不进刀/.test(std)
      && /function checkPartGap/.test(readRel(root, 'scripts/lib/tenonrail-plan-part-gap.cjs'))
      && /现网缺口清单/.test(readRel(root, 'scripts/lib/tenonrail-plan-part-gap.cjs'))
      && /checkPartGap/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkPartGap/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /现网缺口清单/.test(readRel(root, 'docs/鲁班锁-点播窗对上正在点的那首维修实施方案.md'))
  );
  pass(
    '规范 §4.2-373 当前曲被全站预取挤掉',
    /当前曲被全站预取挤掉/.test(std)
      && /function holdFly/.test(readRel(root, 'content/js/tenonrailFetchLaneReserve.js'))
      && /function workJson/.test(readRel(root, 'content/js/tenonrailPlayFirstLane.js'))
      && /if \(!ok\) return aheadStage1/.test(readRel(root, 'content/js/tenonrailAheadStage.js'))
      && /holdWantPack/.test(readRel(root, 'content/js/nativePlayerTrack.js'))
      && /holdLivePush/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /play-first-global/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-375 当前曲优先把可见页当预取杀掉',
    /当前曲优先把可见页当预取杀掉/.test(std)
      && /return abortOnePrefetch/.test(readRel(root, 'content/js/tenonrailFetchLaneLeave.js'))
      && /function pick/.test(readRel(root, 'content/js/tenonrailFetchLanePick.js'))
      && /lane-page-fair/.test(readRel(root, 'regression/run.cjs'))
      && !/playPri/.test(readRel(root, 'content/js/tenonrailFetchLaneLeave.js'))
  );
  pass(
    '规范 §4.2-376 连点过期 play 占坑',
    /连点过期 play 占坑/.test(std)
      && /function abortStalePlay/.test(readRel(root, 'content/js/tenonrailFetchLaneStale.js'))
      && /afterPri/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
      && /scope === 'play' && pri >= 2/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
      && /play-stale-lane/.test(readRel(root, 'regression/run.cjs'))
      && !/release\('play'\)/.test(readRel(root, 'content/js/tenonrailFetchLaneStale.js'))
  );
  pass(
    '规范 §4.2-377 改车道不对照说明再乱',
    /改车道不对照说明再乱/.test(std)
      && /先对照/.test(readRel(root, 'docs/鲁班锁-全站车道说明.md'))
      && /不如当前则不改/.test(readRel(root, 'docs/鲁班锁-全站车道说明.md'))
      && /不可因小废大/.test(readRel(root, 'docs/鲁班锁-全站车道说明.md'))
      && /lane-spec-first/.test(readRel(root, '.cursor/rules/lane-spec-first.mdc'))
      && /改车道必先对照/.test(readRel(root, '.cursor/rules/lane-spec-first.mdc'))
  );
  pass(
    '规范 §4.2-379 点播和列表抢同一 4 坑',
    /点播和列表抢同一 4 坑/.test(std)
      && /function run\(url, start\)/.test(readRel(root, 'content/js/tenonrailPlayDirectFetch.js'))
      && /D\.admit/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /D\.run\(url, start\)/.test(readRel(root, 'content/js/tenonrailPlayFirstLane.js'))
      && !/lane\.run\(url, playLanePri\(\), start, 'play'\)/.test(readRel(root, 'content/js/tenonrailPlayFirstLane.js'))
      && /playNow && !bag\.fired/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /tenonrailPlayDirectFetch\.js/.test(readRel(root, 'content/version-lists/js-04-messages.php'))
      && /lane-play-direct/.test(readRel(root, 'regression/run.cjs'))
      && /SdyPlayDirectFetch\.run/.test(readRel(root, 'docs/鲁班锁-全站车道说明.md'))
  );
  pass(
    '规范 §4.2-380 命中后干等 4 秒才 play',
    /命中后干等 4 秒才 play/.test(std)
      && /SdyAheadWant\.afterAlign\(core\)[\s\S]{0,220}plug\.play\(\)/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
      && !/waitUntilNativeTrack\(core, plug, track, token, '', 400\)/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
      && !/return waitUntilNativeTrack\(core, plug, track, token, ''\)\.then/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
      && /SdyMiniPaintNow\.loadMiss/.test(readRel(root, 'content/js/tenonrailAheadWant.js'))
      && /if \(autoplay\) \{\s*this\._wantPlaying = true;/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
      && !/return Promise\.resolve\(plug\.getState \? plug\.getState\(\)/.test(readRel(root, 'content/player-shell/nativePlaylist.js'))
  );
  pass(
    '规范 §4.2-381 miss 路径等曲号对上再 play',
    /miss 路径等引擎曲号对上再 play/.test(std)
      && /return waitP\.then/.test(readRel(root, 'content/player-shell/nativePlaylistTimeout.js'))
      && !/return Promise\.resolve\(true\)/.test(readRel(root, 'content/player-shell/nativePlaylistTimeout.js'))
      && /this\.track = this\.queue\[this\.index\]/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
      && /snapDiscoverRank\(0, false\);\s*loadDiscoverRanks\(\)/.test(readRel(root, 'content/js/discoverRank.js'))
  );
  pass(
    '规范 §4.2-382 迷你条静装占坑，首页第一下重新 prepare',
    /迷你条静装占坑，首页第一下重新 prepare/.test(std)
      && /var idle = !core\._nativePlaying;/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js') + readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && !/idle = !core\._nativePlaying && !playingId/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js') + readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /if \(playingId\) \{/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /opts\._cutWasOn = core\._nativePlaying \? 1 : 0/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /core\._wantPlaying = true[\s\S]{0,3000}trySeekHit/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /SdyLoadCut\.loadCut/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
      && /tenonrailLoadCut\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /opts\._cutWasOn/.test(readRel(root, 'content/js/tenonrailMiniPaintNow.js'))
      && /tenonrailHomeForYouPress\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && /armEngine:\s*1/.test(readRel(root, 'content/js/tenonrailHomeForYouPress.js'))
      && /home-foryou-row/.test(readRel(root, 'content/js/tenonrailHomeForYouPress.js'))
  );
  pass(
    '规范 §4.2-383 点播 settle 三十秒后的 seekHit 不能当第一秒铁证',
    /点播 settle 三十秒后的 seekHit 不能当第一秒铁证/.test(std)
      && /reason: 'want-silent'/.test(readRel(root, 'content/js/tenonrailCutWantWatch.js'))
      && /wantPre/.test(readRel(root, 'content/js/tenonrailCutWantWatch.js'))
      && /sameId/.test(readRel(root, 'content/js/tenonrailCutWantWatch.js'))
      && /tenonrailCutWantWatch\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /js\/tenonrailRecordLoop\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && !/\bprev\(/.test(readRel(root, 'content/js/tenonrailCutWantWatch.js'))
      && /!snap.autoplay/.test(readRel(root, 'content/js/tenonrailCutWantWatch.js'))
      && /currentTime\) > 0.05/.test(readRel(root, 'content/js/tenonrailCutWantWatch.js'))
      && /_loadToken && tid !== id/.test(readRel(root, 'content/js/tenonrailCutWantWatch.js'))
  );
  pass(
    '规范 §4.2-384 第一下 seek 未中立刻第二遍 prepare',
    /第一下 seek 未中立刻第二遍 prepare/.test(std)
      && /SdyCutMissHit\.afterMiss/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && /SdyMissWait\.has/.test(readRel(root, 'content/js/tenonrailCutMissHit.js'))
      && /finishSeekHit/.test(readRel(root, 'content/js/tenonrailCutMissHit.js'))
      && /tenonrailCutMissHit\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && !/SdyMiniPaintNow\.loadMiss/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
  );
  pass(
    '规范 §4.2-385 leftover 进度跳过 want-silent',
    /leftover 进度跳过 want-silent/.test(std)
      && /time-stale/.test(readRel(root, 'content/js/tenonrailCutTimeStale.js'))
      && /tid-mis/.test(readRel(root, 'content/js/tenonrailCutTimeStale.js'))
      && /prevT/.test(readRel(root, 'content/js/tenonrailCutTimeStale.js'))
      && /plugTid/.test(readRel(root, 'content/js/tenonrailCutTimeStale.js'))
      && /cutP/.test(readRel(root, 'content/js/tenonrailCutTimeStale.js'))
      && /tenonrailCutTimeStale\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
  );
  pass(
    '规范 §4.2-386 静装后按下不准 prepare 换表',
    /静装后按下不准 prepare 换表/.test(std)
      && /if \(playingId\) \{/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /item\.playback_url \|\| urlOf/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /function pump\(core\)/.test(readRel(root, 'content/js/tenonrailHomeIdleAhead.js'))
      && /SdyHomeIdleAhead\.pump/.test(readRel(root, 'content/js/tenonrailHomeRecommend.js'))
      && /SdyHomeIdleAhead\.pump/.test(readRel(root, 'content/js/tenonrailHomeWarm.js'))
      && /tenonrailPrefetchArm\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && /tenonrailHomeIdleAhead\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && !/release\('play'\)/.test(readRel(root, 'content/js/tenonrailHomeRecommend.js'))
      && !/plug\.prepare/.test(readRel(root, 'content/js/tenonrailHomeIdleAhead.js'))
  );
  pass(
    '规范 §4.2-387 prepare 不等 STATE_READY 才回 JS',
    /prepare 不等 STATE_READY 才回 JS/.test(std)
      && /if \(pendingPlay\) \{/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /svc\.engine\.play\(\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareNow.java'))
      && /SdyEnginePrepareNow\.fromCall/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java'))
      && /SdyEnginePrepareNow\.dispatch/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java'))
      && /SdyEnginePrepareNow\.run/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java'))
      && /EXTRA_PLAY/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareNow.java'))
      && !/public void prepare\(PluginCall call\) \{[\s\S]{0,800}SdyPluginReady\.await/.test(
        readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java')
      )
      && !/attachWaiter\(cb, trackId, url\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java'))
  );
  pass(
    '规范 §4.2-388 开页失败立刻 playAt 关自选比 keys 开池 n=10',
    /开页 take 失败只 return false 无声/.test(std)
      && /held = false;\s*return player\.playAt\(0, \{ force: true \}\)/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && !/held = false;\s*return false/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && /SdyRandomPickSnap\.takeChanged\(\)/.test(readRel(root, 'content/js/tenonrailRandomPickApply.js'))
      && /openUrl\(cfg\.apiBase, 10\)/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /function takeChanged/.test(readRel(root, 'content/js/tenonrailRandomPickSnap.js'))
      && /js\/tenonrailRandomPickSnap\.js/.test(readRel(root, 'content/version-lists/js-10-random.php'))
  );
  pass(
    '规范 §4.2-391 改码流程模拟器自判',
    /改码流程没有模拟器自判，热更后自动跑旧包/.test(std)
      && /## 7\. 模拟器自判/.test(readRel(root, 'docs/鲁班锁-改码规范.md'))
      && /## 8\. 写方案到金路径/.test(readRel(root, 'docs/鲁班锁-改码规范.md'))
      && /对上解压号再测/.test(readRel(root, 'docs/鲁班锁-改码规范.md'))
      && /function checkFlowDir/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /禁止热更脚本结束后自动跑模拟器/.test(readRel(root, 'docs/鲁班锁-改码规范.md'))
      && /模拟器：/.test(readRel(root, '.cursor/rules/emu-judge.mdc'))
      && /人说「测」/.test(readRel(root, '.cursor/rules/emu-judge.mdc'))
      && /针对当前方案的测试脚本/.test(readRel(root, '.cursor/rules/emu-judge.mdc'))
      && /初始没过/.test(readRel(root, '.cursor/rules/emu-judge.mdc'))
      && /直到成功/.test(readRel(root, '.cursor/rules/emu-judge.mdc'))
      && /针对当前方案的测试脚本/.test(readRel(root, 'docs/鲁班锁-改码规范.md'))
      && /emu-judge/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-392 随机下一首先 paint 且邻未齐不锁 tried',
    /随机下一首等 2 秒，进度停在上一首/.test(std)
      && /if \(idxs\.length > 1 \|\| \(\(core\.queue && core\.queue\.length\) \|\| 0\) <= 1\) core\._prefetchTried = true/.test(readRel(root, 'content/js/tenonrailAheadWant.js'))
      && !/function onNext[\s\S]{0,220}release\('prefetch'\)/.test(readRel(root, 'content/js/tenonrailLyricNextPrefetch.js'))
      && /SdyMiniPaintNow\.paint/.test(readRel(root, 'content/js/tenonrailLoadCut.js'))
      && readRel(root, 'content/js/tenonrailLoadCut.js').indexOf('SdyMiniPaintNow.paint')
        < readRel(root, 'content/js/tenonrailLoadCut.js').indexOf('trySeekHit(core')
  );
  pass(
    '规范 §4.2-393 整包 local 干等不得挡对话',
    /整包 regression:local 干等挡对话/.test(std)
      && /无 `--only=` 的整包 local/.test(readRel(root, '.cursor/rules/deploy-no-block-chat.mdc'))
      && /无 `--only=` 的整包/.test(readRel(root, '.cursor/rules/no-turn-timeout.mdc'))
      && /禁止对话里对无 `--only=` 的整包/.test(readRel(root, '.cursor/rules/deploy-after-changes.mdc'))
  );
  pass(
    '规范 §4.2-399 页签 scrollLeft 且点行居中',
    /左右滑页签飞出视口/.test(std)
      && /tabsEl\.scrollLeft = left/.test(readRel(root, 'content/js/tenonrailMiniTabScroll.js'))
      && /!inView\(host, cur\)/.test(readRel(root, 'content/player-shell/tenonrailPlaylistRowInView.js'))
      && /function onSheetOpen/.test(readRel(root, 'content/player-shell/miniPlaylistWindow.js'))
      && /tenonrailPlaylistRowInView\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /tenonrailPlaylistPickCenter\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /keepType && tabs\.some/.test(readRel(root, 'content/player-shell/miniPlayerBar.js'))
      && /playlist-list-warm/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-400 打开列表当前曲不在本页须切邻窗',
    /打开播放列表当前曲不居中也不高亮/.test(std)
      && /#mini-queue-tabs/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPinGate.js'))
      && /hostBusy/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPinGate.js'))
      && /加载中/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPinGate.js'))
      && /SdyPlaylistOpenPinGate/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPin.js'))
      && /tenonrailPlaylistOpenPinGate\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /tenonrailPlaylistOpenPin\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /playlist-list-warm/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-405 切邻窗须 persist busy/pin/no-act',
    /切体裁无高亮窗内无 playlist.window/.test(std)
      && /acceptPin\('busy'/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPinProbe.js'))
      && /acceptPin\('pin'/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPinProbe.js'))
      && /acceptPin\('no-act'/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPinProbe.js'))
      && /tenonrailPlaylistOpenPinProbe\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /playlist-list-warm/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-408 点作品封面须缓存且下载中不清空',
    /点作品封面每次现拉，空图清掉 ImageView/.test(std)
      && /SdyCoverCache/.test(readRel(root, 'docs/鲁班锁-点作品封面秒出实施方案.md'))
      && /cover-instant/.test(readRel(root, 'regression/run.cjs'))
      && /downloadCover/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java'))
  );
  pass(
    '规范 §4.2-407 模拟器 FAIL 须 accept emu.daily 并 flush',
    /模拟器 FAIL 只写本机 JSON 不进崩溃日志/.test(std)
      && /TenonRailCrashLog\.accept/.test(readRel(root, 'scripts/tenonrail-emu-daily.cjs'))
      && /emu\.daily\./.test(readRel(root, 'scripts/tenonrail-emu-daily.cjs'))
      && /TenonRailCrashLog\.flush/.test(readRel(root, 'scripts/tenonrail-emu-daily.cjs'))
      && /emu-judge/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-406 开层顶底不强制居中且推荐 kick',
    /打开列表当前曲在顶仍离中线/.test(std)
      && /maxSt/.test(readRel(root, 'content/player-shell/tenonrailPlaylistEdgeScroll.js'))
      && /edge/.test(readRel(root, 'content/player-shell/tenonrailPlaylistEdgeScroll.js'))
      && /_tenonrailPad/.test(readRel(root, 'content/player-shell/tenonrailPlaylistEdgeScroll.js'))
      && /paddingTop/.test(readRel(root, 'content/player-shell/tenonrailPlaylistEdgeScroll.js'))
      && /reason: 'kick'/.test(readRel(root, 'content/js/tenonrailHomeRecommendKick.js'))
      && /loadOn:/.test(readRel(root, 'content/js/tenonrailHomeRecommendKick.js'))
      && /tenonrailPlaylistPadCenter\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /tenonrailHomeRecommendKick\.js/.test(readRel(root, 'content/version-lists/js-09-home.php'))
      && /playlist-list-warm/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-409 nativePlayer 帮手不进刀 G 表',
    /nativePlayer 帮手文件没进 ATTACH 表发版红/.test(std)
      && /tenonrailNativeSheetOpen\.js/.test(readRel(root, 'content/version-lists/js-02-native-player.php'))
      && /tenonrailPlaylistEdgeScroll\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /TenonRailNativeSheetOpen/.test(readRel(root, 'content/js/tenonrailNativeSheetOpen.js'))
  );
  pass(
    '规范 §4.2-412 方案闸绿就当可以开工',
    /方案 --check 绿就当可以开工/.test(std)
      && /function checkKickoffLeak/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /开工前查漏/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /checkKickoffLeak/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkKickoffLeak/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /不是开工前那一轮/.test(readRel(root, '.cursor/rules/plan-leak-audit.mdc'))
      && /开工前查漏/.test(readRel(root, 'docs/鲁班锁-当前页直通与空闲预取实施方案.md'))
  );
  pass(
    '规范 §4.2-415 开工前须扫新符号与计数生命周期',
    /开工前五类不扫状态机/.test(std)
      && /新符号合同/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /计数生命周期/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /同名 run 形参/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /新符号合同/.test(readRel(root, 'docs/鲁班锁-当前页直通与空闲预取实施方案.md'))
  );
  pass(
    '规范 §4.2-416 人审方案要变更日志与禁止项清单',
    /人审方案无变更日志/.test(std)
      && /function checkReview/.test(readRel(root, 'scripts/lib/tenonrail-plan-review.cjs'))
      && /checkReview/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /变更日志/.test(readRel(root, 'docs/鲁班锁-当前页直通与空闲预取实施方案.md'))
      && /禁止项清单/.test(readRel(root, 'docs/鲁班锁-当前页直通与空闲预取实施方案.md'))
      && /落地/.test(readRel(root, 'docs/鲁班锁-当前页直通与空闲预取实施方案.md'))
  );
  pass(
    '规范 §4.2-418 写方案读分域索引且开工前须写未覆盖',
    /§4\.2 只增不减导致写方案读不完全表/.test(std)
      && /4\.2\.0 写方案怎么读本表/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /未覆盖：/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /needsUncover/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /§4\.2-418/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /P0\/P1\/P2/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /退役条件/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
  );
  pass(
    '规范 §4.2-419 分域读法并集且与 §6 不交叉',
    /全局\/本域重叠未写并集/.test(std)
      && /全局块与本域块取并集/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /重叠号只读一次/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /提议归档/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /人点头才移/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /只管读法/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /§4\.2-419/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /05k 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-420 归档提议判定与 §4.3 读法口径',
    /归档「已承担」无判定/.test(std)
      && /提议归档的判定标准/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /规则」列末已有「退役：」/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /Agent 不得自写退役/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /闸不核对读没读本域块/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /§4\.2-420/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /05l 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-422 能走到的函数先推演，探针只留给走完仍不能从分支得到',
    /能走到的函数没推演完就写成不明/.test(std)
      && /函数推演/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /对的走法/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /推演到头仍不能从分支得到/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /function checkDeduceFirst/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /已打开的调用方/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /function needsProbeCaller/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /05q 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-422/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /推演到头/.test(readRel(root, '.cursor/rules/no-guess-without-probe.mdc'))
      && /推演到头/.test(readRel(root, '.cursor/rules/crash-log-first.mdc'))
  );
  pass(
    '规范 §4.2-423 规范规则至盖住文首，方案追溯不读这一行',
    (function () {
      var rule = (std.match(/规范规则至：(\d{4}-\d{2}-\d{2}[a-z]*)/) || [])[1] || '';
      var best = '';
      var re = /\*\*(\d{4}-\d{2}-\d{2})([a-z]+)? 起/g;
      var m;
      var newer;
      var v;
      var da;
      var db;
      while ((m = re.exec(std))) {
        v = m[1] + (m[2] || '');
        da = v.slice(0, 10);
        db = best.slice(0, 10);
        newer = !best || da > db || (da === db && (v.slice(10) || '') > (best.slice(10) || ''));
        if (newer) best = v;
      }
      da = rule.slice(0, 10);
      db = best.slice(0, 10);
      return !!(rule && best
        && (da > db || (da === db && (rule.slice(10) || '') >= (best.slice(10) || '')))
        && /方案追溯只读各方案文首/.test(std)
        && /function planDocVer/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
        && /--self-test/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
        && /§4\.2-423/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
        && /05r 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs')));
    })()
  );
  pass(
    '规范 §4.2-637 分段差值与调用点同锁',
    /相邻两次打点之差/.test(std)
      && /lastMark = now/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyBootClock.java'))
      && /Log\.d\("SdyBg"/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyBg.java'))
      && /openLivingRoom 首行调 invalidateSnapshot/.test(readRel(root, 'regression/local/native-boot-threads.cjs'))
      && /§4\.2-637/.test(std)
  );
  pass(
    '规范 §4.2-636 已开刀后自述节跟上文首与笔号',
    /翻面只改文首/.test(std)
      && /function checkOpenedLedger/.test(readRel(root, 'scripts/lib/tenonrail-plan-open-state.cjs'))
      && /§4\.2-636/.test(std)
  );
  pass(
    '规范 §4.2-435 动态主文件只转调',
    /动态主文件仍装发布和卡片/.test(std)
      && /function onPublishHashInput/.test(readRel(root, 'content/js/tenonrailMomentsPublishUi.js'))
      && /function renderMoment/.test(readRel(root, 'content/js/tenonrailMomentsFeed.js'))
      && !/function renderMoment/.test(readRel(root, 'content/js/momentsModule.js'))
      && !/function initPublishSection/.test(readRel(root, 'content/js/momentsModule.js'))
      && /'js\/tenonrailMomentsFeed\.js'/.test(readRel(root, 'content/version-lists/js-05-moments.php'))
      && /'js\/tenonrailMomentsPublishUi\.js'/.test(readRel(root, 'content/version-lists/js-05-moments.php'))
  );
  pass(
    '规范 §4.2-454 星空生命周期的 super 写在类里',
    /星空装配方法里的 super 不能单独成文件/.test(std)
      && /class StarfieldLifecycle extends/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfield/mixins/lifecycle.js'))
      && /await super\.activate\(manager, context\)/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfield/mixins/lifecycle.js'))
      && !/async function activate/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfield/mixins/lifecycle.js'))
  );
  pass(
    '规范 §4.2-453 用户名单挂回崩溃日志入口',
    /用户名单函数没挂回崩溃日志入口/.test(std)
      && /tenonrail_crash_log_app_users\.php/.test(readRel(root, 'includes/tenonrail_crash_log.php'))
      && /idx_user_id/.test(readRel(root, 'includes/crash-log/crash-log-schema.php'))
      && /function sdy_crash_log_shell_display/.test(readRel(root, 'includes/crash-log/crash-log-version.php'))
  );
  pass(
    '规范 §4.2-452 歌词包仍一次 cuesFromTrack',
    /拆开后的歌词仍要一次 cuesFromTrack/.test(std)
      && /SdyLyricsCues\.cuesFromTrack\(track, 20\)/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && /function productBody/.test(readRel(root, 'scripts/lib/tenonrail-plan-chain.cjs'))
  );
  pass(
    '规范 §4.2-451 歌词面板只装配',
    /歌词面板仍把渲染、拼音和云拆分写在一个 create 里/.test(std)
      && /global\.SdyLyricsPanel = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/lyricsPanel.js'), 'content/player-shell/lyricsPanel.js'), 'utf8'))
      && /SdyLyricsScroll\.create/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/lyricsPanel.js'), 'content/player-shell/lyricsPanel.js'), 'utf8'))
      && /function setTrack/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && /function cuesFromTrack/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-cues.js'))
      && /var splitMem/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-split.js'))
      && readRel(root, 'content/version-lists/js-08-player-shell.php').indexOf("'player-shell/lyrics-panel/lyrics-pure.js'")
        < readRel(root, 'content/version-lists/js-08-player-shell.php').indexOf("'player-shell/lyricsPanel.js'")
  );
  pass(
    '规范 §4.2-450 视频全屏页只装配',
    /首页视频全屏页仍把播放、滑动和关闭写在一个闭包里/.test(std)
      && /global\.SdyVideoPager = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailVideoPager.js'), 'content/js/tenonrailVideoPager.js'), 'utf8'))
      && /function slideThen/.test(readRel(root, 'content/js/video-pager/video-pager-slide.js'))
      && /function openPager/.test(readRel(root, 'content/js/video-pager/video-pager-nav.js'))
      && readRel(root, 'content/version-lists/js-09-home.php').indexOf("'js/video-pager/video-pager-core.js'")
        < readRel(root, 'content/version-lists/js-09-home.php').indexOf("'js/tenonrailVideoPager.js'")
  );
  pass(
    '规范 §4.2-449 星空背景只装配',
    /星空背景仍把流星、炫光和音效写在一个类体里/.test(std)
      && /class StarfieldBackgroundPlugin extends PluginBase/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/divineModeEarlyInit/plugins/background/starfieldBackgroundPlugin.js'), 'content/js/divineModeEarlyInit/plugins/background/starfieldBackgroundPlugin.js'), 'utf8'))
      && /function createSingleMeteor/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfield/mixins/meteor.js'))
      && /cssRotateAngle = angleDeg - 90/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfield/mixins/meteor.js'))
      && /SdyStarfieldGlow\.createGlowEffect/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfield/mixins/glow.js'))
      && /usesNativeEngine\(\)/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfield/mixins/audio.js'))
  );
  pass(
    '规范 §4.2-448 全屏播放页只装配',
    /全屏播放页仍把开页、跟读和学习写在一个 create 里/.test(std)
      && /global\.SdyFullPlayerView = \{ create: create \}/.test(require('../lib/full-player-src.cjs').bundle())
      && /function open\(\)/.test(readRel(root, 'content/player-shell/full/full-player-open-close.js'))
      && /function enterFollowReadMode/.test(readRel(root, 'content/player-shell/full/full-player-follow.js'))
      && readRel(root, 'content/version-lists/js-08-player-shell.php').indexOf("'player-shell/full/full-player-viewport.js'")
        < readRel(root, 'content/version-lists/js-08-player-shell.php').indexOf("'player-shell/fullPlayerView.js'")
  );
  pass(
    '规范 §4.2-447 消息详情只装配',
    /消息详情仍把加载、发送和视口写在一个文件里/.test(std)
      && /global\.MessageDetailModule = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/messageDetailModule.js'), 'content/js/messageDetailModule.js'), 'utf8'))
      && /function loadMessages\(/.test(readRel(root, 'content/js/message-detail/message-load.js'))
      && /SdyMessageBlockShell/.test(readRel(root, 'content/js/message-detail/message-block.js'))
      && /window\.SdyMessageBlock\.initBlockFeature/.test(readRel(root, 'content/js/message-detail/message-block.js'))
      && readRel(root, 'content/version-lists/js-04-messages.php').indexOf("'js/message-detail/message-utils.js'")
        < readRel(root, 'content/version-lists/js-04-messages.php').indexOf("'js/messageDetailModule.js'")
  );
  pass(
    '规范 §4.2-446 首页模板只装配',
    /首页模板仍把面板和浮层写在入口里/.test(std)
      && /tenonrail_session_start\(/.test(fs.readFileSync(path.join(baseFor(root, 'content/index.php'), 'content/index.php'), 'utf8'))
      && /partials\/head-boot\.php/.test(fs.readFileSync(path.join(baseFor(root, 'content/index.php'), 'content/index.php'), 'utf8'))
      && /__tenonrailSplashSkipShow/.test(readRel(root, 'content/partials/head-boot.php'))
      && /id="panel-player"/.test(readRel(root, 'content/partials/panel-player.php'))
      && /social\.php/.test(readRel(root, 'content/partials/profile-overlays/_index.php'))
      && /tenonrail-entry-np/.test(readRel(root, 'content/partials/tail-scripts.php'))
  );
  pass(
    '规范 §4.2-445 首页壳只装配',
    /首页壳仍把推荐、目录和横条写在一个函数里/.test(std)
      && /global\.SdyHomeShell = \{/.test(readRel(root, 'content/js/homeShell.js'))
      && /function lazyLoadPage\(/.test(readRel(root, 'content/js/home/home-dirs.js'))
      && !/function lazyLoadPage\(/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/homeShell.js'), 'content/js/homeShell.js'), 'utf8'))
      && /SdyHomeTabs\.goToPage/.test(readRel(root, 'content/js/homeShell.js'))
      /* 2026-11-29 策略翻向（同 §4.2-333）：homeShell 已提到 js-01 首包（放弃懒加载），
         不再钉它在 js-09 的相对顺序；只要 home-grid 在册即认新形态。 */
      && readRel(root, 'content/version-lists/js-09-home.php').indexOf("'js/home/home-grid.js'") >= 0
  );
  pass(
    '首页零件门：目录经 home.catalog，写点仍在原件',
    /global\.SdyHomeDoor = \{/.test(readRel(root, 'content/js/home/home-grid.js'))
      && /function homePart\(name\)/.test(readRel(root, 'content/js/home/home-grid.js'))
      && /global\.SdyHomeCatalog = \{/.test(readRel(root, 'content/js/home/home-catalog.js'))
      && /register\('home\.catalog'/.test(readRel(root, 'content/js/home/home-catalog.js'))
      && /part\('home\.catalog'\)/.test(readRel(root, 'content/js/home/home-dirs.js'))
  );
  pass(
    '首页推荐门：目录幻灯分页改经门牌，写点仍在原件',
    /global\.SdyHomeDirs = \{/.test(readRel(root, 'content/js/home/home-dirs.js'))
      && /register\('home\.dirs'/.test(readRel(root, 'content/js/home/home-dirs.js'))
      && /part\('home\.dirs'\)/.test(readRel(root, 'content/js/home/home-recommend.js'))
      && /global\.SdyHomeSlideshow = \{/.test(readRel(root, 'content/js/home/home-slideshow.js'))
      && /part\('home\.slideshow'\)/.test(readRel(root, 'content/js/home/home-recommend.js'))
      && /global\.SdyHomeTabs = \{/.test(readRel(root, 'content/js/home/home-tabs.js'))
      && /part\('home\.tabs'\)/.test(readRel(root, 'content/js/home/home-recommend.js'))
      && /global\.SdyHomeRecommendShell = \{/.test(readRel(root, 'content/js/home/home-recommend.js'))
  );
  pass(
    '雾色门：铺色改经 web.cover，写点仍在原件',
    /window\.SdyCoverColorExtractor = CoverColorExtractor/.test(readRel(root, 'content/player-shell/mode/coverColorExtractor.js'))
      && /register\('web\.cover'/.test(readRel(root, 'content/player-shell/mode/coverColorExtractor.js'))
      && /part\('web\.cover'\)/.test(readRel(root, 'content/js/tenonrailFogHex.js'))
      && /global\.SdyFogHex = \{ hold: hold, paint: paint, note: note \}/.test(readRel(root, 'content/js/tenonrailFogHex.js'))
      && /SdyFogHex\.note\(/.test(readRel(root, 'content/player-shell/mode/coverColorExtractor.js'))
  );
  pass(
    '预取门：对齐后改经 rand.ahead，写点仍在原件',
    /global\.SdyAheadBuffer = \{/.test(readRel(root, 'content/js/tenonrailAheadBuffer.js'))
      && /register\('rand\.ahead'/.test(readRel(root, 'content/js/tenonrailAheadBuffer.js'))
      && /part\('rand\.ahead'\)/.test(readRel(root, 'content/js/tenonrailAheadWant.js'))
      && /global\.SdyAheadWant = \{/.test(readRel(root, 'content/js/tenonrailAheadWant.js'))
      && /SdyAheadWant\.collectIdxs/.test(readRel(root, 'content/js/tenonrailAheadBuffer.js'))
  );
  pass(
    '动态详情门：打开改经 moments.detail，写点仍在原件',
    /window\.initMomentDetailPage = initMomentDetailPage/.test(readRel(root, 'content/js/momentDetailModule.js'))
      && /register\('moments\.detail'/.test(readRel(root, 'content/js/momentDetailModule.js'))
      && /part\('moments\.detail'\)/.test(readRel(root, 'content/js/tenonrailSocialNav.js'))
      && /function switchToPersonalHomePage\(uid\)/.test(readRel(root, 'content/js/tenonrailSocialNav.js'))
      && /window\.switchToPersonalHomePage/.test(readRel(root, 'content/js/momentDetailModule.js'))
  );
  pass(
    '揭页门：开页时刻改经 web.openAt，写点仍在原件',
    /global\.__tenonrailOpenQueueAt = openAt/.test(readRel(root, 'content/player-shell/tenonrailPlayerOpenClose.js'))
      && /register\('web\.openAt'/.test(readRel(root, 'content/player-shell/tenonrailPlayerOpenClose.js'))
      && /part\('web\.openAt'\)/.test(readRel(root, 'content/js/tenonrailOpenSheetDefer.js'))
      && /global\.SdyOpenSheetDefer = \{ revealThenOpen: revealThenOpen \}/.test(readRel(root, 'content/js/tenonrailOpenSheetDefer.js'))
      && /SdyOpenSheetDefer\.revealThenOpen/.test(readRel(root, 'content/player-shell/tenonrailPlayerOpenClose.js'))
  );
  pass(
    '清单门：装载改经 web.playlist，写点仍在原件',
    /global\.SdyMiniPlaylistLoad = \{/.test(readRel(root, 'content/player-shell/miniPlaylistLoad.js'))
      && /register\('web\.playlist'/.test(readRel(root, 'content/player-shell/miniPlaylistLoad.js'))
      && /part\('web\.playlist'\)/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
      && /global\.SdyCatalogIndex = \{/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
      && /SdyCatalogIndex\.aroundFromLocal/.test(readRel(root, 'content/player-shell/miniPlaylistLoad.js'))
  );
  pass(
    '切曲未中门：等待改经 web.missHit，写点仍在原件',
    /global\.SdyCutMissHit = \{ waitHit: waitHit, afterMiss: afterMiss \}/.test(readRel(root, 'content/js/tenonrailCutMissHit.js'))
      && /register\('web\.missHit'/.test(readRel(root, 'content/js/tenonrailCutMissHit.js'))
      && /part\('web\.missHit'\)/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && /global\.SdyMissWait = \{/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && /SdyMissWait\.has/.test(readRel(root, 'content/js/tenonrailCutMissHit.js'))
  );
  pass(
    '动态发布门：键盘顶起改经 moments.composer，写点仍在原件',
    /window\.__tenonrailLayoutMomentComposer = layoutMaxComposer/.test(readRel(root, 'content/js/tenonrailMomentsPublishUi.js'))
      && /register\('moments\.composer'/.test(readRel(root, 'content/js/tenonrailMomentsPublishUi.js'))
      && /part\('moments\.composer'\)/.test(readRel(root, 'content/js/tenonrailStatusBar.js'))
      && /global\.SdyStatusBar = \{/.test(readRel(root, 'content/js/tenonrailStatusBar.js'))
      && /SdyStatusBar\.imePx/.test(readRel(root, 'content/js/tenonrailMomentsPublishUi.js'))
  );
  pass(
    '模式表门：状态栏改经 web.registry，写点仍在原件',
    /global\.SdyPlayerModeRegistry = \{/.test(readRel(root, 'content/player-shell/mode/playerModeRegistry.js'))
      && /register\('web\.registry'/.test(readRel(root, 'content/player-shell/mode/playerModeRegistry.js'))
      && /part\('web\.registry'\)/.test(readRel(root, 'content/js/tenonrailStatusBar.js'))
      && /global\.SdyStatusBar = \{/.test(readRel(root, 'content/js/tenonrailStatusBar.js'))
      && /SdyStatusBar\.sync\(/.test(readRel(root, 'content/player-shell/mode/playerModeRegistry.js'))
  );
  pass(
    '壳状态栏门：收起发布框改经 shell.statusBar，写点仍在原件',
    /global\.SdyShellDoor = \{ part: shellPart, register: shellPartRegister \}/.test(readRel(root, 'content/js/tenonrailCycleTable.js'))
      && /global\.SdyOverlayStack = \{/.test(readRel(root, 'content/js/overlayStack.js'))
      && /register\('shell\.statusBar'/.test(readRel(root, 'content/js/tenonrailStatusBar.js'))
      && /global\.SdyStatusBar = \{/.test(readRel(root, 'content/js/tenonrailStatusBar.js'))
      && /part\('shell\.statusBar'\)/.test(readRel(root, 'content/js/momentsPublish.js'))
  );
  pass(
    '浮层栈门：关曲库改经 shell.overlay，写点仍在原件',
    /global\.SdyOverlayStack = \{/.test(readRel(root, 'content/js/overlayStack.js'))
      && /register\('shell\.overlay'/.test(readRel(root, 'content/js/overlayStack.js'))
      && /part\('shell\.overlay'\)/.test(readRel(root, 'content/js/content-app.js'))
      && /window\.SdyContentApp = \{/.test(readRel(root, 'content/js/content-app.js'))
      && /global\.SdyContentApp/.test(readRel(root, 'content/js/overlayStack.js'))
  );
  pass(
    '曲库门：装配改经 library.main，写点仍在原件',
    /global\.SdyLibraryDoor = \{ part: libraryPart, register: libraryPartRegister \}/.test(readRel(root, 'content/js/tenonrailCatalogWorksScroll.js'))
      && /global\.SdyCatalogWorksScroll = \{/.test(readRel(root, 'content/js/tenonrailCatalogWorksScroll.js'))
      && /global\.TenonRailLibrary = \{/.test(readRel(root, 'content/js/tenonrailLibrary.js'))
      && /register\('library\.main'/.test(readRel(root, 'content/js/tenonrailLibrary.js'))
      && /part\('library\.main'\)/.test(readRel(root, 'content/js/content-app.js'))
      && /global\.SdyContentApp/.test(readRel(root, 'content/js/tenonrailLibrary.js'))
  );
  pass(
    '预取臂门：取址改经 prefetch.arm，写点仍在原件',
    /global\.SdyPrefetchDoor = \{ part: armPart, register: armPartRegister \}/.test(readRel(root, 'content/js/tenonrailFillTrackLyrics.js'))
      && /global\.SdyFillTrackLyrics = \{/.test(readRel(root, 'content/js/tenonrailFillTrackLyrics.js'))
      && /global\.SdyPrefetchArm = \{/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /register\('prefetch\.arm'/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /part\('prefetch\.arm'\)/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /TenonRailAudioAccess/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
  );
  pass(
    '键盘顶起门：读高度改经 shell.statusBar，顶起函数仍直调',
    /part\('shell\.statusBar'\)/.test(readRel(root, 'content/js/message-detail/message-composer.js'))
      && /part\('shell\.statusBar'\)/.test(readRel(root, 'content/js/tenonrailWorkCommentLift.js'))
      && /window\.__tenonrailApplyComposerLift = function/.test(readRel(root, 'content/js/message-detail/message-composer.js'))
      && /global\.__tenonrailApplyComposerLift = function/.test(readRel(root, 'content/js/tenonrailWorkCommentLift.js'))
      && /__tenonrailApplyComposerLift\('ime'\)/.test(readRel(root, 'content/js/tenonrailStatusBar.js'))
      && /register\('shell\.statusBar'/.test(readRel(root, 'content/js/tenonrailStatusBar.js'))
  );
  pass(
    '听单门：目录加听单改经 library.main，写点仍在原件',
    /part\('library\.main'\)/.test(readRel(root, 'content/js/home/home-catalog.js'))
      && /global\.SdyHomeCatalog = \{/.test(readRel(root, 'content/js/home/home-catalog.js'))
      && /global\.TenonRailLibrary = \{/.test(readRel(root, 'content/js/tenonrailLibrary.js'))
      && /register\('library\.main'/.test(readRel(root, 'content/js/tenonrailLibrary.js'))
      && /showAddSheet/.test(readRel(root, 'content/js/home/home-catalog.js'))
  );
  pass(
    '搜索浮层门：关搜索改经 shell.overlay，写点仍在原件',
    /part\('shell\.overlay'\)/.test(readRel(root, 'content/js/tenonrailContentOverlay.js'))
      && /global\.SdyContentOverlay = \{/.test(readRel(root, 'content/js/tenonrailContentOverlay.js'))
      && /global\.SdyOverlayStack = \{/.test(readRel(root, 'content/js/overlayStack.js'))
      && /register\('shell\.overlay'/.test(readRel(root, 'content/js/overlayStack.js'))
      && /leaveSearchPage/.test(readRel(root, 'content/js/tenonrailContentOverlay.js'))
      && /global\.SdyContentApp/.test(readRel(root, 'content/js/overlayStack.js'))
  );
  pass(
    '个人中心浮层门：播放历史和收藏改经 shell.overlay，写点仍在原件',
    /part\('shell\.overlay'\)/.test(readRel(root, 'content/js/profileOverlay.js'))
      && /function stack\(\)/.test(readRel(root, 'content/js/profileOverlay.js'))
      && /install: prev\.install, create: create/.test(readRel(root, 'content/js/profileOverlay.js'))
      && /global\.SdyOverlayStack = \{/.test(readRel(root, 'content/js/overlayStack.js'))
      && /register\('shell\.overlay'/.test(readRel(root, 'content/js/overlayStack.js'))
      && /st\.push\(STACK_KEY, finishClose\)/.test(readRel(root, 'content/js/profileOverlay.js'))
  );
  pass(
    '个人中心零件门：弹层改经 shell.overlay，写点仍在原件',
    /function overlayPart\(\)/.test(readRel(root, 'content/js/tenonrailProfileOverlay.js'))
      && /part\('shell\.overlay'\)/.test(readRel(root, 'content/js/tenonrailProfileOverlay.js'))
      && /global\.SdyProfileOverlay = \{ install: install \}/.test(readRel(root, 'content/js/tenonrailProfileOverlay.js'))
      && /function bindStackOverlay\(/.test(readRel(root, 'content/js/tenonrailProfileOverlay.js'))
      && /register\('shell\.overlay'/.test(readRel(root, 'content/js/overlayStack.js'))
      && !/SdyOverlayStack/.test(readRel(root, 'content/js/tenonrailProfileOverlay.js'))
  );
  pass(
    '跟读装配门：全屏页改经 web.follow，写点仍在原件',
    /part\('web\.follow'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.follow'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-follow.js'), 'content/player-shell/full/full-player-follow.js'), 'utf8'))
      && /global\.SdyFullPlayerFollow = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-follow.js'), 'content/player-shell/full/full-player-follow.js'), 'utf8'))
      && /function enterFollowReadMode/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-follow.js'), 'content/player-shell/full/full-player-follow.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerFollow/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    '主播放装配门：全屏页改经 web.mainPlay，写点仍在原件',
    /part\('web\.mainPlay'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.mainPlay'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-main-play.js'), 'content/player-shell/full/full-player-main-play.js'), 'utf8'))
      && /global\.SdyFullPlayerMainPlay = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-main-play.js'), 'content/player-shell/full/full-player-main-play.js'), 'utf8'))
      && /function paintMainPlayBtn/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-main-play.js'), 'content/player-shell/full/full-player-main-play.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerMainPlay/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    '开页装配门：全屏页改经 web.playerInit，写点仍在原件',
    /part\('web\.playerInit'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.playerInit'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-init.js'), 'content/player-shell/full/full-player-init.js'), 'utf8'))
      && /global\.SdyFullPlayerInit = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-init.js'), 'content/player-shell/full/full-player-init.js'), 'utf8'))
      && /function init\(\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-init.js'), 'content/player-shell/full/full-player-init.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerInit/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    '视口装配门：全屏页改经 web.viewport，写点仍在原件',
    /part\('web\.viewport'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.viewport'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-viewport.js'), 'content/player-shell/full/full-player-viewport.js'), 'utf8'))
      && /global\.SdyFullPlayerViewport = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-viewport.js'), 'content/player-shell/full/full-player-viewport.js'), 'utf8'))
      && /function isLandscapeViewport/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-viewport.js'), 'content/player-shell/full/full-player-viewport.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerViewport/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    '同步装配门：全屏页改经 web.sync，写点仍在原件',
    /part\('web\.sync'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.sync'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-sync.js'), 'content/player-shell/full/full-player-sync.js'), 'utf8'))
      && /global\.SdyFullPlayerSync = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-sync.js'), 'content/player-shell/full/full-player-sync.js'), 'utf8'))
      && /function syncCover/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-sync.js'), 'content/player-shell/full/full-player-sync.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerSync/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    '分享装配门：全屏页改经 web.share，写点仍在原件',
    /part\('web\.share'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.share'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-share.js'), 'content/player-shell/full/full-player-share.js'), 'utf8'))
      && /global\.SdyFullPlayerShare = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-share.js'), 'content/player-shell/full/full-player-share.js'), 'utf8'))
      && /function openShare/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-share.js'), 'content/player-shell/full/full-player-share.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerShare/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    'UI 装配门：全屏页改经 web.fullUi，写点仍在原件',
    /part\('web\.fullUi'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.fullUi'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-ui.js'), 'content/player-shell/full/full-player-ui.js'), 'utf8'))
      && /global\.SdyFullPlayerUI = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-ui.js'), 'content/player-shell/full/full-player-ui.js'), 'utf8'))
      && /function syncUiCtx/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-ui.js'), 'content/player-shell/full/full-player-ui.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerUI/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    'UI 装配门必改字面在位',
    readRel(root, 'content/player-shell/fullPlayerView.js').indexOf("part('web.fullUi')") >= 0
      && readRel(root, 'content/player-shell/full/full-player-ui.js').indexOf("register('web.fullUi', global.SdyFullPlayerUI)") >= 0
  );
  pass(
    'OpenClose 装配门：全屏页改经 web.fullOpenClose，写点仍在原件',
    /part\('web\.fullOpenClose'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.fullOpenClose'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-open-close.js'), 'content/player-shell/full/full-player-open-close.js'), 'utf8'))
      && /global\.SdyFullPlayerOpenClose = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-open-close.js'), 'content/player-shell/full/full-player-open-close.js'), 'utf8'))
      && /function overlayStack/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-open-close.js'), 'content/player-shell/full/full-player-open-close.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerOpenClose/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    'OpenClose 装配门必改字面在位',
    readRel(root, 'content/player-shell/fullPlayerView.js').indexOf("part('web.fullOpenClose')") >= 0
      && readRel(root, 'content/player-shell/full/full-player-open-close.js').indexOf("register('web.fullOpenClose', global.SdyFullPlayerOpenClose)") >= 0
  );
  pass(
    'Bind 装配门：全屏页改经 web.bind，写点仍在原件',
    /part\('web\.bind'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.bind'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-bind.js'), 'content/player-shell/full/full-player-bind.js'), 'utf8'))
      && /global\.SdyFullPlayerBind = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-bind.js'), 'content/player-shell/full/full-player-bind.js'), 'utf8'))
      && /function bindCtx/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-bind.js'), 'content/player-shell/full/full-player-bind.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerBind/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    'Bind 装配门必改字面在位',
    readRel(root, 'content/player-shell/fullPlayerView.js').indexOf("part('web.bind')") >= 0
      && readRel(root, 'content/player-shell/full/full-player-bind.js').indexOf("register('web.bind', global.SdyFullPlayerBind)") >= 0
  );
  pass(
    'Comments 装配门：全屏页改经 web.comments，写点仍在原件',
    /part\('web\.comments'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.comments'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-comments.js'), 'content/player-shell/full/full-player-comments.js'), 'utf8'))
      && /global\.SdyFullPlayerComments = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-comments.js'), 'content/player-shell/full/full-player-comments.js'), 'utf8'))
      && /function commentCtx/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-comments.js'), 'content/player-shell/full/full-player-comments.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerComments/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    'Comments 装配门必改字面在位',
    readRel(root, 'content/player-shell/fullPlayerView.js').indexOf("part('web.comments')") >= 0
      && readRel(root, 'content/player-shell/full/full-player-comments.js').indexOf("register('web.comments', global.SdyFullPlayerComments)") >= 0
  );
  pass(
    'Study 装配门：全屏页改经 web.study，写点仍在原件',
    /part\('web\.study'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.study'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-study.js'), 'content/player-shell/full/full-player-study.js'), 'utf8'))
      && /global\.SdyFullPlayerStudy = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-study.js'), 'content/player-shell/full/full-player-study.js'), 'utf8'))
      && /function studyGateCtx/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-study.js'), 'content/player-shell/full/full-player-study.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerStudy\b/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    'Study 装配门必改字面在位',
    readRel(root, 'content/player-shell/fullPlayerView.js').indexOf("part('web.study')") >= 0
      && readRel(root, 'content/player-shell/full/full-player-study.js').indexOf("register('web.study', global.SdyFullPlayerStudy)") >= 0
  );
  pass(
    'Playlist 装配门：全屏页改经 web.fullPlaylist，写点仍在原件',
    /part\('web\.fullPlaylist'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.fullPlaylist'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-playlist.js'), 'content/player-shell/full/full-player-playlist.js'), 'utf8'))
      && /global\.SdyFullPlayerPlaylist = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-playlist.js'), 'content/player-shell/full/full-player-playlist.js'), 'utf8'))
      && /function playlistSheetCtx/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-playlist.js'), 'content/player-shell/full/full-player-playlist.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerPlaylist/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    'Playlist 装配门必改字面在位',
    readRel(root, 'content/player-shell/fullPlayerView.js').indexOf("part('web.fullPlaylist')") >= 0
      && readRel(root, 'content/player-shell/full/full-player-playlist.js').indexOf("register('web.fullPlaylist', global.SdyFullPlayerPlaylist)") >= 0
  );
  pass(
    'Search 装配门：全屏页改经 web.search，写点仍在原件',
    /part\('web\.search'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.search'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-search.js'), 'content/player-shell/full/full-player-search.js'), 'utf8'))
      && /global\.SdyFullPlayerSearch = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-search.js'), 'content/player-shell/full/full-player-search.js'), 'utf8'))
      && /function searchDropCtx/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-search.js'), 'content/player-shell/full/full-player-search.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerSearch/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    'Search 装配门必改字面在位',
    readRel(root, 'content/player-shell/fullPlayerView.js').indexOf("part('web.search')") >= 0
      && readRel(root, 'content/player-shell/full/full-player-search.js').indexOf("register('web.search', global.SdyFullPlayerSearch)") >= 0
  );
  pass(
    'Api 装配门：全屏页改经 web.api，写点仍在原件',
    /part\('web\.api'\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
      && /register\('web\.api'/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-api.js'), 'content/player-shell/full/full-player-api.js'), 'utf8'))
      && /global\.SdyFullPlayerApi = \{ build: build \}/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-api.js'), 'content/player-shell/full/full-player-api.js'), 'utf8'))
      && /function build\(state, mods\)/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/full/full-player-api.js'), 'content/player-shell/full/full-player-api.js'), 'utf8'))
      && /global\.SdyPlayerWebDoor = \{/.test(fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHtmlPlayError.js'), 'content/js/tenonrailHtmlPlayError.js'), 'utf8'))
      && !/SdyFullPlayerApi/.test(fs.readFileSync(path.join(baseFor(root, 'content/player-shell/fullPlayerView.js'), 'content/player-shell/fullPlayerView.js'), 'utf8'))
  );
  pass(
    'Api 装配门必改字面在位',
    readRel(root, 'content/player-shell/fullPlayerView.js').indexOf("part('web.api')") >= 0 && readRel(root, 'content/player-shell/fullPlayerView.js').indexOf('.build(state, mods)') >= 0
      && readRel(root, 'content/player-shell/full/full-player-api.js').indexOf("register('web.api', global.SdyFullPlayerApi)") >= 0
  );
  pass(
    '动态两件门：删除确认经 moments.confirm，刷新写点仍在原件',
    /global\.SdyMomentsDoor = \{/.test(readRel(root, 'content/js/momentsPublish.js'))
      && /function momentsPart\(name\)/.test(readRel(root, 'content/js/momentsPublish.js'))
      && /global\.reloadMomentsList = reloadMomentsList/.test(readRel(root, 'content/js/tenonrailMomentsFeed.js'))
      && /register\('moments\.reload'/.test(readRel(root, 'content/js/tenonrailMomentsFeed.js'))
      && /window\.showConfirmDialog = showConfirmDialog/.test(readRel(root, 'content/js/momentDetailModule.js'))
      && /register\('moments\.confirm'/.test(readRel(root, 'content/js/momentDetailModule.js'))
      && /part\('moments\.confirm'\)/.test(readRel(root, 'content/js/tenonrailMomentsFeed.js'))
      && /part\('moments\.reload'\)/.test(readRel(root, 'content/js/momentDetailModule.js'))
  );
  pass(
    '网页播放页门：挂点经 web.mountParentFn，写点仍在原件',
    /global\.SdyPlayerWebDoor = \{/.test(readRel(root, 'content/js/tenonrailHtmlPlayError.js'))
      && /function webPart\(name\)/.test(readRel(root, 'content/js/tenonrailHtmlPlayError.js'))
      && /window\.getDivineMountParent = function/.test(readRel(root, 'content/js/divineModeEarlyInit.js'))
      && /register\('web\.mountParentFn'/.test(readRel(root, 'content/js/divineModeEarlyInit.js'))
      && /part\('web\.mountParent'\)/.test(readRel(root, 'content/js/divineModeEarlyInit.js'))
      && /try \{ global\.__divineMountParent = null/.test(readRel(root, 'content/player-shell/mode/playerModeRegistry.js'))
      && /window\.DivineModeManagerClass = DivineModeManager/.test(readRel(root, 'content/js/divineModeEarlyInit/divineModeManager.js'))
  );
  pass(
    '随机页管道门：队列经 rand.queue，写点仍在原件',
    /global\.SdyRandomRoomDoor = \{/.test(readRel(root, 'content/js/nativePlayResume.js'))
      && /function roomPart\(name\)/.test(readRel(root, 'content/js/nativePlayResume.js'))
      && /global\.SdyRandomQueue = \{/.test(readRel(root, 'content/js/tenonrailRandomQueue.js'))
      && /register\('rand\.queue'/.test(readRel(root, 'content/js/tenonrailRandomQueue.js'))
      && /part\('rand\.queue'\)/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /global\.SdyActCommit\.finishOpen/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /__tenonrailStandbyHandoff/.test(readRel(root, 'content/js/tenonrailRepairDanAccept.js'))
  );
  pass(
    '个人主页动态门：装配经 social.moments，写点仍在原件',
    /window\.SdyPersonalHomeMoments = \{/.test(readRel(root, 'content/js/personal-home/personal-home-moments.js'))
      && /register\('social\.moments'/.test(readRel(root, 'content/js/personal-home/personal-home-moments.js'))
      && /get\('social\.moments'\)/.test(readRel(root, 'content/js/personalHomeModule.js'))
      && /window\.initPersonalHomePage = Init\.initPersonalHomePage/.test(readRel(root, 'content/js/personalHomeModule.js'))
      && /function initPersonalHomePage\(/.test(readRel(root, 'content/js/personal-home/personal-home-init.js'))
  );
  pass(
    '随机探针门：边和界面互相改经门牌，写点仍在原件',
    /global\.SdyRandomWebProbeEdge = \{ read: read \}/.test(readRel(root, 'content/js/tenonrailRandomWebProbeEdge.js'))
      && /register\('random\.probeEdge'/.test(readRel(root, 'content/js/tenonrailRandomWebProbeEdge.js'))
      && /get\('random\.probeUi'\)/.test(readRel(root, 'content/js/tenonrailRandomWebProbeEdge.js'))
      && /global\.SdyRandomWebProbeUi = \{ reportUi: reportUi, pxBox: pxBox \}/.test(readRel(root, 'content/js/tenonrailRandomWebProbeUi.js'))
      && /get\('random\.probeEdge'\)/.test(readRel(root, 'content/js/tenonrailRandomWebProbeUi.js'))
  );
  pass(
    '云雾调试门：插件和调试件改经门牌，写点仍在原件',
    /window\.__volumetricCloudPluginInstance = this/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudBackgroundPlugin.js'))
      && /register\('web\.cloudInstance'/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudBackgroundPlugin.js'))
      && /part\('web\.cloudDebug'\)/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudBackgroundPlugin.js'))
      && /window\.VolumetricCloudDebugTool = VolumetricCloudDebugTool/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudDebugTool.js'))
      && /register\('web\.cloudDebug'/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudDebugTool.js'))
      && /part\('web\.cloudInstance'\)/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/volumetricCloudDebugTool.js'))
  );
  pass(
    '个人主页头像门：装配经 social.hero，写点仍在原件',
    /global\.SdyPersonalHero = \{ renderUserInfo: renderUserInfo \}/.test(readRel(root, 'content/js/tenonrailPersonalHero.js'))
      && /register\('social\.hero'/.test(readRel(root, 'content/js/tenonrailPersonalHero.js'))
      && /get\('social\.hero'\)/.test(readRel(root, 'content/js/personal-home/personal-home-init.js'))
      && /function initPersonalHomePage\(/.test(readRel(root, 'content/js/personal-home/personal-home-init.js'))
      && /window\.TargetUserInfo = userInfo/.test(readRel(root, 'content/js/personal-home/personal-home-init.js'))
  );
  pass(
    '开屏门：揭开改经门牌，写点与 hide 仍在原件',
    /global\.SdySplashDoor = \{ get: splashGet, register: splashRegister \}/.test(readRel(root, 'content/js/tenonrailStoreBuild.js'))
      && /register\('splash\.hide'/.test(readRel(root, 'content/js/tenonrailShellSplash.js'))
      && /function scheduleHideSplashWhenHomeReady\(ctx\)/.test(readRel(root, 'content/js/tenonrailShellSplash.js'))
      && /get\('splash\.hide'\)/.test(readRel(root, 'content/js/native/native-splash.js'))
      && /function hideNativeSplash\(/.test(readRel(root, 'content/js/native/native-splash.js'))
      && /splash\.hide\(/.test(readRel(root, 'content/js/native/native-splash.js'))
  );
  pass(
    '规范 §4.2-444 神光管理器仍是一个类',
    /神光管理器仍是一个类/.test(std)
      && /export class DivineModeManager/.test(readRel(root, 'content/js/divineModeEarlyInit/divineModeManager.js'))
      && /window\.DivineModeManagerClass = DivineModeManager/.test(readRel(root, 'content/js/divineModeEarlyInit/divineModeManager.js'))
      && /function setupUnifiedModeObserver\(/.test(readRel(root, 'content/js/divineModeEarlyInit/mixins/observers.js'))
      && !/function setupUnifiedModeObserver\(/.test(readRel(root, 'content/js/divineModeEarlyInit/divineModeManager.js'))
      && /setupContainerCleanup\(/.test(readRel(root, 'content/js/divineModeEarlyInit/divineModeManager.js'))
      && /mixins\/dom-cache\.js/.test(readRel(root, 'content/js/divineModeEarlyInit/divineModeManager.js'))
  );
  pass(
    '规范 §4.2-443 排障日志入口只装配',
    /排障日志一个文件里写入、聚合、页面缠在一起/.test(std)
      && /crash-log\/crash-log-ingest\.php/.test(readRel(root, 'includes/tenonrail_crash_log.php'))
      && /function sdy_crash_log_insert\(/.test(readRel(root, 'includes/crash-log/crash-log-ingest.php'))
      && !/function sdy_crash_log_insert\(/.test(readRel(root, 'includes/tenonrail_crash_log.php'))
      && /exit;/.test(readRel(root, 'includes/crash-log/crash-log-html.php'))
      && /includes\/crash-log\/crash-log-gate\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
  );
  pass(
    '规范 §4.2-442 原生运行时入口只装配',
    /原生运行时一个文件里登录、热更、开屏、播放桥缠在一起/.test(std)
      && /global\.TenonRailNativeApp = \{/.test(readRel(root, 'content/js/tenonrailNativeApp.js'))
      && /function isNative\(/.test(readRel(root, 'content/js/native/native-config.js'))
      && !/function isNative\(/.test(readRel(root, 'content/js/tenonrailNativeApp.js'))
      && /function scheduleHideSplashWhenHomeReady\(/.test(readRel(root, 'content/js/native/native-splash.js'))
      && /bindNativePlayer\(\)/.test(readRel(root, 'content/js/native/native-player-bridge.js'))
      && readRel(root, 'content/version-lists/js-03-app-shell.php').indexOf("'js/native/native-config.js'")
        < readRel(root, 'content/version-lists/js-03-app-shell.php').indexOf("'js/tenonrailNativeApp.js'")
  );
  pass(
    '壳内部门：开屏和会话经 nativePart，写点仍在原件',
    /function nativePart\(name\)/.test(readRel(root, 'content/js/native/native-config.js'))
      && /function nativePartRegister\(name, api\)/.test(readRel(root, 'content/js/native/native-config.js'))
      && /nativePart\('native\.splash'\)/.test(readRel(root, 'content/js/tenonrailNativeApp.js'))
      && /global\.SdyNativeSession = \{/.test(readRel(root, 'content/js/native/native-session.js'))
      && /nativePartRegister\('native\.session'/.test(readRel(root, 'content/js/native/native-session.js'))
  );
  pass(
    '规范 §4.2-441 删动态记 id 不被容器变量挡住',
    /删动态记 id 被同名容器变量挡住/.test(std)
      && /var host = document\.getElementById\('moments-container'\)/.test(readRel(root, 'content/js/tenonrailMomentsFeed.js'))
      && /box\.deletedMomentIds\[id\] = 1/.test(readRel(root, 'content/js/tenonrailMomentsFeed.js'))
  );
  pass(
    '规范 §4.2-440 动态 API 入口只路由',
    /动态 API 仍把各 action 写在同一文件/.test(std)
      && /in_array\(\$action, \$allowed, true\)/.test(readRel(root, 'api/moments.php'))
      && /INSERT INTO sdy_moments/.test(readRel(root, 'api/moments/actions/publish.php'))
      && /SELECT id FROM yp WHERE is_draft = 0 AND id = :track_id/.test(readRel(root, 'api/moments/actions/publish.php'))
      && /\(SELECT COUNT\(\*\) FROM sdy_moment_likes WHERE moment_id = m\.id\) as like_count/.test(readRel(root, 'api/moments/helpers.php'))
      && !/case 'publish'/.test(readRel(root, 'api/moments.php'))
  );
  pass(
    '规范 §4.2-439 播放器核心只留调度',
    /播放器核心仍装工具和原生引擎/.test(std)
      && /function formatTime/.test(readRel(root, 'content/player-shell/tenonrailPlayerUtils.js'))
      && /PlayerCore\.prototype\._loadNative = function/.test(readRel(root, 'content/player-shell/tenonrailPlayerNative.js'))
      && /PlayerCore\.prototype\.load = function/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && !/PlayerCore\.prototype\._loadNative = function/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && /SdyPlayerNative\.install\(PlayerCore\)/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && /'player-shell\/tenonrailPlayerUtils\.js'/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
  );
  pass(
    '规范 §4.2-438 乙项目社交入口只装配',
    /乙项目社交适配仍装 fetch 补丁和页面跳转/.test(std)
      && /function rewriteApiUrl/.test(readRel(root, 'content/js/tenonrailSocialCore.js'))
      && /__tenonrailFetchPatched/.test(readRel(root, 'content/js/tenonrailSocialCore.js'))
      && /function switchToChazuoPage/.test(readRel(root, 'content/js/tenonrailSocialNav.js'))
      && /switchTab\('home'\)/.test(readRel(root, 'content/js/tenonrailSocialNav.js'))
      && !/function rewriteApiUrl/.test(readRel(root, 'content/js/tenonrailChazuoSocialAdapter.js'))
      && /global\[names\[i\]\] = Nav\[names\[i\]\]/.test(readRel(root, 'content/js/tenonrailChazuoSocialAdapter.js'))
      && /'js\/tenonrailSocialCore\.js'/.test(readRel(root, 'content/version-lists/js-03-app-shell.php'))
  );
  pass(
    '规范 §4.2-437 内容主文件只装配',
    /内容主文件仍装行为日志和播放/.test(std)
      && /global\.SdyBehaviorLogger = \{ attach: attach, record: record \}/.test(readRel(root, 'content/js/tenonrail-behavior-logger.js'))
      && /window\.SdyContentApp = \{/.test(readRel(root, 'content/js/content-app.js'))
      && /function switchTab/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && /function playQueue/.test(readRel(root, 'content/js/tenonrailContentPlay.js'))
      && !/function switchTab/.test(readRel(root, 'content/js/content-app.js'))
      && /'js\/tenonrail-behavior-logger\.js'/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && /'js\/tenonrailContentBoot\.js'/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
  );
  pass(
    '规范 §4.2-436 个人中心主文件只转调',
    /个人中心主文件仍装账号和弹层/.test(std)
      && /function initRedemption\(\)/.test(readRel(root, 'content/js/profileCenterModule.js'))
      && /function initPasswordChange\(\)/.test(readRel(root, 'content/js/profileCenterModule.js'))
      && /function initChangePhone\(\)/.test(readRel(root, 'content/js/profileCenterModule.js'))
      && /function initApplyPage\(\)/.test(readRel(root, 'content/js/profileCenterModule.js'))
      && /SdyProfileUserStats\.attach/.test(readRel(root, 'content/js/profileCenterModule.js'))
      && !/function initAvatarUpload/.test(readRel(root, 'content/js/profileCenterModule.js'))
      && /function initAvatarUpload/.test(readRel(root, 'content/js/tenonrailProfileAccount.js'))
      && /'js\/tenonrailProfileCore\.js'/.test(readRel(root, 'content/version-lists/js-06-profile.php'))
      && /'js\/tenonrailProfilePromoters\.js'/.test(readRel(root, 'content/version-lists/js-06-profile.php'))
  );
  pass(
    '规范 §4.2-434 动态筛选不留在主文件',
    /动态筛选整段留在 momentsModule/.test(std)
      && /action=get_users/.test(readRel(root, 'content/js/tenonrailMomentsFilter.js'))
      && /SdyMomentsFilter\.init\(filterCtx\(\)\)/.test(readRel(root, 'content/js/momentsModule.js'))
      && !/action=get_users/.test(readRel(root, 'content/js/momentsModule.js'))
      && /'js\/tenonrailMomentsFilter\.js'/.test(readRel(root, 'content/version-lists/js-05-moments.php'))
  );
  pass(
    '规范 §4.2-433 点回复展开，点赞失败不写成暂无',
    /点回复是空函数/.test(std)
      && /回复加载失败/.test(readRel(root, 'content/js/tenonrailMomentReplies.js'))
      && /点赞加载失败/.test(readRel(root, 'content/js/tenonrailMomentLikes.js'))
      && /暂无点赞/.test(readRel(root, 'content/js/tenonrailMomentLikes.js'))
  );
  pass(
    '规范 §4.2-432 评论加载失败不写成暂无',
    /评论加载失败写成暂无评论/.test(std)
      && /评论加载失败/.test(readRel(root, 'content/js/tenonrailMomentCommentFail.js'))
      && /暂无评论/.test(readRel(root, 'content/js/tenonrailMomentCommentFail.js'))
  );
  pass(
    '规范 §4.2-431 收藏失败不画暂无，批准失败要提示',
    /收藏失败画成暂无/.test(std)
      && /throw new Error\('收藏加载失败'\)/.test(readRel(root, 'content/js/tenonrailFavoritesFail.js'))
      && /emptyText: '收藏加载失败'/.test(readRel(root, 'content/js/tenonrailFavoritesFail.js'))
      && /toast\(\(r && r\.message\) \|\| '批准失败'\)/.test(readRel(root, 'content/js/tenonrailApproveFail.js'))
      && /'js\/profileCenterModule\.js',\r?\n    'js\/tenonrailApproveFail\.js'/.test(readRel(root, 'content/version-lists/js-06-profile.php'))
  );
  pass(
    '规范 §4.2-430 申请列表只给站长，纯色循环图为黑',
    /申请列表钮人人隐藏/.test(std)
      && /applyBtn\.hidden = level !== '站长'/.test(readRel(root, 'content/js/tenonrailProfileCore.js'))
      && /full-transport-btn--loop img/.test(readRel(root, 'content/css/player-modes.css'))
      && /filter: brightness\(0\) drop-shadow/.test(readRel(root, 'content/css/player-modes.css'))
      && ['.is-bg-color', '.is-bg-image'].every(mode =>
        modeRules.has('body:not(.tenonrail-immersive-active) .panel-player' + mode + ' .full-transport-btn--loop img',
          { filter: /^brightness\(0\) drop-shadow/ }, ''))
  );
  pass(
    '规范 §4.2-429 切曲未对齐 loadedPush 不推原生页',
    /切曲未对齐时 loadedPush 仍换原生页/.test(std)
      && /p && p\._cutPending/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /_cutNextId \|\| p\._loadWantId/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /cutWant && tid && cutWant === tid/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && !/eng && eng === tid/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /forceRepush: true/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /!box\.player \|\| !box\.player\._cutPending/.test(readRel(root, 'content/js/tenonrailContentPlayer.js'))
  );
  pass(
    '规范 §4.2-428 对齐后才亮角标和原生标题，目录回画，推荐空页不画旧缓存',
    /切曲 play 返回就亮角标/.test(std)
      && /SdyCutAlign = \{ release/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /emit\('trackchange', core\.track\)/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && !/_wantPlaying\) core\._nativePlaying = true/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && !/emit\('playstate', true\)/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /player\._cutPending/.test(readRel(root, 'content/js/tenonrailContentPlayer.js'))
      && /applyDirectory\(kind, data\)/.test(readRel(root, 'content/js/homeShell.js'))
      && !/paintRecommendItems\(keepCache\.items\)/.test(readRel(root, 'content/js/tenonrailHomeRecommend.js'))
  );
  pass(
    '规范 §4.2-427 切曲立刻改迷你条歌名',
    /切曲未对齐就改迷你条歌名/.test(std)
      && /miniTitle\.textContent = track\.title/.test(readRel(root, 'content/player-shell/tenonrailMiniSyncTrack.js'))
      && !/core\._cutPending\) && miniTitle/.test(readRel(root, 'content/player-shell/tenonrailMiniSyncTrack.js'))
      && /SdyMiniSyncTrack\.syncFromTrack/.test(readRel(root, 'content/player-shell/miniPlayerBar.js'))
      && /function release\(core\)/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && /SdyCutAlign\.release\(self\)/.test(playCore)
  );
  pass(
    '规范 §4.2-426 COVER 不比色、切曲未对齐不算在播',
    /COVER 被当成色值/.test(std)
      && /wantFill === 'COVER' \? false/.test(readRel(root, 'content/js/nativePlayerAcceptSeek.js'))
      && /return !!evidence/.test(playCore)
      && !/!this\._cutPending && this\._wantPlaying/.test(playCore)
      && /!\/_nativePlaying = true\//.test(readRel(root, 'regression/local/halfhour-repair.cjs'))
  );
  pass(
    '规范 §4.2-425 做不到必须同一行写不可抗力',
    /方案自己判定做不到，没有不可抗力/.test(std)
      && /可行性/.test(std)
      && /不可抗力/.test(std)
      && /checkGoalFit/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-425/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /05v 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-495 防回退锁现网禁止假锁',
    /锁现网方案假锁/.test(std)
      && /缺则补赋值/.test(std)
      && /写入原文/.test(std)
      && /checkLockTruth/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkLockTruth/.test(readRel(root, 'scripts/lib/tenonrail-plan-lock-truth.cjs'))
      && /§4\.2-495/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /锁现网禁止假锁/.test(readRel(root, '.cursor/rules/plan-lock-truth.mdc'))
      && /07g 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && ruleStampCovers(std)
      && /425、495、496、497、498、499、500、501、502、503、504、505、506、507、508、509、510、511、512、513、514、515/.test(std)
  );
  pass(
    '规范 §4.2-496 真 strongForbid / 真 L2',
    /假 L2 \/ 假 strongForbid|realStrongForbid|中文标记/.test(std)
      && /checkLockTruthM/.test(readRel(root, 'scripts/lib/tenonrail-plan-lock-truth.cjs'))
      && /isRealProductForbid/.test(readRel(root, 'scripts/lib/tenonrail-plan-l2.cjs'))
      && /realStrongForbid/.test(readRel(root, 'scripts/lib/tenonrail-plan-l2.cjs'))
      && /07m 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-496/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /mock 依据/.test(readRel(root, '.cursor/rules/plan-lock-truth.mdc'))
  );
  pass(
    '规范 §4.2-497 已开刀须执行记录',
    /方案已开刀无执行记录|checkExecLog/.test(std)
      && /checkExecLog/.test(readRel(root, 'scripts/lib/tenonrail-plan-exec-log.cjs'))
      && /checkExecLog/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /tenonrail-plan-exec-log\.cjs/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && fs.existsSync(path.join(root, 'scripts', 'tenonrail-plan-exec-log.cjs'))
      && /§4\.2-497/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /不用 GIF/.test(std)
      && /完整 diff 见 commit/.test(readRel(root, 'scripts/lib/tenonrail-plan-exec-log.cjs'))
      && /mustFullDiff|实施方案\\.md\$/.test(readRel(root, 'scripts/tenonrail-plan-exec-log.cjs'))
      && /quotepath=false/.test(readRel(root, 'scripts/tenonrail-plan-exec-log.cjs'))
      && /07r 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-498 防回退真 L2 写作清单',
    /防回退\/真 L2 方案写不全|开刀前三环|跑不通时的处置/.test(std)
      && /checkTrueL2Lesson/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkTrueL2Lesson/.test(readRel(root, 'scripts/lib/tenonrail-plan-true-l2-lesson.cjs'))
      && /TEXT_BLOCK/.test(readRel(root, 'scripts/lib/tenonrail-plan-true-l2-lesson.cjs'))
      && /needsHardCaliber/.test(readRel(root, 'scripts/lib/tenonrail-plan-true-l2-lesson.cjs'))
      && /needsReleaseCaliber/.test(readRel(root, 'scripts/lib/tenonrail-plan-true-l2-lesson.cjs'))
      && /人工改截取/.test(readRel(root, 'scripts/lib/tenonrail-plan-true-l2-lesson.cjs'))
      && /第 3 环不红|失败处置/.test(readRel(root, 'scripts/lib/tenonrail-plan-true-l2-lesson.cjs'))
      && /降级须人批/.test(readRel(root, 'scripts/lib/tenonrail-plan-true-l2-lesson.cjs'))
      && /docs\|regression|docs\/regression/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && /07o 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07p 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07q 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-498/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /checkTrueL2Lesson/.test(readRel(root, '.cursor/rules/plan-lock-truth.mdc'))
      && /人工改截取/.test(readRel(root, '.cursor/rules/plan-lock-truth.mdc'))
      && /降级须人批/.test(readRel(root, '.cursor/rules/plan-lock-truth.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-499 产品刀须精确实现预修改',
    /产品维修方案闸绿但仍无精细实现|精确实现目标禁止|要改禁止/.test(std)
      && /checkExact/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkExact/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /needsExact/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /Promise\.resolve\(false\)/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /useLandOnly/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /落刀正文/.test(readRel(root, 'scripts/lib/tenonrail-plan-exact.cjs'))
      && /§4\.2-499/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /checkExact/.test(readRel(root, '.cursor/rules/plan-lock-truth.mdc'))
      && /07u 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /施工语言二选一/.test(std)
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-500 产品维修行为语义钉死',
    /产品维修精细实现齐了仍让开刀人猜|blankOtherCue|openTrackId|若动 Java|引用 Java API|needsWritePathCite|实际工作|needsEmptyDegradeCite|降级|needsProductFollowCite|声源优先|迷你标题/.test(std)
      && /checkRepairSem/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkRepairSem/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /needsRepairSem/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /needsApiCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /needsWritePathCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /needsEmptyDegradeCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /§4\.2-500/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /checkRepairSem/.test(readRel(root, '.cursor/rules/plan-lock-truth.mdc'))
      && /07v 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07w 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07x 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07y 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07z 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07za 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07zb 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07zd 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07ze 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /07zf 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /needsProductFollowCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /needsPackSrcCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /needsTradeoffFile/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /needsReuseCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /needsFinishCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && /needsPackCueCite/.test(readRel(root, 'scripts/lib/tenonrail-plan-repair-sem.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-501 写方案先认唯一真相源',
    /写方案不先认唯一真相源|两个写入/.test(std)
      && /唯一真相字段/.test(std)
      && /lyric-display-ssot/.test(std)
      && /L3 = 点名字段的赋值穷扫/.test(std)
      && /checkSsot/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /needsSsotField/.test(readRel(root, 'scripts/lib/tenonrail-plan-ssot.cjs'))
      && /lyric-display-ssot/.test(readRel(root, 'regression/run.cjs'))
      && /§4\.2-501/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08a 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /扫描字段从方案点名的唯一真相字段读取/.test(std)
      && /两层闸/.test(std)
      && /不新开模块/.test(std)
      && /08b 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /08c 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /needsSsotModule/.test(readRel(root, 'scripts/lib/tenonrail-plan-ssot.cjs'))
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-ssot.cjs')).selfTest().length === 0
  );
  pass(
    '规范 §4.2-502 预修改包括闸',
    /预修改只点套件名，闸留到开工才写/.test(std)
      && /checkPreMod/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
      && /needsPreModGate/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
      && /§4\.2-502/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08d 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-premod.cjs')).selfTest().length === 0
  );
  pass(
    '规范 §4.2-503 禁止为放行改旧套件',
    /为放行改旧回归套件/.test(std)
      && /checkSuiteKeep/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /checkSuiteKeep/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-503/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08e 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /08f 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /旧套件不改/.test(std)
      && /checkOldSuiteClean/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /checkPlanOldCouple/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /checkPlanOldConflict/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /checkOldSuiteHash/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /hash-object/.test(std)
      && /old-suite-freeze/.test(readRel(root, 'regression/run.cjs'))
      && fs.existsSync(path.join(root, 'regression', 'local', 'old-suite-freeze.json'))
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).selfTest().length === 0
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).checkOldSuiteClean([]).length === 0
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).checkOldSuiteClean(['regression/local/cut-lyric-land.cjs']).length >= 1
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).checkPlanOldConflict('去掉先20句，恢复一次推全文。').length >= 1
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).CONFLICTS.length >= 5
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).checkGraduate('已开刀\n已验\n套件锁登记：`regression/local/lyric-click-order.cjs`').length >= 1
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).checkPlanOldCouple([
        'docs/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md',
        'regression/local/discover-square.cjs'
      ]).length >= 1
  );
  pass(
    '规范 §4.2-768 技术类唯一正路机器自决写 revoke',
    /机器自决写/.test(std)
      && /§4\.2-768/.test(std)
      && !/撤销冻结须人点名/.test(std)
      && /§4\.2-768/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /机器自决写 revoke/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /§4\.2-768/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /技术类唯一正路禁止要点头/.test(readRel(root, '.cursor/rules/no-redundant-nod.mdc'))
      && /撤销冻结属技术类/.test(readRel(root, 'AGENTS.md'))
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).freezeRevokeIsMachine(std)
      && !require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).freezeRevokeIsMachine('撤销冻结须人点名才能改哈希')
  );
  pass(
    '规范 §4.2-504 两道门先回归后闸',
    /闸红回头改回归/.test(std)
      && /tenonrail-two-door/.test(readRel(root, 'scripts/lib/tenonrail-two-door.cjs'))
      && /runDoor1/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /door2Fails/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /08g 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-504/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /禁止退回改回归/.test(std)
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-two-door.cjs')).selfTest().length === 0
  );
  pass(
    '规范 §4.2-505 门1收窄缓存与发版停轮',
    /可以说继续发版/.test(std)
      && /不会撑到超时/.test(std)
      && /复查是秒级/.test(std)
      && /不要求失败时必须是 `--only=`/.test(std)
      && /禁止「红过就不发版」/.test(std)
      && /唯一判据/.test(std)
      && /不是同轮发的入口/.test(std)
      && /禁止窄路/.test(std)
      && /禁止窄路/.test(readRel(root, '.cursor/rules/deploy-no-block-chat.mdc'))
      && /不是同轮发的入口/.test(readRel(root, '.cursor/rules/deploy-no-block-chat.mdc'))
      && /禁止窄路/.test(readRel(root, '.cursor/rules/no-turn-timeout.mdc'))
      && /禁止窄路/.test(readRel(root, '.cursor/rules/pre-deploy-qa.mdc'))
      && /禁止窄路/.test(readRel(root, '.cursor/rules/deploy-after-changes.mdc'))
      && /禁止窄路/.test(readRel(root, 'docs/鲁班锁-质检被拦处理实施方案.md'))
      && /未开工门1红只停/.test(std)
      && /门1按方案收窄/.test(readRel(root, 'scripts/lib/tenonrail-two-door.cjs'))
      && /door1Needed/.test(readRel(root, 'scripts/lib/tenonrail-two-door.cjs'))
      && /tmp-door1-cache/.test(readRel(root, 'scripts/lib/tenonrail-two-door.cjs'))
      && /checkGraduate/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /CONFLICTS/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /08h 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-505/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /冻结名单不准/.test(std)
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-two-door.cjs')).door1Needed('发现广场 推荐横条') === false
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-two-door.cjs')).door1Needed('切曲字幕 先20句') === true
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-two-door.cjs')).selfTest().length === 0
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).selfTest().length === 0
      && /tenonrail-ship-door1/.test(readRel(root, 'scripts/deploy-orchestrator.cjs'))
      && /tenonrail-ship-door1/.test(readRel(root, 'scripts/ship-native-app.cjs'))
      && fs.existsSync(path.join(root, 'scripts', 'tenonrail-ship-door1.cjs'))
      && fs.existsSync(path.join(root, 'scripts', 'tenonrail-suite-graduate.cjs'))
      && /非本方案新套件/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
  );
  const missJs = readRel(root, 'content/player-shell/lyricSplitMiss.js');
  pass(
    '规范 §4.2-509 本轮进化须更快更准不增旁路',
    /§4\.2-509/.test(std)
      && /本轮进化：/.test(std)
      && /不增旁路/.test(std)
      && /禁止第二扇门/.test(std)
      && /checkEvolveAct/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /checkEvolveAct/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-509/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08m 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /旁路只许保持原样/.test(std)
      && /不允许变不准/.test(std)
      && /08n 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-510 共享函数实测 / 调用方穷扫 / 剪出层数',
    /510/.test(std)
      && /共享函数/.test(std)
      && /开刀前实测/.test(std)
      && /同一个门/.test(std)
      && /剪出前/.test(std)
      && /值得/.test(std)
      && /needsShared510/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /checkPeelLayers/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && /§4\.2-510/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08o 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && ruleStampCovers(std)
  );
  const retryLyric = readRel(root, 'content/js/tenonrailLyricRetry.js');
  pass(
    '规范 §4.2-513 查漏洞须穷扫绘制调用方',
    /513/.test(std)
      && /checkScanRepair/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /lyric-paint-ssot/.test(std)
      && /穷扫/.test(std)
      && /needsScanWriter/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /写入上游/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-513/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08p 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-513 自查要打开每一个调用方',
    /穷扫符号/.test(std)
      && /checkCallersOpened/.test(std)
      && /checkCallersOpened/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /function checkCallersOpened/.test(readRel(root, 'scripts/lib/tenonrail-plan-callers.cjs'))
      && /2026-10-21l/.test(std)
      && /顺着赋值打开/.test(std)
      && /function aliasCallLines/.test(readRel(root, 'scripts/lib/tenonrail-plan-callers.cjs'))
      && /function requireCallLines/.test(readRel(root, 'scripts/lib/tenonrail-plan-callers.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-513 自查驱动要模型写取舍',
    /2026-10-21m/.test(std)
      && /checkSelfDrive/.test(std)
      && /tenonrail-plan-selfcheck\.cjs/.test(std)
      && /取舍：要改/.test(std)
      && /不看文档版本/.test(std)
      && /依据原文里要有这一处的路径或符号/.test(std)
      && /依据原文里要有这一处的路径或符号/.test(readRel(root, 'scripts/lib/tenonrail-plan-selfdrive.cjs'))
      && /function changedSites/.test(readRel(root, 'scripts/lib/tenonrail-plan-selfdrive.cjs'))
      && /表格每行单独算/.test(std)
      && /checkSelfDrive/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /function checkSelfDrive/.test(readRel(root, 'scripts/lib/tenonrail-plan-selfdrive.cjs'))
      && /--plan=/.test(readRel(root, 'scripts/tenonrail-plan-selfcheck.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-537 落刀只回读目标和照抄旧句唯一',
    /2026-10-22/.test(std)
      && /planOpened/.test(std)
      && /function planOpened/.test(readRel(root, 'scripts/lib/tenonrail-plan-cite-verify.cjs'))
      && /function checkCopies/.test(readRel(root, 'scripts/lib/tenonrail-plan-copy.cjs'))
      && /checkCopies/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /function openedLock/.test(readRel(root, 'scripts/lib/tenonrail-opened-lock.cjs'))
      && /checkCopies/.test(readRel(root, 'scripts/tenonrail-plan-apply.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-514 写方案默认预修改',
    /514/.test(std)
      && /写方案默认预修改/.test(std)
      && /needsDefaultPreMod/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
      && /§4\.2-514/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08q 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /08t 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /needsKickWord/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
      && /只有主人写「开工」或「开」才改/.test(std)
      && ruleStampCovers(std)
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-premod.cjs')).selfTest().length === 0
  );
  pass(
    '规范 §4.2-515 写方案先扫回归打架须问你',
    /515/.test(std)
      && /回归先扫/.test(std)
      && /打架取舍/.test(std)
      && /checkRegAhead/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /checkRegAhead/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-515/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08r 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /08s 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /收益和损失/.test(std)
      && ruleStampCovers(std)
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs')).selfTest().length === 0
  );
  pass(
    '规范 §4.2-516 已开刀三处自洽',
    /516/.test(std)
      && /checkSelfConsist/.test(readRel(root, 'scripts/lib/tenonrail-plan-self-consist.cjs'))
      && /checkSelfConsist/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-516/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08u 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /本笔/.test(std)
      && /不在冻结 6 个/.test(std)
      && /同类/.test(std)
      && ruleStampCovers(std)
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-self-consist.cjs')).selfTest().length === 0
  );
  pass(
    '规范 §4.2-522 --check 即焊套件',
    /522/.test(std)
      && /checkWeld/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && /checkWeld/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-522/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /09ab 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /needsWeldCheck/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && ruleStampCovers(std)
  );
  // §4.2-530：铁闸硬锚，禁止空字样绿（529 已给发版 FAIL list）
  pass(
    '规范 §4.2-530 铁闸硬锚禁止空字样绿',
    /§4\.2-530/.test(std)
      && /checkHardAnchor/.test(readRel(root, 'scripts/lib/tenonrail-plan-hard-anchor.cjs'))
      && /checkHardAnchor/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-530/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /09aq 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /tenonrail-plan-gate\.cjs:行号|硬锚/.test(readRel(root, 'scripts/lib/tenonrail-plan-hard-anchor.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-hard-anchor.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-532：称呼用户一律主人
  pass(
    '规范 §4.2-532 称呼主人铁闸',
    /§4\.2-532/.test(std)
      && /checkMasterCall/.test(readRel(root, 'scripts/lib/tenonrail-plan-master-call.cjs'))
      && /checkMasterCall/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-532/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /09as 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-master-call.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-531：三件闭环（产品树穷扫 × 精确实现对套件 × 手测可实测）
  pass(
    '规范 §4.2-531 三件闭环硬锚',
    /§4\.2-531/.test(std)
      && /checkTriadClose/.test(readRel(root, 'scripts/lib/tenonrail-plan-triad-close.cjs'))
      && /checkTriadClose/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-531/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /09ar 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /产品树穷扫|seek 兼清|poll≤250/.test(readRel(root, 'scripts/lib/tenonrail-plan-triad-close.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-triad-close.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-528：产品刀须开刀装配
  pass(
    '规范 §4.2-528 开刀装配清单顺序回滚手测',
    /§4\.2-528/.test(std)
      && /checkPlanAssembly/.test(readRel(root, 'scripts/lib/tenonrail-plan-assembly.cjs'))
      && /checkPlanAssembly/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-528/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /09ap 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-assembly.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-527：人审吸纳须为何漏 + 规范号 + 闸名
  pass(
    '规范 §4.2-527 人审吸纳漏因进规范与闸',
    /§4\.2-527/.test(std)
      && /checkReviewAbsorb/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /checkReviewAbsorb/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-527/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /09ao 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-536：写方案漏步 + 规范/闸已吸纳 + 回主人规则
  pass(
    '规范 §4.2-536 吸收审计须写方案漏步与已吸纳',
    /§4\.2-536/.test(std)
      && /needsAbsorbStep/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /少做了|少想了|写方案时/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /§4\.2-536/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-536|536/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && fs.existsSync(path.join(root, '.cursor', 'rules', 'absorb-audit-reply.mdc'))
      && /写方案时为什么漏/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-537：全量扫可执行缺口 + 路径行号现网回读
  pass(
    '规范 §4.2-537 全量扫可执行缺口',
    /§4\.2-537/.test(std)
      && fs.existsSync(path.join(root, 'scripts', 'lib', 'tenonrail-plan-full-scan-gap.cjs'))
      && fs.existsSync(path.join(root, 'scripts', 'lib', 'tenonrail-plan-cite-verify.cjs'))
      && /checkFullScanGap/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkCiteVerify/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /旧正锁|新正锁/.test(readRel(root, 'scripts/lib/tenonrail-plan-full-scan-gap.cjs'))
      && /checkCiteVerify/.test(readRel(root, 'scripts/lib/tenonrail-plan-cite-verify.cjs'))
      && /function needsExactCite\(/.test(readRel(root, 'scripts/lib/tenonrail-plan-cite-verify.cjs'))
      && /function maskDiffFences\(/.test(readRel(root, 'scripts/lib/tenonrail-plan-cite-verify.cjs'))
      && /精确实现围栏外的散文/.test(std)
      && /§4\.2-537/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /checkCiteVerify/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-full-scan-gap.cjs')).selfCheck().ok === true
      && require(path.join(root, 'scripts/lib/tenonrail-plan-cite-verify.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-526：探针/记账须 accept+persist 全链；双枝；行号原文；行为表正锁
  pass(
    '规范 §4.2-526 探针 callee 全链与双枝与行号原文',
    /§4\.2-526/.test(std)
      && /checkProbeCallee/.test(readRel(root, 'scripts/lib/tenonrail-plan-probe-callee.cjs'))
      && /checkProbeCallee/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-526/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /09an 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /needsProbeCalleeAo/.test(readRel(root, 'scripts/lib/tenonrail-plan-probe-callee.cjs'))
      && /source\s*!==\s*['"]accept['"]/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-probe-callee.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-525：论证须闭环；无「闭环：」红
  pass(
    '规范 §4.2-525 论证须闭环禁止半截',
    /§4\.2-525/.test(std)
      && /闭环：/.test(std)
      && /checkArgueLoop/.test(readRel(root, 'scripts/lib/tenonrail-plan-argue-loop.cjs'))
      && /checkArgueLoop/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-525/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /09ad 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-argue-loop.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-524：承接失败方案须教训；空转目标（更快+分类不做）无教训红
  pass(
    '规范 §4.2-524 承接失败方案须教训、空转目标红',
    /§4\.2-524/.test(std)
      && /承接教训：/.test(std)
      && /checkPriorFail/.test(readRel(root, 'scripts/lib/tenonrail-plan-prior-fail.cjs'))
      && /checkPriorFail/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-524/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /09ac 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-prior-fail.cjs')).selfCheck().ok === true
      && ruleStampCovers(std)
  );
  // §4.2-523：改密外层 div + 验证/设密两个单动作 form；提交仍 submitPasswordChange
  pass(
    '规范 §4.2-523 ES 命名导出须齐、成功路径不打 log、改密双 form',
    /ES 模块调用方/.test(std)
      && /password-verify-form/.test(std)
      && /password-set-form/.test(std)
      && /export \{\s*getDivineModePlugin/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfield/starfield-deps.js'))
      && /import \{ getDivineModePlugin \}/.test(readRel(root, 'content/js/divineModeEarlyInit/plugins/background/starfield/mixins/lifecycle.js'))
      && !/console\.log\(\s*['"]\[Three\.js Wrapper\] WebGLRenderer is available['"]/.test(readRel(root, 'content/js/three/three-core-wrapper.js'))
      && /<div id="password-change-form"/.test(readRel(root, 'content/partials/profile-change-password.php'))
      && !/<form id="password-change-form"/.test(readRel(root, 'content/partials/profile-change-password.php'))
      && /id="password-verify-form"/.test(readRel(root, 'content/partials/profile-change-password.php'))
      && /id="password-set-form"/.test(readRel(root, 'content/partials/profile-change-password.php'))
      && /submitPasswordChange/.test(readRel(root, 'content/js/tenonrailProfilePassword.js'))
  );
  pass(
    '规范 §4.2-512 切窗字幕不得等 player.track / 等引擎',
    /512/.test(std)
      && /packSrc/.test(std)
      && /_loadWantId/.test(std)
      && /var packSrc = want \? \{ id: want \} : \(p && p\.track\)/.test(retryLyric)
      && /screenWant && String\(track\.id\) !== screenWant/.test(retryLyric)
      && /if \(track\) \{/.test(retryLyric)
      && !/if \(track && now === String\(wantId\)\)/.test(retryLyric)
  );
  pass(
    '规范 §4.2-511 回归须写防：事故句',
    /511/.test(std)
      && /防：/.test(std)
      && /只锁断言/.test(std)
      && /§4\.2-511/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08o 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-508 全局视野整项目不倒退',
    /§4\.2-508/.test(std)
      && /整项目合理进化/.test(std)
      && /不准只顾眼前绿灯/.test(std)
      && /邻居套件须仍绿/.test(std)
      && /checkGlobalEvolve/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /checkGlobalEvolve/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-508/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08l 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /开刀须带邻居/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
  );
  pass(
    '规范 §4.2-507 新旧套件打架须主人确认换锁',
    /§4\.2-507/.test(std)
      && /主人确认换锁/.test(std)
      && /论证换锁/.test(std)
      && /checkSuiteIterate/.test(readRel(root, 'scripts/lib/tenonrail-plan-suite-keep.cjs'))
      && /checkSuiteIterate/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-507/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /08k 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-506 拆句晚到先对屏上 id',
    /拆句晚到的 `repush` 必须先对屏上/.test(std)
      && /§4\.2-506/.test(std)
      && missJs.indexOf('if (sid && tid && sid !== tid)') >= 0
      && missJs.indexOf('nCue > skipMeta') >= 0
      && missJs.indexOf('cuesFromTrack(track, 20)') >= 0
      && missJs.indexOf('if (nCue > skipMeta) repush(track); /* paintNow */') >= 0
      && !/^\s*repush\(track\); \/\* paintNow \*\//m.test(missJs)
  );
  pass(
    '规范 §4.2-424 加条款须有新增拦截，三件不进条款',
    /没有新增拦截却往规范加必读条款/.test(std)
      && /命中记录不建/.test(std)
      && /整页冒烟不进规范/.test(std)
      && /摘要不写成条款/.test(std)
      && /free-id/.test(std)
      && /方案追溯只读各方案文首/.test(std)
      && /§4\.2-424/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /05s 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /08v 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /举一反三/.test(std)
      && /只检索「举一反三」/.test(std)
      && /吸收的是思路/.test(std)
      && /禁止只锁当轮那一句/.test(std)
      && /同类/.test(std)
      && /下一份仍会漏若/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /按宽了写/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /禁止先写本方案词/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /漏因类：把/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && /按宽了写/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && /窄句不准写/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && /换链/.test(readRel(root, '.cursor/rules/plan-write-shell.mdc'))
      && /换链/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /换链/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && /窄句不准写/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /窄句不准写/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && !/把窄改宽/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && !/禁止靠 --check 拦窄/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && !/宽窄不进闸/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
  );
  pass(
    '规范 §4.2-421 开工前查漏禁止照搬邻居触发',
    /开工前查漏七类全触发/.test(std)
      && /若本方案改/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /默认未触发/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /needsKickoffProve/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /needsKickoffO/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /needsKickoffP/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /对照或排除/.test(readRel(root, 'scripts/lib/tenonrail-plan-kickoff.cjs'))
      && /不适用七类/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /不改，本轮不涉及/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /needsNounSkip/.test(readRel(root, 'scripts/lib/tenonrail-plan-chain.cjs'))
      && /§4\.2-421/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /05p 起/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-417 isLive 不准把随机池打成 Direct',
    /isLive 凡 pri≥2 就直通/.test(std)
      && /sc === 'random'/.test(readRel(root, 'content/js/tenonrailPageDirectFetch.js'))
      && !/n >= 2/.test(readRel(root, 'content/js/tenonrailPageDirectFetch.js'))
      && /liveRandom/.test(readRel(root, 'regression/local/page-live-direct.cjs'))
      && /SdyFetchLane\.run\(poolUrl, 2/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
  );
  pass(
    '规范 §4.2-411 当前页 JSON 不准进 MAX=4 排队',
    /把正在看的页 JSON 推进 MAX=4 排队/.test(std)
      && /page-live-direct/.test(readRel(root, 'regression/run.cjs'))
      && /当前页直通与空闲预取/.test(readRel(root, 'docs/鲁班锁-当前页直通与空闲预取实施方案.md'))
      && /SdyPageDirectFetch\.run/.test(readRel(root, 'docs/鲁班锁-当前页直通与空闲预取实施方案.md'))
      && /tenonrailHomePageLoad/.test(readRel(root, 'docs/鲁班锁-当前页直通与空闲预取实施方案.md'))
      && /isLive/.test(readRel(root, 'regression/local/page-live-direct.cjs'))
      && /tenonrailHomePageLoad\.js/.test(readRel(root, 'regression/local/page-live-direct.cjs'))
  );
  pass(
    '规范 §4.2-413 直通 liveN 占连接且发现 scope 为 discover',
    /直通不进 fly 预取灌满 HTTP/.test(std)
      && /function liveN/.test(readRel(root, 'content/js/tenonrailPageDirectFetch.js'))
      && /function occ/.test(readRel(root, 'content/js/tenonrailFetchLaneReserve.js'))
      && /pending\(url\)/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
      && /addEventListener\('abort'/.test(readRel(root, 'content/js/tenonrailAbortFetch.js'))
      && /'discover'/.test(readRel(root, 'content/js/discoverRank.js'))
  );
  pass(
    '规范 §4.2-414 pending 非缓存且 liveN 结算才减',
    /pending 变第二套缓存/.test(std)
      && /function run\(url, pri, start, scope\) \{/.test(readRel(root, 'content/js/tenonrailPageDirectFetch.js'))
      && !/bag\[sc\] = \[\]/.test((function () {
        var d = readRel(root, 'content/js/tenonrailPageDirectFetch.js');
        return d.slice(d.indexOf('function abortScope'), d.indexOf('global.SdyPageDirectFetch'));
      })())
      && /hit\.ctrl\.signal\.aborted/.test(readRel(root, 'content/js/tenonrailFetchLanePending.js'))
      && !/D\.abortScope\(prev\)/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
      && /focusScope = next/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
  );
  pass(
    '规范 §4.2-410 未上传 APK 禁止 ota 先升 latest 壳号',
    /未上传 APK 就把 latest version_code 升上去/.test(std)
      && /assert_oss_apk/.test(readRel(root, 'scripts/deploy-orchestrator.cjs'))
      && /assert-oss-apk-head\.cjs/.test(readRel(root, 'scripts/deploy-orchestrator.cjs'))
      && /禁止 ota-only 先把 latest 写成这个号/.test(readRel(root, 'scripts/assert-oss-apk-head.cjs'))
  );
  pass(
    '规范 §4.2-401 打开列表不预拉邻页',
    /点播放列表很慢、邻页预拉等车道/.test(std)
      && /silent && i > 0/.test(readRel(root, 'content/player-shell/miniPlayerBar.js'))
      && /playlist-list-warm/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-402 OpenPin 剪短 pin 不抬基线',
    /free-id 拆 var 把 OpenPin 抬过基线/.test(std)
      && /var btn = tabs\.querySelector/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPinGate.js'))
      && !/var i, btn, on/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPinGate.js'))
      && /#mini-queue-tabs/.test(readRel(root, 'content/player-shell/tenonrailPlaylistOpenPinGate.js'))
  );
  pass(
    '规范 §4.2-398 点列表另一首须 playAt 前 setQueue',
    /点播放列表另一首仍播上一首/.test(std)
      && /this\.submitQueue\(q, index(?:, [^)]*)?\)/.test(readRel(root, 'content/js/tenonrailPlaylistPickCut.js'))
      && /q\.length > 1/.test(readRel(root, 'content/js/tenonrailPlaylistPickCut.js'))
      && /tenonrailPlaylistPickCut\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && /playlist-list-warm/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-397 开着列表点一首不整表白屏',
    /开着播放列表点一首立刻白屏/.test(std)
      && /function shouldWipeSheet\(queueOpen, prevKey, nextKey, host\)/.test(readRel(root, 'content/player-shell/tenonrailPlaylistSheetKeep.js'))
      && /var wipe = !queueOpen/.test(readRel(root, 'content/player-shell/tenonrailPlaylistSheetKeep.js'))
      && /SdyPlaylistSheetKeep\.shouldWipeSheet\(queueOpen, lastTabKey, key, queueTrack\)/.test(readRel(root, 'content/player-shell/miniPlayerBar.js'))
      && /key !== lastTabKey && !queueOpen/.test(readRel(root, 'content/player-shell/miniPlayerBar.js'))
      && !/if \(key !== lastTabKey\) \{/.test(readRel(root, 'content/player-shell/miniPlayerBar.js'))
      && /playlist-list-warm/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-396 清单循环变量须单独声明',
    /清单增量 comma var 被当成未声明/.test(std)
      && /for \(var i = 0/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
      && !/var i, it/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
      && /free-id/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-395 清单本地增量且绑定漏口',
    /清单每次 around 打 100/.test(std)
      && /SdyCatalogIndex/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
      && /catalog-index\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /ids_only/.test(readRel(root, 'includes/media/user_works_index_get.php'))
      && /tenonrailUserSendLibraryGet/.test(readRel(root, 'api/library/history.php'))
      && /tenonrailUserSendLibraryGet/.test(readRel(root, 'api/library/favorites.php'))
      && /wrapSignedFresh/.test(readRel(root, 'content/js/tenonrailPlayBindWrap.js'))
      && /wrapDoPrepare/.test(readRel(root, 'content/js/tenonrailPlayBindWrap.js'))
      && /tenonrailPlayBindWrap\.js/.test(readRel(root, 'content/version-lists/js-07-sync-library.php'))
      && /tenonrailCatalogIndex\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /wrapAround/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
      && !/ota-manifest/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
  );
  pass(
    '规范 §4.2-404 本地邻窗找不到当前曲须打 around',
    /本地邻窗找不到当前曲仍画前 20/.test(std)
      && /id \? null/.test(readRel(root, 'content/js/tenonrailCatalogIndex.js'))
      && /bind-catalog-index/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-394 点播 work_id 必须绑声音',
    /搜索点播标题对、声音是另一篇/.test(std)
      && /SdyPlayBindTrack\.apply/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /url-mismatch/.test(readRel(root, 'content/js/tenonrailPlayBindTrack.js'))
      && /heard-alien/.test(readRel(root, 'content/js/tenonrailPlayBindTrack.js'))
      && /tenonrailPlayBindTrack\.js/.test(readRel(root, 'content/version-lists/js-07-sync-library.php'))
      && /play-bind-track/.test(readRel(root, 'regression/run.cjs'))
      && /innerMiss\.apply/.test(readRel(root, 'content/js/tenonrailPlayBindTrack.js'))
      && /innerCut\.apply/.test(readRel(root, 'content/js/tenonrailPlayBindTrack.js'))
  );
  pass(
    '规范 §4.2-390 行为表已完整即冻结合同',
    /行为表只登记不冻结，完整块被改表盖掉/.test(std)
      && /已完整就是冻结合同/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /冻结表不是单元测试/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /\| 冻结 \|/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /冻结行例外/.test(readRel(root, '.cursor/rules/behavior-table-daily.mdc'))
      && /behavior-table-freeze/.test(readRel(root, 'regression/run.cjs'))
      && /完整冻未完整不冻/.test(readRel(root, 'regression/local/behavior-table-freeze.cjs'))
  );
  pass(
    '规范 §4.2-389 方案回退 388 须覆盖节',
    /方案回退 388 不写覆盖仍绿/.test(std)
      && /STRIP_RANDOM/.test(readRel(root, 'scripts/lib/tenonrail-plan-keep.cjs'))
      && /held = false/.test(readRel(root, 'scripts/lib/tenonrail-plan-keep.cjs'))
      && /开池 n=1/.test(readRel(root, 'scripts/lib/tenonrail-plan-keep.cjs'))
      && /关层必/.test(readRel(root, 'scripts/lib/tenonrail-plan-keep.cjs'))
      && /随机页开页自选下一首实施方案/.test(readRel(root, 'scripts/lib/tenonrail-plan-keep.cjs'))
      && /keep 收开页回退/.test(readRel(root, 'regression/local/random-open-pick-next.cjs'))
  );
  pass(
    '规范 §4.2-378 卡片预取 pri 2 + 干等 3200 + 10 格并列鉴权',
    /卡片预取 pri 2 \+ 干等 3200 \+ 10 格并列鉴权/.test(std)
      && /lanePri:\s*0,\s*laneScope:\s*'prefetch'/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && !/lanePri:\s*2,\s*laneScope:\s*'prefetch'/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /function workFromKey/.test(readRel(root, 'content/js/tenonrailFetchLaneWorkKey.js'))
      && /function workFromKey/.test(readRel(root, 'content/js/tenonrailFetchLaneStale.js'))
      && /tenonrailFetchLaneWorkKey\.js/.test(readRel(root, 'content/version-lists/js-04-messages.php'))
      && /sameWork/.test(readRel(root, 'content/js/tenonrailFetchLaneLeave.js'))
      && !/Date\.now\(\) - t0 > 3200/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && /Math\.min\(2, n\)/.test(readRel(root, 'content/js/tenonrailAheadBatch.js'))
      && /lane-three-kind/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-374 论证禁止把真机当函数走完',
    /论证禁止把真机当函数走完/.test(std)
      && /checkWalk/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /真机再看/.test(readRel(root, 'scripts/lib/tenonrail-plan-walk.cjs'))
      && /checkWalk/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /holdLivePush/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
  );
  pass(
    '规范 §4.2-371 点播窗漏当前 id / 同 URL 早退 / 验槽只读引擎',
    /点播窗漏当前 id \/ 同 URL 早退 \/ 验槽只读引擎/.test(std)
      && /idxs\.push\(cur\)/.test(readRel(root, 'content/js/tenonrailAheadWant.js'))
      && /idxs\.push\(cur\)/.test(readRel(root, 'content/js/tenonrailAheadStage.js'))
      && /SdyEnginePrepareSame\.shouldReuse/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /getLyricsState/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /progressOnWant/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /cut-want-window/.test(readRel(root, 'regression/run.cjs'))
      && !/skipClicked/.test(readRel(root, 'content/js/tenonrailAheadBuffer.js'))
  );
  pass(
    '规范 §4.2-369 出声去字幕后 onNext 不补拉当前和下一首',
    /出声去字幕后 onNext 不补拉当前和下一首/.test(std)
      && /prefetchNextLyrics/.test(readRel(root, 'content/js/tenonrailNextLane.js'))
      && /include_lyrics=1/.test(readRel(root, 'content/js/tenonrailLyricNextPrefetch.js'))
      && /tenonrailLyricNextPrefetch\.js/.test(readRel(root, 'content/version-lists/js-02-native-player.php'))
      && /still-prev/.test(readRel(root, 'content/js/tenonrailLyricPaintRepush.js'))
      && /javaCueN/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeJavaCue.java'))
      && !/include_lyrics/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js'))
  );
  pass(
    '规范 §4.2-359 加速出声链闸只锁接线字样',
    /加速出声链闸只锁接线字样/.test(std)
      && /static void insertAfter\(/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyInsertAfter.java'))
      && /function keepSource\(wantId,\s*tidNow\)/.test(readRel(root, 'content/player-shell/tenonrailKeepSource.js'))
      && /SdyKeepSource\.keepSource/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /SdyKeepSource\.pageKeep/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /function ownerTimed\(track\)/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && /if \(srtReady && packedWanted\)/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && /fillTrackLyrics\(w,\s*index\)/.test(readRel(root, 'content/js/tenonrailPlayWork.js'))
      && /armEngine:\s*0/.test(readRel(root, 'content/js/homeWorkGridItem.js'))
      && /armEngine:\s*1/.test(readRel(root, 'content/js/homeWorkGridItem.js'))
      && /opts\.armEngine !== 0 && opts\.armEngine !== false/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js') + readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /if \(arm\) laneBag\.cardLane = 1/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && /priorStart\.call\(null,\s*item,\s*opts\)/.test(readRel(root, 'content/js/tenonrailMissWait.js'))
      && /tidNow === wantId \? 3200 : 200/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /function tenonrailListAttachSignedPlayUrl/.test(readRel(root, 'includes/sdy_list_signed_url.php'))
      && /活路 paintPrefetch/.test(readRel(root, 'regression/local/play-full-speed.cjs'))
      && /活路 keepSource/.test(readRel(root, 'regression/local/play-full-speed.cjs'))
      && /MissWait 透传 opts/.test(readRel(root, 'regression/local/play-start-speed.cjs'))
      && /缺省按下进引擎/.test(readRel(root, 'regression/local/play-slow-repair.cjs'))
      && /play-full-speed/.test(readRel(root, 'regression/run.cjs'))
      && /play-start-speed/.test(readRel(root, 'regression/run.cjs'))
      && /play-slow-repair/.test(readRel(root, 'regression/run.cjs'))
  );

  pass(
    '规范 §4.2-342 出声字幕超过 500 毫秒才记慢',
    /出声字幕慢于 1\.5 秒才入库/.test(std)
      && /total < 500/.test(readRel(root, 'content/js/tenonrailPlayWorkSettle.js'))
      && /blockMs'\) >= 500/.test(readRel(root, 'content/js/tenonrailLyricBindReport.js'))
      && /loadMs < 500/.test(readRel(root, 'content/js/tenonrailRandomSkipLoad.js'))
  );
  pass(
    '规范 §4.2-341 预取须到 ready 与点击前字幕',
    /预取只签地址，点下去才缓冲/.test(std)
      && /SdyPrefetchReady/.test(readRel(root, 'content/js/tenonrailPrefetchReady.js'))
      && /tidNow === wantId \? 3200 : 200/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /play-start-speed/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-340 同一 cuesKey 早退槽仍空',
    /同一 cuesKey 早退，槽仍空/.test(std)
      && /!cues\.isEmpty\(\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyLyricCues.java'))
      && /刀C 槽空不早退/.test(readRel(root, 'regression/local/player-cut-repush-empty.cjs'))
  );
  pass(
    '规范 §4.2-305 标改上帝类须先拆再正式开',
    /正式刀标改上帝类|先拆一刀留出空间/.test(std)
      && /function checkGodRoom/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && /needsGodRoom/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && /checkGodRoom\(md\)/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-305|4\.2-305/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
  );
  const gVer72 = readRel(root, 'mobile/android/app/build.gradle');
  const pVer72 = readRel(root, 'includes/tenonrail_app_version.php');
  const ironVer72 = readRel(root, 'regression/local/iron-rules.cjs');
  const gCode72 = (gVer72.match(/versionCode\s+(\d+)/) || [])[1] || '';
  const gName72 = (gVer72.match(/versionName "([^"]+)"/) || [])[1] || '';
  pass(
    '规范 §4.2-72 壳号与铁证闸一致',
    /升壳号后铁证闸仍锁旧号/.test(std)
      && !!gCode72
      && !!gName72
      && pVer72.indexOf("'version_name' => '" + gName72 + "'") >= 0
      && pVer72.indexOf("'version_code' => " + gCode72) >= 0
      && ironVer72.indexOf('versionCode is ' + gCode72) >= 0
      && ironVer72.indexOf('versionName is ' + gName72) >= 0
  );
  pass(
    '规范 §4.2-73 状态栏不垫标题',
    /标题垫进状态栏/.test(std)
      && /--tenonrail-sat/.test(readRel(root, 'content/css/login-modal.css'))
      && cssRules(readRel(root, 'content/css/login-modal.css') || '').has('.login-modal.is-register .login-box',
        { padding: /--tenonrail-sat/ }, '')
      && /status-bar-inset/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-74 退出不拉回旧个人中心',
    /退出后又画回上一份个人中心/.test(std)
      && /__tenonrailLogoutGen/.test(readRel(root, 'content/js/native/native-accounts.js'))
      && /tenonrail-auth-changed', function \(\) \{\s*box\.paintLoggedOutProfile\(\);\s*\}\);/.test(readRel(root, 'content/js/content-app.js'))
  );
  pass(
    '规范 §4.2-90 L1 冒充 L2',
    /L1 冒充 L2|接线锁冒充完工|半截方案须点名后续/.test(std)
      && /verdictOpenedSuite/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /analyzeSuiteL2/.test(readRel(root, 'scripts/lib/tenonrail-plan-l2.cjs'))
      && /strongForbid/.test(readRel(root, 'scripts/lib/tenonrail-plan-l2.cjs'))
      && /plan-l2-hardening/.test(readRel(root, 'regression/run.cjs'))
      && /半截/.test(readRel(root, 'docs/鲁班锁-切曲无缝实施方案.md'))
      && /后续见/.test(readRel(root, 'docs/鲁班锁-切曲无缝实施方案.md'))
  );
  pass(
    '规范 §4.2-91 随机 live 邻窗',
    /随机 live 预签 depth0|列表 per_page100 假居中/.test(std)
      && (/depth: depth, kind: 'soft'/.test(readRel(root, 'content/js/tenonrailRandomSkip.js'))
        || /depth: 1, kind: 'soft'/.test(readRel(root, 'content/js/tenonrailRandomSkip.js')))
      && aheadPair(readRel(root, 'content/js/tenonrailAheadBuffer.js'), readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && !/earlySeq = !pf\.live &&/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
      && /gapMs|heardMs/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /around_id/.test(readRel(root, 'api/content/works.php'))
      && /tenonrailFetchWorksWindow/.test(readRel(root, 'includes/media/works_around.php'))
      && /works_around\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /SdyMiniPlaylistWindow/.test(readRel(root, 'content/player-shell/miniPlaylistWindow.js'))
      && /player-cut-window/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-92 seek tid 已切不空等 ready',
    /seek 已切 tid 仍空等 ready/.test(std)
      && /tidFast/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /tidNow === wantId/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
  );
  pass(
    '规范 §4.2-93 miss 满队让位 + 早预签',
    /切曲全 miss|addNext 满队静默丢/.test(std)
      && /removeMediaItem/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && !/getMediaItemCount\(\) >= 3/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /t >= 0\.4/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
      && /primeEngineNext/.test(readRel(root, 'content/js/tenonrailRandomSkip.js'))
      && !/addThenSeek/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
  );
  pass(
    '规范 §4.2-94 禁止 miss 冒充当前曲 seek',
    /miss→addNext 当前曲|假 seek 命中→首页播不了/.test(std)
      && !/addThenSeek/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && /st\.ready === true/.test(readRel(root, 'content/player-shell/nativePlaylist.js'))
      && /waitUntilNativeTrack/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
      && !/tidNow === wantId && !readyNow\) \{\s*return runPrepCut/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
  );
  pass(
    '规范 §4.2-95 关随机释放车道',
    /关随机后仍占坑挡首页鉴权/.test(std)
      && /function abortForHigh/.test(readRel(root, 'content/js/tenonrailFetchLaneLeave.js'))
      && /reason: 'release'/.test(readRel(root, 'content/js/tenonrailFetchLaneLeave.js'))
      && /SdyFetchLane\.release\('random'\)/.test(readRel(root, 'content/js/tenonrailRandomPageLeave.js'))
      && /D\.admit/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /function run\(url, start\)/.test(readRel(root, 'content/js/tenonrailPlayDirectFetch.js'))
      && /SdyFetchLane\.run\(url, 1, start, 'random'\)/.test(readRel(root, 'content/js/tenonrailRandomPoolFetch.js'))
  );
  pass(
    '规范 §4.2-96 切曲前方缓冲',
    /切曲前方无缓冲/.test(std)
      && aheadPair(readRel(root, 'content/js/tenonrailAheadBuffer.js'), readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && !/只保留当前曲，再挂下一首/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /laneScope: 'prefetch'/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /SdyAheadBuffer\.fillNative/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
  );
  pass(
    '规范 §4.2-99 seek 命中未就绪先短等',
    /seek 命中且 ready=0 立刻整首 prepare/.test(std)
      && /waitUntilNativeTrack/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
  );
  pass(
    '规范 §4.2-98 无铁证必须加探针',
    /无铁证仍改行为，或不加探针/.test(std)
      && /checkIronRoot/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /无铁证必须写加探针/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-103 随机关钮不被藏栏冲成 8dp',
    /随机关钮垫了 inset 又被藏状态栏冲成 8dp/.test(std)
      && !/usesRandomChrome\(\)\) \{\s*return true;/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java'))
      && /cutTopPx/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyTopPad.java'))
  );
  pass(
    '规范 §4.2-104 短进度拼音钮竖屏火',
    /短进度不同行 \/ 拼音钮 GONE \/ 竖屏壁炉复用旧火/.test(std)
      && /parkGoneChrome\(extra\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyProgressRow.java'))
      && /canPy\) \{\s*pyBtn\.setVisibility\(View\.VISIBLE\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyLyricChromeBind.java'))
      && /plate\.getParent\(\) == dest && land/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java'))
      && !/land \|\| \(nextPath/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java'))
  );
  pass(
    '规范 §4.2-105 朗读我读钮与同 id 必 prepare',
    /朗读保存后无我读钮 \/ 列表点录音仍播原声/.test(std)
      && /playbackSource \|\| 'work'\) === 'myRead'/.test(readRel(root, 'content/player-shell/nativePlaylist.js'))
      && /function leave\(ctx\)[\s\S]{0,900}syncMyReadFab/.test(readRel(root, 'content/player-shell/tenonrailPlayerReadAloud.js'))
  );
  pass(
    '规范 §4.2-106 副钮最新录音与跟读仍显',
    /跟读\/朗读藏副钮；副钮播粘性旧 take；列表不带 takeId/.test(std)
      && /myRead: counting \? false : has/.test(readRel(root, 'content/player-shell/tenonrailMyReadFabSync.js'))
      && /playTake\(latest\)/.test(readRel(root, 'content/player-shell/tenonrailPlayerMyRead.js'))
      && /data\.latest_id/.test(readRel(root, 'content/player-shell/tenonrailPlayerMyRead.js'))
      && /setPlaybackSource\('myRead', takeOpt\)/.test(readRel(root, 'content/js/tenonrailPlayWork.js'))
      && !/&& !followOn/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyMyReadChromePart.java'))
  );
  pass(
    '规范 §4.2-107 广场投稿封面',
    /发现会员投稿封面用库里裸 tu/.test(std)
      && /tenonrailWorkCoverUrl\(/.test(readRel(root, 'includes/sdy_square_share_feed_rows.php'))
      && /coverEmpty/.test(readRel(root, 'content/js/discoverSquareFill.js'))
  );
  pass(
    '规范 §4.2-112 播放进度页内勾选',
    /播放进度用系统下拉浮层/.test(std)
      && /profile-progress-keep-overlay/.test(readRel(root, 'content/profile-progress-keep-pick.php'))
      && /data-keep/.test(readRel(root, 'content/profile-progress-keep-pick.php'))
      && /progress-keep-state/.test(readRel(root, 'content/profile-progress-keep-row.php'))
      && !/<select/.test(readRel(root, 'content/profile-progress-keep-row.php'))
      && /profile-progress-keep/.test(readRel(root, 'content/js/tenonrailProgressKeep.js'))
      && /profile-progress-keep-pick\.php/.test(readRel(root, 'content/profile-playback-rest.php'))
  );
  pass(
    '规范 §4.2-113 发现列表返回上移播放全部',
    /发现列表返回钮占工具栏左/.test(std)
      && /discover-list-top/.test(readRel(root, 'content/discover-list-wrap.php'))
      && /btn-discover-play-all/.test(readRel(root, 'content/discover-list-wrap.php'))
      && /playAll:\s*true/.test(readRel(root, 'content/js/discoverListChrome.js'))
      && /discover-list-chrome/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-116 已开刀须实现审计',
    /开完刀未做实现审计/.test(std)
      && /checkImplAudit/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /plan-impl-audit/.test(readRel(root, 'regression/run.cjs'))
      && /实现审计/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
  );
  pass(
    '规范 §4.2-117 自选先开层',
    /自选菜单 fetch 完才 is-open/.test(std)
      && /showMenuShell/.test(readRel(root, 'content/js/tenonrailRandomPick.js'))
  );
  pass(
    '规范 §4.2-153 自测必须跑函数',
    /方案写了光圈却只画了光晕/.test(std)
      && /checkRun/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && (function () {
        const run = require(path.join(root, 'scripts/lib/tenonrail-plan-run.cjs'));
        const thin = [
          '文档版本：2026-09-26a',
          '## 已拍板',
          '| # | 人原句 | 落实 |',
          '| --- | --- | --- |',
          '| 1 | 唱片 | 画 `ring` 和 `halo` |',
          '## 自测回归',
          '| # | 目标赋值 | 禁止的错赋值 | 套件 |',
          '| --- | --- | --- | --- |',
          '| 1 | 有光 | 禁止缺 | regression/local/random-cue-run.cjs |',
        ].join('\n');
        const bad = run.checkRun(thin);
        const old = run.checkRun(thin.replace('2026-09-26a', '2026-09-25q'));
        return bad.length >= 1 && old.length === 0;
      })()
  );
  pass(
    '规范 §4.2-165 喜欢池前20个关键词时长占比',
    /喜欢池按前20首而不是前20个关键词/.test(std)
      && /count\(\$order\) >= 20/.test(readRel(root, 'includes/sdy_random_like_share_map.php'))
      && !/array_slice\(\$ids, 0, 20\)/.test(readRel(root, 'includes/sdy_random_like_share_items.php'))
  );
  pass(
    '规范 §4.2-164 喜欢池每次加载 items 文件，禁止 throw 改走种子',
    /喜欢池函数修好了，skip 仍可能不加载 items 文件/.test(std)
      && /require_once __DIR__ \. '\/sdy_random_like_share_items\.php'/.test(readRel(root, 'includes/sdy_random_skip.php'))
      && !/catch \(Throwable/.test(readRel(root, 'includes/sdy_random_skip.php').split('sdy_random_pref_items_stagger')[1] || '')
  );
  pass(
    '规范 §4.2-163 喜欢池函数名被挤掉、随机失败不松迷你条',
    /喜欢池函数名被挤掉/.test(std)
      && /function sdy_random_like_share_items/.test(readRel(root, 'includes/sdy_random_like_share_items.php'))
      && /sdy_random_like_share_items\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /__tenonrailHoldMiniBar = 0;[\s\S]{0,120}pool-empty/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
  );
  pass(
    '规范 §4.2-176 安装包链接绕过安装插座',
    /安装包链接绕过安装插座/.test(std)
      && /function openExternalUrl\(url, fileName\) \{\s*if \(!\(global\.SdyInstallSocket && global\.SdyInstallSocket\.installSocket\(\) === 1\)\) return Promise\.resolve\(\);/.test(readRel(root, 'content/js/tenonrailApkGate.js'))
  );
  pass(
    '规范 §4.2-175 蓝兔写在入账文件，下载不经插座',
    /蓝兔写在入账文件，下载不经插座/.test(std)
      && /function tenonrail_pay_start_lantu/.test(readRel(root, 'includes/tenonrail_pay_lantu.php'))
      && !/ltzf\.cn/.test(readRel(root, 'includes/tenonrail_pay_core.php'))
      && /SdyPaySocket\.paySocket\(\)/.test(readRel(root, 'content/js/vipIntroModule.js'))
      && /SdyInstallSocket\.installSocket\(\)/.test(readRel(root, 'content/js/tenonrailApkGate.js'))
  );
  pass(
    '规范 §4.2-220 随机页已赞保持白，搜索空结果要写字',
    /随机页已赞和收藏绑在同一条红上/.test(std)
      && /body\.tenonrail-mode-random \.panel-player #full-btn-like i/.test(readRel(root, 'content/css/player-modes.css'))
      && modeRules.has('body.tenonrail-mode-random .panel-player #full-btn-like i', { color: '#fff' }, '')
      && /Integer\.valueOf\(WHITE\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /back\.hidden = !on/.test(readRel(root, 'content/js/searchPage.js'))
      && /only-right-nav/.test(readRel(root, 'content/css/content-app.css'))
      && /state\.searchGroups\.yuanwen/.test(readRel(root, 'content/js/searchPage.js'))
  );
  pass(
    '规范 §4.2-230 切曲停旧声随机开页不候 playP',
    /切曲不先停旧声还在响/.test(std)
      && /SdyMiniPaintNow\.loadMiss/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
      && /core\.pause\(\)/.test(readRel(root, 'content/js/tenonrailMiniPaintNow.js'))
      && /function kickPage/.test(readRel(root, 'content/js/tenonrailRandomFinishOpen.js'))
      && /SdyRandomFinishOpen\.go/.test(readRel(root, 'content/js/tenonrailActCommit.js'))
  );
  pass(
    '规范 §4.2-232 历史空种子装条且迷你条贴底栏',
    /表上已写的迷你条能力被删仍绿/.test(std)
      && /showBar\(items\[0\]\)/.test(readRel(root, 'content/js/tenonrailHomeWarmPull.js'))
      && /bottom: calc\(56px \+ var\(--tenonrail-sab\)\)/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('.mini-player', { bottom: 'calc(56px + var(--tenonrail-sab))' }, '')
  );
  pass(
    '规范 §4.2-236 第二只没就绪不准整首 playAt',
    /第二只没就绪就整首 playAt/.test(std)
      && /adoptWhenReady/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && /playAt\(0, \{ force: true \}\)/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && /postDelayed/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandbyTake.java'))
      && /function playQueuedNext/.test(readRel(root, 'content/js/tenonrailQueuedNext.js'))
      && /function restoreMiniTitle/.test(readRel(root, 'content/js/tenonrailRestoreMiniTitle.js'))
  );
  pass(
    '规范 §4.2-235 窗深两端同号',
    /窗深锁死 3 会挡住十首进引擎/.test(std)
      && aheadPair(readRel(root, 'content/js/tenonrailAheadBuffer.js'), readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /Math\.min\(10, 100 - items\.length\)/.test(readRel(root, 'content/js/tenonrailRandomRefill.js'))
      && /aheadPair/.test(readRel(root, 'regression/local/player-seq-prefetch.cjs'))
  );
  pass(
    '规范 §4.2-234 问题格不写维修记录',
    /问题格里写维修记录/.test(std)
      && /已经解决掉，就只写「无」/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /出声与关页维修/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && !/无。出声与关页维修/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
  );
  pass(
    '规范 §4.2-233 未完整的行为表块不准开工',
    /未完整的行为表块直接开工/.test(std)
      && /开工前先查目录完成度/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /\| 完成度 \|/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /function checkBehaviorDir/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /needsBehaviorDir/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-237 预修改判定进方案闸',
    /复杂横切不开预修改/.test(std)
      && /judgePreMod/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
      && /checkPreMod/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /预修改：启动/.test(readRel(root, 'docs/鲁班锁-免费版剥离付费实施方案.md'))
      && /§4\.2-237/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
  );
  pass(
    '规范 §4.2-238 双频道旁路权益与 flag 部署粘住',
    /双频道开刀后只锁主播放闸/.test(std)
      && /channel-sticky/.test(readRel(root, 'docs/鲁班锁-免费版剥离付费实施方案.md'))
      && /tenonrail_listing_free\.flag/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /tenonrail_listing_free\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /SdyVipGate/.test(readRel(root, 'content/js/playerDocExport.js'))
      && /\$tenonrailListingFree/.test(require('../lib/index-src.cjs').bundle())
      && /btn-generate-redeem/.test(require('../lib/index-src.cjs').bundle())
      && /channelSticky|channel-sticky/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
      && /延续本态/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
  );
  pass(
    '规范 §4.2-239 剥离涨行剪零件后锁跟新路径',
    /锁仍指上帝类里的旧 HTML/.test(std)
      && /profile-vip-overlay\.php/.test(readRel(root, 'regression/locks/app-shell-debt.cjs'))
      && /listingDocExportForbidden/.test(readRel(root, 'regression/locks/player-web-debt.cjs'))
      && /listing_refuse/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
      && /partials/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
      && /listingRefusePayApiBootstrap/.test(readRel(root, 'api/_session.php'))
      && /listingDocExportForbidden/.test(readRel(root, 'api/get-doc-export.php'))
  );
  pass(
    '规范 §4.2-240 口令切换免费/付费必须打壳',
    /口令切免费\/付费只写 flag 或仍允许只热更/.test(std)
      && /switch-apk/.test(readRel(root, 'docs/鲁班锁-免费版剥离付费实施方案.md'))
      && /switch-apk/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
      && /deploy:fast/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && !/下一步.*ota-only/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && /禁止只 ota-only/.test(readRel(root, 'scripts/ship-listing-mode.cjs'))
      && /2026-10-14e/.test(std)
  );
  pass(
    '规范 §4.2-595 付费导出不得 if-require 包购买浮层',
    /付费 App 用 listingFree if 包 require 浮层/.test(std)
      && !/if\s*\(\s*!\$tenonrailListingFree\s*\)\s*require/.test(readRel(root, 'content/partials/profile-overlays/works.php'))
      && /profile-vip-overlay\.php/.test(readRel(root, 'content/partials/profile-overlays/works.php'))
      && /"\s*\+?\s*listing_free"?\s*:\s*false}|"listing_free":false};<\/script>/.test(readRel(root, 'scripts/content-export-html.cjs'))
      && !/listingFreeExport\(\)\s*\?/.test(readRel(root, 'scripts/content-export-html.cjs'))
      && /hasOwnProperty\.call\(boot, 'listing_free'\)/.test(readRel(root, 'content/js/tenonrailListingFreePaint.js'))
      && /vip overlay require must not be wrapped/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
  );
  pass(
    '规范 §4.2-241 免费频道远程冒烟认 pay 404',
    /免费频道已上线，远程冒烟仍锁付费入口 200/.test(std)
      && /freeExpect404/.test(readRel(root, 'regression/manifests/api-smoke-endpoints.cjs'))
      && /readListingFree/.test(readRel(root, 'regression/remote/api-smoke.cjs'))
      && /free-channel HTTP 404/.test(readRel(root, 'regression/remote/api-smoke.cjs'))
  );
  pass(
    '规范 §4.2-242 免费到期剥离与随机关页还播放格',
    /免费频道仍露到期；随机关页迷你条装随机曲/.test(std)
      && /listingFree\(\) \? '' : tenonrail_profile_vip_expire_text/.test(readRel(root, 'includes/sdy_app_state.php'))
      && /empty-play/.test(readRel(root, 'content/js/tenonrailPlaySlotsPark.js'))
      && /c\.track = null/.test(readRel(root, 'content/js/tenonrailPlaySlotsPark.js'))
      && /expire: false/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
  );
  pass(
    '规范 §4.2-243 免费法律页与 VIP 角标死角',
    /免费频道法律页仍写付费\/兑换；作品 VIP 角标与头像下 VIP 仍露/.test(std)
      && !/本频道不提供付费会员/.test(readRel(root, 'legal/privacy.html'))
      && !/不接入蓝兔支付/.test(readRel(root, 'legal/privacy.html'))
      && !/开通会员时记录订单号/.test(readRel(root, 'legal/privacy.html'))
      && /开通会员时记录订单号/.test(readRel(root, 'legal/paid/privacy.html'))
      && /高级会员等套餐通过蓝兔支付/.test(readRel(root, 'legal/paid/terms.html'))
      && !/高级会员等套餐通过蓝兔支付/.test(readRel(root, 'legal/terms.html'))
      && /html\.tenonrail-listing-free \.work-row\.is-vip::after/.test(readRel(root, 'content/css/content-app.css'))
      && /listing_free/.test(readRel(root, 'content/js/tenonrailPersonalHero.js'))
      && /listing_free\.flag/.test(readRel(root, 'regression/local/store-listing-gates.cjs'))
      && /free legal no pay\/redeem/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
  );
  pass(
    '规范 §4.2-244 免费动态用户组不露 VIP',
    /免费频道动态列表仍露高级\/永久 VIP 用户组/.test(std)
      && /listing_free/.test(readRel(root, 'content/js/tenonrailMomentsFeed.js'))
      && /moments must gate VIP user-group on listing_free/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
  );
  pass(
    '规范 §4.2-245 免费推荐官头衔与动态详情用户组',
    /免费频道仍露推荐官头衔与动态\/评论详情 VIP 用户组/.test(std)
      && /listingFreePromo/.test(readRel(root, 'content/js/tenonrailProfileView.js'))
      && /heroPromoterTitle/.test(readRel(root, 'content/js/personal-home/personal-home-init.js'))
      && /html\.tenonrail-listing-free #profile-promoter-title/.test(readRel(root, 'content/css/content-app.css'))
      && /listing_free/.test(readRel(root, 'content/js/momentDetailModule.js'))
      && /free promoter titles \+ moment\/detail level gated/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
  );
  pass(
    '规范 §4.2-246 播放页译文维修',
    /播放页译文：经典点了空画/.test(std)
      && /alignTranslationsToCues/.test(readRel(root, 'content/player-shell/tenonrailLyricsYiwen.js'))
      && /shared\.showTranslation && mods\.toolbar\.computeHasTrans\(\)/.test(readRel(root, 'content/player-shell/lyricsPanel.js'))
      && /img\.style\.filter = ''/.test(readRel(root, 'content/player-shell/mode/shellLyricUi.js'))
      && /int wt = on \? 500 : 400/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java'))
      && /lastYiLine = 1\.5f/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java'))
      && /player-yiwen-repair/.test(readRel(root, 'regression/local/player-yiwen-repair.cjs'))
  );
  pass(
    '规范 §4.2-247 译文进页须先 extract 再 align',
    /译文钮开着且 hasTrans 仍 yiPaintN=0/.test(std)
      && /preparePaintTranslations/.test(readRel(root, 'content/player-shell/tenonrailLyricsYiwen.js'))
      && /preparePaintTranslations/.test(readRel(root, 'content/player-shell/lyricsPanel.js'))
      && /paint fills extract before align/.test(readRel(root, 'regression/local/player-yiwen-repair.cjs'))
  );
  pass(
    '规范 §4.2-248 沉浸切经典拼音宿主',
    /沉浸切经典拼音横排/.test(std)
      && /ensureFullLyricHost/.test(readRel(root, 'content/player-shell/mode/divineCharWrap.js'))
      && /SdyFullLyricHost/.test(readRel(root, 'content/player-shell/mode/fullLyricHost.js'))
      && /ensureLineLyricHost/.test(readRel(root, 'content/player-shell/lyricsPanel.js'))
      && /SdyLyricsPinyinApply/.test(readRel(root, 'content/player-shell/lyricsPinyinApply.js'))
      && /lyric-line\.pinyin-mode \.py-pair/.test(readRel(root, 'content/css/player-lyrics-chazuo.css'))
      && /player-pinyin-host/.test(readRel(root, 'regression/local/player-pinyin-host.cjs'))
  );
  pass(
    '规范 §4.2-249 日常改码写回行为表',
    /日常改码不写回行为表/.test(std)
      && /改了主人看见的行为，必须同提交写回本表/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /不限实施方案/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /日常也写回行为表/.test(readRel(root, '.cursor/rules/behavior-table-daily.mdc'))
      && /alwaysApply:\s*true/.test(readRel(root, '.cursor/rules/behavior-table-daily.mdc'))
      && /改了主人看见的行为却不同提交写回/.test(readRel(root, '.cursor/rules/desk-check-after-change.mdc'))
      && /behavior-table-daily\.mdc/.test(readRel(root, '.cursor/rules/commit-every-change.mdc'))
  );
  pass(
    '规范 §4.2-255 小改动也写回行为表且回主人交代',
    /小改动不改行为表/.test(std)
      && /小改动也要改表/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /回主人必须写「行为表：」写入情况/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /小改动也要改表/.test(readRel(root, '.cursor/rules/behavior-table-daily.mdc'))
      && /回主人必须有「行为表：」一句/.test(readRel(root, '.cursor/rules/behavior-table-daily.mdc'))
      && /小改动也要/.test(readRel(root, '.cursor/rules/desk-check-after-change.mdc'))
      && /小改动也算/.test(readRel(root, '.cursor/rules/commit-every-change.mdc'))
      && /小改动也要改表/.test(readRel(root, 'regression/local/behavior-table-sync.cjs'))
  );
  pass(
    '规范 §4.2-256 动态详情迷你条高于详情层',
    /动态详情盖住迷你条/.test(std)
      && /z-index: 401/.test(readRel(root, 'content/css/tenonrail-chazuo-social.css'))
      && /show-moment-detail #mini-player/.test(readRel(root, 'content/css/tenonrail-chazuo-social.css'))
      && cssRules(readRel(root, 'content/css/tenonrail-chazuo-social.css') || '').has('body.show-moment-detail #mini-player',
        { 'z-index': '401' }, '')
  );
  pass(
    '规范 §4.2-257 首页推荐合集类型抄听单',
    /首页推荐合集\/类型抄成作者 72px/.test(std)
      && /homeHejiTypeRec\.js/.test(readRel(root, 'content/version-lists/js-09-home.php'))
      && /id="home-heji-rec"/.test(require('../lib/index-src.cjs').bundle() + readRel(root, 'content/home-heji-type-strips.php'))
      && /id="home-type-rec"/.test(require('../lib/index-src.cjs').bundle() + readRel(root, 'content/home-heji-type-strips.php'))
      && /home-heji\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /home-type\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
  );
  pass(
    '规范 §4.2-258 首页新横条进 recHScrollerFrom',
    /新首页横条未进 recHScrollerFrom/.test(std)
      && /#home-heji-rec-scroller/.test(readRel(root, 'content/js/homeShell.js'))
      && /#home-type-rec-scroller/.test(readRel(root, 'content/js/homeShell.js'))
  );
  pass(
    '规范 §4.2-267 作者 hidden 必须闭合勿吞后续 CSS',
    /首页 CSS 空/.test(std)
      && /\.home-author-rec\[hidden\]\s*\{\s*display:\s*none;\s*\}/.test(readRel(root, 'content/css/content-app.css'))
      && /author hidden closed/.test(readRel(root, 'regression/local/home-heji-type-rec.cjs'))
  );
  pass(
    '规范 §4.2-266 推荐横条最多12且标签页有无标题条',
    /推荐横条最多 8/.test(std)
      && /tenonrailHomeHejiPick\(\$pdo, 12\)/.test(readRel(root, 'api/library/home-heji.php'))
      && /fetchGujiRec\(12, 'home-ancient-guji-rec'/.test(readRel(root, 'content/js/homeShell.js'))
      && /id="tab-heji-rec"/.test(require('../lib/index-src.cjs').bundle())
      && /id="tab-ticai-rec"/.test(require('../lib/index-src.cjs').bundle())
      && /home-ticai\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /#tab-heji-rec-scroller/.test(readRel(root, 'content/js/homeShell.js'))
      && /id="home-ticai-rec"/.test(require('../lib/index-src.cjs').bundle())
  );
  pass(
    '规范 §4.2-268 推荐体裁只出池禁止 fenlei 顶条',
    /没点推荐体裁/.test(std)
      && /sdy_home_ticai/.test(readRel(root, 'includes/media/ticai_home_query.php'))
      && !/FROM fenlei WHERE name IS NOT NULL/.test(readRel(root, 'includes/media/ticai_home_query.php'))
      && /ticai pool only/.test(readRel(root, 'regression/local/home-dir-rec.cjs'))
  );
  pass(
    '规范 §4.2-269 目录听单作品列表 offset 首包20',
    /详情作品一次拉 100/.test(std)
      && /var FIRST = 20/.test(readRel(root, 'content/js/tenonrailCatalogWorksScroll.js'))
      && /array_key_exists\('offset'/.test(readRel(root, 'includes/media/works_query.php'))
      && !/per_page=100/.test(readRel(root, 'content/js/homeShell.js'))
  );
  pass(
    '规范 §4.2-270 App 冷启动也 switchTab home',
    /冷启动未 persist/.test(std)
      && /SdyWebTabBoot/.test(readRel(root, 'content/js/tenonrailWebTabBoot.js'))
      && /if \(!restored\) restored =/.test(readRel(root, 'content/js/tenonrailContentBoot.js'))
      && /titleAlign/.test(readRel(root, 'content/js/tenonrailHomeRecStripVis.js'))
      && /native cold home still switchTab/.test(readRel(root, 'regression/local/web-app-two-paths.cjs'))
  );
  pass(
    '规范 §4.2-271 横条卡标题居中写在 item 上',
    /App 横条卡标题左对齐/.test(std)
      && /tenonrailHomeRecStripVis\.js/.test(readRel(root, 'content/version-lists/js-09-home.php'))
      && /tenonrailWebTabBoot\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && /只写「同一套 JS \/ 都进了 OTA」不算分写/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /行为表视觉列也要两枝/.test(readRel(root, '.cursor/rules/web-app-two-paths.mdc'))
  );
  pass(
    '规范 §4.2-272 有字幕不得无字幕提示且字幕不等取色',
    /有字幕作品显示无字幕/.test(std)
      && /skipLitePaint/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && /firstN: first \? 20 : 0/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && /riseCompute: 1/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && !/if \(deferHeavy\) \{[\s\S]{0,280}container\.innerHTML = '';/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && /return Promise.resolve\(plug.updateTrack\(fields\)\)\.then\(function \(\) \{/.test(readRel(root, 'content/js/nativePlayerPush.js'))
      && !/Promise\.all\(\[coverP, uiP\]\)/.test(readRel(root, 'content/js/nativePlayerPush.js'))
      && /track\.yuanwen/.test(readRel(root, 'content/js/nativePlayerPush.js'))
      && /function applySplitMissFallback/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-split.js'))
  );
  pass(
    '规范 §4.2-273 行为表一词一行禁止抄执行格',
    /行为表把方案执行格或维修单 extra 当现网登记/.test(std)
      && /不要抄方案执行格/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /## 播放页 · 进页字幕正文/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /不要抄维修单进表/.test(readRel(root, '.cursor/rules/behavior-table-daily.mdc'))
  );
  pass(
    '规范 §4.2-274 lite miss paint-empty 鉴权 12 秒',
    /字幕时有时无、乍看有字播放卡住/.test(std)
      && /nativePlayerCuesPayload\(track, false, 20\)/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && /nCue: nCue/.test(readRel(root, 'content/player-shell/lyricSplitMiss.js'))
      && /paint-empty/.test(readRel(root, 'content/js/tenonrailLyricPaintRepush.js'))
      && /SdyPlayAuthFetch\.run/.test(readRel(root, 'content/js/tenonrailAudioAccess.js'))
      && /12000/.test(readRel(root, 'content/js/tenonrailPlayAuthFetch.js'))
      && /lyricSplitMiss\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /lyricSplitIdle\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
  );
  /* 275 锁 setTrack mem 须 full，须晚于或同刻于 lyricsPanel 产品提交 */
  pass(
    '规范 §4.2-275 未 full 的拆句 mem 不得挡住 fallback',
    /进页先一行标题、等拆句接口才出正文/.test(std)
      && /cached.full && cached.cues && cached.cues.length > 1/.test(readRel(root, 'content/player-shell/lyricsPanel.js'))
      && /setTrack mem 须 full/.test(readRel(root, 'regression/local/player-lyric-stuck.cjs'))
  );
  pass(
    '规范 §4.2-277 进页立刻跟进度不得等 playAt 与拆句 GET',
    /有 SRT 仍先标题等几秒才滚/.test(std)
      && /fillTrackLyrics/.test(readRel(root, 'docs/鲁班锁-进页立刻跟进度滚动实施方案.md'))
      && /prefetchSplit/.test(readRel(root, 'regression/local/player-lyric-scroll.cjs'))
      && /player-lyric-scroll/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-278 列表 80 字不得 skip hydrate',
    /两轮字幕\/译文仍漏/.test(std)
      && /haveCues && haveExtras && haveYinFlag/.test(readRel(root, 'docs/鲁班锁-进页立刻跟进度滚动实施方案.md'))
      && /tenonrailFillTrackLyrics\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && /parseN > 0 && String\(track\.yiwen/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && /tenonrailFillTrackLyrics\.js/.test(readRel(root, 'regression/locks/app-shell-debt.cjs'))
      && /haveCues && haveExtras && haveYinFlag/.test(readRel(root, 'regression/local/player-lyric-scroll.cjs'))
      && /1 AS has_srt/.test(readRel(root, 'regression/local/player-lyric-scroll.cjs'))
  );
  pass(
    '规范 §4.2-279 发现列表零件须进付费穷扫 CORE 表',
    /上帝类剪出列表仍带 is-vip/.test(std)
      && /tenonrailDiscoverWorkList\.js/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
      && /tenonrailDiscoverWorkList\.js/.test(readRel(root, 'docs/鲁班锁-免费版剥离付费实施方案.md'))
      && /listing_free/.test(readRel(root, 'content/js/tenonrailDiscoverWorkList.js'))
      && /is-vip/.test(readRel(root, 'content/js/tenonrailDiscoverWorkList.js'))
  );
  pass(
    '规范 §4.2-280 我的页绘制零件须进付费穷扫 CORE 表',
    /上帝类剪出我的页仍带 btnProfileVip/.test(std)
      && /tenonrailProfileView\.js/.test(readRel(root, 'regression/local/vip-pay-free-strip.cjs'))
      && /tenonrailProfileView\.js/.test(readRel(root, 'docs/鲁班锁-免费版剥离付费实施方案.md'))
      && /listingFreePromo/.test(readRel(root, 'content/js/tenonrailProfileView.js'))
      && /btnProfileVip/.test(readRel(root, 'content/js/tenonrailProfileView.js'))
      && /tenonrailProfileView\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
  );
  pass(
    '规范 §4.2-281 点播零件后字幕闸须改读 tenonrailPlayWork',
    /上帝类剪出点播后字幕闸仍只读 content-app/.test(std)
      && /tenonrailPlayWork\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && /fillTrackLyrics\(w, index\);/.test(readRel(root, 'content/js/tenonrailPlayWork.js'))
      && /playJs/.test(readRel(root, 'regression/local/player-lyric-scroll.cjs'))
      && /tenonrailPlayWork\.js/.test(readRel(root, 'regression/local/hear-now.cjs'))
      && /SdyPlayWork\.attach/.test(readRel(root, 'content/js/content-app.js'))
  );
  pass(
    '规范 §4.2-282 发现进列零件后头像闸须 concat 新文件',
    /上帝类剪出发现进列后头像闸仍只读 content-app/.test(std)
      && /tenonrailDiscoverCatalogOpen\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && /kind=author&id=/.test(readRel(root, 'content/js/tenonrailDiscoverCatalogOpen.js'))
      && /function isPlaceholderAva/.test(readRel(root, 'content/js/tenonrailDiscoverCatalogOpen.js'))
      && /tenonrailDiscoverCatalogOpen\.js/.test(readRel(root, 'regression/locks/discover-author-live-ava.cjs'))
      && /SdyDiscoverCatalogOpen\.attach/.test(readRel(root, 'content/js/content-app.js'))
      && !/kind=author&id=/.test(readRel(root, 'content/js/content-app.js'))
  );
  pass(
    '规范 §4.2-283 播放页收藏零件后赞藏闸须 concat 新文件',
    /上帝类剪出播放页收藏后赞藏闸仍只读 content-app/.test(std)
      && /tenonrailWorkFavBtn\.js/.test(readRel(root, 'content/version-lists/js-12-app-tail.php'))
      && /queueFav/.test(readRel(root, 'content/js/tenonrailWorkFavBtn.js'))
      && /fullBtnFavorite\.addEventListener\('click', toggleCurrentFavorite\)/.test(readRel(root, 'content/js/tenonrailWorkFavBtn.js'))
      && /tenonrailWorkFavBtn\.js/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /SdyWorkFavBtn\.attach/.test(readRel(root, 'content/js/content-app.js'))
      && !/queueFav/.test(readRel(root, 'content/js/content-app.js'))
  );
  pass(
    '规范 §4.2-285 时间轴只读 cuesFromTrack',
    /拆句 mem 改写时间轴，短作品没有上下句/.test(std)
      && /function nativeSplitPackFromPeek\(\) \{\s*return null;/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && /var pack = nativePlayerCuesPayload\(track\)/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && /_yp403Id/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
      && !/peekedOpen \|\| nativePlayerCuesPayload/.test(readRel(root, 'content/js/nativePlayerCues.js'))
  );
  pass(
    '规范 §4.2-287 短篇拆句不得 idle 叠算',
    /音对译短篇仍 idle 全量且等 sheetSettled/.test(std)
      && /nCue < 20/.test(readRel(root, 'content/player-shell/lyricSplitMiss.js'))
      && /deps.saveSplit\(track\)/.test(readRel(root, 'content/player-shell/lyricSplitMiss.js'))
      && /SdyLyricSplitIdle/.test(readRel(root, 'content/player-shell/lyricSplitIdle.js'))
      && /lyricSplitIdle\.js/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /var first = phase === 'first' && deferHeavy/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && /else if \(paint && global\.SdyLyricsSplit\.shouldCloudSplit\(track\)\)/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && /已开刀短篇跳 idle/.test(readRel(root, 'regression/local/lyric-split-short.cjs'))
  );
  pass(
    '规范 §4.2-286 字幕包不得第二处写 timed',
    /网页 setTrack 与 App nativeCuesFromTrack 各写一次 timed/.test(std)
      && /SdyLyricsCues\.cuesFromTrack\(track, 20\)/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-render.js'))
      && /timed: false/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && !/function nativeCuesFromTrack[\s\S]{0,250}nativeParseSrt/.test(readRel(root, 'content/js/nativePlayerCues.js'))
      && /已开刀后只剩主人包/.test(readRel(root, 'regression/local/lyric-pack-owner.cjs'))
  );
  pass(
    '规范 §4.2-284 收藏零件棘轮红须剪 syncFavChrome',
    /收藏零件为过 ship-spec 字面涨行被棘轮拦/.test(std)
      && /function syncFavChrome/.test(readRel(root, 'content/js/tenonrailWorkFavBtn.js'))
      && /player\.track === track/.test(readRel(root, 'content/js/tenonrailWorkFavBtn.js'))
      && /syncFavChrome\(p, track, add\)/.test(readRel(root, 'content/js/tenonrailWorkFavBtn.js'))
  );
  pass(
    '规范 §4.2-276 有字幕不滚动须 stick-miss',
    /有字幕不滚动却无 lyric.clock 层/.test(std)
      && /stick-miss/.test(readRel(root, 'content/player-shell/lyricClockPulse.js'))
      && /timed && nCue > 1 && t >= 3 && idx < 0/.test(readRel(root, 'content/player-shell/lyricClockPulse.js'))
      && /clock stick-miss/.test(readRel(root, 'regression/local/player-lyric-stuck.cjs'))
  );
  pass(
    '规范 §4.2-265 点赞收藏擦洞略小并右移',
    /有数字擦洞偏大/.test(std)
      && /circle 12px at 112%/.test(readRel(root, 'content/css/content-app.css'))
      && playerMask(/circle 12px at 112%/)
      && /circle 12px at 112%/.test(readRel(root, 'content/css/player-modes.css'))
      && randomMask(/circle 12px at 112%/)
      && /w \* 0\.36f/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /r \* 0\.22f/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
  );
  pass(
    '规范 §4.2-264 推荐听单合集类型卡无播放钮标题一行居中',
    /推荐听单\/合集\/类型卡仍带播放钮/.test(std)
      && !/home-work-play/.test((readRel(root, 'content/js/homeShell.js').match(/function renderTingdanRecItem\(pl\) \{([\s\S]*?)\nfunction loadHomeTingdanRec/) || [])[1] || 'home-work-play')
      && !/home-work-play/.test(readRel(root, 'content/js/homeHejiTypeRec.js'))
      && appRules.has('#home-tingdan-rec-scroller .home-work-title', { 'text-align': 'center' }, '')
      && appRules.has('#home-heji-rec-scroller .home-work-content', { height: '1.25rem' }, '')
  );
  pass(
    '规范 §4.2-263 免费古籍详情不画 VIP 角标',
    /免费版古籍详情作品仍画 VIP 角标/.test(std)
      && /function workVipClass/.test(readRel(root, 'content/js/tenonrailListingFreePaint.js'))
      && /SdyListingFreePaint\.workVipClass/.test(readRel(root, 'content/js/homeShell.js'))
      && /#home-catalog-works \.catalog-work-row\.is-vip::after/.test(readRel(root, 'content/css/content-app.css'))
      && /tenonrailListingFreePaint\.js/.test(readRel(root, 'content/version-lists/js-09-home.php'))
  );
  pass(
    '规范 §4.2-262 热更离开首页不 abort 未齐的推荐',
    /热更刷新后点首页转圈好几秒/.test(std)
      && /function shouldRelease/.test(readRel(root, 'content/js/tenonrailHomeLaneHold.js'))
      && !/release\('home'\)/.test(readRel(root, 'content/js/tenonrailContentNav.js'))
      && /allowSilentWarm/.test(readRel(root, 'content/js/tenonrailHomeLaneHold.js'))
      && /allowSilentWarm/.test(readRel(root, 'content/player-shell/miniPlaylistLoad.js'))
  );
  pass(
    '规范 §4.2-261 探针目录对零件且审计写改坏',
    /探针目录指错文件/.test(std)
      && /miniPlaylistWarmAccept\.js/.test(readRel(root, 'regression/local/accept-node-probes.json'))
      && /CrashLog\.accept\('playlist\.warm'/.test(readRel(root, 'content/player-shell/miniPlaylistWarmAccept.js'))
      && /是否改坏/.test(readRel(root, 'docs/鲁班锁-播放列表提前缓冲实施方案.md'))
  );
  pass(
    '规范 §4.2-260 播放列表缓存键不含曲 id',
    /播放列表 tabKey 含曲 id/.test(std)
      && /function rangeKey/.test(readRel(root, 'content/player-shell/miniPlaylistLoad.js'))
      && /silent/.test(readRel(root, 'content/player-shell/miniPlayerBar.js'))
      && /listPri === 0 \? 'prefetch'/.test(readRel(root, 'content/player-shell/miniPlayerBar.js'))
      && /playlist-list-warm/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-259 方案执行完须查漏补缺',
    /方案执行完未查漏补缺就发版/.test(std)
      && /7\.25/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /查漏补缺：/.test(readRel(root, '.cursor/rules/plan-leak-audit.mdc'))
      && /plan-leak-audit/.test(readRel(root, 'regression/run.cjs'))
      && /recHScroller 含/.test(readRel(root, 'regression/local/plan-leak-audit.cjs'))
  );
  pass(
    '规范 §4.2-250 动态标题与分享坏 JSON',
    /动态无标题框/.test(std)
      && /publishTitleInput/.test(readRel(root, 'content/moments-container.php'))
      && /publishTitleInput/.test(readRel(root, 'content/js/tenonrailMomentsPublishUi.js'))
      && /songduke\.com\/your-project/.test(readRel(root, 'content/player-shell/shareSquarePost.js'))
      && /bad-json/.test(readRel(root, 'content/player-shell/shareSquarePost.js'))
      && /moment\.publish/.test(readRel(root, 'content/js/momentsPublish.js'))
      && /display_errors/.test(readRel(root, 'api/moments/bootstrap.php'))
      && /SdyShareSquare/.test(readRel(root, 'content/player-shell/tenonrailPlayerShareAct.js'))
      && /SdyPlayerShareAct\.shareWorkToSquare/.test(audioView)
  );
  pass(
    '规范 §4.2-254 App 动态工具钮一次点中',
    /App 动态音频\/表情\/图片要点两次/.test(std)
      && /SdyMomentComposerPin/.test(readRel(root, 'content/js/momentsComposerPin.js'))
      && /tenonrail-moment-tool-pin/.test(readRel(root, 'content/js/momentsComposerPin.js'))
      && /SdyMomentComposerPin/.test(readRel(root, 'content/js/tenonrailMomentsPublishUi.js'))
      && /momentsComposerPin\.js/.test(readRel(root, 'content/version-lists/js-05-moments.php'))
      && /tenonrail-moment-tool-pin/.test(readRel(root, 'regression/locks/moments-settlement.cjs'))
  );
  pass(
    '规范 §4.2-253 动态发布框高度与标题行',
    /动态正文失焦锁回一行/.test(std)
      && /function afterComposerBlur/.test(readRel(root, 'content/js/tenonrailMomentsPublishUi.js'))
      && /tenonrail-moment-compose-focus/.test(readRel(root, 'content/js/tenonrailMomentsPublishUi.js'))
      && /tenonrail-moment-compose-focus/.test(readRel(root, 'content/css/tenonrail-chazuo-social.css'))
      && /publish-title-input\[hidden\]/.test(readRel(root, 'content/moments-publish-title.css.php'))
      && /titleInput\.hidden = true/.test(readRel(root, 'content/js/momentsPublish.js'))
      && /afterComposerBlur/.test(readRel(root, 'regression/locks/moments-settlement.cjs'))
  );
  pass(
    '规范 §4.2-252 剪出的 moments 敏感词 include 必须进部署包',
    /moments 敏感词 include 未进 DEPLOY_FILES/.test(std)
      && /sdy_moments_sensitive\.php/.test(readRel(root, 'api/moments/bootstrap.php'))
      && /includes\/sdy_moments_sensitive\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /includes\/sdy_moments_sensitive\.php/.test(readRel(root, 'regression/manifests/web-hotfiles.cjs'))
      && /function checkSensitiveWords/.test(readRel(root, 'includes/sdy_moments_sensitive.php'))
  );
  pass(
    '规范 §4.2-251 version.php JS 清单按域拆',
    /version\.php 清单涨一行就棘轮红/.test(std)
      && /function jsFiles\(/.test(readRel(root, 'content/version.php'))
      && /version-lists/.test(readRel(root, 'content/version.php'))
      && fs.existsSync(path.join(baseFor(root, 'content/version-lists/manifest.php'), 'content', 'version-lists', 'manifest.php'))
      && fs.existsSync(path.join(root, 'scripts', 'lib', 'tenonrail-version-js-files.cjs'))
      && !/\$jsFiles\s*=\s*\[/.test(readRel(root, 'content/version.php'))
      && jsFiles.indexOf('js/content-app.js') >= 0
      && /content\/version-lists\/manifest\.php/.test(readRel(root, 'regression/manifests/web-hotfiles.cjs'))
      && /content\/version-lists\/js-01-boot\.php/.test(readRel(root, 'regression/manifests/web-hotfiles.cjs'))
  );
  pass(
    '规范 §4.2-231 行为表铁规则与方案对照',
    /方案不对照行为表铁规则/.test(std)
      && /## 铁规则/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /不碰哪一行/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /needsBehaviorIron/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /2vw/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && /calc\(56px \+ var\(--tenonrail-sab\)\)/.test(readRel(root, 'docs/鲁班锁-行为表.md'))
      && !/56px \+ 8px/.test(readRel(root, 'content/css/content-app.css'))
      && /showBar\(items\[0\]\)/.test(readRel(root, 'content/js/tenonrailHomeWarmPull.js'))
  );
  pass(
    '规范 §4.2-229 方案闸必须写对照行为表',
    /开闸\/开工不提行为表/.test(std)
      && /checkBehaviorTable/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /lastFile/.test(readRel(root, 'regression/local/behavior-table-sync.cjs'))
      && /关页点名已迁到 tenonrailAudioLeave/.test(readRel(root, 'regression/local/behavior-table-sync.cjs'))
  );
  pass(
    '规范 §4.2-228 切曲先画钮随机同踢雾',
    /切曲 miss 先 pause，随机开页 beforeQueue 挡 openAt/.test(std)
      && /SdyMiniPaintNow\.loadMiss/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
      && /function paint/.test(readRel(root, 'content/js/tenonrailMiniPaintNow.js'))
      && jsFiles.indexOf('js/tenonrailMiniPaintNow.js') >= 0
      && !/setTimeout\(function \(\) \{\s*global\.SdyQueueActivate\.fromHomePlay/.test(readRel(root, 'content/js/tenonrailContentPlay.js'))
      && /var playP[\s\S]{0,280}beforeQueue\(player, items\)/.test(readRel(root, 'content/js/tenonrailActCommit.js'))
      && !/beforeQueue\(player, items\)/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && !/SdyAudioStandby\.take/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && !/if \(ticket !== gen\)[\s\S]{0,200}restore\(false\)/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
  );
  pass(
    '规范 §4.2-227 迷你条立刻贴封面揭条',
    /迷你条等封面图才揭条/.test(std)
      && /coverH\.wait\(env\.coverUrl\(track\)/.test(readRel(root, 'content/player-shell/tenonrailMiniSyncTrack.js'))
      && /paint\(liveUrl\(trackId\) \|\| url \|\| ''\)/.test(readRel(root, 'content/player-shell/miniPlayerCover.js'))
      && !/new Image\(\)/.test(readRel(root, 'content/player-shell/miniPlayerCover.js'))
      && !/1200/.test(readRel(root, 'content/player-shell/miniPlayerCover.js'))
  );
  pass(
    '规范 §4.2-226 切曲 extra 带迷你条层字段',
    /首页点作品迷你条钮等切曲/.test(std)
      && /function snapMini/.test(readRel(root, 'content/js/tenonrailAheadProbeExtra.js'))
      && /e\.miniH = snap\.miniH/.test(readRel(root, 'content/js/tenonrailAheadProbeExtra.js'))
      && /snapMini/.test(readRel(root, 'regression/local/player-cut-ahead-repair.cjs'))
  );
  pass(
    '规范 §4.2-225 活路调用扫所在函数体',
    /活路闸只扫引用行往后 6 行/.test(std)
      && /function fnSpan/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && /encC\[0\]\.at === encD\[0\]\.at/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
  );
  pass(
    '规范 §4.2-224 出声关页从上帝类剪成零件',
    /出声关页抬行数/.test(std)
      && /TenonRailNativePlayerCloseClosed/.test(readRel(root, 'content/js/nativePlayerCloseClosed.js'))
      && /SdyAudioLeave/.test(readRel(root, 'content/js/tenonrailAudioLeave.js'))
      && /SdyRandomFinishOpen/.test(readRel(root, 'content/js/tenonrailRandomFinishOpen.js'))
      && /SdyRandomSkipLoad/.test(readRel(root, 'content/js/tenonrailRandomSkipLoad.js'))
      && /SdyPlayerCoreNext/.test(readRel(root, 'content/player-shell/tenonrailPlayerCoreNext.js'))
      && jsFiles.indexOf('js/tenonrailAudioLeave.js') >= 0
  );
  pass(
    '规范 §4.2-223 闸不再锁关页 playSlot 与先开页再出声',
    /发版闸仍锁关页 playSlot/.test(std)
      && /finishOpen\(null/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /SdyRandomFinishOpen\.go/.test(readRel(root, 'content/js/tenonrailActCommit.js'))
      && /return playP\.then/.test(readRel(root, 'content/js/tenonrailRandomFinishOpen.js'))
      && /restore\(false\)/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && /(__tenonrailMiniCore\.pause|pauseLeave)/.test(readRel(root, 'content/js/tenonrailAudioLeave.js'))
      && !/if \(wasPlaying && !handed\) playSlot\(\)/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && !/return modeP\.then\(function \(\) \{/.test(readRel(root, 'content/js/tenonrailActCommit.js'))
      && /hear-leave-chain/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-222 关页不自动播且出声链要列环节',
    /关随机页在播仍 playSlot/.test(std)
      && /出声链与关随机页/.test(readRel(root, 'docs/鲁班锁-出声与关页维修实施方案.md'))
      && /restore\(false\)/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && /leaveShow\(\)/.test(readRel(root, 'content/js/tenonrailAudioLeave.js'))
      && /(__tenonrailMiniCore\.pause|pauseLeave)/.test(readRel(root, 'content/js/tenonrailAudioLeave.js'))
      && !/if \(wasPlaying && !handed\) playSlot\(\)/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && /hear-leave-chain/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-221 随机页收藏和角标不再跟播放页变红',
    /随机页角标和收藏仍走播放页的红/.test(std)
      && /body\.tenonrail-mode-random \.panel-player #full-btn-favorite i/.test(readRel(root, 'content/css/player-modes.css'))
      && actions.every(action => ['i', '.tenonrail-act-count', '.tenonrail-random-count'].every(child =>
        modeRules.has('body.tenonrail-mode-random .panel-player #full-btn-' + action + ' ' + child, { color: '#fff' }, '')))
      && /sdy_native_random_fav\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /sdy_native_random_like_n/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /force != 0 \? force : actInk\(on\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /Integer\.valueOf\(actInk\(on\)\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
  );
  pass(
    '规范 §4.2-219 行为表点名行要同提交对上',
    /改了行为表点名的行/.test(std)
      && /citedLineTouched/.test(readRel(root, 'regression/local/behavior-table-sync.cjs'))
      && /docs\/鲁班锁-行为表\.md/.test(readRel(root, 'regression/local/behavior-table-sync.cjs'))
  );
  pass(
    '规范 §4.2-218 搜索别名、点击交回、网页只展开一次',
    /搜索不查别名，时长和分类点了抛错/.test(std)
      && /y\.aka LIKE :qAka/.test(readRel(root, 'includes/media/works_query.php'))
      && /y\.aka2 LIKE :qAka2/.test(readRel(root, 'includes/media/works_query.php'))
      && /resetSearchToBrowseAny: resetSearchToBrowseAny/.test(readRel(root, 'content/js/searchPage.js'))
      && (/if \(isOpen\) \{ syncUi\(\); return true; \}/.test(readRel(root, 'content/player-shell/fullPlayerView.js'))
        || /ctx\.getIsOpen\(\)[\s\S]{0,120}ctx\.syncUi\(/.test(readRel(root, 'content/player-shell/tenonrailPlayerOpenClose.js')))
  );
  pass(
    '规范 §4.2-213 预热改在传函数的那一行，关页显示还是随机曲',
    /预热改在传函数的那一行，关页显示还是随机曲/.test(std)
      && /checkHoles/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
      && (function () {
        const live = require(path.join(root, 'scripts/lib/tenonrail-plan-live.cjs'));
        const bad = [
          '文档版本：2026-09-28',
          '## 已拍板',
          '| 1 | 关随机瞬间恢复迷你条 | `setVisible(!!core.getState().track)` |',
          '## 实现细节',
          '| 人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |',
          '| 备 | content/js/tenonrailHomeWarm.js:86 `bar().then(pull, pull)` | `standby` | `prepareStandby` |',
          '## 活路',
          '| 站 | 走到 | 调用 | 标 |',
          '| 点 | content/js/content-app.js:2005 `tab.addEventListener(\'click\'` | | 不改 |'
        ].join('\n');
        const got = live.checkHoles(bad);
        const skip = live.checkHoles(bad.replace('2026-09-28', '2026-09-27'));
        const plan = readRel(root, 'docs/鲁班锁-双引擎standby实施方案.md');
        return got.some(function (f) { return f.indexOf('leaveShow') >= 0; })
          && got.some(function (f) { return f.indexOf('leaveShow') >= 0; })
          && got.some(function (f) { return f.indexOf('rebindSession') >= 0; })
          && got.some(function (f) { return f.indexOf('trackchange') >= 0; })
          && got.some(function (f) { return f.indexOf('loadCut') >= 0; })
          && skip.length === 0
          && /MediaPlaybackService\.java:461/.test(plan)
          && /`rebindSession`/.test(plan)
          && /`leaveOnce`/.test(plan)
          && /`__tenonrailForceMiniBar`/.test(plan)
          && /switchQueue\.catch/.test(plan)
          && /player\.release\(\)/.test(plan)
          && /SdySessionPlayer\.java:22/.test(plan)
          && /`audible`/.test(plan)
          && got.some(function (f) { return f.indexOf('audible') >= 0; });
      })()
  );
  pass(
    '规范 §4.2-216 交接中不重签留着的那只',
    /交接过程中过期重签或播放键把留着的那只换掉/.test(std)
      && /__tenonrailStandbyHandoff \|\| \(global\.SdyAudioStandby/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
      && /_isSignedUrlStale\(this\.track\)/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
  );
  pass(
    '规范 §4.2-215 交接窗口不换掉留着的那只',
    /交接窗口把留着的那只换掉/.test(std)
      && /__tenonrailStandbyHandoff/.test(readRel(root, 'content/js/tenonrailRepairDanAccept.js'))
      && /SdyAudioStandby\.drop/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
      && /audibleTitle/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyMediaNotification.java'))
      && /engineEnded/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java'))
      && !/SdyLockEnd\.onEnded/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java'))
  );
  pass(
    '规范 §4.2-217 迷你条点播放不再整首载入，没在播关页不自己播',
    /迷你条点播放再整首载入；没在播关随机自己播/.test(std)
      && /this\.inFlight = token/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
      && /!this\.inFlight \|\| this\.inFlight !== this\._loadToken/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
      && /notePlaying\(player\)/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /restore\(false\)/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && /(__tenonrailMiniCore\.pause|pauseLeave)/.test(readRel(root, 'content/js/tenonrailAudioLeave.js'))
      && /not-ready/.test(readRel(root, 'content/js/tenonrailAudioStandby.js'))
      && /autoplay: false/.test(readRel(root, 'content/js/tenonrailHomeWarm.js'))
  );
  pass(
    '规范 §4.2-214 第二只静音备好，不放掉正在播的那只',
    /第二只静音备好，不放掉正在播的那只/.test(std)
      && /SdyAudioStandby\.warm\(random, 'standby'\)/.test(readRel(root, 'content/js/tenonrailHomeWarmPull.js'))
      && /setVolume\(0f\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java'))
      && !/player\.release\(\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java'))
      && !/prepareStandby\(/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
  );
  pass(
    '规范 §4.2-174 方案闸绿了就当写完',
    /方案闸绿了就当写完，开工口令跳过套件/.test(std)
      && /主动论证方案/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /主动审计/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /readFileSync/.test(readRel(root, 'scripts/lib/tenonrail-plan-live.cjs'))
  );
  pass(
    '规范 §4.2-173 好几处都有人调用，方案改错了其中一处',
    /好几处都有人调用，方案改错了其中一处/.test(std)
      && /checkReady/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && (function () {
        const live = require(path.join(root, 'scripts/lib/tenonrail-plan-live.cjs'));
        const bad = [
          '文档版本：2026-09-26c',
          '## 活路',
          '| 站 | 对照 | 动作 | 标记 |',
          '| --- | --- | --- | --- |',
          '| 1 | content/js/content-app.js:2265 `addEventListener` | - | - |',
          '| 2 | content/js/tenonrailApkGate.js:560 `apkGate.required` | `openExternalUrl(` | 改 |',
        ].join('\n');
        const got = live.checkLive(bad);
        const skip = live.checkLive(bad.replace('2026-09-26c', '2026-09-25'));
        return got.some(function (f) { return f.indexOf('openExternalUrl') >= 0; }) && skip.length === 0;
      })()
  );
  pass(
    '规范 §4.2-172 方案闸绿了仍指到没人调用的函数',
    /方案闸绿了仍指到没人调用的函数/.test(std)
      && /checkLive/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && (function () {
        const live = require(path.join(root, 'scripts/lib/tenonrail-plan-live.cjs'));
        const bare = '文档版本：2026-09-26\n## 实现细节\n| 人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |\n| --- | --- | --- | --- |\n| 购买 | content/js/native/native-nav.js:26 `function openVipPurchase()` | `paySocket` | `startApkOrInstall()` |\n';
        const clicked = '文档版本：2026-09-26\n## 活路\n| 站 | 路径 | 动作 | 标记 |\n| --- | --- | --- | --- |\n| 点击 | content/js/content-app.js:2418 `btnProfileVip.addEventListener` | `btnProfileVip.addEventListener` | 改 |\n' + bare.split('\n').slice(1).join('\n');
        const old = bare.replace('2026-09-26', '2026-09-25p');
        const dead = live.checkLive(bare);
        const still = live.checkLive(clicked);
        const skip = live.checkLive(old);
        return dead.length > 0 && still.some(function (f) { return f.indexOf('openVipPurchase') >= 0; }) && skip.length === 0;
      })()
  );
  pass(
    '规范 §4.2-171 取消被当成失败',
    /取消被当成失败/.test(std)
      && /function keepHome/.test(readRel(root, 'content/js/tenonrailFetchAbort.js'))
      && /keepHome\(err\)/.test(readRel(root, 'content/js/homeShell.js'))
      && /keepPool\(\)/.test(readRel(root, 'content/js/tenonrailRandomWebFog.js'))
      && /abortOnePrefetch/.test(readRel(root, 'content/js/tenonrailFetchLaneLeave.js'))
  );
  pass(
    '规范 §4.2-170 站长关于页转正式版',
    /关于页正式版本只能看/.test(std)
      && /tenonrail_site_owner_can_manage/.test(readRel(root, 'api/release-promote.php'))
      && /tenonrail_release_promote_stable/.test(readRel(root, 'api/release-promote.php'))
      && /是否转为正式版/.test(readRel(root, 'content/js/tenonrailReleasePromoteDialog.js'))
      && /ownerLevel\(\) === '站长'/.test(readRel(root, 'content/js/tenonrailReleasePromote.js'))
  );
  pass(
    '规范 §4.2-169 发现页藏浏览区当成全屏',
    /发现页藏浏览区当成全屏/.test(std)
      && /tag\.open\('heji'/.test(readRel(root, 'content/js/discoverRank.js'))
      && /tenonrail-square-more-open/.test(readRel(root, 'content/js/discoverSquareMore.js'))
      && appRules.has('body.tenonrail-square-more-open #discover-square-page', { position: 'fixed' }, '')
      && !/kind === 'collections'[\s\S]{0,180}openCategoryList\(/.test(readRel(root, 'content/js/discoverRank.js'))
  );
  pass(
    '规范 §4.2-168 喜欢池 skip 与空文案探针',
    /喜欢池抽忽略 skip/.test(std)
      && /function sdy_random_like_share_opts_sql/.test(readRel(root, 'includes/sdy_random_like_share_opts.php'))
      && /like\.random/.test(readRel(root, 'api/random/pool.php'))
      && /layer && layer\.empty/.test(readRel(root, 'content/js/homeShell.js'))
      && /sdy_random_like_share_opts\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /sdy_like_pool_none\.php/.test(readRel(root, 'regression/local/accept-node-probes.json'))
  );
  pass(
    '规范 §4.2-167 喜欢池整首配额禁止 0.6mix',
    /喜欢池仍摊分/.test(std)
      && /function likeShareQuota/.test(readRel(root, 'includes/sdy_random_like_share_quota.php'))
      && !/\$each/.test(readRel(root, 'includes/sdy_random_like_share_map.php'))
      && /\$prefCap = \$limit;/.test(readRel(root, 'includes/sdy_random_skip.php'))
      && /sdy_random_like_share_quota\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
  );
  pass(
    '规范 §4.2-166 首页横条 fail 带 abort/err',
    /首页横条 fail 分不清取消还是空/.test(std)
      && /function failLayer/.test(readRel(root, 'content/js/tenonrailHomeRecFail.js'))
      && /SdyHomeRecFail\.failLayer/.test(readRel(root, 'content/js/homeShell.js'))
      && /home\.foryou fail abort/.test(readRel(root, 'regression/local/home-dir-rec.cjs'))
  );
  pass(
    '规范 §4.2-162 迷你条先等封面、回前台不重 play',
    /迷你条封面未下完就揭开/.test(std)
      && /coverH\.wait\(env\.coverUrl\(track\)/.test(readRel(root, 'content/player-shell/tenonrailMiniSyncTrack.js'))
      && /if \(this\._nativePlaying\) \{ this\._startNativePoll\(\); return; \}/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
  );
  pass(
    '规范 §4.2-161 喜欢池按收藏前20时长占比',
    /喜欢池按累计收听把刚听的标签越抬越高/.test(std)
      && /count\(\$order\) >= 20/.test(readRel(root, 'includes/sdy_random_like_share_map.php'))
      && !/array_slice\(\$ids, 0, 20\)/.test(readRel(root, 'includes/sdy_random_like_share_items.php'))
      && /duration/.test(readRel(root, 'includes/sdy_random_like_share_map.php'))
      && !/sdy_listen_pref_weights/.test(readRel(root, 'includes/sdy_random_like_share.php'))
      && /sdy_random_like_share_items/.test(readRel(root, 'includes/sdy_random_skip.php'))
  );
  pass(
    '规范 §4.2-160 补队只剩不足5首再要10首',
    /切歌每次把队列尾换成 3 首/.test(std)
      && /left >= 5/.test(readRel(root, 'content/js/tenonrailRandomRefill.js'))
      && /Math\.min\(10/.test(readRel(root, 'content/js/tenonrailRandomRefill.js'))
      && /afterStable\(core\)/.test(readRel(root, 'content/js/tenonrailRandomSkip.js'))
      && !/concat\(items\.slice\(0, 3\)\)/.test(readRel(root, 'content/js/tenonrailRandomSkip.js'))
  );
  pass(
    '规范 §4.2-159 随机雾色、下一首、按钮',
    /随机页雾色后到/.test(std)
      && !/paintTrack[\s\S]{0,800}player\.setQueue/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /SdyRandomFinishOpen\.go/.test(readRel(root, 'content/js/tenonrailActCommit.js'))
      && /return playP\.then/.test(readRel(root, 'content/js/tenonrailRandomFinishOpen.js'))
      && /afterQueue\(fv\)/.test(readRel(root, 'content/js/tenonrailRandomFinishOpen.js'))
      && /paintFogHex/.test(readRel(root, 'content/js/tenonrailActCommit.js'))
      && /slotRandom\.items\.slice/.test(readRel(root, 'content/js/tenonrailPlaySlotsPark.js'))
      && /SdyRandomHostClicks\.show/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomHostMount.java'))
      && /bindActionClicks/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomHostClicks.java'))
  );
  pass(
    '规范 §4.2-209 点赞最终态与随机雾色先揭',
    /点赞取消仍 toggle/.test(std)
      && /action=set/.test(readRel(root, 'content/js/tenonrailWorkLikeBtn.js'))
      && !/action=toggle/.test(readRel(root, 'content/js/tenonrailWorkLikeBtn.js'))
      && !/paintTrack[\s\S]{0,800}player\.setQueue/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /fog_hex/.test(readRel(root, 'content/js/tenonrailRandomWebFogPaint.js'))
      && /circle 12px at 112%/.test(readRel(root, 'content/css/content-app.css'))
      && playerMask(/circle 12px at 112%/)
      && /w \* 0\.36f/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
  );
  pass(
    '规范 §4.2-210 空雾色不借上一首且点亮数字为白',
    /空雾色借上一首/.test(std)
      && /SdyFogHex\.note/.test(readRel(root, 'content/player-shell/mode/coverColorExtractor.js'))
      && /SdyFogHex\.paint/.test(readRel(root, 'content/js/tenonrailRandomWebFogPaint.js'))
      && /if \(!want\) \{\s*return '';/.test(readRel(root, 'content/js/nativePlayerColor.js'))
      && /SdyGlFogHold\.block/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java'))
      && /setTextColor\(force != 0 \? force : actInk\(on\)\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /restoreLike/.test(readRel(root, 'content/js/tenonrailWorkLikeBtn.js'))
      && /player\.track === track/.test(readRel(root, 'content/js/tenonrailWorkFavBtn.js'))
  );
  pass(
    '规范 §4.2-212 出声预装与点亮数字同色',
    /出声未预装、点亮数字与按钮不同色/.test(std)
      && /return c\.playAt\(0, \{ autoplay: false \}\)/.test(readRel(root, 'content/js/tenonrailHomeWarm.js'))
      && /_prefetchTried = false/.test(readRel(root, 'content/js/tenonrailRandomRefill.js'))
      && /afterSetQueue/.test(readRel(root, 'content/js/tenonrailRandomRefill.js'))
      && /queue\[index\]/.test(readRel(root, 'content/js/tenonrailContentPlay.js'))
      && /add\.hidden = true/.test(readRel(root, 'content/js/homeShell.js'))
      && /#fe2c55/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('.panel-player #full-btn-like.is-on .tenonrail-act-count', { color: '#fe2c55' }, '')
      && modeRules.has('body.tenonrail-mode-random .panel-player #full-btn-like .tenonrail-act-count', { color: '#fff' }, '')
      && /setTextColor\(force != 0 \? force : actInk\(on\)\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
  );
  pass(
    '规范 §4.2-211 noteTrack 不用未定义的 global',
    /noteTrack 里 global 未定义/.test(std)
      && /window\.SdyFogHex/.test(readRel(root, 'content/player-shell/mode/coverColorExtractor.js'))
      && !/global\.SdyFogHex/.test(readRel(root, 'content/player-shell/mode/coverColorExtractor.js'))
  );
  pass(
    '规范 §4.2-158 预热等迷你条再要一首',
    /预热一首和正在播的相同/.test(std)
      && /bar\(\)\.then\(pull, pull\)/.test(readRel(root, 'content/js/tenonrailHomeWarm.js'))
      && /appendQuery/.test(readRel(root, 'content/js/tenonrailHomeWarmPull.js'))
      && /fail\('same'/.test(readRel(root, 'content/js/tenonrailHomeWarmPull.js'))
      && !/tagged \? null/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
  );
  pass(
    '规范 §4.2-157 随机开页先要一首且 8 秒超时',
    /没预热时开随机先等 n=100/.test(std)
      && /openUrl\(cfg\.apiBase, 10\)/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /随机列表超时/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /8000/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /finishOpen\(null/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
  );
  pass(
    '规范 §4.2-156 随机宿主首页预备',
    /随机宿主等第一次点击才 inflate/.test(std)
      && /SdyRandomHostKeep\.warm/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyGlWarm.java'))
  );
  pass(
    '规范 §4.2-155 随机宿主不在开页时反复 inflate',
    /进随机才 inflate 宿主/.test(std)
      && /static View kept/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomHostKeep.java'))
      && /attachRandom[\s\S]{0,500}root\.addView/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java'))
  );
  pass(
    '规范 §4.2-154 随机宿主不预先 include',
    /随机宿主预先 include 在播放页里/.test(std)
      && /attachRandom/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomHostMount.java'))
      && /detachRandom/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomHostMount.java'))
      && /removeView/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomHostMount.java'))
      && !/sdy_native_random_host/.test(readRel(root, 'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml'))
  );
  pass(
    '规范 §4.2-152 随机页不等唱针',
    /随机页也等唱针才亮/.test(std)
      && /tenonrail-mode-random/.test(readRel(root, 'content/player-shell/vinylStage.js'))
      && /1050/.test(readRel(root, 'content/player-shell/tenonrailVinylArmLight.js'))
      && /transitionend/.test(readRel(root, 'content/player-shell/tenonrailVinylArmLight.js'))
      && !/1050/.test(readRel(root, 'content/player-shell/vinylStage.js'))
  );
  pass(
    '规范 §4.2-151 网页随机页无蓝光晕',
    /随机页播放盖上蓝色光晕/.test(std)
      && !/tenonrail-mode-random \.full-album-art\.playing/.test(readRel(root, 'content/css/player-modes.css'))
      && !/rgba\(44, 171, 255, 0\.45\)/.test(readRel(root, 'content/css/player-modes.css'))
  );
  pass(
    '规范 §4.2-150 首页横滑不被推荐取消',
    /推荐翻页把首页横滑取消掉/.test(std)
      && /homeTingdanRecUrl\(\), 1,/.test(readRel(root, 'content/js/homeShell.js'))
      && /startAbort\(homeTingdanRecUrl\(\)\)/.test(readRel(root, 'content/js/homeShell.js'))
      && /libraryFileUrl\('home-author\.php'\), 1,/.test(readRel(root, 'content/js/homeShell.js'))
      && /libraryFileUrl\('home-foryou\.php'\), 1,/.test(readRel(root, 'content/js/homeShell.js'))
      && /homeGujiRecUrl\(limit\), 1,/.test(readRel(root, 'content/js/homeShell.js'))
  );
  pass(
    '规范 §4.2-149 双歌槽',
    /随机列表写进唯一的 this\.queue/.test(std)
      && /slotRandom/.test(readRel(root, 'content/js/tenonrailPlaySlots.js'))
      && /resumePlaySlot/.test(readRel(root, 'content/js/tenonrailRandomPageLeave.js'))
      && /pool\.php\?n=' \+ n \+ '&exclude=/.test(readRel(root, 'content/js/tenonrailHomeWarmPull.js'))
      && !/pool\.php\?n=100/.test(readRel(root, 'content/js/tenonrailHomeWarmPull.js'))
  );
  pass(
    '规范 §4.2-148 方案细度',
    /方案只有函数名/.test(std)
      && /checkFine/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && (function () {
        const fine = require(path.join(root, 'scripts/lib/tenonrail-plan-fine.cjs'));
        const thin = [
          '文档版本：2026-09-25q',
          '## 已拍板',
          '| # | 人原句 | 落实 |',
          '| --- | --- | --- |',
          '| 1 | 两格分开 | 离开随机再回来 |',
          '## 实现细节',
          '| 人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |',
          '| --- | --- | --- | --- |',
          '| 两格 | `setQueue` | 写入随机格 | 禁止 `this.queue` |',
          '## 逻辑链',
          '| 环 | 文件 | 必改 | 禁止岔路 | 空 |',
          '| --- | --- | --- | --- | --- |',
          '| 分格 | `a.js` | x | y | z |',
          '## 自测回归',
          '| # | 目标赋值 | 禁止的错赋值 | 套件 |',
          '| --- | --- | --- | --- |',
          '| 1 | open | 须先换 `setQueue` | play-slots.cjs |',
        ].join('\n');
        const bad = fine.checkFine(thin);
        const old = fine.checkFine(thin.replace('2026-09-25q', '2026-09-25p'));
        return bad.length >= 3 && old.length === 0;
      })()
  );
  pass(
    '规范 §4.2-147 随机光圈在唱片外',
    /随机页光圈画在唱片里面/.test(std)
      && /20f \* density/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomRing.java'))
      && /0xFFFFFFFF/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomRing.java'))
      && /0x99FFFFFF/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomRing.java'))
      && !/0x732CABFF/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomHalo.java'))
      && !/0\.62f/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomVinyl.java'))
      && /Math\.round\(38f \* stage\.getResources\(\)\.getDisplayMetrics\(\)\.density\) \* 2/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomRingBind.java'))
  );
  pass(
    '规范 §4.2-189 随机页唱片盒子不再垫上下 40dp',
    /唱片盒子垫上下 40dp 吃掉字幕/.test(std)
      && /sl\.height = side;/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomChromePart.java'))
      && !/side \+ dp\(overlay, 40\) \* 2/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomChromePart.java'))
      && /clipChildren="false"/.test(readRel(root, 'mobile/android/app/src/main/res/layout/sdy_native_random_host.xml'))
  );
  pass(
    '规范 §4.2-190 回跳认无斜杠的 TenonRailApp',
    /回跳只认带斜杠的 TenonRailApp/.test(std)
      && /TenonRailApp'\) !== false \? '\?back=app'/.test(readRel(root, 'includes/tenonrail_pay_core.php'))
      && !/TenonRailApp\/'\) !== false \? '\?back=app'/.test(readRel(root, 'includes/tenonrail_pay_core.php'))
  );
  pass(
    '规范 §4.2-191 随机页光晕不裁、角标有数字',
    /随机页光晕被宿主裁切/.test(std)
      && /android:clipChildren="false"/.test(readRel(root, 'mobile/android/app/src/main/res/layout/sdy_native_random_host.xml'))
      && /font-size: 26px/.test(readRel(root, 'content/css/player-modes.css'))
      && actions.every(action => modeRules.has('body.tenonrail-mode-random #full-btn-' + action + ' i', { 'font-size': '26px' }, ''))
      && /fav_count/.test(readRel(root, 'api/work-like-get.php'))
  );
  pass(
    '规范 §4.2-192 打开只读历史计数',
    /打开角标时重数点赞和收藏/.test(std)
      && /FROM sdy_rank_work WHERE work_id/.test(readRel(root, 'includes/sdy_work_count_bump.php'))
      && /\+ VALUES\(/.test(readRel(root, 'includes/sdy_work_count_bump.php'))
      && !/SELECT COUNT\(\*\) FROM sdy_work_likes/.test(readRel(root, 'includes/tenonrail-work-likes.php'))
      && !/FIND_IN_SET/.test(readRel(root, 'includes/sdy_work_fav_count.php'))
  );
  pass(
    '规范 §4.2-193 评论整屏与探针跟调用',
    /评论剪出零件后探针登记仍指旧文件/.test(std)
      && jsFiles.indexOf('js/tenonrailWorkCommentPage.js') >= 0
      && /'player\.comments\.open'/.test(readRel(root, 'content/js/tenonrailWorkCommentPage.js'))
      && !appRules.any(cssRules.scope('.full-comment-overlay'), 'max-height', '72%')
      && !appRules.any(cssRules.scope('#tenonrail-video-pager .full-comment-overlay.tenonrail-vp-comments'), 'max-height', '72%')
  );
  pass(
    '规范 §4.2-194 视频评论压住关钮与父盒结算',
    /视频评论整屏仍被关钮盖住/.test(std)
      && /z-index:\s*30/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('#tenonrail-video-pager .full-comment-overlay.tenonrail-vp-comments', { 'z-index': '30' }, '')
      && /boxH/.test(readRel(root, 'content/js/tenonrailWorkCommentLift.js'))
      && /function settleOpen[\s\S]{0,500}boxH/.test(readRel(root, 'content/js/tenonrailWorkCommentLift.js'))
      && /park-left/.test(readRel(root, 'content/js/tenonrailWorkCommentPage.js'))
      && /no-api/.test(readRel(root, 'content/player-shell/tenonrailPlayerWorkComments.js'))
  );
  pass(
    '规范 §4.2-195 评论顶栏 sat 与随机角标透明',
    /评论顶栏名不进状态栏闸/.test(std)
      && /full-comment-header/.test(readRel(root, 'regression/local/status-bar-inset.cjs'))
      && appRules.has('.full-comment-header', { padding: /--tenonrail-sat/ }, '')
      && /background:\s*transparent/.test(readRel(root, 'content/css/player-modes.css'))
      && modeRules.has('body.tenonrail-mode-random .tenonrail-random-count', { background: 'transparent' }, '')
      && /mask-image:\s*radial-gradient/.test(readRel(root, 'content/css/player-modes.css'))
      && randomMask(/^radial-gradient\(/)
      && /fillBadge/.test(readRel(root, 'content/js/tenonrailRandomActCount.js'))
      && /TRANSPARENT/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /work-comment\.lift/.test(readRel(root, 'content/js/tenonrailWorkCommentLift.js'))
  );
  pass(
    '规范 §4.2-196 听单进分享、点赞常驻、开态红沉浸白',
    /听单仍在 jiaohu/.test(std)
      && /data-act="tingdan"/.test(require('../lib/index-src.cjs').bundle())
      && (/act === 'tingdan'/.test(readRel(root, 'content/player-shell/fullPlayerView.js'))
        || /actShare === 'tingdan'/.test(readRel(root, 'content/player-shell/tenonrailPlayerBindExtras.js')))
      && /id="full-btn-like"/.test(require('../lib/index-src.cjs').bundle())
      && /full-btn-add-playlist[\s\S]{0,120}hidden/.test(require('../lib/index-src.cjs').bundle())
      && /player\.like/.test(readRel(root, 'content/js/tenonrailWorkLikeBtn.js'))
      && /#fe2c55/.test(readRel(root, 'content/css/content-app.css'))
      && actions.every(action => appRules.has('.panel-player #full-btn-' + action + '.is-on i', { color: '#fe2c55' }, ''))
      && /tenonrail-immersive-active/.test(readRel(root, 'content/css/content-app.css'))
      && actions.every(action => appRules.has('body.tenonrail-immersive-active .panel-player #full-btn-' + action + '.is-on i',
        { color: '#fff' }, ''))
      && /0xFFFE2C55/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /usesImmersiveChrome/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /sdy_native_player_like/.test(readRel(root, 'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml'))
      && /visibility="gone"/.test(readRel(root, 'mobile/android/app/src/main/res/layout/sdy_native_player_page.xml'))
  );
  pass(
    '规范 §4.2-197 分享菜单与学习同排四列',
    /分享菜单仍横向滑/.test(std)
      && appRules.has('#full-share-sheet .full-share-sheet__options', { 'flex-wrap': 'wrap' }, '')
      && appRules.has('#full-share-sheet .full-share-opt', { flex: '0 0 25%' }, '')
      && /share options wrap four per row/.test(readRel(root, 'regression/locks/study-sheet-grid.cjs'))
  );
  pass(
    '规范 §4.2-199 赞跟手评论版号调度首页',
    /点赞取消数不减/.test(std)
      && /SdyRandomActCount\.bump/.test(readRel(root, 'content/js/tenonrailWorkLikeBtn.js'))
      && /has-count/.test(readRel(root, 'content/css/content-app.css'))
      && playerMask(/^radial-gradient\(/)
      && /has-count/.test(readRel(root, 'content/css/player-modes.css'))
      && randomMask(/^radial-gradient\(/)
      && /paintCachedNow/.test(readRel(root, 'content/js/tenonrailAppBuildInfo.js'))
      && /function setFocus/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
      && /count\(\$rows\)/.test(readRel(root, 'api/library/comments.php'))
      && /likeN >= 1/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /开刀后去掉多余 COUNT/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
  );
  pass(
    '规范 §4.2-200 角标变洞跟 + 空推荐不冲 cache',
    /角标变了洞不跟/.test(std)
      && /static void num\([\s\S]{0,400}paint\(\);/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java'))
      && /replace && recommendState\.items\.length/.test(readRel(root, 'content/js/tenonrailHomeRecommendApply.js'))
      && /\.panel-player #full-btn-favorite\.has-count i/.test(readRel(root, 'regression/local/visual-same-spec.json'))
      && /settings\.ver-cache/.test(readRel(root, 'regression/local/accept-node-probes.json'))
      && /!\/ Java num 须 paint 跟洞/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
  );
  pass(
    '规范 §4.2-201 客栈与云共用拆句文件',
    /客栈与云拆句算法各写一套/.test(std)
      && /SdyYinDuiYiSplit/.test(readRel(root, 'content/js/tenonrailYinDuiYiSplit.js'))
      && /function yinDuiYiParagraphs/.test(readRel(root, 'content/js/tenonrailYinDuiYiSplit.js'))
      && /SdyYinDuiYiSplit\.splitAlignedSentences/.test(readRel(root, 'content/player-shell/lyricsPanel.js'))
      && !/function yinSplitSentences/.test(readRel(root, 'content/player-shell/lyricsPanel.js'))
      && jsFiles.indexOf('js/tenonrailYinDuiYiSplit.js') >= 0
      && /yin-dui-yi-share/.test(readRel(root, 'regression/run.cjs'))
  );
  pass(
    '规范 §4.2-202 客栈拆句离开守卫与段界',
    /客栈拆句 hit 晚到回写/.test(std)
      && /paraStarts/.test(readRel(root, 'content/js/tenonrailYinDuiYiSplit.js'))
      && /tenonrailKzYinGen/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /tenonrailKzHitSplit/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /TENONRAIL_DB_THROW/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /put 键带 hash/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /客栈 db_connect 可抛/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
  );
  pass(
    '规范 §4.2-203 客栈译文转义与脚本戳',
    /客栈音对译译文裸 HTML/.test(std)
      && /tenonrailKzEscapeHtml/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /禁短句启发式/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /createHash/.test(readRel(root, 'scripts/sync-yin-dui-yi-split-to-kezhan.cjs'))
      && /sync 写 \?v= 戳/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
  );
  pass(
    '规范 §4.2-204 客栈进入校验与 hit 回退',
    /客栈音对译先改钮再早退/.test(std)
      && /暂无拼音/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /hit-mismatch/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /手机段首缩进/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /探针落盘/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
  );
  pass(
    '规范 §4.2-205 客栈音对译 click 禁重复 let',
    /客栈音对译 click 重复 let/.test(std)
      && /checkKezhanYinClick/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /sentenceNumber 一次/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /new Function\('return \(' \+ fn/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
  );
  pass(
    '规范 §4.2-206 客栈失败探针进云与升稳',
    /客栈拆句失败探针扫不到云表/.test(std)
      && /失败探针进云/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /kz_lyric_split_probe_cloud/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
      && /api\/release-promote\.php/.test(readRel(root, 'scripts/tenonrail-promote-stable.cjs'))
  );
  pass(
    '规范 §4.2-207 拆句取消 400 截断可覆写',
    /拆句缓存 sanitize 截 400/.test(std)
      && !/min\(count\(\$raw\),\s*400\)/.test(readRel(root, 'includes/sdy_lyric_split.php'))
      && /ON DUPLICATE KEY UPDATE cue_n = VALUES\(cue_n\)/.test(readRel(root, 'includes/sdy_lyric_split_put.php'))
      && /sdy_lyric_split_put\.php/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
      && /禁止 400 条截断/.test(readRel(root, 'regression/local/yin-dui-yi-share.cjs'))
  );
  pass(
    '规范 §4.2-208 客栈音对译先本机再校正',
    /客栈音对译先等 GET 再 paint/.test(std)
      && /splitTextsEq:\s*splitTextsEq/.test(readRel(root, 'content/js/tenonrailYinDuiYiSplit.js'))
      && /yin-local-first/.test(readRel(root, 'regression/run.cjs'))
      && /paintYinBodyPc\(local\)/.test(readRel(root, 'regression/local/yin-local-first.cjs'))
      && /orderPaintLocalBeforeFetch/.test(readRel(root, 'regression/local/yin-local-first.cjs'))
      && /先本机出壳/.test(readRel(root, 'docs/鲁班锁-音对译先本机出壳实施方案.md'))
      && /状态：[^\n]*已开刀/.test(readRel(root, 'docs/鲁班锁-音对译先本机出壳实施方案.md'))
  );
  pass(
    '规范 §4.2-198 赞擦洞方案须双 CSS 与版号不进 lane',
    /赞\/擦洞方案闸只锁一份 CSS/.test(std)
      && /act-feedback-home/.test(readRel(root, 'regression/run.cjs'))
      && /player-modes\.css/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /paintFav|cutTopRight\(fav\)/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /版号不进/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /readRecPaintCache/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /initSettingsOverlay/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /favN/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /开刀后随机赞仍 26/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /开刀后去掉多余 COUNT/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /开刀后评论结算带 ms/.test(readRel(root, 'regression/local/act-feedback-home.cjs'))
      && /panel-like-mask/.test(readRel(root, 'regression/local/visual-same-spec.json'))
      && /panel-fav-mask/.test(readRel(root, 'regression/local/visual-same-spec.json'))
      && /审查补遗/.test(readRel(root, 'docs/鲁班锁-点赞跟手评论热更调度首页实施方案.md'))
  );
  pass(
    '规范 §4.2-146 关浮层不揭首页导航',
    /关全屏浮层把首页导航条揭出来/.test(std)
      && /showNav\(!\(\$\('panel-home'\) && \$\('panel-home'\)\.hidden\)\)/.test(readRel(root, 'content/js/homeShell.js'))
      && !/function setCatalogOpen[\s\S]{0,500}showNav\(true\)/.test(readRel(root, 'content/js/homeShell.js'))
  );
  pass(
    '规范 §4.2-145 随机页先开壳',
    /另一种 open 绕过/.test(std)
      && !/fullView\.open\(true\)/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && !/tenonrail-random-await/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /finishOpen\(null/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /SdyRandomFinishOpen\.go/.test(readRel(root, 'content/js/tenonrailActCommit.js'))
      && /return playP\.then/.test(readRel(root, 'content/js/tenonrailRandomFinishOpen.js'))
      && /player\.setQueue/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
  );
  pass(
    '规范 §4.2-144 拆句不重复上传',
    /拆句同一首重复 POST/.test(std)
      && /row\.put/.test(readRel(root, 'content/player-shell/lyricsPanel.js'))
      && /lyric-split-put', 'u' \. \$userId, 80, 3600/.test(readRel(root, 'api/lyric-split.php'))
  );
  pass(
    '规范 §4.2-143 迷你条不等随机池',
    /迷你条图标等随机池和 1\.8 秒/.test(std)
      && /function bar\(/.test(readRel(root, 'content/js/tenonrailHomeWarm.js'))
      && /history\.php'\), 1\)/.test(readRel(root, 'content/js/tenonrailHomeWarm.js'))
      && !/Promise\.all\(/.test(readRel(root, 'content/js/tenonrailHomeWarm.js'))
  );
  pass(
    '规范 §4.2-142 闸词进质检与审计',
    /穷举设闸的词没有进质检套件和实现审计/.test(std)
      && /质检套件未收入闸词/.test(readRel(root, 'scripts/lib/tenonrail-plan-reveal.cjs'))
      && /实现审计未点名/.test(readRel(root, 'scripts/lib/tenonrail-plan-reveal.cjs'))
  );
  pass(
    '规范 §4.2-141 解析任务穷举设闸',
    /写方案时没有把人话译成闸的词/.test(std)
      && /checkTaskGate/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /穷举设闸/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
  );
  pass(
    '规范 §4.2-140 调用顺序族六种',
    /调用顺序族只锁了揭页一种/.test(std)
      && /提前关层未写留哪层/.test(readRel(root, 'scripts/lib/tenonrail-plan-reveal.cjs'))
      && /取消在飞未写保留哪条/.test(readRel(root, 'scripts/lib/tenonrail-plan-reveal.cjs'))
      && /共用槽两主人/.test(readRel(root, 'scripts/lib/tenonrail-plan-reveal.cjs'))
      && /先播后换队列/.test(readRel(root, 'scripts/lib/tenonrail-plan-reveal.cjs'))
      && /先提交界面仍旧/.test(readRel(root, 'scripts/lib/tenonrail-plan-reveal.cjs'))
      && /ORDER_PITS/.test(readRel(root, 'scripts/lib/tenonrail-plan-harden.cjs'))
  );
  pass(
    '规范 §4.2-139 提前揭页须点名状态',
    /提前揭页只锁调用顺序/.test(std)
      && /checkRevealState/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /needsRevealState/.test(readRel(root, 'scripts/lib/tenonrail-plan-reveal.cjs'))
  );
  pass(
    '规范 §4.2-138 自选标题栏清空',
    /自选清空只清当前页/.test(std)
      && /id="random-pick-clear"/.test(readRel(root, 'content/js/tenonrailRandomPick.js'))
      && /writeKeys\(\[\]\)/.test(readRel(root, 'content/js/tenonrailRandomPick.js'))
  );
  pass(
    '规范 §4.2-137 开页不得早于随机队列',
    /先 openFullPlayer 揭开迷你条那一首/.test(std)
      && /setQueue/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && !/openFullPlayer\(\);\s*var poolP/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
  );
  pass(
    '规范 §4.2-136 随机先开页再等池',
    /随机开页仍等池子才 openFullPlayer/.test(std)
      && /var poolP/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /finishOpen\(null/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /SdyRandomFinishOpen\.go/.test(readRel(root, 'content/js/tenonrailActCommit.js'))
      && /return playP\.then/.test(readRel(root, 'content/js/tenonrailRandomFinishOpen.js'))
  );
  pass(
    '规范 §4.2-135 已拍板与自测回归逐条编号',
    /已拍板条目没有逐条进自测回归/.test(std)
      && /checkNumberedRows/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /needsNumberedRows/.test(readRel(root, 'scripts/lib/tenonrail-plan-rows.cjs'))
  );
  pass(
    '规范 §4.2-134 合集榜一级与自选',
    /合集 sid 进了古籍榜或没有合集榜/.test(std)
      && /sdy_discover_rank_heji_level1/.test(readRel(root, 'includes/sdy_discover_rank_heji.php'))
      && /rank: 'heji'/.test(readRel(root, 'content/js/tenonrailRandomPick.js'))
  );
  pass(
    '规范 §4.2-133 古籍榜禁止合集 s:',
    /古籍榜混进合集 sid/.test(std)
      && /strpos\(\$key, 'g:'\)/.test(readRel(root, 'includes/sdy_discover_rank_hydrate_guji.php'))
      && !/strpos\(\$key, 's:'\)/.test(readRel(root, 'includes/sdy_discover_rank_hydrate_guji.php'))
  );
  pass(
    '规范 §4.2-118 已拍板名词进自测回归',
    /已拍板位置\/全屏\/条数没锁进自测回归/.test(std)
      && /checkClaimAudit/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /tenonrail-plan-claim-audit/.test(readRel(root, 'scripts/lib/tenonrail-plan-claim-audit.cjs'))
  );
  pass(
    '规范 §4.2-119 实现细节与原句对照',
    /分刀只写做什么/.test(std)
      && /checkHow/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /tenonrail-plan-how/.test(readRel(root, 'scripts/lib/tenonrail-plan-how.cjs'))
      && /原句对照/.test(std)
      && /禁止的错实现/.test(std)
  );
  pass(
    '规范 §4.2-126 逻辑链正反闸',
    /方案只写分刀、逻辑链没捋顺/.test(std)
      && /checkChain/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /tenonrail-plan-chain/.test(readRel(root, 'scripts/lib/tenonrail-plan-chain.cjs'))
      && /needsNounSkip/.test(readRel(root, 'scripts/lib/tenonrail-plan-chain.cjs'))
      && /禁止岔路/.test(std)
  );
  pass(
    '规范 §4.2-128 三榜 yp 禁止 duration',
    /三榜 yp SELECT 抄听偏好带 duration/.test(std)
      && !/duration/.test(readRel(root, 'includes/sdy_discover_rank_dims.php'))
      && !/y\.duration/.test(readRel(root, 'includes/sdy_discover_rank_dim_backfill.php'))
  );
  pass(
    '规范 §4.2-129 对照邻居须锁 SELECT 列',
    /对照邻居只锁函数名/.test(std)
      && /needsSqlNeighbor/.test(readRel(root, 'scripts/lib/tenonrail-plan-harden.cjs'))
      && /write-fail/.test(readRel(root, 'scripts/tenonrail-repair-table.cjs'))
      && !/r === 'ok' \|\| r === 'gl' \|\| probe\.indexOf\('discover\.'\) === 0/.test(readRel(root, 'scripts/tenonrail-repair-table.cjs'))
  );
  pass(
    '规范 §4.2-130 表名语义 catch 调用方',
    /列同名语义错/.test(std)
      && /needsLetterL/.test(readRel(root, 'scripts/lib/tenonrail-plan-harden.cjs'))
      && /GET catch 200 空数组无失败行/.test(std)
      && /抄邻居表写到 yp/.test(std)
      && /必改字样调用方绑错/.test(std)
      && /get-fail/.test(readRel(root, 'includes/sdy_discover_ranks_http.php'))
      && !/sdy_discover_rank_dim_hydrate_snap/.test(readRel(root, 'includes/sdy_discover_ranks_http.php'))
  );
  pass(
    '规范 §4.2-132 GET 三榜现场 hydrate 与 pick 入口',
    /三榜 hydrate 只在写路/.test(std)
      && /sdy_discover_rank_dim_merge/.test(readRel(root, 'includes/sdy_discover_ranks_http.php'))
      && /'api\/random\/pick\.php'/.test(readRel(root, 'scripts/deploy-native-app-server.cjs'))
  );
  pass(
    '规范 §4.2-131 古籍榜占位封面 2:3',
    /古籍榜封面各行各图或正方形拇指/.test(std)
      && /guji-rank-placeholder\.png/.test(readRel(root, 'content/js/tenonrailDiscoverRankGujiCover.js'))
      && /is-guji/.test(readRel(root, 'content/js/discoverRank.js'))
      && /calc\(40px \* 2 \/ 3\)/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('.discover-rank-list.is-guji .work-thumb', { width: 'calc(40px * 2 / 3)', height: '40px' }, '')
  );
  pass(
    '规范 §4.2-127 赋值正锁与已知漏类',
    /逻辑链有了仍只反锁/.test(std)
      && /checkHarden/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /tenonrail-plan-harden/.test(readRel(root, 'scripts/lib/tenonrail-plan-harden.cjs'))
      && /关层未卸遮罩/.test(std)
  );
  pass(
    '规范 §4.2-125 网页 pick 须绝对定位入视觉对照',
    /视觉闸只锁已写出的声明/.test(std)
      && /pick-abs/.test(readRel(root, 'regression/local/visual-same-spec.json'))
      && /position:\s*absolute/.test(readRel(root, 'content/css/player-modes.css'))
      && modeRules.has('body.tenonrail-mode-random .full-tool-btn--pick', { position: 'absolute' }, '')
  );
  pass(
    '规范 §4.2-124 自选标签存账号',
    /自选只 localStorage/.test(std)
      && /sdy_random_pick_store_put/.test(readRel(root, 'includes/sdy_random_pick_store.php'))
      && /SdyRandomPickCloud/.test(readRel(root, 'content/js/tenonrailRandomPickCloud.js'))
  );
  pass(
    '规范 §4.2-123 开 sheet 须卸、自选 tags 须进每次 pool GET',
    /开 native sheet 只 hidden/.test(std)
      && /appendQuery/.test(readRel(root, 'content/js/tenonrailRandomQueue.js'))
      && /appendQuery/.test(readRel(root, 'content/js/tenonrailRandomSkip.js'))
      && /keys\(\)\.length\) && p\.consumeResume/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && !/if \(p\.consumeResume && p\.consumeResume\(\) && fullOpen/.test(readRel(root, 'content/js/tenonrailRandomOpen.js'))
      && /SdyRandomPickApply\.run/.test(readRel(root, 'content/js/tenonrailRandomPickNative.js'))
      && /scheduleReleaseNativePlayerSheet/.test(readRel(root, 'content/js/tenonrailRandomPickNative.js'))
  );
  pass(
    '规范 §4.2-122 三榜空表不准锁死 meta',
    /三榜 GET 仍空/.test(std)
      && /INNER JOIN yp/.test(readRel(root, 'includes/sdy_discover_rank_dim_backfill.php'))
      && /dim_sec_count/.test(readRel(root, 'includes/sdy_discover_rank_dim_backfill.php'))
      && /\$n > 0/.test(readRel(root, 'includes/sdy_discover_rank_dim_backfill.php'))
  );
  pass(
    '规范 §4.2-121 关自选须卸 native sheet',
    /关自选只 hidden/.test(std)
      && /function closeMenu[\s\S]{0,400}SdyRandomPickNative\.releaseSheet/.test(readRel(root, 'content/js/tenonrailRandomPick.js'))
      && /scheduleReleaseNativePlayerSheet/.test(readRel(root, 'content/js/tenonrailRandomPickNative.js'))
  );
  pass(
    '规范 §4.2-120 刀 F 全屏入视回填',
    /刀 F 仍半页/.test(std)
      && /SdyMiniTabScroll/.test(readRel(root, 'content/js/tenonrailMiniTabScroll.js'))
      && /sdy_discover_rank_dim_backfill_once/.test(readRel(root, 'includes/sdy_discover_rank_dim_backfill.php'))
      && /profile-overlay/.test(readRel(root, 'content/js/tenonrailRandomPick.js'))
      && !/className = 'sleep-timer-menu'/.test(readRel(root, 'content/js/tenonrailRandomPick.js'))
  );
  pass(
    '规范 §4.2-115 随机自选钮原生 emit',
    /随机自选钮只有网页/.test(std)
      && /sdy_native_random_pick/.test(readRel(root, 'mobile/android/app/src/main/res/layout/sdy_native_random_host.xml'))
      && /emitAction\("randomPick"\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java'))
      && /openFromNative/.test(readRel(root, 'content/js/tenonrailRandomPickNative.js'))
      && /SdyRandomPickChrome/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomPickChrome.java'))
  );
  pass(
    '规范 §4.2-114 作者榜走 catalog 正门',
    /作者榜自造列表页/.test(std)
      && /SdyDiscoverRankFillTag/.test(readRel(root, 'content/js/discoverRankFillTag.js'))
      && /openCatalog/.test(readRel(root, 'content/js/discoverRankFillTag.js'))
      && !/openAuthorList\(\{/.test(readRel(root, 'content/js/discoverRank.js'))
      && /sdy_discover_rank_bump_dims/.test(readRel(root, 'includes/sdy_discover_snap.php'))
      && /-webkit-line-clamp:\s*8/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('.home-catalog-intro', { '-webkit-line-clamp': '8' }, '')
  );
  pass(
    '规范 §4.2-111 播录音切播完停止',
    /播录音仍沿用列表\/持续循环/.test(std)
      && /SdyRecordLoop = \{ sync:/.test(readRel(root, 'content/js/tenonrailRecordLoop.js'))
      && /setLoopMode\('once'\)/.test(readRel(root, 'content/js/tenonrailRecordLoop.js'))
      && /_resolvePlayUrl/.test(readRel(root, 'content/js/tenonrailRecordLoop.js'))
      && (jsFiles.indexOf('player-shell/playerCore.js') >= 0 && jsFiles.indexOf('js/tenonrailRecordLoop.js') === jsFiles.indexOf('player-shell/playerCore.js') + 1)
  );
  pass(
    '规范 §4.2-109 会员投稿首页 5 条与更多分页',
    /会员投稿首页 5 条无更多分页/.test(std)
      && /feed\.php\?limit=5/.test(readRel(root, 'content/js/discoverSquareLoad.js'))
      && /\$limit = 20/.test(readRel(root, 'includes/sdy_square_share_feed_rows.php'))
      && /btn-discover-square-more/.test(readRel(root, 'content/discover-square-block.php'))
      && /discover-square-page/.test(readRel(root, 'content/discover-square-page.php'))
      && /total <= per/.test(readRel(root, 'content/js/discoverSquareMore.js'))
  );
  pass(
    '规范 §4.2-108 封面 OTA 棘轮须剪职责',
    /封面 OTA 被质量棘轮拦住却只想调高基线/.test(std)
      && /function sdy_square_share_feed/.test(readRel(root, 'includes/sdy_square_share_feed.php'))
      && /function fillDiscoverSquare/.test(readRel(root, 'content/js/discoverSquareFill.js'))
      && /SdyNativePlaylistPrepare/.test(readRel(root, 'content/player-shell/nativePlaylistPrepare.js'))
      && /SdyMyReadFabSync/.test(readRel(root, 'content/player-shell/tenonrailMyReadFabSync.js'))
  );
  pass(
    '规范 §4.2-102 切曲探针 extra 必带层字段',
    /切曲维修方案写了探针却没进 extra/.test(std)
      && /function fillCut/.test(readRel(root, 'content/js/tenonrailAheadProbeExtra.js'))
      && /eng-lag/.test(readRel(root, 'content/js/tenonrailAheadProbeExtra.js'))
      && jsFiles.indexOf('js/tenonrailAheadProbeExtra.js') >= 0
      && /reportPrefetch/.test(readRel(root, 'content/js/tenonrailAheadBuffer.js'))
  );
  pass(
    '规范 §4.2-101 存量上帝类一波拆完',
    /存量上帝类只报清单不剪、或假拆/.test(std)
      && /只有稳妥的才改/.test(readRel(root, 'docs/鲁班锁-存量上帝类一波拆完实施方案.md'))
      && /不做。/.test(readRel(root, 'docs/鲁班锁-存量上帝类一波拆完实施方案.md'))
      && /function openShare/.test(readRel(root, 'content/player-shell/fullPlayerView.js'))
      && /local\/god-peel/.test(readRel(root, 'regression/run.cjs'))
      && /新脚本未进 \$jsFiles/.test(readRel(root, 'regression/domains/god-peel/contracts.json'))
  );
  pass(
    '规范 §4.2-97 缓冲轨与随机关钮 sat',
    /进度条无加载量 \+ 随机关钮顶状态栏/.test(std)
      && /getBufferedPosition\(\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /setSecondaryProgress/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdySeekPaint.java'))
      && /--tenonrail-buf-pct/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('.full-seek-bar::-webkit-slider-runnable-track', { background: /--tenonrail-buf-pct/ }, '')
      && /padTopMargin\(v, R\.id\.sdy_native_random_close/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java'))
      && !/#38FFFFFF[\s\S]*@android:id\/secondaryProgress[\s\S]*#38FFFFFF/.test(readRel(root, 'mobile/android/app/src/main/res/drawable/sdy_seek_track.xml'))
  );
  pass(
    '规范 §4.2-89 切曲 seek-wait 回退 prepare',
    /切曲 seek 命中后 wait 超时直接 load-fail/.test(std)
      && (/seek-wait/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
        || /seek-wait/.test(readRel(root, 'content/player-shell/nativePlaylistSeekHit.js'))
        || /seek-wait/.test(readRel(root, 'content/player-shell/nativePlaylist.js')))
      && /!this\._nativeReady && this\.track/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
  );
  pass(
    '规范 §4.2-88 页内切曲 seek + 进度 0',
    /页内下一首不走 seekToMediaId/.test(std)
      && (/seekToTrack/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js'))
        || /afterSeekHit/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js')))
      && (/_cutPending/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return readRel(root, 'content/player-shell/' + n + '.js'); }).join('\n'))
        || /loadCut/.test(readRel(root, 'content/player-shell/nativePlaylistSeek.js')))
      && /public void seekToTrack\(PluginCall/.test(
        readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java')
      )
      && /class SdyEngineSeek/.test(
        readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyEngineSeek.java')
      )
  );
  pass(
    '规范 §4.2-87 keep 进 setLoopChrome',
    /持续循环 keep 进不了原生 loopMode/.test(std)
      && /"keep"\.equals\(mode\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java'))
      && /sdy_btn_loop_keep/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java'))
  );
  pass(
    '规范 §4.2-86 揭前 pin 防闪顶',
    /收起播放页先揭 settled 再 restore/.test(std)
      && /function pin\(/.test(readRel(root, 'content/js/tenonrailScrollHold.js'))
      && /settlePin/.test(readRel(root, 'content/js/tenonrailScrollHold.js'))
      && (/SdyScrollHold\.settlePin/.test(readRel(root, 'content/player-shell/fullPlayerView.js'))
        || /SdyScrollHold\.settlePin/.test(readRel(root, 'content/player-shell/tenonrailPlayerOpenClose.js')))
      && !/SdyScrollHold\.restore/.test(readRel(root, 'content/js/nativePlayerCloseChrome.js'))
  );
  pass(
    '规范 §4.2-85 闪顶不碰首页',
    /闪顶零件误动首页滚动根/.test(std)
      && /tabName\(\) === 'home'/.test(readRel(root, 'content/js/tenonrailScrollHold.js'))
      && /held\.tab === 'home'/.test(readRel(root, 'content/js/tenonrailScrollHold.js'))
  );
  pass(
    '规范 §4.2-84 自测回归赋值断言',
    /方案闸只有接线锁、没有赋值自测就发版/.test(std)
      && /2026-09-24f/.test(std)
      && /自测回归（2026-09-24f/.test(std)
      && /L1 绿不算完工|L1 接线字样绿不算完工/.test(std)
      && /needsSelfTestStrict/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /自测回归/.test(readRel(root, 'docs/鲁班锁-五处微调实施方案.md'))
      && /目标赋值/.test(readRel(root, 'docs/鲁班锁-五处微调实施方案.md'))
      && /禁止的错赋值/.test(readRel(root, 'docs/鲁班锁-五处微调实施方案.md'))
      && /checkSelfTest/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /2b\. \*\*自测回归/.test(readRel(root, '.cursor/rules/plan-gate.mdc'))
      && /bottom = aulp\.bottomMargin/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyStudyQueuePin.java'))
      && !/overlayH - queueBottom/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyStudyQueuePin.java'))
      && /padding:\s*0 0 15px 0/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('.tenonrail-guji-book .name-box', { padding: '0 0 15px 0' }, '')
  );
  pass(
    '规范 §4.2-83 五处微调',
    /五处微调：收起闪顶/.test(std)
      && /SdyScrollHold\.stash/.test(readRel(root, 'content/js/nativePlayerHost.js'))
      && /padding:\s*0 0 15px 0/.test(readRel(root, 'content/css/content-app.css'))
      && appRules.has('.tenonrail-guji-book .name-box', { padding: '0 0 15px 0' }, '')
      && /fromHomePlay/.test(readRel(root, 'content/js/tenonrailQueueActivate.js'))
      && /sdy_btn_loop_keep/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyCloudIcons.java'))
      && /SdyStudyQueuePin/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyStudyChromePart.java'))
      && /bottom = aulp\.bottomMargin/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyStudyQueuePin.java'))
      && /reason: 'flashed'/.test(readRel(root, 'content/js/tenonrailScrollHoldRestore.js'))
  );
  pass(
    '规范 §4.2-82 黑体只找一次',
    /纯色每个字都重新找黑体/.test(std)
      && /private static Typeface cached/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyHeitiFace.java'))
      && /return SdyHeitiFace\.get\(\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java'))
  );
  pass(
    '规范 §4.2-81 绑字对比',
    /纯色绑字和古风一样慢不慢没分开/.test(std)
      && /lyric\.bind/.test(readRel(root, 'content/js/tenonrailLyricBindReport.js'))
      && /pairN/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java'))
  );
  pass(
    '规范 §4.2-80 不再单写 required_code',
    /required_code 已不挡重装/.test(std)
      && !/'required_code'\s*=>/.test(readRel(root, 'includes/tenonrail_app_version.php'))
      && /latest > local/.test(readRel(root, 'content/js/tenonrailApkGate.js'))
  );
  pass(
    '规范 §4.2-79 纯色独有耗时',
    /纯色 show 没拆歌词和铺底/.test(std)
      && /lyricMs/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java'))
      && /colorAttachMs/.test(readRel(root, 'content/js/tenonrailLyricBindReport.js'))
  );
  pass(
    '规范 §4.2-78 开页内部耗时',
    /开页两秒拆不开/.test(std)
      && /showMs/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java'))
      && /bgMs/.test(readRel(root, 'content/js/nativePlayerEnterFog.js'))
  );
  pass(
    '规范 §4.2-77 开页慢要拆两段',
    /纯色开页只报总毫秒/.test(std)
      && /openPlugMs/.test(readRel(root, 'content/js/tenonrailLyricBindReport.js'))
      && /afterMs/.test(readRel(root, 'content/js/nativePlayerEnter.js'))
  );
  pass(
    '规范 §4.2-76 切歌来不及就沿用',
    /切歌来不及仍堆取色和下图/.test(std)
      && !/return env\.resolveColorHex\(coverUrl\)/.test(readRel(root, 'content/js/nativePlayerEnterColor.js'))
      && /color enter paints before resolveColorHex returns/.test(readRel(root, 'regression/locks/player-native-debt.cjs'))
      && !/setBackgroundColor\(0xFF000000\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyImageBg.java'))
  );
  pass(
    '规范 §4.2-75 浮层后退必须关窗',
    /浮层后退只清内容不关窗/.test(std)
      && /push\('profile-legal'/.test(readRel(root, 'content/js/tenonrailLoginModal.js'))
      && /location\.replace/.test(readRel(root, 'content/js/tenonrailProfilePrivacy.js'))
      && /overlay-back/.test(readRel(root, 'regression/run.cjs'))
  );
  pass('规范 §4.2-46 切皮 reuse / 短进度同行', /nextPath\.equals/.test(std) || (/SdyProgressRow/.test(std) && /fireReuse/.test(std)));
  pass('规范 §4.2-47 共用 fetch 丢 method', /共用 fetch 丢掉 method/.test(std));
  const audioAccess = readRel(root, 'content/js/tenonrailAudioAccess.js');
  pass(
    '听时上报 POST 不被 fetchJson 丢掉',
    /method:\s*options\.method/.test(audioAccess)
      && /body:\s*options\.body/.test(audioAccess)
      && /method:\s*'POST'/.test(audioAccess)
      && /report_listen\.php/.test(audioAccess)
  );
  pass(
    '短进度零件 + 竖屏切皮 path',
    /SdyProgressRow\.applyShort/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java'))
      && /nextPath\.equals\(bgBmpPath\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java'))
  );
  const addMd = readRel(root, 'docs/鲁班锁-改码规范.md');
  pass('改码规范 Q-ADD 三问', /动手前三问/.test(addMd) && /上帝类 \+ 新职责/.test(addMd));
  const schema = readRel(root, 'includes/tenonrail_referral_schema.php');
  const bindPhp = readRel(root, 'includes/tenonrail_referral_bind.php');
  const deploySrc2 = readRel(root, 'scripts/deploy-native-app-server.cjs');
  pass('schema 补 sdy_referrals.referrer_name', /ALTER TABLE sdy_referrals ADD COLUMN referrer_name/.test(schema));
  pass('DEPLOY_FILES 含 referral_schema', /tenonrail_referral_schema\.php/.test(deploySrc2));
  pass('echo_fail 隐藏 SQLSTATE', /looksSql/.test(bindPhp) && /兑换失败，请稍后再试/.test(bindPhp));
  pass('enterNativeIfOpen 关层 resolve(false)', /function enterNativeIfOpen[\s\S]{0,900}return Promise\.resolve\(false\)/.test(reg));
  const keys = specKeys(reg);
  pass('NATIVE_MODE_SPEC 能解析', keys.length >= 6);
  const builtinMiss = keys.filter(function (id) {
    return engine.indexOf(id + ': 1') < 0 && engine.indexOf(id + ':1') < 0;
  });
  pass('NATIVE_MODE_SPEC 每个 id 在 BUILTIN_IDS', builtinMiss.length === 0);
  if (builtinMiss.length) lines.push('[FAIL] BUILTIN_IDS 缺：' + builtinMiss.join(','));

  const crash = readRel(root, 'content/js/tenonrailCrashLog.js');
  pass('accept 成功 ok 不入库', /if \(!acceptIsFailReason\(reason\)\) \{\s*return;/.test(crash));
  pass('enrich 写 ota_revision 与 apk', /ota_revision:/.test(crash) && /function enrich\(/.test(crash));

  const gi = readRel(root, '.gitignore');
  pass('gitignore 挡住 AccessKey.csv', /AccessKey\.csv/.test(gi));
  pass('AccessKey.csv 未进 git 跟踪', !gitTracked(root, 'AccessKey.csv'));

  const gradle = readRel(root, 'mobile/android/app/build.gradle');
  const phpVer = readRel(root, 'includes/tenonrail_app_version.php');
  const gCode = (gradle.match(/versionCode\s+(\d+)/) || [])[1];
  const pCode = (phpVer.match(/'version_code'\s*=>\s*(\d+)/) || [])[1];
  pass('gradle versionCode 与 PHP version_code 同号', !!gCode && gCode === pCode);

  const nativeHit = changed.some(function (rel) {
    const n = String(rel || '').replace(/\\/g, '/');
    return /^mobile\/android\/app\/src\/main\/(java|AndroidManifest\.xml|res\/layout|res\/xml)/.test(n);
  });
  if (nativeHit) {
    const av = assertNativeApkVersion(root);
    pass('本轮动 Java/Manifest 必须升 versionCode', !!(av && av.ok));
    if (av && av.errors && av.errors.length) {
      av.errors.forEach(function (e) { lines.push('[FAIL] ' + e); });
    }
  } else {
    lines.push('[OK] 本轮未改 native 壳，不拦升号');
  }

  const settle = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-debug-settle.cjs'), '--self-test'], {
    cwd: root,
    encoding: 'utf8',
  });
  pass('tenonrail-debug-settle --self-test', settle.status === 0);
  if (settle.status !== 0) lines.push((settle.stderr || settle.stdout || '').trim());

  const runSrc = readRel(root, 'regression/run.cjs');
  pass('本套件挂 run.cjs local', /local\/ship-spec-lock\.cjs/.test(runSrc));

  pass('规范 §4.2-640 写方案自进化门', /§4\.2-640/.test(std) && /redFp/.test(std) && ruleStampCovers(std));
  pass('规范 §4.2-641 写方案墙要变成检查', /§4\.2-641/.test(std) && /bindWalls/.test(std) && /这面墙还没变成检查/.test(std) && ruleStampCovers(std));
  pass('规范 §4.2-641 失败行带锚且剥回原句', /peelLedgerFail/.test(std) && /待人判/.test(std) && /DRY-RUN/.test(std) && ruleStampCovers(std));
  pass('规范 §4.2-642 落刀墙进同一本账', /§4\.2-642/.test(std) && /锁绿仍红/.test(std) && /specLockIndex/.test(std) && ruleStampCovers(std));
  pass('规范 §4.2-643 漏因换一套名词仍成立', /§4\.2-643/.test(std) && /checkLiveActionCol/.test(std) && /后来的同类也不会踩/.test(std) && /排版后看见的字符/.test(std) && ruleStampCovers(std));
  pass('规范 §4.2-644 换链名词不在正文', /§4\.2-644/.test(std) && /checkSwapChain/.test(std) && /换链：/.test(std) && ruleStampCovers(std));
  pass(
    '规范 §4.2-645 出声慢须拆 authMs 禁止藏慢',
    /§4\.2-645/.test(std)
      && /checkSlowLayer/.test(readRel(root, 'scripts/lib/tenonrail-plan-write-shell.cjs'))
      && /authMs/.test(std)
      && /禁止藏慢|藏慢/.test(std)
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-646 日常定层与 root-claim',
    /§4\.2-646/.test(std)
      && /checkRootClaim/.test(readRel(root, 'scripts/lib/tenonrail-root-layer.cjs'))
      && /tenonrail-root-layer/.test(readRel(root, 'scripts/tenonrail-daily-debug.cjs'))
      && /--layers/.test(readRel(root, 'scripts/tenonrail-debug-settle.cjs'))
      && /定层/.test(readRel(root, '.cursor/rules/daily-debug.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-647 L4 改完复测',
    /§4\.2-647/.test(std)
      && /checkRootRecheck/.test(readRel(root, 'scripts/lib/tenonrail-root-layer.cjs'))
      && /after-dump|afterDump/.test(readRel(root, 'scripts/tenonrail-debug-settle.cjs'))
      && /复测状态|L4/.test(readRel(root, '.cursor/rules/daily-debug.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-648 claim 走到头硬锚',
    /§4\.2-648/.test(std)
      && /checkWalkCite/.test(readRel(root, 'scripts/lib/tenonrail-root-layer.cjs'))
      && /walk-cite-miss|LAYER_KEYS/.test(readRel(root, 'scripts/lib/tenonrail-root-layer.cjs'))
      && /走到头硬锚|§4\.2-648/.test(readRel(root, '.cursor/rules/daily-debug.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-649 排障内驱动指路',
    /§4\.2-649/.test(std)
      && /formatDrive|formatDriveBlock/.test(readRel(root, 'scripts/lib/tenonrail-root-layer.cjs'))
      && /内驱动|tmp-root-drive/.test(readRel(root, 'scripts/tenonrail-daily-debug.cjs'))
      && /formatDriveBlock/.test(readRel(root, 'scripts/tenonrail-debug-settle.cjs'))
      && /内驱动|§4\.2-649/.test(readRel(root, '.cursor/rules/daily-debug.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-650 结案前自审是不是根因',
    /§4\.2-650/.test(std)
      && /checkRootAsk|root-ask-miss/.test(readRel(root, 'scripts/lib/tenonrail-root-layer.cjs'))
      && /自审·是不是根因/.test(readRel(root, 'scripts/lib/tenonrail-root-layer.cjs'))
      && /结案前自审|§4\.2-650/.test(readRel(root, '.cursor/rules/daily-debug.mdc'))
      && /自审·是不是根因|§4\.2-650/.test(readRel(root, 'scripts/tenonrail-daily-debug.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-651 脚本追问到函数尽头',
    /§4\.2-651/.test(std)
      && /checkRootChase|root-chase-miss|formatChaseAsk/.test(readRel(root, 'scripts/lib/tenonrail-root-layer.cjs'))
      && /函数尽头|追问·尽头/.test(readRel(root, 'scripts/lib/tenonrail-root-layer.cjs'))
      && /脚本追问|§4\.2-651/.test(readRel(root, '.cursor/rules/daily-debug.mdc'))
      && /追问·1|§4\.2-651/.test(readRel(root, 'scripts/tenonrail-daily-debug.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-653 维修函数推演接自审与追问',
    /§4\.2-653/.test(std)
      && /checkPlanRootJoin/.test(readRel(root, 'scripts/lib/tenonrail-plan-root-join.cjs'))
      && /checkPlanRootJoin/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /checkRootAsk/.test(readRel(root, 'scripts/lib/tenonrail-plan-root-join.cjs'))
      && /checkRootChase/.test(readRel(root, 'scripts/lib/tenonrail-plan-root-join.cjs'))
      && !/formatDrive\(/.test(readRel(root, 'scripts/lib/tenonrail-plan-root-join.cjs'))
      && !/checkRootRecheck/.test(readRel(root, 'scripts/lib/tenonrail-plan-root-join.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-652 类格夹本方案词红',
    /§4\.2-652/.test(std)
      && /checkLeakClassWide/.test(readRel(root, 'scripts/lib/tenonrail-plan-review-absorb.cjs'))
      && /checkLeakClassWide/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /§4\.2-652|checkLeakClassWide/.test(readRel(root, '.cursor/rules/absorb-audit-reply.mdc'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-705 内容取数无界重拉',
    /§4\.2-705/.test(std)
      && /内容取数无界重拉/.test(std)
      && /TENONRAIL_CONTENT_CACHE_LIMIT/.test(readRel(root, 'regression/local/content-cache-bounded.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-706 一次拉取逐条先读后写',
    /§4\.2-706/.test(std)
      && /一次预读＋一次落盘|一次预读/.test(std)
      && /mergeItem/.test(readRel(root, 'regression/local/progress-merge-batch.cjs'))
      && /c\.mapReads/.test(readRel(root, 'regression/local/progress-merge-batch.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-707 本地镜像无界增长与逐次整包写',
    /§4\.2-707/.test(std)
      && /整包型本地镜像/.test(std)
      && /sdy_page_last_v1/.test(readRel(root, 'regression/local/page-last-coalesce.cjs'))
      && /sdy_catalog_index_v1/.test(readRel(root, 'regression/local/catalog-index-bounded.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-708 列表逐条建节点与逐条绑监听',
    /§4\.2-708/.test(std)
      && /一次 `innerHTML`＋容器委托/.test(std)
      && /bindDelegate/.test(readRel(root, 'regression/local/home-rec-strip-batch.cjs'))
      && /bindRankDelegate/.test(readRel(root, 'regression/local/discover-rank-batch.cjs'))
      && /bindDelegate/.test(readRel(root, 'regression/local/home-strip-settle-raf.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-709 发版链复用进化缓存',
    /§4\.2-709/.test(std)
      && /TENONRAIL_EVOLVE_RERUN=1/.test(std)
      && /TENONRAIL_EVOLVE_RERUN/.test(readRel(root, 'regression/local/ship-rerun-local.cjs'))
      && /TENONRAIL_EVOLVE_RERUN/.test(readRel(root, 'scripts/ship-native-app.cjs'))
      && /TENONRAIL_EVOLVE_RERUN/.test(readRel(root, 'scripts/deploy-orchestrator.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-710 App 对外地址不得指向备案占位旧域',
    /§4\.2-710/.test(std)
      && /songdu\.yun/.test(std)
      && /songduke\.com\/your-project/.test(std)
      && /https:\/\/songduke\.com\/your-project/.test(readRel(root, 'regression/local/domain-fold.cjs'))
      && ruleStampCovers(std)
  );
  pass(
    '规范 §4.2-711 队列快照每行必须带过期时刻（秒）',
    /§4\.2-711/.test(std)
      && /expiresAt/.test(std)
      && /playbackExpires/.test(readRel(root, 'content/js/tenonrailStateWrite.js'))
      && /playbackExpires\(row,/.test(readRel(root, 'content/player-shell/tenonrailPlayerUtils.js'))
      && /playbackExpires/.test(readRel(root, 'regression/local/native-queue-fresh.cjs'))
      && /SdyLockEnd\.urlStale\(url, row\.optLong\("expiresAt", 0\)\)/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPlayQueue.java'))
      && ruleStampCovers(std)
  );

  pass(
    '规范 §4.2-713 桥接失败必须带稳定 code、文案不改',
    /§4\.2-713/.test(std)
      && /play\.ready-timeout/.test(std)
      && /play\.ready-timeout/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java'))
      && /SdyBridgeCode\.reject/.test(readRel(root, 'mobile/android/app/src/main/java/com/your-project/app/SdyEnginePrepareNow.java'))
      && /code: String\(\(data && data\.code\) \|\| ''\)/.test(readRel(root, 'content/player-shell/nativePlaylistTimeout.js'))
      && ruleStampCovers(std)
  );

  pass(
    '规范 §4.2-714 播放态单一来源',
    /§4\.2-714/.test(std)
      && /_nativePlaying/.test(std)
      && /_playingTruth/.test(std)
      && /playing: !!this\._nativePlaying/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && /playing: this\._playingTruth\(this\.audio\.src && !this\.audio\.paused\)/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && !/playing: !!\(this\._nativePlaying/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && /return !!evidence/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && !/_wantPlaying && Date\.now\(\) < \(this\._keepPlayUntil/.test(readRel(root, 'content/player-shell/playerCore.js'))
      && ruleStampCovers(std)
  );

  pass(
    '规范 §4.2-715 API 失败须走 sdy_api_error 与状态码',
    /§4\.2-715/.test(std)
      && /sdy_api_error/.test(std)
      && /function sdy_api_error\(string \$message, int \$code = 400/.test(readRel(root, 'api/_json.php'))
      && /sdy_api_error\('请先登录', 401\)/.test(readRel(root, 'api/update-privacy.php'))
      && ruleStampCovers(std)
  );

  pass(
    '规范 §4.2-716 JS 请求失败走统一拒绝出口',
    /§4\.2-716/.test(std)
      && /SdyAsyncFail/.test(std)
      && /function reject\(stage, err, extra\)/.test(readRel(root, 'content/js/tenonrailAsyncFail.js'))
      && /SdyAsyncFail\.reject\('favorite\.toggle'/.test(readRel(root, 'content/js/tenonrailUserWorks.js'))
      && ruleStampCovers(std)
  );

  pass(
    '规范 §4.2-717 APK 下载走 OSS 直链且另存名带版本',
    /§4\.2-717/.test(std)
      && /ossBuildSignedUrl\(tenonrail_apk_oss_key\(\$code\), 31536000, \$ver\['apk_filename'\], null, \$apkHost\)/.test(readRel(root, 'includes/tenonrail_app_version.php'))
      && /apk_store_url_oss/.test(readRel(root, 'includes/tenonrail_app_version.php'))
      && /tenonrail-store-/.test(readRel(root, 'scripts/upload-tenonrail-apk-oss.cjs'))
      && /aria-disabled/.test(readRel(root, 'download/index.html'))
      && ruleStampCovers(std)
  );

  pass(
    '规范 §4.2-718 累计收听三端封顶',
    /§4\.2-718/.test(std)
      && /if \(!lastPlayTs\) \{ lastPlayTs = now; return; \}/.test(readRel(root, 'content/js/tenonrail-behavior-logger.js'))
      && /Math\.min\(120,/.test(readRel(root, 'content/js/tenonrail-behavior-logger.js'))
      && /min\(120, \$duration_seconds\)/.test(readRel(root, 'api/log-user-event.php'))
      && /event\.duration-clamp/.test(readRel(root, 'api/log-user-event.php'))
      && /sdy_chazuo_daily_upsert_day\(\$pdo, \$day\)/.test(readRel(root, 'scripts/backfill-chazuo-behavior-daily.php'))
      && /LEAST\(15, slot_sec\)/.test(readRel(root, 'scripts/backfill-chazuo-behavior-daily.php'))
      && /LEAST\(86400, listening_seconds\)/.test(readRel(root, 'includes/sdy_chazuo_behavior.php'))
      && /LEAST\(86400, online_seconds\)/.test(readRel(root, 'includes/sdy_chazuo_behavior.php'))
      && /LEAST\(86400, listening_seconds\)/.test(readRel(root, 'includes/sdy_user_rank_pack.php'))
      && /LEAST\(86400, listening_seconds\)/.test(readRel(root, 'api/user-ranking.php'))
      && /LEAST\(86400, online_seconds\)/.test(readRel(root, 'api/user-ranking.php'))
      && ruleStampCovers(std)
  );

  pass(
    '规范 §4.2-719 纯函数抽出后旧文件不得留第二份实现',
    /§4\.2-719/.test(std)
      && /SdyLyricsSrtPure/.test(std)
      && /global\.SdyLyricsSrtPure = \{ parseSrtTime: parseSrtTime, parseSrt: parseSrt, yuanwenLines: yuanwenLines, buildFallbackRows: buildFallbackRows \};/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-srt-pure.js'))
      && !/'player-shell\/lyrics-panel\/lyrics-srt\.js',/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && /'player-shell\/lyrics-panel\/lyrics-srt-pure\.js',/.test(readRel(root, 'content/version-lists/js-08-player-shell.php'))
      && ruleStampCovers(std)
  );

  try {
    const kp = require('../../scripts/lib/tenonrail-knife-process.cjs');
    const kpFs = require('fs');
    const kpPath = require('path');
    const kpDir = kpPath.join(root, 'docs');
    const kpOpened = kpFs.readdirSync(kpDir).filter(function (f) { return f.endsWith('.md'); }).filter(function (f) {
      const src = kpFs.readFileSync(kpPath.join(kpDir, f), 'utf8');
      if (!kp.declaresOpened(src)) return false;
      return kp.needsProcess(root, src);
    });
    const kpFails = [];
    kpOpened.forEach(function (f) {
      kp.checkPlan(root, 'docs/' + f, kpFs.readFileSync(kpPath.join(kpDir, f), 'utf8')).forEach(function (x) {
        kpFails.push(x);
      });
    });
    pass('规范 §4.2-712 三审三核锁件齐（在册已开刀 ' + kpOpened.length + ' 份）', kpFails.length === 0);
    const kr = require('../../scripts/lib/tenonrail-knife-review.cjs');
    pass('规范 §4.2-712 六节审结须对上磁盘', kr.selfCheck().ok === true
      && /function auditReview/.test(readRel(root, 'scripts/lib/tenonrail-knife-review.cjs'))
      && /function signBlock/.test(readRel(root, 'scripts/lib/tenonrail-knife-review.cjs'))
      && /checkParent: true/.test(readRel(root, 'scripts/lib/tenonrail-knife-review.cjs'))
      && /atRev: parent/.test(readRel(root, 'scripts/lib/tenonrail-knife-review.cjs'))
      && /mode === 'ready'/.test(readRel(root, 'scripts/tenonrail-plan-gate.cjs'))
      && /reviewLine/.test(readRel(root, 'scripts/tenonrail-knife-postflight.cjs')));
    kpFails.slice(0, 6).forEach(function (x) { lines.push('[FAIL] ' + x); });
  } catch (eKp) {
    pass('规范 §4.2-712 三审三核判据挂载', false);
    lines.push('[FAIL] 三审三核核对没跑成：' + String((eKp && eKp.message) || eKp).slice(0, 90));
  }

  pass(
    '规范 §4.2-730 内部互读须有边清单',
    /\| 730 \|/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /function checkInnerEdgeList/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
  );
  pass(
    '规范 §4.2-731 封闭读者集须遍历 content',
    /\| 731 \|/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /只有\[\^。\\n\]\{0,24\}会调/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
      && /function checkClosedReaderRescan/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
  );
  pass(
    '规范 §4.2-732 顺序与空调用须套件自证',
    /\| 732 \|/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /function suiteProvesOrder/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
      && /function suiteProvesEmpty/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
      && /planted-extra\.js/.test(readRel(root, 'regression/local/discover-square.cjs'))
  );
  pass(
    '规范 §4.2-734 门3反例在临时副本且红在点名用例',
    /\| 734 \|/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /不改显式模块机制、依赖声明、无全局直写的完成度/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /function checkDoor3Sheet/.test(readRel(root, 'scripts/lib/tenonrail-plan-door3.cjs'))
      && /function runDoor3/.test(readRel(root, 'scripts/lib/tenonrail-plan-door3.cjs'))
      && /function checkDoor3Lock/.test(readRel(root, 'scripts/lib/tenonrail-plan-door3.cjs'))
      && /door3\.lock/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /tenonrail-door3-plant\.js/.test(readRel(root, 'scripts/lib/tenonrail-plan-door3.cjs'))
      && /var nil = runTake\(function \(\) \{ return null; \}\);/.test(readRel(root, 'scripts/lib/tenonrail-plan-door3.cjs'))
      && require(path.join(root, 'scripts/lib/tenonrail-plan-door3.cjs')).selfCheck().ok === true
      && /--door3/.test(readRel(root, 'scripts/lib/tenonrail-plan-arg-flag.cjs'))
  );
  pass(
    '规范 §4.2-733 自证须绑对对象且不改边界三格',
    /\| 733 \|/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /不改边界与依赖三格/.test(readRel(root, 'docs/鲁班锁-实施方案标准规范.md'))
      && /function fileReadsSymbol/.test(readRel(root, 'scripts/tenonrail-dep-graph.cjs'))
      && /fileReadsSymbol\(/.test(readRel(root, 'regression/local/discover-square.cjs'))
      && /function suiteProvesMonotonic/.test(readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs'))
  );
  var premodSrc = readRel(root, 'scripts/lib/tenonrail-plan-premod.cjs');
  pass(
    '§4.2-732 premod 反例样本取冻结件且 selfTest 归零',
    premodSrc.indexOf("var badSample = 'regression/local/old-suite-freeze.cjs'") >= 0
      && premodSrc.indexOf('反例样本已含下标或空调用自证') >= 0
      && premodSrc.indexOf("' + badSample + '") >= 0
      && require(path.join(root, 'scripts', 'lib', 'tenonrail-plan-premod.cjs')).selfTest().length === 0
  );
  pass(
    '!/ 反例样本不得回借 unit-tests.cjs',
    !/var orderBad = '排在前面就安全。\\n## 自测回归\\nregression\/local\/unit-tests\.cjs/.test(premodSrc)
      && !/var emptyBad = '取空则跳过，空了就不会调用。\\n## 自测回归\\nregression\/local\/unit-tests\.cjs/.test(premodSrc)
  );
  pass(
    '!/ 判据形态不得放宽换绿',
    !/function suiteProvesOrder[\s\S]{0,120}return true/.test(premodSrc)
      && /n >= 2/.test(premodSrc)
      && /function checkClosedReaderRescan/.test(premodSrc)
  );
  pass(
    '切曲对齐互环：装配点改经 web.cutAlign，写点仍在原件',
    readRel(root, 'content/js/tenonrailLyricRetry.js').indexOf("part('web.cutAlign')") >= 0
      && readRel(root, 'content/js/tenonrailCutAlign.js').indexOf("register('web.cutAlign', global.SdyCutAlign)") >= 0
      && /global\.SdyCutAlign = \{/.test(readRel(root, 'content/js/tenonrailCutAlign.js'))
      && !/global\.SdyCutAlign/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
  );
  pass(
    '!/ 不得回退直连或给 part 加空值兜底',
    !/global\.SdyCutAlign\s*&&/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
      && !/part\('web\.cutAlign'\)\s*\|\|/.test(readRel(root, 'content/js/tenonrailLyricRetry.js'))
  );

  pass(
    '歌词拆分合批：两处装配改经门，写点仍在原件',
    readRel(root, 'content/player-shell/lyrics-panel/lyrics-split.js').indexOf("part('web.lyricsCues')") >= 0
      && readRel(root, 'content/player-shell/lyrics-panel/lyrics-split.js').indexOf("part('web.lyricSplitPrefetch')") >= 0
      && readRel(root, 'content/player-shell/lyrics-panel/lyrics-cues.js').indexOf("register('web.lyricsCues'") >= 0
      && readRel(root, 'content/player-shell/lyricSplitPrefetch.js').indexOf("register('web.lyricSplitPrefetch'") >= 0
  );
  pass(
    '!/ 不得回退直连两枚零件',
    !/global\.SdyLyricsCues\.cuesFromTrack/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-split.js'))
      && !/global\.SdyLyricSplitPrefetch\s*&&/.test(readRel(root, 'content/player-shell/lyrics-panel/lyrics-split.js'))
  );
  pass(
    '拆分空闲互环：miss 改经 web.lyricSplitIdle，写点仍在原件',
    readRel(root, 'content/player-shell/lyricSplitMiss.js').indexOf("part('web.lyricSplitIdle')") >= 0
      && readRel(root, 'content/player-shell/lyricSplitIdle.js').indexOf("register('web.lyricSplitIdle'") >= 0
      && /global\.SdyLyricSplitIdle = \{/.test(readRel(root, 'content/player-shell/lyricSplitIdle.js'))
      && !/global\.SdyLyricSplitIdle\s*&&/.test(readRel(root, 'content/player-shell/lyricSplitMiss.js'))
  );
  pass(
    '!/ 不得回退直连、Idle 侧按闸保持原样',
    !/global\.SdyLyricSplitIdle\s*&&/.test(readRel(root, 'content/player-shell/lyricSplitMiss.js'))
      && !/part\('web\.lyricSplitIdle'\)\s*\|\|/.test(readRel(root, 'content/player-shell/lyricSplitMiss.js'))
      && readRel(root, 'content/player-shell/lyricSplitIdle.js').indexOf('global.SdyLyricSplitMiss.repush(track)') >= 0
  );
  pass(
    '歌词绘制合批互环：After 两处读改经 shell 门，两枚零件写点仍在原件',
    readRel(root, 'content/js/tenonrailLyricPaintAfter.js').indexOf("part('shell.lyricPaintLand')") >= 0
      && readRel(root, 'content/js/tenonrailLyricPaintAfter.js').indexOf("part('shell.lyricPaintRepush')") >= 0
      && readRel(root, 'content/js/tenonrailLyricPaintLand.js').indexOf("register('shell.lyricPaintLand'") >= 0
      && readRel(root, 'content/js/tenonrailLyricPaintRepush.js').indexOf("register('shell.lyricPaintRepush'") >= 0
      && /global\.SdyLyricPaintLand = \{/.test(readRel(root, 'content/js/tenonrailLyricPaintLand.js'))
      && /global\.SdyLyricPaintRepush = \{/.test(readRel(root, 'content/js/tenonrailLyricPaintRepush.js'))
  );
  pass(
    '!/ 不得回退直连或给门牌加兜底',
    !/var land = global\.SdyLyricPaintLand/.test(readRel(root, 'content/js/tenonrailLyricPaintAfter.js'))
      && !/var R = global\.SdyLyricPaintRepush/.test(readRel(root, 'content/js/tenonrailLyricPaintAfter.js'))
      && !/part\('shell\.lyricPaintLand'\)\s*\|\|/.test(readRel(root, 'content/js/tenonrailLyricPaintAfter.js'))
      && !/part\('shell\.lyricPaintRepush'\)\s*\|\|/.test(readRel(root, 'content/js/tenonrailLyricPaintAfter.js'))
  );
  pass(
    '第 17 对互环：SettleCut 经 shell.lyricPaintRepush 挂载，写点仍在原件',
    readRel(root, 'content/js/tenonrailLyricPaintSettleCut.js').indexOf("part('shell.lyricPaintRepush')") >= 0
      && /global\.SdyLyricPaintSettleCut = \{/.test(readRel(root, 'content/js/tenonrailLyricPaintSettleCut.js'))
      && readRel(root, 'content/js/tenonrailLyricPaintRepush.js').indexOf("register('shell.lyricPaintRepush'") >= 0
      && readRel(root, 'content/js/nativePlayIronProbe.js').indexOf('R.settleCut(player') >= 0
  );
  pass(
    '!/ 不得回退直连或给门牌加兜底',
    !/global\.SdyLyricPaintRepush/.test(readRel(root, 'content/js/tenonrailLyricPaintSettleCut.js'))
      && !/part\('shell\.lyricPaintRepush'\)\s*\|\|/.test(readRel(root, 'content/js/tenonrailLyricPaintSettleCut.js'))
      && readRel(root, 'content/js/tenonrailLyricPaintRepush.js').indexOf('global.SdyLyricPaintSettleCut.settleCut') >= 0
  );
  pass(
    '第 13 对互环：PageDirectFetch 经 shell.fetchLane 取 FetchLane，写点仍在原件',
    readRel(root, 'content/js/tenonrailPageDirectFetch.js').indexOf("part('shell.fetchLane')") >= 0
      && !/global\.SdyFetchLane/.test(readRel(root, 'content/js/tenonrailPageDirectFetch.js'))
      && readRel(root, 'content/js/tenonrailFetchLane.js').indexOf("register('shell.fetchLane'") >= 0
      && /global\.SdyFetchLane = \{/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
  );
  pass(
    '!/ 第 13 对不得回退直连或给门牌加兜底',
    !/global\.SdyFetchLane/.test(readRel(root, 'content/js/tenonrailPageDirectFetch.js'))
      && readRel(root, 'content/js/tenonrailFetchLane.js').indexOf("register('shell.fetchLane'") >= 0
      && /global\.SdyFetchLane = \{/.test(readRel(root, 'content/js/tenonrailFetchLane.js'))
  );
  pass(
    '第 19 对互环：KeepPlay/PlaySlots/PrefetchArm 经 shell.playerCore 取播放核，写点仍在原件',
    readRel(root, 'content/js/tenonrailKeepPlay.js').indexOf("part('shell.playerCore')") >= 0
      && readRel(root, 'content/js/tenonrailPlaySlots.js').indexOf("part('shell.playerCore')") >= 0
      && readRel(root, 'content/js/tenonrailPrefetchArm.js').indexOf("part('shell.playerCore')") >= 0
      && !/global\.SdyPlayerCore/.test(readRel(root, 'content/js/tenonrailKeepPlay.js'))
      && !/global\.SdyPlayerCore/.test(readRel(root, 'content/js/tenonrailPlaySlots.js'))
      && !/global\.SdyPlayerCore/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && readRel(root, 'content/player-shell/playerCore.js').indexOf("register('shell.playerCore'") >= 0
      && /global\.SdyPlayerCore = \{/.test(readRel(root, 'content/player-shell/playerCore.js'))
  );
  pass(
    '!/ 第 19 对不得回退直连或给门牌加兜底',
    !/global\.SdyPlayerCore/.test(readRel(root, 'content/js/tenonrailKeepPlay.js'))
      && !/global\.SdyPlayerCore/.test(readRel(root, 'content/js/tenonrailPlaySlots.js'))
      && !/global\.SdyPlayerCore/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
      && !/part\('shell\.playerCore'\)\s*\|\|/.test(readRel(root, 'content/js/tenonrailKeepPlay.js'))
      && !/part\('shell\.playerCore'\)\s*\|\|/.test(readRel(root, 'content/js/tenonrailPlaySlots.js'))
      && !/part\('shell\.playerCore'\)\s*\|\|/.test(readRel(root, 'content/js/tenonrailPrefetchArm.js'))
  );
  pass(
    '第 20 刀：native 配置枢纽改读自建 part 注册表，六对同域互环断干净',
    /return nativePart\('native\.appConfig'\) \|\| global\.TENONRAIL_CONTENT_CONFIG/.test(readRel(root, 'content/js/native/native-config.js'))
      && /nativePart\('native\.bootstrapData'\)/.test(readRel(root, 'content/js/native/native-config.js'))
      && /function nativePart\(name\)/.test(readRel(root, 'content/js/native/native-config.js'))
      && /nativePartRegister\('native\.bootstrap', global\.SdyNativeBootstrap\)/.test(readRel(root, 'content/js/native/native-bootstrap.js'))
      && /nativePartRegister\('native\.appConfig', global\.TENONRAIL_APP_CONFIG\)/.test(readRel(root, 'content/js/native/native-ota.js'))
      && /nativePart\('native\.bootstrap'\) : null/.test(readRel(root, 'content/js/native/native-accounts.js'))
  );
  pass(
    '!/ 第 20 刀不得回退直连：config 不得再读 TENONRAIL_BOOTSTRAP/TENONRAIL_APP_CONFIG/SdyNativeBootstrap，accounts 不得直读 SdyNativeBootstrap',
    !/global\.TENONRAIL_BOOTSTRAP/.test(readRel(root, 'content/js/native/native-config.js'))
      && !/global\.TENONRAIL_APP_CONFIG/.test(readRel(root, 'content/js/native/native-config.js'))
      && !/global\.SdyNativeBootstrap/.test(readRel(root, 'content/js/native/native-config.js'))
      && !/global\.SdyNativeBootstrap/.test(readRel(root, 'content/js/native/native-accounts.js'))
  );
  pass(
    '第 21 刀：CrashLog 枢纽改读自建零件表，五对互环断干净',
    /function crashPart\(name\)/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && /function crashPartRegister\(name, value\)/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && /crashPart\('native\.appConfig'\)/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && /crashPart\('native\.app'\)/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && /crashPart\('ota\.revision'\)/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && /crashPart\('native\.pageBootRev'\)/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && /crashPart\('appShell\.behaviorLogger'\)/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && /TenonRailCrashLog\.register\('native\.appConfig'/.test(readRel(root, 'content/js/native/native-ota.js'))
      && /TenonRailCrashLog\.register\('native\.app', global\.TenonRailNativeApp\)/.test(readRel(root, 'content/js/tenonrailNativeApp.js'))
      && /TenonRailCrashLog\.register\('appShell\.behaviorLogger'/.test(readRel(root, 'content/js/tenonrail-behavior-logger.js'))
      && /TenonRailCrashLog\.register\('ota\.revision'/.test(readRel(root, 'content/js/tenonrailShellOtaStay.js'))
      && /TenonRailCrashLog\.register\('ota\.revision'/.test(readRel(root, 'content/js/tenonrailAppBuildInfo.js'))
  );
  pass(
    '!/ 第 21 刀不得回退直连：CrashLog 不得再读 TENONRAIL_APP_CONFIG/TenonRailNativeApp/__TENONRAIL_OTA_REVISION__/__TENONRAIL_PAGE_BOOT_REV__/SdyBehaviorLogger',
    !/global\.TENONRAIL_APP_CONFIG/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && !/global\.TenonRailNativeApp/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && !/global\.__TENONRAIL_OTA_REVISION__/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && !/global\.__TENONRAIL_PAGE_BOOT_REV__/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
      && !/global\.SdyBehaviorLogger/.test(readRel(root, 'content/js/tenonrailCrashLog.js'))
  );
  pass(
    '第 22 刀：native-ota 两对互环断干净（开屏号走 ctx 递入、构建信息面板改读零件表）',
    /var OTA_PARTS = \{\}/.test(readRel(root, 'content/js/native/native-ota.js'))
      && /function otaPart\(name\)/.test(readRel(root, 'content/js/native/native-ota.js'))
      && /function otaPartRegister\(name, value\)/.test(readRel(root, 'content/js/native/native-ota.js'))
      && /otaPart\('ota\.buildInfo'\)/.test(readRel(root, 'content/js/native/native-ota.js'))
      && /pageBootRev: function \(\) \{ return global\.__TENONRAIL_PAGE_BOOT_REV__; \}/.test(readRel(root, 'content/js/native/native-ota.js'))
      && /otaPartRegister: otaPartRegister,/.test(readRel(root, 'content/js/native/native-ota.js'))
      && /otaPartRegister\('ota\.buildInfo', global\.TenonRailAppBuildInfo\)/.test(readRel(root, 'content/js/tenonrailAppBuildInfo.js'))
      && /typeof ctx\.pageBootRev === 'function'/.test(readRel(root, 'content/js/tenonrailShellOtaStay.js'))
  );
  pass(
    '!/ 第 22 刀不得回退直连：native-ota 不得再直读面板全局，otaStay 不得再读开屏号全局',
    !/global\.TenonRailAppBuildInfo/.test(readRel(root, 'content/js/native/native-ota.js'))
      && !/global\.__TENONRAIL_PAGE_BOOT_REV__/.test(readRel(root, 'content/js/tenonrailShellOtaStay.js'))
  );
  pass(
    '第 23 刀：剩余两对互环断干净（导出判定不再委托、免费频道标记改走 html class）',
    /function canExportDoc\(user\) \{/.test(readRel(root, 'content/js/native/native-auth.js'))
      && /'站长', '管理员', '编辑', '永久VIP', '高级会员'/.test(readRel(root, 'content/js/native/native-auth.js'))
      && /lfHtml\.classList\.toggle\('tenonrail-listing-free', !!data\.listing_free\)/.test(readRel(root, 'content/js/native/native-bootstrap.js'))
  );
  pass(
    '!/ 第 23 刀不得回退直连：native-auth 不得再委托导出件，native-bootstrap 不得再调免费频道件',
    !/global\.SdyPlayerDocExport/.test(readRel(root, 'content/js/native/native-auth.js'))
      && !/global\.SdyListingFreePaint/.test(readRel(root, 'content/js/native/native-bootstrap.js'))
  );
  pass(
    '第 23 刀：免费频道不再读启动包全局、页 boot 认法保留',
    !/typeof global\.TENONRAIL_BOOTSTRAP/.test(readRel(root, 'content/js/tenonrailListingFreePaint.js'))
      && /hasOwnProperty\.call\(boot, 'listing_free'\)/.test(readRel(root, 'content/js/tenonrailListingFreePaint.js'))
      && /applyChannel\(true\);/.test(readRel(root, 'content/js/tenonrailListingFreePaint.js'))
  );
  pass(
    '第 23 刀：导出等级白名单两处逐字相同（委托已删，靠这条防漂移）',
    (function () {
      var a = (readRel(root, 'content/js/native/native-auth.js').match(/\[[^\]]*站长[^\]]*\]/) || [''])[0].replace(/\s+/g, '');
      var b = ((readRel(root, 'content/js/playerDocExport.js').match(/DOC_GROUPS\s*=\s*(\[[^\]]*\])/) || [])[1] || '').replace(/\s+/g, '');
      return a.length > 0 && a === b;
    })()
  );
  // ——— 断法选择器（互环刀收口的固化件；判据顺序＝坑 #16／#19／#20 合并）———
  // 顺序：① 枢纽有没有自建注册表（有 ⇒ 枢纽去耦，只删边，最便宜）→ ② 这条读在加载期还是运行期
  // （运行期 ⇒ 参数传值，零新增边）→ ③ 一对的两条边里哪条是数据流向边（断另一条）→ ④ 都不行才开门扇。
  // 这张表原先只在总账第 8 节，文档三个月后没人看；进锁后每次 clean 都跑。
  //
  // live()：判「存活」必须落在**非注释行**上。裸正则会被注释里的同一串骗过——
  // 实测把 `lfHtml.classList.toggle(...)` 整行注释掉，裸正则仍返回 true（形同没锁）。
  function live(src, re) {
    return new RegExp('^(?!\\s*(?://|/\\*))[^\\n]*?(?:' + re.source + ')', 'm').test(src);
  }
  pass(
    '断法选择器：五种断法各有一处存活形态（整行注释掉/删掉任一种即红）',
    live(readRel(root, 'content/js/tenonrailKeepPlay.js'), /SdyShellDoor\.part\('shell\.playerCore'\)/)
      && live(readRel(root, 'content/player-shell/playerCore.js'), /SdyShellDoor\.register\('shell\.playerCore'/)
      && live(readRel(root, 'content/js/native/native-config.js'), /function nativePartRegister\(name, api\)/)
      && live(readRel(root, 'content/js/tenonrailCrashLog.js'), /function crashPartRegister\(name, value\)/)
      && live(readRel(root, 'content/js/native/native-ota.js'), /function otaPartRegister\(name, value\)/)
      && live(readRel(root, 'content/js/native/native-ota.js'), /pageBootRev: function \(\) \{ return global\.__TENONRAIL_PAGE_BOOT_REV__; \}/)
      && live(readRel(root, 'content/js/tenonrailShellOtaStay.js'), /typeof ctx\.pageBootRev === 'function'/)
      && live(readRel(root, 'content/js/native/native-auth.js'), /function canExportDoc\(user\) \{/)
      && !/global\.SdyPlayerDocExport/.test(readRel(root, 'content/js/native/native-auth.js'))
      && live(readRel(root, 'content/js/native/native-bootstrap.js'), /lfHtml\.classList\.toggle\('tenonrail-listing-free', !!data\.listing_free\);/)
      && live(readRel(root, 'content/js/tenonrailListingFreePaint.js'), /applyChannel\(true\);/)
  );
  pass(
    '判据顺序坑 #19：注册/传值方向依赖加载序，otaStay 与 bootstrap 必须仍早于 native-ota（序变了就要重判断法）',
    (function () {
      var src = readRel(root, 'content/version-lists/js-03-app-shell.php');
      var otaStay = src.indexOf('js/tenonrailShellOtaStay.js');
      var boot = src.indexOf('js/native/native-bootstrap.js');
      var ota = src.indexOf('js/native/native-ota.js');
      return otaStay > -1 && boot > -1 && ota > -1 && otaStay < ota && boot < ota;
    })()
  );
  pass(
    '判据顺序坑 #20：一对互环的符号边要列全再断（免费频道件与启动包全局之间现在一条读边都不剩，不是只断了 typeof 那一处）',
    !/global\.TENONRAIL_BOOTSTRAP/.test(readRel(root, 'content/js/tenonrailListingFreePaint.js'))
      && !/global\.SdyListingFreePaint/.test(readRel(root, 'content/js/native/native-bootstrap.js'))
  );
  // ——— K40 终点判据（2026-11-08 重立；详见 docs/wip/_drafts/K40终点判据重立-2026-11-08.md）———
  // 两种形态，别混：
  //   硬红线＝现读已达标，值必须等于目标，不达标就红（S1、S2）。
  //   棘轮＝现读不达标，只保证「不许变差」，锁里写的是**现读基线**；目标值写在注释里。
  // 理由：不达标判据若直接写目标值进锁（如 S3 写 ≤40%），下一次 clean 立刻全红、锁变成噪音，
  // 所有人学会无视它——这比没有判据更坏。压到目标那天再把基线改成目标值，同时转成硬红线。
  // S6（影响面可枚举）不在此组：`dep-graph --impact` 命令尚不存在，按规矩「不给命令的不算判据」。
  // 与 dep-baseline.json 的关系：那边 crossDomainEdges 是「绝不能抬」的硬上限（现读 1472。
  // 2026-11-15 播放核补登记到 1473；同日拆掉登录框对 SdyWxBind 的直读，这条边消失，回到 1472）。
  // 本组 S3 跟这个已接受的现读，不许再涨。目标仍是 40%≈814，压到后再改硬红线。
  var K40_DEP = (function () {
    try {
      var r = spawnSync(process.execPath, [path.join(root, 'scripts/tenonrail-dep-graph.cjs'), '--json'], {
        cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
      });
      return JSON.parse(String(r.stdout || '').trim());
    } catch (e) {
      return null;
    }
  })();
  var K40_PAIRS = (function () {
    try {
      var r = spawnSync(process.execPath, [path.join(baseFor(root, 'docs/wip/_int/peek-mutual-pairs.cjs'), 'docs/wip/_int/peek-mutual-pairs.cjs')], {
        cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
      });
      var mm = /mutualPairs=(\d+)/.exec(String(r.stdout || ''));
      return mm ? Number(mm[1]) : null;
    } catch (e) {
      return null;
    }
  })();
  /* 全图五格统一判据（2026-11-20j）：K40-S3 以前写死「不得多于 1482」，
     和 dep-ratchet.BAND 成了两处判据——带宽内 dep-graph 绿、这里还红，
     结果「跨域边涨 5 点」要同时改两个地方才不红。判据只许一处。 */
  var K40_RATCHET = (function () {
    try {
      var ratchet = require(path.join(root, 'scripts', 'lib', 'dep-ratchet.cjs'));
      var baseText = require('fs').readFileSync(path.join(root, 'regression', 'domains', 'dep-baseline.json'), 'utf8');
      if (!K40_DEP) return null;
      return ratchet.judge({
        unmappedFiles: K40_DEP.unmappedFiles,
        crossDomainEdges: K40_DEP.crossDomainEdges,
        sccNodes: K40_DEP.sccNodes,
        maxScc: K40_DEP.maxScc,
        multiWriterSymbols: K40_DEP.multiWriterSymbols
      }, ratchet.readBaseline(baseText), Date.now());
    } catch (e) {
      return null;
    }
  })();
  var K40_SIZES = (function () {
    try {
      var dom = JSON.parse(fs.readFileSync(path.join(root, 'regression/domains/path-map.json'), 'utf8'));
      var arr = (dom.domains || []).map(function (d) { return (d.paths || []).length; }).sort(function (a, b) { return a - b; });
      var max = arr.length ? arr[arr.length - 1] : 0;
      var med = arr.length ? arr[Math.floor(arr.length / 2)] : 0;
      return { max: max, med: med, ratio: med ? max / med : 0 };
    } catch (e) {
      return { max: 0, med: 0, ratio: 0 };
    }
  })();
  var K40_TOP = (K40_DEP && K40_DEP.topCrossDomain && K40_DEP.topCrossDomain[0]) || { pair: '?', n: -1 };
  pass(
    'K40-S1 硬红线：互环对必须为 0（拆环线终点，2026-11-08 已达标）',
    K40_PAIRS === 0
  );
  pass(
    'K40-S2 硬红线：域内无环 intraDomainSccCount=0 且 intraDomainMaxScc=0（同时是质量判据 Q4 域内非网状）',
    !!K40_DEP && K40_DEP.intraDomainSccCount === 0 && K40_DEP.intraDomainMaxScc === 0
  );
  /* 2026-11-29 主人令：卡基线的数字关卡退役（同上帝类硬线退役同一精神）。
     精神：旧情况不再硬拦，遇到了能拆就拆、拆不动就不拆；新的从产出端掐住不许再产生。
     所以 S3/S4/S5/S7 这四条「拿旧数字卡发版」改成只记录当前值、不判红。
     注意：S1/S2（互环=0、域内无环）是真错误的结构红线，不是数字基线，保留判红。 */
  lines.push('[记录] K40-S3 跨区域引用：当前 '
    + (K40_DEP && K40_DEP.crossDomainEdges != null ? K40_DEP.crossDomainEdges : 'NA')
    + '，棘轮判定=' + (K40_RATCHET && K40_RATCHET.ok === true ? '通过' : '超旧账(不再判红，存量放行)'));
  lines.push('[记录] K40-S4 单一域对最多引用：当前 ' + K40_TOP.n + ' 对 ' + K40_TOP.pair + '（不再判红）');
  lines.push('[记录] K40-S5 域规模最大/中位比：当前 ' + (K40_SIZES.ratio || 0).toFixed(2) + '（不再判红）');
  lines.push('[记录] K40-S7 多处同写符号数：当前 '
    + (K40_DEP && K40_DEP.multiWriterSymbols != null ? K40_DEP.multiWriterSymbols : 'NA') + '（不再判红）');

  // ——— K38 契约登记：锁「链没断 + 登记真在」，阈值不在这里再写一遍 ———
  // 阈值（僵尸=0 硬红线、未登记棘轮）只写在 regression/local/contract-registry.cjs 一处。
  // 两处各写一份阈值＝第二事实源，改一处忘另一处就会一组绿一组红，锁自己打架。
  // 这里断言三件事，都必须是「有效」而不是「存在」（坑 #21 的教训：文件在 ≠ 登记在）：
  //   ① 套件仍登记在 run.cjs（否则没人跑，棘轮形同不存在）
  //   ② 校验器的三个判定常量未被就地放宽（字段名、僵尸上限、棘轮基线）
  //   ③ 盘上真有一份 contracts.json 带着非空 inbound，且带 schema 标记——解析 JSON 判，不用正则
  const runSrcK38 = readRel(root, 'regression/run.cjs');
  const regSrc = readRel(root, 'regression/local/contract-registry.cjs');
  let inboundTotal = 0;
  let schemaOk = 0;
  let inboundFiles = 0;
  (function () {
    const map = JSON.parse(readRel(root, 'regression/domains/path-map.json'));
    (map.domains || []).forEach(function (d) {
      const rel = 'regression/domains/' + d.id + '/contracts.json';
      let obj = null;
      try { obj = JSON.parse(readRel(root, rel)); } catch (e) { return; }
      if (!obj || !Array.isArray(obj.inbound)) return;
      inboundFiles += 1;
      inboundTotal += obj.inbound.length;
      if (obj.schema === 'tenonrail-contract-v1') schemaOk += 1;
    });
  })();
  pass(
    'K38 契约登记：套件在册、常量未放宽、盘上真有非空 inbound（文件 ' + inboundFiles + ' 份，登记 ' + inboundTotal + ' 条）',
    runSrcK38.indexOf("require('./local/contract-registry.cjs')") >= 0
      && /const ALLOW_KEYS = \['symbol', 'writer', 'reader'\]/.test(regSrc)
      && /const UNREG_CEIL = \d+;/.test(regSrc)
      && /const ZOMBIE_MAX = 0;/.test(regSrc)
      && inboundTotal > 0
      && schemaOk === inboundFiles
  );

  // ——— S6 影响面（--impact）：锁「命令在 + 套件在册 + 阈值/边界未放宽」———
  // 锁里**不重算 impact**——那会变成第二份实现，两份必漂（坑 #23 的根）。
  // 阈值（SAMPLE_N / MIN_EDGES）只写在 regression/local/s6-impact.cjs 一处，
  // 这里只断言它没被就地放宽、断言名没被删。
  //
  // 边界②写在这里而不是只写在判据稿里：C 的 byCross 分层样本与 D 的 Σ
  // 都是**按当前域标签**算出来的。K37 改域之后这些读数全变——
  // **K37 落地后必须手动重跑 `node regression/local/s6-impact.cjs --full` 一次**，
  // 不要等 clean 报红再回头查是哪一步变的。这条是流程不是状态，故不成断言。
  const depSrcS6 = readRel(root, 'scripts/tenonrail-dep-graph.cjs');
  const s6Src = readRel(root, 'regression/local/s6-impact.cjs');
  const runSrcS6 = readRel(root, 'regression/run.cjs');

  pass(
    'S6-1 命令在：dep-graph 仍有 --impact 分支、不在图时仍 exit 2（删掉就没人真在跑）',
    live(depSrcS6, /argVal\('impact', null\)/)
      && live(depSrcS6, /process\.exitCode = 2;/)
  );
  pass(
    'S6-2 套件在册：s6-impact.cjs 挂在 run.cjs 的 local 列表，且在 ci-subset.json 的 incloud（16 处计数同笔刷，坑 #26）',
    runSrcS6.indexOf("require('./local/s6-impact.cjs')") >= 0
      && (function () {
        const sub = JSON.parse(readRel(root, 'regression/ci-subset.json'));
        return (sub.incloud || []).some(function (p) { return /s6-impact\.cjs$/.test(p); });
      })()
  );
  pass(
    'S6-3 阈值与边界未放宽：SAMPLE_N=10、MIN_EDGES≥1200、[door] 仍是命名后缀、「调用链」负断言仍在（--full 是独立形态，不进 clean）',
    /const SAMPLE_N = 10;/.test(s6Src)
      && (function () {
        const m = s6Src.match(/const MIN_EDGES = (\d+);/);
        return !!m && Number(m[1]) >= 1200;
      })()
      && /const DOOR_SUFFIX = \/Door\$\/;/.test(s6Src)
      && /\.indexOf\('调用链'\) < 0/.test(s6Src)
      && live(depSrcS6, /\/Door\$\//)
  );

  /* ===== 门牌前缀闸（2026-11-10 落；同日扩包装器面） =====
     背景：本仓曾出现 `hold.*` ← SdyScrollDoor、`skin.*` ← SdyThemeDoor（前缀与 Door 名无语义关系），
     以及两个 Door 共用 `web` 前缀。改名只解决今天，这些条防明天又长出第三套：
       ①②③ 直挂面（`*Door.register|part|get(字面量)`）：前缀须在册／一前缀一 Door／一 Door 一前缀；
       ④⑤⑥ 包装器面（`*PartRegister('前缀.名', …)`）：前缀须在册／一前缀一入口／一入口一前缀；
       ⑦ 两张白名单不许重叠（同一前缀不能既走 Door 又走包装器）；
       ⑧ 扫描面自证（三族都扫到、总处数 ≥30）——防正则坏掉后「0 处也算过」。

     为什么要单开一张包装器表：`native`／`messages`／`ota` 三族的注册入口**不是 *Door 对象**，
     是 `SdyNativeConfig.nativePartRegister`／`SdyMessageUtils.messagePartRegister`（它内部再转
     `SdySocialDoor.register`）／`SdyNativeOta.otaPartRegister`。按 `*Door.register` 一条正则抓不到，
     旧版的 3 条闸对它们完全失明——包装器里换成 `msg.xxx` 也照样绿。本闸补的就是这个洞。 */
  {
    const DOOR_PREFIX_FLOOR = {
      web: 'SdyPlayerWebDoor', rand: 'SdyRandomRoomDoor', home: 'SdyHomeDoor',
      shell: 'SdyShellDoor', square: 'SdySquareDoor', social: 'SdySocialDoor',
      moments: 'SdyMomentsDoor', pick: 'SdyRandomPickDoor', random: 'SdyRandomDoor',
      splash: 'SdySplashDoor', scroll: 'SdyScrollDoor', theme: 'SdyThemeDoor',
      prefetch: 'SdyPrefetchDoor', 'random-web': 'SdyRandomWebDoor', library: 'SdyLibraryDoor',
    };
    /* 包装器白名单：前缀 → 注册入口（宿主.方法，取点号最后两段）。新增一族必须在这里登记，
       否则 ④ 直接红——这正是「命名空间不许偷偷分裂」的落点。 */
    const WRAPPER_PREFIX_FLOOR = {
      native: 'SdyNativeConfig.nativePartRegister',
      messages: 'SdyMessageUtils.messagePartRegister',
      ota: 'SdyNativeOta.otaPartRegister',
    };
    const jsAbs = [];
    (function walkDir(dir) {
      let list = [];
      try { list = fs.readdirSync(dir); } catch (e) { return; }
      list.forEach(function (name) {
        const abs = path.join(dir, name);
        let st;
        try { st = fs.statSync(abs); } catch (e) { return; }
        if (st.isDirectory()) { if (name !== 'node_modules') walkDir(abs); }
        else if (/\.js$/.test(name)) jsAbs.push(abs);
      });
    })(path.join(baseFor(root,'content'), 'content'));
    const relOf = function (abs) { return path.relative(baseFor(root,'content'), abs).replace(/\\/g, '/'); };

    const prefixDoors = {};
    const doorPrefixes = {};
    const unknown = [];

    const prefixWrappers = {};
    const wrapperPrefixes = {};
    const wrapUnknown = [];
    const wrapSites = {};

    jsAbs.forEach(function (abs) {
      let src = '';
      try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }

      /* ①～③ 直挂面 */
      const re = /([A-Za-z_$][\w$]*Door)\s*\.\s*(register|part|get)\s*\(\s*(['"])([^'"]*)\3/g;
      let hit;
      while ((hit = re.exec(src)) !== null) {
        const door = hit[1], verb = hit[2], name = hit[4];
        const dot = name.indexOf('.');
        if (dot <= 0) continue;
        const pre = name.slice(0, dot);
        if (!DOOR_PREFIX_FLOOR[pre]) unknown.push(pre + ' (' + door + ', ' + relOf(abs) + ')');
        if (verb === 'register') {
          if (!prefixDoors[pre]) prefixDoors[pre] = {};
          prefixDoors[pre][door] = 1;
          if (!doorPrefixes[door]) doorPrefixes[door] = {};
          doorPrefixes[door][pre] = 1;
        }
      }

      /* ④～⑥ 包装器面：callee 必须以 PartRegister 结尾，且第一个实参是带点的字面量 */
      const wre = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(\s*(['"])([^'"]*)\2/g;
      let w;
      while ((w = wre.exec(src)) !== null) {
        const callee = w[1];
        if (!/PartRegister$/.test(callee)) continue;
        const name = w[3];
        const dot = name.indexOf('.');
        if (dot <= 0) continue;
        const pre = name.slice(0, dot);
        const owner = callee.split('.').slice(-2).join('.');
        wrapSites[owner] = (wrapSites[owner] || 0) + 1;
        if (!WRAPPER_PREFIX_FLOOR[pre]) wrapUnknown.push(pre + ' (' + owner + ', ' + relOf(abs) + ')');
        if (!prefixWrappers[pre]) prefixWrappers[pre] = {};
        prefixWrappers[pre][owner] = 1;
        if (!wrapperPrefixes[owner]) wrapperPrefixes[owner] = {};
        wrapperPrefixes[owner][pre] = 1;
      }
    });

    const sharedPrefix = Object.keys(prefixDoors).filter(function (k) { return Object.keys(prefixDoors[k]).length > 1; })
      .map(function (k) { return k + '←' + Object.keys(prefixDoors[k]).join('/'); });
    const splitDoor = Object.keys(doorPrefixes).filter(function (k) { return Object.keys(doorPrefixes[k]).length > 1; })
      .map(function (k) { return k + '→' + Object.keys(doorPrefixes[k]).join('/'); });

    const sharedWrapPrefix = Object.keys(prefixWrappers).filter(function (k) { return Object.keys(prefixWrappers[k]).length > 1; })
      .map(function (k) { return k + '←' + Object.keys(prefixWrappers[k]).join('/'); });
    const splitWrapper = Object.keys(wrapperPrefixes).filter(function (k) { return Object.keys(wrapperPrefixes[k]).length > 1; })
      .map(function (k) { return k + '→' + Object.keys(wrapperPrefixes[k]).join('/'); });
    const overlap = Object.keys(WRAPPER_PREFIX_FLOOR).filter(function (k) { return !!DOOR_PREFIX_FLOOR[k]; });
    const wrapTotal = Object.keys(wrapSites).reduce(function (n, k) { return n + wrapSites[k]; }, 0);
    const missFamily = Object.keys(WRAPPER_PREFIX_FLOOR).filter(function (k) { return !wrapSites[WRAPPER_PREFIX_FLOOR[k]]; });

    pass('门牌前缀白名单：新前缀必须在册（未知 ' + unknown.length + ' 个' + (unknown.length ? '：' + unknown.slice(0, 4).join('、') : '') + '）',
      unknown.length === 0);
    pass('一个前缀只对应一个 Door（共用 ' + sharedPrefix.length + ' 个' + (sharedPrefix.length ? '：' + sharedPrefix.join('、') : '') + '）',
      sharedPrefix.length === 0);
    pass('一个 Door 只用一前缀（分裂 ' + splitDoor.length + ' 个' + (splitDoor.length ? '：' + splitDoor.join('、') : '') + '）',
      splitDoor.length === 0);

    /* ④ 包装器前缀须在册：这是旧闸最大的洞——包装器里换成陌生前缀，旧版一条都不响 */
    pass('包装器前缀白名单：新前缀必须在册（未知 ' + wrapUnknown.length + ' 个' + (wrapUnknown.length ? '：' + wrapUnknown.slice(0, 4).join('、') : '') + '）',
      wrapUnknown.length === 0);
    /* ⑤ 一前缀一入口：两个包装器抢同一前缀即红 */
    pass('一个前缀只对应一个包装器入口（共用 ' + sharedWrapPrefix.length + ' 个' + (sharedWrapPrefix.length ? '：' + sharedWrapPrefix.join('、') : '') + '）',
      sharedWrapPrefix.length === 0);
    /* ⑥ 一入口一前缀：同一个包装器里出现第二个前缀即红（命名空间分裂） */
    pass('一个包装器入口只用一前缀（分裂 ' + splitWrapper.length + ' 个' + (splitWrapper.length ? '：' + splitWrapper.join('、') : '') + '）',
      splitWrapper.length === 0);
    /* ⑦ 两张表不许重叠：同一前缀既走 Door 又走包装器，说明注册路径分叉了 */
    pass('Door 与包装器两张白名单不重叠（重叠 ' + overlap.length + ' 个' + (overlap.length ? '：' + overlap.join('、') : '') + '）',
      overlap.length === 0);
    /* ⑧ 扫描面自证：三族都扫到、总处数 ≥30。正则坏掉时先红这一条，不是让 ④⑤⑥ 空过 */
    pass('包装器扫描面自证：在册 ' + Object.keys(WRAPPER_PREFIX_FLOOR).length + ' 族全部扫到（缺 ' + missFamily.length + ' 族）、合计 ' + wrapTotal + ' 处',
      missFamily.length === 0 && wrapTotal >= 30);
  }

  /* Vue 岛铁律（手册 §4.6）。
     进包的 *-island.js 是把 Vue 运行时打进同一份 IIFE 的产物，运行时自己会写
     window.trustedTypes 和 document.querySelector。拿那两条正则去扫产物，
     现有两座岛会当场红，而且红的是运行时不是业务。
     通信禁形因此只扫 tools/vue-* /src 的 .vue。体积红线才扫进包产物。 */
  {
    const vueRoots = ['tools/vue-poc/src', 'tools/vue-settings/src'];
    const vueFiles = [];
    vueRoots.forEach(function (rel) {
      const dir = path.join(baseFor(root, rel), rel);
      if (!fs.existsSync(dir)) return;
      fs.readdirSync(dir).forEach(function (name) {
        if (name.slice(-4) !== '.vue') return;
        vueFiles.push(rel + '/' + name);
      });
    });
    pass('Vue铁律：.vue 源在扫（现 ' + vueFiles.length + ' 份）', vueFiles.length >= 2);
    vueFiles.forEach(function (rel) {
      const src = readRel(root, rel);
      pass('Vue铁律：' + rel + ' 不得直接使用 window / global / Door',
        src.length > 0
        && !/window\.[A-Za-z_$]/.test(src)
        && !/global\.[A-Za-z_$]/.test(src)
        && !/\bDoor\b/.test(src));
      pass('Vue铁律：' + rel + ' 不得 document.getElementById / querySelector / documentElement',
        !/document\.getElementById/.test(src)
        && !/document\.querySelector/.test(src)
        && !/document\.documentElement/.test(src));
    });
    const islandDir = path.join(baseFor(root, 'content/js/vue-islands'), 'content', 'js', 'vue-islands');
    const islands = fs.existsSync(islandDir)
      ? fs.readdirSync(islandDir).filter(function (name) { return /-island\.js$/.test(name); })
      : [];
    pass('Vue铁律：进包岛产物在扫（现 ' + islands.length + ' 份）', islands.length >= 2);
    islands.forEach(function (name) {
      const kb = fs.statSync(path.join(islandDir, name)).size / 1024;
      pass('Vue铁律：' + name + ' 体积 < 150KB（现 ' + kb.toFixed(1) + '）', kb < 150);
    });
  }

  /* 红类 chunk-relocation-stale-order-assert 的防红：本判据只认清单在册、不钉文件在哪一包，
     代码搬家（relocation）不再触发 stale order assert。class 登记缺失也要红——
     防红册是这一类不再复现的可审计凭据，不能只靠判据文本声明。 */
  const prevention = (function () {
    try {
      const p = path.join(root, 'regression/manifests/red-prevention-classes.json');
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      const c = (j.classes || {})['chunk-relocation-stale-order-assert'];
      return !!(c && /eliminated/.test(String(c.level || '')));
    } catch (e) { return false; }
  })();
  pass('chunk-relocation-stale-order-assert 红类已结构消除登记', prevention);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/ship-spec-lock', run, ruleStampCovers: ruleStampCovers };
