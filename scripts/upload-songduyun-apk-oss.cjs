#!/usr/bin/env node
/**
 * 鲁班锁 · PUT APK 到 OSS：apk/tenonrail-{versionCode}.apk（ASCII，每壳一对象）
 * 桶禁止给对象开公共读，PUT 不带对象 ACL 头。匿名读靠桶策略；HEAD 不通则 apk_url 走长签。
 */
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { loadDeployLocalEnv, applyToProcessEnv, repoRoot } = require('./deploy-local-env.cjs');
const net = require('./lib/tenonrail-net-retry.cjs');

const APK_LOCAL_NAME = '鲁班锁.apk';
/* --apk=<路径>：仓库根那份被别的进程占着（Windows EBUSY）时，直接从 dist/ 传同一个实物。
   不管传哪一份，下面 assertLocalApkVersion 都按**包内**版号核，名字骗不了人。 */
const apkArg = (process.argv.find(function (a) { return a.indexOf('--apk=') === 0; }) || '').slice(6).replace(/^"|"$/g, '');
const localApk = apkArg ? path.resolve(repoRoot, apkArg) : path.join(repoRoot, APK_LOCAL_NAME);
const phpLocal = path.join(repoRoot, 'includes', 'oss-config.local.php');
const verPhp = path.join(repoRoot, 'includes', 'tenonrail_app_version.php');

function phpAssoc(src, key) {
  const m = String(src || '').match(new RegExp("'" + key + "'\\s*=>\\s*'([^']*)'"));
  return m ? m[1] : '';
}

function loadOssCfg() {
  applyToProcessEnv(loadDeployLocalEnv());
  let fromPhp = {};
  if (fs.existsSync(phpLocal)) {
    const src = fs.readFileSync(phpLocal, 'utf8');
    fromPhp = {
      access_key_id: phpAssoc(src, 'access_key_id'),
      access_key_secret: phpAssoc(src, 'access_key_secret'),
      bucket: phpAssoc(src, 'bucket'),
      endpoint: phpAssoc(src, 'endpoint'),
      public_endpoint: phpAssoc(src, 'public_endpoint'),
    };
  }
  const endpoint = process.env.OSS_ENDPOINT || fromPhp.endpoint || require('./lib/tenonrail-project-config.cjs').endpoint();
  let publicEndpoint = process.env.OSS_PUBLIC_ENDPOINT || fromPhp.public_endpoint || '';
  if (!publicEndpoint) {
    publicEndpoint = endpoint.indexOf('-internal') >= 0 ? endpoint.replace('-internal', '') : endpoint;
  }
  return {
    id: process.env.OSS_ACCESS_KEY_ID || fromPhp.access_key_id || '',
    secret: process.env.OSS_ACCESS_KEY_SECRET || fromPhp.access_key_secret || '',
    bucket: process.env.OSS_BUCKET || fromPhp.bucket || 'songdu2',
    endpoint: publicEndpoint,
  };
}

function versionCode() {
  const src = fs.readFileSync(verPhp, 'utf8');
  const m = src.match(/'version_code'\s*=>\s*(\d+)/);
  if (!m) {
    throw new Error('cannot read version_code');
  }
  return parseInt(m[1], 10);
}

/* 2026-11-19 事故：OTA 通道只按 php 里的号给对象起名，不读包内真版号，
   dist/ 里 11-17 的 696/2.0.17 被传成了 apk/tenonrail-698.apk。
   用户在手机上「装了 2.0.19」，实际还是 2.0.17，红点永远消不掉。
   上传前的这一道读的是**包内** versionCode：名字与实物不符就不许 PUT。 */
function assertLocalApkVersion(filePath, wantCode) {
  let real;
  try {
    real = require('./assert-shipped-apk.cjs').readApkBadging(filePath);
  } catch (eRead) {
    throw new Error('读不出包内版号（aapt 不可用？）: ' + (eRead && eRead.message ? eRead.message : eRead));
  }
  if (real.versionCode !== wantCode) {
    throw new Error(
      '拒传：' + path.basename(filePath) + ' 包内 versionCode=' + real.versionCode +
      "（" + real.versionName + '）≠ 目标 ' + wantCode + '。' +
      '这份包传上去就是「文件名写新版、装进去是旧版」。先 node scripts/ship-native-app.cjs --apk 重打。'
    );
  }
  return real;
}

