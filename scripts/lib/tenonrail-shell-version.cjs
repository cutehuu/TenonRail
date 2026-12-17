#!/usr/bin/env node
'use strict';
/* 2026-11-30 只读哨兵：升号写 version.php/build.gradle 属受控产出端，写前解锁写后恢复（欠账22） */
require('./tenonrail-ro-guard.cjs').install(module, __filename);

/**
 * 鲁班锁 · 壳号单一判据（落刀提速刀 ①）
 *
 * 一判三用：`scripts/tenonrail-shell-version.cjs`（--check/--apply）、`scripts/tenonrail-lock-values.cjs`（撞锁表）、
 * `scripts/assert-native-apk-version.cjs`（发版硬门）都调本模块 ⇒ 判据只有一份（§4.2-634 孪生面口径）。
 *
 * 为什么要有它：升壳号的真值有四处——`mobile/android/app/build.gradle`、
 * `includes/tenonrail_app_version.php`、`regression/local/iron-rules.cjs`（pass 名与正则各写一遍旧号）、
 * `regression/local/ship-spec-lock.cjs`（§4.2-469/72）。以前没人枚举，手改前两处就红三把套件。
 * 升号更新 Gradle、PHP 和正式比对锁；普通套件与历史夹具自行从发布值读取。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const GRADLE_REL = 'mobile/android/app/build.gradle';
const PHP_REL = 'includes/tenonrail_app_version.php';
const debtRegister = require('../tenonrail-debt-register.cjs');
const LOCK_REL = 'regression/local/iron-rules.cjs';
const REPORT_ONLY_DIRS = ['content', 'api', 'mobile', 'docs']; // 产品与文档：只报，不改
const SKIP_DIR = { node_modules: 1, build: 1, dist: 1, '.gradle': 1, '.capacitor': 1, wip: 1 };
const SCAN_EXT = { '.cjs': 1, '.js': 1, '.php': 1, '.json': 1, '.mdc': 1, '.md': 1, '.gradle': 1 };
// 只有「像一个值」的捕获才算数：拼串（' + name + '）、正则源（([^"]+)、1\.5\.(d+)）都不算壳号
const CODE_VALUE = /^\d{2,6}$/;
const NAME_VALUE = /^\d+\.\d+(\.\d+){0,2}$/;

function skipDirName(name) {
  return !!SKIP_DIR[name] || /待核文件$/.test(name);
}

const CODE_SHAPES = [
  /versionCode\s+(\d+)/g,
  /versionCode is (\d+)/g,
  /'version_code'\s*=>\s*(\d+)/g,
  // 套件里的正则源形态（`versionCode\s+774`、`'version_code'\s*=>\s*774`）也是同一个值，
  // 不认它就会出现「--apply 只带了一半，下次升号那把套件自己红」
  /versionCode\\s\+(\d+)/g,
  /'version_code'\\s\*=>\\s\*(\d+)/g,
];
const NAME_SHAPES = [
  /versionName\s+"([^"]+)"/g,
  /versionName is ([\d.]+)/g,
  /'version_name'\s*=>\s*'([^']+)'/g,
  /'version_name'\\s\*=>\\s\*'([^']+)'/g,
];

/* 2026-12-10（拆家后修）：gradle 与 version.php 是产品件（产品仓在册），机器根那份是旧副本。
   只有实际机器根分流到登记产品仓。传入隔离根时，版本读写必须留在隔离根。 */
function shellProductRoot(root) {
  if (path.relative(ROOT, root) !== '') return root;
  const product = require('./tenonrail-paths.cjs').projectHome();
  if (!product) throw Error('壳号未定位登记产品仓');
  return product;
}
function rootForRel(root, rel) {
  return rel === GRADLE_REL || rel === PHP_REL ? shellProductRoot(root) : root;
}
function readRel(root, rel) {
  const abs = path.join(rootForRel(root, rel), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  return fs.readFileSync(abs, 'utf8');
}

/**
 * 下一号：1.5→1.5.1，1.5.73→1.5.74，1.5.89.1→1.5.89.2；第三号满 999 进位到 minor。
 * 第四刀把现网升到四段号（1.5.89.1）后暴露的真缺口：旧实现只认三段，
 * 下次升号会 `cannot compute next versionName`。判据在此唯一一份，
 * `tenonrail-listing-switch-virus.cjs` 与 `assert-native-apk-version.cjs` 都转调本函数（§4.2-634 孪生面归一）。
 */
function nextShellVersionName(name) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(String(name || ''));
  if (!m) return '';
  const major = parseInt(m[1], 10);
  const minor = parseInt(m[2], 10);
  const patch = m[3] == null ? 0 : parseInt(m[3], 10);
  const build = m[4] == null ? null : parseInt(m[4], 10);
  if (build != null) {
    // 第四段满 999：塌一段，与旧规则「第三段满 999 塌到 minor+1」同形
    if (build >= 999) return major + '.' + minor + '.' + (patch + 1);
    return major + '.' + minor + '.' + patch + '.' + (build + 1);
  }
  if (patch >= 999) return major + '.' + (minor + 1);
  if (m[3] == null) return major + '.' + minor + '.1';
  return major + '.' + minor + '.' + (patch + 1);
}

