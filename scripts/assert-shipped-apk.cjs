'use strict';
/**
 * 发货前 APK 四道硬门：存在性、体积区间、签名指纹与 keystore 一致、**包内真实版号**与
 * build.gradle／includes/tenonrail_app_version.php 三处同源。红了停发版。
 *
 * 2026-11-19 补第四门（真机事故）：11-18 只把 gradle 与 php 的版本号升到 698/2.0.19，
 * 没有再打包；11-19 的 OTA 通道把 dist/ 里 11-17 那份 **696/2.0.17** 的旧包按
 * 「build.gradle 说 698」的名字传成了 apk/tenonrail-698.apk。用户在手机上「装了 2.0.19」，
 * 实际装进去的是 2.0.17：检查更新永远红点、永远提示同一个 2.0.19、装完还是 2.0.17。
 * 前几道门全部看不见这件事——它们读的是源码与文件名，没有一道读包内 versionCode。
 * 判据必须落在**实物**上：aapt dump badging 读出来的字才是装进手机的那个版本。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const APK_MIN_MB = 21.50;
const sizeCapMb = 24;

function fail(msg) {
  console.error('[FAIL] ' + msg);
  process.exit(1);
}

function findBuildTools() {
  const home = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || 'G:\\Android\\Sdk';
  const dir = path.join(home, 'build-tools');
  const bat = process.platform === 'win32' ? 'apksigner.bat' : 'apksigner';
  const hint = '期望 G:\\Android\\Sdk\\build-tools\\37.0.0\\apksigner.bat 。请运行 sdkmanager "build-tools;37.0.0"';
  if (!fs.existsSync(dir)) {
    fail('缺少 apksigner。' + hint);
  }
  const vers = fs.readdirSync(dir).filter(function (name) {
    return fs.existsSync(path.join(dir, name, bat));
  }).sort();
  if (!vers.length) {
    fail('缺少 apksigner。' + hint);
  }
  return path.join(dir, vers[vers.length - 1], bat);
}

function loadProps(file) {
  const out = {};
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach(function (line) {
    const t = line.trim();
    if (!t || t.charAt(0) === '#') return;
    const i = t.indexOf('=');
    if (i < 0) return;
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  });
  return out;
}

function normFp(raw) {
  return String(raw || '').replace(/[^0-9a-fA-F]/g, '').toLowerCase();
}

function printCertsSha256(apksigner, apk) {
  const args = ['verify', '--print-certs', apk];
  const r = process.platform === 'win32' && /\.(bat|cmd)$/i.test(apksigner)
    ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', apksigner].concat(args), { encoding: 'utf8' })
    : spawnSync(apksigner, args, { encoding: 'utf8' });
  if (r.status !== 0) {
    fail('apksigner verify --print-certs 未通过');
  }
  const text = (r.stdout || '') + '\n' + (r.stderr || '');
  const m = text.match(/SHA-256[^:\n]*:\s*([0-9a-fA-F: ]+)/i);
  if (!m) fail('apksigner 输出里没有 SHA-256');
  return normFp(m[1]);
}

function keystoreAliasSha256(props, androidDir) {
  const store = props.storeFile;
  const alias = props.keyAlias;
  const pass = props.storePassword;
  if (!store || !alias || !pass) {
    fail('signing.properties 缺 storeFile、keyAlias 或 storePassword');
  }
  const fromApp = path.isAbsolute(store) ? store : path.resolve(androidDir, 'app', store);
  const fromAndroid = path.isAbsolute(store) ? store : path.resolve(androidDir, store);
  const ks = fs.existsSync(fromApp) ? fromApp : fromAndroid;
  if (!fs.existsSync(ks)) fail('keystore 文件不存在');
  const javaHome = process.env.JAVA_HOME || '';
  const named = path.join(javaHome, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
  const cmd = javaHome && fs.existsSync(named) ? named : 'keytool';
  const r = spawnSync(cmd, ['-list', '-v', '-keystore', ks, '-alias', alias, '-storepass', pass], { encoding: 'utf8' });
  if (r.status !== 0) fail('keytool -list 未通过');
  const text = r.stdout || '';
  const m = text.match(/SHA256:\s*([0-9a-fA-F: ]+)/i);
  if (!m) fail('keytool 输出里没有 SHA-256');
  return normFp(m[1]);
}

function findAapt() {
  const home = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || 'G:\\Android\\Sdk';
  const dir = path.join(home, 'build-tools');
  const exe = process.platform === 'win32' ? 'aapt.exe' : 'aapt';
  if (!fs.existsSync(dir)) fail('缺少 aapt。请安装 build-tools');
  const vers = fs.readdirSync(dir).filter(function (name) {
    return fs.existsSync(path.join(dir, name, exe));
  }).sort();
  if (!vers.length) fail('缺少 aapt。请安装 build-tools');
  return path.join(dir, vers[vers.length - 1], exe);
}

function sleepMs(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (e) { /* 无 Atomics 就退化为直接重试 */ }
}

