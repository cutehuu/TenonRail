#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 工作留痕登记（2026-11-26，主人令：任何工作/改动/故障/修复都要留账）
 *
 * 为什么有这个：咨询台要能答"修了什么红、几点修的、怎么修的、是不是从根上修的、
 *   机器什么时候有这能力、什么时候坏过、有哪些缺口"——前提是我干活时自己登记。
 *   不能靠我记得（那是半套），所以做成单一登记入口，我从这里写。
 *
 * 四册（机器账本馆统一门面 books.append）：
 *   work-log      工作活动：做了什么/改了什么/为什么/性质(治根|兜底|半套|补丁)
 *   repair-log    修红过程：修了什么/几点/怎么修/防红类/是否产生端修复
 *   capability-log 能力演进：机器/零件能力 新增|坏过|修好|缺口
 *   investigation 调查留痕：查过什么/结论/来源（查了不采用=没查）
 *
 * 用法（先无参 usage）：
 *   node scripts/tenonrail-worklog.cjs work   --what="..." --why="..." --kind=治根|兜底|半套|补丁 [--files=a,b] [--root=...]
 *   node scripts/tenonrail-worklog.cjs repair --what="..." --how="..." [--class=...] [--root-cause=产生端|闸]
 *   node scripts/tenonrail-worklog.cjs cap    --machine=<机> --what="..." --event=新增|坏过|修好|缺口 [--when=...]
 *   node scripts/tenonrail-worklog.cjs probe  --what="..." --result="..." [--source=...]
 *   node scripts/tenonrail-worklog.cjs list   [sub] [--hours=24]      查账
 *   node scripts/tenonrail-worklog.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const books = require('./lib/tenonrail-machine-books.cjs');
const ROOT = path.resolve(__dirname, '..');

function argvOf(argv) {
  const o = {};
  argv.forEach(function (a, i) {
    if (a.indexOf('--') !== 0) return;
    const eq = a.indexOf('=');
    if (eq > 0) o[a.slice(2, eq)] = a.slice(eq + 1);
    else if (argv[i + 1] && argv[i + 1].indexOf('--') !== 0) o[a.slice(2)] = argv[i + 1];
  });
  return o;
}

/** 从 git 抽本笔改了什么（给 --files 缺省时的实物证据，不猜语义）。 */
function changedFiles() {
  try {
    const out = String(cp.execFileSync('git', ['diff', '--name-only', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }) || '');
    return out.split(/\r?\n/).filter(Boolean).map(function (x) { return x.trim(); });
  } catch (e) { return []; }
}

/** 第一方针三问自检：给 --kind 一个机器建议（不是替人决定，是逼着回答）。 */
/* 第一方针性质词族（2026-11-26 扩充）：原来只认「产生端/从根/拒登记」等窄词，
   今天几十条修红 commit 写的是「根治/修复/消红/清债/止血/收敛」——同义不同措辞全落「待定」，
   咨询台答「修红记录2条、治根13」失真。按**语义族**补，不是无限堆词：
   治根族＝消除产生条件；兜底族＝加防御/补登记；半套/补丁保持原样。
   顺序铁律：补丁/半套先判（否则「临时修复」会被治根族吃掉），再治根、再兜底。 */
function suggestKind(what, why, rootCause) {
  const blob = String(what || '') + String(why || '');
  /* 半套只用"漏填/漏做"这类明确未完语义——裸"漏"会误伤"防漏/不漏验"这些兜底表述。 */
  if (/未做完|边界|只做|下一步|半套|漏填|漏做/.test(blob)) return '半套';
  if (/临时|补丁|waived|绕过|先放行|手工改账/.test(blob)) return '补丁';
  if (/拒登记|读头注|写时就|同笔|产生端|产生时|不再写|从根|根治|从根上|修复|修好|消红|清债|清掉|止血|收敛|绝.*病根/.test(blob)
    || rootCause === '产生端') return '治根';
  if (/加判据|加断言|加闸|拦|兜底|防回退|变异自证|补登|补记|补账|补册|补齐/.test(blob) || rootCause === '闸') return '兜底';
  return '待定';
}