function unesc(v) { return String(v).replace(/\\/g, ''); }

function render(like, value) {
  return String(like).indexOf('\\') >= 0 ? value.replace(/\./g, '\\.') : value;
}

function gradleVersion(root) {
  const src = readRel(root, GRADLE_REL);
  if (src === null) return null;
  const code = /versionCode\s+(\d+)/.exec(src);
  const name = /versionName\s+"([^"]+)"/.exec(src);
  if (!code || !name) return null;
  return { code: code[1], name: name[1] };
}

/**
 * 「像不像同一个壳号序列」：套件夹具里也有 versionCode/versionName 形状的字面（迷你仓写 699、9.9.8），
 * 一刀切当成落后号就会自造假红、还把发版门点着。判据：号族必须与当前壳号相邻——
 * 号差 ≤1 段、code 差 ≤2，才认为是「该带没带」的旧号；其余只列不拦。
 */
function plausibleLag(kind, found, current) {
  if (kind === 'code') {
    const a = parseInt(found, 10);
    const b = parseInt(current.code, 10);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    return Math.abs(a - b) <= 2;
  }
  const fam = function (v) {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(v));
    return m ? { mm: m[1] + '.' + m[2], patch: parseInt(m[3], 10) } : null;
  };
  const x = fam(found);
  const y = fam(current.name);
  if (!x || !y) return false;
  return x.mm === y.mm && Math.abs(x.patch - y.patch) <= 1;
}

function walk(root, relDir, out, depth) {
  if (depth > 6) return out;
  const abs = path.join(root, relDir);
  let ents;
  try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return out; }
  ents.forEach(function (ent) {
    if (skipDirName(ent.name)) return;
    const rel = relDir + '/' + ent.name;
    if (ent.isDirectory()) {
      if (/待核文件$/.test(ent.name)) return;
      walk(root, rel, out, depth + 1);
      return;
    }
    if (!SCAN_EXT[path.extname(ent.name).toLowerCase()]) return;
    out.push(rel);
  });
  return out;
}

function scanDirSet(root, dirs, current, mode) {
  const hits = [];
  dirs.forEach(function (d) {
    walk(root, d, [], 0).forEach(function (rel) {
      if (rel === GRADLE_REL) return;
      const src = readRel(root, rel);
      if (src === null) return;
      src.split(/\r?\n/).forEach(function (text, i) {
        if (!/version/i.test(text)) return;
        CODE_SHAPES.forEach(function (re) {
          let m;
          re.lastIndex = 0;
          while ((m = re.exec(text)) !== null) {
            if (!CODE_VALUE.test(m[1])) return;
            hits.push({ rel: rel, line: i + 1, kind: 'code', found: m[1], mode: mode, lag: plausibleLag('code', m[1], current) && m[1] !== current.code });
          }
        });
        NAME_SHAPES.forEach(function (re) {
          let m;
          re.lastIndex = 0;
          while ((m = re.exec(text)) !== null) {
            const v = unesc(m[1]);
            if (!NAME_VALUE.test(v)) return;
            hits.push({ rel: rel, line: i + 1, kind: 'name', found: v, raw: m[1], mode: mode, lag: plausibleLag('name', v, current) && v !== current.name });
          }
        });
      });
    });
  });
  return hits;
}

// Only these three assertions carry the independent release lock read by the listing gate.
function lockRow(line) {
  const text = line.trim();
  if (/^'APK versionName is [\d.]+ and versionCode is \d+',$/.test(text)) return 'label';
  if (text.startsWith('/versionCode\\s+') && text.includes('versionName "') && text.endsWith('/')) return 'gradle';
  if (text.startsWith("/'version_name'\\s*=>\\s*'") && text.includes("'version_code'\\s*=>\\s*") && text.endsWith('/')) return 'php';
  return '';
}

function registeredLock(root, current, src = readRel(root, LOCK_REL)) {
  const hits = [];
  if (src === null && !fs.existsSync(path.join(root,'regression/run.cjs'))) return {hits};
  if (src === null) return {hits,error:'缺正式壳号锁：' + LOCK_REL};
  const slots = new Set();
  const lines = src.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const role = lockRow(line);
    if (!role) continue;
    if (slots.has(role)) return {hits,error:'壳号锁出现重复行：' + role};
    slots.add(role);
    for (const [kind, shapes] of [['code',CODE_SHAPES],['name',NAME_SHAPES]]) {
      const matches = shapes.flatMap(re => [...line.matchAll(new RegExp(re))]);
      const value = matches.length === 1 ? unesc(matches[0][1]) : '';
      if (!(kind === 'code' ? CODE_VALUE : NAME_VALUE).test(value)) {
        return {hits,error:'壳号锁读不到唯一的 ' + role + '/' + kind};
      }
      hits.push({rel:LOCK_REL,line:index+1,kind,found:value,mode:'enforce',lag:value !== current[kind]});
    }
  }
  return slots.size === 3 ? {hits} : {hits,error:'正式壳号锁缺少标题、Gradle 或 PHP 断言'};
}

