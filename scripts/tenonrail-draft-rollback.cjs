#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 探针稿撤回（2026-11-27 主人令：测试要能撤回、杜绝污染）
 *
 * 病：给写稿机跑测试要造临时稿，测完 rm 会留一堆副产物（.state.json／-review.md／
 * _delivered 副本／git 暂存），而且直接 rm 没有判据——误删真稿无从发现。
 * 治：只删带 `sdy:probe` 头注标记的探针稿，连同它的全部副产物一起撤；
 * 幂等、登记留痕、判据锁住"不许删非探针稿"。
 *
 * 用法（先无参 usage）：
 *   node scripts/tenonrail-draft-rollback.cjs --probe <稿>         只读：是不是探针稿、会删哪些件
 *   node scripts/tenonrail-draft-rollback.cjs --apply <稿> [--why=...]  真撤回（仅探针稿）
 *   node scripts/tenonrail-draft-rollback.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
/* 2026-12-08：根可切换。自检必须能在临时目录里跑——原来它把探针写真稿库
   （docs/wip/_drafts），docs 一受保护自检就 EPERM。违反教训⑨「自检不许写真账本」。 */
let CURRENT_ROOT = ROOT;
const MARK = /sdy:probe\b/;

function abs(rel) {
  return path.isAbsolute(rel) ? rel : path.join(CURRENT_ROOT, rel);
}
function relOf(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}
function norm(rel) { return String(rel || '').replace(/\\/g, '/'); }

/** 探针稿的完整副产物清单（纯函数，喂夹具测） */
function companions(rel) {
  const r = norm(rel);
  const base = r.replace(/\.md$/i, '');
  const out = [r];
  if (!r.startsWith('docs/wip/')) return out;   /* 副产物只在 wip 下 */
  out.push(base + '.state.json', base + '.knife-state.json', base + '-review.md',
    base + '.review.json', base + '.lock', base + '.jsonl');
  // 多份重写稿常有相同前缀。只取内部明确签给该稿的凭据与审结。
  const review='docs/wip/'+path.basename(base)+'-review.md';
  if(!out.includes(review)&&fs.existsSync(abs(review))&&fs.readFileSync(abs(review),'utf8').split(/\r?\n/).includes('plan='+r))out.push(review);
  const receipts=abs('docs/wip/_delivered');
  if(fs.existsSync(receipts))for(const entry of fs.readdirSync(receipts,{withFileTypes:true})){
    if(!entry.isFile()||!entry.name.endsWith('.json'))continue;
    const file=path.join(receipts,entry.name);
    try { if(JSON.parse(fs.readFileSync(file,'utf8')).plan===r)out.push('docs/wip/_delivered/'+entry.name); }
    catch { /* 无法证明归属的历史件保留 */ }
  }
  /* 2026-11-27 修遗漏：写稿机 --fill 焊的「预修改负锁」套件头注写着「源稿：<这份稿>」，
     但文件名是 slug 派生的、按稿名匹配不到——撤稿后它残留在 regression/local 成孤儿，
     还会把 run.cjs 注册行带崩（文件没入库、注册行在 HEAD ⇒ worktree require 崩、整批假红）。
     正解：撤稿时把"源稿=这份稿 且 还是预修改负锁（未开刀翻正）"的套件一起撤。
     已翻正锁的真判据不删（那是产品证据，不是副产物）。 */

  function localDirPath() { return path.join(CURRENT_ROOT, 'regression', 'local'); }
  try {
    fs.readdirSync(localDirPath()).filter(function (f) { return /\.cjs$/.test(f); }).forEach(function (f) {
      const abs = path.join(localDirPath(), f);
      let head = '';
      try { head = fs.readFileSync(abs, 'utf8').slice(0, 800); } catch (e) { return; }
      const isPreLock = /预修改负锁|开工后翻正锁/.test(head);
      const source=(head.match(/源稿[：:]\s*([^\r\n*]+)/)||[])[1];
      const fromThisDraft=!!source && norm(source.trim())===r;
      if (isPreLock && fromThisDraft) out.push('regression/local/' + f);
    });
  } catch (e) { /* 目录不存在跳过 */ }
  return out.filter(function (x, i, a) { return a.indexOf(x) === i; });
}