const VENDOR_KEY_IDS = ['tencent', 'oppo', 'vivo', 'honor', 'huawei', 'xiaomi'];
/* 2026-11-25（发版 verify 实测红：OSS HEAD size 23567268 != 23567248）：
   原来只给 store 分键，六厂商全落回官方键 ⇒ 七个包互相覆盖，最后上传的（小米）
   把官方包顶掉，verify 拿官方字节数一比就红，还触发了一次自动回滚。
   键规则与后端签名口径同源：官方 apk/tenonrail-<壳>.apk、厂商 apk/tenonrail-<厂商>-<壳>.apk、商店 apk/tenonrail-store-<壳>.apk。 */
function objectKey(code, variant) {
  if (variant === 'store') return 'apk/tenonrail-store-' + code + '.apk';
  if (VENDOR_KEY_IDS.indexOf(String(variant || '')) >= 0) return 'apk/tenonrail-' + variant + '-' + code + '.apk';
  return 'apk/tenonrail-' + code + '.apk';
}

function publicUrl(cfg, key) {
  const enc = key.split('/').map(encodeURIComponent).join('/');
  return 'https://' + cfg.bucket + '.' + cfg.endpoint + '/' + enc;
}

function gmtNow() {
  return new Date().toUTCString().replace(/UTC$/i, 'GMT');
}

function signPut(cfg, key, contentType, date) {
  const resource = '/' + cfg.bucket + '/' + key;
  const sts = 'PUT\n\n' + contentType + '\n' + date + '\n' + resource;
  const sig = crypto.createHmac('sha1', cfg.secret).update(sts).digest('base64');
  return 'OSS ' + cfg.id + ':' + sig;
}

function verifySidecar(filePath) {
  const side = filePath + '.sha256';
  if (!fs.existsSync(side)) {
    console.log('[tenonrail] sha256 skip — 缺少 ' + path.basename(side));
    return;
  }
  const want = String(fs.readFileSync(side, 'utf8')).trim().split(/\s+/)[0].toLowerCase();
  const got = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  if (want !== got) {
    console.error('[tenonrail] sha256 不符：' + filePath);
    process.exit(1);
  }
  console.log('[tenonrail] sha256 ok ' + path.basename(filePath));
}

function putFile(cfg, key, filePath, contentType, identity) {
  const body = fs.readFileSync(filePath);
  if (identity && (body.length !== identity.bytes || crypto.createHash('sha256').update(body).digest('hex') !== identity.sha256)) {
    throw new Error('OSS 待写字节与预写身份不一致：' + key);
  }
  contentType = contentType || 'application/vnd.android.package-archive';
  const url = publicUrl(cfg, key);
  /* 2026-11-12：publish_ota 那次 OSS PUT ETIMEDOUT 让整版降级成 site-only，当时的处置只有人肉重跑。
     接上甄别式重试：出口 IP 变了→重解析换真实地址重试；没变→守原地址退避；
     签名错 / 403 / 密钥错一次即抛（重试也是同一个答案，只会把明确的错拖成二十分钟）。
     Date 与 Authorization 必须每次重算——拿首次签名重试必然 RequestTimeTooSkewed。 */
  return net
    .httpsRetry({
      url: url,
      method: 'PUT',
      timeoutMs: 600000,
      label: 'oss-put ' + key,
      attempts: 3,
      baseDelayMs: 2000,
      maxDelayMs: 30000,
      headers: function () {
        const date = gmtNow();
        return {
          'Content-Type': contentType,
          'Content-Length': body.length,
          Date: date,
          Authorization: signPut(cfg, key, contentType, date),
        };
      },
      body: body,
    })
    .then(function (res) {
      return { status: res.statusCode, url: url };
    });
}

function signedApkReadHeaders(cfg, key, method) {
  const date = gmtNow();
  const resource = '/' + cfg.bucket + '/' + key;
  const sts = method + '\n\n\n' + date + '\n' + resource;
  const sig = crypto.createHmac('sha1', cfg.secret).update(sts).digest('base64');
  return { Date: date, Authorization: 'OSS ' + cfg.id + ':' + sig };
}

function signedHead(cfg, key, expectBytes) {
  const url = publicUrl(cfg, key);
  return new Promise(function (resolve, reject) {
    const u = new URL(url);
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname,
        method: 'HEAD',
        timeout: 30000,
        headers: signedApkReadHeaders(cfg, key, 'HEAD'),
      },
      function (res) {
        res.resume();
        const len = parseInt(res.headers['content-length'] || '0', 10);
        if (res.statusCode !== 200) {
          reject(new Error('OSS HEAD HTTP ' + res.statusCode));
          return;
        }
        if (expectBytes > 0 && len !== expectBytes) {
          reject(new Error('OSS HEAD size ' + len + ' != ' + expectBytes));
          return;
        }
        resolve({ len: len, url: url });
      }
    );
    req.on('error', reject);
    req.on('timeout', function () {
      req.destroy();
      reject(new Error('OSS HEAD timeout'));
    });
    req.end();
  });
}

