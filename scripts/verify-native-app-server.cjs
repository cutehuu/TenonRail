#!/usr/bin/env node
/**
 * 鲁班锁 · 校验现网（主路径 example.invalid，旧域只兼容）
 */
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { repoRoot } = require('./deploy-local-env.cjs');
const { headOssApk, readApkBytes, readOssApkBytes, compatApkUrl } = require('./upload-tenonrail-apk-oss.cjs');

const BASE = (process.env.TENONRAIL_VERIFY_BASE || require('./lib/tenonrail-project-config.cjs').get(undefined,'server.verifyBase')).replace(/\/+$/, '');
/* 期望字节数取**发货用的那份实物**：优先 dist/app-release.apk（ship 从 gradle 产物拷出来的），
   再退回仓库根 鲁班锁.apk。2026-11-19 事故：根目录那份被别的进程占着（Windows EBUSY）没能更新，
   校验器却拿它当期望值 ⇒ 新包传上去反而判红。期望值必须来自「这次要发的那一份」。 */
const shippedApk = path.join(repoRoot, 'dist', 'app-release.apk');
const rootApk = path.join(repoRoot, '鲁班锁.apk');
const localApk = fs.existsSync(shippedApk) ? shippedApk : rootApk;
const localApkBytes = fs.existsSync(localApk) ? fs.statSync(localApk).size : 0;

const CHECKS = [
  { name: 'Content health', url: BASE + '/api/content/health.php', expectJson: true, field: 'success' },
  { name: 'Content categories', url: BASE + '/api/content/categories.php', expectJson: true, field: 'success' },
  { name: 'Content works', url: BASE + '/api/content/works.php?page=1&per_page=3', expectJson: true, field: 'success' },
  { name: 'Content feed', url: BASE + '/api/content/feed.php', expectJson: true, field: 'success' },
  { name: 'App bootstrap', url: BASE + '/api/app_bootstrap.php', expectJson: true, field: 'success' },
  { name: 'Library playlists unauth', url: BASE + '/api/library/playlists.php', expectJson: true, field: 'unauth' },
  { name: 'Sync pull unauth', url: BASE + '/sync/api/pull.php', expectJson: true, field: 'unauth', method: 'POST' },
  { name: 'OTA manifest API', url: BASE + '/api/native-ota-manifest.php', expectJson: true, field: 'success' },
  { name: 'OTA static manifest', url: BASE + '/app/mobile/native/manifest.json', expectJson: true, field: 'revision' },
  { name: 'Content Web', url: BASE + '/content/index.php', expectJson: false },
  { name: 'Asset manifest', url: BASE + '/api/asset-manifest.php?scope=content', expectJson: true, field: 'success' },
  { name: 'Download page', url: BASE + '/download/index.html', expectJson: false },
  { name: 'Version API', url: BASE + '/version_tenonrail.php', expectJson: true, field: 'success' },
  { name: 'APK download', ossHead: true, expectJson: false, minBytes: 5000000, expectBytes: localApkBytes },
  /* 2026-11-14 死循环事故：原先只查 OSS HEAD，站点 tenonrail.apk 停在 688 也没人发现。
     客户端在 apk_url_oss 为空时「立即安装」走的就是这条站点直链，故必须与本地包同字节。 */
  { name: 'APK 站点直链（客户端下载源）', url: BASE + '/tenonrail.apk', expectJson: false, minBytes: 5000000, expectBytes: localApkBytes },
];

