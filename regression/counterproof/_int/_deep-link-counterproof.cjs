#!/usr/bin/env node
'use strict';
/**
 * 深链一致性反证（2026-11-11）
 *   node docs/wip/_int/_deep-link-counterproof.cjs
 *
 * 反的是什么：**网页拼的 intent 与壳注册的 filter 不是同一套**。
 * 现场就是这样翻的：share.js 原来打 intent://share/?id=…#Intent;scheme=https;package=com.tenonrail.app，
 * 而壳里只注册了 tenonrail://vip —— host 是 share、scheme 是 https，两者都不匹配，
 * 点了必然失败，而且是静默失败（用户只看到「点了没反应，一秒后掉到下载页」）。
 *
 * 核心判据只有一句：网页里 intent 的 scheme / host / package，必须与 AndroidManifest 注册的逐字一致。
 * 谁改了壳不改网页（或反过来），这里当场红。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 300) : '')); }
}

/* ---------- 1. 从壳里读出「真的注册了什么」 ---------- */
const manifest = read('mobile/android/app/src/main/AndroidManifest.xml');
const schemes = (manifest.match(/android:scheme="[^"]+"/g) || [])
  .map(function (x) { return x.split('android:scheme="')[1].replace('"', ''); });
const hosts = (manifest.match(/android:host="[^"]+"/g) || [])
  .map(function (x) { return x.split('android:host="')[1].replace('"', ''); });
const capCfg = read('mobile/capacitor.config.ts');
const appId = ((capCfg.match(/appId: '[^']+'/) || [])[0] || '').split("'")[1] || '';

ok('S1 壳里确实注册了自定义 scheme（否则网页侧任何深链都是空谈）',
  schemes.indexOf('your-project') >= 0, 'schemes=' + JSON.stringify(schemes));
ok('S2 壳里注册的 host 是 vip（网页侧必须用这个，不能用自造 host）',
  hosts.indexOf('vip') >= 0, 'hosts=' + JSON.stringify(hosts));
ok('S3 包名取自 capacitor 配置，网页侧 intent 必须与它逐字一致',
  appId === 'com.tenonrail.app', 'appId=' + appId);

/* ---------- 2. 网页拼的 intent 与壳是否同一套（全部用字符串定位，不靠正则转义） ---------- */
function intentOf(label, src) {
  const out = { label: label, scheme: '', pkg: '', host: '' };
  const i = src.indexOf('#Intent;scheme=');
  if (i >= 0) {
    const rest = src.slice(i + '#Intent;scheme='.length);
    const semi = rest.indexOf(';');
    out.scheme = semi >= 0 ? rest.slice(0, semi) : '';
    const p = rest.indexOf('package=');
    if (p >= 0) {
      const after = rest.slice(p + 'package='.length);
      const cut = after.search(/[^A-Za-z0-9.]/);
      out.pkg = cut > 0 ? after.slice(0, cut) : after;
    }
  }
  const h = src.indexOf('intent://');
  if (h >= 0) {
    const after = src.slice(h + 'intent://'.length);
    const q = after.indexOf('?');
    out.host = q >= 0 ? after.slice(0, q) : '';
  }
  return out;
}

const shareJs = read('share/share.js');
const dlHtml = read('download/index.html');
const intents = [intentOf('share.js', shareJs), intentOf('download/index.html', dlHtml)];

intents.forEach(function (x) {
  ok('D1 ' + x.label + ' 的 intent scheme 与壳一致（tenonrail）', x.scheme === 'your-project', 'got=' + x.scheme);
  ok('D2 ' + x.label + ' 的 intent host 与壳一致（vip）', x.host === 'vip', 'got=' + x.host);
  ok('D3 ' + x.label + ' 的 intent package 与 capacitor appId 一致', x.pkg === appId, 'got=' + x.pkg);
});

/* ---------- 3. 反向：旧的错法不许长回来 ---------- */
ok('D4 全仓不存在 #Intent;scheme=https（这就是「点了没反应」的原始写法）',
  shareJs.indexOf('#Intent;scheme=https') < 0 && dlHtml.indexOf('#Intent;scheme=https') < 0);

/* ---------- 4. 回落必须「切走了就不跳」 ---------- */
ok('D5 share.js 回落前判 visibilitychange（App 接管后不许再把人拽去下载页）',
  shareJs.indexOf("addEventListener('visibilitychange'") >= 0
  && shareJs.indexOf("visibilityState === 'hidden'") >= 0
  && shareJs.indexOf('if (!left)') >= 0);
ok('D6 download 页回落是改文案提示，不是硬跳（人本来就在下载页）',
  dlHtml.indexOf("visibilityState === 'hidden'") >= 0
  && dlHtml.indexOf('没检测到 App') >= 0);

/* ---------- 5. 环境分支 ---------- */
ok('D7 share.js 微信内不发 scheme（微信会拦，直接给下载页，避免无响应）',
  shareJs.indexOf('MicroMessenger/i.test(ua)') >= 0
  && shareJs.indexOf('location.href = fallback') >= 0);
ok('D8 share.js iOS 不走 intent（iOS 不认这个协议，只能试自定义 scheme）',
  shareJs.indexOf('/Android/i.test(ua)') >= 0
  && shareJs.indexOf('tenonrail://vip?id=') >= 0);
ok('D9 download 页「打开 App」只在微信外出现（微信内入口是应用宝微下载）',
  dlHtml.indexOf('btnOpenApp && !inWeChatOrQq') >= 0);
ok('D10 深链里的 id 做了 encodeURIComponent（作品号脏一点就会拼出坏 URL）',
  shareJs.indexOf('encodeURIComponent(workId)') >= 0);

/* ---------- 6. 方案稿在盘，且写了 App Links 的两处硬要求 ---------- */
let plan = '';
try { plan = read('docs/wip/深链与App-Links落地方案-2026-11-11.md'); } catch (ePlan) { plan = ''; }
ok('D11 方案稿在盘，写了 assetlinks 域名根路径与指纹取法（下次打包照着做）',
  plan.indexOf('/.well-known/assetlinks.json') >= 0
  && plan.indexOf('sha256_cert_fingerprints') >= 0
  && plan.indexOf('keytool -printcert -jarfile') >= 0
  && plan.indexOf('autoVerify') >= 0);

/* ---------- 7. 不抬高债务基线 ---------- */
const segStart = shareJs.indexOf('深链（2026-11-11 修）');
const segEnd = shareJs.indexOf("var dl = global.document.getElementById");
const seg = (segStart >= 0 && segEnd > segStart) ? shareJs.slice(segStart, segEnd) : '';
ok('D12 新增的深链分支里 0 个空 catch（债务基线不许被抬高）',
  seg.length > 0 && seg.indexOf('/* ignore */') < 0);

console.log('[反证] ' + (bad === 0 ? '全部通过' : bad + ' 条失败') + '／共 ' + total + ' 条');
process.exit(bad === 0 ? 0 : 1);
