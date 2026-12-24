#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 机器影响面闸（2026-11-28 主人令：所有"该跑哪些"由套件机一处管，不许各机自己全套跑）
 *
 * 一个入口回答三个问题：
 *   scope.files()              改了哪些（活动树含暂存及未跟踪件，冻结树比较指定提交）
 *   scope.selfChecks(files)    该跑哪几把机器自检（按改件→零件映射，不再十几个全跑）
 *   scope.planExecution()      该跑哪些套件（分轨、影响面、有效历史报告）
 *
 * 判据：只收窄"跑哪些"，绝不减少"该覆盖的判据"——域兜底/always 恒跑仍在 suite-select 里。
 * 改机器件时按零件归属选自检；改产品件时按 reads/domains 选套件；两者互不越界。
 */
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');

/** 零件归属：机器件路径 → 它自带的自检零件（哪个改了就跑哪个）。
 *  注意：写稿机 lib.selfCheck() 里的 6 把零件自检也走这张表，由写稿机按 scope 结果挑着跑。 */
const PART_SELFCHECK = [
  { test: /tenonrail-draft-fill-heart\.cjs$/, self: 'tenonrail-draft-fill-heart.cjs', why: '填槽器' },
  { test: /tenonrail-draft-analyze\.cjs$/, self: 'tenonrail-draft-analyze.cjs', why: '分析器' },
  { test: /tenonrail-draft-order\.cjs$/, self: 'tenonrail-draft-order.cjs', why: '施工顺序图' },
  { test: /tenonrail-draft-order-hint\.cjs$/, self: 'tenonrail-draft-order-hint.cjs', why: 'orderHint' },
  { test: /tenonrail-draft-freeze-state\.cjs$/, self: 'tenonrail-draft-freeze-state.cjs', why: '冻结凭据' },
  { test: /tenonrail-draft-zone\.cjs$/, self: 'tenonrail-draft-zone.cjs', why: '特区骨架' },
  { test: /tenonrail-root-fix\.cjs$/, self: 'tenonrail-root-fix.cjs', why: '根修推导' },
  { test: /tenonrail-rootcause-to-claims\.cjs$/, self: 'tenonrail-rootcause-to-claims.cjs', why: '根因转换' },
  { test: /tenonrail-assert-forge\.cjs$/, self: 'tenonrail-assert-forge.cjs', why: '判据锻造' },
  { test: /tenonrail-heart-drift-fix\.cjs$/, self: 'tenonrail-heart-drift-fix.cjs', why: '心脏翻向' },
  { test: /tenonrail-suite-machine\.cjs$/, self: 'tenonrail-suite-machine.cjs', why: '套件机' },
  { test: /tenonrail-ci-clean-smoke\.cjs$/, self: 'tenonrail-ci-clean-smoke.cjs', why: '增量体检' },
];

/** 改件 → 自检零件集。changed 是相对路径数组。 */
function selfChecks(changed) {
  const files = (changed || []).map(function (f) { return String(f).split(String.fromCharCode(92)).join('/'); });
  const picked = [];
  /* 2026-12-03 主人令：白名单(12)只作特殊覆盖，主力是自动发现(218件)——新增零件不再漏。 */
  activeSelfCheckPool().forEach(function (p) {
    if (files.some(function (f) { return p.test.test(f); }) && picked.indexOf(p.self) < 0) picked.push(p.self);
  });
  return picked;
}

let DISCOVERED_POOL = null;
/** 白名单 ∪ 自动发现；同名以白名单为准（它的 why 更具体）。 */
function activeSelfCheckPool() {
  if (DISCOVERED_POOL) return DISCOVERED_POOL;
  let found = [];
  try { found = require('./tenonrail-selfcheck-discover.cjs').discover(); } catch (eFound) { /* 发现器不可用退回白名单 */ }
  const bySelf = {};
  found.forEach(function (p) { bySelf[p.self] = p; });
  PART_SELFCHECK.forEach(function (p) { bySelf[p.self] = p; });
  DISCOVERED_POOL = Object.keys(bySelf).map(function (k) { return bySelf[k]; });
  return DISCOVERED_POOL;
}

