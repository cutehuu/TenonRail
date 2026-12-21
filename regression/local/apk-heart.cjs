#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/正式通道-APK-下载按正式壳号选包-正式和内测壳号不同时-正式版只返回-20261203175855-339949.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_release_channel.php'), 'includes/tenonrail_release_channel.php'), 'utf8');
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'version_tenonrail.php'), 'version_tenonrail.php'), 'utf8');
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'download/index.html'), 'download/index.html'), 'utf8');
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/partials/profile-overlays/works.php'), 'content/partials/profile-overlays/works.php'), 'utf8');
  n += 1;
  const s4 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailContentProfile.js'), 'content/js/tenonrailContentProfile.js'), 'utf8');
  n += 1;
  const s5 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailApkGate.js'), 'content/js/tenonrailApkGate.js'), 'utf8');
  n += 1;
  let plan = null;
  try { plan = fs.readFileSync(path.join(ROOT, "docs/wip/_drafts/正式通道-APK-下载按正式壳号选包-正式和内测壳号不同时-正式版只返回-20261203175855-339949.md"), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const beforeCut = plan !== null && !require('../../scripts/lib/tenonrail-draft-check.cjs').headOpened(plan);
  pass("includes/tenonrail_release_channel.php:149 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s0.includes("/* 2026-11-24 主人：稳定通道也要走 CNAME（原生域名会被阿里云按 ApkDownloadForbidden 拒掉）。") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/正式通道-APK-下载按正式壳号选包-正式和内测壳号不同时-正式版只返回-20261203175855-339949.md", plan)) : (!s0.includes("/* 2026-11-24 主人：稳定通道也要走 CNAME（原生域名会被阿里云按 ApkDownloadForbidden 拒掉）。") && s0.replace(/\r\n/g,'\n').includes("    $ver['version_code'] = $code;\n    $ver['apk_filename'] = '鲁班锁v' . $name . '.apk';\n    if ($code !== (int) $latest['version_code']) {\n        // 站点直链是最新壳别名，查询串只能破缓存，无法把它固定到正式版。\n        $ver['apk_url'] = '';\n        $ver['apk_store_url'] = '';\n        $ver['apk_vendors_ftp'] = [];\n        $vendors = tenonrail_app_vendor_oss_urls((string) $code, $apkHost);\n        $ver['apk_vendors_oss'] = $vendors['apk_vendors_oss'];\n        $ver['apk_store_filename'] = '鲁班锁商店包free' . $name . '.apk';\n        $full = ossBuildSignedUrl(tenonrail_apk_oss_key($code), 31536000, $ver['apk_filename'], null, $apkHost);\n        $ver['apk_url_oss'] = $full !== '' && sdy_oss_apk_query_url_allowed($full) ? $full : '';\n        $ver['apk_store_url_oss'] = $ver['apk_vendors_oss']['tencent'] ?? '';\n    }\n    $ver['release_channel'] = 'stable';")), lines);
  pass("version_tenonrail.php:31 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s1.includes("/* 商店包始终用当前壳号的 OSS 键，不跟这次请求落在 stable 还是 latest。 */") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/正式通道-APK-下载按正式壳号选包-正式和内测壳号不同时-正式版只返回-20261203175855-339949.md", plan)) : (!s1.includes("/* 商店包始终用当前壳号的 OSS 键，不跟这次请求落在 stable 还是 latest。 */") && s1.replace(/\r\n/g,'\n').includes("$ver = tenonrail_app_version_for_request();\n$channel = (string) ($ver['release_channel'] ?? 'latest');")), lines);
  pass("download/index.html:507 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s2.includes("window.location.href = 'intent://vip?from=download#Intent;scheme=tenonrail;package=com.tenonrail.app;S.browser_fallback_") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/正式通道-APK-下载按正式壳号选包-正式和内测壳号不同时-正式版只返回-20261203175855-339949.md", plan)) : (!s2.includes("window.location.href = 'intent://vip?from=download#Intent;scheme=tenonrail;package=com.tenonrail.app;S.browser_fallback_") && s2.replace(/\r\n/g,'\n').includes("                        if (/Android/i.test(ua)) {\n                            window.location.href = 'intent://vip?from=download#Intent;scheme=tenonrail;package=com.tenonrail.app'\n                                + (fallback ? ';S.browser_fallback_url=' + encodeURIComponent(fallback) : '') + ';end';\n                        } else {")), lines);
  pass("download/index.html:507 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s2.includes("window.location.href = 'intent://vip?from=download#Intent;scheme=tenonrail;package=com.tenonrail.app;S.browser_fallback_url=") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/正式通道-APK-下载按正式壳号选包-正式和内测壳号不同时-正式版只返回-20261203175855-339949.md", plan)) : (!s2.includes("window.location.href = 'intent://vip?from=download#Intent;scheme=tenonrail;package=com.tenonrail.app;S.browser_fallback_url=") && s2.replace(/\r\n/g,'\n').includes("                        if (/Android/i.test(ua)) {\n                            window.location.href = 'intent://vip?from=download#Intent;scheme=tenonrail;package=com.tenonrail.app'\n                                + (fallback ? ';S.browser_fallback_url=' + encodeURIComponent(fallback) : '') + ';end';\n                        } else {")), lines);
  pass("content/partials/profile-overlays/works.php:59 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s3.includes("/* 下载链接兜底：带上当前壳号做缓存区分（否则 CDN/浏览器可能给到旧包）。") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/正式通道-APK-下载按正式壳号选包-正式和内测壳号不同时-正式版只返回-20261203175855-339949.md", plan)) : (!s3.includes("/* 下载链接兜底：带上当前壳号做缓存区分（否则 CDN/浏览器可能给到旧包）。") && s3.replace(/\r\n/g,'\n').includes("                    <p class=\"meta\" id=\"profile-download-ver\">加载版本信息…</p>\n                    <div class=\"profile-download-actions profile-download-actions--platforms\">\n                        <a class=\"btn-primary btn--wide\" id=\"profile-download-apk\" data-tenonrail-apk=\"official\" aria-disabled=\"true\">官方版</a>\n                        <a class=\"btn-ghost\" data-tenonrail-apk=\"tencent\" aria-disabled=\"true\">应用宝版</a>\n                        <a class=\"btn-ghost\" data-tenonrail-apk=\"oppo\" aria-disabled=\"true\">OPPO版</a>\n                        <a class=\"btn-ghost\" data-tenonrail-apk=\"vivo\" aria-disabled=\"true\">VIVO版</a>\n                        <a class=\"btn-ghost\" data-tenonrail-apk=\"honor\" aria-disabled=\"true\">荣耀版</a>\n                        <a class=\"btn-ghost\" data-tenonrail-apk=\"huawei\" aria-disabled=\"true\">华为版</a>\n                        <a class=\"btn-ghost\" data-tenonrail-apk=\"xiaomi\" aria-disabled=\"true\">小米版</a>\n                    </div>")), lines);
  pass("content/js/tenonrailContentProfile.js:8 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s4.includes("function applyVendorApkHrefs(platBtns, apkEl, j) {") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/正式通道-APK-下载按正式壳号选包-正式和内测壳号不同时-正式版只返回-20261203175855-339949.md", plan)) : (!s4.includes("function applyVendorApkHrefs(platBtns, apkEl, j) {") && s4.replace(/\r\n/g,'\n').includes("     提成模块级纯函数：只用入参、不碰闭包，install 因此回到原长度（册子只许减不许增）。 */\n  function applyDownloadApkHrefs(links, info) {\n        for (var i = 0; i < links.length; i++) {\n            var element = links[i], platform = element.getAttribute('data-tenonrail-apk');\n            var url = platform === 'official' ? info.apk_url_oss || info.apk_url\n                : (info.apk_vendors_oss || {})[platform] || (info.apk_vendors_ftp || {})[platform];\n            if (url) {\n                element.setAttribute('href', String(url));\n                element.removeAttribute('aria-disabled');\n            } else {\n                element.removeAttribute('href');\n                element.setAttribute('aria-disabled', 'true');\n            }\n        }")), lines);
  pass("content/js/tenonrailApkGate.js:523 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s5.includes("var ftp = apkFtpFromRemote(remote, code);") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/正式通道-APK-下载按正式壳号选包-正式和内测壳号不同时-正式版只返回-20261203175855-339949.md", plan)) : (!s5.includes("var ftp = apkFtpFromRemote(remote, code);") && s5.replace(/\r\n/g,'\n').includes("    function pickInAppApkUrl(remote, local, code) {\n        if (remote) apkGate.siteAliasAllowed = !Object.prototype.hasOwnProperty.call(remote, 'apk_url') || remote.apk_url !== '';\n        var ftp = apkGate.siteAliasAllowed ? apkFtpFromRemote(remote, code) : '';\n        apkGate.apkFtpUrl = ftp;")), lines);
  // 网页枝 七个按钮
  // 防：!/不把 /* 2026-11-24 主人：稳定通道也要走 CNAME（原生域名会被阿里云按 ApkDownloadForbidden 拒掉）。 留给邻居/
  // 防：!/不把 /* 商店包始终用当前壳号的 OSS 键，不跟这次请求落在 stable 还是 latest。 */ 留给邻居/
  // 防：!/不把 window.location.href = 'intent://vip?from=download#Intent;scheme=tenonrail;package=com.tenonrail.app;S.browser_fallback_url= 留给邻居/
  // 防：!/不把 /* 下载链接兜底：带上当前壳号做缓存区分（否则 CDN/浏览器可能给到旧包）。 留给邻居/
  // 防：!/不把 function applyVendorApkHrefs(platBtns, apkEl, j) { 留给邻居/
  // 防：!/不把 var ftp = apkFtpFromRemote(remote, code); 留给邻居/
  // 防：!/不把 拍板7 留给邻居/
  // 防：!/不把 拍板8 留给邻居/
  // 防：!/不把 拍板9 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/apk-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