/** 全量扫描：返回当前壳号、写死位、落后位（enforce＝会被闸拦的，report＝只提示） */
function scanShell(root, current) {
  const cur = current || gradleVersion(root);
  if (!cur) return { ok: false, error: 'cannot parse gradle versionCode/versionName', hits: [], lags: [], reportLags: [] };
  const lock = registeredLock(root,cur);
  if (lock.error) return {ok:false,error:lock.error,hits:[],lags:[],reportLags:[]};
  const enforce = lock.hits;
  const report = scanDirSet(root, REPORT_ONLY_DIRS, cur, 'report');
  const hits = enforce.concat(report);
  return {
    ok: true,
    current: cur,
    hits: hits,
    lags: hits.filter(function (h) { return h.lag && h.mode === 'enforce'; }),
    reportLags: hits.filter(function (h) { return h.lag && h.mode === 'report'; }),
    gradleRel: GRADLE_REL,
    phpRel: PHP_REL,
  };
}

const CHECKPOINT = '.build/shell-version-checkpoint.json';
const nonce = () => require('node:crypto').randomBytes(8).toString('hex');

function writeOut(root, rel, text) {
  const file = path.join(rootForRel(root, rel), rel);
  const oldMode = fs.statSync(file).mode & 0o777;
  const unlock = require('./tenonrail-ro-guard.cjs').unlockSync(file);
  try {
    /* 2026-12-10：产品仓部分目录（如 mobile/android/app）不允许建临时文件（EPERM），
       原子写（temp+rename）会整笔失败；改为「可建临时文件就先原子写，建不了就原地直写」。 */
    const temp = file + '.tenonrail-shell-' + nonce() + '.tmp';
    try {
      fs.writeFileSync(temp, text, { encoding: 'utf8', flag: 'wx', flush: true });
      fs.chmodSync(temp, oldMode);
      fs.renameSync(temp, file);
      fs.chmodSync(file, oldMode);
    } catch (eTmp) {
      if (fs.existsSync(temp)) { try { fs.chmodSync(temp, 0o600); fs.unlinkSync(temp); } catch (eC) {} }
      fs.writeFileSync(file, text, 'utf8');
      fs.chmodSync(file, oldMode);
    }
  } finally {
    if (unlock) unlock();
  }
}

function exclusiveJson(file, object) {
  const temp = file + '.' + nonce() + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(temp, JSON.stringify(object), { encoding: 'utf8', flag: 'wx', flush: true });
    // The completed intent becomes visible once. Competing constructors cannot replace it.
    fs.linkSync(temp, file);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}

function claimInterrupted(file, staged) {
  let owner = staged.pid;
  const slots = [];
  const isAlive = require('./tenonrail-deploy-state.cjs').pidMayBeAlive;
  while (Number.isSafeInteger(owner) && slots.length < 32) {
    if (isAlive(owner)) throw new Error('壳号产生端已有实际进程，保留原检查点');
    const slot = file + '.' + staged.id + '.after-' + owner;
    slots.push(slot);
    try {
      exclusiveJson(slot, { pid: process.pid });
      return slots;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      owner = JSON.parse(fs.readFileSync(slot,'utf8')).pid;
    }
  }
  throw new Error('壳号恢复的进程链无法核定');
}

// An admission checkpoint binds the version writes to one immutable Git parent.
function shellGit(root,args,input) {
  const outcome = require('../tenonrail-island-onboard.cjs').gitAt(root,args,input);
  if (outcome.status !== 0) throw Error('壳号 Git 回读失败：' + (outcome.stderr || args[0]).trim().slice(-200));
  return outcome.stdout.trim();
}

function shellReleaseRepos(root, saved) {
  const product = shellProductRoot(root);
  const split = path.relative(root, product) !== '';
  const machine = { side:'machine', root, base:saved.releaseBase, rows:[] };
  const target = { side:'product', root:product, base:saved.releaseProductBase, rows:[] };
  if (split && !/^[a-f0-9]{40}$/.test(target.base || '')) throw Error('双仓升号缺产品父提交');
  if (!split && saved.releaseProductBase) throw Error('壳号检查点的仓库布局已变');
  for (const row of saved.plan) {
    const repo = split && [GRADLE_REL, PHP_REL].includes(row.rel) ? target : machine;
    repo.rows.push(row);
  }
  return { versionRepo:split ? target : machine, repos:split ? [machine,target] : [machine] };
}