/* 2026-11-21：APK 刚写完常被杀软/句柄占着，aapt 偶发非 0（实测 apk_build 连续两轮同一指纹）。
   只给「读实物」这一层加重试，判据与阈值一字不改；重试仍失败才落红。 */
function aaptRun(args) {
  /* dist 副本是刚整块写出的 22MB 新文件，实时防护扫它可占十几秒；退让窗口给足 15s。 */
  const waits = [500, 1000, 2000, 3000, 4000, 5000];
  let r = null;
  for (let i = 0; i <= waits.length; i++) {
    r = spawnSync(findAapt(), args, { encoding: 'utf8' });
    if (r && r.status === 0) return r;
    if (i < waits.length) sleepMs(waits[i]);
  }
  return r;
}

/* 2026-11-21 真因：aapt 打不开中文路径（dist/鲁班锁-商店-701.apk ⇒ Illegal byte sequence）。
   判据读的是包内字，不是文件名；文件名非 ASCII 时先拷一份 ASCII 临时副本再读。 */
function asciiCopyOf(apk) {
  if (/^[\x20-\x7E]+$/.test(apk)) return { src: apk, tmp: '' };
  const os = require('os');
  const tmp = path.join(os.tmpdir(), 'tenonrail-aapt-' + process.pid + '-' + Date.now() + '.apk');
  fs.copyFileSync(apk, tmp);
  return { src: tmp, tmp: tmp };
}

function dropTmp(tmp) {
  if (!tmp) return;
  try { fs.unlinkSync(tmp); } catch (eUn) { /* 临时文件删不掉不影响判定 */ }
}

function dumpPermissions(apk) {
  const c = asciiCopyOf(apk);
  const r = aaptRun(['dump', 'permissions', c.src]);
  dropTmp(c.tmp);
  if (r.status !== 0) fail('aapt dump permissions 失败');
  return String(r.stdout || '');
}

/* 包内真版号：只认 aapt 从 AndroidManifest.xml 里读出来的字。
   文件名、build.gradle、php 配置全是「声明」，这里要的是「实物」。 */
function readApkBadging(apk) {
  const c = asciiCopyOf(apk);
  const r = aaptRun(['dump', 'badging', c.src]);
  dropTmp(c.tmp);
  if (r.status !== 0) fail('aapt dump badging 失败');
  const line = String(r.stdout || '').split(/\r?\n/)[0] || '';
  const code = /versionCode='(\d+)'/.exec(line);
  const name = /versionName='([^']*)'/.exec(line);
  const pkg = /package: name='([^']*)'/.exec(line);
  if (!code) fail('包内读不到 versionCode（aapt 输出首行：' + line.slice(0, 160) + '）');
  return {
    versionCode: parseInt(code[1], 10) || 0,
    versionName: name ? name[1] : '',
    packageName: pkg ? pkg[1] : '',
  };
}

function readDeclaredVersion(root) {
  root=require('../regression/lib/product-root.cjs')(root);
  const gradleSrc = fs.readFileSync(path.join(root, 'mobile', 'android', 'app', 'build.gradle'), 'utf8');
  const phpSrc = fs.readFileSync(path.join(root, 'includes', 'tenonrail_app_version.php'), 'utf8');
  const gc = /versionCode\s+(\d+)/.exec(gradleSrc);
  const gn = /versionName\s+"([^"]+)"/.exec(gradleSrc);
  const pc = /'version_code'\s*=>\s*(\d+)/.exec(phpSrc);
  const pn = /'version_name'\s*=>\s*'([^']+)'/.exec(phpSrc);
  if (!gc || !pc) fail('读不到 build.gradle / tenonrail_app_version.php 里的 versionCode');
  return {
    gradle: { versionCode: parseInt(gc[1], 10) || 0, versionName: gn ? gn[1] : '' },
    php: { versionCode: parseInt(pc[1], 10) || 0, versionName: pn ? pn[1] : '' },
  };
}