function headOssApk(expectBytes) {
  const cfg = loadOssCfg();
  if (!cfg.id || !cfg.secret) {
    return Promise.reject(new Error('OSS credentials missing'));
  }
  return signedHead(cfg, objectKey(versionCode()), expectBytes || 0);
}

function readApkBytes(url, expectedBytes, headers = {}) {
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0) {
    return Promise.reject(new Error('APK 读回缺本轮实物字节数'));
  }
  const target = new URL(url);
  const client = target.protocol === 'https:' ? https : require('http');
  return new Promise(function (resolve, reject) {
    const req = client.get(target, {
      timeout: 30000,
      headers: { 'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache', ...headers },
    }, function (res) {
      res.on('error', reject);
      const length = res.headers['content-length'];
      if (res.statusCode !== 200 || (length != null && Number(length) !== expectedBytes)) {
        res.destroy();
        reject(Object.assign(new Error('APK 响应不匹配：HTTP ' + res.statusCode + '、长度 ' + (length || '无')), {statusCode:res.statusCode}));
        return;
      }
      const hash = crypto.createHash('sha256');
      let bytes = 0;
      res.on('data', function (chunk) {
        bytes += chunk.length;
        if (bytes > expectedBytes) {
          res.destroy(new Error('APK 实收字节超过本轮产物'));
          return;
        }
        hash.update(chunk);
      });
      res.on('end', function () {
        if (bytes !== expectedBytes) reject(new Error('APK 实收字节数不同：' + bytes + ' / ' + expectedBytes));
        else resolve({ bytes, sha256: hash.digest('hex') });
      });
    });
    req.on('error', reject);
    req.on('timeout', function () { req.destroy(new Error('APK 读回超时')); });
  });
}

function readOssApkBytes(expectedBytes, code = versionCode(), variant) {
  const cfg = loadOssCfg();
  if (!cfg.id || !cfg.secret) return Promise.reject(new Error('OSS credentials missing'));
  if (!Number.isSafeInteger(code) || code <= 0) return Promise.reject(new Error('APK 对象缺原轮壳号'));
  const key = objectKey(code, variant);
  return readApkBytes(publicUrl(cfg, key), expectedBytes, signedApkReadHeaders(cfg, key, 'GET'));
}

const VENDOR_LABELS = { tencent: '应用宝', oppo: 'OPPO', vivo: 'VIVO', honor: '荣耀', huawei: '华为', xiaomi: '小米' };

async function prepareUploadIdentity(root) {
  const version = fs.readFileSync(path.join(root, 'includes/tenonrail_app_version.php'), 'utf8');
  const code = Number(/'version_code'\s*=>\s*(\d+)/.exec(version)?.[1]);
  const name = /'version_name'\s*=>\s*'([^']+)'/.exec(version)?.[1];
  if (!Number.isSafeInteger(code) || code <= 0 || !/^\d+(?:\.\d+)+$/.test(name || '')) {
    throw new Error('无法从 APK 冻结输入读取壳号与版本');
  }
  const identity = async (key, rel) => {
    const file = path.join(root, 'dist', rel);
    const sha = crypto.createHash('sha256');
    let bytes = 0;
    for await (const data of fs.createReadStream(file)) { sha.update(data); bytes += data.length; }
    const sha256 = sha.digest('hex');
    const sidecar = fs.readFileSync(file + '.sha256', 'utf8').trim().split(/\s+/)[0].toLowerCase();
    if (!bytes || sha256 !== sidecar) throw new Error('APK 字节与本轮旁车不符：' + rel);
    return { key, rel, bytes, sha256 };
  };
  const official = await identity('oss:official', 'app-release.apk');
  const targets = [official, { ...official, key: 'site:official' },
    { ...official, key: 'site:compat' }, { ...official, key: 'brand:official' }];
  const have = rel => fs.existsSync(path.join(root, 'dist', rel));
  const store = '鲁班锁-商店-' + code + '.apk';
  const storeMode = have(store);
  if (storeMode) targets.push(await identity('site:store', store));
  for (const [vendor, label] of Object.entries({ official: '官方', ...VENDOR_LABELS })) {
    const rel = '鲁班锁-' + label + '-' + name + '.apk';
    if (vendor !== 'official' && have(rel)) targets.push(await identity('oss:' + vendor, rel));
    if (storeMode) targets.push(await identity('site:' + vendor + '-platform', rel));
  }
  return { code, targets };
}

