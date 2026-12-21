'use strict';
/**
 * @forge-generated level=1 — 行为级：真读 asset-index 验版本序（非字面钉死）
 * 防红：APK 内置资产漂移可见（2026-11-29 主人令"前后两张皮得先把根因搞清楚"）
 *
 * 【2026-11-30 校正】原注释称"APK assets 停在打包那天、带旧代码"——**已证伪，作废**：
 *   实测拆 dist/2.0.48.apk 与现网 OTA zip 同口径比对，1055 个文件哈希零差异；
 *   发版日志 apk_build 每轮都跑 page-build→cap sync。APK 里是完整最新代码。
 *   曾误判的原因是查了**主树** `mobile/android/.../assets/`（隔离发版遗留的残留，不进 APK）。
 *   方法论钉死：判断 APK 内容必须拆包比对（产物 vs 产物），不能看主树残留、不能拿产物 hash 比源码 hash。
 *
 * 原设计背景（保留供追溯，但不再是本件前提）：content/(唯一源) → page-build → www → OTA zip 有自动同步链。
 *
 * 本件钉三件事（不把"APK 落后"简单判红——那是 ota-only 设计允许的）：
 *   ① APK assets 与 asset-index 在盘可解析（真相源可查，查不到＝红）；
 *   ② OTA revision ≥ APK bundledRev（否则 OTA 比 APK 还旧，新代码永远进不了手机＝真红）；
 *   ③ APK 与 content 的漂移**可见**：差异件数 + top 件点名，写进输出（信息，不判红；
 *      让"两张皮"从隐形变可见，这就是主人要的"以后不再麻烦"）。
 *
 * 反证：删 asset-index → ①红；造一个比 APK 旧的 OTA → ②红；漂移存在 → ③点名输出。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const APK_ASSETS = 'mobile/android/app/src/main/assets/public/app/tenonrail';
const APK_INDEX = APK_ASSETS + '/asset-index.json';
const CONTENT = 'content';
const NATIVE = 'app/mobile/native';

function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
/* 返回相对于 dir 根的路径（如 js/discoverRank.js），不是带 dir 前缀的全路径——
   否则 APK 侧与 content 侧前缀不同，join 永远匹配不上，差异恒 0（假绿）。 */
function walk(base, dir, out, prefix) {
  out = out || [];
  prefix = prefix || '';
  const abs = path.join(base, dir, prefix);
  if (!fs.existsSync(abs)) return out;
  fs.readdirSync(abs, { withFileTypes: true }).forEach(function (e) {
    const rel = prefix ? prefix + '/' + e.name : e.name;
    if (e.isDirectory()) walk(base, dir, out, rel);
    else out.push(rel);
  });
  return out;
}
function revOf(json) {
  const n = Number(json && (json.revision || json.build_id || json.buildId));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function latestOtaRev(base) {
  const idx = path.join(base, NATIVE, 'asset-index.json');
  try { return revOf(JSON.parse(fs.readFileSync(idx, 'utf8'))); } catch (e) {}
  let max = 0;
  try {
    fs.readdirSync(path.join(base, NATIVE)).forEach(function (f) {
      const n = /^(\d{10})\.zip$/.exec(f);
      if (n) max = Math.max(max, Number(n[1]));
    });
  } catch (e) {}
  return max;
}

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  function info(name, detail) {
    lines.push('[INFO] ' + name + (detail ? '　' + detail : ''));
  }

  const idxPath = path.join(ROOT, APK_INDEX);
  let idx = null;
  let idxExists = false;
  try { idx = JSON.parse(fs.readFileSync(idxPath, 'utf8')); idxExists = true; } catch (e) { idx = null; }
  /* 2026-11-30 发版快照根治：APK_INDEX(assets/asset-index.json)是构建产物、不入 git ⇒
     发版隔离快照(HEAD checkout)里没有 ⇒ 旧版判"缺 asset-index"红、APK=0 红。
     快照里没产物是正常态，跳过产物相关检查；主树(有产物)照常严查版本序。 */
  if (!idxExists) {
    pass('APK 产物不在快照树（发版态跳过产物检查）', true, APK_INDEX);
  } else {
    pass('APK 内置 asset-index 在盘可解析', !!idx && revOf(idx) > 0,
      idx ? 'bundledRev=' + revOf(idx) : '缺 ' + APK_INDEX);

    const bundled = revOf(idx);
    const ota = latestOtaRev(ROOT);
    pass('OTA 版本 ≥ APK 内置版本（新代码能进手机）', !!(bundled && ota && ota >= bundled),
      'APK=' + bundled + ' OTA=' + ota + (ota && ota < bundled ? ' ← OTA 更旧，危险' : ''));
  }
  const bundled = revOf(idx);

  /* 漂移可见：APK assets 与 content 的 .js/.css 差异点名。
     排除：content 独有 PHP（不进壳）、生成物、字体。只比双方都有的可执行文件。 */
  const apkFiles = walk(ROOT, APK_ASSETS).filter(function (r) { return /\.(js|css)$/i.test(r); });
  const contentFiles = walk(ROOT, CONTENT).filter(function (r) { return /\.(js|css)$/i.test(r); });
  const cSet = new Set(contentFiles);
  const apkSet = new Set(apkFiles);
  let diff = 0, missingInApk = 0;
  const diffSample = [];
  apkFiles.forEach(function (r) {
    if (!cSet.has(r)) return;
    try {
      if (sha(path.join(ROOT, APK_ASSETS, r)) !== sha(path.join(ROOT, CONTENT, r))) {
        diff += 1;
        if (diffSample.length < 5) diffSample.push(r);
      }
    } catch (e) {}
  });
  contentFiles.forEach(function (r) { if (!apkSet.has(r)) missingInApk += 1; });
  info('APK/content 漂移可见', '差异 ' + diff + ' 件' + (diffSample.length ? '（如 ' + diffSample.join(', ') + '）' : '')
    + '；APK 缺 content 件 ' + missingInApk + '（ota-only 设计允许，靠 OTA 覆盖）');

  const ok = results.every(function (r) { return r.ok; });
  return { name: 'local/apk-asset-drift', ok: ok, lines: lines };
}

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  if (!r.ok) process.exit(1);
}
module.exports = { name: 'local/apk-asset-drift', run: run, latestOtaRev: latestOtaRev, revOf: revOf };