/* 三处同源：包内 === gradle === php。任一处不等就是「名字与实物不符」，用户装不上真新版。 */
function assertVersionTriplet(apk) {
  const root = path.resolve(__dirname, '..');
  const declared = readDeclaredVersion(root);
  const real = readApkBadging(apk);
  const bad = [];
  if (real.versionCode !== declared.gradle.versionCode) {
    bad.push('包内 versionCode=' + real.versionCode + ' ≠ build.gradle ' + declared.gradle.versionCode);
  }
  if (real.versionName !== declared.gradle.versionName) {
    bad.push('包内 versionName=' + real.versionName + ' ≠ build.gradle ' + declared.gradle.versionName);
  }
  if (real.versionCode !== declared.php.versionCode) {
    bad.push('包内 versionCode=' + real.versionCode + ' ≠ tenonrail_app_version.php ' + declared.php.versionCode);
  }
  if (real.versionName !== declared.php.versionName) {
    bad.push('包内 versionName=' + real.versionName + ' ≠ tenonrail_app_version.php ' + declared.php.versionName);
  }
  if (bad.length) {
    fail('APK 实物版号与声明不同源：' + bad.join('；')
      + '。这份包传上去就是「文件名写新版、装进去是旧版」，红点永远消不掉。'
      + ' 先把 gradle/php 的版本号与这份包的出处对齐（要么重打，要么把号退回去）。');
  }
  return real;
}

function readZipEntry(file, wantName) {
  const buf = fs.readFileSync(file);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const cdCount = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < cdCount; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    if (name === wantName) {
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const data = buf.slice(start, start + compSize);
      if (method === 0) return data.toString('utf8');
      if (method === 8) return zlib.inflateRawSync(data).toString('utf8');
      return null;
    }
    off += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

function checkStoreVariant(apk) {
  const perms = dumpPermissions(apk);
  if (perms.indexOf('REQUEST_INSTALL_PACKAGES') >= 0) {
    fail('商店包仍带 REQUEST_INSTALL_PACKAGES');
  }
  const cfg = readZipEntry(apk, 'assets/capacitor.config.json');
  if (!cfg) fail('商店包缺 assets/capacitor.config.json');
  if (cfg.indexOf('TenonRailAppStore') < 0) fail('商店包 UA 未带 TenonRailAppStore');
  console.log('[OK] assert-shipped-apk store variant');
}

/* 2026-11-19 刀 C（拍板 3、9）：五家通用包必须是「通用」那一支，不许串成商店包。
   UA 混了就会走微信直连（应用宝渠道专属），或者干脆没标记落回蓝兔——
   两种都等于拿错渠道的收款口子给五家厂商的用户。 */
function checkGenericVariant(apk) {
  const cfg = readZipEntry(apk, 'assets/capacitor.config.json');
  if (!cfg) fail('通用包缺 assets/capacitor.config.json');
  if (cfg.indexOf('TenonRailGeneric') < 0) fail('通用包 UA 未带 TenonRailGeneric');
  if (cfg.indexOf('TenonRailAppStore') >= 0) fail('通用包 UA 串了 TenonRailAppStore');
  console.log('[OK] assert-shipped-apk generic variant');
}

function main() {
  const args = process.argv.slice(2);
  const apk = args.filter(function (a) { return a.indexOf('--') !== 0; })[0];
  const wantStore = args.indexOf('--variant=store') >= 0;
  const wantGeneric = args.indexOf('--variant=generic') >= 0;
  if (!apk || !fs.existsSync(apk)) {
    fail('APK 不存在' + (apk ? ': ' + apk : ''));
  }
  const mb = fs.statSync(apk).size / 1048576;
  if (mb + 1e-4 < APK_MIN_MB || mb > sizeCapMb) {
    fail('体积 ' + mb.toFixed(4) + ' MB 不在 [' + APK_MIN_MB + ', ' + sizeCapMb + ']');
  }
  const androidDir = path.join(require('../regression/lib/product-root.cjs')(path.resolve(__dirname,'..')), 'mobile', 'android');
  const propsFile = path.join(androidDir, 'signing.properties');
  if (!fs.existsSync(propsFile)) fail('缺少 signing.properties');
  const got = printCertsSha256(findBuildTools(), apk);
  const want = keystoreAliasSha256(loadProps(propsFile), androidDir);
  if (got !== want) fail('签名指纹与 keyAlias 不一致');
  const real = assertVersionTriplet(apk);
  if (wantStore) checkStoreVariant(apk);
  if (wantGeneric) checkGenericVariant(apk);
  console.log('[OK] assert-shipped-apk 包内 v' + real.versionName + ' (' + real.versionCode + ') 与 gradle/php 同源');
}

if (require.main === module) main();

module.exports = { readApkBadging, readDeclaredVersion, assertVersionTriplet };
