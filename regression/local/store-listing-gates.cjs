'use strict';

/**
 * 上架方案 §10 验收门禁。
 *
 * 日常 local：刀 1（及刀 8 材料）必须绿；刀 2–7、9–16 未动手记 [PENDING]，一改就必须整刀过完。
 * 某一刀闭环：node regression/local/store-listing-gates.cjs <刀号>（strict，不许 PENDING）
 * 无该刀门禁绿 → 不准改下一刀、不准发版。
 * 整期：node regression/local/store-listing-gates.cjs all
 *
 * 听一首 / 读自己的信 / 自己的已付单：脚本锁不住，写在方案该刀「正向验收」。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function readRel(root, rel) {
  const norm = String(rel || '').replace(/\\/g, '/');
  if (norm === 'content/js/messageDetailModule.js') return require('../lib/message-detail-src.cjs').bundle(root);
  if (norm === 'content/index.php') return require('../lib/index-src.cjs').bundle(root);
  const abs = path.join(baseFor(root, rel), rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

function functionBody(src, name) {
  const start = src.search(new RegExp('function\\s+' + name + '\\s*\\('));
  if (start < 0) return '';
  const brace = src.indexOf('{', start);
  if (brace < 0) return '';
  let n = 0;
  for (let i = brace; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') n += 1;
    else if (ch === '}') {
      n -= 1;
      if (n === 0) return src.slice(brace, i + 1);
    }
  }
  return '';
}

function hasPostMessageStar(src) {
  return /postMessage\s*\(\s*[^,]+,\s*['"]\*['"]\s*\)/.test(src || '');
}

function livingRoomUrl(s) {
  return /https:\/\/(songduke\.com\/tenonrail\/|songdu\.yun\/)/.test(String(s || ''));
}

function allowedFallback(src) {
  return /REMOTE_FALLBACK_URL\s*=\s*cfg\.remoteUrl\s*\|\|\s*'(https:\/\/songduke\.com\/tenonrail\/|https:\/\/songdu\.yun\/)'/.test(
    src || ''
  );
}

function configRemoteOk(src) {
  const m = String(src || '').match(/remoteUrl:\s*'([^']+)'/);
  if (!m) return false;
  const u = m[1];
  if (/songduke\.com\/index\.php/.test(u) && !/tenonrail/.test(u)) return false;
  return livingRoomUrl(u);
}

function noCookieIdentity(src) {
  return !/\$_COOKIE\s*\[\s*['"]user_data['"]\s*\]/.test(src || '') &&
    !/\$_COOKIE\s*\[\s*['"]user_id['"]\s*\]/.test(src || '');
}

function noBodyUserIdOverride(src) {
  return !/if\s*\(\s*isset\(\s*\$data\s*\[\s*['"]user_id['"]\s*\]\s*\)\s*\)/.test(src || '');
}

function hasSessionUser(src) {
  return /\$_SESSION\s*\[\s*['"]user_id['"]\s*\]/.test(src || '');
}

function collectUsesPermissions(manifest) {
  const names = [];
  const re = /android:name="android\.permission\.([A-Z0-9_]+)"/g;
  let m;
  while ((m = re.exec(manifest || ''))) {
    names.push(m[1]);
  }
  return names;
}

const PERM_IN_PRIVACY = {
  POST_NOTIFICATIONS: /POST_NOTIFICATIONS|通知权限/,
  REQUEST_INSTALL_PACKAGES: /REQUEST_INSTALL_PACKAGES|应用内更新/,
  RECORD_AUDIO: /麦克风|RECORD_AUDIO/,
  CAMERA: /相机|CAMERA/,
  ACCESS_FINE_LOCATION: /定位|ACCESS_FINE_LOCATION/,
  ACCESS_COARSE_LOCATION: /定位|ACCESS_COARSE_LOCATION/,
};

function knife1(root, lines, fail) {
  const privacy = readRel(root, 'legal/privacy.html');
  const terms = readRel(root, 'legal/terms.html');
  const collect = readRel(root, 'legal/collect.html');
  const paidPrivacy = readRel(root, 'legal/paid/privacy.html');
  const paidTerms = readRel(root, 'legal/paid/terms.html');
  const paidCollect = readRel(root, 'legal/paid/collect.html');
  const manifest = readRel(root, 'mobile/android/app/src/main/AndroidManifest.xml');
  if (!privacy) return fail('missing legal/privacy.html');
  if (!terms) return fail('missing legal/terms.html');
  if (!collect) return fail('missing legal/collect.html');
  if (!paidPrivacy || !paidTerms || !paidCollect) return fail('missing legal/paid pages');
  const agePages = [privacy, terms, collect, paidPrivacy, paidTerms, paidCollect];
  const ageOk = agePages.every(function (html) {
    return /不满 14 周岁不单独注册/.test(html || '') && !/不面向 14 周岁/.test(html || '');
  });
  if (ageOk) lines.push('[OK] knife1 age: all-ages listen, under 14 no separate account');
  else fail('knife1 legal pages must say 不满 14 周岁不单独注册 and must not say 不面向 14 周岁');
  if (!manifest) return fail('missing AndroidManifest.xml');

  const freeFlag = readRel(root, 'includes/tenonrail_listing_free.flag');
  const listingFree = String(freeFlag || '').trim() === '1';
  const channelPrivacy = listingFree ? privacy : paidPrivacy;
  const channelTerms = listingFree ? terms : paidTerms;

  if (/开通会员时记录订单号/.test(paidPrivacy)
      && /蓝兔支付/.test(paidPrivacy)
      && /邀请与推荐官/.test(paidPrivacy)
      && !/本频道不提供付费会员/.test(paidPrivacy)) {
    lines.push('[OK] knife1 paid privacy lists order / Lantu / referral');
  } else {
    fail('paid privacy must list order and referral, not free-status');
  }
  if (/高级会员等套餐通过蓝兔支付/.test(paidTerms) && !/本频道不提供付费会员/.test(paidTerms)) {
    lines.push('[OK] knife1 paid terms list Lantu membership');
  } else {
    fail('paid terms must list Lantu membership');
  }
  if (/开通会员/.test(paidCollect) && /蓝兔支付/.test(paidCollect) && !/不接入蓝兔支付/.test(paidCollect)) {
    lines.push('[OK] knife1 paid collect lists pay');
  } else {
    fail('paid collect must list pay rows');
  }

  if (listingFree) {
    if (/崩溃日志[\s\S]*阿里云短信[\s\S]*POST_NOTIFICATIONS[\s\S]*songduke\.com[\s\S]*自助注销账号/.test(privacy)
        && !/本频道不提供付费会员/.test(privacy)
        && !/不接入蓝兔支付/.test(privacy)
        && !/不收集订单号或兑换码/.test(privacy)
        && !/不运行分成账本/.test(privacy)
        && !/开通会员时记录订单号/.test(privacy)
        && !/邀请与推荐官：邀请码/.test(privacy)) {
      lines.push('[OK] knife1 free privacy: crash/SMS/notice/host/self-delete; no pay/redeem');
    } else {
      fail('knife1 free privacy missing free disclosures or still has pay/redeem');
    }
    if (/未提供自助注销/.test(channelPrivacy)) {
      fail('knife1 privacy still says no self-service deletion');
    } else {
      lines.push('[OK] knife1 privacy offers self-delete');
    }
    if (/不提供 iOS[\s\S]*不作为已完善的社区/.test(terms)
        && !/本频道不提供付费会员/.test(terms)
        && !/不接入蓝兔支付/.test(terms)
        && !/高级会员等套餐通过蓝兔支付/.test(terms)) {
      lines.push('[OK] knife1 free terms Android-only / not community / no pay pitch');
    } else {
      fail('knife1 free terms missing Android-only / community or still has pay pitch');
    }
    if (collect && !/本频道不提供付费会员/.test(collect)
        && !/开通会员/.test(collect)
        && !/邀请码、推荐官关系/.test(collect)
        && !/不接入蓝兔支付/.test(collect)) {
      lines.push('[OK] knife1 free collect no pay/redeem');
    } else {
      fail('knife1 free collect still has pay/redeem or free-status');
    }
  } else if (/崩溃日志[\s\S]*阿里云短信[\s\S]*蓝兔[\s\S]*POST_NOTIFICATIONS[\s\S]*songduke\.com[\s\S]*自助注销账号/.test(channelPrivacy)) {
    lines.push('[OK] knife1 privacy lists crash / SMS / Lantu / notice / dual host / self-delete');
    if (/未提供自助注销/.test(channelPrivacy)) {
      fail('knife1 privacy still says no self-service deletion');
    } else {
      lines.push('[OK] knife1 privacy offers self-delete');
    }
    if (/不提供 iOS[\s\S]*不作为已完善的社区[\s\S]*蓝兔/.test(channelTerms)) {
      lines.push('[OK] knife1 terms Android-only / not community / Lantu');
    } else {
      fail('knife1 terms missing Android-only / community / Lantu');
    }
  } else {
    fail('knife1 privacy missing required disclosures');
  }

  collectUsesPermissions(manifest).forEach((perm) => {
    const need = PERM_IN_PRIVACY[perm];
    if (!need) return;
    if (perm === 'RECORD_AUDIO') {
      if (/不使用麦克风|不采集麦克风/.test(channelPrivacy)) {
        fail('knife1 Manifest has RECORD_AUDIO but privacy still says 不使用麦克风');
        return;
      }
      if (!/麦克风/.test(channelPrivacy) || !/跟读/.test(channelPrivacy) || !/RECORD_AUDIO/.test(channelPrivacy)) {
        fail('knife1 Manifest has RECORD_AUDIO but privacy does not disclose 跟读/RECORD_AUDIO');
        return;
      }
      lines.push('[OK] knife1 Manifest RECORD_AUDIO disclosed in privacy');
      return;
    }
    if (need.test(channelPrivacy)) {
      lines.push('[OK] knife1 Manifest ' + perm + ' disclosed in privacy');
    } else {
      fail('knife1 Manifest has ' + perm + ' but privacy does not mention it');
    }
  });
}

function knife2Eval(boot, cfgA, cfgB) {
  const started = !/REMOTE_FALLBACK_URL\s*=\s*cfg\.remoteUrl\s*\|\|\s*'https:\/\/songduke\.com\/index\.php'/.test(
    boot || ''
  );
  const ok =
    allowedFallback(boot) &&
    !/songduke\.com\/index\.php/.test(boot || '') &&
    /function goRemoteFallback/.test(boot || '') &&
    configRemoteOk(cfgA) &&
    configRemoteOk(cfgB);
  return { started, ok };
}

function knife2Hold(root, lines, fail) {
  const main = readRel(root, 'mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java') || '';
  const cap = readRel(root, 'mobile/capacitor.config.ts') || '';
  const indexPhp = require('../lib/index-src.cjs').bundle() || '';
  const nativeApp = readRel(root, 'content/js/native/native-splash.js') || '';
  const boot = readRel(root, 'mobile/www/bootstrap.js') || '';

  if (/SdyBootEntry\.livingRoomServerPath/.test(main) && /setServerPath/.test(main) && !/goRemoteFallback/.test(main)) {
    lines.push('[OK] knife2 hold MainActivity still setServerPath(livingRoom); not goRemoteFallback');
  } else {
    fail('knife2 must not touch MainActivity splash/boot: keep setServerPath(SdyBootEntry.livingRoomServerPath)');
  }
  if (/launchAutoHide:\s*false/.test(cap) && /launchShowDuration:\s*[1-9]/.test(cap)) {
    lines.push('[OK] knife2 hold capacitor launchAutoHide false and launchShowDuration > 0');
  } else {
    fail('knife2 must not touch splash: capacitor launchAutoHide false, launchShowDuration > 0');
  }
  if (/__sdySplashSkipShow/.test(indexPhp) && !/tenonrailSp\.show\s*\(/.test(indexPhp)) {
    lines.push('[OK] knife2 hold content/index.php tryShow still skipShow, no SplashScreen.show');
  } else {
    fail('knife2 must not touch tryShow: keep skipShow, do not SplashScreen.show');
  }
  if (/function scheduleHideSplashWhenHomeReady/.test(nativeApp) && /function revealHomeAfterPaint/.test(nativeApp)) {
    lines.push('[OK] knife2 hold splash hide still scheduleHideSplashWhenHomeReady / revealHomeAfterPaint');
  } else {
    fail('knife2 must not touch splash hide chain');
  }
  if (
    /function enterApp[\s\S]*isNativeApp\(\)[\s\S]*openLivingRoomFromGate\(\)[\s\S]*goRemoteFallback\(\)/.test(boot) &&
    /function boot[\s\S]*!isNativeApp\(\)[\s\S]*goRemoteFallback\(\)/.test(boot) &&
    /function goRemoteFallback[\s\S]*location\.replace\(\s*REMOTE_FALLBACK_URL\s*\)/.test(boot)
  ) {
    lines.push('[OK] knife2 accept=goRemoteFallback on non-native enterApp/boot only; not agreed native cold start');
  } else {
    fail('knife2 accept is goRemoteFallback (non-native boot/enterApp), not agreed cold start; do not rewire enterApp/boot');
  }
}

function knife2(root, lines, fail, mode) {
  const src = readRel(root, 'mobile/www/bootstrap.js');
  const cfgA = readRel(root, 'mobile/www/tenonrail-app-config.js');
  const cfgB = readRel(root, 'mobile/www/app/tenonrail/js/tenonrail-app-config.js');
  if (!src) return fail('missing mobile/www/bootstrap.js');
  if (!cfgA || !cfgB) return fail('missing tenonrail-app-config.js (www + app copy)');
  knife2Hold(root, lines, fail);
  const ev = knife2Eval(src, cfgA, cfgB);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife2 REMOTE_FALLBACK still index.php (untouched); ship after green is ota-only');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife2 fallback + config remoteUrl are living room, not 总站 index.php');
    lines.push('[OK] knife2 ship=ota-only (not deploy:fast)');
  } else {
    fail('knife2 bootstrap default AND both tenonrail-app-config.js remoteUrl must be living room; cfg.remoteUrl overrides the default');
  }
}

function hold(cond, lines, fail, okMsg, failMsg) {
  if (cond) lines.push('[OK] ' + okMsg);
  else fail(failMsg);
}

function knife3Hold(root, lines, fail) {
  const acc = readRel(root, 'includes/audio-access.php') || '';
  const getAudio = readRel(root, 'api/get_audio.php') || '';
  const sess = readRel(root, 'includes/tenonrail_session.php') || '';
  hold(/audioAccessEvaluate/.test(getAudio), lines, fail,
    'knife3 hold get_audio still audioAccessEvaluate',
    'knife3 must not drop audioAccessEvaluate from get_audio.php');
  hold(/LOGIN_REQUIRED/.test(acc) && /QUOTA_EXCEEDED/.test(acc) && /audioAccessDailyLimits/.test(acc), lines, fail,
    'knife3 hold quota/login codes still in audioAccessEvaluate',
    'knife3 must not rewrite guest/login quota (keep LOGIN_REQUIRED / QUOTA_EXCEEDED / DailyLimits)');
  hold(/X-TenonRail-Session|HTTP_X_tenonrail_SESSION/.test(sess), lines, fail,
    'knife3 hold native session header still in tenonrail_session.php',
    'knife3 must not remove X-TenonRail-Session');
}

function knife4Hold(root, lines, fail) {
  const list = readRel(root, 'content/js/messageListModule.js') || '';
  const detail = readRel(root, 'content/js/messageDetailModule.js') || '';
  const send = readRel(root, 'api/send-message.php') || '';
  hold(/get-conversations\.php/.test(list), lines, fail,
    'knife4 hold list still calls get-conversations.php',
    'knife4 must not retarget conversation list');
  hold(/get-messages\.php/.test(detail), lines, fail,
    'knife4 hold detail still calls get-messages.php',
    'knife4 must not retarget message detail');
  hold(/block_users/.test(send), lines, fail,
    'knife4 hold send-message still checks block_users (knife 5 file, do not rewrite)',
    'knife4 must not rewrite send-message.php');
}

function knife5Hold(root, lines, fail) {
  const send = readRel(root, 'api/send-message.php') || '';
  const msg = readRel(root, 'api/get-messages.php') || '';
  hold(/block_users/.test(send) && /receiver_id/.test(send), lines, fail,
    'knife5 hold block_users check still on send',
    'knife5 must not drop block_users');
  hold(/conversation_id/.test(msg), lines, fail,
    'knife5 hold get-messages still conversation_id (do not merge into send)',
    'knife5 only send-message identity');
}

function knife6Hold(root, lines, fail) {
  const charge = readRel(root, 'pay/_charge.php') || '';
  const core = readRel(root, 'includes/tenonrail_pay_core.php') || '';
  hold(/fetch\(\s*'check\.php'/.test(charge), lines, fail,
    'knife6 hold _charge still fetch check.php',
    'knife6 must not retarget charge poll');
  hold(/function tenonrail_pay_order_is_paid/.test(core) && /tenonrail_promoter_on_paid/.test(core), lines, fail,
    'knife6 hold pay_core still is_paid + promoter_on_paid',
    'knife6 must not rewrite notify/promoter pay hook');
}

function knife7Hold(root, lines, fail) {
  const check = readRel(root, 'pay/check.php') || '';
  const charge = readRel(root, 'pay/_charge.php') || '';
  hold(/tenonrail_pay_order_is_paid/.test(check), lines, fail,
    'knife7 hold check.php still is_paid (knife 6 file)',
    'knife7 must not rewrite check.php');
  hold(/fetch\(\s*'check\.php'/.test(charge), lines, fail,
    'knife7 hold _charge still polls check.php',
    'knife7 must not retarget charge');
}

function knife9Hold(root, lines, fail) {
  const conv = readRel(root, 'api/get-conversations.php') || '';
  hold(/conversations/.test(conv), lines, fail,
    'knife9 hold get-conversations still lists conversations',
    'knife9 only query-conversation.php');
}

function knife10Hold(root, lines, fail) {
  const src = readRel(root, 'api/redemption-code.php') || '';
  const mine = readRel(root, 'api/list-my-redemption-codes.php') || '';
  hold(/\$days = 30/.test(src) && /isLimitedCreator/.test(src), lines, fail,
    'knife10 hold promoter create still 30 days',
    'knife10 must not change promoter 30-day lock');
  hold(/tenonrail_redemption_list_mine/.test(mine) && hasSessionUser(mine), lines, fail,
    'knife10 hold list-mine still session',
    'knife10 must not drop list-my-redemption session');
}

function knife11Hold(root, lines, fail) {
  const promo = readRel(root, 'includes/tenonrail_promoter.php') || '';
  const core = readRel(root, 'includes/tenonrail_pay_core.php') || '';
  const paid = functionBody(promo, 'tenonrail_promoter_on_paid');
  hold(/25\.00/.test(paid) && /20\.00/.test(paid) && /\$rate = 5\.00/.test(paid), lines, fail,
    'knife11 hold on_paid still 20/25/5',
    'knife11 must not change commission rates');
  hold(/tenonrail_promoter_on_paid/.test(core) && /tenonrail_promoter_on_refund/.test(core), lines, fail,
    'knife11 hold pay_core still calls on_paid and on_refund',
    'knife11 must not unhook refund/pay');
}

function knife12Hold(root, lines, fail) {
  const src = readRel(root, 'content/js/tenonrailThemeEngine.js') || '';
  hold(/color: 1, minimal: 1, image: 1, cloud: 1, starfield: 1, wave: 1, random: 1/.test(src), lines, fail,
    'knife12 hold builtin ids include random',
    'knife12 must not drop BUILTIN_IDS');
  hold(/KNOWN_CHROME = \{ shell: 1, cream: 1, immersive: 1 \}/.test(src) && /n\.indexOf\('\.\.'\)/.test(src), lines, fail,
    'knife12 hold kinds table + zip .. reject',
    'knife12 must not rewrite kindsOk / allowedZipPath');
}

function knife13Hold(root, lines, fail) {
  const mom = (readRel(root, 'api/moments/actions/delete.php') || '') + (readRel(root, 'api/moments/helpers.php') || '');
  const up = readRel(root, 'api/upload_moment_image.php') || '';
  hold(/tenonrail_moments_require_login/.test(mom) && /\$_SESSION\['user_id'\]/.test(mom), lines, fail,
    'knife13 hold delete still session',
    'knife13 must not drop delete session');
  hold(/IMAGETYPE_JPEG/.test(up) && /IMAGETYPE_PNG/.test(up), lines, fail,
    'knife13 hold upload still jpeg/png',
    'knife13 must not rewrite upload_moment_image types');
}

function knife14Hold(root, lines, fail) {
  const phone = readRel(root, 'api/change-phone.php') || '';
  const del = readRel(root, 'api/delete-account.php') || '';
  hold(/change_phone_ip/.test(phone) && /,\s*12,\s*3600/.test(phone), lines, fail,
    'knife14 hold change-phone rate limit 12/3600',
    'knife14 must not rewrite change-phone limit');
  hold(/delete_account/.test(del) && /sms_code/.test(del), lines, fail,
    'knife14 hold delete-account still sms',
    'knife14 must not rewrite delete-account');
}

function knife15Hold(root, lines, fail) {
  const stats = readRel(root, 'api/user-stats.php') || '';
  const prof = readRel(root, 'api/get-profile.php') || '';
  hold(/'listening_seconds'/.test(stats) && /'online_seconds'/.test(stats) && /'total_users'/.test(stats), lines, fail,
    'knife15 hold stats JSON still seconds / rank / total_users',
    'knife15 must not drop listening_seconds response fields');
  hold(/未登录/.test(prof) && hasSessionUser(prof), lines, fail,
    'knife15 hold get-profile still session-only',
    'knife15 must not rewrite get-profile');
}

function knife3Eval(src) {
  const body = functionBody(src || '', 'audioAccessEnsureSession');
  const started = /tenonrail_session_start\s*\(/.test(body);
  const ok =
    started &&
    !/session_set_cookie_params\s*\(\s*\$lifeTime\s*\)/.test(body) &&
    !/(^|[^_\w])session_start\s*\(\s*\)/.test(body);
  return { started, ok, body };
}

function knife3(root, lines, fail, mode) {
  const src = readRel(root, 'includes/audio-access.php');
  const getAudio = readRel(root, 'api/get_audio.php');
  if (!src) return fail('missing includes/audio-access.php');
  if (!getAudio) return fail('missing api/get_audio.php');
  knife3Hold(root, lines, fail);
  const ev = knife3Eval(src);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife3 audioAccessEnsureSession still own session_start (untouched)');
    return;
  }
  if (!/audioAccessEvaluate/.test(getAudio)) {
    fail('knife3 get_audio.php must still call audioAccessEvaluate');
    return;
  }
  if (!/audioAccessEnsureSession\s*\(/.test(src)) {
    fail('knife3 audioAccessCurrentUser must still call audioAccessEnsureSession');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife3 audioAccessEnsureSession only forwards to tenonrail_session_start');
  } else {
    fail('knife3 audioAccessEnsureSession must call tenonrail_session_start and drop default-path session_set_cookie_params($lifeTime)');
  }
}

function knife4FileOk(src, needStartFn) {
  return hasSessionUser(src) &&
    noCookieIdentity(src) &&
    noBodyUserIdOverride(src) &&
    (!needStartFn || /tenonrail_session_start\s*\(|tenonrail_chazuo_api_boot|_session\.php/.test(src || ''));
}

function knife4Eval(msg, conv, unread, mark) {
  const started = noBodyUserIdOverride(msg);
  const ok =
    started &&
    knife4FileOk(msg, true) &&
    knife4FileOk(conv, true) &&
    knife4FileOk(unread, true) &&
    knife4FileOk(mark, true);
  return { started, ok };
}

function knife4(root, lines, fail, mode) {
  const msg = readRel(root, 'api/get-messages.php');
  const conv = readRel(root, 'api/get-conversations.php');
  const unread = readRel(root, 'api/get-unread-messages.php');
  const mark = readRel(root, 'api/mark-messages-read.php');
  if (!msg || !conv || !unread || !mark) return fail('missing knife4 message APIs');
  knife4Hold(root, lines, fail);
  const ev = knife4Eval(msg, conv, unread, mark);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife4 get-messages still prefers body user_id (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife4 read-side four APIs are session only');
  } else {
    fail('knife4 get-messages + get-conversations + get-unread-messages + mark-messages-read must be session only');
  }
}

function knife5Eval(src) {
  const started = !/\$_COOKIE\s*\[\s*['"]user_id['"]\s*\]/.test(src || '');
  const ok =
    started &&
    /tenonrail_session_start\s*\(/.test(src || '') &&
    /\$_SESSION\s*\[\s*['"]user_id['"]\s*\]/.test(src || '') &&
    !/\$_COOKIE\s*\[\s*['"]user_data['"]\s*\]/.test(src || '');
  return { started, ok };
}

function knife5(root, lines, fail, mode) {
  const src = readRel(root, 'api/send-message.php');
  if (!src) return fail('missing api/send-message.php');
  knife5Hold(root, lines, fail);
  const ev = knife5Eval(src);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife5 send-message still has cookie user_id bypass (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife5 send-message identity is session only');
  } else {
    fail('knife5 send-message must use tenonrail_session_start + $_SESSION user_id; no cookie user_id / user_data');
  }
}

function knife6Eval(src) {
  const started = /tenonrail_session_start\s*\(/.test(src || '');
  const ok =
    started &&
    /\$_SESSION\s*\[\s*['"]user_id['"]\s*\]/.test(src || '') &&
    /user_id/.test(src || '');
  return { started, ok };
}

function knife6(root, lines, fail, mode) {
  const src = readRel(root, 'pay/check.php');
  if (!src) return fail('missing pay/check.php');
  knife6Hold(root, lines, fail);
  const ev = knife6Eval(src);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife6 check.php still order-no only (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife6 check.php requires session user');
  } else {
    fail('knife6 check.php must tenonrail_session_start and match orders.user_id');
  }
}

function knife7Eval(retSrc, vipSrc) {
  const oldPair =
    /支付成功/.test(retSrc || '') && hasPostMessageStar(retSrc);
  const started = !oldPair;
  const ok =
    !hasPostMessageStar(retSrc) &&
    !hasPostMessageStar(vipSrc) &&
    !/<h1>\s*支付成功\s*<\/h1>/.test(retSrc || '');
  return { started, ok };
}

function knife7(root, lines, fail, mode) {
  const retSrc = readRel(root, 'pay/pay-return.php');
  const vipSrc = readRel(root, 'pay/vip.php');
  if (!retSrc) return fail('missing pay/pay-return.php');
  if (!vipSrc) return fail('missing pay/vip.php');
  knife7Hold(root, lines, fail);
  const ev = knife7Eval(retSrc, vipSrc);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife7 return page still 支付成功 + postMessage * (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife7 no postMessage *; return copy is not 支付成功');
  } else {
    fail('knife7 must drop postMessage * and must not title the return page 支付成功; whitelist origin only after opening the real caller');
  }
}

function knife8(root, lines, fail) {
  knife1(root, lines, fail);
  const manifest = readRel(root, 'mobile/android/app/src/main/AndroidManifest.xml');
  const strings = readRel(root, 'mobile/android/app/src/main/res/values/strings.xml');
  if (!/android\.permission\.RECORD_AUDIO/.test(manifest)) {
    fail('knife8 Manifest must keep RECORD_AUDIO');
    return;
  }
  if (/android\.hardware\.microphone[\s\S]{0,120}android:required="true"/.test(manifest)) {
    fail('knife8 microphone uses-feature must not be required=true');
    return;
  }
  if (!/<uses-feature\b[^>]*android:name="android\.hardware\.microphone"[^>]*android:required="false"/i.test(manifest)
    && !/<uses-feature\b[^>]*android:required="false"[^>]*android:name="android\.hardware\.microphone"/i.test(manifest)) {
    fail('knife8 Manifest must declare microphone required=false');
    return;
  }
  if (!/tenonrail_perm_mic/.test(strings) || !/跟读/.test(strings)) {
    fail('knife8 strings.xml must explain follow-read mic');
    return;
  }
  lines.push('[OK] knife8 microphone required=false and tenonrail_perm_mic');
}

function knife9Eval(src) {
  const started = hasSessionUser(src);
  const ok = started && noCookieIdentity(src) && /session_status|tenonrail_chazuo_api_boot|_session\.php/.test(src || '');
  return { started, ok };
}

function knife9(root, lines, fail, mode) {
  const src = readRel(root, 'api/query-conversation.php');
  if (!src) return fail('missing api/query-conversation.php');
  knife9Hold(root, lines, fail);
  const ev = knife9Eval(src);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife9 query-conversation still body-only (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife9 query-conversation uses session');
  } else {
    fail('knife9 query-conversation must use session and be a participant');
  }
}

function knife10Eval(src) {
  const checkAt = (src || '').indexOf('check_redemption_code');
  const sessAt = (src || '').indexOf("$_SESSION['user_id']");
  const started = sessAt >= 0 && checkAt >= 0 && sessAt < checkAt;
  const ok = started && !/bindValue\(\s*':code'\s*,\s*\$data\s*\[\s*['"]code['"]\s*\]/.test(src || '');
  return { started, ok };
}

function knife10(root, lines, fail, mode) {
  const src = readRel(root, 'api/redemption-code.php');
  if (!src) return fail('missing api/redemption-code.php');
  knife10Hold(root, lines, fail);
  const ev = knife10Eval(src);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife10 check_redemption still before login (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife10 check after session; save does not bind client code');
  } else {
    fail('knife10 must login before check_redemption_code and must not INSERT client-supplied code');
  }
}

function knife11Eval(src) {
  const body = functionBody(src || '', 'tenonrail_promoter_on_refund');
  const started = /GREATEST\s*\(\s*0\s*,\s*pending_pay/.test(body);
  const n = (body.match(/GREATEST\s*\(\s*0\s*,\s*pending_pay/g) || []).length;
  const leftover = /pending_pay\s*=\s*pending_pay\s*-/.test(body);
  return { started, ok: started && n >= 2 && !leftover };
}

function knife11(root, lines, fail, mode) {
  const src = readRel(root, 'includes/tenonrail_promoter.php');
  if (!src) return fail('missing includes/tenonrail_promoter.php');
  knife11Hold(root, lines, fail);
  const ev = knife11Eval(src);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife11 pending_pay subtract still unclamped (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife11 refund pending_pay uses GREATEST(0, …)');
  } else {
    fail('knife11 tenonrail_promoter_on_refund must clamp pending_pay with GREATEST(0, pending_pay - ?)');
  }
}

function knife12Eval(src, packSrc) {
  const fetch = functionBody(src || '', 'ensurePackFetch');
  const started = !/if\s*\(\s*!want\s*\)\s*return buf/.test(fetch);
  const ok =
    started &&
    /sha256/.test(fetch) &&
    /SdyThemePackUrl\.packUrlOk/.test(fetch) &&
    /skins\/packs/.test(packSrc || '');
  return { started, ok };
}

function knife12(root, lines, fail, mode) {
  const src = readRel(root, 'content/js/tenonrailThemeEngine.js');
  const packSrc = readRel(root, 'content/js/tenonrailThemePackUrl.js');
  if (!src) return fail('missing content/js/tenonrailThemeEngine.js');
  if (!packSrc) return fail('missing content/js/tenonrailThemePackUrl.js');
  knife12Hold(root, lines, fail);
  const ev = knife12Eval(src, packSrc);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife12 empty sha256 still accepted (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife12 pack requires sha256 and skins/packs path');
  } else {
    fail('knife12 ensurePackFetch must reject empty sha256 and only fetch site skins/packs');
  }
}

function knife13Eval(src) {
  const started = !/catch\s*\(\s*Exception\s+\$e\s*\)\s*\{[\s\S]{0,500}hasSensitive'\s*=>\s*false/.test(src || '');
  const ok =
    started &&
    /tenonrail_moments/.test(src || '') &&
    !/\['DOCUMENT_ROOT'\]\s*\.\s*\$image/.test(src || '');
  return { started, ok };
}

function knife13(root, lines, fail, mode) {
  const src = (readRel(root, 'api/moments.php') || '') + (readRel(root, 'api/moments/helpers.php') || '') + (readRel(root, 'api/moments/actions/publish.php') || '');
  if (!src) return fail('missing api/moments.php');
  knife13Hold(root, lines, fail);
  const ev = knife13Eval(src);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife13 sensitive-word catch still fail-open (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife13 sensitive fail-closed; moment image not DOCUMENT_ROOT.$image');
  } else {
    fail('knife13 checkSensitiveWords must not fail-open; publish image must be uploads/tenonrail_moments only');
  }
}

function knife14Eval(emailSrc, privSrc) {
  const started = /tenonrail_mail_verify_code\s*\(\s*\$newEmail/.test(emailSrc || '');
  const ok =
    started &&
    !/'detail'\s*=>\s*\$e->getMessage\(\)/.test(privSrc || '');
  return { started, ok };
}

function knife14(root, lines, fail, mode) {
  const emailSrc = readRel(root, 'api/change-email.php');
  const privSrc = readRel(root, 'api/update-privacy.php');
  if (!emailSrc || !privSrc) return fail('missing change-email or update-privacy');
  knife14Hold(root, lines, fail);
  const ev = knife14Eval(emailSrc, privSrc);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife14 change-email still skips verify when no old mail (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife14 verifies new email; privacy has no exception detail');
  } else {
    fail('knife14 must verify $newEmail and drop update-privacy detail');
  }
}

function knife15Eval(src) {
  const started = !/if\s*\(\s*isset\(\s*\$_GET\s*\[\s*['"]user_id['"]\s*\]\s*\)\s*\)\s*\{[\s\S]{0,120}\$userId\s*=\s*\$req/.test(
    src || ''
  );
  const ok = started && hasSessionUser(src) && /user_id/.test(src || '');
  return { started, ok };
}

function knife15(root, lines, fail, mode) {
  const src = readRel(root, 'api/user-stats.php');
  if (!src) return fail('missing api/user-stats.php');
  knife15Hold(root, lines, fail);
  const ev = knife15Eval(src);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife15 user-stats still overrides user_id from GET (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife15 user-stats no anonymous GET user_id override');
  } else {
    fail('knife15 must not let unauthenticated GET user_id replace session');
  }
}

function knife16Eval(privacy) {
  const started = /皮肤包|听读时长/.test(privacy || '');
  const ok =
    started &&
    !/推荐官/.test(privacy || '') &&
    /皮肤/.test(privacy || '') &&
    /(赞|评论).{0,12}通知/.test(privacy || '') &&
    /时长/.test(privacy || '');
  return { started, ok };
}

function knife16(root, lines, fail, mode) {
  const privacy = readRel(root, 'legal/privacy.html');
  if (!privacy) return fail('missing legal/privacy.html');
  const ev = knife16Eval(privacy);
  if (mode === 'daily' && !ev.started) {
    lines.push('[PENDING] knife16 privacy still missing promoter/skin/duration lines (untouched)');
    return;
  }
  if (ev.ok) {
    lines.push('[OK] knife16 privacy lists skins / social notice / duration; no 推荐官 status');
  } else {
    fail('knife16 privacy must mention 皮肤, 赞评通知, 时长, and must not state 推荐官');
  }
}

const ALL_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

const KNIVES = {
  1: knife1,
  2: knife2,
  3: knife3,
  4: knife4,
  5: knife5,
  6: knife6,
  7: knife7,
  8: knife8,
  9: knife9,
  10: knife10,
  11: knife11,
  12: knife12,
  13: knife13,
  14: knife14,
  15: knife15,
  16: knife16,
};

function runKnives(root, mode, which) {
  const lines = [];
  let ok = true;
  function fail(msg) {
    ok = false;
    lines.push('[FAIL] ' + msg);
  }
  which.forEach((n) => {
    KNIVES[n](root, lines, fail, mode);
  });
  return { ok, lines };
}

async function run() {
  const root = repoRoot();
  return runKnives(root, 'daily', ALL_IDS);
}

function assertKnife(n) {
  const fn = KNIVES[n];
  if (!fn) {
    return { ok: false, lines: ['[FAIL] unknown knife ' + n] };
  }
  const root = repoRoot();
  return runKnives(root, 'strict', [n]);
}

function main() {
  const arg = process.argv[2];
  let result;
  if (arg === 'all') {
    result = runKnives(repoRoot(), 'strict', ALL_IDS);
  } else if (/^([1-9]|1[0-6])$/.test(arg || '')) {
    result = assertKnife(Number(arg));
  } else {
    result = runKnives(repoRoot(), 'daily', ALL_IDS);
  }
  (result.lines || []).forEach((line) => console.log(line));
  if (!result.ok) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main();
}

module.exports = { name: 'local/store-listing-gates', run, assertKnife };
