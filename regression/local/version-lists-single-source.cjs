'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const OPENED = true;
const openedLock = require('../../scripts/lib/tenonrail-opened-lock.cjs').openedLock;
/* 版本与清单单一来源收尾 · 现网负锁两态（未开刀认旧句，开刀只把 OPENED 改成 true）
   L2 译闸：bumpShellVersion bumpShell gradleVersion rewriteLockFile parseIronVersion
   versionsAligned ALL_LISTS listCount listNames missingList memberMissing
   doubleOwner unregisteredUsed noSecondBump noHardcodedCount 本轮不自动加条
   活路标改 scripts/ship-listing-mode.cjs function bumpShellVersion() { 删掉整段改转调唯一入口
   活路标改 scripts/ship-listing-mode.cjs [ironPath, specPath].forEach(function (file) { 删除本地写盘枝
   活路标改 scripts/ship-listing-mode.cjs text = replaceAll(text, oldName, name); 删除全文扫改形态
   活路标改 regression/local/iron-rules.cjs 'PHP version_name is 1.5.91 and version_code is 661', 文案去掉具体号
   活路标改 regression/local/bundle-deps.cjs ALL_LISTS.length === 12 改成读 manifest 实数
   活路标改 regression/local/web-js-bundle.cjs listCount === 12); 改成读 manifest 实数
   活路标改 content/version-lists/manifest.php return [ 作为唯一张数读数源
   活路标改 scripts/lib/tenonrail-listing-switch-virus.cjs versionsAligned 取号源仍指 iron-rules
   保持 scripts/lib/tenonrail-shell-version.cjs function gradleVersion(root) { 判据本体一字不改
   保持 regression/local/knife-speed-tools.cjs shell.bumpShell(fx, { dryRun: true }); 邻居断言保持绿
   逻辑链必改 process.argv.slice(2)
   防：同一职留两份实现
   防：切频道只带两件锁件
   防：锁件文案留着历史号骗读的人
   防：把同一个计数在两把闸各写一份
   防：清单成员漏登记只能等线上缺件报错
   防：在校验器里改写清单顺序
   !/第二份实现
   !/判据行一起改
   !/把顺序当错误
   !/放宽 REPORT_ONLY
   !/function bumpShellVersion(
   !/[ironPath, specPath].forEach
   !/ALL_LISTS.length === 12
   !/listCount === 12
   !/version_name is 1.5.91 and version_code is 661
*/
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function absent(needle) {
  return function (s) { return s.indexOf(needle) < 0; };
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const originalPlan = path.join(baseFor(repoRoot(), 'docs/鲁班锁-版本与清单单一来源收尾实施方案.md'), 'docs/鲁班锁-版本与清单单一来源收尾实施方案.md');
  const planPath = fs.existsSync(originalPlan) ? originalPlan : require('../../scripts/lib/tenonrail-docs-read.cjs').histTwin(originalPlan);
  const plan = fs.existsSync(planPath) ? fs.readFileSync(planPath,'utf8') : '';
  const listing = read('scripts/ship-listing-mode.cjs');
  const lib = read('scripts/lib/tenonrail-shell-version.cjs');
  const iron = read('regression/local/iron-rules.cjs');
  const bdeps = read('regression/local/bundle-deps.cjs');
  const wjb = read('regression/local/web-js-bundle.cjs');
  const manifest = read('content/version-lists/manifest.php');
  const virus = read('scripts/lib/tenonrail-listing-switch-virus.cjs');
  const tool = read('regression/local/knife-speed-tools.cjs');
  const listsLib = read('scripts/lib/tenonrail-version-lists.cjs');
  const checker = read('scripts/tenonrail-version-lists.cjs');

  pass('方案在', /版本与清单单一来源收尾/.test(plan));
  pass('方案写了本轮不自动加条', /本轮不自动加条/.test(plan));
  pass('方案写了目标句 noSecondBump', /noSecondBump/.test(plan));
  pass('方案写了目标句 noHardcodedCount', /noHardcodedCount/.test(plan));
  pass('方案写了目标句 listNames', /listNames/.test(plan));
  pass('方案写了四类校验名', /missingList/.test(plan) && /memberMissing/.test(plan) && /doubleOwner/.test(plan) && /unregisteredUsed/.test(plan));

  pass('第二份 bump 实现仍在（现网负锁）', openedLock(
    OPENED, listing, /function bumpShellVersion\(\) \{/, absent('function bumpShellVersion(')
  ));
  pass('本地只带两件锁件仍在（现网负锁）', openedLock(
    OPENED, listing, /\[ironPath, specPath\]\.forEach\(function \(file\) \{/, absent('[ironPath, specPath].forEach')
  ));
  pass('全文扫改号仍在（现网负锁）', openedLock(
    OPENED, listing, /text = replaceAll\(text, oldName, name\);/, absent('text = replaceAll(text, oldName, name);')
  ));
  pass('锁件文案仍带历史号（现网负锁）', openedLock(
    OPENED, iron, /version_name is 1\.5\.91 and version_code is 661/, absent("'PHP version_name is 1.5.91 and version_code is 661',")
  ));
  const shellNow = require('../../scripts/lib/tenonrail-shell-version.cjs').gradleVersion(repoRoot()) || {};
  pass('判据行仍锁当前号 ' + (shellNow.code || ''), !!shellNow.code && new RegExp('version_code.*' + shellNow.code).test(iron));
  pass('张数写死在闸一仍在（现网负锁）', openedLock(
    OPENED, bdeps, /ALL_LISTS\.length === 12/, absent('ALL_LISTS.length === 12')
  ));
  pass('张数写死在闸二仍在（现网负锁）', openedLock(
    OPENED, wjb, /listCount === 12/, absent('listCount === 12')
  ));
  pass('闸一已转调现读', openedLock(
    OPENED, bdeps, /const ALL_LISTS = \[/, /listNames\(/
  ));
  pass('闸二已转调现读', openedLock(
    OPENED, wjb, /if \(\/\^js-\\d\\d-/, /listNames\(/
  ));
  pass('名单仍是张数唯一读数源', openedLock(
    OPENED, manifest, /return \[/, /return \[/
  ));
  pass('校验器已建（现网缺件为负锁）', openedLock(
    OPENED, checker, /^$/, /missingList/
  ));
  pass('四类校验齐备', openedLock(
    OPENED, listsLib, /^$/, function (s) {
      return s.indexOf('memberMissing') >= 0 && s.indexOf('doubleOwner') >= 0 && s.indexOf('unregisteredUsed') >= 0;
    }
  ));
  pass('现读 lib 已建', openedLock(
    OPENED, listsLib, /^$/, /function listNames\(/
  ));
  pass('取号源仍指 iron-rules', /iron-rules/.test(virus) || /parseIronVersion/.test(virus));

  // 落刀后的现网真句：逐条用串比，字面写错即红（改前形态已由上面负锁挡）
  pass('频道入口改用唯一入口并改名', listing.indexOf('function bumpShellNumber() {') >= 0);
  pass('频道入口转调实参为 ROOT 空袋', listing.indexOf('sv.bumpShell(ROOT, {})') >= 0);
  const registry=require('../../scripts/lib/tenonrail-version-lists.cjs');
  const listsRoot=require('../lib/product-root.cjs').productRoot(repoRoot());
  const originalLists=registry.listNames(listsRoot);
  const projectedLists=registry.listNames(listsRoot,{[registry.MANIFEST_REL]:{
    dirty:true,text:"<?php return ['js-82-probe.php','js-81-orders.php','js-82-probe.php'];"}});
  pass('名单读出只此一处', (stripJs(listsLib).match(/^\s*function\s+listNames\s*\(/gm)||[]).length===1 &&
    originalLists.length>0 && projectedLists.join(',')==='js-82-probe,js-81-orders' &&
    originalLists.join(',')===registry.listNames(listsRoot).join(',') && originalLists.join(',')!==projectedLists.join(','));
  pass('锁件文案不再带历史号', iron.indexOf("'PHP version_name and version_code must equal the shell number',") >= 0);

  pass('保持：lib 判据本体未动', /function gradleVersion\(root\) \{/.test(lib));
  pass('保持：邻居 A5 dry-run 断言在', /dryRun\s*:\s*true/.test(tool));
  pass('保持：产品树仍只报不改', /const REPORT_ONLY_DIRS = \['content', 'api', 'mobile', 'docs'\];/.test(lib));
  pass('禁止：校验器不得改写清单文件本身', !/writeFileSync\([\s\S]{0,120}version-lists/.test(checker));
  pass('禁止：lib 不得改写清单文件本身', !/writeFileSync/.test(listsLib));
  pass('唯一入口只一处：lib 内不得再长第二个 bumpShellVersion', !/function\s+bumpShellVersion\s*\(/.test(lib));
  pass('产品面只报不改：lib 的 REPORT_ONLY 未被清空', !/const REPORT_ONLY_DIRS = \[\];/.test(lib));
  pass('禁止：产品文件不出现在本刀清单', !/^本刀产品文件清单：(?!无)/m.test(plan) || /本刀产品文件清单：无（纯闸刀）/.test(plan));
  const selfSrc = read('regression/local/version-lists-single-source.cjs');
  pass('自身判据现读壳号，不写死数字',
    /gradleVersion\(repoRoot\(\)\)/.test(selfSrc)
      && !/判据行仍锁当前号 \d{3}/.test(selfSrc));
  function stripJs(src) {
    return String(src || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  }
  function namesAssigned(src, prefixes) {
    var out = {};
    prefixes.forEach(function (p) {
      var re = new RegExp('(?:^|[^\\w$.])' + p + '\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*=(?!=)', 'g');
      var m;
      while ((m = re.exec(src))) out[m[1]] = 1;
    });
    return out;
  }
  function onlyMissing(assignMap, gateMap) {
    return Object.keys(gateMap).filter(function (n) { return !assignMap[n]; }).sort();
  }
  var jsFiles = require('../../scripts/lib/tenonrail-version-js-files.cjs').collectJsFiles(repoRoot());
  var assigned = {};
  var gated = {};
  var host = { document: 1, requestAnimationFrame: 1, MutationObserver: 1 };
  var gateRe = /typeof\s+([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)(?:\s*\.\s*[A-Za-z_$][\w$]*)?\s*!==\s*['"]function['"]/g;
  var invokeRe = /\(function\s*\(\s*([A-Za-z_$][\w$]*)\s*\)\s*\{[\s\S]*\}\)\(\s*(?:window|global|typeof\s+window\s*!==\s*['"]undefined['"]\s*\?\s*window\s*:\s*this)\s*\)\s*;?\s*$/;
  jsFiles.forEach(function (rel) {
    var src = stripJs(read('content/' + rel));
    var prefixes = ['global', 'window'];
    var im = invokeRe.exec(src);
    if (im && prefixes.indexOf(im[1]) < 0) prefixes.push(im[1]);
    var got = namesAssigned(src, prefixes);
    Object.keys(got).forEach(function (n) { assigned[n] = rel; });
    var roots = { global: 1, window: 1 };
    if (im) roots[im[1]] = 1;
    var m;
    while ((m = gateRe.exec(src))) {
      if (roots[m[1]] && !host[m[2]]) gated[m[2]] = rel;
    }
    gateRe.lastIndex = 0;
    var loadRe = /loadScriptFromCandidates\(\s*'([^']+\.js)'\s*\)/g;
    var lm;
    while ((lm = loadRe.exec(src))) {
      var shellNames = namesAssigned(stripJs(read('mobile/www/' + lm[1])), ['global', 'window']);
      Object.keys(shellNames).forEach(function (n) { assigned[n] = 'mobile/www/' + lm[1]; });
    }
  });
  var liveMissing = onlyMissing(assigned, gated);
  pass('首包门与赋值差集为空', liveMissing.length === 0);
  pass('夹具：清单丢掉仍被门点名的赋值就红', onlyMissing({}, { SdyMomentsList: 1 }).length !== 0);
  pass('夹具：赋值名改掉就红', onlyMissing({ SdyMomentsListRenamed: 1 }, { SdyMomentsList: 1 }).length !== 0);
  pass('防：不得把差集改成大于等于', !/liveMissing\.length\s*>=/.test(selfSrc));
  pass('防：不得把动态引擎名写进跳过数组', !/skipNames\s*=\s*\[/.test(selfSrc));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/version-lists-single-source', run };
if (require.main === module) {
  run().then(function (r) { process.exit(r.ok ? 0 : 1); });
}