function hasShellClock(repo) {
  return repo.side === 'machine' && repo.rows.some(row=>row.rel===GRADLE_REL) && shellGit(repo.root,
    ['ls-tree','--name-only',repo.base,'--','regression/local/virus-stamp.txt']) === 'regression/local/virus-stamp.txt';
}

function shellRepoCommit(repo) {
  const { root, base, rows } = repo;
  if (!rows.length) return base;
  const head = shellGit(root,['rev-parse','HEAD']);
  shellGit(root,['merge-base','--is-ancestor',base,head]);
  const done = rows.map(row => {
    const prior = shellGit(root,['rev-parse',base+':'+row.rel]);
    const actual = shellGit(root,['rev-parse',head+':'+row.rel]);
    const blob = text => shellGit(root,['hash-object','--stdin','--path='+row.rel],text);
    if (blob(row.before) !== prior) throw Error('升号含非本轮改动：'+row.rel);
    if (actual === blob(row.after)) return true;
    if (actual !== prior) throw Error('升号期间同一件已有其他提交：'+row.rel);
    return false;
  });
  if (done.some(Boolean) && !done.every(Boolean)) throw Error('同仓升号成员只提交了部分');
  if (!done.every(Boolean)) {
    if (repo.side === 'product' && head !== base) throw Error('升号期间登记产品父提交已变');
    return '';
  }
  const members = rows.map(row=>row.rel);
  const commit = shellGit(root,['log','-1','--format=%H',base+'..'+head,'--',...members]);
  if (!/^[a-f0-9]{40}$/.test(commit)) throw Error('缺本轮升号同仓提交');
  if (repo.side === 'product' && (head !== commit || shellGit(root,['rev-parse',commit+'^']) !== base)) {
    throw Error('升号期间登记产品提交已变');
  }
  const paths = shellGit(root,['diff','--no-renames','--name-only',commit+'^',commit]).split(/\r?\n/).sort();
  if (hasShellClock(repo)) {
    const clock = 'regression/local/virus-stamp.txt';
    const stamp = require('./tenonrail-project-git.cjs').gitAt(root,['show',commit+':'+clock]);
    const ledger = require('./tenonrail-machine-ledger.cjs');
    if (stamp.status !== 0 || !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\n$/.test(stamp.stdout) ||
      !ledger.readLedger(root).some(row=>row.path===clock && row.machine==='tenonrail-virus-clock' &&
        row.action==='bump' && row.hash===ledger.hashOfText(Buffer.from(stamp.stdout)))) {
      throw Error('升号同笔缺可核验的病毒时钟产生端凭据');
    }
    members.push(clock);
  }
  if (JSON.stringify(paths)!==JSON.stringify(members.sort())) throw Error('实际升号提交的成员不等于产生端清单');
  return commit;
}

function releaseShellScope(root, plan, beforeWrite = false) {
  const s = plan || JSON.parse(fs.readFileSync(path.join(root,CHECKPOINT),'utf8'));
  if (s.schema !== 3 || !/^[a-f0-9]{40}$/.test(s.releaseBase || '') ||
      !/^[a-f0-9]{16}$/.test(s.id || '') || !Array.isArray(s.plan)) throw Error('缺本轮升号入库检查点');
  const { versionRepo, repos } = shellReleaseRepos(root,s);
  const original = shellGit(versionRepo.root,['show',versionRepo.base+':'+GRADLE_REL]);
  const code = /^\s*versionCode\s+(\d+)/m.exec(original)?.[1];
  const name = /^\s*versionName\s+"([^"]+)"/m.exec(original)?.[1];
  if (s.cur?.code !== code || s.cur?.name !== name || s.next?.code !== String(Number(code)+1)
      || s.next?.name !== nextShellVersionName(name)) throw Error('产品提交父版本与本轮升号目标不符');
  const allowed = new Set([GRADLE_REL,PHP_REL,LOCK_REL,debtRegister.REGISTER_REL]);
  const members = s.plan.map(row=>row.rel);
  if (!members.includes(GRADLE_REL) || !members.includes(PHP_REL) ||
      new Set(members).size !== members.length || members.some(rel=>!allowed.has(rel))) throw Error('本轮升号缺件、混入无主路径或重复');
  if (fs.existsSync(path.join(root,LOCK_REL)) && !members.includes(LOCK_REL)) throw Error('本轮升号缺正式版本锁');
  const tierRow = s.plan.find(row=>row.rel === debtRegister.REGISTER_REL);
  const tier = debtRegister.planFromShell(root,s.next.code,tierRow?.before);
  if (tier.changed !== !!tierRow) throw Error('本轮升号的债务档位与审计源不符');
  if (tierRow) {
    const text = readRel(root,debtRegister.AUDIT_REL);
    if (shellGit(root,['hash-object','--stdin','--path='+debtRegister.AUDIT_REL],text) !==
        shellGit(root,['rev-parse',s.releaseBase+':'+debtRegister.AUDIT_REL])) throw Error('债务档位的来源已偏离升号父提交');
  }
  for (const row of s.plan) {
    if (typeof row.before !== 'string' || typeof row.after !== 'string' || row.before === row.after) throw Error('升号件缺完整前后字节：'+row.rel);
    const expected = row.rel === debtRegister.REGISTER_REL ? tier.after : versionWrite(row.rel,row.before,s.next).after;
    if (expected !== row.after) throw Error('升号含非本轮改动：'+row.rel);
    const disk = readRel(root,row.rel);
    if (beforeWrite ? (disk !== row.before && disk !== row.after) : disk !== row.after) throw Error('升号工作区已变化：'+row.rel);
  }
  const sides = Object.fromEntries(repos.map(repo=>[repo.side,{
    members:repo.rows.map(row=>row.rel), commit:shellRepoCommit(repo),
  }]));
  const commit = Object.values(sides).every(side=>side.commit) ? sides.machine.commit : '';
  return {members,commit,productCommit:sides.product?.commit || (sides.product ? '' : commit),sides,transactionId:s.id};
}

