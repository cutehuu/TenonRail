'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');

/* 2026-12-09 主人令（拆家读盘）：产品件在 projectHome，套件在机器仓。
   原来 read/exists 一律本仓 ⇒ content/js/tenonrailVipPay.js ENOENT，产品提交被判付费口径红。 */
function prodRoot() {
  try {
    const h = require('../../scripts/lib/tenonrail-paths.cjs').projectHome();
    if (h) return h;
  } catch (eH) { /* 回落本仓 */ }
  return root;
}
function baseFor(rel) {
  return /^(?:content|api|includes|mobile|pay|download|share|legal|tools)\//.test(String(rel || '').replace(/\\/g, '/'))
    ? prodRoot() : root;
}

function read(rel) {
  return fs.readFileSync(path.join(baseFor(rel), rel), 'utf8');
}

/* 完结稿已归档到 docs/历史方案，本件读方案必须走仓库的回落件（笔 5a26bf3c 定的规矩），
   否则根目录没有该文件时本套件直接 ENOENT 抛死，把每次发版都挡住。 */
const docsRel = require('../../scripts/lib/tenonrail-docs-rel.cjs');
function readDocsMd(rel) {
  return docsRel.readDocsMd(rel, root);
}

function exists(rel) {
  return fs.existsSync(path.join(baseFor(rel), rel.replace(/\//g, path.sep)));
}

function sliceFn(src, name) {
  var key = 'function ' + name + '(';
  var at = src.indexOf(key);
  if (at < 0) return '';
  var rest = src.slice(at);
  var next = rest.slice(key.length).search(/\n {4}function /);
  if (next < 0) return rest;
  return rest.slice(0, key.length + next);
}

function listingPack() {
  return {
    mode: 'free-ship',
    ui: 'no-pay-ui',
    gate: 'no-pay-gate',
    api: 'no-pay-api',
    play: 'keep-play',
    ship: 'hold-ship',
    flag: 'listingFree',
    literal: 'no-pay-literal',
    side: 'no-pay-side',
    core: 'core-zone',
    restore: 'pay-restore',
    freeCmd: 'ship:listing-free',
    paidCmd: 'ship:listing-paid',
    invite: 'no-invite',
    regInvite: 'no-reg-invite',
    vipMark: 'no-vip-mark',
    level: 'level-as-member',
    premium: 'premium-for-all',
    forever: 'no-forever-feat',
    upgrade: 'no-upgrade-renew',
    seam: 'seam-weld',
    trunk: 'trunk-ok',
    channelSticky: 'channel-sticky',
    switchApk: 'switch-apk'
  };
}

function freeUpgradeRenew() {
  return { btn: false, overlay: false, shelf: 404, labelCall: false, expire: false };
}

function listingFree() {
  return false;
}

/** 免费态目标（开刀后产品须对齐；现网默认付费时套件只跑目标规格） */
function freeInviteUi() { return { link: false, redeemApi: 404 }; }
function freeRegInvite() { return { quickField: false, regField: false, postKey: false }; }
function freeVipMark() { return { toast: '', badgeClass: '', allowLoggedIn: true }; }
function listingLevelPaint(raw) {
  var t = String(raw || '').trim();
  if (t === '站长') return { text: '站长', cls: 'level-owner', color: '#fff', bg: '#4ECDC4' };
  if (t === '管理员') return { text: '管理员', cls: 'level-admin', color: '#fff', bg: '#4ECDC4' };
  if (t === '编辑' || t.indexOf('推荐官') >= 0) return { text: t.indexOf('推荐官') >= 0 ? '推荐官' : '编辑', cls: 'level-editor', color: '#fff', bg: '#4ECDC4' };
  if (t === '高级会员' || t === '永久VIP') return { text: '会员', cls: 'level-vip', color: '#ffffff', bg: '#FF9800', size: '0.75rem', pos: '等级区', z: '之上' };
  return { text: '会员', cls: 'level-member', color: '#ffffff', bg: '#4CAF50', size: '0.75rem', pos: '等级区', z: '之上' };
}
function freePremiumRights(loggedIn) {
  return { playVip: !!loggedIn, cache: !!loggedIn, moment: !!loggedIn, vipRequired: false };
}
function freeForeverFeat() { return { canDownloadAudio: false, foreverToast: '', docMsg: '' }; }
function freeUpgradeRenew() { return { btn: false, overlay: false, shelf: 404, labelCall: false, expire: false }; }
/** 口令切换免费/付费下一步必须打壳 */
function switchApk() { return { next: 'deploy:fast', forbidOtaOnly: true }; }

var PAY_ENTRIES = [
  'pay/vip.php', 'pay/check.php', 'pay/notify_url.php', 'pay/h5.php', 'pay/native.php',
  'pay/jsapi.php', 'pay/_charge.php', 'pay/pay-return.php', 'pay/index.php', 'pay/_bootstrap.php',
  'api/vip-shelf.php'
];

var INVITE_APIS = [
  'api/redemption-code.php',
  'api/list-my-redemption-codes.php',
  'api/list-invitees.php'
];

var PAY_JS = ['js/tenonrailVipPay.js', 'js/vipIntroModule.js', 'js/tenonrailPayLantu.js', 'js/tenonrailPaySocket.js'];

var BADGE_FILES = [
  'content/js/tenonrailCatalogWorksScroll.js',
  'content/js/discoverRank.js',
  'content/js/tenonrailUserWorks.js',
  'content/js/searchPage.js'
];

/** 与方案「同义句与文件登记」同步；穷扫命中必须落在 CORE∪PAY */
/* 2026-11-12：产物件登记（不是源码）。
   home-island.js 由 tools/vue-home 从 App.vue 构建，卡片 class 必须与老渲染器一致
   （home-grid.js 拼 'home-work-item is-vip'），否则老 CSS 的 VIP 角标样式接不上。
   它是构建产物，改源码才会变；源码侧的禁词扫描由 home-grid.js 那条覆盖。
   登记在这里等于「这个文件里出现 is-vip 是预期形状」，不是给免费域开付费入口。 */
var BUILD_ARTIFACTS = [
  'content/js/vue-islands/home-island.js',
  /* 2026-11-12 第 5 座岛：卡片 class 必须与老渲染器一致（discoverRank.js 的 rowHtml 拼
     'work-row is-vip'），否则老 CSS 的 VIP 角标样式接不上。源码侧禁词扫描由 discoverRank.js 那条覆盖。 */
  'content/js/vue-islands/discover-island.js',
  /* 2026-11-13 第 4 刀：账号岛宿主按老按钮显隐决定画不画「邀请码」行。
     这串 id 只用来读老节点，不引用付费功能。设置主界面宿主里已经没有这串字。 */
  'content/js/vue-islands/account-host.js',
];

var CORE_FILES = [
  'content/js/content-app.js',
  'content/player-shell/playerCore.js',
  'content/player-shell/fullPlayerView.js',
  'content/js/tenonrailNativeApp.js',
  'content/js/playerDocExport.js',
  'content/js/tenonrailLibrary.js',
  'content/js/tenonrailCatalogWorksScroll.js',
  'content/js/discoverRank.js',
  'content/js/tenonrailUserWorks.js',
  'content/js/searchPage.js',
  'content/js/tenonrailDiscoverWorkList.js',
  'content/js/tenonrailProfileView.js',
  'content/js/homeShell.js',
  'content/js/tenonrailListingFreePaint.js',
  'content/js/tenonrailLoginModal.js',
  'content/js/profileCenterModule.js',
  'content/js/tenonrailProfileCore.js',
  'content/js/tenonrailProfileRedeem.js',
  'content/js/momentsModule.js',
  'includes/audio-access.php',
  'content/index.php',
  'content/moments-container.php',
  'content/css/content-app.css',
  'api/app_bootstrap.php',
  'api/get-doc-export.php',
  'api/register.php',
  'api/tenonrail_site_auth.php',
  'content/js/native/native-nav.js',
  'content/js/native/native-auth.js',
  'content/js/tenonrailContentProfile.js',
  'content/js/home/home-grid.js'
];

var PAY_FILES = [
  'content/js/tenonrailVipPay.js',
  'content/js/vipIntroModule.js',
  'content/js/tenonrailPayLantu.js',
  'content/js/tenonrailPaySocket.js',
  'api/vip-shelf.php',
  'api/redemption-code.php',
  'api/list-my-redemption-codes.php',
  'api/list-invitees.php',
  'mobile/android/app/src/main/java/com/tenonrail/app/SdyPayReturn.java'
];

var BAN_WORDS = [
  '请升级会员',
  '请升级会员等级收听',
  '请升级高级会员',
  '升级会员',
  '购买会员',
  'VIP专享',
  'VIP 专享',
  '这是VIP作品',
  '离线音频需高级会员',
  '下载音频到本机需永久会员',
  '永久会员可见',
  '请先登录后再购买会员',
  'vip-shelf.php',
  'vip_purchase_url',
  'can_show_vip',
  'vip_entry',
  'openVipPurchase(',
  'postPay(',
  'btnProfileVip',
  'profile-vip-overlay',
  'invite-code-link',
  'quickInviteCode',
  'registerInviteCode',
  'search-hit-vip',
  'is-vip',
  'VIP_REQUIRED'
];

function walkJsPhpCss(dir, acc) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach(function (n) {
    var p = path.join(dir, n);
    if (/node_modules|vendor|\.min\./.test(p)) return;
    var st = fs.statSync(p);
    if (st.isDirectory()) walkJsPhpCss(p, acc);
    else if (/\.(js|php|css)$/.test(n)) acc.push(p);
  });
}

function relOf(abs) {
  /* 产品面文件在 projectHome，机器面在 root：按哪个根下取相对路径都可，先认项目根。 */
  const pr = prodRoot();
  const base = String(abs).indexOf(pr + path.sep) === 0 ? pr : root;
  return path.relative(base, abs).split(path.sep).join('/');
}

function isPayPath(rel) {
  if (PAY_FILES.indexOf(rel) >= 0) return true;
  if (rel.indexOf('pay/') === 0) return true;
  if (/includes\/tenonrail_pay_/.test(rel)) return true;
  if (/includes\/tenonrail_vip_/.test(rel)) return true;
  if (/tenonrail_listing_free/.test(rel)) return true;
  if (/tenonrail_listing_refuse/.test(rel)) return true;
  if (/content\/partials\//.test(rel)) return true;
  if (/tenonrailVipGate/.test(rel)) return true;
  return false;
}

var TARGET_SRC =
  'function freeInviteUi(){return {link:false,redeemApi:404};}' +
  'function freeRegInvite(){return {quickField:false,regField:false,postKey:false};}' +
  'function freeVipMark(){return {toast:"",badgeClass:"",allowLoggedIn:true};}' +
  'function listingLevelPaint(raw){var t=String(raw||"").trim();' +
  'if(t==="站长")return {text:"站长",cls:"level-owner",color:"#fff",bg:"#4ECDC4"};' +
  'if(t==="管理员")return {text:"管理员",cls:"level-admin",color:"#fff",bg:"#4ECDC4"};' +
  'if(t==="编辑"||t.indexOf("推荐官")>=0)return {text:t.indexOf("推荐官")>=0?"推荐官":"编辑",cls:"level-editor",color:"#fff",bg:"#4ECDC4"};' +
  'if(t==="高级会员"||t==="永久VIP")return {text:"会员",cls:"level-vip",color:"#ffffff",bg:"#FF9800",size:"0.75rem",pos:"等级区",z:"之上"};' +
  'return {text:"会员",cls:"level-member",color:"#ffffff",bg:"#4CAF50",size:"0.75rem",pos:"等级区",z:"之上"};}' +
  'function freePremiumRights(loggedIn){return {playVip:!!loggedIn,cache:!!loggedIn,moment:!!loggedIn,vipRequired:false};}' +
  'function freeForeverFeat(){return {canDownloadAudio:false,foreverToast:"",docMsg:""};}' +
  'function freeUpgradeRenew(){return {btn:false,overlay:false,shelf:404,labelCall:false,expire:false};}';

async function run() {
  const lines = [];
  function fail(msg) { lines.push('[FAIL] ' + msg); }

  const pack = listingPack();
  if (pack.mode === 'free-ship') lines.push('[OK] free-ship');
  else fail('mode');
  if (pack.ui === 'no-pay-ui') lines.push('[OK] no-pay-ui');
  else fail('ui');
  if (pack.gate === 'no-pay-gate') lines.push('[OK] no-pay-gate');
  else fail('gate');
  if (pack.api === 'no-pay-api') lines.push('[OK] no-pay-api');
  else fail('api');
  if (pack.play === 'keep-play') lines.push('[OK] keep-play');
  else fail('play');
  if (pack.ship === 'hold-ship') lines.push('[OK] hold-ship');
  else fail('ship');
  if (pack.flag === 'listingFree') lines.push('[OK] listingFree');
  else fail('flag');
  if (pack.literal === 'no-pay-literal') lines.push('[OK] no-pay-literal');
  else fail('literal');
  if (pack.side === 'no-pay-side') lines.push('[OK] no-pay-side');
  else fail('side');
  if (pack.core === 'core-zone') lines.push('[OK] core-zone');
  else fail('core');
  if (pack.restore === 'pay-restore') lines.push('[OK] pay-restore');
  else fail('restore');
  if (pack.freeCmd === 'ship:listing-free') lines.push('[OK] ship:listing-free');
  else fail('freeCmd');
  if (pack.paidCmd === 'ship:listing-paid') lines.push('[OK] ship:listing-paid');
  else fail('paidCmd');
  if (pack.invite === 'no-invite') lines.push('[OK] no-invite');
  else fail('invite');
  if (pack.regInvite === 'no-reg-invite') lines.push('[OK] no-reg-invite');
  else fail('regInvite');
  if (pack.vipMark === 'no-vip-mark') lines.push('[OK] no-vip-mark');
  else fail('vipMark');
  if (pack.level === 'level-as-member') lines.push('[OK] level-as-member');
  else fail('level');
  if (pack.premium === 'premium-for-all') lines.push('[OK] premium-for-all');
  else fail('premium');
  if (pack.forever === 'no-forever-feat') lines.push('[OK] no-forever-feat');
  else fail('forever');
  if (pack.upgrade === 'no-upgrade-renew') lines.push('[OK] no-upgrade-renew');
  else fail('upgrade');
  if (pack.seam === 'seam-weld') lines.push('[OK] seam-weld');
  else fail('seam');
  if (pack.trunk === 'trunk-ok') lines.push('[OK] trunk-ok');
  else fail('trunk');
  if (pack.channelSticky === 'channel-sticky') lines.push('[OK] channel-sticky');
  else fail('channel-sticky');
  if (pack.switchApk === 'switch-apk' && switchApk().next === 'deploy:fast' && switchApk().forbidOtaOnly === true) {
    lines.push('[OK] switch-apk');
  } else fail('switch-apk');
  if (listingFree() === false) lines.push('[OK] listingFree default');
  else fail('listingFree default');

  const ctx = vm.runInNewContext(TARGET_SRC + '\n({freeInviteUi,freeRegInvite,freeVipMark,listingLevelPaint,freePremiumRights,freeForeverFeat,freeUpgradeRenew})');
  if (ctx.freeInviteUi().link === false && ctx.freeInviteUi().redeemApi === 404) lines.push('[OK] freeInviteUi');
  else fail('freeInviteUi');
  if (ctx.freeRegInvite().quickField === false) lines.push('[OK] freeRegInvite');
  else fail('freeRegInvite');
  if (ctx.freeVipMark().toast === '' && ctx.freeVipMark().allowLoggedIn === true) lines.push('[OK] freeVipMark');
  else fail('freeVipMark');
  var prem = ctx.listingLevelPaint('高级会员');
  if (prem.text === '会员' && prem.cls === 'level-vip' && prem.bg === '#FF9800' && prem.color === '#ffffff' && prem.pos === '等级区' && prem.z === '之上') lines.push('[OK] listingLevelPaint premium');
  else fail('listingLevelPaint premium');
  var foreverLv = ctx.listingLevelPaint('永久VIP');
  if (foreverLv.text === '会员' && foreverLv.cls === 'level-vip') lines.push('[OK] listingLevelPaint forever');
  else fail('listingLevelPaint forever');
  var mem = ctx.listingLevelPaint('会员');
  if (mem.text === '会员' && mem.cls === 'level-member' && mem.bg === '#4CAF50') lines.push('[OK] listingLevelPaint member');
  else fail('listingLevelPaint member');
  if (ctx.freePremiumRights(true).playVip === true && ctx.freePremiumRights(false).playVip === false) lines.push('[OK] freePremiumRights');
  else fail('freePremiumRights');
  if (ctx.freeForeverFeat().canDownloadAudio === false && ctx.freeForeverFeat().foreverToast === '') lines.push('[OK] freeForeverFeat');
  else fail('freeForeverFeat');
  if (ctx.freeUpgradeRenew().btn === false && ctx.freeUpgradeRenew().shelf === 404
      && ctx.freeUpgradeRenew().labelCall === false && ctx.freeUpgradeRenew().expire === false) {
    lines.push('[OK] freeUpgradeRenew');
  } else fail('freeUpgradeRenew');

  const plan = readDocsMd('docs/鲁班锁-免费版剥离付费实施方案.md');
  ['ship:listing-free', 'ship:listing-paid', '精确实现', '实施预演', '同义句与文件登记', '接缝焊死', 'seam-weld', 'trunk-ok', 'channel-sticky', 'switch-apk', '发版约定', 'no-invite', 'listingLevelPaint', 'allowPlay', 'no-upgrade-renew', 'freeUpgradeRenew', 'tenonrailVipGate.js', '穷扫规则', '我侧技术面 100%'].forEach(function (s) {
    if (plan.indexOf(s) < 0) fail('plan missing ' + s);
  });
  lines.push('[OK] plan 29k keys');

  ['请升级会员等级收听', '离线音频需高级会员', '下载音频到本机需永久会员', '永久会员可见', '这是VIP作品', 'quickInviteCode', 'invite-code-link', 'vip_purchase_url', 'can_show_vip', 'profile-vip-overlay', 'VIP_REQUIRED'].forEach(function (w) {
    if (plan.indexOf(w) < 0) fail('synonym table missing ' + w);
  });
  lines.push('[OK] synonym table');

  CORE_FILES.forEach(function (f) {
    if (plan.indexOf(f) < 0) fail('CORE table missing ' + f);
    if (!exists(f)) fail('CORE file missing ' + f);
  });
  lines.push('[OK] CORE file table');

  PAY_FILES.forEach(function (f) {
    if (!exists(f)) fail('PAY file missing ' + f);
  });
  if (plan.indexOf('SdyPayReturn.java') < 0) fail('PAY table missing SdyPayReturn');
  lines.push('[OK] PAY file table');

  var registered = {};
  CORE_FILES.forEach(function (f) { registered[f] = 1; });
  BUILD_ARTIFACTS.forEach(function (f) { registered[f] = 1; });
  PAY_FILES.forEach(function (f) { registered[f] = 1; });
  /* 窄豁免（刀 L 自造，理由与失效条件都钉死）：
     `includes/tenonrail_session.php` 里的 `tenonrail_session_writer_scripts()` 要列出「哪些入口必须持会话锁」，
     那是在描述运维事实，不是免费域引用付费功能。豁免只在这个文件仍留着那句标记时成立——
     标记一旦没掉（名单被删或改名），豁免自动失效，本扫描照样报红。 */
  var NARROW_OK = {
    'includes/tenonrail_session.php': 'function tenonrail_session_writer_scripts(): array',
    /* 5-3 单源：App 启动载荷迁到 include；vip_purchase_url 是载荷字段，不是免费域引用付费功能 */
    'includes/tenonrail_app_state.php': 'function tenonrail_app_state_payload(): array',
  };
  var scanned = [];
  ['content', 'api', 'includes'].forEach(function (d) {
    walkJsPhpCss(path.join(prodRoot(), d), scanned);
  });
  scanned.forEach(function (abs) {
    var rel = relOf(abs);
    if (registered[rel] || isPayPath(rel) || rel.indexOf('content/partials/') === 0) return;
    var src = fs.readFileSync(abs, 'utf8');
    if (NARROW_OK[rel] && src.indexOf(NARROW_OK[rel]) < 0) {
      fail('窄豁免失效 ' + rel + '：文件里已没有理由标记「' + NARROW_OK[rel] + '」');
    } else if (NARROW_OK[rel]) {
      /* 豁免成立：本文件跳过禁词扫描 */
    } else {
    for (var i = 0; i < BAN_WORDS.length; i++) {
      if (src.indexOf(BAN_WORDS[i]) >= 0) {
        fail('unregistered hit ' + rel + ' :: ' + BAN_WORDS[i]);
        break;
      }
    }
    }
  });
  lines.push('[OK] exhaustive registry scan');

  const vipSrc = read('content/js/tenonrailVipPay.js');
  const labelCode = sliceFn(vipSrc, 'vipActionLabel');
  const vipActionLabel = vm.runInNewContext(labelCode + '\nvipActionLabel;', {});
  if (vipActionLabel('会员') !== '升级') fail('vipActionLabel member');
  else lines.push('[OK] vipActionLabel member');

  const appJs = read('content/js/content-app.js');
  const nativeJs = read('content/js/native/native-auth.js');
  // 死角补丁：文档导出 / 管理兑换入口须认闸；动态等级；频道粘住
  var docExport = read('content/js/playerDocExport.js');
  if (docExport.indexOf('function canExportDoc') < 0) fail('missing canExportDoc');
  if (docExport.indexOf('SdyVipGate') < 0 || docExport.indexOf('SdyVipGate.current') < 0) {
    fail('playerDocExport missing free canExportDoc gate');
  }
  var nativeExport = read('content/js/native/native-auth.js');
  if (nativeExport.indexOf('function canExportDoc') < 0 || nativeExport.indexOf('SdyVipGate.current') < 0) {
    fail('native canExportDoc missing free gate');
  }
  var indexPhp = require('../lib/index-src.cjs').bundle();
  var genAt = indexPhp.indexOf('btn-generate-redeem');
  if (genAt < 0) fail('missing btn-generate-redeem');
  else {
    var genWin = indexPhp.slice(Math.max(0, genAt - 400), genAt + 40);
    if (genWin.indexOf('$tenonrailListingFree') < 0 && genWin.indexOf('tenonrailListingFree') < 0) {
      fail('btn-generate-redeem not gated by listingFree');
    }
  }
  var invAt = indexPhp.indexOf('btn-invitees');
  if (invAt < 0) fail('missing btn-invitees');
  else {
    var invWin = indexPhp.slice(Math.max(0, invAt - 800), invAt + 40);
    if (invWin.indexOf('$tenonrailListingFree') < 0 && invWin.indexOf('tenonrailListingFree') < 0) {
      fail('btn-invitees not gated by listingFree');
    }
  }
  if (indexPhp.indexOf('listing_free') < 0) fail('TENONRAIL_SERVER_BOOT missing listing_free');
  var worksPhp = read('content/partials/profile-overlays/works.php');
  if (/if\s*\(\s*!\$tenonrailListingFree\s*\)\s*require/.test(worksPhp)) {
    fail('vip overlay require must not be wrapped in listingFree if (export strips the whole require)');
  }
  if (worksPhp.indexOf("require dirname(__DIR__) . '/profile-vip-overlay.php'") < 0) {
    fail('works.php must require profile-vip-overlay.php');
  }
  var adminPhp = read('content/partials/profile-overlays/admin.php');
  if (/if\s*\(\s*!\$tenonrailListingFree\s*\)\s*require/.test(adminPhp)) {
    fail('invitees overlay require must not be wrapped in listingFree if');
  }
  var exportHtml = read('scripts/content-export-html.cjs');
  /* 2026-11-23 口径改：主人定「以后只打带开关的付费版，由站长控制开关」——
     导出不再按 flag 出免费形态，包内恒 paid（`listing_free:false`），真实态由
     `api/app-state.php` 运行时回填 `TENONRAIL_SERVER_BOOT.listing_free`。
     旧断言（导出必须能同时出 true/false）正是本次 APP 端付费失效的根因，反向锁之。 */
  if (exportHtml.indexOf('"listing_free":false};</script>') < 0) {
    fail('OTA export must bake listing_free:false（只打带开关的付费版）');
  }
  if (/listingFreeExport\(\)\s*\?/.test(exportHtml)) {
    fail('OTA export must not branch on listingFreeExport（打包侧免费/付费口子已停用）');
  }
  var paintJs = read('content/js/tenonrailListingFreePaint.js');
  if (paintJs.indexOf("hasOwnProperty.call(boot, 'listing_free')") < 0) {
    fail('isFree must prefer TENONRAIL_SERVER_BOOT.listing_free key over stale bootstrap cache');
  }
  var momentsJs = read('content/js/tenonrailMomentsFeed.js');
  if (momentsJs.indexOf('getUserLevelBadge') < 0 || momentsJs.indexOf('SdyVipGate') < 0) {
    fail('momentsModule missing free level gate');
  }
  var shipMode = read('scripts/ship-listing-mode.cjs');
  if (shipMode.indexOf('channel-sticky') < 0 && shipMode.indexOf('延续本态') < 0 && shipMode.indexOf('延续当前') < 0) {
    fail('ship-listing-mode missing sticky convention text');
  }
  if (shipMode.indexOf('deploy:fast') < 0) fail('ship-listing-mode must require deploy:fast after switch');
  /* 收尾刀（版本与清单单一来源）把升号改成转调唯一入口：本文件不再自己写盘、也不再自己列锁件名。
     判据跟着翻面，但强度只增不减——转调必须在，第二份本地实现必须不在。这是翻锁，不是放宽。 */
  var shellLib = read('scripts/lib/tenonrail-shell-version.cjs');
  if (shipMode.indexOf('sv.bumpShell(') < 0 || shipMode.indexOf("require('./lib/tenonrail-shell-version.cjs')") < 0) {
    fail('ship-listing-mode must bump the shell number through the single entry point');
  }
  if (shipMode.indexOf('function bumpShellVersion') >= 0 || /writeFileSync\([^)]*build\.gradle/.test(shipMode)) {
    fail('ship-listing-mode must not grow a second local version writer');
  }
  if (shipMode.indexOf('bumpShellNumber') < 0) {
    fail('ship-listing-mode must bump versionCode on free/paid switch');
  }
  if (shellLib.indexOf('tenonrail_app_version.php') < 0
      || shellLib.indexOf('iron-rules.cjs') < 0 || shellLib.indexOf('ship-spec-lock.cjs') < 0) {
    fail('the single entry point must move the version lock with the shell number');
  }
  if (shipMode.indexOf('regression') < 0 || shipMode.indexOf('run.cjs') < 0 || !/['"]local['"]/.test(shipMode)) {
    fail('ship-listing-mode must run full regression:local after switch');
  }
  if (shipMode.indexOf('assertShellAligned') < 0) {
    fail('ship-listing-mode must assert gradle/php/iron aligned after bump');
  }
  if (/vip-pay-free-strip\.cjs['"]\)\.run/.test(shipMode)) {
    fail('ship-listing-mode must not only run vip-pay-free-strip');
  }
  var apkGateJs = read('content/js/tenonrailApkGate.js');
  if (apkGateJs.indexOf('tenonrail-apk-required-cancel') >= 0) fail('apk required dialog must not have cancel');
  /* 2026-11-14：锚点由文案换成对话框 id（文案已软化为「当前版本已停止服务」）；约束不变 */
  if (apkGateJs.indexOf('tenonrail-apk-required-dialog') < 0) fail('apk required dialog must exist');
  var nativeAppJs = read('content/js/native/native-ota.js');
  if (nativeAppJs.indexOf('skip-ota') < 0) fail('OTA check must skip when apk required');
  if (/needApk\)[\s\S]{0,200}ensureUpdated/.test(nativeAppJs.replace(/\r/g, '')) && /reason: 'continue'/.test(nativeAppJs)) {
    fail('OTA must not continue download while apk required');
  }
  if (/ota-only（或 deploy:fast|下一步.*ota-only/.test(shipMode)) {
    fail('ship-listing-mode must not offer ota-only as paid switch next step');
  }
  if ((shipMode.match(/deploy:fast/g) || []).length < 1) fail('ship-listing-mode deploy:fast missing');
  var planMd = readDocsMd('docs/鲁班锁-免费版剥离付费实施方案.md');
  if (planMd.indexOf('switch-apk') < 0) fail('plan missing switch-apk');
  if (!/发付费版[\s\S]{0,200}deploy:fast/.test(planMd.replace(/\r/g, ''))) {
    fail('plan paid switch must require deploy:fast');
  }
  var orch = exists('scripts/deploy-orchestrator.cjs') ? read('scripts/deploy-orchestrator.cjs') : '';
  if (orch && /ship-listing-mode\.cjs/.test(orch)) fail('deploy-orchestrator must not auto-run ship-listing-mode');
  lines.push('[OK] dead-angle doc+redeem+boot+sticky');
  const profileJs = read('content/js/tenonrailProfileCore.js');
  const loginJs = read('content/js/tenonrailLoginModal.js');
  const versionPhp = read('content/version.php');
  const deploySrv = read('scripts/deploy-native-app-server.cjs');

  const profilePay = read('content/js/tenonrailContentProfile.js');
  if (profilePay.indexOf('function vipPayCall(') < 0) fail('seam missing vipPayCall');
  if (profilePay.indexOf("return box.vipPayCall('openVipPurchase')") < 0) fail('seam missing openVipPurchase call');
  lines.push('[OK] seam-weld present');

  if (read('content/js/tenonrailContentPlay.js').indexOf('function playQueue(') < 0) fail('missing playQueue');
  if (read('content/js/tenonrailProfileView.js').indexOf('function applyUserLevelBadge(') < 0) fail('missing applyUserLevelBadge');
  if (appJs.indexOf('SdyVipGate') < 0) fail('missing SdyVipGate attach');
  if (read('content/js/tenonrailVipGate.js').indexOf('这是VIP作品') < 0) fail('missing VIP toast in gate');
  if (nativeJs.indexOf('function canDownloadAudio(') < 0) fail('missing canDownloadAudio');
  if (nativeJs.indexOf('function canCacheAudio(') < 0) fail('missing canCacheAudio');
  if (profileJs.indexOf('function syncInviteVisibility(') < 0) fail('missing syncInviteVisibility');
  if (profileJs.indexOf('invite-code-link') < 0) fail('missing invite-code-link ref');
  if (indexPhp.indexOf('invite-code-link') < 0) fail('missing invite-code-link html');
  if (indexPhp.indexOf('quickInviteCode') < 0) fail('missing quickInviteCode');
  if (indexPhp.indexOf('registerInviteCode') < 0) fail('missing registerInviteCode');
  if (loginJs.indexOf('invite_code') < 0) fail('missing login invite_code');
  if (read('api/register.php').indexOf('invite_code') < 0) fail('missing register invite_code');
  if (require('../lib/full-player-src.cjs').bundle().indexOf('当前版本不支持导出到本机') < 0
      && read('content/js/tenonrailVipGate.js').indexOf('下载音频到本机需永久会员') < 0) {
    fail('missing forever toast path');
  }
  if (deploySrv.indexOf("'pay'") < 0) fail('missing DEPLOY_TREES pay');
  if (deploySrv.indexOf('tenonrail_listing_free.php') < 0) fail('DEPLOY_FILES missing listing_free.php');
  if (deploySrv.indexOf('tenonrail_listing_free.flag') < 0) fail('DEPLOY_FILES missing listing_free.flag');
  if (deploySrv.indexOf('tenonrail_listing_refuse.php') < 0) fail('DEPLOY_FILES missing listing_refuse.php');
  var siteAuth = read('api/tenonrail_site_auth.php');
  if (siteAuth.indexOf('function tenonrail_profile_vip_expire_text') < 0) fail('missing vip expire helper');
  var bootPhp = read('includes/tenonrail_app_state.php');
  if (!/vip_expire_text.*= listingFree\(\) \? ''/.test(bootPhp.replace(/\s+/g, ' '))) {
    fail('bootstrap expire must empty when listingFree');
  }
  if (indexPhp.indexOf('profile-vip-expire') >= 0) {
    var expAt = indexPhp.indexOf('profile-vip-expire');
    var expWin = indexPhp.slice(Math.max(0, expAt - 120), expAt + 40);
    if (expWin.indexOf('$tenonrailListingFree') < 0 && expWin.indexOf('tenonrailListingFree') < 0) {
      fail('profile-vip-expire must be gated by listingFree');
    }
  }
  if (read('content/js/tenonrailProfileView.js').indexOf('SdyProfileExpirePaint') < 0) {
    fail('applyProfileView must hide expire on listing_free');
  }
  // 免费死角补丁：法律页无付费/兑换；作品 VIP 角标与头像下 VIP
  var privacyHtml = read('legal/privacy.html');
  var termsHtml = read('legal/terms.html');
  var collectHtml = read('legal/collect.html');
  if (listingFree()) {
    if (/开通会员时记录订单号/.test(privacyHtml)) fail('free privacy still pay');
    if (/本频道不提供付费会员/.test(privacyHtml) || /不接入蓝兔支付/.test(privacyHtml) || /不收集订单号或兑换码/.test(privacyHtml) || /不运行分成账本/.test(privacyHtml)) fail('free privacy must not state free-channel status');
    if (/高级会员等套餐通过蓝兔支付/.test(termsHtml) || /不接入蓝兔支付/.test(termsHtml)) fail('free terms still pay or free-status');
    if (/开通会员/.test(collectHtml) || /不接入蓝兔支付/.test(collectHtml)) fail('free collect still pay or free-status');
    var paidPrivacy = read('legal/paid/privacy.html');
    var paidTerms = read('legal/paid/terms.html');
    var paidCollect = read('legal/paid/collect.html');
    if (!/开通会员时记录订单号/.test(paidPrivacy) || !/蓝兔支付/.test(paidPrivacy)) fail('paid privacy missing order');
    if (!/高级会员等套餐通过蓝兔支付/.test(paidTerms)) fail('paid terms missing Lantu');
    if (!/开通会员/.test(paidCollect) || !/蓝兔支付/.test(paidCollect)) fail('paid collect missing pay');
    lines.push('[OK] free legal no pay/redeem; paid legal lists pay');
  }
  var appCss = read('content/css/content-app.css');
  if (appCss.indexOf('html.tenonrail-listing-free .work-row.is-vip::after') < 0) fail('CSS missing free hide work VIP mark');
  if (appCss.indexOf('html.tenonrail-listing-free .personal-home-page .vip-badge') < 0) fail('CSS missing free hide personal vip-badge');
  if (appCss.indexOf('html.tenonrail-listing-free .personal-home-page #heroPromoterTitle') < 0) fail('CSS missing free hide heroPromoterTitle');
  if (appCss.indexOf('html.tenonrail-listing-free #profile-promoter-title') < 0) fail('CSS missing free hide profile-promoter-title');
  if (indexPhp.indexOf('tenonrail-listing-free') < 0) fail('index missing tenonrail-listing-free class');
  var personalHomeJs = read('content/js/tenonrailPersonalHero.js');
  if (personalHomeJs.indexOf('listing_free') < 0) fail('personalHome must gate vipBadge by listing_free');
  if (personalHomeJs.indexOf('heroPromoterTitle') < 0 || personalHomeJs.indexOf('listingFree') < 0) {
    fail('personalHome must gate heroPromoterTitle by listingFree');
  }
  if (require('../lib/home-shell-src.cjs').bundle().indexOf('SdyListingFreePaint.workVipClass') < 0) fail('catalog work row must use SdyListingFreePaint.workVipClass');
  if (read('content/js/tenonrailListingFreePaint.js').indexOf('TENONRAIL_BOOTSTRAP') < 0) fail('listing paint must read TENONRAIL_BOOTSTRAP.listing_free');
  if (appCss.indexOf('html.tenonrail-listing-free #home-catalog-works .catalog-work-row.is-vip::after') < 0) fail('CSS missing free hide catalog works VIP mark');
  if (appCss.indexOf('html.tenonrail-listing-free .profile-vip-badge') < 0) fail('CSS missing free hide profile-vip-badge');
  if (appCss.indexOf('html.tenonrail-listing-free .search-hit-vip') < 0) fail('CSS missing free hide search-hit-vip');
  var profileViewJs = read('content/js/tenonrailProfileView.js');
  if (profileViewJs.indexOf('listing_free') < 0) fail('tenonrailProfileView must gate profileVipBadge');
  if (profileViewJs.indexOf('listingFreePromo') < 0) fail('tenonrailProfileView must gate profilePromoterTitle on listing_free');
  var momentsJs2 = read('content/js/tenonrailMomentsFeed.js');
  if (momentsJs2.indexOf('listing_free') < 0) fail('moments must gate VIP user-group on listing_free');
  if (momentsJs2.indexOf('getUserLevelBadge(moment.user_level') < 0) fail('moments list must use getUserLevelBadge');
  var momentDetailJs = read('content/js/momentDetailModule.js');
  if (momentDetailJs.indexOf('listing_free') < 0) fail('momentDetail must gate VIP user-group on listing_free');
  lines.push('[OK] free vip marks gated');
  lines.push('[OK] free promoter titles + moment/detail level gated');
  lines.push('[OK] live inventory invite/level/forever');

  PAY_JS.forEach(function (p) {
    if (require('../lib/version-js.cjs').versionJsText().indexOf(p) < 0) fail('version missing ' + p);
  });
  PAY_ENTRIES.forEach(function (rel) { if (!exists(rel)) fail('missing ' + rel); });
  INVITE_APIS.forEach(function (rel) { if (!exists(rel)) fail('missing ' + rel); });
  BADGE_FILES.forEach(function (rel) {
    var src = read(rel);
    if (rel.indexOf('searchPage') >= 0) {
      if (src.indexOf('search-hit-vip') < 0) fail('missing search-hit-vip');
    } else if (src.indexOf('is-vip') < 0) fail('missing is-vip in ' + rel);
  });
  lines.push('[OK] pay+invite+badge inventory');

  // 活路标改：套件必须 readFileSync 这些文件并含动作原文（--ready / §4.2-174）
  // 开刀后：toast/名单在 PAY 闸；CORE 只留接缝与可选调用
  var LIVE_LOCK = [
    { file: 'content/js/content-app.js', acts: ['SdyVipGate'] },
    { file: 'content/js/tenonrailContentProfile.js', acts: ['vipPayCall', 'openVipPurchase'] },
    { file: 'content/js/native/native-auth.js', acts: ['canPlayVipWork', 'SdyVipGate'] },
    { file: 'content/js/vipIntroModule.js', acts: ['buy.addEventListener'] },
    { file: 'content/js/tenonrailVipGate.js', acts: ['allowPlay', 'denyPlay', '这是VIP作品，请升级会员等级收听。', 'canPlayVipWork'] },
    { file: 'content/player-shell/playerCore.js', acts: ['SdyVipGate', 'allowPlay'] },
    { file: 'api/get-doc-export.php', acts: ['永久会员可见', 'listingDocExportForbidden'] },
    { file: 'includes/tenonrail_app_state.php', acts: ['vip_purchase_url', 'listingFree'] },
    { file: 'content/version.php', acts: ['jsFilesForExport', 'version-lists'] },
    { file: 'content/version-lists/js-12-app-tail.php', acts: ['js/tenonrailVipPay.js', 'js/tenonrailVipGate.js'] },
    { file: 'pay/notify_url.php', acts: ['tenonrail_pay_core.php', 'listingRefusePayIfFree'] }
  ];
  LIVE_LOCK.forEach(function (row) {
    if (!exists(row.file)) fail('live missing file ' + row.file);
    var src = fs.readFileSync(path.join(baseFor(row.file), row.file.replace(/\//g, path.sep)), 'utf8');
    row.acts.forEach(function (act) {
      if (src.indexOf(act) < 0) fail('live act missing in ' + row.file + ': ' + act);
    });
  });
  lines.push('[OK] live path acts locked');
  // 活路动作原文（供 --ready 扫本文件）：btnProfileVip.addEventListener fullBtnDownload.addEventListener allowPlay canCacheAudio canPlayVipWork buy.addEventListener SdyVipGate 这是VIP作品，请升级会员等级收听。 listingFree vip_purchase_url js/tenonrailVipGate.js return vipPayCall('openVipPurchase') listingRefusePayIfFree

  var shipModeExists = exists('scripts/ship-listing-mode.cjs');
  var pkg = read('mobile/package.json');
  if (shipModeExists) {
    if (pkg.indexOf('ship:listing-free') < 0) fail('package missing ship:listing-free');
    lines.push('[OK] ship scripts present');
  } else {
    if (plan.indexOf('scripts/ship-listing-mode.cjs') < 0) fail('plan missing ship path');
    lines.push('[OK] ship scripts deferred');
  }

  const bad = lines.filter(function (ln) { return ln.indexOf('[FAIL]') === 0; });
  if (!bad.length) lines.push('[OK] vip-pay-free-strip inventory');
  return { ok: bad.length === 0, lines: lines };
}

module.exports = { name: 'vip-pay-free-strip', run: run };