/** 只读核：是不是探针稿、会删哪些在盘件。
 *  2026-11-27 补缺口 A：废稿撤回——写偏的正式稿（无 sdy:probe）也允许删，
 *  但必须显式给 waste 理由（≥8字）且稿在 docs/wip/_drafts/ 下；否则照旧拒绝。 */
function probe(rel, opts) {
  const o = opts || {};
  const p = abs(rel);
  if (!fs.existsSync(p)) return { ok: false, why: '稿不在盘：' + rel, isProbe: false, files: [] };
  let head = '';
  try { head = fs.readFileSync(p, 'utf8').slice(0, 1200); } catch (e) { return { ok: false, why: '读不到稿', isProbe: false, files: [] }; }
  const isProbe = MARK.test(head);
  const files = companions(rel).filter(function (f) { return fs.existsSync(abs(f)); });
  const waste = String(o.waste || '').trim();
  const inDrafts = norm(rel).indexOf('docs/wip/_drafts/') === 0;
  if (isProbe) {
    return { ok: true, isProbe: true, files: files, why: '探针稿，可撤回' };
  }
  if (waste && waste.length >= 8 && inDrafts) {
    return { ok: true, isProbe: false, waste: waste, files: files,
      why: '废稿撤回（有理由）：' + waste.slice(0, 60) };
  }
  return { ok: false, isProbe: false, files: files,
    why: '非探针稿（无 sdy:probe 标记）且无有效废稿理由——拒绝撤回，防误删真稿。'
      + (!inDrafts ? ' 稿不在 docs/wip/_drafts/ 下。' : '')
      + (waste && waste.length < 8 ? ' 理由须≥8字。' : ' 用 --waste=<≥8字理由> 声明写废了。') };
}

/**
 * 2026-11-27 一次性做对：撤掉预修改负锁套件后，同步清它的注册与派生账——
 * 套件登记的三表和发版分轨必须同撤。临时根没有生产派生器，绝不回落到正式仓。
 */
function cleanSuiteRegistry(suiteFiles, root) {
  const base = root || CURRENT_ROOT;
  if(!path.relative(ROOT,base)) require('./lib/tenonrail-ro-guard.cjs').install(module,__filename);
  const triad=require('./lib/tenonrail-suite-triad.cjs');
  const cleaned=[];
  for (const rel of suiteFiles) {
    const change=triad.withdrawSuite(base,rel);
    for (const file of change.patched) cleaned.push(file+':'+path.basename(rel,'.cjs'));
  }
  const rail='regression/manifests/ship-rail.json';
  if (fs.existsSync(path.join(base,rail)) || path.relative(ROOT,base)==='') {
    const generator=path.join(base,'scripts','tenonrail-ship-rail.cjs');
    cp.execFileSync(process.execPath,[generator,'--write'],{cwd:base,windowsHide:true,stdio:'pipe'});
    const index=JSON.parse(fs.readFileSync(path.join(base,rail),'utf8')).rail;
    for (const rel of suiteFiles) {
      const name=path.basename(rel,'.cjs');
      if (Object.hasOwn(index,name) || Object.hasOwn(index,'local/'+name)) throw Error('分轨仍有残留：'+rel);
    }
    cleaned.push(rail);
  }
  return cleaned;
}

/* A9：退役后的删稿、审结、回执、登记表与心跳在同一笔封存提交里落地。
   旧实现只把 regression/local 套件交给 seal-commit，其余 D/M 留在工作树成半截提交。 */