function prepareShellRuleInputs(root,id) {
  const saved = JSON.parse(fs.readFileSync(path.join(root,CHECKPOINT),'utf8'));
  const scope = releaseShellScope(root,saved);
  if (scope.transactionId!==id || scope.sides.machine.commit) throw Error('升号自证缺本轮候选身份');
  if (!saved.releaseProductBase) return null;
  const product = shellProductRoot(root);
  const scratch = path.resolve(require('node:os').tmpdir());
  const dir = fs.mkdtempSync(path.join(scratch,'tenonrail-shell-proof-'));
  function close() {
    if (path.relative(scratch,path.dirname(dir)) !== '' || !path.basename(dir).startsWith('tenonrail-shell-proof-')) {
      throw Error('拒绝清理非本轮升号取证目录');
    }
    fs.rmSync(dir,{recursive:true,force:true});
  }
  try {
    const result = require('./tenonrail-ship-read-snapshot.cjs').mergeProductTree(root,dir,saved.releaseProductBase);
    if (!result.ok || !result.merged || result.productHead!==saved.releaseProductBase) {
      throw Error('升号产品父提交取证失败：'+(result.why || '产品身份不一致'));
    }
    for (const rel of [GRADLE_REL,PHP_REL]) {
      const row = saved.plan.find(item=>item.rel===rel);
      if (!row || fs.readFileSync(path.join(product,rel),'utf8')!==row.after) throw Error('升号候选版本字节已变化：'+rel);
      fs.writeFileSync(path.join(dir,rel),row.after,'utf8');
    }
    return {dir,close};
  } catch (error) {
    close();
    throw error;
  }
}

function verifyShellIndex(root,id,side = 'machine') {
  const saved = JSON.parse(fs.readFileSync(path.join(root,CHECKPOINT),'utf8'));
  const scope = releaseShellScope(root,saved);
  const repo = shellReleaseRepos(root,saved).repos.find(row=>row.side===side);
  if (!id || scope.transactionId!==id || !repo || !repo.rows.length || scope.sides[side].commit) {
    throw Error('升号暂存树缺同一轮尚未提交的身份');
  }
  const git = args=>shellGit(repo.root,args);
  const names = git(['diff','--cached','--no-renames','--name-only','-z']).split('\0').filter(Boolean).sort();
  const clock = 'regression/local/virus-stamp.txt';
  const expected = [...scope.sides[side].members];
  if (hasShellClock(repo)) {
    const ledger = require('./tenonrail-machine-ledger.cjs');
    const bytes = require('./tenonrail-project-git.cjs').gitAt(repo.root,['show',':'+clock]);
    const row = ledger.readLedger(repo.root).filter(item=>item.path===clock).at(-1);
    if (bytes.status!==0 || row?.machine!=='tenonrail-virus-clock' || row.action!=='bump' || row.hash!==ledger.hashOfText(Buffer.from(bytes.stdout))) {
      throw Error('暂存时钟戳与实际产生端凭据不符');
    }
    expected.push(clock);
  }
  if (JSON.stringify(names)!==JSON.stringify(expected.sort())) throw Error('本次实际暂存成员与产生端不符');
  for (const row of repo.rows) {
    const expectedBlob = shellGit(repo.root,['hash-object','--stdin','--path='+row.rel],row.after);
    const mode = git(['ls-tree',repo.base,'--',row.rel]).split(' ')[0];
    if (!git(['ls-files','--stage','--',row.rel]).startsWith(mode+' '+expectedBlob+' 0\t')) throw Error('暂存字节或文件模式与升号计划不符');
  }
  return true;
}

