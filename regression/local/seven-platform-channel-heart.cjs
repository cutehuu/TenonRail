#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 七平台包 · 刀 A（generic 通道）——**正锁**（2026-11-19 由预修改负锁翻面）。
 *
 * 对应拍板 3／6／7：三种接口七个包，五家通用渠道不接蓝兔也不接微信。
 * 负锁版断言"开工前还没改"，刀 A 已落，本笔翻成"改对了"。
 * 全是静态读：构建期配置与通道判定跑不起 gradle/PHP，断言落在字面在位与分支顺序。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  const abs = path.join(baseFor(ROOT, rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
  const lines = [], fails = [];
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails.push(name);
  }
  const g = read('mobile/android/app/build.gradle');
  pass('build.gradle 有 generic buildType 且 initWith release',
    /generic\s*\{[\s\S]{0,240}initWith release/.test(g));
  /* 防：!/generic 缺 matchingFallbacks/ —— 缺了串不到 release 的 assets */
  pass('防：!/generic 缺 matchingFallbacks/',
    /generic\s*\{[\s\S]{0,240}matchingFallbacks\s*=\s*\['release'\]/.test(g));

  const cfgAbs = path.join(baseFor(ROOT, 'mobile/android/app/src/generic/assets/capacitor.config.json'), 'mobile', 'android', 'app', 'src', 'generic', 'assets', 'capacitor.config.json');
  pass('src/generic 的 capacitor.config.json 在位', fs.existsSync(cfgAbs));
  const cfg = fs.existsSync(cfgAbs) ? fs.readFileSync(cfgAbs, 'utf8') : '';
  pass('generic UA 带 TenonRailGeneric', cfg.indexOf('TenonRailApp TenonRailGeneric') >= 0);
  /* 防：!/generic 抄了 store 的 UA/ —— 抄错这一处，五家包会全按微信通道走 */
  pass('防：!/generic 抄了 store 的 UA/（不许带 TenonRailAppStore）',
    cfg.indexOf('TenonRailAppStore') < 0);

  const php = read('includes/tenonrail_pay_channel.php');
  pass('通道判定有 generic 一支', /return 'generic';/.test(php) && /TenonRailGeneric/.test(php));
  pass('有 is_generic 判定器', /function tenonrail_pay_channel_is_generic\(\): bool/.test(php));
  /* 防：!/generic 的 config_ready 落到蓝兔那一支/ —— 落下去就是拿蓝兔凭证给五家收钱 */
  const seg = php.slice(php.indexOf('function tenonrail_pay_channel_config_ready'));
  const iG = seg.indexOf('tenonrail_pay_channel_is_generic()');
  const iL = seg.indexOf('return tenonrail_pay_config_ready');
  pass('防：!/generic 落到蓝兔分支/（generic 判定在 lantu 之前且 return false）',
    iG > 0 && iL > 0 && iG < iL && /is_generic\(\)\)\s*\{\s*return false;/.test(seg));

  /* 刀 B（拍板 7）：开关切了付费，但该渠道接口没真正接上，listingFree() 仍须返回免费。
     反锁两条：不许「只看 flag 不看接口」、不许「恒 true 把全站送成免费」。 */
  const lf = read('includes/tenonrail_listing_free.php');
  pass('listingFree 接了 config_ready（拍板 7：接口没就绪就继续免费）',
    /function listingFree\(\): bool/.test(lf)
    && /tenonrail_pay_channel_config_ready\(\s*tenonrail_pay_load_config\(\)\s*\)/.test(lf));
  pass('防：!/listingFree 不看接口就绪/（只读 flag 就返回付费）',
    !/function listingFree\(\): bool\s*\{[\s\S]{0,400}?return trim\(\(string\) file_get_contents\(\$f\)\) === '1';[\s\S]{0,40}?\n\}/.test(lf));
  pass('防：!/listingFree 恒 true/（全站免费，付费入口等于白送）',
    !/function listingFree\(\): bool\s*\{\s*return true;/.test(lf));
  pass('listing_free 顶部挂了通道判定（不然 config_ready 根本不在作用域）',
    /require_once __DIR__ \. '\/tenonrail_pay_channel\.php';/.test(lf));

  /* 刀 C（拍板 3、4、9）：三种构建都要打，七平台包按 versionName 命名，一个不少。 */
  const ship = read('scripts/ship-native-app.cjs');
  pass('打包脚本打了三种构建（release／store／generic）',
    /:app:assembleRelease'?,?\s*':app:assembleStore'?,?\s*':app:assembleGeneric/.test(ship));
  pass('七平台逐个产包（官方／应用宝／OPPO／VIVO／荣耀／华为／小米）',
    ['官方', '应用宝', 'OPPO', 'VIVO', '荣耀', '华为', '小米'].every(function (p) {
      return ship.indexOf("['" + p + "'") >= 0;
    }));
  pass('文件名按 versionName 拼（拍板 4：鲁班锁-{平台}-{versionName}.apk）',
    /'鲁班锁-' \+ row\[0\] \+ '-' \+ verName \+ '\.apk'/.test(ship));
  pass('防：!/七平台包只产官方与应用宝两壳/（五家厂商缺包＝下载页死链）',
    (ship.match(/\['(?:官方|应用宝|OPPO|VIVO|荣耀|华为|小米)',\s/g) || []).length === 7);

  /* 通用包不许串成商店包：串了就是拿应用宝的收款口子给五家厂商的用户。 */
  const asrt = read('scripts/assert-shipped-apk.cjs');
  pass('通用包有独立校验（UA 带 TenonRailGeneric 且不带 TenonRailAppStore）',
    /function checkGenericVariant/.test(asrt)
    && /cfg\.indexOf\('TenonRailAppStore'\) >= 0\) fail\('通用包 UA 串了 TenonRailAppStore'\)/.test(asrt));

  /* 刀 D／E（拍板 5、6、9）：网页与 App 各七颗钮，各自指向自己的包；旧「商店免费版」死钮必须没了。 */
  const dl = read('download/index.html');
  const works = read('content/partials/profile-overlays/works.php');
  const SLUGS = ['official', 'tencent', 'oppo', 'vivo', 'honor', 'huawei', 'xiaomi'];
  pass('网页下载页七颗钮（data-tenonrail-apk + 版本接口按平台下发）',
    SLUGS.every(function (s) { return dl.indexOf('data-tenonrail-apk="' + s + '"') >= 0; })
    && /getAttribute\('data-tenonrail-apk'\)/.test(dl)
    && /apk_vendors_(?:oss|ftp)/.test(dl));
  pass('App 个人中心七颗钮（data-tenonrail-apk + applyDownloadApkHrefs 走版本接口）',
    SLUGS.every(function (s) { return works.indexOf('data-tenonrail-apk="' + s + '"') >= 0; })
    && /function applyDownloadApkHrefs/.test(read('content/js/tenonrailContentProfile.js'))
    && /apk_vendors_(?:oss|ftp)/.test(read('content/js/tenonrailContentProfile.js')));
  pass('防：!/旧「商店免费版」死钮还在/（拍了要废的旧壳残留）',
    works.indexOf('profile-download-store') < 0);
  pass('下载页地址来自版本接口（fetch version_tenonrail.php + apk_vendors_*）',
    /version_tenonrail\.php/.test(dl) && /apk_vendors_(?:oss|ftp)/.test(dl));

  /* 刀 F（拍板 2、11）：站长胶囊默认关，点了才写 flag；写完回读校验。 */
  const admin = read('content/partials/profile-overlays/admin.php');
  const apiFree = read('api/admin/listing-free.php');
  /* 2026-11-20 跟拍板对齐：bfb25d073「统一胶囊开关」把这颗从
     `<button class="tenonrail-settings-row" data-free=…><span id="listing-free-state">` 换成
     `.tenonrail-switch` + aria-checked（JS 同笔改成读写 aria-checked，功能不丢：点=切免费/付费，
     写完以服务端回读为准确认）。所以这里断言的「当前态」改成 aria-checked，不再找 data-free。 */
  pass('管理页有付费胶囊（当前态走 aria-checked 的 role=switch）',
    /id="btn-listing-free" role="switch"/.test(admin)
    && /class="tenonrail-switch"/.test(admin)
    && /id="btn-listing-free"[\s\S]{0,200}aria-checked=/.test(admin));
  pass('胶囊默认关：只有点了才发请求（脚本里不自动 POST）',
    admin.indexOf('btn-listing-free') >= 0 && /addEventListener\('click'/.test(admin)
    && !/fetch\([^)]*listing-free[\s\S]{0,80}\n\s*\}\);[\s\S]{0,40}\}\)\(\);/.test(admin));
  /* 2026-11-22：付费开关改成绝对根路径（fetch('https://example.com/tenonrail/api/...')），
     不再相对 apiBase——旧正锁「禁止写死 example.com 跨站」随之翻面。 */
  pass('付费开关 POST api/admin/listing-free.php（2026-11-22 走绝对根，不再相对 apiBase）',
    !/apiBase \+ '\/api\/admin\/listing-free\.php'/.test(admin)
    && admin.indexOf('api/admin/listing-free.php') >= 0);
  pass('POST 成功走 applyChannel（全站 html 与 boot 一致）',
    /SdyListingFreePaint\.applyChannel/.test(admin));
  pass('站长 GET listing-free.php 回 free',
    /\$method === 'GET'/.test(apiFree)
    && /tenonrail_api_ok\(\['free' => listingFree\(\)\]\)/.test(apiFree));
  const paint = read('content/js/tenonrailListingFreePaint.js');
  const prof = read('content/js/tenonrailProfileAdminUsers.js');
  pass('管理打开前 refreshAdminSwitchFromServer',
    /refreshAdminSwitchFromServer/.test(paint)
    && /method:\s*'GET'/.test(paint)
    && /refreshAdminSwitchFromServer/.test(prof));
  pass('切开关接口只写 flag 且回读校验',
    /file_put_contents\(\$flag/.test(apiFree) && /回读不一致/.test(apiFree));
  pass('防：!/接口不验站长/（谁都能切全站免费付费）',
    /userLevel !== '站长'/.test(apiFree));

  return { ok: fails.length === 0, lines: lines, fails: fails };
}

module.exports = { name: 'seven-platform-channel-heart', run: run };
if (require.main === module) {
  const outcome = run();
  outcome.lines.forEach(function (line) { console.log(line); });
  process.exitCode = outcome.ok ? 0 : 1;
}