function log(sub, row) {
  const r = books.append(sub, Object.assign({ at: new Date().toISOString() }, row));
  return { ok: r.ok !== false, sub: sub, row: row, why: r.why || '' };
}

function main() {
  const a = process.argv.slice(2);
  if (!a.length) {
    console.log([
      '工作留痕登记 · 任何工作/改动/故障/修复都从这里记（咨询台的数据源）',
      '  work   --what=... --why=... --kind=治根|兜底|半套|补丁 [--files=a,b]',
      '  repair --what=... --how=... [--class=...] [--root-cause=产生端|闸]',
      '  cap    --machine=<机> --what=... --event=新增|坏过|修好|缺口',
      '  probe  --what=... --result=... [--source=...]',
      '  list   [sub] [--hours=24]',
      '  --self-check',
    ].join('\n'));
    return 0;
  }
  const cmd = a[0];
  const o = argvOf(a.slice(1));
  if (cmd === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  if (cmd === 'work') {
    if (!o.what || !o.why) { console.error('[worklog] work 须 --what 与 --why'); return 2; }
    const kind = o.kind || suggestKind(o.what, o.why, o['root-cause']);
    const files = o.files ? o.files.split(',').filter(Boolean) : changedFiles();
    const r = log('work-log', { what: o.what, why: o.why, kind: kind,
      files: files, machine: o.machine || '', head: headSha(), suggested: suggestKind(o.what, o.why, o['root-cause']) });
    console.log('[worklog] 工作已记（性质=' + kind + (files.length ? '，改件 ' + files.length + ' 个' : '') + '）');
    return r.ok ? 0 : 1;
  }
  if (cmd === 'repair') {
    if (!o.what || !o.how) { console.error('[worklog] repair 须 --what 与 --how'); return 2; }
    const rc = o['root-cause'] || suggestKind(o.what, o.how);
    const kind = rc === '产生端' ? '治根' : (rc === '闸' ? '兜底' : suggestKind(o.what, o.how));
    log('repair-log', { what: o.what, how: o.how, class: o.class || '', rootCause: rc, kind: kind, head: headSha() });
    console.log('[worklog] 修红已记（根因=' + rc + '，性质=' + kind + '）');
    return 0;
  }
  if (cmd === 'cap') {
    if (!o.machine || !o.what || !o.event) { console.error('[worklog] cap 须 --machine --what --event'); return 2; }
    log('capability-log', { machine: o.machine, what: o.what, event: o.event,
      when: o.when || new Date().toISOString(), since: o.since || '', detail: o.detail || '' });
    console.log('[worklog] 能力演进已记（' + o.machine + ' ' + o.event + '）');
    return 0;
  }
  if (cmd === 'probe') {
    if (!o.what || !o.result) { console.error('[worklog] probe 须 --what 与 --result'); return 2; }
    log('investigation', { what: o.what, result: o.result, source: o.source || '' });
    console.log('[worklog] 调查已留痕');
    return 0;
  }
  if (cmd === 'list') {
    const sub = a[1] && !a[1].startsWith('--') ? a[1] : 'work-log';
    const rows = books.read(sub, { hours: Number(o.hours) || 0 });
    console.log('[worklog] ' + sub + ' 共 ' + (rows.length || 0) + ' 条');
    (rows || []).slice(-12).forEach(function (r) {
      console.log('  ' + String(r.at || '').slice(0, 19) + ' [' + (r.kind || r.event || '') + '] ' + (r.what || ''));
    });
    return 0;
  }
  console.error('[worklog] 未知命令，先无参看 usage');
  return 2;
}

function headSha() {
  try { return String(cp.execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' })).trim(); }
  catch (e) { return ''; }
}

/** 提交时自动留痕（2026-11-26 治"靠人记得登记"的半套）：从 COMMIT_EDITMSG + 暂存清单
 *  自动记一条工作活动，性质按第一方针三问从 message 建议。不挡提交、不重复记同一提交。 */
function autoLogCommit(rootDir) {
  const root = rootDir || ROOT;
  // 产品按本次点名提交回执留痕。pre-commit 阶段的 COMMIT_EDITMSG 仍指向前一笔。
  if (path.relative(ROOT,root) && process.env.TENONRAIL_COMMIT_PRODUCT==='1' && process.env.TENONRAIL_COMMIT_AUTHORITY==='plan-cut' && process.env.TENONRAIL_COMMIT_FROM_SEAL==='1')
    return {ok:true,skipped:true,why:'待本笔产品提交回执'};
  let msg = '';
  try {
    msg = String(fs.readFileSync(path.join(root, '.git', 'COMMIT_EDITMSG'), 'utf8') || '').trim();
  } catch (e) { return { ok: false, why: 'COMMIT_EDITMSG 读不到' }; }
  if (!msg) return { ok: false, why: '提交说明为空' };
  const existing = (books.read({ sub: 'work-log' }) || []).some(function (r) {
    return !r.raw?.project && (r.raw && r.raw.commitMsg) === msg;
  });
  if (existing) return { ok: true, skipped: true, why: '同一提交说明已记过（幂等）' };
  let files = [];
  try {
    files = String(cp.execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: root, encoding: 'utf8' }) || '')
      .split(/\r?\n/).filter(Boolean).map(function (x) { return x.trim(); });
  } catch (e) { }
  const kind = suggestKind(msg, msg);
  const r = log('work-log', { what: msg.split(/\r?\n/)[0].slice(0, 160), why: '提交自动留痕（第一方针三问建议性质，可事后修正）',
    kind: kind, suggested: kind, files: files, commitMsg: msg, machine: '各机', head: headSha(), auto: true });
  return { ok: r.ok, kind: kind, files: files.length };
}

function logProductCommit(root, project, revision, replay) {
  if (path.relative(fs.realpathSync.native(ROOT),fs.realpathSync.native(books.ROOT)))
    return {ok:false,why:'产品工作账不得指向另一机器根'};
  const owner=require('./lib/tenonrail-project-config.cjs').projectAtRoot(root);
  if (!owner || owner.project!==project || !/^[a-f0-9]{7,64}$/.test(revision || ''))
    return {ok:false,why:'产品提交与项目根或提交回执不符'};
  const {gitAt}=require('./lib/tenonrail-project-git.cjs');
  const query=args=>{
    const r=gitAt(root,['--no-replace-objects',...args]);
    if (r.status!==0) throw Error('无法回读本次产品提交');
    return r.stdout;
  };
  const top=fs.realpathSync.native(query(['rev-parse','--show-toplevel']).trim());
  if (path.relative(top,fs.realpathSync.native(root))) return {ok:false,why:'项目根与 Git 根不符'};
  const head=query(['rev-parse','--verify',revision+'^{commit}']).trim();
  if (!head.startsWith(revision) || query(['rev-parse','HEAD']).trim()!==head) return {ok:false,why:'提交后项目指针已变化'};
  // 既有回执按项目及完整提交去重。无主历史行不认领，读账失败不盲目追加。
  const msg=query(['show','--format=%B','-s',head]).trim();
  const files=query(['diff-tree','--root','--no-commit-id','--no-renames','--name-only','-r','-z',head]).split('\0').filter(Boolean);
  if (!msg || !files.length) return {ok:false,why:'缺可核的产品提交说明或路径'};
  const seen=()=>{
    for (const file of books.bookFiles('work-log')) {
      const book=books.inspectRows(file);
      if (book.readError || book.damagedLines.length) throw Error('工作册有异常，保留原件');
      for (const row of book.rows) {
        const r=row.raw;
        if (r?.auto!==true || r.project!==project || r.head!==head) continue;
        if ((row.project!==undefined && row.project!==project) || r.commitMsg!==msg ||
            JSON.stringify(r.files)!==JSON.stringify(files)) throw Error('同提交工作记录与实物不符');
        return true;
      }
    }
    return false;
  };
  const existing={ok:true,skipped:true,project,head};
  if (seen()) return existing;
  if (replay) {
    // 同名历史稿不能自行产生归属。只为原提交和当前物证均相符的产品件补记。
    const ledger=require('./lib/tenonrail-machine-ledger.cjs'),rows=ledger.readLedger(root);
    if (replay.expectedProductSha!==head || files.some(f=>{
      const r=ledger.lastFor(rows,f);
      return r?.project!==project || r.action!=='apply' || !r.hash || r.hash!==ledger.hashOfFile(root,f);
    })) return {ok:false,project,head,why:'补记缺少原产品提交或同项目写账物证'};
  }
  fs.mkdirSync(books.BOOK_DIR,{recursive:true});
  // 各进程先独占创建自己的占位再核对同项目同提交。只忽略已明确退出的进程，绝不代删。
  const crypto=require('node:crypto');
  const key=crypto.createHash('sha256').update(JSON.stringify([project,head])).digest('hex');
  const prefix='.work-log-'+key+'.', own=prefix+process.pid+'.'+crypto.randomBytes(12).toString('hex')+'.lock';
  const lock=path.join(books.BOOK_DIR,own),fd=fs.openSync(lock,'wx');
  const mine=()=>{
    const opened=fs.fstatSync(fd,{bigint:true}), here=fs.lstatSync(lock,{bigint:true});
    return here.isFile() && here.dev===opened.dev && here.ino===opened.ino && here.nlink===1n;
  };
  try {
    const names=fs.readdirSync(books.BOOK_DIR);
    if (!names.includes(own) || names.includes('.work-log-'+head+'.lock')) throw Error('工作账占位无法确认');
    for (const name of names) {
      if (name===own || !name.toLowerCase().startsWith(prefix)) continue;
      const match=/^([1-9]\d{0,9})\.[a-f0-9]{24}\.lock$/.exec(name.slice(prefix.length));
      if (!match || Number(match[1])>2147483647) throw Error('工作账占位身份不明');
      try {process.kill(Number(match[1]),0);}
      catch (error) {if (error.code==='ESRCH') continue; throw error;}
      throw Object.assign(Error('同项目同提交正在记账，请按原提交重入'),{code:'EEXIST'});
    }
    if (!mine()) throw Error('工作账占位已变');
    if (seen()) return existing;
    if (query(['rev-parse','HEAD']).trim()!==head) throw Error('补记前产品提交已变化');
    const kind=suggestKind(msg,msg);
    const row=log('work-log',{project,head,files,commitMsg:msg,auto:true,kind,suggested:kind,machine:'落刀机',
      what:msg.split(/\r?\n/)[0].slice(0,160),why:'从同项目产品提交回读路径与说明'});
    return {ok:row.ok && seen(),why:row.why,project,head,files:files.length};
  } finally { try {if (mine()) fs.unlinkSync(lock);} finally {fs.closeSync(fd);} }
}

function selfCheck() {
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  add('四册在账本馆登记', ['work-log', 'repair-log', 'capability-log', 'investigation']
    .every(function (s) { return books.SUBS && books.SUBS[s]; }));
  add('第一方针三问给出性质建议', suggestKind('从文件头注读真实描述，不再写占位', '产生端写时就对') === '治根'
    && suggestKind('加一道判据拦住', '防回退', '闸') === '兜底'
    && suggestKind('临时waived放行', '先发版') === '补丁');
  add('未知性质标待定不瞎猜', suggestKind('做了一件事', '因为要做') === '待定');
  /* 2026-11-26：修红语义族——今天几十条修红 commit 用"根治/修复/消红/清债"，
     旧窄词表全落"待定"让咨询台失真。锁住这批同义族 + 补丁优先于治根的顺序。 */
  add('修红语义族归入治根（同义不同措辞）',
    ['根治', '修复', '消红', '清债', '止血', '从根上'].every(function (w) {
      return suggestKind(w + '机器账假红', '消除产生条件') === '治根';
    }));
  add('补丁优先于治根（临时修复不冒充根治）', suggestKind('临时修复放行', '先发版') === '补丁');
  add('补登记归兜底（不冒充治根）', suggestKind('补登机器账', '防漏') === '兜底');
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { ROOT: ROOT, suggestKind: suggestKind, changedFiles: changedFiles,
  autoLogCommit: autoLogCommit, logProductCommit, selfCheck: selfCheck };
if (require.main === module) process.exit(main());