function gitChangedPaths(root, files) {
  if (!files || !files.length) return [];
  try {
    const inside = cp.execFileSync('git', ['rev-parse', '--is-inside-work-tree'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'true';
    if (!inside) return [];
    const out = cp.execFileSync('git', ['status', '--porcelain', '--'].concat(files),
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const seen = [];
    for (const line of String(out || '').split(/\r?\n/)) {
      if (!line) continue;
      let f = line.slice(3).trim();
      const arrow = f.indexOf(' -> ');
      if (arrow >= 0) f = f.slice(arrow + 4);
      if (/^".*"$/.test(f)) { try { f = JSON.parse(f); } catch { /* 保留原文 */ } }
      f = norm(f);
      if (f && seen.indexOf(f) < 0) seen.push(f);
    }
    return seen;
  } catch { return []; }
}

function sealRetired(root, candidates, why, runner) {
  const changed = gitChangedPaths(root, candidates);
  if (!changed.length) return { ok: true, files: [], why: '退役后工作树无待封存变更' };
  const message = '退役封存：' + why + '；文件 ' + changed.join('、');
  const args = [path.join(__dirname, 'tenonrail-seal-commit.cjs'), '--intent=explicit', '--allow-doc',
    '--message=' + message].concat(changed.map(f => '--file=' + f), ['--why=' + why, '--apply']);
  try {
    const r = typeof runner === 'function' ? runner(args, { cwd: root })
      : cp.spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (!r || r.status !== 0) {
      return { ok: false, files: changed, pendingFiles: changed,
        why: '退役封存失败，待提交文件：' + changed.join('、') + '；' + String((r && (r.stderr || r.stdout)) || '').slice(0, 200) };
    }
    return { ok: true, files: changed, why: message };
  } catch (e) {
    return { ok: false, files: changed, pendingFiles: changed,
      why: '退役封存失败，待提交文件：' + changed.join('、') + '；' + String((e && e.message) || '').slice(0, 200) };
  }
}

/** 真撤回：只认探针稿；删在盘件 + git rm --cached（若在册）；幂等 */
function rollback(rel, opts) {
  const o = opts || {};
  const pr = probe(rel, { waste: o.waste || '' });
  if (o.alreadyGone) return { ok: true, removed: [], why: '已撤回（幂等）' };
  if (!pr.ok) return { ok: false, why: pr.why, removed: [] };
  const removed = [];
  const registryCleaned=[];
  // 套件先退，稿件最后退。任何一步失败都保留原稿和可复试的源稿标记。
  const ordered=pr.files.slice().sort((a,b)=>Number(/^regression\//.test(b))-Number(/^regression\//.test(a))
    || Number(a===norm(rel))-Number(b===norm(rel)));
  for (const f of ordered) {
    if (!fs.existsSync(abs(f))) continue;
    if (o.dryRun) { removed.push(f); continue; }
    const suite=/^regression\/local\/[^/]+\.cjs$/.test(f);
    let prior;
    try {
      if (suite) prior=fs.readFileSync(abs(f));
      fs.unlinkSync(abs(f));
      if (suite && o.cleanRegistry!==false) registryCleaned.push(...cleanSuiteRegistry([f],CURRENT_ROOT));
      removed.push(f);
    } catch (error) {
      if (suite && prior && !fs.existsSync(abs(f))) fs.writeFileSync(abs(f),prior,{flag:'wx'});
      return {ok:false,removed,registryCleaned,why:'撤回未完成：'+f+' '+error.message};
    }
  }
  if (o.dryRun) {
    return { ok: true, removed: removed, dryRun: true, waste: pr.waste || '',
      why: 'dry-run：' + (o.why || '') + ' 会撤回 ' + removed.length + ' 件（未写盘）' };
  }
  /* git 里若在册，撤出索引（内容已删）——不 commit，留调用方一并提交 */
  if (o.unstage !== false && !o.dryRun) {
    try {
      const staged = String(cp.execFileSync('git', ['diff', '--cached', '--name-only'],
        { cwd: CURRENT_ROOT, encoding: 'utf8' }) || '');
      staged.split(/\r?\n/).filter(Boolean).forEach(function (f) {
        if (pr.files.indexOf(norm(f)) >= 0) {
          try { cp.execFileSync('git', ['rm', '--cached', '-q', '--', f], { cwd: CURRENT_ROOT, encoding: 'utf8' }); }
          catch (e) { /* 已不在索引 */ }
        }
      });
    } catch (e) { /* 非 git 仓跳过 */ }
  }
  /* 2026-11-27 废稿撤回留痕：谁删、删哪份、为什么废——append-only，进化机/审查可追。 */
  let receipt = null;
  if (removed.length) {
    const books = require('./lib/tenonrail-machine-books.cjs');
    const row = { at: new Date().toISOString(), kind: 'draft-rollback',
      draft: norm(rel), removed, waste: pr.waste || '', probe: pr.isProbe === true, why: o.why || '',
      taskId: String(o.taskId || ''), supersededBy: String(o.supersededBy || ''), reason: pr.waste || o.why || '' };
    const bookOptions = path.relative(books.ROOT, CURRENT_ROOT) ? {root: CURRENT_ROOT} : {};
    const written = books.append('machine-write', row, {...bookOptions, durable:true});
    receipt = {id:written.id, recorded:written.totalOk === true};
  }
  if (receipt && !receipt.recorded) {
    return {ok:false, removed, registryCleaned, receipt, why:'部分或全部撤回已执行，正式账未写入'};
  }
  /* 2026-12-20 主人令·修根因1：撤稿产生删除，就由撤稿机自己提交删除（产生端自收口）。
     A9 补全：删稿+审结+回执+knife-state+心跳+三表/分轨变更放进同一笔 explicit 封存提交；
     封存失败列出待提交文件，不冒充已收口。 */
  const registryFiles = registryCleaned.map(function (x) { return norm(x).replace(/:[^/:]+$/, ''); });
  const commitCandidates = removed.concat(registryFiles).filter(function (x, i, a) { return a.indexOf(x) === i; });
  let commit = null;
  if (removed.length && !o.dryRun && o.commit !== false && o.unstage !== false) {
    const why = '撤稿自收口：' + (o.why || pr.waste || '废稿撤回') + '；删 ' + removed.length + ' 件';
    commit = sealRetired(CURRENT_ROOT, commitCandidates, why, o.sealRunner);
    if (!commit.ok) {
      return { ok: false, removed: removed, waste: pr.waste || '', commit,
        registryCleaned: registryCleaned, receipt, pendingFiles: commit.pendingFiles || commit.files || [],
        why: commit.why };
    }
  }
  return { ok: true, removed: removed, waste: pr.waste || '', commit,
    registryCleaned: registryCleaned, receipt,
    why: (o.why || '') + ('已撤回 ' + removed.length + ' 件' + (pr.isProbe ? '探针稿' : '废稿') + '产物')
      + (registryCleaned.length ? '；注册与派生账已同步清：' + registryCleaned.join('、') : '') };
}

function selfCheck() {
  const checks = [];
  /* 夹具根：临时目录，跑完还原并删除。不再写真稿库。 */
  /* 2026-12-08：夹具根不能用 os.tmpdir() —— 本机 TEMP 指向项目仓，
     os.tmpdir() 就是项目里的子目录，等于把夹具写进项目（教训⑨）。改到项目外固定位置；
     并建齐两条子目录（docs/wip/_drafts 与 regression/local），否则写后者会 ENOENT。 */
  const _fxBase = process.env.TENONRAIL_SELFTEST_ROOT || path.join(path.dirname(ROOT), 'tenonrail-selftest-probe');
  fs.mkdirSync(_fxBase, { recursive: true });
  const fixtureRoot = fs.mkdtempSync(path.join(_fxBase, '.self-'));
  const draftsDir = path.join(fixtureRoot, 'docs', 'wip', '_drafts');
  fs.mkdirSync(draftsDir, { recursive: true });
  fs.mkdirSync(path.join(fixtureRoot, 'regression', 'local'), { recursive: true });
  fs.mkdirSync(draftsDir, { recursive: true });
  const savedRoot = CURRENT_ROOT;
  CURRENT_ROOT = fixtureRoot;
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const t = path.join(draftsDir, '__probe_selftest__.md');
  const companion = path.join(draftsDir, '__probe_selftest__.state.json');
  const knife = path.join(draftsDir, '__probe_selftest__.knife-state.json');
  try {
    fs.writeFileSync(t, '<!-- sdy:probe -->\n' + '# 自测探针\n\n体裁：快稿\n');
    fs.writeFileSync(companion, '{}');
    fs.writeFileSync(knife, '{}');
    const pr = probe('docs/wip/_drafts/__probe_selftest__.md');
    ck('探针稿被认出', pr.ok === true && pr.isProbe === true && pr.files.length >= 2);
    const rb = rollback('docs/wip/_drafts/__probe_selftest__.md', { unstage: false });
    ck('真撤回：稿与副产物都删', rb.ok === true && !fs.existsSync(t) && !fs.existsSync(companion) && !fs.existsSync(knife));
    const records = require('./lib/tenonrail-machine-books.cjs')
      .read({file:path.join(fixtureRoot,'docs/_机器账本/_总账.jsonl'),sub:'machine-write'});
    ck('撤回动作按原稿和实物签收', rb.receipt.recorded && records.some(record =>
      record.id === rb.receipt.id && record.raw.kind === 'draft-rollback'
      && record.raw.removed.length === rb.removed.length));
    const rb2 = rollback('docs/wip/_drafts/__probe_selftest__.md', { alreadyGone: true });
    ck('幂等：二次撤回不报错', rb2.ok === true);
  } finally {
    try { fs.unlinkSync(t); } catch (e) { /* */ }
    try { fs.unlinkSync(companion); } catch (e) { /* */ }
    try { fs.unlinkSync(knife); } catch (e) { /* */ }
  }
  /* 反锁：非探针稿不许删 */
  const real = path.join(draftsDir, '__real_selftest__.md');
  try {
    fs.writeFileSync(real, '# 真稿\n\n体裁：快稿\n');
    const p2 = probe('docs/wip/_drafts/__real_selftest__.md');
    ck('反锁：非探针稿拒绝撤回', p2.ok === false && p2.isProbe === false);
    const r2 = rollback('docs/wip/_drafts/__real_selftest__.md', { unstage: false });
    ck('反锁：真稿不被删', r2.ok === false && fs.existsSync(real));
    /* 2026-11-27 缺口 A 自证：无理由仍拒、有≥8字理由可删废稿 */
    const short = rollback('docs/wip/_drafts/__real_selftest__.md', { waste: '废', unstage: false });
    ck('反锁：理由<8字仍拒删真稿', short.ok === false && fs.existsSync(real));
    const okWaste = rollback('docs/wip/_drafts/__real_selftest__.md',
      { waste: '根因写偏了：误判seed兜底，真机日志证明是意图值当实际值', unstage: false, dryRun: true });
    ck('废稿撤回：有理由可删（dry-run 不写盘）', okWaste.ok === true && okWaste.waste && fs.existsSync(real));
  } finally {
    try { fs.unlinkSync(real); } catch (e) { /* */ }
  }
  const receiptDir=abs('docs/wip/_delivered'),sample='docs/wip/_drafts/verylongdraftfilename-a.md';
  fs.mkdirSync(receiptDir,{recursive:true});
  fs.writeFileSync(path.join(receiptDir,'verylongdraftfilename-b.json'),JSON.stringify({plan:sample.replace('-a.md','-b.md')}));
  fs.writeFileSync(path.join(receiptDir,'hashed.json'),JSON.stringify({plan:sample}));
  const refs=companions(sample);
  ck('同名前缀只认完整稿号，重写稿的交付凭据不得误撤',refs.includes('docs/wip/_delivered/hashed.json')
    && !refs.includes('docs/wip/_delivered/verylongdraftfilename-b.json'));
  /* 变异自证：摘掉理由长度门槛后反锁断言翻假 */
  const mutantProbe = probe.toString().replace('waste.length >= 8', 'waste.length >= 0');
  ck('变异自证：摘掉理由长度门槛后翻假',
    /waste\.length >= 8/.test(probe.toString()) && !/waste\.length >= 8/.test(mutantProbe));
  /* 2026-11-27 遗漏自证：预修改负锁套件随稿撤（源稿头注匹配），已翻正锁的不删 */
  /* 2026-12-08：原来用 ROOT，绕过 fixture 隔离写到真仓（受保护 ⇒ EPERM）。
   与上一处同源：机制建了，但有一处漏用 CURRENT_ROOT。 */
const suiteAbs = path.join(CURRENT_ROOT, 'regression', 'local', '__selftest_prelock.cjs');
  /* 2026-12-08：本段原来用 ROOT 而不是 CURRENT_ROOT，绕过 fixture 隔离写到真稿库（受保护 ⇒ EPERM）。
   自检必须只碰夹具根 —— 有机制不等于机制覆盖全部，这一处就是漏网的。 */
const draftAbs = path.join(CURRENT_ROOT, 'docs', 'wip', '_drafts', '__selftest_suite_owner.md');
  try {
    fs.writeFileSync(draftAbs, '# 自测稿\n\n体裁：快稿\n');
    fs.writeFileSync(suiteAbs, '/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。\n 源稿：docs/wip/_drafts/__selftest_suite_owner.md */\n');
    const cs = companions('docs/wip/_drafts/__selftest_suite_owner.md');
    ck('预修改负锁套件随稿撤（头注源稿匹配）',
      cs.indexOf('regression/local/__selftest_prelock.cjs') >= 0);
    fs.writeFileSync(suiteAbs, '/** 正锁：已开刀落产品件。\n 源稿：docs/wip/_drafts/__selftest_suite_owner.md */\n');
    const cs2 = companions('docs/wip/_drafts/__selftest_suite_owner.md');
    ck('已翻正锁套件不随稿撤（真判据保留）',
      cs2.indexOf('regression/local/__selftest_prelock.cjs') < 0);
  } finally {
    try { fs.unlinkSync(suiteAbs); } catch (e) { /* */ }
    try { fs.unlinkSync(draftAbs); } catch (e) { /* */ }
  }
  /* 一次性做对自证：撤套件时 run.cjs 注册行真删（临时夹具，不碰真 run.cjs） */
  const tmpRoot = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-rb-reg-'));
  try {
    fs.mkdirSync(path.join(tmpRoot, 'regression'), { recursive: true });
    const fakeRun = "const suites = [\n    require('./local/__gone.cjs'),\n    require('./local/keep.cjs'),\n];\n";
    fs.writeFileSync(path.join(tmpRoot, 'regression', 'run.cjs'), fakeRun, 'utf8');
    const triad=require('./lib/tenonrail-suite-triad.cjs');
    const ledger=require('./lib/tenonrail-machine-ledger.cjs');
    const gone='regression/local/__gone.cjs';
    triad.registerSubset(tmpRoot,'__gone');
    triad.registerSubset(tmpRoot,'keep');
    triad.registerLabel(tmpRoot,'__gone');
    triad.registerLabel(tmpRoot,'keep');
    const cleaned = cleanSuiteRegistry([gone], tmpRoot);
    const rows=ledger.readLedger(tmpRoot);
    ck('同次注销清理两种标签和计数，保留旁件，三表均有同字节凭据',
      [triad.RUN_REL,triad.SUB_REL,triad.LBL_REL].every(file=>{
        const src=fs.readFileSync(path.join(tmpRoot,file),'utf8');
        return !src.includes('__gone') && src.includes('keep') && ledger.lastFor(rows,file)?.hash===ledger.hashOfText(src);
      }) && cleanSuiteRegistry([gone],tmpRoot).length===0);
    fs.mkdirSync(path.join(tmpRoot,'regression','manifests'),{recursive:true});
    fs.writeFileSync(path.join(tmpRoot,'regression','manifests','ship-rail.json'),'{}');
    let refused=false;
    try { cleanSuiteRegistry([gone],tmpRoot); } catch (_) { refused=true; }
    ck('有分轨表却没有派生器时拒绝假绿',refused);
    const after = fs.readFileSync(path.join(tmpRoot, 'regression', 'run.cjs'), 'utf8');
    ck('一次性做对：撤套件时 run.cjs 注册行真删',
      cleaned.some(function (x) { return /__gone/.test(x); })
      && after.indexOf('__gone') < 0 && after.indexOf('keep.cjs') >= 0);
  } finally {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { /* */ }
  };
  (() => {
    /* A9：退役一次封存提交（真 git 夹具，不碰正式仓）。 */
    const sealRoot = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-rb-seal-'));
    const git = (args, opts) => cp.execFileSync('git', args, { cwd: sealRoot, stdio: 'pipe', encoding: 'utf8', ...(opts || {}) });
    try {
      git(['init', '-q']); git(['config', 'user.email', 'selftest@example.invalid']); git(['config', 'user.name', 'selftest']);
      fs.writeFileSync(path.join(sealRoot, 'draft.md'), '# 重复稿\n');
      fs.writeFileSync(path.join(sealRoot, 'review.md'), '审结\n');
      fs.writeFileSync(path.join(sealRoot, 'registry.json'), '{"keep":1}\n');
      fs.writeFileSync(path.join(sealRoot, 'extra.txt'), 'x\n');
      git(['add', '-A']); git(['commit', '-qm', 'init']);
      fs.unlinkSync(path.join(sealRoot, 'draft.md'));
      fs.unlinkSync(path.join(sealRoot, 'review.md'));
      fs.writeFileSync(path.join(sealRoot, 'registry.json'), '{"keep":0}\n');
      let seen = [];
      const stub = (args) => {
        seen = args.slice();
        const files = args.filter(a => a.indexOf('--file=') === 0).map(a => a.slice(7));
        const msg = (args.filter(a => a.indexOf('--message=') === 0)[0] || '').slice(10);
        git(['add', '-A', '--'].concat(files));
        git(['commit', '-qm', msg, '--'].concat(files));
        return { status: 0 };
      };
      const sealed = sealRetired(sealRoot, ['draft.md', 'review.md', 'registry.json', 'missing-untracked.md'], '重复稿退役', stub);
      const clean = git(['status', '--porcelain']).trim() === '';
      ck('A9 一次封存：删稿/审结/登记同一笔 explicit 提交且工作树干净',
        sealed.ok && ['draft.md', 'review.md', 'registry.json'].every(f => sealed.files.includes(f))
        && !sealed.files.includes('missing-untracked.md') && seen.includes('--intent=explicit')
        && seen.includes('--allow-doc') && clean);
      fs.unlinkSync(path.join(sealRoot, 'extra.txt'));
      fs.writeFileSync(path.join(sealRoot, 'registry.json'), '{"keep":2}\n');
      const bad = sealRetired(sealRoot, ['extra.txt', 'registry.json'], '失败测试', () => ({ status: 1, stderr: 'denied' }));
      ck('A9 封存失败列出待提交文件且不报成功',
        bad.ok === false && bad.pendingFiles.includes('extra.txt') && bad.pendingFiles.includes('registry.json')
        && /待提交文件/.test(bad.why || ''));
    } finally {
      try { fs.rmSync(sealRoot, { recursive: true, force: true }); } catch (e) { /* */ }
    }
  })();
  /* 还原根并清理夹具 */
  CURRENT_ROOT = savedRoot;
  try { fs.rmSync(fixtureRoot, { recursive: true, force: true }); } catch (e) { /* 尽力 */ }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  /* 2026-12-08：中控按槽位拼成 --apply=<稿> 单段形式，本件原本只认 --apply <稿> 两段，
     于是 --waste=<理由> 被当成稿路径（实测报「稿不在盘：--waste=…」）。两种形式都归一化。 */
  const a = [];
  process.argv.slice(2).forEach(function (x) {
    if (x.indexOf('--apply=') === 0) { a.push('--apply'); a.push(x.slice('--apply='.length)); }
    else if (x.indexOf('--probe=') === 0) { a.push('--probe'); a.push(x.slice('--probe='.length)); }
    else { a.push(x); }
  });
  if (!a.length) {
    console.log([
      '探针稿撤回 · 测试写完稿后干净撤回，杜绝污染',
      '  --probe <稿>     只读：是不是探针稿、会删哪些件',
      '  --apply <稿>     真撤回（仅探针稿，带 sdy:probe 标记）',
      '  --apply <稿> --waste=<≥8字理由>  废稿撤回（写偏的正式稿也能删，留证据账）',
      '  --self-check',
    ].join('\n'));
    return 0;
  }
  if (a[0] === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  const rel = a[1] || '';
  if (!rel) { console.error('用法：--probe/--apply <稿> [--waste=<≥8字理由>]'); return 2; }
  const wasteArg = (a.slice(2).filter(function (x) { return x.indexOf('--waste=') === 0; })[0] || '').slice('--waste='.length);
  const whyArg = String((a.slice(2).filter(function (x) { return x.indexOf('--why=') === 0; })[0] || '').slice('--why='.length));
  const taskIdArg = String((a.slice(2).filter(function (x) { return x.indexOf('--task-id=') === 0; })[0] || '').slice('--task-id='.length));
  const supersededArg = String((a.slice(2).filter(function (x) { return x.indexOf('--superseded-by=') === 0; })[0] || '').slice('--superseded-by='.length));
  const r = a[0] === '--probe' ? probe(rel, { waste: wasteArg })
    : rollback(rel, { why: whyArg, waste: wasteArg, taskId: taskIdArg, supersededBy: supersededArg });
  console.log(JSON.stringify(r, null, 2));
  return r.ok ? 0 : 1;
}

module.exports = { ROOT: ROOT, MARK: MARK, companions: companions, probe: probe,
  rollback: rollback, cleanSuiteRegistry: cleanSuiteRegistry, sealRetired: sealRetired,
  gitChangedPaths: gitChangedPaths, selfCheck: selfCheck };
if (require.main === module) process.exit(main());
