'use strict';

/**
 * 三镜像解释性检查（阶段 6-3）：content/ → mobile/www/app/your-project/ → app/mobile/native/
 * 规则不复制：排除集直接复用现网构建器（splash-pack / mobile-native-ota-index）。
 * 用法：node scripts/tenonrail-mirror-check.cjs [--print]
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { isExtraApkSplashGif } = require('./splash-pack.cjs');
const { isOtaHeavyAsset } = require('./mobile-native-ota-index.cjs');

const ROOT = path.join(__dirname, '..');
const A = 'content';
const B = 'mobile/www/app/tenonrail';
const C = 'app/mobile/native';

const BUNDLE_EXTRAS = [
  'asset-index.json',
  'changelog.json',
  'js/tenonrail-app-config.js',
  'js/tenonrailNativeOta.js',
  'chazuo-assets/images/splash/video5.gif',
];
/* 2026-11-23 夜（实测：preflight 三镜像整步红，且失败信息原本不点名、白查半小时）：
   `js/tenonrail-list/` 是 content-export-html.cjs **生成进壳**的首包分片（js-01-boot…js-12-app-tail），
   content/ 里本就没有这个目录 ⇒ 它天然属于"壳的额外件"，不是镜像差异。 */
const BUNDLE_EXTRA_PREFIXES = ['vendor/fontawesome/', 'js/tenonrail-list/'];
const OTA_EXTRAS = ['manifest.json', 'changelog.json'];
const DIFF_ALLOW = ['index.html']; // content/index.html 由 exportContentIndexHtml 变换后写入壳，不比字节

function walk(root, dir, base) {
  const abs = path.join(root, dir);
  const out = [];
  if (!fs.existsSync(abs)) return out;
  fs.readdirSync(abs, { withFileTypes: true }).forEach(function (e) {
    const rel = base ? base + '/' + e.name : e.name;
    if (e.isDirectory()) out.push.apply(out, walk(root, path.join(dir, e.name), rel));
    else out.push(rel);
  });
  return out;
}

function sha(root, rel, dir) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, dir, rel))).digest('hex');
}

/* 2026-12-10 主人令（开屏 gif 兜底要按**被扫根**读）：`splash-pack.apkFallback()` 是从模块自身
   机器根读 catalog 的；检查快照时读到空 ⇒ 5 个「额外开屏 gif」被算进 A 集，而 page-build 明明
   跳过它们（它按快照自己的 content 读 catalog）⇒ 假红 missingAB=5 把发版挡在 preflight。
   正路：这里按 base 读 catalog，与 page-build 同源同口径；读不到才回落旧判据。 */
function splashFallbackOf(base) {
  try {
    const p = path.join(base, A, 'chazuo-assets', 'images', 'splash', 'catalog.json');
    const row = JSON.parse(fs.readFileSync(p, 'utf8'));
    return String(row.apkFallback || '').trim().toLowerCase();
  } catch (eCat) {
    return '';
  }
}
function isExtraSplashGif(base, abs) {
  const norm = String(abs || '').replace(/\\/g, '/');
  if (!/chazuo-assets\/images\/splash\/[^/]+\.gif$/i.test(norm)) return false;
  const fb = splashFallbackOf(base);
  if (!fb) return isExtraApkSplashGif(abs);
  return path.basename(norm).toLowerCase() !== fb;
}