// 两个仓各用自己的冻结提交，禁止回落到当前工作树或机器仓里遗留的产品副本。
function frozenFile(root,head,rel,productHead) {
  const productFile=rel===GRADLE_REL || rel===PHP_REL;
  if (!productFile) return shellGit(root,['show',head+':'+rel]);
  const home=require('./tenonrail-paths.cjs').projectHome();
  if (!home) throw Error('产品冻结仓未定位');
  const split=!!path.relative(path.resolve(root),path.resolve(home));
  if (split && (!productHead || productHead===head)) throw Error('拆仓预检缺少独立产品冻结提交');
  const rev=productHead || head;
  if (!/^[a-f0-9]{40}$/.test(rev)) throw Error('产品冻结提交不合法');
  return shellGit(home,['show',rev+':'+rel]);
}

function verifyFrozenShell(root,head,productHead=process.env.TENONRAIL_SHIP_READ_PRODUCT_HEAD) {
  if (!/^[a-f0-9]{40}$/.test(head || '')) return {ok:false,why:'缺冻结提交 SHA'};
  try {
    const gradle = frozenFile(root, head, GRADLE_REL,productHead);
    const current = {code:/^\s*versionCode\s+(\d+)/m.exec(gradle)?.[1],name:/^\s*versionName\s+"([^"]+)"/m.exec(gradle)?.[1]};
    if (!CODE_VALUE.test(current.code || '') || !NAME_VALUE.test(current.name || '')) throw Error('冻结提交无法解析壳号');
    const php = frozenFile(root, head, PHP_REL,productHead);
    if (versionWrite(GRADLE_REL,gradle,current).after!==gradle || versionWrite(PHP_REL,php,current).after!==php) throw Error('冻结提交内 Gradle 和 PHP 壳号不同');
    const lock = registeredLock(root,current,frozenFile(root, head, LOCK_REL));
    if (lock.error || lock.hits.length!==6 || lock.hits.some(row=>row.lag)) throw Error(lock.error || '冻结提交内正式版本锁不一致');
    return {ok:true,code:current.code,name:current.name,head,productHead:productHead || head};
  } catch(error) { return {ok:false,why:error.message}; }
}

function hasReleaseShell(root) {
  const file = path.join(root,CHECKPOINT);
  if (!fs.existsSync(file)) return false;
  // A damaged checkpoint must reach the recovery path where the exact cause is reported.
  try { return !!JSON.parse(fs.readFileSync(file,'utf8')).releaseBase; } catch { return true; }
}

function applyShellPlan(root, context, opts) {
  const file = path.join(root, CHECKPOINT);
  const { plan, cur, next, reportOnly } = context;
  const changed = plan.map(({ rel, count }) => ({ rel, count }));
  if (opts.dryRun) return { ok: true, from: cur, to: next, changed, dryRun: true, reportOnly };
  const attempted = [];
  const assertSameCheckpoint = () => {
    if (JSON.parse(fs.readFileSync(file, 'utf8')).id !== context.id) throw new Error('壳号检查点已被另一轮替代');
  };
  const cleanup = () => {
    assertSameCheckpoint();
    fs.unlinkSync(file);
    for (const slot of opts.slots || []) {
      try { fs.unlinkSync(slot); } catch (_) { /* A retired claim has no live checkpoint. */ }
    }
  };
  let committed = false;
  let preserveCheckpoint = false;
  try {
    assertSameCheckpoint();
    if (context.releaseBase) releaseShellScope(root,context,true);
    const legacyTier = context.schema !== 3 && debtRegister.planFromShell(root,next.code);
    const writes = legacyTier?.changed ? [...plan,legacyTier] : plan;
    if (legacyTier?.changed) changed.push({rel:legacyTier.rel,count:legacyTier.count});
    for (const row of writes) {
      const live = readRel(root, row.rel);
      if (opts.recovered && live === row.after) continue;
      if (live !== row.before) throw new Error('升号计划外文件已变动：' + row.rel);
      attempted.push(row);
      writeOut(root, row.rel, row.after);
      if (readRel(root, row.rel) !== row.after) throw new Error('升号字节回读失败：' + row.rel);
    }
    if (context.releaseBase) {
      const scope = releaseShellScope(root,context);
      opts.finishRelease(scope,context);
      committed = true;
      if (!releaseShellScope(root,context).commit) throw Error('升号所有成员尚未进入同一笔 Git 提交');
    }
    cleanup();
  } catch (error) {
    /* P0-3 样板自收口：提交档失败（未 committed）回滚已写文件 + 删检查点，不留半成品现场；
       已 committed（提交成功但收尾失败）只清检查点，不动已入库字节；恢复档仍保留检查点。 */
    const pending = [];
    if (context.releaseBase && context.releaseProductBase) {
      try {
        const repos = shellReleaseRepos(root,context).repos;
        preserveCheckpoint = repos.some(repo=>shellGit(repo.root,['rev-parse','HEAD'])!==repo.base);
      } catch (eRead) { preserveCheckpoint = true; }
    }
    if (!committed && !preserveCheckpoint) {
      for (const row of attempted.reverse()) {
        try {
          const current = readRel(root, row.rel);
          if (current === row.before) continue;
          if (current !== row.after) {
            pending.push(row.rel);
            continue;
          }
          writeOut(root, row.rel, row.before);
        } catch (_) { pending.push(row.rel); }
      }
    }
    const ownedSlot = (opts.slots || []).at(-1);
    if (ownedSlot) { try { fs.unlinkSync(ownedSlot); } catch (_) {} }
    if (opts.recovered || preserveCheckpoint || pending.length) {
      // 保留检查点（恢复档或有待核对件）
    } else if (fs.existsSync(file)) { try { cleanup(); } catch (_) {} }
    return { ok: false, error: error.message + (pending.length ? '；部分文件待核对' : (committed ? '；已入库，检查点已清' : ((opts.recovered || preserveCheckpoint) ? '；保留原壳号检查点' : '；已恢复原字节并删检查点'))),
      changed: committed ? changed : changed.filter(row => pending.includes(row.rel)), pending };
  }
  return { ok: true, from: cur, to: next, changed, dryRun: false, recovered: opts.recovered === true, reportOnly };
}

