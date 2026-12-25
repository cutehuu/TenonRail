'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * App 域名收口 · 预写锁
 * （docs/鲁班锁-App域名收口实施方案-2026-10-29.md）
 *
 * 守：App 对外绝对地址统一 https://example.com/tenonrail；
 *     example.invalid 只留在 host 识别分支、旧链接白名单、OSS CNAME 与 Android 壳。
 *
 * 必改字面（与方案逐字）：https://example.com/tenonrail/?id=
 *
 * 防：!/旧域分享链接/
 * 防：!/旧域 APK 链接/
 * 防：!/旧域 OTA 基址/
 * 防：!/旧域法律页/
 * 防：!/支付白名单仍信任旧域/
 * 防：!/落地页仍指旧域/
 * 防：!/工具链仍发旧域/
 * 防：!/新锁没挂表/
 * 防：!/https://example.invalid/tenonrail.apk/
 * 防：!/host === 'example.invalid'/
 * 防：!/oss.example.invalid/
 * 防：!/deploy-orchestrator.cjs ota_fast/
 * 防：!/本刀把接口前缀改成 v1/
 * 防：!/取址单口被异步化/
 * 防：!/取址单口新增全局名/
 * 防：!/APP 优先取址白名单再扩大/
 * 防：!/第四批把相对字面改走单口/
 * 防：!/第四批提前写 api\/v1\//
 * 防：!/await fetch(base + '/api/get-unread-messages.php'/
 * 防：!/fetch(base + '/' + p/
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const RUN = 'regression/run.cjs';

const PRODUCT = [
  'content/js/config.js',
  'content/js/native/native-config.js',
  'content/js/native/native-ota.js',
  'content/js/native/native-share.js',
  'content/js/native/native-apk.js',
  'content/js/nativePlayerTrack.js',
  'content/js/playerDocExport.js',
  'content/js/tenonrailApkGate.js',
  'content/js/tenonrailChazuoAssetBase.js',
  'content/js/tenonrailContentProfile.js',
  'content/js/tenonrailProfilePrivacy.js',
  'content/js/tenonrailThemeEngine.js',
  'content/js/tenonrailVipPay.js',
  'content/js/tenonrailLoginModal.js',
  'content/player-shell/tenonrailPlayerShareSheet.js',
  'content/partials/profile-overlays/works.php',
  'content/partials/profile-overlays/about-legal.php',
  'includes/tenonrail_app_state.php',
  'includes/tenonrail_app_version.php',
  'includes/tenonrail_native_ota_core.php',
  'includes/tenonrail_release_channel.php',
  'includes/tenonrail_share_meta.php',
  'share/index.php',
  'share/share.js',
  'download/index.html',
  'legal/terms.html',
  'legal/privacy.html',
  'legal/collect.html',
  'legal/paid/terms.html',
  'legal/paid/privacy.html',
  'legal/paid/collect.html',
];

const FORBIDDEN = [
  ['https://example.invalid/tenonrail.apk', '旧域 APK 链接'],
  ['https://example.invalid/download/', '旧域下载页'],
  ['https://example.invalid/legal/', '旧域法律页'],
  ['https://example.invalid/?id=', '旧域分享链接'],
  ['https://example.invalid/share/?id=', '旧域分享落地'],
  ['https://example.invalid/skins/', '旧域皮肤资源'],
  ['https://example.invalid/app/mobile/', '旧域 OTA 基址'],
];

function read(rel) {
  const abs = path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* ── API-URL-CHOKE（11-03 前端取址单口）：改前清单钉死在这里，差集为空才算过 ── */

// 本刀改了取址形的五件（config.js 是单口自己，不进这份清单）
// content/js/content-app.js 那两处留在第二批：该件在质检里没有验收挂钩，动它就得同笔补挂钩＝行为改动，越出本刀「只改拼地址那几行」
const CHOKE_TOUCHED = [
  'content/js/tenonrail-behavior-logger.js',
  'content/js/tenonrailProfileCore.js',
  'content/js/tenonrailRandomActCount.js',
  'content/js/tenonrailRandomPick.js',
  'content/js/tenonrailWorkLikeBtn.js',
];

// 逐件端点在册（＝改前那一份清单，由 git show HEAD 现抄，不是估计）
const CHOKE_ROSTER = {
  'content/js/tenonrail-behavior-logger.js': ['api/log-user-event.php'],
  'content/js/tenonrailProfileCore.js': ['api/redemption-code.php'],
  'content/js/tenonrailRandomActCount.js': ['api/work-like-get.php'],
  'content/js/tenonrailRandomPick.js': ['api/discover/ranks.php'],
  'content/js/tenonrailWorkLikeBtn.js': ['api/work-like-get.php', 'api/work-like.php'],
};

// 过单口的全部端点（假域跟变要逐条走一遍）
const CHOKE_ENDPOINTS = [
  'api/library',
  'api/random/pool.php',
  'api/log-user-event.php',
  'api/redemption-code.php',
  'api/work-like-get.php',
  'api/work-like.php',
  'api/discover/ranks.php',
];

// 第二批在册：基址取「APP 优先」（TENONRAIL_APP_CONFIG 打头）的那七件，本刀一处没动
// （tenonrailCrashLog.js 于第 21 刀出册：改读自建 PARTS 零件表，反锁移入 ship-spec-lock 第 21 刀）
const CHOKE_DEFERRED = [
  'content/js/native/native-ota.js',
  'content/js/playerDocExport.js',
  'content/js/vipIntroModule.js',
  'content/js/tenonrailHomeVideo.js',
  'content/js/tenonrailAudioAccess.js',
  'content/js/tenonrailAppBuildInfo.js',
  'content/js/video-pager/video-pager-core.js',
];

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function has(rel, s) { return read(rel).indexOf(s) >= 0; }
  function none(rel, s) { return read(rel).indexOf(s) < 0; }

  pass('L1 服务端 legal 两条走新基址',
    has('includes/tenonrail_app_state.php', 'https://example.com/tenonrail/legal/privacy.html')
      && has('includes/tenonrail_app_state.php', 'https://example.com/tenonrail/legal/terms.html'));

  pass('L2 OTA 基址（latest/stable）走新基址',
    has('includes/tenonrail_native_ota_core.php', 'https://example.com/tenonrail/app/mobile/native/')
      && has('includes/tenonrail_release_channel.php', 'https://example.com/tenonrail/app/mobile/native-stable/'));

  pass('L3 APK 与版本页走新基址',
    has('includes/tenonrail_app_version.php', 'https://example.com/tenonrail/tenonrail.apk')
      && has('includes/tenonrail_app_version.php', 'https://example.com/tenonrail/download/'));

  pass('L4 分享 meta 与三处分享 URL 走新基址',
    has('includes/tenonrail_share_meta.php', 'https://example.com/tenonrail')
      && has('content/js/native/native-share.js', 'https://example.com/tenonrail/?id=')
      && has('content/js/native/native-share.js', 'https://example.com/tenonrail/share/?id=')
      && has('content/player-shell/tenonrailPlayerShareSheet.js', 'https://example.com/tenonrail/?id=')
      && has('content/js/nativePlayerTrack.js', 'https://example.com/tenonrail/?id='));

  pass('L5 APK 闸 canonical 且不再反向改写成旧域',
    has('content/js/tenonrailApkGate.js', 'https://example.com/tenonrail/tenonrail.apk')
      && none('content/js/tenonrailApkGate.js', "replace(/^https?:\\/\\/(www\\.)?songduke\\.com/i, 'https://example.invalid')"));

  pass('L6 客户端法律页兜底走新基址',
    has('content/js/native/native-ota.js', 'https://example.com/tenonrail/legal/terms.html')
      && has('content/js/tenonrailLoginModal.js', 'https://example.com/tenonrail/legal/terms.php')
      && has('content/js/tenonrailProfilePrivacy.js', 'https://example.com/tenonrail/legal/'));

  pass('L7 兜底基址走新域',
    has('content/js/cfg-boot.js', "var apiBase = 'https://example.com/tenonrail';")
      && has('content/js/native/native-config.js', "|| 'https://example.com/tenonrail'")
      && has('content/js/tenonrailThemeEngine.js', "|| 'https://example.com/tenonrail'"));

  pass('L8 支付白名单不再信任旧域',
    none('content/js/tenonrailVipPay.js', "paidOrigin === 'https://example.invalid'")
      && none('content/js/tenonrailVipPay.js', "indexOf('example.invalid')"));

  pass('L9 落地页/资料页/法律页无旧域绝对链接',
    none('download/index.html', 'https://example.invalid/')
      && none('share/index.php', 'https://example.invalid/')
      && none('share/share.js', 'https://example.invalid/')
      && none('content/partials/profile-overlays/works.php', 'https://example.invalid/')
      && ['legal/terms.html', 'legal/privacy.html', 'legal/collect.html',
        'legal/paid/terms.html', 'legal/paid/privacy.html', 'legal/paid/collect.html']
        .every(function (rel) { return none(rel, 'https://example.invalid/'); }));

  pass('L10 产品面禁止串为零（旧域分享/APK/OTA/法律）',
    PRODUCT.every(function (rel) {
      return FORBIDDEN.every(function (pair) { return none(rel, pair[0]); });
    }));

  const SCRIPTS = [
    'scripts/publish-mobile-native-ota.cjs',
    'scripts/mobile-native-ota-index.cjs',
    'scripts/ota-oss-pack.cjs',
    'scripts/tenonrail-page-build.cjs',
  ];
  const host = require('../../scripts/lib/tenonrail-project-config.cjs').host();
  function hasRegisteredBase(rel, suffix) {
    const source = read(rel);
    const name = source.match(/const\s+(\w+)\s*=\s*require\('\.\/lib\/tenonrail-project-config\.cjs'\)\.host\(\)/)?.[1];
    /* 2026-12-20 判据跟产线：站点子目录从 registry 的 webBase 读，旧字面量 '/tenonrail/...' 已清除。
       两种形态都认：①旧 'https://'+<host>+'/tenonrail/...' ②新 'https://'+<host>+cfg.get(...,'server.webBase')+'/...'。 */
    const legacy = !!name && [...source.matchAll(/'https:\/\/'\s*\+\s*(\w+)\s*\+\s*'([^']+)'/g)]
      .some(parts => parts[1] === name && parts[2].startsWith(suffix));
    const registered = !!name
      && (source.includes("get(undefined,'server.webBase')") || source.includes("get(undefined,'server.verifyBase')"))
      && (source.includes("'https://' + " + name) || source.includes("get(undefined,'server.verifyBase')"))
      && !source.includes("'/tenonrail/");
    return legacy || registered;
  }
  pass('L11 发版工具从登记拼 bundle_base',
    host === 'example.com' && SCRIPTS.every(rel => hasRegisteredBase(rel, '/tenonrail/app/mobile/native'))
      && SCRIPTS.every(rel => none(rel, 'https://example.invalid/app/mobile/')));

  const VERIFY = ['scripts/tenonrail-promote-stable.cjs','scripts/upload-native-deploy-fast.cjs','scripts/verify-native-app-server.cjs'];
  pass('L12 发版/校验从登记拼默认基址',
    host === 'example.com' && VERIFY.every(rel => hasRegisteredBase(rel, '/tenonrail')
      && none(rel, 'https://example.invalid')));
  const retired = require('node:child_process').spawnSync(process.execPath,
    [path.join(ROOT, 'scripts', 'promote-stable-release.cjs')], { encoding: 'utf8', timeout: 5000 });
  pass('旧正式转版入口只返回站长入口迁移结果', retired.status === 2
    && retired.stderr.includes('tenonrail-promote-stable.cjs --help'));
  const legacy = { process: {}, console: { error: text => { legacy.message = text; } } };
  require('node:vm').runInNewContext(read('scripts/deploy-release.cjs'), legacy, {timeout:1000});
  pass('L12b 旧入口只报告迁移，基址由实际上传与核验三条守',
    legacy.process.exitCode === 7 && legacy.message.includes('node scripts/tenonrail-console.cjs "发版" --exec'));

  pass('L16 OTA zip_url 归一到新基址',
    read('includes/tenonrail_native_ota_core.php').indexOf("basename($data['zip_url'])") >= 0);

  /* 2026-11-14 翻面：example.invalid 解析已停用（做 ICP），对外口径统一到 example.com。
     原断言把「外显 example.invalid」当契约，与事实相反；现轮改为要求五处外显全部指向
     example.com —— 仍是"五处同时在场"的强度，不是放宽。 */
  pass('L17 页面上外显统一为 example.com',
    read('content/js/playerDocExport.js').indexOf('鲁班锁：https://example.com/tenonrail/') >= 0
      && read('content/partials/profile-overlays/about-legal.php').indexOf('服务由 example.com 提供') >= 0
      && ['legal/terms.html', 'legal/privacy.html', 'legal/paid/terms.html', 'legal/paid/privacy.html']
        .every(function (rel) { return read(rel).indexOf('服务由 example.com 提供') >= 0; }));

  pass('L13 新锁已注册', read(RUN).indexOf("require('./local/domain-fold.cjs'),") >= 0);

  pass('L14 禁旧域 APK 链接（反锁）',
    !/https:\/\/songdu\.yun\/tenonrail\.apk/.test(read('content/js/tenonrailApkGate.js') + read('content/js/native/native-apk.js')));

  pass('L15 禁旧域分享链接（反锁）',
    !/https:\/\/songdu\.yun\/\?id=/.test(read('content/js/native/native-share.js') + read('content/player-shell/tenonrailPlayerShareSheet.js')));

  // 下面四枚＝UPDATE-TOAST-WEB-MISLABEL（11-03 甲案）：网页两处错标改「仅 App」；分享面只锁「不许过界」，本刀不改它一个字。
  const notifySrc = read('content/js/tenonrailProfileNotify.js');
  const shareSrc = read('content/js/native/native-share.js');
  pass('L16 网页通知腿写「仅 App」（paintNotifyStates() 的取值枝与 jumpSettings() 的 toast 枝，两处赋值）',
    /st && st\.noApi \? '仅 App'/.test(notifySrc) && notifySrc.indexOf("box.toast('仅 App')") >= 0);
  pass('L17 禁 网页腿再弹「请更新 App」（反锁）', !/请更新 App/.test(notifySrc));
  pass('L18 禁 把四处 !plug 门内 toast 删空、也禁删真旧壳四腿（native-share.js :112/:147/:185/:229）',
    !/if \(!plug \|\|[^)]*\) \{\s*\n\s*accept\(/.test(shareSrc)
      && (shareSrc.match(/nativeToast\('请更新 App'\)/g) || []).length === 8
      && (shareSrc.match(/not implemented/g) || []).length === 4);
  pass('L19 本锁件自证（§4.2-174：被点名的锁件正文须含自身全文路径与 readFileSync）',
    fs.readFileSync(path.join(ROOT, 'regression/local/domain-fold.cjs'), 'utf8').indexOf('UPDATE-TOAST-WEB-MISLABEL') >= 0);
  pass('L20 禁 靠注册新建套件放行本刀（并行期零新建；node scripts/tenonrail-suite-count.cjs --add 属越界形，计数一致由体检 A9 管）',
    !/--add/.test(read(RUN)) && /require\('\.\/local\/domain-fold\.cjs'\),/.test(read(RUN)));

  // ── API-URL-CHOKE：取址单口 L21–L29（11-03）──
  const CHOKE_SRC = read('content/js/config.js');

  function normEndpoint(p) {
    const q = String(p || '').replace(/^['"]/, '').replace(/^\.?\//, '').split('?')[0].replace(/\/+$/, '');
    if (!q || q === 'api') return null;
    return q.indexOf('api/') === 0 ? q : 'api/' + q;
  }
  function endpointsOf(rel) {
    const src = read(rel);
    const out = new Set();
    (src.match(/['"](?:\.?\/)?api\/[A-Za-z0-9._\/-]{2,}/g) || []).forEach(function (m) {
      const n = normEndpoint(m);
      if (n) out.add(n);
    });
    (src.match(/apiUrl\(\s*['"][^'"?]{2,}/g) || []).forEach(function (m) {
      const n = normEndpoint(m.replace(/apiUrl\(\s*['"]/, ''));
      if (n) out.add(n);
    });
    return out;
  }
  function onlyIn(a, b) {
    const out = [];
    a.forEach(function (x) { if (!b.has(x)) out.push(x); });
    return out;
  }
  const ROSTER_DIFF = [];
  CHOKE_TOUCHED.forEach(function (rel) {
    const now = endpointsOf(rel);
    const want = new Set(CHOKE_ROSTER[rel]);
    onlyIn(now, want).forEach(function (x) { ROSTER_DIFF.push(rel + '＋' + x); });
    onlyIn(want, now).forEach(function (x) { ROSTER_DIFF.push(rel + '－' + x); });
  });
  pass('L21 端点集合差集为空（本刀点名的五件，改后扫出的端点与改前在册清单一枚不多一枚不少）',
    ROSTER_DIFF.length === 0);
  pass('L22 取址单口在位（拼接只在 config.js 那一颗 apiUrl(name, query) 里做一次，五件全部走它；倒回就地拼基址即红）',
    /apiUrl: function \(name, query\) \{/.test(CHOKE_SRC)
      && CHOKE_TOUCHED.every(function (rel) {
        const src = read(rel);
        return /apiUrl/.test(src) && !/apiRoot\(\)\s*\+\s*['"]\/api\/[A-Za-z0-9._-]+\.php/.test(src);
      }));

  const BASE_LEGS = [
    ['无 location（Web 兜底）', {}, undefined, 'https://example.com/tenonrail'],
    ['APP 注入（TENONRAIL_APP_CONFIG.apiBase）', {}, {
      contentApiBase: 'https://fake-choke.test/tenonrail',
      apiBase: 'https://fake-choke.test/tenonrail',
    }, 'https://fake-choke.test/tenonrail'],
    ['旧域独立部署（host 枝）', { origin: 'https://example.invalid', pathname: '/' }, undefined, 'https://example.invalid'],
    ['前缀枝（origin＋pathname）', { origin: 'https://example.com', pathname: '/fakeprefix/content/' }, undefined, 'https://example.com/fakeprefix'],
  ];
  function cfgAt(loc, appCfg) {
    const sb = { URL: URL };
    if (loc) sb.location = loc;
    if (appCfg) sb.TENONRAIL_APP_CONFIG = appCfg;
    /* 取址初值自 K37-a-1 起由纯数据源 cfg-boot.js 提供：联跑两件才是完整的「假域跟变」形态，
       只跑 config.js 会因读不到 TENONRAIL_CFG_BOOT 而退缺省，那是件序缺失不是跟变失效。 */
    vm.runInNewContext(read('content/js/cfg-boot.js'), sb);
    vm.runInNewContext(CHOKE_SRC, sb);
    return sb.TENONRAIL_CONTENT_CONFIG || {};
  }
  const FOLLOW_FAIL = [];
  BASE_LEGS.forEach(function (leg) {
    const cfg = cfgAt(leg[1], leg[2]);
    if (String(cfg.apiBase) !== leg[3]) { FOLLOW_FAIL.push(leg[0] + ':基址=' + cfg.apiBase); return; }
    if (typeof cfg.apiUrl !== 'function') { FOLLOW_FAIL.push(leg[0] + ':没有 apiUrl'); return; }
    CHOKE_ENDPOINTS.forEach(function (ep) {
      const got = cfg.apiUrl(ep);
      const want = leg[3] + '/' + ep;
      if (got !== want) FOLLOW_FAIL.push(leg[0] + ':' + ep + '=' + got);
    });
  });
  pass('L23 假域跟变（四条腿各换一次基址，在册七条端点逐条跟着变＝这才是"收敛"的凭据，不是"字面没了"）',
    FOLLOW_FAIL.length === 0 && new Set(BASE_LEGS.map(function (l) { return l[3]; })).size === 4);

  const OLD = 'https://example.com/tenonrail';
  const EQ_CFG = cfgAt({}, undefined);
  const EQ_ROWS = [
    ['第二批形状预演 randomPoolUrl（该件本刀没动）', OLD + '/api/random/pool.php', function (c) { return c.apiUrl('random/pool.php'); }],
    ['第二批形状预演 libraryApi（该件本刀没动）', OLD + '/api/library', function (c) { return c.apiUrl('library'); }],
    ['profileCore 兑换码', OLD + '/api/redemption-code.php', function (c) { return c.apiUrl('api/redemption-code.php'); }],
    ['profile 家族经 box.apiUrl 的上传头像', OLD + '/api/upload_avatar.php', function (c) { return c.apiUrl('api/upload_avatar.php'); }],
    ['work-like-get 带查询串', OLD + '/api/work-like-get.php?id=42', function (c) { return c.apiUrl('api/' + 'work-like-get.php?id=42'); }],
    ['work-like POST', OLD + '/api/work-like.php', function (c) { return c.apiUrl('api/work-like.php'); }],
    ['ranks 榜', OLD + '/api/discover/ranks.php', function (c) { return c.apiUrl('discover/ranks.php'); }],
    ['行为日志', OLD + '/api/log-user-event.php', function (c) { return c.apiUrl('api/log-user-event.php'); }],
    ['带前导斜杠的形状（改前由兜底基址拼出）', OLD + '/api/library', function (c) { return c.apiUrl('/api/library'); }],
  ];
  const EQ_FAIL = EQ_ROWS.filter(function (row) { return row[2](EQ_CFG) !== row[1]; }).map(function (r) { return r[0]; });
  pass('L24 逐字等价表（九行改前表达式与改后单口输出逐字节相等，零语义改动这条才算证过）',
    EQ_FAIL.length === 0
      // 降级腿：profileCore／behavior-logger 两颗本地 apiUrl 只在路径已带 api/ 时才走单口，其余形状保持改前拼接
      && /rel\.indexOf\('api\/'\) === 0/.test(read('content/js/tenonrailProfileCore.js'))
      && /rel\.indexOf\('api\/'\) === 0/.test(read('content/js/tenonrail-behavior-logger.js')));

  const ALLCHOKE = CHOKE_SRC + '\n' + CHOKE_TOUCHED.map(read).join('\n');
  pass('L25 禁 本刀把接口前缀改成 v1（硬边界「不在本刀切 v1 前缀」，反锁）',
    !/\/api\/v[0-9]+\//.test(ALLCHOKE) && !/apiUrl\(\s*['"]v[0-9]+\//.test(ALLCHOKE));
  pass('L26 禁 取址单口被异步化（config.js 里出现 async／await／new Promise 任一＝语义改动，反锁）',
    !/(?:async |await |new Promise)/.test(CHOKE_SRC));
  pass('L27 禁 取址单口新增全局名（config.js 只许挂 TENONRAIL_CONTENT_CONFIG 一个名，反锁）',
    !/(?:global|window)\.(?!TENONRAIL_CONTENT_CONFIG)[A-Za-z_$][A-Za-z0-9_$]*\s*=[^=]/.test(CHOKE_SRC));
  pass('L28 禁 把第二批在册七件的 APP 优先基址改半截（本刀一枚没动；它们仍自己读 TENONRAIL_APP_CONFIG 取基址，反锁）',
    CHOKE_DEFERRED.every(function (rel) {
      const src = read(rel);
      return /TENONRAIL_APP_CONFIG/.test(src) && !/cfg\.apiUrl|TENONRAIL_CONTENT_CONFIG\.apiUrl/.test(src);
    }));
  pass('L29 本锁件自证（§4.2-174：被点名的锁件正文须含自身全文路径与 readFileSync）',
    fs.readFileSync(path.join(ROOT, 'regression/local/domain-fold.cjs'), 'utf8').indexOf('API-URL-CHOKE') >= 0);

  const B4_LITERAL_ROSTER = [
    ['content/js/message-detail/message-init.js', "/api/log-user-event.php"],
    ['content/js/message-list-absorb.js', "/tenonrail/api/get-messages.php"],
    ['content/js/messageListModule.js', "api/get-unread-messages.php"],
    ['content/js/messageListModule.js', "api/get-notification-counts.php"],
    ['content/js/messageListModule.js', "/api/log-user-event.php"],
    ['content/js/momentDetailModule.js', "/api/log-user-event.php"],
    ['content/js/native/native-auth.js', "api/logout.php"],
    ['content/js/native/native-bootstrap.js', "api/app-state.php"],
    ['content/js/native/native-player-bridge.js', "api/native-ota-manifest.php"],
    ['content/js/nativePlayerCues.js', "api/content/work.php?id="],
    ['content/js/notificationModule.js', "/api/get-comment-notifications.php"],
    ['content/js/notificationModule.js', "/api/mark-all-comment-notifications-read.php"],
    ['content/js/notificationModule.js', "/api/get-like-notifications.php"],
    ['content/js/notificationModule.js', "/api/mark-all-like-notifications-read.php"],
    ['content/js/notificationModule.js', "/api/log-user-event.php"],
    ['content/js/personal-home/personal-home-init.js', "api/user-stats.php?user_id="],
    ['content/js/personal-home/personal-home-init.js', "api/get-target-user-info.php?uid="],
    ['content/js/personal-home/personal-home-message.js', "api/follow/"],
    ['content/js/playerDocExport.js', "api/get-doc-export.php?id="],
    ['content/js/profilePlaybackLikes.js', "/api/listen-pref.php"],
    ['content/js/profileUserStats.js', "api/work-statistics.php"],
    ['content/js/profileUserStats.js', "api/user-stats.php?range="],
    ['content/js/profileUserStats.js', "api/user-ranking.php?type="],
    ['content/js/tenonrail-behavior-logger.js', "api/log-user-event.php"],
    ['content/js/tenonrailCatalogIndex.js', "api/library/favorites.php?ids_only=1"],
    ['content/js/tenonrailCatalogIndex.js', "api/library/history.php?ids_only=1"],
    ['content/js/tenonrailCatalogWorksScroll.js', "api/library/playlist.php?id="],
    ['content/js/tenonrailFetchAbort.js', "/api/random/pool.php"],
    ['content/js/tenonrailHomeVideo.js', "https://example.com/tenonrail/api/video-cover.php?k="],
    ['content/js/tenonrailHomeWarm.js', "api/library/history.php"],
    ['content/js/tenonrailHomeWarmPull.js', "api/random/pool.php?n="],
    ['content/js/tenonrailMomentsFilter.js', "api/moments.php?action=get_users"],
    ['content/js/tenonrailMomentsList.js', "api/moments.php?action=list&page="],
    ['content/js/tenonrailMomentsPublishUi.js', "/api/get-title-suggestions.php?keyword=${encodeURIComponent(trimmedKeyword)}&limit=10"],
    ['content/js/tenonrailPersonalBehavior.js', "api/user-behavior-log.php?user_id="],
    ['content/js/tenonrailPersonalBehavior.js', "api/user-behavior-dates.php?user_id="],
    ['content/js/tenonrailPersonalMoments.js', "api/moments.php?action=user_list&user_id="],
    ['content/js/tenonrailProfileAccount.js', "api/get-profile.php"],
    ['content/js/tenonrailProfileAccount.js', "api/send-email-code.php"],
    ['content/js/tenonrailProfileAccount.js', "api/send-sms.php"],
    ['content/js/tenonrailProfileAccount.js', "api/change-email.php"],
    ['content/js/tenonrailProfileAdminUsers.js', "api/app-users.php?page="],
    ['content/js/tenonrailProfileApply.js', "api/square/applies.php"],
    ['content/js/tenonrailProfileApply.js', "api/square/review.php"],
    ['content/js/tenonrailProfileApply.js', "api/promoter-applies.php"],
    ['content/js/tenonrailProfileInvitees.js', "api/list-invitees.php"],
    ['content/js/tenonrailProfilePassword.js', "api/get-profile.php"],
    ['content/js/tenonrailProfilePhone.js', "api/get-profile.php"],
    ['content/js/tenonrailProfilePhone.js', "api/send-sms.php"],
    ['content/js/tenonrailProfilePhone.js', "api/change-phone.php"],
    ['content/js/tenonrailProfilePrivacy.js', "api/get-profile.php"],
    ['content/js/tenonrailProfilePrivacy.js', "api/send-sms.php"],
    ['content/js/tenonrailProfilePrivacy.js', "api/delete-account.php"],
    ['content/js/tenonrailProfilePromoters.js', "api/promoter-list.php?page="],
    ['content/js/tenonrailProfilePromoters.js', "api/promoter-mine.php"],
    ['content/js/tenonrailProfilePromoters.js', "api/promoter-applies.php"],
    ['content/js/tenonrailProfileRedeem.js', "api/list-my-redemption-codes.php"],
    ['content/js/tenonrailRandomPickCloud.js', "api/random/pick.php"],
    ['content/js/tenonrailReleasePromote.js', "api/release-promote.php"],
    ['content/js/tenonrailReleasePromoteBar.js', "api/release-promote-progress.php?token="],
    ['content/js/tenonrailWorkCommentThread.js', "api/library/comments.php?id="],
    ['content/js/tenonrailWorkCommentThread.js', "api/library/comments.php"],
    ['content/js/tenonrailLibrary.js', "api/library/playlists.php"],
    ['content/js/tenonrailLibrary.js', "api/library/playlist.php?id="],
    ['content/js/tenonrailLibrary.js', "api/library/home-tingdan.php"],
    ['content/js/tenonrailLoginModal.js', "/api/check-username.php"],
    ['content/js/tenonrailLoginModal.js', "/api/send-sms.php"],
    ['content/js/tenonrailLoginModal.js', "/api/reset-password.php"],
    ['content/js/tenonrailLoginModal.js', "/api/register.php"],
    ['content/js/tenonrailLoginModal.js', "/api/login.php"],
    ['content/js/tenonrailUserWorks.js', "api/follow-read/list.php?ids_only=1"],
    ['content/js/tenonrailUserWorks.js', "api/follow-read/list.php?fill="],
    ['content/js/tenonrailUserWorks.js', "api/follow-read/delete.php"],
    ['content/js/tenonrailUserWorks.js', "api/square/"],
    ['content/js/vipIntroModule.js', "api/vip-shelf.php"],
    ['content/js/vipIntroModule.js', "api/promoter-apply.php"],
    ['content/player-shell/fullPlayerStudyExtras.js', "api/work-extras.php?id="],
    ['content/player-shell/lyrics-panel/lyrics-split.js', "api/lyric-split.php"],
    ['content/player-shell/lyricSplitPrefetch.js', "api/lyric-split.php?id="],
    ['content/player-shell/miniPlaylistLoad.js', "api/library/favorites.php"],
    ['content/player-shell/miniPlaylistLoad.js', "api/follow-read/list.php"],
    ['content/player-shell/miniPlaylistLoad.js', "api/library/history.php"],
    ['content/player-shell/tenonrailMyReadFabSync.js', "api/follow-read/has.php?work_id="],
    ['content/player-shell/tenonrailPlayerBind.js', "api/follow-read/list.php?work_id="],
    ['content/player-shell/tenonrailPlayerBindExtras.js', "api/library/comments.php?id="],
    ['content/player-shell/tenonrailPlayerMyRead.js', "api/follow-read/has.php?work_id="],
  ];
  const b4Missing = B4_LITERAL_ROSTER.filter(function (r) { return read(r[0]).indexOf(r[1]) < 0; });
  pass('L40 第四批字面仍在（逐件针还在文件里；拿掉就等于改了地址字节，差集不再为 0）',
    b4Missing.length === 0 && B4_LITERAL_ROSTER.length === 86);
  const b4Cfg = cfgAt({}, undefined);
  const b4Swap = B4_LITERAL_ROSTER.filter(function (r) {
    if (/^https?:\/\//i.test(r[1])) return false;
    var name = r[1].split('?')[0];
    var q = r[1].indexOf('?') >= 0 ? r[1].slice(name.length + 1) : '';
    return b4Cfg.apiUrl(name, q) === r[1];
  });
  pass('L41 第四批禁现在改走单口（非绝对字面的单口输出不得等于原字面，名单里也不得出现 api/v1/）',
    b4Swap.length === 0
    && B4_LITERAL_ROSTER.every(function (r) { return read(r[0]).indexOf('api/v1/') < 0; }));
  const b4Abs = B4_LITERAL_ROSTER.filter(function (r) { return /^https?:\/\//i.test(r[1]); });
  const b4Fake = cfgAt({}, { contentApiBase: 'https://fake-b4.test/tenonrail', apiBase: 'https://fake-b4.test/tenonrail' });
  pass('L42 第四批写死域名不跟假域（video-cover 那一行原样留着，假域单口不得等于写死的主机）',
    b4Abs.length === 1
    && b4Abs[0][1] === 'https://example.com/tenonrail/api/video-cover.php?k='
    && b4Fake.apiUrl('api/video-cover.php') !== 'https://example.com/tenonrail/api/video-cover.php'
    && read(b4Abs[0][0]).indexOf(b4Abs[0][1]) >= 0);

  // ===== B3 续格（API-URL-CHOKE-B3：C1 同枝七处。落刀前产品里还没有这七串，旧形必须在；
  // 落刀后七串必须同时在，半截落刀即红。既有 L1–L29 与 L40–L42 不删。）=====
  const B3_ROSTER = [
    ['content/js/messageListModule.js', "choke('api/get-unread-messages.php')"],
    ['content/js/messageListModule.js', "choke('api/get-notification-counts.php')"],
    ['content/js/notificationModule.js', 'choke(p)'],
    ['content/js/personal-home/personal-home-message.js', "choke('api/follow/' + rel)"],
    ['content/js/tenonrailUserWorks.js', 'choke(rel)'],
    ['content/js/tenonrailUserWorks.js', "choke('api/follow-read/delete.php')"],
    ['content/js/tenonrailRandomSkip.js', "choke('api/random/pool.php', qs)"],
  ];
  const B3_OLD = [
    ['content/js/messageListModule.js', "await fetch(base + '/api/get-unread-messages.php'"],
    ['content/js/messageListModule.js', "fetch(base + '/api/get-notification-counts.php'"],
    ['content/js/notificationModule.js', "fetch(base + '/' + p"],
    ['content/js/personal-home/personal-home-message.js', "return base + '/api/follow/'"],
    ['content/js/tenonrailUserWorks.js', "fetchJson(base + '/' + String(path"],
    ['content/js/tenonrailUserWorks.js', "base + '/api/follow-read/delete.php'"],
    ['content/js/tenonrailRandomSkip.js', "/api/random/pool.php?n=' + n"],
  ];
  const b3Hits = B3_ROSTER.filter(function (r) { return read(r[0]).indexOf(r[1]) >= 0; });
  const b3Landed = b3Hits.length === B3_ROSTER.length;
  const b3None = b3Hits.length === 0;
  pass('L34 第三批七处调用点：未落刀时七串都不在、旧形都在；落刀后七串必须同时在（readFileSync 逐件读，半截即红）',
    (b3Landed || b3None)
      && (b3Landed || B3_OLD.every(function (r) { return read(r[0]).indexOf(r[1]) >= 0; }))
      && B3_ROSTER.every(function (r) { return b3Landed ? read(r[0]).indexOf(r[1]) >= 0 : read(r[0]).indexOf(r[1]) < 0; }));

  const B3_ENDPOINTS = [
    'api/get-unread-messages.php',
    'api/get-notification-counts.php',
    'api/get-comment-notifications.php?limit=20',
    'api/follow/list.php',
    'api/follow-read/delete.php',
    'api/random/pick.php',
    'api/random/pool.php',
  ];
  const B3_LEGS = [
    ['无 location（Web 兜底）', {}, undefined, 'https://example.com/tenonrail'],
    ['APP 注入（TENONRAIL_APP_CONFIG.apiBase）', {}, {
      contentApiBase: 'https://fake-choke-b3.test/tenonrail',
      apiBase: 'https://fake-choke-b3.test/tenonrail',
    }, 'https://fake-choke-b3.test/tenonrail'],
    ['旧域独立部署（host 枝）', { origin: 'https://example.invalid', pathname: '/' }, undefined, 'https://example.invalid'],
    ['前缀枝（origin＋pathname）', { origin: 'https://example.com', pathname: '/b3prefix/content/' }, undefined, 'https://example.com/b3prefix'],
  ];
  const B3_FOLLOW_FAIL = [];
  B3_LEGS.forEach(function (leg) {
    const cfg = cfgAt(leg[1], leg[2]);
    if (typeof cfg.apiUrl !== 'function') { B3_FOLLOW_FAIL.push(leg[0] + ':没有 apiUrl'); return; }
    B3_ENDPOINTS.forEach(function (ep) {
      const plain = ep.replace(/\?.*$/, '');
      const got = cfg.apiUrl(ep.indexOf('?') >= 0 ? plain : ep, ep.indexOf('?') >= 0 ? ep.slice(plain.length + 1) : '');
      if (got !== leg[3] + '/' + ep) B3_FOLLOW_FAIL.push(leg[0] + ':' + ep + '=' + got);
    });
  });
  pass('L35 第三批假域跟变（四条腿各换一次基址，在册七枚端点逐条跟着变）',
    B3_FOLLOW_FAIL.length === 0 && new Set(B3_LEGS.map(function (l) { return l[3]; })).size === 4);

  pass('L36 禁 第三批退回裸拼（落刀前三形必须在；落刀后 await fetch(base + 与 fetch(base + \'/\' + p 与 pool.php?n= 不得复活）',
    b3Landed
      ? !/await fetch\(base \+ '\/api\/get-unread-messages\.php'/.test(read('content/js/messageListModule.js'))
        && !/fetch\(base \+ '\/' \+ p/.test(read('content/js/notificationModule.js'))
        && !/\/api\/random\/pool\.php\?n=' \+ n/.test(read('content/js/tenonrailRandomSkip.js'))
      : /await fetch\(base \+ '\/api\/get-unread-messages\.php'/.test(read('content/js/messageListModule.js'))
        && /fetch\(base \+ '\/' \+ p/.test(read('content/js/notificationModule.js'))
        && /\/api\/random\/pool\.php\?n=' \+ n/.test(read('content/js/tenonrailRandomSkip.js')));

  pass('L37 禁 第三批把单口问到 APP 优先腿上（TENONRAIL_APP_CONFIG || {}).apiUrl 不得出现在随机两件）',
    !/TENONRAIL_APP_CONFIG \|\| \{\}\)\.apiUrl/.test(read('content/js/tenonrailRandomPickCloud.js') + read('content/js/tenonrailRandomSkip.js')));

  pass('L38 禁 第三批删降级腿（落刀后未读／通知计数／跟读列表三处必须留下改前那半行）',
    !b3Landed
    || ((read('content/js/messageListModule.js').match(/: base \+ '\/api\/get-(unread-messages|notification-counts)\.php'/g) || []).length === 2
      && read('content/js/tenonrailUserWorks.js').indexOf(": base + '/' + rel") >= 0));

  pass('L39 禁 第三批在本刀切 v1 前缀（本刀所收各件正文不得出现 api/v1/）',
    !/api\/v1\//.test(B3_ROSTER.map(function (r) { return read(r[0]); }).join('')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/domain-fold', run: run };
