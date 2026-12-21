const { baseFor } = require('../lib/product-root.cjs');
/**
 * 热更生效证据与刷新提示 预写闸（方案 docs/鲁班锁-热更生效证据与刷新提示实施方案.md）
 * 用法：node regression/local/ota-loaded-evidence.cjs
 * 相位以件内 `const phase` 常量为唯一真相（现为 after：刀已落，断言核「修法落地」；
 * 写稿期那套 before 判据已随翻面换成反向核法，见各条「反向」断言）。
 *
 * 活路标改 content/js/native/native-ota.js 动作 if (!live)
 * 活路标改 content/js/native/native-ota.js 动作 if (!boot)
 * 活路标改 content/js/native/native-ota.js 动作 hasPendingOtaReload
 * 活路标改 content/js/native/native-ota.js 动作 reloadAppliedOta
 * 活路标改 content/js/native/native-ota.js 动作 stageOtaHotReload
 * 活路标改 content/js/tenonrailShellOtaStay.js 动作 var need
 * 活路标改 content/js/tenonrailProfileUpdate.js 动作 showReload
 * 活路标改 content/js/tenonrailCrashLog.js 动作 bootMiss
 * 活路标改 content/js/tenonrailAppBuildInfo.js 动作 adoptPageBootRevision
 * 活路标改 docs/鲁班锁-实施方案标准规范.md 动作 19h
 * 活路标改 docs/plan-exec/生命周期账.jsonl 动作 readLedger
 *
 * 防：!/if \(!live\) \{/
 * 防：!/if \(!boot\) \{/
 * 防：!/rememberPageBootRevision/
 * 防：!/target > boot/
 * 防：!/if \(!global\.SdyNativeConfig\.isNative\(\) \|\| !hasPendingOtaReload\(\)\) return;/
 * 防：!/锁件在 after 态返回空数组当"没缺列"/
 * 防：!/锁件把三镜像摘要写死成字面串/
 *
 * 反锁（与方案 §禁止项清单／§逻辑链／§自测回归 逐字节同形）：
 *   "!/if \\(!live\\) \\{/"
 *   "!/if \\(!boot\\) \\{/"
 *   "!/if \\(!global\\.SdyNativeConfig\\.isNative\\(\\) \\|\\| !hasPendingOtaReload\\(\\)\\) return;/"
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
/* 独立复验和套件运行都从正式历史方案位置回读同一份档。 */
require('../../scripts/lib/tenonrail-docs-read.cjs').installFsFallback();
const ROOT = path.resolve(__dirname, '../..');
const PLAN_REL = 'docs/鲁班锁-热更生效证据与刷新提示实施方案.md';
const LIFE_REL = 'scripts/tenonrail-probe-lifecycle.cjs';
const LEDGER_REL = 'docs/plan-exec/生命周期账.jsonl';
const OTA_REL = 'content/js/native/native-ota.js';
const STAY_REL = 'content/js/tenonrailShellOtaStay.js';
const DOT_REL = 'content/js/tenonrailProfileUpdate.js';
const LOG_REL = 'content/js/tenonrailCrashLog.js';
const BUILD_REL = 'content/js/tenonrailAppBuildInfo.js';
const APP_REL = 'content/js/tenonrailNativeApp.js';
const SPEC_REL = 'docs/鲁班锁-实施方案标准规范.md';

const phase = 'after';

/* 改前的字节按**钉死的开刀父**取，不读工作树也不读 HEAD：工作树已被本刀改过，HEAD 在开刀笔之后又变成改后身，
   两者当「改前现场」都必然假绿（⑦⑧ 同族第四次）。取到就印数、取不到只报不拦（§4.2-673 的流同口径）。 */
const PRE_REF = '1c4e9e66';
function headBlob(ref, rel) {
  const {productGitRoot} = require('../lib/product-root.cjs');
  const {gitAt} = require('../../scripts/lib/tenonrail-project-git.cjs');
  const result = gitAt(productGitRoot(ROOT), ['show', ref + ':' + rel]);
  return result.status === 0 ? result.stdout : '';
}