/** 更新正式壳号锁已识别的三行，保留其他文本及原始换行。 */
function rewriteLockFile(src, next) {
  let count = 0;
  const after = src.replace(/[^\r\n]+/g, line => {
    if (!lockRow(line)) return line;
    for (const [kind, shapes] of [['code',CODE_SHAPES],['name',NAME_SHAPES]]) {
      for (const shape of shapes) {
        line = line.replace(shape,(whole, raw) => {
          if (unesc(raw) === next[kind]) return whole;
          count++;
          return whole.replace(raw,render(raw,next[kind]));
        });
      }
    }
    return line;
  });
  return {rel:LOCK_REL,count,before:src,after};
}

function versionWrite(rel, before, next) {
  if (rel === LOCK_REL) return rewriteLockFile(before,next);
  const isGradle = rel === GRADLE_REL;
  const code = isGradle ? /^([ \t]*versionCode[ \t]+)\d+/gm : /('version_code'\s*=>\s*)\d+/g;
  const name = isGradle ? /^([ \t]*versionName[ \t]+\x22)[^\x22]+\x22/gm : /('version_name'\s*=>\s*')[^']+'/g;
  if (!before || [...before.matchAll(code)].length !== 1 || [...before.matchAll(name)].length !== 1) {
    throw new Error('壳号来源缺失或重复：' + rel);
  }
  const after = before.replace(code,(_match,prefix)=>prefix+next.code)
    .replace(name,(_match,prefix)=>prefix+next.name+(isGradle ? '\x22' : "'"));
  return {rel,count:2,before,after};
}

/**
 * 升壳号：gradle + PHP + 所有写死壳号的非产品锁 ⇒ 一次带齐。
 * opts：{code, name, dryRun}。产品树里的壳号只列出，不动（改它属产品码，须另轮「开工」）。
 */