function fetchUrl(url, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : require('http');
    const u = new URL(url);
    const reqOpts = {
      hostname: u.hostname,
      port: u.port || (url.startsWith('https') ? 443 : 80),
      path: u.pathname + u.search,
      method: opts.method || 'GET',
      timeout: 20000,
      headers: Object.assign({ 'User-Agent': 'TenonRailNativeVerify/1.0' }, opts.headers || {}),
    };
    const req = lib.request(reqOpts, (res) => {
      if (opts.headOnly) {
        res.resume();
        resolve({ status: res.statusCode, body: '', headers: res.headers });
        return;
      }
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

function observedBundle(manifest) {
  const revision = String((manifest && manifest.revision) || '');
  if (!/^\d{1,16}$/.test(revision) || !Array.isArray(manifest.files)) {
    throw new Error('清单缺有效修订或文件表');
  }
  const rows = new Map();
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== 'string' || !entry.path || typeof entry.hash !== 'string'
        || !/^[a-f0-9]{64}$/i.test(entry.hash) || rows.has(entry.path)) {
      throw new Error('清单文件缺路径或实物 SHA-256，或路径重复');
    }
    rows.set(entry.path, entry.hash.toLowerCase());
  }
  rows.delete('asset-index.json'); // 生成时刻随本轮变化，其他包内文件逐一对比。
  if (!rows.size) throw new Error('清单没有可比的实际内容');
  return { revision, rows };
}

function compareLatest(localManifest, remoteManifest, expectedRevision) {
  const local = observedBundle(localManifest);
  const online = observedBundle(remoteManifest);
  if (expectedRevision && online.revision !== String(expectedRevision)) {
    throw new Error('线上 latest 与本轮部署回执不同：' + online.revision + ' / ' + expectedRevision);
  }
  if (local.rows.size !== online.rows.size ||
      Array.from(local.rows).some(([file, hash]) => online.rows.get(file) !== hash)) {
    throw new Error('latest 文件摘要与本轮构建不同：本地 ' + local.revision + '，线上 ' + online.revision);
  }
  return { local: local.revision, online: online.revision };
}

async function verifyDeliveredApk(expected, readers) {
  if (!expected || !/^[a-f0-9]{64}$/i.test(expected.sha256 || '')
      || !Number.isSafeInteger(expected.bytes) || expected.bytes <= 0) {
    throw new Error('APK 摘要验收缺本轮有效产物身份');
  }
  const checks = await Promise.allSettled(readers.map(async ([name, read]) => {
    const got = await read(expected.bytes);
    if (got.bytes !== expected.bytes || got.sha256 !== expected.sha256.toLowerCase()) {
      throw new Error(name + ' 的实际 APK 与本轮产物摘要不同');
    }
    return name;
  }));
  const errors = checks.filter(row => row.status === 'rejected').map(row => row.reason.message);
  if (errors.length) throw new Error(errors.join('；'));
  return { bytes: expected.bytes, sha256: expected.sha256.toLowerCase() };
}

function fetchZipProof(url) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : require('http');
    const u = new URL(url);
    const req = lib.get({
      hostname: u.hostname, port: u.port || (url.startsWith('https') ? 443 : 80),
      path: u.pathname + u.search, timeout: 120000,
      headers: { 'User-Agent': 'TenonRailNativeVerify/1.0', 'Cache-Control': 'no-cache' },
    }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
      const hash = crypto.createHash('sha256');
      let bytes = 0;
      res.on('data', (chunk) => { bytes += chunk.length; hash.update(chunk); });
      res.on('end', () => resolve({ bytes: bytes, sha256: hash.digest('hex') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

async function main() {
  console.log('[tenonrail] verify-native-app-server base=' + BASE);
  let failed = 0;
  let otaRevision = null;
  let versionJson = null;
  let otaManifestJson = null;
  let otaStaticJson = null;
  for (const check of CHECKS) {
    try {
      if (check.ossHead) {
        const head = await headOssApk(check.expectBytes);
        const ok = head.len >= check.minBytes && (!check.expectBytes || head.len === check.expectBytes);
        console.log(
          (ok ? '[OK] ' : '[FAIL] ') + check.name + ' HEAD ' + head.len +
          (check.expectBytes ? ' expect=' + check.expectBytes : '')
        );
        if (!ok) failed += 1;
        continue;
      }
      const res = await fetchUrl(check.url, {
        method: check.minBytes ? 'HEAD' : check.method,
        headOnly: !!check.minBytes,
        headers: check.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
        body: check.method === 'POST' ? JSON.stringify({ module: 'tenonrail', scopes: ['play_progress'] }) : undefined,
      });
      let ok = res.status >= 200 && res.status < 500;
      if (check.minBytes) {
        const hdrLen = parseInt(res.headers['content-length'] || '0', 10);
        const bodyLen = res.body ? res.body.length : 0;
        const size = hdrLen > 0 ? hdrLen : bodyLen;
        if (check.expectBytes > 0 && size !== check.expectBytes) ok = false;
        else if (size < check.minBytes) ok = false;
      } else if (!check.expectJson) {
        ok = res.status >= 200 && res.status < 400;
      }
      if (check.expectJson) {
        try {
          const j = JSON.parse(res.body);
          if (check.field === 'success' && !j.success) ok = false;
          if (check.field === 'unauth') ok = ok && !j.success && (res.status === 401 || /请先登录/.test(j.message || ''));
          if (check.field === 'revision' && !j.revision) ok = false;
          if (check.field === 'revision') otaRevision = j.revision;
          if (check.name === 'Version API') versionJson = j;
          if (check.name === 'OTA manifest API') otaManifestJson = j;
          if (check.name === 'OTA static manifest') otaStaticJson = j;
          /* 频道自洽闸（2026-11-11「发布≠可达」补）：
             匿名请求拿到的是 stable 腿（release_channel 由 PHP 按身份/壳号决定）。
             以前只打印「两个清单号不等，只报不拦」——于是「OTA 接口给的是第三个号／
             与它自己那条腿的静态清单对不上」这种真分裂，也能混在「待提升」里过去。
             这里把「同一条腿必须同号」变成判据：
               release_channel=stable ⇒ OTA 接口的 revision 必须等于 native-stable 静态清单号；
               release_channel=latest ⇒ 必须等于 native 静态清单号。
             latest 与 stable 两个号本身不等是正常的（待提升），继续只报。 */
          if (check.name === 'OTA manifest API' && j.release_channel) {
            const legDir = String(j.release_channel) === 'stable' ? 'native-stable' : 'native';
            try {
              const legRes = await fetchUrl(BASE + '/app/mobile/' + legDir + '/manifest.json', {});
              const legJson = JSON.parse(legRes.body);
              const legRev = String(legJson.revision || '');
              if (legRev && String(j.revision) !== legRev) {
                ok = false;
                console.log('[FAIL] OTA API 与 ' + legDir + ' 静态清单不同号：api=' + j.revision + ' static=' + legRev
                  + '（同一条腿必须同号；两腿之间不等才是待提升）');
              } else if (legRev) {
                console.log('[OK] OTA API 与 ' + legDir + ' 静态清单同号：' + legRev);
              }
            } catch (eLeg) {
              console.log('[WARN] ' + legDir + ' 静态清单读不到，频道自洽闸跳过：' + (eLeg && eLeg.message ? eLeg.message : eLeg));
            }
          }
          if (check.name === 'OTA manifest API' && Array.isArray(j.files)) {
            const heavy = j.files.filter(function (f) {
              return /zhuokai|xuandong|dakai/i.test(String((f && (f.path || f.name)) || ''));
            });
            if (heavy.length) {
              ok = false;
              console.log('[FAIL] OTA manifest still lists zhuokai/xuandong');
            }
          }
          console.log(
            (ok ? '[OK] ' : '[FAIL] ') + check.name + ' HTTP ' + res.status +
            (j.revision ? ' rev=' + j.revision : j.app ? ' app=' + j.app : '')
          );
        } catch (eJson) {
          ok = false;
          console.log('[FAIL] ' + check.name + ' invalid JSON HTTP ' + res.status);
        }
      } else {
        if (check.minBytes) {
          const hdrLen = parseInt(res.headers['content-length'] || '0', 10);
          if (hdrLen < check.minBytes || (check.expectBytes && hdrLen !== check.expectBytes)) ok = false;
        }
        console.log((ok ? '[OK] ' : '[FAIL] ') + check.name + ' HTTP ' + res.status +
          (check.minBytes ? ' len=' + (res.headers['content-length'] || '0') : '') +
          (check.expectBytes ? ' expect=' + check.expectBytes : ''));
      }
      if (!ok) failed += 1;
    } catch (e) {
      failed += 1;
      console.log('[FAIL] ' + check.name + ' — ' + (e.message || e));
    }
  }
  const expectedApkSha = process.env.TENONRAIL_EXPECT_APK_SHA256;
  const expectedApkSize = process.env.TENONRAIL_EXPECT_APK_BYTES;
  if (expectedApkSha || expectedApkSize) {
    try {
      const proof = await verifyDeliveredApk({ sha256: expectedApkSha, bytes: Number(expectedApkSize) }, [
        ['OSS 官方 APK', readOssApkBytes],
        ['站点官方 APK', bytes => readApkBytes(BASE + '/tenonrail.apk', bytes)],
        ['站点根目录兼容 APK', bytes => readApkBytes(compatApkUrl(BASE), bytes)],
      ]);
      console.log('[OK] 根目录兼容 APK 已读回本轮摘要');
      console.log('[OK] 本轮官方 APK 两路读回 sha256=' + proof.sha256 + ' bytes=' + proof.bytes);
    } catch (eApk) {
      failed += 1;
      console.log('[FAIL] APK 实物读回 — ' + eApk.message);
    }
  }
  const expectedRev = process.env.TENONRAIL_EXPECT_REVISION;
  if (expectedRev && otaRevision && String(otaRevision) !== String(expectedRev)) {
    console.log('[FAIL] OTA revision mismatch expected=' + expectedRev + ' online=' + otaRevision);
    failed += 1;
  }
  /* 本次构建到底上没上线（2026-11-17 补，真事故）：
     那天跑 `--apk --verify` 忘了带 `--upload`，dist 一个字节都没传；
     而两条腿各自自洽（stable 与 native-stable 同号、latest 与 native 同号），
     verify 全绿，手机上永远收不到更新。判据必须拿**本地构建产物**去比线上 latest 腿——
     「线上自洽」证明不了「线上是这一版」。 */
  try {
    const localManifest = JSON.parse(fs.readFileSync(
      path.join(repoRoot, 'app', 'mobile', 'native', 'manifest.json'), 'utf8'));
    const latestRes = await fetchUrl(BASE + '/app/mobile/native/manifest.json', {
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (latestRes.status !== 200) throw new Error('线上清单 HTTP ' + latestRes.status);
    const revision = compareLatest(localManifest, JSON.parse(latestRes.body), process.env.TENONRAIL_EXPECT_LATEST_REVISION);
    console.log('[OK] latest 腿已上线 rev=' + revision.online + ' sha256-match=true local=' + revision.local);
  } catch (eLatest) {
    console.log('[FAIL] latest 腿核对失败：' + (eLatest && eLatest.message ? eLatest.message : eLatest));
    failed += 1;
  }
  /* 版本接口的 beta 腿（= latest）必须与本地 PHP 壳号同号：APK 换了、版本元数据没换时，
     客户端比较 localCode 与 version_code 会判「已是最新」，红点永远不出现。 */
  if (!versionJson) {
    console.log('[FAIL] 版本元数据缺失：Version API 未返回可核对对象');
    failed += 1;
  } else {
    try {
      const phpSrc = fs.readFileSync(path.join(repoRoot, 'includes', 'tenonrail_app_version.php'), 'utf8');
      const m = /'version_code'\s*=>\s*(\d+)/.exec(phpSrc);
      const localCode = m ? Number(m[1]) : 0;
      const betaCode = Number(versionJson.beta_version_code || 0);
      if (!(localCode > 0) || !(betaCode > 0) || localCode !== betaCode) {
        console.log('[FAIL] 版本元数据没上线或缺失：本地 version_code=' + localCode + ' 线上 beta=' + betaCode
          + '（本地号缺失/为0、线上 beta 缺失/为0、两边不同号都判红）');
        failed += 1;
      } else {
        console.log('[OK] 版本元数据已上线 code=' + betaCode + ' channel=' + (versionJson.release_channel || ''));
      }
    } catch (eVer) {
      console.log('[FAIL] 版本元数据核对失败：' + (eVer && eVer.message ? eVer.message : eVer));
      failed += 1;
    }
    /* 2026-11-24（主人：「OSS 下载以前 2 秒就下完」）：实测阿里云对原生域名分发 APK 直接回
       `ApkDownloadForbidden`（要求 CNAME），而站点直链只有 0.4～1.5MB/s。这里把「OSS 直链没开」显式说出来，
       不让它再悄悄退化——它不是发版红（DNS 属站长面），但每次 verify 都要看见。 */
    try {
      const vj = (typeof versionJson === 'object' && versionJson) ? versionJson : {};
      const ossUrl = String(vj.apk_url_oss || vj.apk_store_url_oss || '');
      if (!ossUrl) {
        console.log('[WARN] APK 未走 OSS 直链（apk_url_oss 为空）⇒ 客户端只能走站点直链，实测 0.4～1.5MB/s。'
          + '正路：DNS 建 CNAME `oss` → OSS 端点，再让服务端 apk_public_endpoint=oss.<server.host>。');
      } else {
        console.log('[OK] APK 走 OSS 直链：' + ossUrl.slice(0, 90));
      }
      /* 2026-11-24 主人：只留官方＋六厂商，七个包都要走 OSS。这里逐包点名：
         少一个就说少哪个（对应下载钮会退回站点慢链），已齐全才打 OK。 */
      const VENDORS = ['tencent', 'oppo', 'vivo', 'honor', 'huawei', 'xiaomi'];
      const vmap = (vj.apk_vendors_oss && typeof vj.apk_vendors_oss === 'object') ? vj.apk_vendors_oss : {};
      const haveV = VENDORS.filter(function (v) { return !!String(vmap[v] || ''); });
      const missV = VENDORS.filter(function (v) { return !String(vmap[v] || ''); });
      if (!VENDORS.length) { /* 无 */ } else if (missV.length) {
        console.log('[WARN] 七包没齐：OSS 缺 ' + missV.length + ' 个厂商包（' + missV.join('、')
          + '）⇒ 这几颗下载钮会退回站点慢链。正路：打齐该厂商包后由 apk_upload 自动上传。');
      } else {
        console.log('[OK] 七包齐全走 OSS（官方 + ' + haveV.join('、') + '）');
      }
    } catch (eOss) { /* 取不到就不喧哗 */ }
  }
  /* 发布必须产出「可下载的整包」（2026-11-12 补）。
     上一轮挂完 OTA 之后，站点上 app/mobile/native/<rev>.zip 是 404 ——
     清单里 zip_url 指着它，冷启动/旧壳下载就会空。当时没有任何一条判据看这个，
     是事后核对 keepset 才发现的（而且已经过去一版）。
     这里只对**本轮发布出来的号**要 zip：stable 腿不要求（它复用旧包）。 */
  if (otaRevision && String(process.env.TENONRAIL_VERIFY_SKIP_ZIP || '') !== '1') {
    const zipUrl = BASE + '/app/mobile/native/' + otaRevision + '.zip';
    const manifest = (otaStaticJson && (otaStaticJson.zip_sha256 || otaStaticJson.zip_bytes)) ? otaStaticJson : otaManifestJson;
    const expectBytes = Number(manifest && manifest.zip_bytes);
    const expectSha = String((manifest && manifest.zip_sha256) || '').toLowerCase();
    if (!Number.isSafeInteger(expectBytes) || expectBytes <= 0 || !/^[a-f0-9]{64}$/.test(expectSha)) {
      console.log('[FAIL] OTA 清单缺 zip_bytes/zip_sha256，无法校验 ' + otaRevision + '.zip');
      failed += 1;
    } else {
      try {
        const zr = await fetchUrl(zipUrl, { method: 'HEAD', headOnly: true });
        const len = parseInt(zr.headers['content-length'] || '0', 10);
        const okHead = zr.status === 200 && len > 1024 * 1024;
        console.log((okHead ? '[OK] ' : '[FAIL] ') + 'OTA 整包 HEAD 快检 ' + otaRevision + '.zip HTTP '
          + zr.status + ' len=' + len + ' expect=' + expectBytes);
        if (!okHead) failed += 1;
        else {
          const proof = await fetchZipProof(zipUrl);
          const okZip = proof.bytes === expectBytes && proof.sha256 === expectSha;
          console.log((okZip ? '[OK] ' : '[FAIL] ') + 'OTA 整包实物校验 ' + otaRevision + '.zip bytes=' + proof.bytes
            + ' expect_bytes=' + expectBytes + ' sha256=' + proof.sha256.slice(0, 12) + ' expect_sha=' + expectSha.slice(0, 12));
          if (!okZip) failed += 1;
        }
      } catch (eZip) {
        console.log('[FAIL] OTA 整包不可下载或读回失败 ' + zipUrl + ' — ' + ((eZip && eZip.message) || eZip));
        failed += 1;
      }
    }
  }
  if (failed) {
    console.log('[tenonrail] verify failed: ' + failed + ' check(s)');
    process.exit(1);
  }
  console.log('[tenonrail] verify passed');
}

module.exports = { compareLatest, verifyDeliveredApk };
if (require.main === module) main();