/* 六件产品 JS 的三镜像（相对 ROOT 的完整路径，落刀轮按此核字节一致） */
const TWINS = [
  ['content/js/tenonrailCrashLog.js', 'app/mobile/native/js/tenonrailCrashLog.js', 'mobile/www/app/your-project/js/tenonrailCrashLog.js'],
  ['content/js/native/native-ota.js', 'app/mobile/native/js/native/native-ota.js', 'mobile/www/app/your-project/js/native/native-ota.js'],
  ['content/js/tenonrailShellOtaStay.js', 'app/mobile/native/js/tenonrailShellOtaStay.js', 'mobile/www/app/your-project/js/tenonrailShellOtaStay.js'],
  ['content/js/tenonrailProfileUpdate.js', 'app/mobile/native/js/tenonrailProfileUpdate.js', 'mobile/www/app/your-project/js/tenonrailProfileUpdate.js'],
  ['content/js/tenonrailAppBuildInfo.js', 'app/mobile/native/js/tenonrailAppBuildInfo.js', 'mobile/www/app/your-project/js/tenonrailAppBuildInfo.js'],
  ['content/js/tenonrailNativeApp.js', 'app/mobile/native/js/tenonrailNativeApp.js', 'mobile/www/app/your-project/js/tenonrailNativeApp.js'],
];

/* §4.2-127：逻辑链「必改」列的每个标识符都必须在本套件里点名（域套件正锁） */
const ACTS = ['tenonrail_ota_revision_v1', 'rememberPageBootRevision', 'adoptPageBootRevision', 'hasPendingOtaReload', 'ensureNeedReloadPack', 'applyOtaDiskStay', 'persistNeedReload', 'stageOtaHotReload', 'reloadAppliedOta', 'showReload', 'showOta'];

const FORBIDS = [
  "!/if \\(!live\\) \\{/",
  "!/if \\(!boot\\) \\{/",
  "!/if \\(!global\\.SdyNativeConfig\\.isNative\\(\\) \\|\\| !hasPendingOtaReload\\(\\)\\) return;/",
  "!/var pend = applied > 0 && want > applied;/",
];

