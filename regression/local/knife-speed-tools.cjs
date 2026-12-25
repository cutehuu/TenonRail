#!/usr/bin/env node
'use strict';

/**
 * 鲁班锁 · 落刀提速刀 · 回归锁（① 壳号一处带齐 / ② 落刀前体检 / ③ 撞锁表）
 *
 * 方案：docs/鲁班锁-闸语义与待核时机规范刀实施方案.md（刀 K/L/M 三环）
 * 起因：2026-10-17 第四刀落刀实测 28.8 分钟，其中真改码只 1.8 分钟，其余是三类返工——
 *   壳号写死在两把锁里（升号后红三把）、两份清单格式闸读不到（--cut-guard 判「须有闸清单」）、
 *   回读条数与行号漂移翻面才暴露。三件都做成命令与单一判据，Cursor、Qoder、手敲共用同一份。
 *
 * L2 禁旧（每条旁写「防：」+ 事故句，§4.2-511）：
 *   防：!/match(/^(\d+)\.(\d+)(?:\.(\d+))?$/)/ —— 只认三段壳号的旧实现回到 assert 或 virus
 *     （防：第四刀把现网升到 1.5.89.1 之后，下次升号算不出下一号，`ship:apk` 直接开不起来）
 *   防：!/require('./tenonrail-listing-switch-virus.cjs')/ 出现在 tenonrail-shell-version.cjs
 *     （防：壳号判据反向依赖成环，并且又长出第二份实现，§4.2-634）
 *   防：!/同时改两处/ 回到 .cursor/rules/deploy-apk-after-changes.mdc
 *     （防：Cursor 按旧说明只改 gradle+PHP，落刀即红三把套件——2026-10-17 实测）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
let hasProduct = false;
try { hasProduct = !!require('../../scripts/lib/tenonrail-paths.cjs').projectHome(); } catch (_) { hasProduct = false; }
const shell = require('../../scripts/lib/tenonrail-shell-version.cjs');
const reg = require('../../scripts/lib/tenonrail-lock-registry.cjs');

/* 2026-11-15：完结稿归档后 docs/ 根不再有同名件，B4 读回读条数会假红。
   与 player-keep-play 同口径：readRoot 自带 docs/历史方案/ 同名回落。 */
function readRoot(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  if (fs.existsSync(abs)) return fs.readFileSync(abs, 'utf8');
  if (/^docs\/.*\.md$/i.test(rel)) {
    const hist = path.join(ROOT, 'docs', '历史方案', path.basename(rel));
    if (fs.existsSync(hist)) return fs.readFileSync(hist, 'utf8');
  }
  return '';
}

function wr(root, rel, text) {
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, 'utf8');
}

const LOCK_FILE = 'regression/local/iron-rules.cjs';
const HISTORIC = 'regression/local/nearby-version.cjs';
const HISTORIC_TEXT = '// versionCode 700\nconst fixture = \'versionName "9.9.9"\';\n';

function makeFixture(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),tag));
  wr(root,shell.GRADLE_REL,'versionCode 700\nversionName "9.9.9"\n');
  wr(root,shell.PHP_REL,"'version_name' => '9.9.9',\n'version_code' => 700,\n");
  wr(root,LOCK_FILE,[
    '// versionCode 700 remains a historical example',
    "'APK versionName is 9.9.8 and versionCode is 698',",
    '/versionCode\\s+699[\\s\\S]{0,40}versionName "9\\.9\\.8"/',
    "/'version_name'\\s*=>\\s*'9\\.9\\.8'[\\s\\S]{0,80}'version_code'\\s*=>\\s*698/",
    '',
  ].join('\r\n'));
  wr(root,HISTORIC,HISTORIC_TEXT);
  wr(root,'scripts/fixture.cjs',HISTORIC_TEXT);
  wr(root,'content/js/prod.js','// versionCode 699\n');
  return root;
}

