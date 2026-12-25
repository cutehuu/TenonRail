'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/known-red/；防：!/const rows = \[\];/；防：!/read\('scripts\/tenonrail-ota-matrix\.cjs'\)/；防：!/spawnSync\([^)]*promote-stable-release/ */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const EVIDENCE = 'regression/emu/evidence/ota-matrix-2026-10-31.json';
const BASE = 'regression/domains/ota-matrix-baseline.json';
const OTAJS = 'mobile/www/tenonrailNativeOta.js';
const JAVA = 'mobile/android/app/src/main/java/com/your-project/app/SdyBootEntry.java';
const GAPS = ['js-leg-no-contract-gate', 'zip-leg-no-http-fallthrough', 'previous-rename-catch-swallow'];
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function json(rel) { return JSON.parse(read(rel)); }
/* 产品函数原文截取（含函数头），截不到就抛——本件的读数全部走真函数体，不许用重写公式 */
function fnBody(src, name) {
  const re = new RegExp('function\\s+' + name + '\\s*\\(', 'g');
  const m = re.exec(src);
  if (!m) return '';
  const brace = src.indexOf('{', m.index);
  if (brace < 0) return '';
  let depth = 0;
  for (let i = brace; i < src.length; i += 1) {
    if (src[i] === '{') {
      depth += 1;
    } else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(m.index, i + 1);
    }
  }
  return '';
}
/* Java 侧同名截取：方法没有 function 关键字，按 static 返回型＋花括号配对取整块 */
function javaFn(src, name) {
  const start = src.search(new RegExp('static\\s+\\w+\\s+' + name + '\\s*\\('));
  if (start < 0) return '';
  const brace = src.indexOf('{', start);
  if (brace < 0) return '';
  let depth = 0;
  for (let i = brace; i < src.length; i += 1) {
    if (src[i] === '{') {
      depth += 1;
    } else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(brace, i + 1);
    }
  }
  return '';
}
function constsOf(src, names) {
  const out = [];
  names.forEach(function (n) {
    const m = new RegExp('var\\s+' + n + '\\s*=[^;]*;').exec(src);
    if (m) out.push(m[0]);
  });
  return out.join('\n');
}
/* 把产品函数搬进 vm 跑；prelude 只补环境桩，不改产品函数一个字 */
function otaRun(names, prelude, body, extra) {
  const src = read(OTAJS);
  const parts = [constsOf(src, ['OTA_ROOT', 'CURRENT_DIR', 'STAGING_DIR', 'PREVIOUS_DIR', 'FS_DIR', 'OTA_SKIP_REASON'])];
  if (prelude) parts.push(prelude);
  names.forEach(function (n) {
    const one = fnBody(src, n);
    if (!one) throw new Error('产品函数截不到：' + n);
    parts.push(one);
  });
  parts.push('out = {};');
  parts.push(body);
  const ctx = Object.assign({
    String: String,
    Number: Number,
    JSON: JSON,
    Promise: Promise,
    Array: Array,
    RegExp: RegExp,
    Math: Math,
    Error: Error,
    console: console,
  }, extra || {});
  vm.createContext(ctx);
  vm.runInContext(parts.join('\n'), ctx, { timeout: 5000 });
  return ctx.out;
}
/* 作用在真实临时目录上的假 Capacitor Filesystem；failOn＝第 N 次 rename 抛（模拟两步之间被杀） */
function fakeFs(dataRoot, failOn) {
  const abs = function (p) {
    return path.join(dataRoot, String(p).replace(/\\/g, '/'));
  };
  let renames = 0;
  return {
    mkdir: function (o) {
      fs.mkdirSync(abs(o.path), { recursive: true });
      return Promise.resolve();
    },
    rmdir: function (o) {
      fs.rmSync(abs(o.path), { recursive: true, force: true });
      return Promise.resolve();
    },
    writeFile: function (o) {
      fs.mkdirSync(path.dirname(abs(o.path)), { recursive: true });
      fs.writeFileSync(abs(o.path), o.data);
      return Promise.resolve();
    },
    stat: function (o) {
      if (!fs.existsSync(abs(o.path))) return Promise.reject(new Error('File does not exist'));
      return Promise.resolve({ type: 'file' });
    },
    rename: function (o) {
      renames += 1;
      if (renames === failOn) return Promise.reject(new Error('killed between renames'));
      const from = abs(o.from);
      const to = abs(o.to);
      if (!fs.existsSync(from)) return Promise.reject(new Error('nothing at ' + o.from));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      return Promise.resolve();
    },
  };
}
/* 场景 2 行为跑：current=旧包、staging=新包，然后按产品 promoteStaging 原文切一次 */
async function promoteCase(failOn) {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-mxm-'));
  const otaDir = path.join(dataRoot, 'tenonrail-ota');
  fs.mkdirSync(path.join(otaDir, 'current'), { recursive: true });
  fs.writeFileSync(path.join(otaDir, 'current', 'index.html'), 'OLD');
  fs.mkdirSync(path.join(otaDir, 'staging'), { recursive: true });
  fs.writeFileSync(path.join(otaDir, 'staging', 'index.html'), 'NEW');
  fs.writeFileSync(path.join(otaDir, 'staging', 'ota-manifest.json'), '{"revision":"2"}');
  const plugin = fakeFs(dataRoot, failOn);
  const out = otaRun(
    ['cap', 'fsPlugin', 'rmDir', 'ensureDir', 'promoteStaging', 'otaEntryExists'],
    '',
    'promoteStaging().catch(function (e) { out.err = String(e && e.message); }).then(function () { return otaEntryExists(); }).then(function (r) { out.ready = r; });',
    { global: { Capacitor: { Plugins: { Filesystem: plugin } } } }
  );
  await new Promise(function (r) {
    setTimeout(r, 120);
  });
  const curFile = path.join(otaDir, 'current', 'index.html');
  const res = {
    err: out.err || '',
    ready: out.ready === undefined ? null : out.ready,
    current: fs.existsSync(curFile) ? fs.readFileSync(curFile, 'utf8') : '(整单不在)',
    currentDir: fs.existsSync(path.join(otaDir, 'current')),
    stagingDir: fs.existsSync(path.join(otaDir, 'staging')),
    previousFile: fs.existsSync(path.join(otaDir, 'previous', 'index.html')) ? fs.readFileSync(path.join(otaDir, 'previous', 'index.html'), 'utf8') : '(无)',
  };
  fs.rmSync(dataRoot, { recursive: true, force: true });
  return res;
}
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const ev = json(EVIDENCE);
  const base = json(BASE);
  const src = read('scripts/tenonrail-ota-matrix.cjs');
  const promote = read('scripts/tenonrail-promote-stable.cjs');
  const retired = require('child_process').spawnSync(process.execPath,
    [path.join(baseFor(repoRoot(), 'scripts', 'promote-stable-release.cjs'), 'scripts', 'promote-stable-release.cjs')], { encoding: 'utf8', timeout: 5000 });
  const cfg = read('content/js/native/native-config.js');
  const checks = (ev && ev.checks) || [];
  const by = {};
  checks.forEach(function (c) { by[c.check] = c; });
  pass('E1 线上只读读数', by['latest-status'] && by['latest-status'].ok === true && by['stable-status'] && by['stable-status'].ok === true);
  pass('E2 zip Range 可读', by['zip-range'] && by['zip-range'].ok === true);
  pass('E3 revision 同号', by['revision-match'] && by['revision-match'].ok === true);
  pass('E4 真实红入基线', Array.isArray(base['known-red']) && base['known-red'].length >= 2 && base['known-red'].some(function (b) { return b.check === 'min-shell-pending'; }) && base['known-red'].some(function (b) { return b.check === 'stable-moved'; }));
  pass('E5 stable 只走显式站长入口，历史命令退出并提示迁移',
    /api\/release-promote\.php/.test(promote) && /loginWebSession/.test(promote)
    && promote.indexOf("'--apply'") >= 0 && src.indexOf("'--confirm'") >= 0
    && retired.status === 2 && /已停用/.test(retired.stderr));
  pass('L2 禁空跑 rows=[]', !/const rows = \[\];/.test(src));
  pass('L2 禁自读脚本', !/read\('scripts\/tenonrail-ota-matrix\.cjs'\)/.test(src));
  pass('L2 禁自动切 stable', !/spawnSync\([^)]*(?:tenonrail-promote-stable|promote-stable-release)/.test(src));
  pass('E7 产品锚仍在', cfg.indexOf('if (!r.ok)') >= 0);
  pass('E6 注册', read('regression/run.cjs').indexOf("require('./local/ota-matrix.cjs'),") >= 0);
  /* ---------- 升级/降级/中断矩阵（MATRIX-UPDOWN-INTERRUPT）：六格逐格上机器，能跑的跑真函数体 ---------- */
  const ota = read(OTAJS);
  const java = read(JAVA);
  const resolveBody = javaFn(java, 'resolve');
  const boot = require('../../scripts/boot-entry-cases.cjs');
  /* 格 1 新包升旧包：685 壳（bundledRev 降回旧号）配盘上 686 时代的热更包 */
  const down = boot.choose(1793421058, true, 1793463977, 1793463977);
  pass('M1 格1 读数：降级壳自己会选中更高时代的热更包（source=ota）⇒ 契约门是这一格唯一护栏',
    down.source === 'ota' && down.revision === 1793463977);
  pass('M2 格1 反证：同形把 otaReady 关掉（＝门拦下）必须回落 bundled 且号取 applied 实数',
    boot.choose(1793421058, false, 1793463977, 1793463977).source === 'bundled'
      && boot.choose(1793421058, false, 1793463977, 1793463977).revision === 1793463977);
  /* 格 3 契约不匹配：min_shell_code 高于本机壳 ⇒ 不切 */
  const iGate = resolveBody.indexOf('shellAllows');
  pass('M3 格3 门在选包之前：resolve 里 shellAllows 先于最后那句 return choose(，且门体真把 otaReady 关掉',
    iGate >= 0 && resolveBody.lastIndexOf('return choose(') > iGate && /otaReady = false;/.test(resolveBody));
  /* 防：!/掏空门体（只判不关）＝契约不匹配仍切/ */
  pass('M4 格3 真反锁：门体被写成空花括号（判了但不关 otaReady）即红',
    !/if\s*\(\s*otaReady\s*&&\s*!shellAllows\([\s\S]{0,160}\)\s*\)\s*\{\s*\}/.test(resolveBody));
  pass('M5 格3 契约字段本名在位：readMinShell 读的就是 min_shell_code，改名即失效',
    /obj\.opt\("min_shell_code"\)/.test(javaFn(java, 'readMinShell')));
  pass('M6 格3 现网清单带该字段：min-shell-pending 读数必须是纯壳号数字（非空非 undefined）',
    by['min-shell-pending'] && /^\d{3,4}$/.test(String(by['min-shell-pending'].detail)) && by['min-shell-pending'].ok === true);
  /* 格 2 热更中断：整单不切、不留半包 */
  /* 防：!/ota-oss.cjs:150/ —— 那条只断言"函数存在"，唯一性与位置由本件的 M7/M8/M9 承担，不许把那三条搬走 */
  const promoteHits = (ota.match(/promoteStaging\(\)/g) || []).length;
  pass('M7 格2 切包入口只有一条：定义 1 处＋调用 1 处＝2 处',
    /function promoteStaging\(/.test(ota) && promoteHits === 2);
  /* 防：!/第三处 promoteStaging()（失败分支也能切＝会留半包）/ */
  pass('M8 格2 真反锁：产品里出现第三处 promoteStaging()（＝失败链也能切包）即红',
    !/promoteStaging\(\)[\s\S]*promoteStaging\(\)[\s\S]*promoteStaging\(\)/.test(ota));
  pass('M9 格2 唯一调用点在成功链 finishOk 体内，不在 zip/dir 失败链里',
    /promoteStaging\(\)/.test(fnBody(ota, 'finishOk'))
      && !/catch\s*\([^)]*\)\s*\{[\s\S]{0,120}promoteStaging\(\)/.test(ota));
  /* 防：!/下载或解压目标直接写 current（边下边切＝半包的另一形）/ */
  pass('M19 格2 真反锁：取包目标只许落 staging，destDir 或 downloadFile 的 path 直接指向 CURRENT_DIR 即红',
    !/destDir:\s*CURRENT_DIR/.test(ota) && !/downloadFile\(\{[\s\S]{0,200}path:\s*CURRENT_DIR/.test(ota));
  const v1 = await promoteCase(0);
  pass('M10 格2 正常链行为：切完 current＝新包、previous＝旧包留底、staging 已搬空',
    v1.err === '' && v1.current === 'NEW' && v1.previousFile === 'OLD' && v1.stagingDir === false);
  const v2 = await promoteCase(2);
  pass('M11 格2 断电形行为：current 整单不在（不是半个包），入口判据 otaEntryExists=false ⇒ 下一次走 bundled，新包完整留在 staging',
    v2.currentDir === false && v2.ready === false && v2.current === '(整单不在)' && v2.stagingDir === true);
  /* 格 4/5 两条腿：镜像腿坏必须还有站点腿；对象取不到必须有可诊断读数 */
  const legs = otaRun(
    ['zipUrlList', 'downloadBases', 'mapUnzipReject', 'unzipErrText', 'isUnimplementedUnzip'],
    'function bundleBase() { return ""; }',
    [
      'out.zip = zipUrlList(REMOTE).map(function (r) { return r.via; }).join(",");',
      'out.dir = downloadBases(REMOTE).map(function (r) { return r.kind; }).join(",");',
      'out.zipOne = zipUrlList({ zip_url: "https://s/a.zip" }).map(function (r) { return r.via; }).join(",");',
      'out.r404 = mapUnzipReject(new Error("Response status code: 404"));',
      'out.rHttp = mapUnzipReject(new Error("downloadFile http error 404"));',
    ].join('\n'),
    {
      REMOTE: {
        zip_url: 'https://example.com/your-project/app/mobile/native/1.zip',
        zip_url_oss: 'https://o/1.zip?Signature=x',
        bundle_base: 'https://example.com/your-project/app/mobile/native/',
        bundle_base_oss: 'https://o/',
      },
    }
  );
  pass('M12 格5 双腿顺序：zip 链与逐文件链都以 oss 开路且后面还有一条站点腿（oss 坏⇒落站点腿）',
    legs.zip === 'oss,site' && legs.dir === 'oss,ftp');
  pass('M13 格5 只有一条腿时也只判「有腿」不误判「无腿」：单站点清单 zip 腿序＝site',
    legs.zipOne === 'site');
  pass('M14 格4 读数形状：404 文案里不含 http 时归 unzip、含 http 时归 http（两形都必须落一个已知归类，不许落空）',
    legs.r404 === 'unzip' && legs.rHttp === 'http');
  pass('M15 格4 探法：工具探的是清单自带的签名 zip_url_oss，且检查名 oss-leg-range 在位',
    /zip_url_oss/.test(src) && /check: 'oss-leg-range'/.test(src));
  pass('M16 格4 镜像腿有真实读数入证据：oss-leg-range 在 evidence 里且 20x/PK',
    by['oss-leg-range'] && by['oss-leg-range'].ok === true && /^20[06]\/PK/.test(String(by['oss-leg-range'].detail)));
  pass('M20 本件自读在（防锁面被整段搬空——与 ota-rollback 的套件自读同族）',
    /function run\(\)/.test(read('regression/local/ota-matrix.cjs')));
  /* 三条已实测缺口必须留在册上（抹掉即红），到期未撤也红——挂现读挂钟，不写死日历 */
  const gaps = (base && base['known-gap']) || [];
  pass('M17 缺口在册：三条 known-gap 一条不许少（js 腿无契约门／zip 腿 404 不换腿／previous 改名失败被吞）',
    GAPS.every(function (g) { return gaps.some(function (x) { return x.gap === g; }); }));
  pass('M18 缺口带牙齿：每条必须有 owner＋expires，且 expires 不得早于现读挂钟（过期即红）',
    gaps.every(function (x) { return !!x.owner && /^\d{4}-\d{2}-\d{2}$/.test(String(x.expires)) && Date.parse(x.expires + 'T23:59:59') >= Date.now(); }));
  /* ---------- OTA-MATRIX-GAPS：第 3 条改码（整单不切），第 1/2 条判定在册；缺口只许被修掉或被 undo_when 覆盖，不许抹账 ---------- */
  /* 防：!/}).catch(function () {});/ —— 留底那一步吞失败（本窗基线树实测 M21＋M22 双红） */
  /* 防：!/"known-gap": []/ —— 把数组掏空＝抹账（本窗实测 M17＋M23 双红） */
  const v3 = await promoteCase(1);
  pass('M21 格3 留底失败形（failOn=1＝CURRENT→PREVIOUS 那一步被拒）：整单不切——current 仍是旧包、staging 完整留着新包、错误照实抛给调用方',
    v3.err === 'killed between renames' && v3.current === 'OLD' && v3.stagingDir === true && v3.previousFile === '(无)');
  /* 防：!/\.catch\(\s*function\s*\(\s*\)\s*\{\s*\}\s*\)/ —— 吞掉留底那一步＝丢回滚腿 */
  const promoteBody = fnBody(ota, 'promoteStaging');
  pass('M22 格3 真反锁：promoteStaging 体内出现吞失败的 catch 即红；合法放行只许走「盘上没有 current」那一枝（otaEntryExists＋hasCurrent 两条字面同在）',
    !/\.catch\(\s*function\s*\(\s*\)\s*\{\s*\}\s*\)/.test(promoteBody)
      && /function promoteStaging\(/.test(promoteBody) && /otaEntryExists\(\)/.test(promoteBody)
      && /if \(!hasCurrent\) \{/.test(promoteBody));
  /* 防：!/"known-gap": []/ —— 把数组掏空＝抹账 */
  const baseText = read(BASE);
  pass('M23 格3 真反锁：baseline 的 known-gap 被掏空、三条少一条、或任一条 undo_when 短于 12 字／anchor 短于 20 字即红（缺口只能被修掉，不许被抹）',
    !/"known-gap":\s*\[\s*\]/.test(baseText)
      && GAPS.every(function (g) { return baseText.indexOf('"' + g + '"') >= 0; })
      && gaps.every(function (x) { return String(x.undo_when || '').length >= 12; })
      && gaps.every(function (x) { return String(x.anchor || '').length >= 20; }));
  pass('M24 格1 判定在册（本刀只判不改）：native 腿有 shellAllows 门、JS 腿仍只比磁盘 otaRev——两腿不对称就是缺口本体，N3 落地前不许静默改判',
    /shellAllows/.test(resolveBody) && !/min_shell/.test(ota)
      && /var useOta = otaReady && otaRev >= bundledRev;/.test(ota));
  pass('M25 格4 判定在册（本刀不动它）：zip 腿换腿条件全仓只有这一枚 reason 等 http；下一把并 OSS-MIRROR-READABLE 时必须先改这条锁，不许静默漂',
    (ota.match(/if \(reason === 'http' && i \+ 1 < urls\.length\) \{/g) || []).length === 1);
  const { compareLatest } = require('../../scripts/verify-native-app-server.cjs');
  const published = { revision: '7321', files: [{ path: 'home.html', hash: 'd'.repeat(64) }] };
  const bad = { ...published, files: [{ path: 'home.html', hash: 'e'.repeat(64) }] };
  function rejectLatest(remote, expected) {
    try { compareLatest(published, remote, expected); return false; } catch (_) { return true; }
  }
  pass('线上相同修订必须逐文件摘要相同，缺表或回执漂移必红',
    compareLatest(published, published, '7321').online === '7321'
      && rejectLatest(bad, '7321') && rejectLatest({ ...published, files: [] }, '7321')
      && rejectLatest({ ...published, revision: '7322' }, '7321'));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/ota-matrix', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