function git(root, args) {
  return spawnSync('git', ['-C', root].concat(args), { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

/** 活动树与冻结树是两种输入，比较冻结树时不把主树的工作文件算进来。 */
function files(base = 'HEAD~1', opts = {}) {
  const root = opts.root || ROOT;
  const pinned = git(root, ['rev-parse', '--verify', '--end-of-options', base + '^{commit}']);
  let from = pinned.status === 0 ? String(pinned.stdout || '').trim() : '';
  if (!from && base === 'HEAD~1') {
    // 新项目的首提交以空树作比较。浅克隆的原始提交仍有父行，缺祖先时继续拒绝。
    const head = git(root, ['cat-file', '-p', 'HEAD']);
    const headers = String(head.stdout || '').split('\n\n', 1)[0];
    if (head.status === 0 && /^tree [a-f0-9]+$/m.test(headers) && !/^parent /m.test(headers)) {
      const empty = git(root, ['hash-object', '-t', 'tree', '--stdin']);
      if (empty.status === 0) from = String(empty.stdout || '').trim();
    }
  }
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(from)) throw new Error('取不到改件基线：' + base);
  const groups = [['diff', '--no-renames', '--name-only', '-z', from]];
  if (opts.head) groups[0].push(opts.head);
  groups[0].push('--');
  if (!opts.head) {
    groups.push(['diff', '--cached', '--no-renames', '--name-only', '-z', from, '--']);
    groups.push(['ls-files', '--others', '--exclude-standard', '-z']);
  }
  const names = new Set();
  groups.forEach(args => {
    const result = git(root, args);
    if (result.status !== 0) throw new Error('读取改件失败：' + String(result.stderr || result.error || '').trim());
    String(result.stdout || '').split('\0').forEach(name => {
      if (name) names.add(name.replace(/\\/g, '/'));
    });
  });
  return Array.from(names).sort();
}

function comparable(root, base, head) {
  if (!/^[0-9a-f]{7,64}$/.test(String(base)) || !/^[0-9a-f]{7,64}$/.test(String(head))) return false;
  return git(root, ['merge-base', '--is-ancestor', base, head]).status === 0;
}

const LOGIN_LOCAL = ['login-api-shape', 'login-client-shape'];
const LOGIN_REMOTE = ['login-accounts', 'login-native'];

function scopeForScenario(scene, local, remote) {
  if (scene === 'remote') {
    return { suites: remote, reason: '显式远端烟测，执行在册远端场景' };
  }
  if (scene !== 'login') throw new Error('未登记套件场景：' + scene);
  function need(list, names) {
    return names.map(name => {
      const found = list.find(suite => key(suite.name) === name);
      if (!found) throw new Error('登录场景缺套件：' + name);
      return found;
    });
  }
  return { suites: need(local, LOGIN_LOCAL).concat(need(remote, LOGIN_REMOTE)),
    reason: '登录专项，执行在册接口、客户端和两个远端登录判据' };
}

/* 套件选择只在这里产生。跑器传入实际在册对象，发版和体检传入本轮候选。 */
// contract-registry 用 execFileSync 调依赖图，父进程的 fs 记录只含域登记。
// 对照 tenonrail-dep-graph 的 walk/loadClassicScripts，使用本轮改件，也能命中新建和已删除文件。
function contractInputs(files) {
  return files.map(f => f.replace(/\\/g,'/').replace(/^\.\//,'')).filter(f =>
    ['scripts/tenonrail-dep-graph.cjs','regression/lib/product-root.cjs','scripts/lib/tenonrail-paths.cjs',
      'scripts/lib/tenonrail-project-config.cjs','scripts/lib/tenonrail-machine-scope.cjs',
      'regression/domains/builtin-globals.json','regression/domains/path-map.json'].includes(f)
    || /^regression\/domains\/[^/]+\/contracts\.json$/.test(f)
    || /^content\/version-lists\/js-[^/]*\.php$/.test(f)
    || (/^content\/.+\.js$/i.test(f) && !/\/(?:vendor|three|node_modules)\//.test(f) && !/\.min\.js$/i.test(f)));
}

function contractSuite(name) {
  return /^(?:local\/)?contract-registry(?:\.cjs)?$/.test(name);
}

// 保留原选择与孤儿兜底。产品被某块认领时仍要校验跨域边，不能把全图输入算成该块覆盖。
function selectImpact(registry, changed, map) {
  const { selectShipSuitesWithReport } = require('../../regression/lib/suite-select.cjs');
  const picked = selectShipSuitesWithReport(registry, changed, map);
  const check = registry.find(s=>contractSuite(s.name));
  if (!check) return picked;
  const inputs = contractInputs(changed);
  if (inputs.length) {
    picked.report.contractInputs = inputs;
    if (!picked.suites.includes(check)) {
      picked.suites.push(check);
      picked.report.selected = picked.suites.length;
      picked.report.readHits += 1;
    }
  }
  return picked;
}

// 只收窄自动触发的产品用例。点名诊断、全量审计与冻结发版沿用各自的完整清单。
// 这些锁直接读取同一应用的包、页面和原生实现。锁名按完整路径比对，不能遮住同名通用检查。
const applicationLocks = new Set([
  'locks/crash-log-version','locks/app-shell-debt','locks/native-custom-plugins','locks/ota-hotupdate-debt',
  'locks/player-native-debt','locks/player-web-debt','locks/splash-boot-debt'
]);
function applicableSuites(items, skipped, selectName, resolve) {
  const policies = require('../tenonrail-red-verify.cjs');
  const owned = policies.productInputs;
  let active;
  return items.filter(item => {
    const name = selectName(item);
    // crash-log-version 以裸名注册并写入读集，入口仍属于 locks。
    const appLock = applicationLocks.has(name) || name === 'crash-log-version';
    if (!appLock && (!/^(?:local\/)?[\w.-]+$/.test(name) || !owned.includes(key(name)))) return true;
    if (!active) active = (resolve || policies.applicableProductInputs)();
    if (appLock ? owned.every(n=>active.has(n)) : active.has(key(name))) return true;
    skipped.push({ name, why: '不适用：当前未接管对应产品或未登记该项验收' });
    return false;
  });
}

function planExecution(registry, changed, opts = {}, resolveProductInputs) {
  const root = opts.root || ROOT;
  const rail = opts.rail || 'all';
  if (!['all', 'ship', 'machine', 'hygiene'].includes(rail)) throw new Error('未知套件分轨：' + rail);
  const known = Array.isArray(changed);
  const filesChanged = known ? Array.from(new Set(changed.map(file => String(file).replace(/\\/g, '/')).filter(Boolean))) : [];
  const skipped = [];
  let candidates = registry;
  if (rail !== 'all') {
    const railLib = require('../tenonrail-ship-rail.cjs');
    const book = JSON.parse(fs.readFileSync(path.join(root, railLib.OUT_REL), 'utf8'));
    candidates = registry.filter(suite => {
      const shot = railLib.classify([suite.name], book);
      if (shot[rail].length) return true;
      skipped.push({ name: suite.name, why: '当前场景只验 ' + rail + ' 轨' });
      return false;
    });
  }
  if (opts.receipt) return planClean(candidates, opts, skipped);
  const full = opts.full === true || !known;
  const { loadPathMap } = require('./tenonrail-qa-path-map.cjs');
  const picked = full ? { suites: candidates, report: { total: candidates.length, selected: candidates.length } }
    : filesChanged.length ? selectImpact(candidates, filesChanged, loadPathMap(root))
      : { suites: candidates.filter(s => s.always === true || (!(s.reads || []).length && !(s.domains || []).length)),
          report: { total: candidates.length } };
  if (!full) {
    picked.suites = applicableSuites(picked.suites, skipped, suite=>suite.name, resolveProductInputs);
    picked.report.selected = picked.suites.length;
  }
  const reason = opts.full ? '明确指定场景或显式全量' : !known ? '缺范围证据，使用场景基线'
    : '影响面 ' + filesChanged.length + ' 件，选 ' + picked.suites.length + '/' + candidates.length + ' 把';
  return { suites: picked.suites, names: picked.suites.map(s => s.name),
    changed: filesChanged, rail, skipped, report: picked.report, reason, mode: full ? 'full' : 'scope' };
}

function key(name) {
  return String(name || '').split('/').pop().replace(/\.cjs$/, '');
}

// Broad scanners drop recorded read lists in favor of a count. Recover their
// explicit machine inputs from the suite itself, without executing suite code.
// This only adds writer checks. It never narrows a release schedule.
function broadMachineReads(source) {
  const files=new Set();
  const read=/\b(?:read(?:Rel|Src|Text|FileSync)?|load|require|join|resolve)\(\s*(?:[\w$.]+\s*,\s*)?(['"])(?:\.\.\/\.\.\/)?(scripts\/[\w./-]+\.(?:cjs|mjs|js|json))\1/g;
  for (const match of source.matchAll(read)) if (!match[2].split('/').includes('..')) files.add(match[2]);
  return [...files];
}

function writerLabels(labels,files) {
  if (!files.some(file=>file.startsWith('scripts/'))) return labels;
  const result={...labels};
  for (const [name,label] of Object.entries(labels)) {
    if (!label?.wide && !label?.reads_broad) continue;
    if (!/^(?:local\/)?[\w.-]+$/.test(name)) continue;
    const file=path.join(ROOT,'regression','local',key(name)+'.cjs');
    if (!fs.existsSync(file)) continue;
    const reads=broadMachineReads(fs.readFileSync(file,'utf8'));
    if (reads.length) result[name]={...label,reads:[...(label.reads || []),...reads]};
  }
  return result;
}

// seam-tree-declaration ⑫ 用 git grep 搜索脚本，新增命中不在上一轮的固定读集中。
// 只读本次改件，取不到原文时保守点名。是否真的直连提交仍由原套件判定。
function commitScanInput(file) {
  if (!file.startsWith('scripts/')) return false;
  const abs = path.join(ROOT,file);
  if (file.split('/').includes('..')) return true;
  try {
    if (!fs.lstatSync(abs).isFile() || path.relative(path.join(fs.realpathSync(ROOT),file),fs.realpathSync(abs))) return true;
    return fs.readFileSync(abs,'utf8').includes("'commit'");
  } catch { return true; }
}

/* 产出点修判据只验直接读这件的本地套件。发版验收仍走完整的域与收口策略。 */
function directReadSuites(changed, labels, skipped = [], resolveProductInputs, selections) {
  const normalize = value => String(value).replace(/\\/g, '/').replace(/^\.\//, '');
  const filesChanged = changed.map(normalize);
  const { applySuiteLabels } = require('../../regression/lib/suite-labels.cjs');
  const local = [...new Set(Object.keys(labels).filter(name => /^(?:local\/)?[\w.-]+$/.test(name)).map(key))];
  const registry = applySuiteLabels(local.map(name => ({ name: 'local/' + name })), writerLabels(labels,filesChanged));
  // Child-process reads are not visible to the ordinary read recorder.
  // Use the same list as the signer. Do not select this costly test for all scripts.
  const signed=registry.find(suite=>key(suite.name)==='tenonrail-package');
  // 安装清单也含公开数据。是否选中仍按本次变更逐件交集判断。
  if (signed) {
    signed.reads=[...(signed.reads || []),...require('../tenonrail-package.cjs').sourceFiles];
  }
  // 入选原因从做决定的同一次交集取得。只保留触发本次选择的路径，不展开整张依赖表。
  const contracts=contractInputs(filesChanged);
  const names = registry.filter(suite => {
    const name=key(suite.name);
    const matches=[];
    const match=(reason,file,dependency=file)=>matches.push({reason,file,dependency});
    if(contractSuite(suite.name))for(const file of contracts)match('contract',file);
    if(name==='seam-tree-declaration')for(const file of filesChanged.filter(commitScanInput))match('commit-scan',file);
    for(const read of new Set((suite.reads || []).map(normalize))) {
      for(const file of filesChanged)if(file===read || (read.endsWith('/') && file.startsWith(read))) {
        match(suite===signed && require('../tenonrail-package.cjs').sourceFiles.includes(read)
          ? 'package' : 'reads',file,read);
      }
    }
    if(matches.length)selections?.set(name,matches);
    return matches.length>0;
  }).map(suite=>key(suite.name));
  return applicableSuites(runnableReaders(names,skipped), skipped, name=>name, resolveProductInputs);
}

// 有些旧标签只记录了数据模块自身的读取。仍核对它的全部使用者，不给数据模块索要运行回执。
function runnableReaders(names, skipped) {
  const localOnly = require('../../regression/ci-subset.json').localOnly;
  const data = new Set(localOnly.filter(r=>r.reason==='manual:no-run').map(r=>r.file));
  const result = new Set();
  for (const name of names) {
    if (data.has('regression/local/'+name+'.cjs') &&
        !fs.readFileSync(path.join(ROOT,'regression/run.cjs'),'utf8').includes('./local/'+name+'.cjs')) {
      skipped.push({name,why:'登记为数据模块，由读取它的套件验收'});
      continue;
    }
    // 停增套件已迁出最后一条断言。冻结检查验证旧件和接替它的 locks 目录。
    if (name==='crash-log-accept') {
      const freeze=require('../../regression/local/crash-log-accept-freeze.cjs');
      const body=fs.readFileSync(path.join(ROOT,'regression/local/crash-log-accept.cjs'),'utf8');
      if(freeze.MAX_CHECK===0 && freeze.countCheck(body)===0 && !/^[ \t]*(?:checkNot|pass|assert)\s*\(/m.test(body)) {
        result.add('crash-log-accept-freeze');
        continue;
      }
    }
    result.add(name);
  }
  return [...result];
}

function decideClean(opt = {}) {
  if (opt.forceFull) return { mode: 'full', why: 'force' };
  if (!opt.havePrev) return { mode: 'full', why: 'no-prev' };
  if (!(opt.redo || []).length) return { mode: 'noop', why: 'covered' };
  return { mode: 'incr', why: 'redo', redo: opt.redo };
}

function fromGit(root, ref, file) {
  const result = git(root, ['show', ref + ':' + file]);
  return result.status === 0 ? String(result.stdout || '').replace(/\r\n/g, '\n') : null;
}

function fileChangedOutsideSection(root, base, head, file, omit) {
  const before = fromGit(root, base, file);
  const after = fromGit(root, head, file);
  return before === null || after === null || omit(before) !== omit(after);
}

function withoutLocalRegistration(source) {
  return source.replace(/(const MODES = \{\n  local: \[)([\s\S]*?)(^  \],$)/m, function (_match, head, body, tail) {
    const registration = /^[ \t]*(?:Object\.assign\()?require\(['"]\.\/local\/[\w.-]+\.cjs['"]\).*?,[ \t]*$/;
    return head + body.split('\n').filter(line => !registration.test(line)).join('\n') + tail;
  });
}

function suiteLabel(labels, name) {
  const { applySuiteLabels } = require('../../regression/lib/suite-labels.cjs');
  const source = { name };
  const [effective] = applySuiteLabels([source], labels);
  return effective === source ? null : effective;
}

function staleByReads(root, reportHead, names, prevKeys, head, changed, gitRoot = root, productChanges = []) {
  if (reportHead && reportHead === head && !productChanges.length) return [];
  const { loadPathMap, domainsFor } = require('./tenonrail-qa-path-map.cjs');
  const { loadSuiteLabels } = require('../../regression/lib/suite-labels.cjs');
  const labels = loadSuiteLabels(root);
  const map = loadPathMap(root);
  if (!Array.isArray(changed)) {
    if (!comparable(root, reportHead, head)) return names.filter(name => prevKeys[key(name)]);
    changed = files(reportHead, { root, head });
  }
  const affectsExecution = changed.some(file => {
    if (file === 'regression/run.cjs') {
      return fileChangedOutsideSection(gitRoot, reportHead, head, file, withoutLocalRegistration);
    }
    if (file === 'regression/lib/suite-runner.cjs') {
      return fileChangedOutsideSection(gitRoot, reportHead, head, file,
        source => source.replace(/function onlyKey\([\s\S]*?(?=function withTimeout\()/, ''));
    }
    return ['regression/lib/repo-root.cjs', 'scripts/lib/tenonrail-docs-read.cjs', 'scripts/deploy-local-env.cjs'].includes(file);
  });
  let earlierLabels;
  if (changed.includes('regression/suite-labels.json')) {
    try { earlierLabels = JSON.parse(fromGit(gitRoot, reportHead, 'regression/suite-labels.json') || '{}'); }
    catch (error) { earlierLabels = {}; }
  }
  const remapped = changed.includes('regression/domains/path-map.json');
  const pathsChanged = [...new Set([...changed,...productChanges])];
  const affected = contractInputs(pathsChanged).length > 0;
  const domains = new Set(pathsChanged.flatMap(file => domainsFor(file, map)));
  const hits = read => pathsChanged.some(file => file === read || (read.endsWith('/') && file.startsWith(read)));
  return names.filter(name => {
    const id = key(name);
    if (!prevKeys[id]) return false;
    if (affected && contractSuite(name)) return true;
    if (affectsExecution || changed.some(file => /^regression\/local\//.test(file) && key(file) === id)) return true;
    const entry = suiteLabel(labels, name);
    if (earlierLabels && JSON.stringify(suiteLabel(earlierLabels, name)) !== JSON.stringify(entry)) return true;
    if (!entry || entry.always === true) return true;
    const reads = (entry.reads || []).filter(read => !(/^regression\/(?:local|locks)\//.test(read) && key(read) === id));
    if (reads.length) return reads.some(hits);
    return remapped || !(entry.domains || []).length || entry.domains.some(domain => domains.has(domain));
  });
}

function planClean(candidates, opts, skipped) {
  const root = opts.root || ROOT;
  const { report, head, gitRoot = root, snapshot, product } = opts.receipt;
  const needsGit = new Set(['single-writer', 'ship-ready', 'ship-quality-gate', 'syntax-changed']);
  const names = candidates.map(suite => suite.name).filter(name => {
    if (!snapshot || !needsGit.has(key(name))) return true;
    skipped.push({ name: key(name), why: '需要 Git 工作树，由发版预检或入库门执行' });
    return false;
  });
  const prev = report && (!report.chunkRed || report.executionProof === 1)
    && Array.isArray(report.ranList) && Array.isArray(report.fail) && report.head;
  const productBaseline = report?.productCommit;
  const productComparable = !product || comparable(product.root, productBaseline, product.head);
  const havePrev = !!prev && comparable(gitRoot, prev, head) && productComparable;
  const localName = name => !/^locks\//.test(name);
  const prevKeys = Object.fromEntries((havePrev ? report.ranList : []).filter(localName).map(name => [key(name), true]));
  const failed = new Set((havePrev ? report.fail : []).filter(localName).map(key));
  const delta = names.filter(name => !prevKeys[key(name)]);
  const machineChanges = havePrev && prev !== head ? files(prev, {root:gitRoot,head}) : [];
  const productChanges = havePrev && product && productBaseline !== product.head
    ? files(productBaseline, {root:product.root,head:product.head}).filter(name => !/^(?:scripts|regression)\//.test(name)) : [];
  const needsCheck = machineChanges.length || productChanges.length;
  const stale = needsCheck ? staleByReads(root,prev,names,prevKeys,head,machineChanges,gitRoot,productChanges) : [];
  const retry = new Set(delta.concat(stale).map(key));
  const redo = names.filter(name => failed.has(key(name)) || retry.has(key(name)));
  const policy = decideClean({ forceFull: opts.full, havePrev, redo });
  const run = policy.mode === 'full' ? names : redo;
  const runSet = new Set(run);
  const reuse = names.filter(name => !runSet.has(name));
  return { ...policy, names: run, reuse, skipped, delta, stale,
    previous: havePrev ? prev : '', productBaseline: havePrev && product ? productBaseline : '',
    failures: names.filter(name => failed.has(key(name))) };
}

function namedRegistry(root, names) {
  const { loadSuiteLabels, applySuiteLabels } = require('../../regression/lib/suite-labels.cjs');
  return applySuiteLabels(names.map(name => ({ name })), loadSuiteLabels(root));
}

function suites(changed, opts = {}) {
  const root = opts.root || ROOT;
  const registry = opts.allNames
    ? namedRegistry(root, opts.allNames)
    : require(path.join(root, 'regression', 'run.cjs')).registeredLocal();
  const answer = planExecution(registry, changed, opts);
  delete answer.suites;
  return answer;
}

/** 全部机器件自检（兜底：改件为空或全是非机器件时不该白跑 6 把）。 */
function allSelfChecks() {
  return activeSelfCheckPool().map(function (p) { return p.self; });
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('单改分析器只挑分析器自检（不跑全套）',
    JSON.stringify(selfChecks(['scripts/lib/tenonrail-draft-analyze.cjs'])) === JSON.stringify(['tenonrail-draft-analyze.cjs']));
  ck('改两件挑两把（不漏不滥）',
    selfChecks(['scripts/lib/tenonrail-draft-analyze.cjs', 'scripts/lib/tenonrail-root-fix.cjs']).length === 2);
  ck('改产品件不挑机器自检（交给套件域兜底）',
    selfChecks(['content/js/a.js']).length === 0);
  ck('改非登记机器件不误挑', selfChecks(['scripts/lib/tenonrail-unknown.cjs']).length === 0);
  ck('自动发现池远大于白名单12', activeSelfCheckPool().length > 12);
  ck('新零件不在白名单也能被认出（tenonrail-selfcheck-discover）',
    selfChecks(['scripts/lib/tenonrail-selfcheck-discover.cjs']).indexOf('tenonrail-selfcheck-discover.cjs') >= 0);
  /* 第2步：suites() 是文档承诺但曾未实现的能力，现补齐——影响面+分轨一处出计划 */
  const sp = suites(['content/js/a.js'], { allNames: ['alpha-heart', 'beta-heart'] });
  ck('suites()：改产品件→出候选计划+标注rail（不是空承诺）',
    Array.isArray(sp.names) && sp.names.length === 2 && sp.mode === 'scope'
    && sp.rail === 'all' && /影响面/.test(sp.reason));
  const spShip = suites(['content/js/a.js'], { allNames: ['alpha-heart', 'beta-heart'], rail: 'ship' });
  ck('suites()：rail=ship 做分轨（软轨剔出并说明，不静默丢）',
    spShip.rail === 'ship' && Array.isArray(spShip.skipped));
  const direct = {
    'local/exact': { reads: ['scripts/target.cjs'] },
    'local/prefix': { reads: ['scripts/target'] },
    'local/directory': { reads: ['scripts/'] },
    'locks/exact': { reads: ['scripts/target.cjs'] },
    'local/floor': { always: true },
  };
  ck('产出点判据只认实际读集、目录边界和本地套件身份',
    directReadSuites(['scripts/target.cjs'], direct).join() === 'exact,directory'
      && directReadSuites(['docs/other.md'], direct).length === 0);
  ck('直写复验尊重在册限定名优先级，不复用被遮蔽的裸名读集',
    directReadSuites(['scripts/old.cjs'], {
      'local/dual': { reads: ['scripts/live.cjs'] }, dual: { reads: ['scripts/old.cjs'] },
      'locks/dual': { reads: ['scripts/old.cjs'] },
    }).length === 0);
  const searchOnly={'local/seam-tree-declaration':{reads:[]}};
  ck('提交入口的 Git 搜索覆盖固定读集之外的新命中，普通文档不增跑',
    directReadSuites(['scripts/tenonrail-commit.cjs'],searchOnly).join()==='seam-tree-declaration'
      && !directReadSuites(['docs/commit.md'],searchOnly).length
      && searchOnly['local/seam-tree-declaration'].reads.length===0);
  // 这些正反例专测有产品时的依赖命中，不能借测试机上的活动登记。
  const product = ()=>new Set(require('../tenonrail-red-verify.cjs').productInputs);
  const spec={'local/ship-spec-lock':{wide:true,reads_broad:2678,always:false}};
  ck('扫描型套件收窄后仍覆盖直接引用的机器件，未引用脚本不触发，读集原件不变',
    directReadSuites(['scripts\\lib\\tenonrail-knife-machine.cjs'],spec,[],product).join()==='ship-spec-lock'
    && directReadSuites(['scripts/deploy-orchestrator.cjs'],spec,[],product).join()==='ship-spec-lock'
    && directReadSuites(['scripts/tenonrail-unrelated.cjs'],spec,[],product).length===0 && !spec['local/ship-spec-lock'].reads
    && broadMachineReads("readRel(root, 'scripts/lib/old.cjs'); require('../../scripts/lib/new.cjs'); read('scripts/../other.js')").join()==='scripts/lib/old.cjs,scripts/lib/new.cjs');
  const why=new Map();
  const sampleLabels={'local/one':{reads:['scripts/lib/','scripts/lib/x.cjs']},'local/two':{reads:['scripts/lib/z.cjs']}};
  const selected=directReadSuites(['scripts/lib/x.cjs'],sampleLabels,[],undefined,why);
  ck('入选事实只列本次命中的文件和目录，不改变原顺序和范围',
    selected.join()==='one' && why.size===1 && why.get('one').length===2 &&
    why.get('one').every(hit=>hit.reason==='reads' && hit.file==='scripts/lib/x.cjs') &&
    why.get('one').some(hit=>hit.dependency==='scripts/lib/'));
  const install={'local/tenonrail-package':{always:true,reads:['regression/local/tenonrail-package.cjs']}};
  ck('签名安装按组包输入点验，包括多级调用的项目造影，不扩大到包外零件',
    require('../tenonrail-package.cjs').sourceFiles.every(file=>directReadSuites([file],install).join()==='tenonrail-package')
    && directReadSuites(['scripts/lib/tenonrail-unrelated.cjs'],install).length===0);
  const known = [
    { name: 'relevant', reads: ['content/tested.js'] },
    { name: 'unrelated', reads: ['content/other.js'] },
    { name: 'floor', always: true },
  ];
  ck('真实名单：精确读集只取相关和地板，空变更只取地板，明确全量保留全部',
    planExecution(known, ['content/tested.js']).names.join() === 'relevant,floor'
    && planExecution(known, []).names.join() === 'floor'
    && planExecution(known, [], { full: true }).names.length === 3);
  {
    const inputs = require('../tenonrail-red-verify.cjs').productInputs;
    const mixed = inputs.map(n=>'local/'+n).concat('local/docs-steward','locks/heart-drift','local/part-registry');
    const skipped = [];
    const empty = applicableSuites(mixed,skipped,n=>n,()=>new Set());
    ck('空登记只剥离产品输入，保留通用检查及同名锁，不适用不记通过',
      empty.join()==='local/docs-steward,locks/heart-drift,local/part-registry' && skipped.map(s=>s.name).join()===inputs.map(n=>'local/'+n).join() &&
      skipped.every(s=>s.why.includes('不适用')));
    const locks = [...applicationLocks];
    ck('旧锁裸名与本地同名套件区分', applicableSuites(['crash-log-version','local/crash-log-version'],[],n=>n,()=>new Set()).join()==='local/crash-log-version');
    ck('原生和播放器锁只跟完整应用，空项目及单独渠道保留同名通用检查，明确全量仍执行',
      locks.every(n=>fs.existsSync(path.join(ROOT,'regression',n+'.cjs'))) &&
      applicableSuites(locks.concat('local/app-shell-debt','locks/other'),[],n=>n,()=>new Set()).join()==='local/app-shell-debt,locks/other' &&
      !applicableSuites(locks,[],n=>n,()=>new Set(['listing-resident'])).length &&
      applicableSuites(locks,[],n=>n,()=>new Set(inputs)).join()===locks.join() &&
      planExecution(locks.map(name=>({name})),[],{full:true},()=>new Set()).names.join()===locks.join());
    const one = applicableSuites(inputs,[],n=>n,()=>new Set(['listing-resident']));
    ck('单个渠道只选登记项，完整产品不丢项，非产品检查不查询登记',
      one.join()==='listing-resident' &&
      applicableSuites(mixed,[],n=>n,()=>new Set(inputs)).join()===mixed.join() &&
      applicableSuites(['local/part-registry'],[],n=>n,()=>{throw Error('不应查项目');}).length===1);
    const modules=[];
    const consumers = runnableReaders(['crash-pending','crash-log-accept','crash-log-accept-freeze','other'],modules);
    ck('手工登记的辅助模块保留消费者，停增套件只跑一次冻结检查',
      modules.length===1 && modules[0].name==='crash-pending' && consumers.join()==='crash-log-accept-freeze,other');
    const files = ['regression/local/console-defense.cjs'];
    const labels = Object.fromEntries(mixed.filter(n=>!n.startsWith('locks/')).map(name=>[name,{reads:['regression/local/']}]));
    const hits = [], bare = directReadSuites(files,labels,hits,()=>new Set());
    ck('自动选择按目录命中后再辨归属，两种入口均保留不适用证据',
      bare.sort().join()==='docs-steward,part-registry' && hits.length===inputs.length &&
      directReadSuites(files,labels,[],product).length===inputs.length+2 &&
      planExecution(inputs.map(name=>({name,always:true})),files,{},()=>new Set()).skipped.length===inputs.length);
    ck('点名全量不静默丢弃产品检查',
      planExecution(inputs.map(name=>({name})),[],{full:true}).names.join()===inputs.join());
  }
  const contractName = 'local/contract-registry';
  const contracts = { [contractName]: { reads: ['regression/domains/app-shell/contracts.json'] } };
  const registry = [{name:contractName,...contracts[contractName]},
    {name:'other',reads:['content/js/unrelated.js']},
    {name:'wall',claim:true,reads:['content/js/content-app.js']}];
  const changed = ['content/js/content-app.js','content/js/tenonrailCoverLocal.js'];
  const hit = file=>planExecution(registry,[file],{},product).names.includes(contractName)
    && directReadSuites([file],contracts,[],product).includes('contract-registry');
  ck('依赖图子进程输入必须触发契约校验，认领、增删与目录分隔均不漏',
    [...changed,'content\\js\\added.js','content/js/Vendor/a.JS','content/version-lists/js-start.php',
      'scripts/tenonrail-dep-graph.cjs','regression/domains/new/contracts.json'].every(hit)
    && planExecution(registry,[changed[0]]).names.includes('wall'));
  ck('复用必须核对同一份产品图输入，改无关样式和第三方文件不误触',
    staleByReads(ROOT,'same',[contractName],{'contract-registry':true},'same',[],ROOT,changed).includes(contractName)
    && ['content/css/a.css','content/js/vendor/a.js','content/js/a.min.js','docs/a.md'].every(file=>
      !planExecution(registry,[file],{},product).names.includes(contractName)
      && !directReadSuites([file],contracts,[],product).includes('contract-registry')
      && !staleByReads(ROOT,'same',[contractName],{'contract-registry':true},'same',[],ROOT,[file]).length));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  if (a.indexOf('--files') >= 0) { files('HEAD~1').forEach(function (f) { console.log(f); }); return 0; }
  if (a.indexOf('--selfchecks') >= 0) {
    const base = (a.filter(function (x) { return x.indexOf('--base=') === 0; })[0] || '').slice(7) || 'HEAD~1';
    selfChecks(files(base)).forEach(function (f) { console.log(f); });
    return 0;
  }
  console.log(['机器影响面闸 · 所有"该跑哪些"一处管',
    '  --files [--base=HEAD~1]        改了哪些（检查 Git 取数结果）',
    '  --selfchecks [--base=HEAD~1]   按改件挑机器自检（不全套）',
    '  --self-check                   本机自检',
  ].join('\n'));
  return 0;
}

module.exports = { files: files, selfChecks: selfChecks, activeSelfCheckPool: activeSelfCheckPool, suites: suites,
  allSelfChecks: allSelfChecks, LOGIN_LOCAL, scopeForScenario, selectImpact, contractInputs, directReadSuites, planExecution, planClean, decideClean, staleByReads, selfCheck: selfCheck, PART_SELFCHECK: PART_SELFCHECK };
if (require.main === module) process.exit(main());