function checkDebtTier(pass) {
  const root = makeFixture('tenonrail-shell-tier-');
  const debt = require('../../scripts/tenonrail-debt-register.cjs');
  const register = path.join(root,debt.REGISTER_REL);
  const read = () => fs.readFileSync(register,'utf8');
  const before = '{\r\n  "ceilingNow": 10,\r\n  "appliesFromShellCode": 690,\r\n  "memo": "keep"\r\n}\r\n';
  const tiers = [{tier:1,ceiling:10,appliesFromShellCode:690},{tier:2,ceiling:8,appliesFromShellCode:701}];
  const audit = values => wr(root,debt.AUDIT_REL,JSON.stringify({ceilingSchedule:values}));
  try {
    wr(root,debt.REGISTER_REL,before); audit(tiers);
    const dry = shell.bumpShell(root,{dryRun:true});
    pass('跨档预演点名登记册，同时保留原字节',dry.ok && dry.changed.some(row=>row.rel===debt.REGISTER_REL) && read()===before);
    const child = [
      "const [mod,root,rel]=process.argv.slice(1),fs=require('fs'),path=require('path'),rename=fs.renameSync;",
      "fs.renameSync=(a,b)=>{rename(a,b);if(b===path.join(root,rel))process.exit(86);};",
      "require(mod).bumpShell(root,{});",
    ].join('\n');
    const processResult = spawnSync(process.execPath,['-e',child,require.resolve('../../scripts/lib/tenonrail-shell-version.cjs'),root,debt.REGISTER_REL],{windowsHide:true,timeout:20000});
    const expected = before.replace('10','8').replace('690','701');
    pass('登记册提供纯计划，不提供脱离壳号检查点的直接写方法', typeof debt.syncFromShell === 'undefined');
    const legacy = makeFixture('tenonrail-shell-legacy-tier-');
    try {
      wr(legacy,debt.REGISTER_REL,before);
      wr(legacy,debt.AUDIT_REL,JSON.stringify({ceilingSchedule:tiers}));
      const legacyCrash = spawnSync(process.execPath,['-e',child,require.resolve('../../scripts/lib/tenonrail-shell-version.cjs'),legacy,shell.GRADLE_REL],
        {windowsHide:true,timeout:20000});
      const checkpoint = '.build/shell-version-checkpoint.json';
      const saved = JSON.parse(fs.readFileSync(path.join(legacy,checkpoint),'utf8'));
      saved.schema = 2;
      saved.plan = saved.plan.filter(row=>row.rel !== debt.REGISTER_REL);
      wr(legacy,checkpoint,JSON.stringify(saved));
      const legacyResult = shell.bumpShell(legacy,{});
      pass('旧检查点中断后仍按原版本同步登记册，保留备注和换行', legacyCrash.status === 86
        && legacyResult.ok && legacyResult.recovered && shell.gradleVersion(legacy).code === '701'
        && fs.readFileSync(path.join(legacy,debt.REGISTER_REL),'utf8') === expected
        && !fs.existsSync(path.join(legacy,checkpoint)));
    } finally { fs.rmSync(legacy,{recursive:true,force:true}); }
    pass('登记册写完后进程真实退出，档位与原 CRLF 均符合计划',processResult.status===86 && read()===expected);
    audit([tiers[0],{...tiers[1],ceiling:9}]);
    pass('恢复时审计源已改则保留现场',!shell.bumpShell(root,{}).ok && read()===expected);
    audit(tiers);
    const recovered = shell.bumpShell(root,{});
    pass('恢复同一壳号、同一档位和备注',recovered.ok && recovered.recovered && shell.gradleVersion(root).code==='701' && read()===expected);
    const next = shell.bumpShell(root,{dryRun:true});
    pass('同档下一号排除登记册',next.ok && !next.changed.some(row=>row.rel===debt.REGISTER_REL));
    wr(root,debt.REGISTER_REL,'{"ceilingNow":1,"ceilingNow":2,"appliesFromShellCode":701}');
    pass('重复档位字段在升号写盘前拒绝',!shell.bumpShell(root,{}).ok && shell.gradleVersion(root).code==='701');
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

function checkShellWrites(pass, shellModule = require.resolve('../../scripts/lib/tenonrail-shell-version.cjs')) {
  const fx = makeFixture('tenonrail-shell-'), interrupted = makeFixture('tenonrail-shell-interrupt-');
  const read = (root,rel) => fs.readFileSync(path.join(root,rel),'utf8');
  const expected = [shell.GRADLE_REL,shell.PHP_REL,LOCK_FILE].sort().join('|');
  const names = plan => plan.changed.map(row=>row.rel).sort().join('|');
  try {
    const before = shell.scanShell(fx);
    pass('A3 正式锁三个比对行的六码全部与当前壳号独立比对',before.ok && before.lags.length === 6 && before.lags.every(h=>h.rel === LOCK_FILE));
    pass('A4 产品注释只作提示，同时不把邻号夹具纳入写面',before.reportLags.some(h=>h.rel==='content/js/prod.js')
      && before.hits.filter(h=>h.mode === 'enforce').every(h=>h.rel===LOCK_FILE));
    const beforeLock = read(fx,LOCK_FILE);
    const dry = shell.bumpShell(fx,{dryRun:true});
    pass('A5 预演精确点名且保留原字节',dry.ok && names(dry)===expected && read(fx,LOCK_FILE) === beforeLock);
    const gate = require('../../scripts/assert-native-apk-version.cjs').assertNativeApkVersion(fx);
    pass('A7 初始正式锁留旧号，发版硬门拒绝',!gate.ok && gate.errors.some(e=>/tenonrail-shell-version\.cjs --apply/.test(e)));
    const applied = shell.bumpShell(fx,{});
    const after = shell.scanShell(fx), lock = read(fx,LOCK_FILE);
    pass('A6 正式三件才升级，夹具、产品注释、同锁历史行和换行保持原字节', applied.ok && names(applied)===expected
      && applied.to.code==='701' && applied.to.name==='9.9.10' && after.ok && after.lags.length===0 && after.hits.filter(h=>h.mode==='enforce').length===6
      && read(fx,HISTORIC)===HISTORIC_TEXT && read(fx,'scripts/fixture.cjs')===HISTORIC_TEXT
      && read(fx,'content/js/prod.js')==='// versionCode 699\n'
      && lock.startsWith('// versionCode 700 remains a historical example\r\n') && !/(?<!\r)\n/.test(lock));
    const child = [
      "const [mod,root]=process.argv.slice(1),fs=require('node:fs'),path=require('node:path');",
      "const producer=require(mod),rename=fs.renameSync;",
      "fs.renameSync=(from,to)=>{rename(from,to);if(to===path.join(root,producer.GRADLE_REL))process.exit(86);};",
      "producer.bumpShell(root,{});",
    ].join('\n');
    const crash = spawnSync(process.execPath,['-e',child,shellModule,interrupted],{encoding:'utf8',windowsHide:true,timeout:20000});
    const checkpoint = '.build/shell-version-checkpoint.json';
    const haveCheckpoint = fs.existsSync(path.join(interrupted,checkpoint));
    pass('壳号第一件已改后进程真实退出，保留本轮目标及未写的 PHP',crash.status===86 && haveCheckpoint
      && shell.gradleVersion(interrupted).code === '701' && read(interrupted,shell.PHP_REL).includes('=> 700'));
    if (haveCheckpoint) {
      const originalCheckpoint = read(interrupted,checkpoint);
      const altered = JSON.parse(originalCheckpoint);
      altered.plan.find(row=>row.rel === shell.PHP_REL).after += '// external payload\n';
      wr(interrupted,checkpoint,JSON.stringify(altered));
      const refused = shell.bumpShell(interrupted,{});
      pass('检查点内点名件的非版本改动被拒，PHP 和原轮目标保留', !refused.ok
        && !read(interrupted,shell.PHP_REL).includes('external payload') && fs.existsSync(path.join(interrupted,checkpoint)));
      wr(interrupted,checkpoint,originalCheckpoint);
      const expectedPhp = read(interrupted,shell.PHP_REL);
      wr(interrupted,shell.PHP_REL,expectedPhp+'// outside edit\n');
      const conflict = shell.bumpShell(interrupted,{});
      pass('恢复遇同路径外来改动保留现场和检查点', !conflict.ok && read(interrupted,shell.PHP_REL).endsWith('// outside edit\n')
        && fs.existsSync(path.join(interrupted,checkpoint)));
      wr(interrupted,shell.PHP_REL,expectedPhp);
      const done=shell.bumpShell(interrupted,{});
      pass('原入口接管死进程，只完成原版本且与正常产物逐字一致',done.ok && done.recovered && done.to.code==='701'
        && [shell.GRADLE_REL,shell.PHP_REL,LOCK_FILE,HISTORIC].every(rel=>read(fx,rel)===read(interrupted,rel))
        && !fs.existsSync(path.join(interrupted,checkpoint)));
    }
    wr(fx,LOCK_FILE,beforeLock.replace(/^'APK versionName.*\r\n/m,''));
    const refused=shell.bumpShell(fx,{});
    pass('正式锁缺少一个比对行时，写入前拒绝',!refused.ok && shell.gradleVersion(fx).code==='701');
  } finally {
    for(const root of [fx,interrupted]) fs.rmSync(root,{recursive:true,force:true});
  }
}


function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) {
      lines.push('[OK] ' + name);
    } else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  // A · ① 壳号一处带齐
  pass('A1 正锁：下一号算得出（旧二/三段行为不变 + 新四段可升 + 满 999 塌一段）',
    shell.nextShellVersionName('1.5.73') === '1.5.74' &&
      shell.nextShellVersionName('1.5') === '1.5.1' &&
      shell.nextShellVersionName('v') === '' &&
      shell.nextShellVersionName('1.5.89.1') === '1.5.89.2' &&
      shell.nextShellVersionName('1.5.89.999') === '1.5.90' &&
      shell.nextShellVersionName('1.5.999') === '1.6');
  const vfn = require('../../scripts/lib/tenonrail-listing-switch-virus.cjs').nextShellVersionName;
  const afn = require('../../scripts/assert-native-apk-version.cjs').nextShellVersionName;
  const parity = ['1.5', '1.5.73', 'v', '1.5.89.1', '1.5.89.999', '1.5.999'].every(function (x) {
    return vfn(x) === shell.nextShellVersionName(x) && afn(x) === shell.nextShellVersionName(x);
  });
  pass('A2 正锁：三个入口同一答案（判据只一份，virus 与 assert 都是转调）',
    parity && shell.nextShellVersionName('1.5.89.1') === '1.5.89.2');

  checkShellWrites(pass);
  checkDebtTier(pass);

  // B · ② 落刀前体检
  const badMd = '## 本刀产品文件清单\n\n`content/js/a.js`、`includes/b.php`\n\n## 本刀闸/规范文件清单\n\n`regression/local/x.cjs`\n';
  const goodMd = '## 本刀产品文件清单\n\n本刀产品文件清单：content/js/a.js、includes/b.php\n\n## 本刀闸/规范文件清单\n\n本刀闸/规范文件清单：regression/local/x.cjs\n';
  const zeroMd = '## 本刀产品文件清单\n\n本刀产品文件清单：无（纯闸刀）\n\n## 本刀闸/规范文件清单\n\n本刀闸/规范文件清单：scripts/x.cjs\n';
  pass('B1 正锁：反引号包路径＝闸一条读不到，体检当场报格式错（不必等翻面后被 --cut-guard 拦）',
    reg.listParseHealth(badMd).formatFails.length === 2 &&
      reg.listParseHealth(goodMd).formatFails.length === 0 &&
      reg.listParseHealth(goodMd).products.length === 2);
  pass('B2 正锁：纯闸刀写「无」是合法零产品，不得误判格式错（防假红）',
    reg.listParseHealth(zeroMd).formatFails.length === 0 &&
      reg.listParseHealth(zeroMd).products.length === 0);
  const gaps = reg.registrationGaps(ROOT, [
    'mobile/android/app/src/main/java/com/tenonrail/app/SdyVideoHost.java',
    'content/version.php',
  ]);
  pass('B3 正锁：现网真值——松散前缀命中的文件确实不进棘轮字面（第四刀缺口 ④ 由工具指出来）',
    gaps[0].literal === false && gaps[1].literal === true && gaps[1].inBaseline === true);
  /* 公开仓不携带产品方案：用清单/回读夹具验证同一判据，产品仓仍读真实方案。 */
  const planDoc = 'docs/鲁班锁-原生层静态持有清理与APK版号实施方案.md';
  const rb = reg.readbackHealth(hasProduct ? readRoot(planDoc) : [
    '## 本刀产品文件清单',
    '本刀产品文件清单：content/js/a.js、content/js/b.js、includes/a.php、includes/b.php',
    '## 执行记录',
    '- 已 Read `content/js/a.js:1`、`content/js/b.js:2`、`includes/a.php:3`、`includes/b.php:4`',
  ].join('\n'));
  pass('B4 正锁：回读条数只报不拦，且本刀方案实测够数',
    rb.enough === true && rb.cites >= rb.need && rb.need >= 4);
  const pre = require('../../scripts/tenonrail-plan-preflight.cjs').runPreflight(
    'docs/鲁班锁-闸语义与待核时机规范刀实施方案.md'
  );
  pass('B5 正锁：preflight 对已落地的纯闸刀不出假红（「无（纯闸刀）」被认成合法零产品）',
    pre.fails.every(function (f) { return !/629 清单格式/.test(f); }));

  // C · ③ 跨工具说明书与命令入口
  const mdc = readRoot('.cursor/rules/deploy-apk-after-changes.mdc');
  pass('C1 正锁：Cursor 规则改成跑命令，且旧「同时改两处」文案已禁',
    /tenonrail-shell-version\.cjs --apply/.test(mdc) && !/同时改两处/.test(mdc));
  /* 公开仓未接管产品时，用临时产品根提供 gradle/version.php，仍从真实入口验用法与现值。 */
  let knifeTmp = null, knifeEnv = process.env;
  if (!hasProduct) {
    knifeTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-knife-product-'));
    wr(knifeTmp, shell.GRADLE_REL, 'versionCode 700\nversionName "9.9.9"\n');
    wr(knifeTmp, shell.PHP_REL, "'version_name' => '9.9.9',\n'version_code' => 700,\n");
    knifeEnv = Object.assign({}, process.env, { TENONRAIL_PROJECT_HOME: knifeTmp });
  }
  let h1, h2;
  try {
    h1 = spawnSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-shell-version.cjs')], { cwd: ROOT, encoding: 'utf8', env: knifeEnv });
    h2 = spawnSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-lock-values.cjs')], { cwd: ROOT, encoding: 'utf8', env: knifeEnv });
  } finally { if (knifeTmp) fs.rmSync(knifeTmp, { recursive: true, force: true }); }
  pass('C2 正锁：两条新命令无参就打印用法与现值（说明书长在强制路径上，不必翻手册）',
    /\[用法\]/.test(String(h1.stdout || '')) && /\[现值\] versionCode/.test(String(h1.stdout || '')) &&
      /\[用法\]/.test(String(h2.stdout || '')));
  const shellSrc = readRoot('scripts/lib/tenonrail-shell-version.cjs');
  const assertSrc = readRoot('scripts/assert-native-apk-version.cjs');
  const virusSrc = readRoot('scripts/lib/tenonrail-listing-switch-virus.cjs');
  const threeSeg = /match\(\/\^\(\\d\+\)\\.\(\\d\+\)\(\?:\\.\(\\d\+\)\)\?\$\/\)/;
  pass('C3 L2 禁旧：!/只认三段壳号的实现回到 assert 或 virus/（防：升到四段号后下次升号算不出，ship:apk 开不起来）',
    !threeSeg.test(assertSrc) && !threeSeg.test(virusSrc));
  pass('C4 L2 禁旧：!/壳号判据反向 require listing-switch-virus/（防：判据两地各一份 + require 成环，§4.2-634）',
    !/require\('\.\/tenonrail-listing-switch-virus\.cjs'\)/.test(shellSrc));

  pass('C5 正锁：壳号判据五个函数只此一份导出（别处再实现就是第二判据，§4.2-634）',
    ['gradleVersion', 'scanShell', 'bumpShell', 'lagErrors', 'nextShellVersionName'].every(function (k) {
      return typeof shell[k] === 'function';
    }) && typeof reg.listParseHealth === 'function' && typeof reg.readbackHealth === 'function' &&
      typeof reg.registrationGaps === 'function' && typeof reg.shellHealth === 'function');
  const regSrc = readRoot('scripts/lib/tenonrail-lock-registry.cjs');
  const preSrc = readRoot('scripts/tenonrail-plan-preflight.cjs');
  pass('C6 L2 禁旧：!/if \\(hasProdHead && !products\\.length\\) formatFails\\.push/（防：不看「无（纯闸刀）」就把纯闸刀判成格式错，自写闸咬自己）',
    !/if \(hasProdHead && !products\.length\) formatFails\.push/.test(regSrc));
  pass('C7 L2 禁旧：!/preflight 与 lock-values 各写一份登记判据/ 与 !/在写作期把回读条数写成必过项/（防：两份实现各自漂移，以及逼出 §4.2-624 禁止的自证「已 Read」字面）',
    !/function registrationGaps/.test(preSrc) && !/fails\.push\([^)]*625/.test(preSrc));

  /* ===== D×7：稿面一次跑齐自查聚合器（DRAFT-SELF-CHECK）——只测闸绿不测写对 ===== */
  const scSrc = readRoot('scripts/tenonrail-draft-selfcheck.cjs');
  const sc = require('../../scripts/tenonrail-draft-selfcheck.cjs');
  pass('D1 十五面齐：draft、gate、preflight、apply、anchor、sections、census、placeholder、dupsection、landing、orderalign、claimcover、intentmap、anchored、handwrite 逐名在册，少一面即红',
    sc.FACES.join('、') === 'draft、gate、preflight、apply、anchor、sections、census、placeholder、dupsection、landing、orderalign、claimcover、intentmap、anchored、handwrite');
  /* 2026-11-19 · 分刀覆盖：11-18 付费方案七条拍板只落一刀、§分刀 空，照样过闸还落了刀。
     这三条就是拦它的：缺覆盖要点名、写了「本刀不落」要豁免、老稿不追溯。 */
  const ccBase = ['文档版本：2026-11-19a', '## 已拍板', '| # | 决定 |', '|---|---|',
    '| 1 | a |', '| 2 | b |', '| 3 | c |', '## 分刀', '', '## 落刀正文', ''].join('\n');
  pass('D12 拍板 3 条但落刀零步 → 点名缺第 1、2、3 条且指出分刀是空的', (function () {
    const g = sc.claimCoverGaps(ccBase);
    return g.gaps.length === 1 && /第 1、2、3 条/.test(g.gaps[0].item) && /分刀 是空的/.test(g.gaps[0].item);
  })());
  pass('D13 写了「本刀不落：第 N 条」即豁免', sc.claimCoverGaps(ccBase + '\n本刀不落：第 1、2、3 条，本轮不做').gaps.length === 0);
  pass('D14 老稿不追溯（2026-11-18 不报，且 note 明说）', (function () {
    const old = ccBase.replace('2026-11-19a', '2026-11-18b');
    const g = sc.claimCoverGaps(old);
    return g.gaps.length === 0 && /老稿不追溯/.test(g.note);
  })());
  pass('D2 边界句必须随件在：只测闸绿不测写对（防：把它当验收＝把返工改名成假绿；!/验收通过/ 也不许出现在件里）',
    sc.BANNER.indexOf('只测闸绿不测写对') >= 0 && /只测闸绿不测写对/.test(scSrc) && !/验收通过/.test(scSrc));
  pass('D3 L2 禁旧：!/整体通过/（防：一句无明细的绿顶掉逐格明细——缺节/缺锚必须报格名与行号）',
    !/整体通过/.test(scSrc));
  pass('D4 L2 禁旧：!/env: process.env/ 原样递下去（防：缓存假绿——进化缓存会"文件未变"退 0 且一条不打，本窗 03:4x 实测；件必须显式带 TENONRAIL_EVOLVE_RERUN）',
    /TENONRAIL_EVOLVE_RERUN = '1'/.test(scSrc) && !/env:\s*process\.env\b/.test(scSrc));
  const fxPh = sc.scanPlaceholders(['前言一行', '@@TODO_BLOCK@@', '题面逐字：「@@X@@ 或 fact 锚」', '散文里出现 @@X@@ 不算槽位', '@@ONE@@']);
  pass('D5 占位夹具带行号：独立成行的两枚（第 2 行、第 5 行）都点名；题面逐字里与散文里出现的形名一枚不报（宁可漏报叙述，不逼写窗删逐字题面）',
    fxPh.length === 2 && fxPh[0].n === 2 && fxPh[1].n === 5 && sc.slotOnly('  @@T@@  ', '@@T@@') === true && sc.slotOnly('槽位 @@T@@ 在后', '@@T@@') === false);
  const FENCE9 = '\u0060\u0060\u0060';
  pass('D6 只扫围栏外：块内那枚成对行锚交给 anchor 面（防：同一件事两把尺各判一次，§4.2-634）',
    sc.scanPlaceholders([FENCE9 + 'diff', '@@ -1 +1 @@', '-旧', '+新', FENCE9]).length === 0);
  const fxCensus = sc.censusPairs([{ text: '[999 这一枚是手改的申报原文] 实测里没有它', n: 7 }], ['[116 实现审计] 真红一枚'], true);
  pass('D7 census 点名：实测红未申报＝红且逐条给原文（两向都不许静默），申报没实测只 WARN 且带稿内行号 7',
    fxCensus.gaps.length === 1 && fxCensus.gaps[0].item.indexOf('实测红未申报') === 0
      && fxCensus.warns.length === 1 && fxCensus.warns[0].item.indexOf('申报红无实测') === 0 && fxCensus.warns[0].n === 7);
  /* 2026-11-16y 整机检测：这条原先断「零实测零申报 + 缺节 ⇒ 报缺节」，与实现相反——
     2026-11-16v 起 `censusPairs` 对「两本账都空」不报缺节（骨架稿本来就没有红清单，报了等于
     每份新骨架都自带一条必红）。实现是对的，断言停在旧期望，于是整套件长期红；长期红的套件
     等于没有套件。改成双向锁：两本账都空 ⇒ 不报；任一非空 ⇒ 必须报缺节并带枚数。 */
  pass('D7c 缺节两向锁：两本账都空不报缺节，任一非空必报（防「骨架稿自带必红」与「真红被静默」）',
    sc.censusPairs([], [], false).gaps.length === 0
      && sc.censusPairs([], ['[116 实现审计] 真红一枚'], false).gaps.some(function (x) { return x.item.indexOf('缺节：') === 0; })
      && sc.censusPairs([{ text: '[999 申报原文]', n: 3 }], [], false).gaps.some(function (x) { return x.item.indexOf('缺节：') === 0; }));
  pass('D7b L2 禁旧：!/申报红无实测.*gaps.push/（防：把"落刀才自消/落刀态新增"那两形合法申报判成红，逼写窗删申报＝掩蔽；申报侧只准 WARN 且必须逐条给行号）',
    !/gaps\.push\(\{ item: '申报红无实测/.test(scSrc));

  lines.push('');
  lines.push('[knife-speed-tools] 断言 28 条：A×7（① 壳号一处带齐）、B×5（② 落刀前体检）、C×7（③ 说明书、入口与判据单一来源）、D×9（④ 稿面一次跑齐的自查聚合器）');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'knife-speed-tools', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