function compatApkUrl(base) {
  return new URL('/tenonrail.apk', base).href;
}

function platformSiteApk(key) {
  if (key === 'site:store') return {file:'tenonrail-store.apk', oss:'oss:tencent'};
  const tag = /^site:(official|tencent|oppo|vivo|honor|huawei|xiaomi)-platform$/.exec(key);
  return tag ? {file:'tenonrail-' + tag[1] + '.apk', oss:'oss:' + tag[1]} : null;
}

async function inspectUploadIdentity(request, io = {}) {
  const base = (io.base || process.env.TENONRAIL_VERIFY_BASE || ('https://' + TENONRAIL_HOST + '/tenonrail')).replace(/\/+$/, '');
  const brand = (io.brand || 'https://songdu.yun').replace(/\/+$/, '');
  const readOss = io.readOss || readOssApkBytes;
  const readSite = io.readSite || readApkBytes;
  if (!request || !Number.isSafeInteger(request.code) || !Array.isArray(request.targets)) throw new Error('缺本轮 APK 传输身份');
  const observations = [];
  for (const target of request.targets) {
    const [kind, tag] = target.key.split(':');
    try {
      const platform = platformSiteApk(target.key);
      let actual;
      if (kind === 'oss' && (tag === 'official' || VENDOR_KEY_IDS.includes(tag))) {
        actual = await readOss(target.bytes, request.code, tag);
      } else if (kind === 'site' && tag === 'compat') {
        actual = await readSite(compatApkUrl(base), target.bytes);
      } else if (target.key === 'site:official' || platform) {
        actual = await readSite(base + '/' + (platform?.file || 'tenonrail.apk'), target.bytes);
      } else if (kind === 'brand' && tag === 'official') {
        actual = await readSite(brand + '/tenonrail.apk', target.bytes);
      } else throw new Error('APK 位置不在现行清单');
      observations.push({ key: target.key, sha256: actual.sha256, bytes: actual.bytes,
        phase: actual.sha256 === target.sha256 && actual.bytes === target.bytes ? 'match' : 'different' });
    } catch (error) {
      const siteAlias = ['site:compat','site:official','brand:official'].includes(target.key) || platformSiteApk(target.key);
      const phase = siteAlias && error.statusCode === 404 ? 'absent' : 'unavailable';
      observations.push({ key: target.key, phase, why: error.message });
    }
  }
  return observations;
}

async function recoverMissingSiteApks(request, io) {
  const expected = request.targets;
  const byKey = new Map(expected.map(item => [item.key,item]));
  const official = byKey.get('oss:official');
  const primary = ['site:official','brand:official'];
  const compat = 'site:compat';
  const sameApk = item => item && item.sha256 === official?.sha256 && item.bytes === official?.bytes;
  if (byKey.size !== expected.length || !official || ![...primary,compat].every(key => sameApk(byKey.get(key)))) {
    return {ok:false,why:'原轮 APK 缺同一官方实物身份，保留原轮'};
  }
  const index = observations => new Map(observations.map(item => [item.key,item]));
  const matches = (item, observations) => {
    const got = observations.get(item.key);
    return got?.phase === 'match' && got.sha256 === item.sha256 && got.bytes === item.bytes;
  };
  const observations = await io.inspect(request);
  const read = index(observations);
  if (read.size !== observations.length) return {ok:false,why:'APK 读回目标重复，保留原轮'};
  const missing = expected.filter(item => !matches(item,read));
  if (!missing.length) return {ok:true,observations};
  const bothPrimaryMissing = primary.every(key => read.get(key)?.phase === 'absent');
  const platformWrites = [];
  for (const item of missing) {
    if (read.get(item.key)?.phase !== 'absent') {
      return {ok:false,observations,why:'APK 有缺证、异包或未获补齐授权的目标，保留原轮'};
    }
    if (item.key === compat || (bothPrimaryMissing && primary.includes(item.key))) continue;
    const platform = platformSiteApk(item.key);
    const upstream = platform && byKey.get(platform.oss);
    if (!upstream || upstream.sha256 !== item.sha256 || upstream.bytes !== item.bytes || !matches(upstream,read)) {
      return {ok:false,observations,why:'站点厂商 APK 缺对应同轮 OSS 读回，保留原轮'};
    }
    platformWrites.push(item.key);
  }
  // 子目录与品牌域共用一个源站文件，任一公开地址仍有响应时不把该文件当成确实缺失。
  const writes = [bothPrimaryMissing && primary[0],missing.some(item=>item.key === compat) && compat,...platformWrites].filter(Boolean);
  const errors = [];
  for (const key of writes) {
    try { await io.fill(byKey.get(key)); } catch (error) { errors.push(error.message); }
  }
  const readback = await io.inspect(request);
  const restored = index(readback);
  const ok = restored.size === readback.length && expected.every(item => matches(item,restored));
  return ok ? {ok:true,observations:readback} : {
    ok:false, observations:readback, why:'站点 APK 补齐未读回原包' + (errors.length ? '：'+errors.join('、') : ''),
  };
}