// 冻结树用 Git 原件构建。只接受“镜像等于该提交的 blob 且现盘仅展开 CRLF”。
// 只做字符串归一化会把错误的镜像也判绿；二进制、非 UTF-8 与未入库改动均不走此路。
function sameCheckout(work, built, oid) {
  if (work.equals(built)) return true;
  if (!oid || built.includes(0) || work.includes(0)) return false;
  const text=work.toString('utf8');
  if (!Buffer.from(text).equals(work) || !Buffer.from(text.replace(/\r\n/g,'\n')).equals(built)) return false;
  const id = crypto.createHash(oid.length===64?'sha256':'sha1')
    .update('blob '+built.length+'\0').update(built).digest('hex');
  return id===oid;
}
function sourceObjects(source) {
  const out = new Map();
  const r = require('./lib/tenonrail-project-git.cjs').gitAt(source,['ls-tree','-rz','HEAD','--',A]);
  if (r.status!==0) return out;
  for (const row of r.stdout.split('\0')) {
    const hit = /^100(?:644|755) blob ([0-9a-f]+)\tcontent\/(.+)$/.exec(row);
    if (hit) out.set(hit[2],hit[1]);
  }
  return out;
}
function check(root) {
  const base = root || ROOT;
  const source = require('../regression/lib/product-root.cjs').baseFor(base,A);
  let objects;
  const aAll = walk(source, A, '');
  const a = aAll.filter(function (rel) {
    if (/\.php$/i.test(rel)) return false;
    if (/(^|\/)关闭\.png$/.test(rel)) return false;
    if (/(^|\/)dakai\.(ttf|otf)$/i.test(rel)) return false;
    return !isExtraSplashGif(source, path.join(source, A, rel));
  });
  const b = walk(base, B, '');
  const c = walk(base, C, '');
  const aSet = new Set(a), bSet = new Set(b), cSet = new Set(c);

  const out = {
    counts: { a: a.length, b: b.length, c: c.length },
    missingAB: a.filter(function (r) { return !bSet.has(r); }),
    diffAB: a.filter(function (r) {
      if (DIFF_ALLOW.indexOf(r) >= 0) return false;
      if (!bSet.has(r)) return false;
      const work=fs.readFileSync(path.join(source,A,r)),built=fs.readFileSync(path.join(base,B,r));
      if (work.equals(built)) return false;
      if (!objects) objects=sourceObjects(source);
      return !sameCheckout(work,built,objects.get(r));
    }),
    extraB: b.filter(function (r) {
      if (aSet.has(r)) return false;
      if (BUNDLE_EXTRAS.indexOf(r) >= 0) return false;
      return !BUNDLE_EXTRA_PREFIXES.some(function (p) { return r.indexOf(p) === 0; });
    }),
    missingBC: [],
    diffBC: [],
    extraC: c.filter(function (r) {
      if (bSet.has(r)) return false;
      if (OTA_EXTRAS.indexOf(r) >= 0) return false;
      return !/^\d+\.zip$/.test(r);
    }),
  };
  b.forEach(function (r) {
    if (!cSet.has(r) && !isOtaHeavyAsset({ path: r, size: 0 })) out.missingBC.push(r);
    if (cSet.has(r) && sha(base, r, B) !== sha(base, r, C)) out.diffBC.push(r);
  });
  // 拆仓后 Android 也可能从登记产品目录打包。两个首包目录必须同一版。
  out.diffBundle=[];
  if (path.relative(source,base)!=='') {
    const productB=new Set(walk(source,B,''));
    out.diffBundle=[...new Set([...b,...productB])].filter(r=>!productB.has(r) || !bSet.has(r)
      || sha(source,r,B)!==sha(base,r,B));
  }
  out.ok = a.length>0 && !out.diffBundle.length && !out.missingAB.length && !out.diffAB.length && !out.extraB.length
    && !out.missingBC.length && !out.diffBC.length && !out.extraC.length;
  return out;
}

module.exports = { check: check, sameCheckout, BUNDLE_EXTRAS: BUNDLE_EXTRAS, BUNDLE_EXTRA_PREFIXES: BUNDLE_EXTRA_PREFIXES, DIFF_ALLOW: DIFF_ALLOW };

if (require.main === module) {
  const r = check(ROOT);
  process.stdout.write('[mirror] a=' + r.counts.a + ' b=' + r.counts.b + ' c=' + r.counts.c
    + ' missingAB=' + r.missingAB.length + ' diffAB=' + r.diffAB.length + ' extraB=' + r.extraB.length
    + ' diffBundle=' + r.diffBundle.length + ' missingBC=' + r.missingBC.length + ' diffBC=' + r.diffBC.length + ' extraC=' + r.extraC.length + '\n');
  if (!r.ok) {
    [['missingAB', r.missingAB], ['diffAB', r.diffAB], ['extraB', r.extraB],
      ['diffBundle',r.diffBundle], ['missingBC', r.missingBC], ['diffBC', r.diffBC], ['extraC', r.extraC]].forEach(function (pair) {
      if (pair[1].length) process.stdout.write('  ' + pair[0] + ': ' + pair[1].slice(0, 8).join(', ') + '\n');
    });
    process.exit(1);
  }
}