/* 反锁字面在码里对应的实际形状（before 态必须真存在＝缺陷现场；after 态必须从被改函数体里消失） */
const FORBID_SHAPES = [
  { lit: FORBIDS[0], file: OTA_REL, fn: 'rememberPageBootRevision', re: /if \(!live\) \{/ },
  { lit: FORBIDS[1], file: OTA_REL, fn: 'hasPendingOtaReload', re: /if \(!boot\) \{/ },
  { lit: FORBIDS[2], file: OTA_REL, fn: 'reloadAppliedOta', re: /if \(!global\.SdyNativeConfig\.isNative\(\) \|\| !hasPendingOtaReload\(\)\) return;/ },
  { lit: FORBIDS[3], file: OTA_REL, fn: 'hasPendingOtaReload', re: /var pend = applied > 0 && want > applied;/ },
];

function read(rel) {
  return fs.readFileSync(path.join(baseFor(ROOT, rel.split('/').join(path.sep)), rel.split('/').join(path.sep)), 'utf8');
}
function exists(rel) {
  return fs.existsSync(path.join(baseFor(ROOT, rel.split('/').join(path.sep)), rel.split('/').join(path.sep)));
}
function count(text, re) {
  const m = String(text).match(new RegExp(re.source, 'g'));
  return m ? m.length : 0;
}
/* 只取被改函数体（从签名到下一个同级 function 或文件尾），避免全文扫误伤同名局部变量 */
function fnBody(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) return '';
  const rest = src.slice(at + 10);
  const nxt = rest.search(/\r?\n\s{0,4}function\s+\w+\s*\(/);
  return nxt > 0 ? rest.slice(0, nxt) : rest.slice(0, 4000);
}
/* §4.2-496 真 L2：按名字整段截取产品函数体（顶层 function 恰好一处；字符串/注释里的花括号不计深度） */
function extractFn(src, name) {
  const declRe = new RegExp('function\\s+' + name + '\\s*\\(', 'g');
  const all = String(src || '').match(declRe) || [];
  if (all.length !== 1) return '';
  const m = new RegExp('function\\s+' + name + '\\s*\\(').exec(src);
  if (!m) return '';
  const brace = src.indexOf('{', m.index);
  if (brace < 0) return '';
  let depth = 0;
  let mode = 'code';
  for (let i = brace; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && n === '/') { mode = 'sline'; i++; continue; }
      if (c === '/' && n === '*') { mode = 'mline'; i++; continue; }
      if (c === "'") { mode = 'squote'; continue; }
      if (c === '"') { mode = 'dquote'; continue; }
      if (c === '`') { mode = 'template'; continue; }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return src.slice(m.index, i + 1);
      }
    } else if (mode === 'sline' && (c === '\n' || c === '\r')) mode = 'code';
    else if (mode === 'mline' && c === '*' && n === '/') { mode = 'code'; i++; }
    else if (mode === 'squote' && c === '\\') i++;
    else if (mode === 'squote' && c === "'") mode = 'code';
    else if (mode === 'dquote' && c === '\\') i++;
    else if (mode === 'dquote' && c === '"') mode = 'code';
    else if (mode === 'template' && c === '\\') i++;
    else if (mode === 'template' && c === '`') mode = 'code';
  }
  return '';
}
function sha(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(baseFor(ROOT, rel.split('/').join(path.sep)), rel.split('/').join(path.sep)))).digest('hex');
}
/* 盖章只按 ≥ 判（§4.2-664 第四次命中：等值锁会被每一把抬章的刀撞红） */
function stampAtLeast(specText, day, letter) {
  const m = String(specText).match(/规范规则至：(\d{4}-\d{2}-\d{2})([a-z])。/);
  if (!m) return false;
  if (m[1] > day) return true;
  if (m[1] < day) return false;
  return m[2] >= letter;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const plan = exists(PLAN_REL) ? read(PLAN_REL) : '';
  const own = read('regression/local/ota-loaded-evidence.cjs');
  const ota = read(OTA_REL);
  const stay = read(STAY_REL);
  const dot = read(DOT_REL);
  const log = read(LOG_REL);
  const build = read(BUILD_REL);
  const app = read(APP_REL);
  const spec = read(SPEC_REL);

  // ---- 契约：判据面与文件面（任何时候真读，不写死结论）----
  pass('契约：方案在盘、产品清单 6 个入库路径（两份镜像树 gitignore、不入索引）、闸清单点名 11 件',
    /热更生效证据与刷新提示/.test(plan)
      && (plan.match(/本刀产品文件清单：([^\n]+)/) || [, ''])[1].split('、').length === 6
      && (plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1].split('、').length === 11);
  pass('契约：六件产品 JS 三镜像逐字节一致（sha 现算，不写死摘要串）',
    TWINS.every(function (t) {
      const a = sha(t[0]);
      return t.slice(1).every(function (x) { return exists(x) && sha(x) === a; });
    })
      && !/===\s*'[0-9a-f]{12}'/.test(own));
  pass('契约：pending 判据只有一个出口（红点、自动重载、静默 return 三处都转调它）',
    count(ota, /hasPendingOtaReload\(\)/g) + count(dot, /hasPendingOtaReload\(\)/g) >= 4
      && /typeof native\.hasPendingOtaReload === 'function'/.test(dot));
  pass('契约：账件路径与四列名转调 ⑤ 那份（不另立第二份账）',
    /LEDGER_REL/.test(own) && read(LIFE_REL).indexOf("'" + LEDGER_REL + "'") >= 0
      && own.indexOf('stampAtLeast') >= 0);
  pass('契约：域登记现成（六件都已在 path-map 里，本刀不新建域）',
    ['native-ota', 'tenonrailCrashLog', 'tenonrailShellOtaStay', 'tenonrailProfileUpdate', 'tenonrailAppBuildInfo', 'tenonrailNativeApp']
      .every(function (k) { return read('regression/domains/path-map.json').indexOf(k) >= 0; }));
  pass('契约：本刀不碰引擎与 bundle 缓存键法（只读取证）',
    !/app\/mobile\/native\/js\/tenonrailNativeOta\.js/.test((plan.match(/本刀产品文件清单：([^\n]+)/) || [, ''])[1])
      && !/serve-bundle/.test((plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1]));

  // ---- 反锁：任何时候都不许出现这些走法 ----
  pass('正锁：逻辑链必改的 11 个标识符都在本套件 ACTS 里逐一点名（§4.2-127）',
    ACTS.every(function (a) { return own.indexOf(a) >= 0; }));
  pass('反锁字面三处同形（逻辑链／实现细节／自测回归／本套件）逐条核',
    FORBIDS.every(function (t) { return plan.indexOf(t) >= 0 && own.indexOf(t) >= 0; }));
  pass('反锁：锁件不得把未知读成健康（after 态禁止对 boot 缺席静默返回空）',
    !/if \(!boot\) \{[\s\S]{0,120}return false;[\s\S]{0,40}\}\s*if \(want <= boot\)/.test(fnBody(ota, 'hasPendingOtaReload'))
      || phase === 'before');
  pass('反锁：三镜像摘要不许写死进锁件',
    !/sha256[\s\S]{0,80}'[0-9a-f]{12,}'/.test(own));
  pass('反锁：提示条不许另造第二个 banner 元素',
    !/createElement\('div'\)[\s\S]{0,400}id = 'tenonrail-ota-refresh-banner-2'/.test(ota));
  pass('反锁：本刀不自动整页刷新（§已拍板 5）',
    !/location\.reload\(\)/.test(fnBody(ota, 'stageOtaHotReload')));
  pass('反锁：本刀不写 run.cjs 注册面（他窗在途）',
    !/regression\/run\.cjs/.test((plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1]));

  const preOta = headBlob(PRE_REF, OTA_REL);
  const preStay = headBlob(PRE_REF, STAY_REL);
  const preDot = headBlob(PRE_REF, DOT_REL);
  const preLog = headBlob(PRE_REF, LOG_REL);
  const preBuild = headBlob(PRE_REF, BUILD_REL);
  const preApp = headBlob(PRE_REF, APP_REL);
  const preSpec = headBlob(PRE_REF, SPEC_REL);
  if (phase === 'before') {
    // ---- 缺陷现场：写稿当轮必须真在码里（改一条就红，防止"已修完"的假账）----
    pass('目标：boot 取不到时不记不报（rememberPageBootRevision 的 `if (!live) {` 还在）',
      /if \(!live\) \{/.test(fnBody(preOta, 'rememberPageBootRevision')));
    pass('目标：pending 把未知读成不需要（hasPendingOtaReload 的 `if (!boot) {` → return false 还在）',
      /if \(!boot\) \{\r?\n\s*\/\/[^\n]*\r?\n\s*return false;/.test(fnBody(preOta, 'hasPendingOtaReload')));
    pass('目标：reloadAppliedOta 开头整行静默 return（点了检查更新无回执）',
      /if \(!global\.SdyNativeConfig\.isNative\(\) \|\| !hasPendingOtaReload\(\)\) return;/.test(fnBody(preOta, 'reloadAppliedOta')));
    pass('目标：stay 自算 need，与 pending 同一组数两套结论',
      /var need = !!\(target > boot\);/.test(stay));
    pass('目标：红点必要条件含"boot 已知"（取不到号该亮的不亮）',
      /var showReload = !!\(bootNow/.test(dot) && /boot > 0 && remote > boot/.test(dot));
    pass('目标：banner 现仅用于失败文案，无"落盘待刷新"提示',
      /getElementById\('tenonrail-ota-refresh-banner'\)/.test(fnBody(preOta, 'showOtaErrorBanner'))
        && !/refresh-banner/.test(fnBody(preOta, 'stageOtaHotReload')));
    pass('目标：上报载荷里没有"在跑的号"（组装处只读存储 applied 号）',
      /getItem\('tenonrail_ota_revision_v1'\)/.test(log) && !/bootMiss/.test(log));
    pass('目标：补记口挂在个人中心显示路径且要求入口是 ota',
      /adoptPageBootRevision/.test(preBuild) && /src === 'ota'/.test(fnBody(preBuild, 'refreshBuildInfoUi') || build));
    pass('目标：rememberPageBootRevision 全仓只有一次调用（一次性）',
      count(preApp, /rememberPageBootRevision\(\)/g) === 1);
    pass('目标：盖章未抬离 19g 且 §4.2-676 未入库（＝本刀未落刀的刻度）',
      /规范规则至：2026-10-19g。/.test(preSpec) && !/\| 676 \|/.test(preSpec));
  } else {
    // ---- 转正锁：落刀轮必须真做到的事 ----
    pass('目标：boot 取不到必留痕（不记不报那一形已换成"记一行再返回"）',
      !/if \(!live\) \{/.test(fnBody(ota, 'rememberPageBootRevision'))
        && /ota\.boot-rev-unknown/.test(ota));
    pass('目标：未知不再读成不需要（applied 与袋内号比，两条分支都记 ota.pending-unknown）',
      !/if \(!boot\) \{/.test(fnBody(ota, 'hasPendingOtaReload'))
        && /ota\.pending-unknown/.test(ota)
        && /appliedOtaRevision\(\)/.test(fnBody(ota, 'hasPendingOtaReload'))
        && /tenonrail_ota_revision_v1/.test(fnBody(ota, 'appliedOtaRevision')));
    pass('目标：静默 return 前先记（blocked-unknown-boot 在 reloadAppliedOta 里）',
      !/if \(!global\.SdyNativeConfig\.isNative\(\) \|\| !hasPendingOtaReload\(\)\) return;/.test(fnBody(ota, 'reloadAppliedOta'))
        && /blocked-unknown-boot/.test(ota));
    pass('目标：stay 不再自算 need，改转调同一判据',
      !/var need = !!\(target > boot\);/.test(stay) && /pendingAfterApply/.test(stay));
    pass('目标：红点必要条件不再要求 boot 已知',
      !/var showReload = !!\(bootNow/.test(dot));
    pass('目标：落盘即出提示条（stageOtaHotReload 里有显示与点击两条）',
      /showOtaPendingReloadBanner\(readNeedReload\(\)\)/.test(fnBody(ota, 'stageOtaHotReload'))
        && /function showOtaPendingReloadBanner/.test(ota)
        && /addEventListener\('click'/.test(ota) && /banner-tap/.test(ota));
    /* 2026-11-17 修正：原断言要求 `/__TENONRAIL_PAGE_BOOT_REV__/` 出现在**崩溃日志本件**里。
       那条链早已拆成三件——native-ota 把全局号 register 进 `native.pageBootRev`，
       崩溃日志的 pageBootRevision() 再从那个 part 读。断言停在旧落位，于是报了一条假红：
       产品三处都在，只是不再挤在同一个文件里。改成核整条数据链的四段，任一段断掉仍红。 */
    pass('目标：上报带在跑号（boot 与 bootMiss 两键进公共 extra，且值来自真在跑号）',
      /extra\.boot = bootNow;/.test(log)
        && /extra\.bootMiss = bootNow \? 0 : 1;/.test(log)
        && /var bootNow = pageBootRevision\(\);/.test(log)
        && /crashPart\('native\.pageBootRev'\)/.test(log)
        && (ota.match(/global\.TenonRailCrashLog\.register\('native\.pageBootRev', global\.__TENONRAIL_PAGE_BOOT_REV__\)/g) || []).length >= 2);
    pass('目标：补记口放宽（能取到 active 就记，检查完成那一轮也调）',
      /var own = src === 'ota' \|\| !revNum\(info\.bundledRev\) \? active : info\.bundledRev;/.test(build)
        && /rememberPageBootRevision\(\)/.test(fnBody(ota, 'checkOtaHotUpdate'))
        && /hydrateOtaRevisionFromMeta\(\);[\s\S]{0,80}rememberPageBootRevision\(\);/.test(app));
    // ---- 刀 G：主人 2026-10-20 拍的硬条件（有更新必出红点与刷新按钮，点一下就用新文件）——产品函数体进 vm 跑真返回值 ----
    const PEND_FNS = ['revNum', 'readNeedReload', 'persistNeedReload', 'isOtaFileUrl', 'inferOtaEntryUrl',
      'clearNeedIfCaughtUp', 'appliedOtaRevision', 'ensureNeedReloadPack', 'otaReloadStuck', 'hasPendingOtaReload'];
    const pendSrc = PEND_FNS.map(function (n) {
      const body = extractFn(ota, n);
      if (!body) throw new Error('extractFn 截取不到产品函数：' + n);
      return body;
    }).join('\n');
    const PACK200 = { entryUrl: '/tenonrail-ota/current/index.html', revision: '200' };
    function pendCase(o, srcOverride) {
      const notes = [];
      let pack = o.pack;
      const ctx = {
        global: {
          __TENONRAIL_PAGE_BOOT_REV__: o.boot == null ? '' : String(o.boot),
          __TENONRAIL_OTA_REVISION__: o.disk == null ? '' : String(o.disk),
          localStorage: { getItem: function (k) { return k === 'tenonrail_ota_revision_v1' ? String(o.applied) : null; } },
          sessionStorage: {
            getItem(k) {
              if (k === 'tenonrail_ota_need_reload_v1') return pack ? JSON.stringify(pack) : null;
              return k === 'sdy_ota_reload_try_v1' && o.attempt ? JSON.stringify(o.attempt) : null;
            },
            setItem(k, value) { if (k === 'tenonrail_ota_need_reload_v1') pack = JSON.parse(value); },
            removeItem(k) { if (k === 'tenonrail_ota_need_reload_v1') pack = null; },
          },
          location: { href: 'https://localhost/app/your-project/index.html' },
          TenonRailCrashLog: { accept: function (probe, extra) { notes.push(String(extra && extra.reason)); } },
        },
        appliedThisSession: o.appliedThisSession === true,
        pendingUnknownNoted: false,
        noteCrash: function (probe, extra) { notes.push(String(extra && extra.reason)); },
      };
      try {
        const v = vm.runInNewContext((srcOverride || pendSrc) + '\n;hasPendingOtaReload();', ctx, { timeout: 3000 });
        return { v, notes, pack };
      } catch (eRun) {
        return { err: eRun.message, notes: notes };
      }
    }
    const g1 = pendCase({ appliedThisSession: true, applied: 200, pack: PACK200 });
    const g2 = pendCase({ appliedThisSession: true, applied: 200, pack: null });
    const g3 = pendCase({ appliedThisSession: false, applied: 200, pack: PACK200 });
    const g4 = pendCase({ appliedThisSession: false, applied: 100, pack: PACK200 });
    const g5 = pendCase({ appliedThisSession: false, boot: 200, applied: 200, pack: PACK200 });
    const g6 = pendCase({ appliedThisSession: false, boot: 100, applied: 100, pack: PACK200 });
    pass('刀 G 目标：刚落盘而这页取不到在跑号 ⇒ 必须判「待刷新」并记 applied-this-session（不许被号相等吃掉）',
      g1.v === true && /applied-this-session/.test(g1.notes.join(',')));
    pass('刀 G 目标：没落盘过、应用号已等袋内号 ⇒ 判否并留一行 unknown-caught-up（未知也不凭空亮）',
      g3.v === false && /unknown-caught-up/.test(g3.notes.join(',')));
    pass('刀 G 目标：没落盘过、应用号落后袋内号 ⇒ 判是并留 unknown-pending',
      g4.v === true && /unknown-pending/.test(g4.notes.join(',')));
    pass('刀 G 目标：在跑号已知时仍按在跑号收敛（相等判否并清袋，落后判是）',
      g5.v === false && g5.pack === null && g6.v === true && g6.pack?.revision === '200');
    const stuck = pendCase({ boot: 100, applied: 200, pack: PACK200, attempt: { boot: 100, rev: 200 } });
    pass('刀 G 反证：同号同壳已尝试仍留在旧页，复用实际停刷口并记录原因',
      stuck.v === false && stuck.notes.includes('same-shell-same-rev'));
    pass('刀 G 目标：没有待刷新袋（刚落盘也没落袋）⇒ 判否，不提示也不重载',
      g2.v === false);
    pass('反向：把 pend 退回「只比应用号」那一形，刚落盘那条必须翻成 false（证明上面正锁不是恒真）', (function () {
      const oldSrc = pendSrc.replace(
        'var pend = appliedThisSession ? want > 0 : (applied > 0 && want > applied);',
        'var pend = applied > 0 && want > applied;');
      if (oldSrc === pendSrc) return false;
      const back = pendCase({ appliedThisSession: true, applied: 200, pack: PACK200 }, oldSrc);
      return back.v === false;
    })());
    lines.push('[EVID] 本刀不扩组：`docs/plan-exec/生命周期账.jsonl` 的第 9 行要连带改 `scripts/tenonrail-probe-lifecycle.cjs` 的 GATE_READS'
      + '与 ⑤ 锁件里那条"行数＝组数"的契约（8→9），那是改榜口径的另一把刀（§缺口派生单 第 4 行）。');
    pass('目标：§4.2-676 在盘且盖章已抬离 19g',
      /\| 676 \|/.test(spec) && !/规范规则至：2026-10-19g。/.test(spec));
    lines.push('[EVID] 改前现场（按钉死的开刀父 ' + PRE_REF + ' 取字节，只报不拦）：'
      + '旧 `if (!boot) {` ' + count(preOta, /if \(!boot\) \{/g) + ' 处、'
      + '旧 stay 自算 need ' + count(preStay, /var need = !!\(target > boot\);/g) + ' 处、'
      + '旧红点必要条件 ' + count(preDot, /var showReload = !!\(bootNow/g) + ' 处、'
      + '改前载荷有无 bootMiss ' + (preLog.indexOf('bootMiss') >= 0 ? '有' : '无') + '。');
    pass('反向：删掉提示条显示那一行，「落盘即出提示条」那条正锁必须判红（证明它不是恒真）', (function () {
      const stage = fnBody(ota, 'stageOtaHotReload');
      const showRe = /showOtaPendingReloadBanner\(readNeedReload\(\)\)/;
      if (!showRe.test(stage)) return false;
      return !showRe.test(stage.replace('showOtaPendingReloadBanner(readNeedReload());', ''));
    })());
  }

  return { ok, lines };
}

if (require.main === module) {
  const result = run();
  result.lines.forEach(line => process.stdout.write(line + '\n'));
  if (!result.ok) process.exitCode = 1;
  else process.stdout.write('ota-loaded-evidence suite OK（phase=' + phase + '；六件三镜像 sha 现算一致）\n');
}
module.exports = { name: 'local/ota-loaded-evidence', run };