async function main() {
  require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact('scripts/upload-tenonrail-apk-oss.cjs', path.resolve(__dirname, '..'));
  const cfg = loadOssCfg();
  if (!cfg.id || !cfg.secret) {
    console.error('[tenonrail] OSS credentials missing (oss-config.local.php or OSS_* env)');
    process.exit(1);
  }
  if (!fs.existsSync(localApk)) {
    console.error('[tenonrail] 缺少 ' + localApk + ' — 请先 npm run ship:apk');
    process.exit(1);
  }
  const code = versionCode();
  const key = objectKey(code);
  const real = assertLocalApkVersion(localApk, code);
  const stat = fs.statSync(localApk);
  console.log('[tenonrail] OSS PUT ' + key + ' (包内 v' + real.versionName + ' / ' + real.versionCode + ', ' + (stat.size / 1024 / 1024).toFixed(2) + ' MB)');
  verifySidecar(localApk);
  const put = await putFile(cfg, key, localApk);
  const head = await signedHead(cfg, key, stat.size);
  console.log('[tenonrail] OSS apk ok → ' + put.url + ' (' + head.len + ' bytes, private object + signed GET)');
  /* 2026-11-24 主人：只留官方＋六厂商（商店包退役，仅旧客户端兼容留字段）。
     六厂商键规则 apk/tenonrail-<厂商>-<壳号>.apk，与后端签名口径同源；
     以前没有这段 ⇒ 每个壳号都要人手传，漏一个那颗钮就退回站点慢链（0.5MB/s vs 9MB/s）。 */
  const VENDORS = ['tencent', 'oppo', 'vivo', 'honor', 'huawei', 'xiaomi'];
  const vendorReport = [];
  for (const vd of VENDORS) {
    const vLocal = path.join(repoRoot, 'dist', '鲁班锁-' + VENDOR_LABELS[vd] + '-' + real.versionName + '.apk');
    if (!fs.existsSync(vLocal)) {
      console.log('[tenonrail] OSS vendor skip — 缺少 ' + vLocal);
      vendorReport.push({ vendor: vd, ok: false, why: 'missing-local' });
      continue;
    }
    const vKey = objectKey(code, vd);
    const vReal = assertLocalApkVersion(vLocal, code);
    const vStat = fs.statSync(vLocal);
    console.log('[tenonrail] OSS PUT ' + vKey + ' (包内 v' + vReal.versionName + ' / ' + vReal.versionCode + ', ' + (vStat.size / 1024 / 1024).toFixed(2) + ' MB)');
    verifySidecar(vLocal);
    const putV = await putFile(cfg, vKey, vLocal);
    const headV = await signedHead(cfg, vKey, vStat.size);
    console.log('[tenonrail] OSS ' + vd + ' ok → ' + putV.url + ' (' + headV.len + ' bytes)');
    vendorReport.push({ vendor: vd, ok: true, key: vKey, bytes: headV.len });
  }
  const missing = vendorReport.filter(function (r) { return !r.ok; });
  if (missing.length) {
    console.log('[tenonrail] ! 六厂商缺 ' + missing.length + ' 个：' + missing.map(function (r) { return r.vendor; }).join('、')
      + '（对应下载钮会退回站点慢链；要齐全请先打该厂商包）');
  } else {
    console.log('[tenonrail] 六厂商包已全部上传：' + VENDORS.join('、'));
  }

}

if (require.main === module) {
  main().catch(function (e) {
    console.error('[tenonrail] OSS apk upload failed — ' + (e.message || e));
    process.exit(1);
  });
}

module.exports = {
  headOssApk: headOssApk,
  prepareUploadIdentity,
  inspectUploadIdentity,
  recoverMissingSiteApks,
  platformSiteApk,
  compatApkUrl,
  readApkBytes,
  readOssApkBytes,
  loadOssCfg: loadOssCfg,
  putFile: putFile,
  publicUrl: publicUrl,
  gmtNow: gmtNow,
};