function bumpShell(root, opts) {
  const o = opts || {};
  const file = path.join(root, CHECKPOINT);
  if (fs.existsSync(file)) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!/^[0-9a-f]{16}$/.test(saved.id || '') || !Array.isArray(saved.plan) || !saved.plan.length
          || !CODE_VALUE.test(saved.next?.code || '') || !NAME_VALUE.test(saved.next?.name || '')
          || saved.plan.some(row => typeof row.rel !== 'string' || typeof row.before !== 'string' || typeof row.after !== 'string'
            || row.rel.split('/').some(seg => !seg || seg === '..' || seg === '.') || row.rel.includes('\\')
            || !(row.rel === GRADLE_REL || row.rel === PHP_REL || /^(?:scripts|regression)\//.test(row.rel)))) {
        throw new Error('壳号检查点残缺或路径不在计划');
      }
      if (saved.schema != null && ![2,3].includes(saved.schema)) throw new Error('未知壳号检查点格式');
      const owners = new Set([GRADLE_REL,PHP_REL,LOCK_REL]);
      if (saved.schema === 3) owners.add(debtRegister.REGISTER_REL);
      const foreign = saved.plan.filter(row => !owners.has(row.rel));
      if (foreign.length) {
        if (saved.schema || foreign.some(row => readRel(root,row.rel) !== row.before)) {
          throw new Error('历史壳号检查点含已改动或未登记的件，保留现场：' + foreign.map(row=>row.rel).join('、'));
        }
        saved.plan = saved.plan.filter(row => owners.has(row.rel));
      }
      if (!saved.plan.some(row=>row.rel === GRADLE_REL) || !saved.plan.some(row=>row.rel === PHP_REL)
          || new Set(saved.plan.map(row=>row.rel)).size !== saved.plan.length) throw new Error('壳号检查点缺件或重复');
      if (saved.schema === 3) {
        const row = saved.plan.find(item=>item.rel === debtRegister.REGISTER_REL);
        const tier = debtRegister.planFromShell(root,saved.next.code,row?.before);
        if (tier.changed !== !!row) throw new Error('检查点的债务档位范围与审计源不符');
      }
      if (saved.schema && saved.plan.some(row => (row.rel === debtRegister.REGISTER_REL
        ? debtRegister.planFromShell(root,saved.next.code,row.before) : versionWrite(row.rel,row.before,saved.next)).after !== row.after)) {
        throw new Error('检查点包含壳号以外的改动，保留现场');
      }
      if ((o.code && String(o.code) !== saved.next.code) || (o.name && String(o.name) !== saved.next.name)) {
        throw new Error('先按原检查点收口壳号 ' + saved.next.code);
      }
      if (o.dryRun) return applyShellPlan(root,saved,o);
      if (!!saved.releaseBase !== (typeof o.finishRelease === 'function')) throw Error('先由原升号产生端接管已有检查点');
      const slots = claimInterrupted(file, saved);
      return applyShellPlan(root, saved, { ...o, recovered: true, slots });
    } catch (error) { return { ok: false, error: error.message, changed: [] }; }
  }
  const cur = gradleVersion(root);
  if (!cur) return { ok: false, error: 'cannot parse gradle version', changed: [] };
  const next = { code: String(o.code || (Number(cur.code) + 1)), name: String(o.name || nextShellVersionName(cur.name)) };
  if (!CODE_VALUE.test(next.code) || !NAME_VALUE.test(next.name)) {
    return { ok: false, error: 'invalid next shell version: ' + next.code + ' / ' + next.name, changed: [] };
  }
  const gradle = readRel(root, GRADLE_REL);
  const php = readRel(root, PHP_REL);
  const scanned = scanShell(root, cur);
  if (!scanned.ok) return {ok:false,error:scanned.error,changed:[]};
  let plan;
  try {
    plan = [versionWrite(GRADLE_REL,gradle,next),versionWrite(PHP_REL,php,next)];
    if (scanned.hits.some(h=>h.mode === 'enforce')) {
      const lock = rewriteLockFile(readRel(root,LOCK_REL),next);
      if (lock.count) plan.push(lock);
    }
    const tier = debtRegister.planFromShell(root,next.code);
    if (tier.changed) plan.push({rel:tier.rel,count:tier.count,before:tier.before,after:tier.after});
  } catch(error) { return {ok:false,error:error.message,changed:[]}; }
  const reportOnly = {};
  scanned.hits.forEach(function (h) { if (h.mode === 'report') reportOnly[h.rel] = 1; });
  const context = { schema: 3, id: nonce(), pid: process.pid, plan, cur, next, reportOnly: Object.keys(reportOnly) };
  if (o.dryRun) return applyShellPlan(root, context, o);
  try {
    if (typeof o.finishRelease === 'function') {
      context.releaseBase = shellGit(root,['rev-parse','HEAD']);
      const product = shellProductRoot(root);
      if (path.relative(root,product) !== '') context.releaseProductBase = shellGit(product,['rev-parse','HEAD']);
      for (const repo of shellReleaseRepos(root,context).repos) {
        if (repo.rows.length && shellGit(repo.root,['diff','--cached','--name-only','--',...repo.rows.map(row=>row.rel)])) {
          throw Error('本轮升号成员已由其他操作暂存');
        }
      }
      releaseShellScope(root,context,true);
    }
    exclusiveJson(file,context);
  }
  catch (error) { return { ok: false, error: '无法占用壳号检查点：' + error.message, changed: [] }; }
  return applyShellPlan(root, context, o);
}

/** 发版硬门用的判据：非产品目录里是否还留着与当前壳号不一致的字面 */
function lagErrors(root) {
  const scanned = scanShell(root);
  if (!scanned.ok) return [scanned.error];
  const errs = [];
  if (scanned.lags.length) {
    const byFile = {};
    scanned.lags.forEach(function (h) {
      (byFile[h.rel] = byFile[h.rel] || []).push(h.kind + '@' + h.line + '=' + h.found);
    });
    errs.push(
      '壳号四处不同源：以下锁里还留着与 gradle（' + scanned.current.code + ' / ' + scanned.current.name +
        '）不一致的旧号 —— ' +
        Object.keys(byFile).map(function (k) { return k + '（' + byFile[k].join(' ') + '）'; }).join('；') +
        '。跑 `node scripts/tenonrail-shell-version.cjs --apply` 一次带齐（规范 §4.2-69/440/469/72 同源，落刀提速刀 ①）'
    );
  }
  return errs;
}

module.exports = {
  GRADLE_REL: GRADLE_REL,
  nextShellVersionName: nextShellVersionName,
  PHP_REL: PHP_REL,
  gradleVersion: gradleVersion,
  plausibleLag: plausibleLag,
  scanShell: scanShell,
  bumpShell: bumpShell, shellProductRoot, releaseShellScope, hasReleaseShell, verifyFrozenShell, verifyShellIndex,
  prepareShellRuleInputs, lagErrors: lagErrors,
};
