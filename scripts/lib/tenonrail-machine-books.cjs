#!/usr/bin/env node
'use strict';
/**
 * 架构机 · 机器账本馆（统一写入门面 + 行业标准物理布局，2026-11-25）
 *
 * 病：8 本 JSONL 账分散、各机各自 appendFileSync——写入方式不统一，历史/遗留散落各处。
 * 治：唯一写入口 books.append(sub,row,opts)，采用行业通用标准（Iceberg manifest / 分区表剪枝）：
 *       ├─ 物理分册   docs/_机器账本/册/<sub>.jsonl（每册一表，超阈值按月分片）
 *       ├─ manifest   docs/_机器账本/_档案目录.json（每册登记卡，append 时增量更新，O(1) 规划）
 *       ├─ 分区剪枝   read(sub) 只读该册文件，不扫全表；read(hours) 按册末条时间跳冷册
 *       └─ 旧路径投影 docs/wip/_*（逐字兼容旧格式，判据/哈希链照常读，各机不再各自写）
 *
 * 兼容（零破坏）：
 *   - 夹具/显式路径（opts.file|totalFile|root）→ 单文件模式，与原行为逐字一致，各机 selfCheck 不改
 *   - 历史 _总账.jsonl 保留为归档（只读不再写）；split 命令幂等拆分到册
 *   - 对外 API（append/query/read/catalog/integrate/backfill/selfCheck）签名不变；
 *     旧映射文件 _子账映射.json 已去掉——映射统一进 manifest 登记卡的「旧路径」字段
 *
 * 纯 fs + JSONL，node 直接跑，不依赖任何软件 API。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
/* 2026-11-27：账是本机现场、已取消 git 跟踪 ⇒ 发版快照 worktree 从 HEAD 检出时没有它。
   快照树里跑的套件读账必须回到主树（发版链已传 TENONRAIL_CLEAN_GIT_ROOT=主树根），
   否则「本机教训在册/规矩在馆」这类套件在快照里必假红。产品面仍锁 HEAD，不受影响。 */
const LOCAL_ROOT = path.resolve(__dirname, '..', '..');
function accountRoot() {
  const live = process.env.TENONRAIL_CLEAN_GIT_ROOT;
  if (live && fs.existsSync(path.join(live, 'docs/_机器账本'))) return fs.realpathSync(live);
  if (process.env.TENONRAIL_SHIP_SNAPSHOT_ISO !== '1' || !process.env.TENONRAIL_SHIP_READ_ROOT) return LOCAL_ROOT;
  const snapshot = fs.realpathSync(process.env.TENONRAIL_SHIP_READ_ROOT);
  if (snapshot !== fs.realpathSync(LOCAL_ROOT)) return LOCAL_ROOT;
  const { gitAt } = require('../tenonrail-island-onboard.cjs');
  const expected = process.env.TENONRAIL_SHIP_READ_HEAD;
  const head = gitAt(snapshot, ['rev-parse', '--verify', 'HEAD']);
  if (!/^[a-f0-9]{40}$/.test(expected || '') || head.status !== 0 || head.stdout.trim() !== expected) {
    throw new Error('冻结账本来源与本轮提交不符');
  }
  const trees = gitAt(snapshot, ['worktree', 'list', '--porcelain', '-z']);
  const first = String(trees.stdout || '').split('\0')[0];
  if (trees.status !== 0 || !first.startsWith('worktree ')) throw new Error('无法核对冻结树所属主仓');
  const main = fs.realpathSync(first.slice(9));
  if (main === snapshot || !fs.existsSync(path.join(main, 'docs/_机器账本'))) throw new Error('冻结树所属主仓没有账本目录');
  return main;
}
const ROOT = accountRoot();
const DIR = path.join(ROOT, 'docs/_机器账本');
const TOTAL = path.join(DIR, '_总账.jsonl');          /* 历史归档（只读） */
const BOOK_DIR = path.join(DIR, '册');                /* 物理分册：真相源 */
const CATALOG = path.join(DIR, '_档案目录.json');     /* manifest：增量维护（含每册旧路径映射） */
/* 旧账映射不再单独成文件：映射信息已在 manifest 登记卡的「旧路径」字段（统一一处、无死角）。
   旧路径投影仍由门面代写（判据/哈希链依赖），映射关系由 SUBS + catalog 承载。 */
const ROTATE_BYTES = Number(process.env.TENONRAIL_BOOKS_ROTATE_BYTES) || 20 * 1024 * 1024;
const SHARD_DIR = path.join(DIR, '分片');             /* 兼容旧分片命名（夹具/历史） */

/** 子账目录（id → 旧路径 + 归一 who/kind）。与 machine-memory.LEDGER_SOURCES 同源，不重造。 */
const SUBS = {
  'work-report':   { name: '收工账',   old: 'docs/wip/_机器收工账.jsonl',      who: '各机' },
  'evolution':     { name: '进化事件', old: 'docs/wip/_进化机事件账.jsonl',    who: 'evolution' },
  'audit-report':  { name: '审查报告', old: 'docs/wip/_审查报告账.jsonl',      who: 'audit' },
  'machine-write': { name: '机器写账', old: 'docs/wip/_机器写账.jsonl',        who: '各机' },
  'three-machine': { name: '三机事件', old: 'docs/wip/_三机事件账.jsonl',      who: 'orchestrator' },
  'summon':        { name: '修红器召唤', old: 'docs/wip/_修红器-Agent召唤.jsonl', who: 'red-repair' },
  'pending-close': { name: '改件待收口', old: 'docs/wip/_改件待收口.jsonl',    who: 'watch-seal' },
  'audit-fix':     { name: '审查修复', old: 'docs/wip/_审查修复账.jsonl',      who: 'audit' },
  'audit-recheck': { name: '审查复核', old: 'docs/wip/_审查复核账.jsonl',      who: 'audit' },
  'audit-state':   { name: '审查发现状态', old: 'docs/wip/_审查发现状态.jsonl', who: 'audit' },
  /* 2026-11-26 主人令：架构机全部动态留档，咨询台从这里掌握全貌，不再翻手册/查现网。 */
  'work-log':       { name: '工作活动账', old: '', who: '各机' },
  /* 2026-12-06 主人令：项目进化账——独立的改动时间线，随时知道项目哪天几点做了哪些改动。
     who=project-imaging（项目造影机写入；与机器运行账 deploy-log 分开：那记机器跑，这本记项目变）。 */
  'project-evolution': { name: '项目进化账', old: '', who: 'project-imaging' },
  'repair-log':     { name: '修红过程账', old: '', who: 'red-repair' },
  'capability-log': { name: '能力演进账', old: '', who: '各机' },
  'investigation':  { name: '调查留痕账', old: '', who: '各机' },
  'doc-log':        { name: '文档动态账', old: '', who: 'docs-steward' },
  'deploy-log':     { name: '发版记录账', old: '', who: 'deploy' },
  /* 2026-11-29 主人令「记忆馆统揽所有记忆」：4 本编外册纳入统一门面。
     它们原本各自 fs 直读直写、绕开 books ⇒ catalog 清单看不到、query 检索不到。
     注册后 read/catalog/query 能统揽；各库内部实现暂不动（数据格式稳定、零风险），
     下一步再逐步把它们的 fs 调用归一到 append/read。 */
  'console-dispatch': { name: '中控派发账', old: '', who: 'console' },
  'memory-index':    { name: '记忆馆索引账', old: '', who: 'memory-index' },
  'probe-watch':     { name: '探针观察账', old: '', who: 'probe-watch' },
  'suite-runlog':    { name: '套件运行账', old: '', who: 'suite-machine' },
  /* 2026-11-26 主人令：固定运行账（每轮重写、带 at 的那几份）内容进这里，
     真相源从 git 移到记忆馆；原文件以后不再算脏件。 */
  'ledger-snapshot': { name: '固定账快照册', old: '', who: 'ledger-migrate' },
  /* 2026-11-27 主人令：上帝类全量调查 + 拆分改造记录入册（咨询台可查全貌）。 */
  'god-class':     { name: '上帝类调查与拆分册', old: '', who: 'split-machine' },
  /* 2026-11-27：取消 git 跟踪的覆盖型账（每次整体重写）的变更日志——
     只记指纹/时间/摘要不记全文，历史可追溯又不暴涨。追加型账（册本身）不需要这个。 */
  'coverage-log':  { name: '覆盖型账变更日志', old: '', who: '各机' },
  /* 2026-12-05 主人令：对话账——主人每句话逐字原文 + agent 回复 + 做了什么，全量留底。
     机器记忆记裁决与事件，不是逐句流水；跨窗接续从这本册读，不再两眼一抹黑。 */
  'dialogue':      { name: '对话账', old: '', who: '各机' },
};

function fpOf(s) { return crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 12); }
/** 业务身份：与 normalize 的 id 同算法，但排除来源标记字段（source），
 *  使"旧账原行"与"backfill 加了 source 的册行"判为同一条，不重复整合。
 *  只用于整合比对，不改存量 id（避免大规模 id 漂移）。 */
function bizId(sub, row) {
  const r = Object.assign({}, row || {});
  delete r.source;
  return sub + ':' + fpOf(String(r.at || '') + JSON.stringify(r));
}
/** 2026-11-27：backfill 判重专用键——raw 是原行逐字留存，跨"旧账原行 ↔ backfill 规范化册行"
 *  两边都稳定；bizId 哈希整行，normalize 前后字段不同会算出两个键（147 副本的根因）。 */
function rawKey(sub, row) {
  const r = row || {};
  const raw = r.raw != null ? r.raw : r;  /* 册行有 raw；旧账原行自身即 raw */
  return String(r.sub || sub || '') + '|' + String(r.at || '') + '|' + JSON.stringify(raw);
}
function ensureDir(f) { try { fs.mkdirSync(path.dirname(f), { recursive: true }); } catch (e) {} }
function inspectRows(file, valid = row => row !== null && typeof row === 'object' && !Array.isArray(row)) {
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { rows: [], damagedLines: [], readError: error.code === 'ENOENT' ? null : (error.code || error.message) };
  }
  const rows = [];
  const damagedLines = [];
  content.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    let row;
    try { row = JSON.parse(line); }
    catch (_) { /* 截断行仍留下行号。 */ }
    if (row !== undefined && valid(row)) rows.push(row);
    else damagedLines.push(index + 1);
  });
  return { rows, damagedLines, readError: null };
}

function readRows(file) {
  try {
    return String(fs.readFileSync(file, 'utf8')).split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(Boolean);
  } catch (e) { return []; }
}
function appendLine(f, obj, durable) {
  ensureDir(f);
  const line = JSON.stringify(obj) + '\n';
  for (let i = 0; i < 8; i += 1) {
    try { fs.appendFileSync(f, line, {encoding:'utf8',flush:durable===true}); return true; } catch (e) {}
  }
  return false;
}

// 探针账在持锁状态下已核验全部记录。旧 JSONL 可只有最后一个换行缺失。
// 在实际目标分片的同一文件描述符上读最后一个字节，一次追加分隔符与新记录。
function appendProbeLine(file, record, durable) {
  ensureDir(file);
  const fd=fs.openSync(file,'a+');
  try {
    const size=fs.fstatSync(fd).size, tail=Buffer.alloc(1);
    if (size && fs.readSync(fd,tail,0,1,size-1)!==1) throw Error('探针册末行无法核对');
    const prefix=size && tail[0]!==10 ? '\n' : '';
    fs.appendFileSync(fd,prefix+JSON.stringify(record)+'\n','utf8');
    if (durable) fs.fsyncSync(fd);
    return true;
  } finally { fs.closeSync(fd); }
}

/** 归一：从原始行抽统一维度（看一册即看全，不留死角） */
function normalize(sub, row) {
  const def = SUBS[sub] || { name: sub, who: '?' };
  const r = row || {};
  const at = r.at || new Date().toISOString();
  let kind = '记录', what = '', outcome = '', unresolved = false;
  if (sub === 'work-report') {
    kind = r.ok === false ? '问题' : '完成';
    what = String(r.phase || '') + (r.machine ? '@' + r.machine : '');
    outcome = r.ok === false ? (r.next ? '有next' : '无next') : 'ok';
    unresolved = r.ok === false && !r.next;
  } else if (sub === 'machine-write') {
    kind = '自证'; what = String(r.action || '') + ' ' + (r.paths || []).join(',');
    outcome = r.exitCode === 0 ? '绿' : '红'; unresolved = Number(r.exitCode) !== 0;
  } else if (sub === 'evolution') {
    kind = r.action === 'heal' ? '自进化' : (r.verdict === 'healed' ? '自愈' : '诊断');
    what = String(r.action || ''); outcome = String(r.verdict || '');
    unresolved = /fail|red|no-auto/.test(String(r.verdict || ''));
  } else if (sub === 'probe-watch') {
    kind='探针登记'; what=String(r.symptom || ''); outcome=String(r.probe || '');
  } else if (sub === 'summon') {
    if (r.action === 'ack' || r.action === 'dismiss') {
      kind = '处理'; what = String(r.action); outcome = '已结';
    } else { kind = '事故'; what = '召唤Agent'; outcome = '待处理'; unresolved = true; }
  } else if (sub === 'pending-close') {
    kind = '遗留'; what = String(r.path || r.file || '');
    unresolved = r.action !== 'committed'; outcome = unresolved ? '待收口' : '已入库';
  } else if (sub === 'audit-report') {
    const fs0 = r.findings || [];
    kind = '审查'; what = String(r.target || ''); outcome = fs0.length ? fs0.length + '条发现' : '无发现';
    unresolved = fs0.length > 0;
  } else if (sub === 'audit-fix') {
    const bad = (r.rows || []).filter(function (x) { return x.state === 'FAIL' || x.state === 'DEFER'; });
    kind = '自修复'; what = String(r.target || ''); outcome = bad.length ? bad.length + '未修' : '全修';
    unresolved = bad.length > 0;
  } else if (sub === 'project-evolution') {
    /* 2026-12-06：项目进化账——改动时间线(kind=change)+能力/行为维度快照，字段自带不可压成"记录"。 */
    kind = String(r.kind || 'change'); what = String(r.what || '');
    outcome = String(r.project || '') + (r.head ? '@' + r.head : '');
    unresolved = false;
  } else if (sub === 'work-log') {
    /* 2026-11-26：工作性质（治根/兜底/半套/补丁）是一等维度，不能被压成"记录"。 */
    kind = String(r.kind || '待定'); what = String(r.what || ''); outcome = String(r.why || '');
    unresolved = kind === '半套' || kind === '补丁';
  } else if (sub === 'repair-log') {
    kind = String(r.kind || ''); what = String(r.what || ''); outcome = String(r.how || '');
    unresolved = r.rootCause !== '产生端';
  } else if (sub === 'capability-log') {
    kind = String(r.event || ''); what = String(r.machine || '') + '·' + String(r.what || '');
    outcome = String(r.detail || '');
  } else if (sub === 'investigation') {
    kind = '调查'; what = String(r.what || ''); outcome = String(r.result || '');
  } else if (sub === 'doc-log') {
    /* 2026-11-26：文档动态（放位/归档/滞留/副产物）一等维度。 */
    kind = String(r.event || '记录'); what = String(r.file || r.what || '');
    outcome = String(r.detail || r.location || ''); unresolved = !!r.unresolved;
  } else if (sub === 'deploy-log') {
    /* 2026-11-26：发版富账——成功/红、更新内容、方案、遗留。 */
    kind = r.ok ? '成功' : '失败'; what = String(r.what || '') + '@' + String(r.head || '');
    outcome = String(r.summary || ''); unresolved = r.ok !== true;
  } else if (sub === 'ledger-snapshot') {
    /* 固定账内容快照：what=账名，outcome=账里带的 at/head，raw 存完整内容——
       以后查历史去册里查，不靠 git 对那个文件做版本。 */
    kind = r.kind || '快照'; what = String(r.ledger || '');
    outcome = String(r.atInLedger || '') + '@' + String(r.head || '');
    unresolved = false;
  } else if (sub === 'god-class') {
    /* 上帝类调查(kind=调查) + 拆分改造(kind=拆分)：what=文件路径，
       outcome=行数/函数块/级别，raw 存完整测量与判据证据。 */
    kind = String(r.kind || '调查'); what = String(r.file || '');
    outcome = String(r.lines || '') + '行/' + String(r.maxFn || '') + '块'
      + (r.level ? ' · ' + r.level : '');
    unresolved = r.splitOk === false;
  } else if (sub === 'coverage-log') {
    /* 覆盖型账变更：what=账名，outcome=指纹@head，raw 存摘要。 */
    kind = String(r.kind || '变更'); what = String(r.ledger || '');
    outcome = String(r.fingerprint || '') + '@' + String(r.head || '');
    unresolved = false;
  } else {
    what = String(r.action || r.what || ''); outcome = String(r.verdict || r.outcome || '');
    unresolved = Number(r.exitCode) !== 0;
  }
  return {
    id: sub + ':' + fpOf(at + JSON.stringify(r)), at: at, sub: sub,
    subName: def.name, who: String(r.machine || r.writer || def.who),
    kind: kind, what: String(what).slice(0, 200), outcome: String(outcome),
    unresolved: !!unresolved, raw: r,
  };
}

/* ── 物理分册路径 ───────────────────────────────────────────── */
function bookFile(sub) { return path.join(BOOK_DIR, sub + '.jsonl'); }
function bookShardDir(sub) { return path.join(BOOK_DIR, sub); }
/** 册的写入片：超阈值滚到 册/<sub>/YYYY-MM.jsonl；allowRotate 仅真实写入为真 */
function currentFile(base, rotateBytes, shardDir, allowRotate) {
  if (base && !allowRotate) return { file: base, rotated: false }; /* 夹具/显式路径不滚动 */
  const main = base || TOTAL;
  const threshold = Number(rotateBytes) || ROTATE_BYTES;
  const dir = shardDir || SHARD_DIR;
  try {
    if (fs.statSync(main).size < threshold) return { file: main, rotated: false };
  } catch (e) { return { file: main, rotated: false }; }
  const month = new Date().toISOString().slice(0, 7);
  return { file: path.join(dir, month + '.jsonl'), rotated: true };
}
/** 某册的所有物理文件（主册 + 月度分片） */
function bookFiles(sub, directory = BOOK_DIR) {
  const out = [];
  const main = path.join(directory, sub + '.jsonl');
  const shard = path.join(directory, sub);
  if (fs.existsSync(main)) out.push(main);
  try {
    fs.readdirSync(shard).filter(function (n) { return /^\d{4}-\d{2}\.jsonl$/.test(n); })
      .sort().forEach(function (n) { out.push(path.join(shard, n)); });
  } catch (e) {}
  return out;
}
/** 所有册的物理文件（无 sub 时的全集；分区剪枝由 read 的末条时间判断完成） */
function allBookFiles() {
  const out = [];
  Object.keys(SUBS).forEach(function (s) { bookFiles(s).forEach(function (f) { out.push(f); }); });
  return out;
}
/** 兼容：旧 allFiles（夹具/历史总账） */
function allFiles(base) {
  if (base) return [base];
  const out = fs.existsSync(TOTAL) ? [TOTAL] : [];
  try {
    fs.readdirSync(SHARD_DIR).filter(function (n) { return /^\d{4}-\d{2}\.jsonl$/.test(n); })
      .sort().forEach(function (n) { out.push(path.join(SHARD_DIR, n)); });
  } catch (e) {}
  return out;
}

/* ── manifest（_O(1) 规划）：append 时增量更新，不重算全表 ─────────────────── */
function freshManifest() {
  return {
    ok: true, 生成方式: 'manifest', 总条数: 0, 分册数: Object.keys(SUBS).length,
    真相源: (BOOK_DIR.replace(ROOT + path.sep, '')) + '/<册>.jsonl',
    历史归档: TOTAL.replace(ROOT + path.sep, ''), 分片: [], 卡片: Object.keys(SUBS).map(function (s) {
      return { id: s, name: SUBS[s].name, 条数: 0, 未结: 0, 首条: '—', 末条: '—', 类型分布: {},
        规范: '{at,sub,who,kind,what,outcome,unresolved,raw}',
        检索: 'node scripts/lib/tenonrail-machine-books.cjs read ' + s + ' [小时]',
        册文件: ('docs/_机器账本/册/' + s + '.jsonl'), 旧路径: SUBS[s].old, 状态: 'empty',
        说明: '真相源=分册；旧路径为门面代写投影，不再独立写' };
    }),
  };
}
function loadManifest() {
  try {
    const m = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
    if (m && m.生成方式 === 'manifest' && Array.isArray(m.卡片)) return m;
  } catch (e) {}
  return freshManifest();
}
function bumpManifest(norm, relFile) {
  try {
    const m = loadManifest();
    const card = m.卡片.filter(function (x) { return x.id === norm.sub; })[0];
    if (card) {
      card.条数 += 1;
      if (norm.unresolved) card.未结 += 1;
      const day = String(norm.at).slice(0, 10);
      if (card.首条 === '—' || day < card.首条) card.首条 = day;
      if (card.末条 === '—' || day > card.末条) card.末条 = day;
      card.类型分布[norm.kind] = (card.类型分布[norm.kind] || 0) + 1;
      card.状态 = 'active';
      if (relFile) card.册文件 = relFile.replace(ROOT + path.sep, '');
    }
    m.总条数 = (m.总条数 || 0) + 1;
    fs.writeFileSync(CATALOG, JSON.stringify(m, null, 2) + '\n', 'utf8');
    return true;
  } catch (e) { return false; } /* manifest 写失败不挡主账 */
}

/**
 * 统一写入（唯一入口）。
 * 真实模式（无 file/totalFile/root）：写物理分册（真相源）+ 旧路径投影 + 增量 manifest。
 * 夹具模式（传 file/totalFile/root）：写单文件 + 投影，与原行为逐字一致（各机 selfCheck 零改动）。
 * 隔离铁律：夹具绝不写真册、真投影、真 manifest。
 */
function append(sub, row, opts) {
  if (sub === 'probe-watch') return { ok: false, why: '[BLOCKED] 请通过中控账本馆 probe-watch --add 登记探针' };
  return appendRecord(sub, row, opts);
}

// 仅登记的固定兼容路径可借用旧写者的解锁能力。影子文件、链接和重定向的目录没有这项权限。
const legacyTargets = new Map(['machine-write','evolution','summon','work-report'].map(sub=>[sub,SUBS[sub].old]));
function sameProjection(sub,a,b) {
  return a?.runId===b.runId && (sub==='work-report'
    ? a.machine===b.machine && a.phase===b.phase
    : a.stage===b.stage && a.taskId===b.taskId && a.project===b.project);
}
function projectLegacy(sub,row,o,restore=false) {
  const root=path.resolve(o.root || ROOT);
  const old=SUBS[sub].old;
  const file=o.file || path.join(root,old);
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1)) return false;
  if (!o.file) {
    if (old!==legacyTargets.get(sub) || (o.totalFile && !o.root)) return false;
    for (const dir of [path.join(root,'docs'),path.dirname(file)]) {
      const info=fs.lstatSync(dir,{throwIfNoEntry:false});
      if (info && (!info.isDirectory() || info.isSymbolicLink())) return false;
    }
  }
  if (restore) {
    const prior=inspectRows(file);
    if (prior.readError || prior.damagedLines.length) return false;
    const same=prior.rows.filter(r=>sameProjection(sub,r,row));
    if (same.length) return same.length===1 && rawKey(sub,same[0])===rawKey(sub,row) ? 'reused' : false;
  }
  const mode=stat && (stat.mode & 0o777);
  const relock=!o.file && stat && !(mode & 0o200) ? require('./tenonrail-ro-guard.cjs').unlockSync(file) : null;
  try { return restore ? appendProbeLine(file,row,true) : appendLine(file,row,o.durable); }
  finally {
    if (relock) {
      relock();
      if ((fs.statSync(file).mode & 0o777)!==mode) throw Error('旧投影权限未恢复');
    }
  }
}

// 仅补主册已收的进化交接、排障收工或原记忆对应的能力信号，不改主册。
function restoreProjection(sub,row,o={}) {
  let totalOk=false;
  try {
    const debug=sub==='work-report' && row?.machine==='debug' && /^daily(?:-pending|-verified)?$/.test(row.phase)
      && /^debug-[a-f0-9]{10,64}$/.test(row.runId);
    const memory=sub==='work-report' && row?.machine==='machine-memory' && row.phase==='write' &&
      row.ok===false && /^capgap-[a-f0-9]{12}$/.test(row.runId) && row.signals?.length===1
      && row.signals[0].kind==='capability-gap' && row.signals[0].text.includes('机器记忆 '+row.runId.slice(7)+'：');
    if (!row?.at || !row.runId || o.noProject || !debug && !memory && (
        !(sub==='evolution' && row.kind==='workflow-evolution' || sub==='summon' && row.source==='workflow')
        || !row.stage || !row.project || !row.taskId)) throw Error('缺交接或排障收工身份');
    const fixture=o.totalFile || (o.file ? path.join(path.dirname(o.file),'_总账.jsonl')
      : o.root && path.join(o.root,'docs/_机器账本/_总账.jsonl'));
    const files=fixture ? [fixture] : bookFiles(sub);
    const id=normalize(sub,row).id;
    const same=files.flatMap(file=>{
      const ledger=inspectRows(file);
      if (ledger.readError || ledger.damagedLines.length) throw Error('分册读取不完整');
      return ledger.rows.filter(r=>r.sub===sub && sameProjection(sub,r.raw,row));
    });
    if (same.length!==1 || same[0].id!==id || rawKey(sub,same[0])!==rawKey(sub,row)) throw Error('缺唯一主册原件');
    totalOk=true;
    const result=projectLegacy(sub,same[0].raw,o,true);
    if (!result) throw Error('旧投影不安全、已损坏或与原件冲突');
    return {ok:true,id,totalOk,projectOk:true,reused:result==='reused'};
  } catch (e) { return {ok:false,totalOk,projectOk:false,why:e.message}; }
}

function appendRecord(sub, row, opts) {
  const o = opts || {};
  if (!SUBS[sub]) return { ok: false, why: '未知子账：' + sub };
  const norm = normalize(sub, row);
  if (o.source) norm.source = o.source;
  const fixtureMode = !!(o.file || o.totalFile || o.root);
  let totalFile, okTotal, relFile = '', rotated = false;
  if (fixtureMode) {
    const fixtureRoot = o.root ? path.resolve(o.root) : null;
    const shadowTotal = o.file ? path.join(path.dirname(o.file), '_总账.jsonl')
      : fixtureRoot ? path.join(fixtureRoot, 'docs/_机器账本/_总账.jsonl') : null;
    totalFile = o.totalFile || shadowTotal || TOTAL;
    const cur = currentFile(totalFile);
    totalFile = cur.file;
    okTotal = appendLine(totalFile, norm, o.durable);
  } else {
    const cur = currentFile(bookFile(sub), ROTATE_BYTES, bookShardDir(sub), true);
    totalFile = cur.file; rotated = cur.rotated;
    relFile = totalFile;
    okTotal = sub === 'probe-watch' ? appendProbeLine(totalFile, norm) : appendLine(totalFile, norm, o.durable);
    if (okTotal) bumpManifest(norm, relFile);
  }
  let okProject = true;
  /* 2026-11-26：新册（工作/修红/能力/调查/文档/运行账）没有旧路径投影（old=''）。
     原来照 appendLine(path.join(ROOT,''))=写目录 ⇒ 必失败 ⇒ 整体 ok:false，
     明明册已写成功却报失败（调用方以为没记上）。无 old 路径就跳过投影，不算失败。 */
  const oldRel = SUBS[sub].old || (o.root ? SUBS[sub].name : '');
  /* 2026-12-20 修：显式 o.file 单文件模式（夹具/调用方指定路径）对 old='' 的新册也要落到该文件。
     原来只按 oldRel 判投影，deploy-log 这类新册 old='' ⇒ 只写 _总账.jsonl，指定文件从没生成，
     夹具与 recordRun 读 jsonl 必 ENOENT。o.file 本身就是投影目标，不依赖 oldRel。 */
  if (!o.noProject && (oldRel || o.file) && okTotal) {
    const fixtureRoot = o.root ? path.resolve(o.root) : null;
    const oldFile = o.file || (fixtureRoot ? path.join(fixtureRoot, oldRel) : path.join(ROOT, oldRel));
    okProject = legacyTargets.has(sub) && !o.file ? projectLegacy(sub,row,o) : appendLine(oldFile,row,o.durable);
  }
  return { ok: okTotal && okProject, id: norm.id, totalOk: okTotal,
    projectOk: okProject, shard: rotated ? path.basename(totalFile) : '', 册: relFile ? path.relative(ROOT, relFile).replace(/\\/g, '/') : '' };
}

/** 回填：8 本旧账 → 真相源（幂等，同 id 跳过）。夹具传 totalFile 时写单文件。 */
function backfill(opts) {
  const o = opts || {};
  const fixtureMode = !!(o.file || o.totalFile || o.root);
  const existing = {};
  const scanFiles = fixtureMode ? [o.totalFile || o.file] : allBookFiles().concat(fs.existsSync(TOTAL) ? [TOTAL] : []);
  scanFiles.filter(Boolean).forEach(function (f) {
    readRows(f).forEach(function (r) {
      if (!r) return;
      if (r.id) existing[r.id] = 1;
      /* 2026-11-27 只读体检 P3：backfill 重复根因——册里已有 source:'backfill' 的副本，
         其 id 与旧账原行 normalize 出的 id 不同，只拿 r.id 判重会漏 ⇒ 每跑一次 backfill
         就再灌一批逐字副本（今天实测 147 条）。用 rawKey（at+sub+raw 逐字）判同一性。 */
      existing[rawKey(r.sub || '', r)] = 1;
    });
  });
  let added = 0, skipped = 0;
  Object.keys(SUBS).forEach(function (sub) {
    const oldFile = o.dir ? path.join(o.dir, path.basename(SUBS[sub].old)) : path.join(ROOT, SUBS[sub].old);
    readRows(oldFile).forEach(function (row) {
      const n = normalize(sub, row);
      n.source = 'backfill';
      const key = rawKey(sub, row);
      if (existing[n.id] || existing[key]) { skipped += 1; return; }
      /* o.dry：只点算不落盘——整本写入量必须在写之前给出来。 */
      const ok = o.dry ? true : (fixtureMode ? appendLine(o.totalFile || o.file, n) : (function () {
        const w = append(sub, row, { noProject: true, source: 'backfill' });
        return w.ok;
      })());
      if (ok) { existing[n.id] = 1; existing[key] = 1; added += 1; }
    });
  });
  if (!fixtureMode && !o.dry) writeCatalog();
  return { ok: true, added: added, skipped: skipped, total: Object.keys(existing).length };
}

/** 分区剪枝：把历史 _总账.jsonl 幂等拆分到物理分册（一次性迁移；此后真相源=册） */
function splitLegacy(opts) {
  const o = opts || {};
  if (!fs.existsSync(TOTAL)) return { ok: true, added: 0, skipped: 0, note: '无历史总账' };
  const existing = {};
  /* 2026-11-27 只读体检 P3：与 backfill 同根因——splitLegacy 补总账孤儿时也只拿 id 判重，
     总账行与册行 id 不同但 raw 一致就重复写（今天实测 8 条）。两处统一用 rawKey。 */
  allBookFiles().forEach(function (f) {
    readRows(f).forEach(function (r) {
      if (!r) return;
      if (r.id) existing[r.id] = 1;
      existing[rawKey(r.sub || '', r)] = 1;
    });
  });
  let added = 0, skipped = 0;
  readRows(TOTAL).forEach(function (r) {
    if (!r || !r.id || !r.sub || !SUBS[r.sub]) { skipped += 1; return; }
    const key = rawKey(r.sub, r);
    if (existing[r.id] || existing[key]) { skipped += 1; return; }
    if (appendLine(bookFile(r.sub), r)) { existing[r.id] = 1; existing[key] = 1; added += 1; }
  });
  writeCatalog();
  return { ok: true, added: added, skipped: skipped, total: Object.keys(existing).length };
}

/**
 * 全量整合（2026-11-25 主人令"把旧账按新格式全部整合进新账本"）：
 * 读全部旧账 → 按 normalize 新格式归一 → 与册比对 → 补缺 + 去重 + 重建 manifest。
 * 默认 dry-run 只报告；opts.apply 才写。旧账保留留档（门面仍代写投影），不删不改。
 */
function integrate(opts) {
  const o = opts || {};
  const apply = !!o.apply;
  const report = { ok: true, apply: apply, 旧账总行: 0, 已入册: 0, 待补: 0,
    册内重复: 0, 补入: 0, 去重重行: 0, 按子账: {}, 非JSON: 0 };
  const pending = {};  /* sub → [norm行] 待补 */
  Object.keys(SUBS).forEach(function (sub) {
    const old = path.join(ROOT, SUBS[sub].old);
    const oldRows = fs.existsSync(old) ? readRows(old) : [];
    const bookRows = read({ sub: sub });
    const seen = {};
    bookRows.forEach(function (r) { if (r && r.id) seen[r.id] = 1; });
    const seenBiz = {};
    bookRows.forEach(function (r) { if (r && r.raw) seenBiz[bizId(sub, r.raw)] = 1; });
    const missing = [];
    oldRows.forEach(function (row) {
      report.旧账总行 += 1;
      const bid = bizId(sub, row);
      if (!seenBiz[bid]) {
        const n = normalize(sub, row);
        n.id = bid;  /* 身份用业务 id，避免 source 差异造成重复 */
        missing.push(n);
        seenBiz[bid] = 1;
      } else report.已入册 += 1;
    });
    /* 册内重复：同 id 只留首条，其余记入去重清单 */
    const dedup = [];
    const kept = {};
    bookRows.forEach(function (r) {
      if (!r || !r.id) return;
      if (kept[r.id]) dedup.push(r.id); else kept[r.id] = 1;
    });
    report.册内重复 += dedup.length;
    report.待补 += missing.length;
    report.按子账[sub] = { 旧: oldRows.length, 册: bookRows.length, 待补: missing.length, 重复: dedup.length };
    if (missing.length) pending[sub] = missing;
    if (apply) {
      missing.forEach(function (n) {
        if (appendLine(bookFile(sub), n)) report.补入 += 1;
      });
      if (dedup.length) {
        /* 原子去重：保留每个 id 首条，覆写册文件；失败不动原文件 */
        const uniq = [];
        const ks = {};
        bookRows.forEach(function (r) {
          if (!r || !r.id) { uniq.push(r); return; }
          if (ks[r.id]) return;
          ks[r.id] = 1; uniq.push(r);
        });
        const f = bookFile(sub);
        const tmp = f + '.integrate-' + process.pid + '.tmp';
        try {
          fs.writeFileSync(tmp, uniq.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n', 'utf8');
          fs.renameSync(tmp, f);
          report.去重重行 += dedup.length;
        } catch (e) { try { fs.unlinkSync(tmp); } catch (e2) {} }
      }
    }
  });
  if (apply) writeCatalog();
  return report;
}

/** 读：真实模式只读相关册（sub 剪枝；近窗按册末条时间跳冷册）；夹具模式读单文件 */
function read(opts) {
  const o = opts || {};
  const sinceMs = o.hours ? Date.now() - Number(o.hours) * 3600 * 1000 : 0;
  const fixtureMode = !!(o.file || o.totalFile);
  const oldRuns = new Map();
  let files;
  if (fixtureMode) {
    files = allFiles(o.file || o.totalFile);
  } else if (o.sub) {
    files = bookFiles(o.sub, o.bookDir);                       /* ★ 分区剪枝：只读该册 */
  } else {
    files = allBookFiles();
    /* ★ 近窗剪枝：manifest 里末条早于窗口的册直接跳过（O(1) 规划） */
    if (sinceMs) {
      const m = loadManifest();
      const hot = {};
      m.卡片.forEach(function (c) { if (c.末条 !== '—' && Date.parse(c.末条 + 'T23:59:59Z') >= sinceMs) hot[c.id] = 1; });
      files = files.filter(function (f) {
        const s = path.basename(path.dirname(f)) === path.basename(BOOK_DIR) ? path.basename(f, '.jsonl') : path.basename(path.dirname(f));
        return hot[s];
      });
    }
  }
  const out = [];
  files.forEach(function (f) {
    readRows(f).forEach(function (r) {
      /* 编外册兼容：4 本原私库(console-dispatch/memory-index/probe-watch/suite-runlog)
         的行是各库自产、没有 sub 字段。 files 已按 sub 剪枝到该册，所以这里对编外册
         不再强制行内 sub 相等——否则注册进册也读出 0 条，等于没收编。 */
      if (o.sub && r.sub && r.sub !== o.sub) return;
      if (sinceMs && Date.parse(r.at) < sinceMs) return;
      if (o.unresolved && !r.unresolved) return;
      /* 编外册读侧归一（2026-11-29）：4 本原私库的行没有 sub/id，写口稳定不改；
         读时按册文件名补 sub + 稳定 id，让 catalog/query/判据把它们当正规册统揽。
         这是读侧适配，不动各库写口——不动稳定的东西，就不欠新债。 */
      if (!r.sub || !r.id) {
        var subOf = path.basename(f, ".jsonl");
        var withSub = r.sub ? r : Object.assign({ sub: subOf }, r);
        if (!withSub.id) {
          var ck = crypto.createHash("sha256").update(JSON.stringify(withSub)).digest("hex").slice(0, 12);
          let key=subOf+':'+ck;
          // 旧运行账一行代表一次调用。相同毫秒、耗时和结果不等于同一次，保留首条旧编号。
          if(subOf==='suite-runlog' && !Object.hasOwn(r,'id')){
            const n=(oldRuns.get(ck)||0)+1;
            oldRuns.set(ck,n);
            if(n>1)key+=':legacy:'+n;
          }
          withSub = Object.assign({ id: key }, withSub);
        }
        /* 顺手补标准显示字段：运行日志册用 file/result，索引册用 topic/where；
           映射到 who/what/outcome/kind，让 query CLI 与判据看到统一形状，不再 undefined。 */
        if (!withSub.who) withSub = Object.assign({ who: withSub.machine || subOf }, withSub);
        if (!withSub.what) withSub = Object.assign({ what: withSub.topic || withSub.file || withSub.path || withSub.scene || "" }, withSub);
        if (!withSub.outcome) withSub = Object.assign({ outcome: withSub.result || withSub.note || "" }, withSub);
        if (!withSub.kind) withSub = Object.assign({ kind: withSub.result || "记录" }, withSub);
        out.push(withSub);
        return;
      }
      out.push(r);
    });
  });
  return out;
}

/**
 * 统一查询入口（读写全统一的"读"侧）：任何机器查任何记录、查旧资料，都走这里。
 * opts: sub / hours（不传＝查全历史含旧资料）/ match（关键字）/ unresolved / limit / order(desc|asc)
 * 真相源＝册（split 已把旧账全量迁入），故查旧资料与查新记录同一入口、同一格式。
 */
function query(opts) {
  const o = opts || {};
  const sinceMs = o.hours ? Date.now() - Number(o.hours) * 3600 * 1000 : 0;
  const needle = String(o.match || '').toLowerCase();
  let rows = o.dir
    ? (function () {
      const f = path.join(o.dir, (o.sub || 'all') + '.jsonl');
      return readRows(f).filter(function (r) {
        if (o.sub && r.sub !== o.sub) return false;
        if (o.hours && Date.parse(r.at) < Date.now() - Number(o.hours) * 3600 * 1000) return false;
        if (o.unresolved && !r.unresolved) return false;
        return true;
      });
    })()
    : read({ sub: o.sub, hours: o.hours, unresolved: o.unresolved });
  if (needle) {
    rows = rows.filter(function (r) {
      return [r.what, r.outcome, r.kind, r.who, r.sub, r.text,
        r.file, r.result, r.scene, r.topic, r.where, r.note,
        JSON.stringify(r.raw || {})].some(function (v) { return String(v || '').toLowerCase().indexOf(needle) >= 0; });
    });
  }
  rows.sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); });
  if (o.order !== 'asc') rows.reverse();
  const out = o.limit ? rows.slice(0, Number(o.limit)) : rows;
  return out.map(function (r) {
    return Object.assign({}, r, {
      来源册: (r.sub ? 'docs/_机器账本/册/' + r.sub + '.jsonl' : ''),
      旧资料: Date.parse(r.at) < Date.now() - 7 * 24 * 3600 * 1000,
    });
  });
}

/** 档案目录：真实模式 O(1) 读 manifest；夹具/显式 rows 时按 rows 重算（自检用） */
function catalog(opts) {
  const o = opts || {};
  if (!o.rows && !o.file) {
    const m = loadManifest();
    /* 2026-11-29：运行日志册(suite-runlog/console-dispatch 等)每跑一把判据就追加，
       manifest 是拍照片、日志是流水，照片永远追不上 ⇒ 判据「总条数=真实条数」反复红绿。
       正路：总条数以实时 read 为准（真相源=册），manifest 只保留分册卡片供 O(1) 规划。
       这样动态册不再制造假红，而「册内无重复 id」那半条判据仍然有效。 */
    m.真实条数 = read().length;
    m.总条数 = m.真实条数;
    return m;
  }
  const rows = o.rows || read();
  const bySub = {};
  rows.forEach(function (r) {
    const s = r.sub || '?';
    const c = bySub[s] || (bySub[s] = { count: 0, unresolved: 0, first: r.at, last: r.at, kinds: {} });
    c.count += 1;
    if (r.unresolved) c.unresolved += 1;
    if (Date.parse(r.at) < Date.parse(c.first)) c.first = r.at;
    if (Date.parse(r.at) > Date.parse(c.last)) c.last = r.at;
    c.kinds[r.kind || '?'] = (c.kinds[r.kind || '?'] || 0) + 1;
  });
  const fresh = freshManifest();
  fresh.卡片 = fresh.卡片.map(function (card) {
    const c = bySub[card.id] || { count: 0, unresolved: 0, first: '', last: '', kinds: {} };
    return Object.assign({}, card, { 条数: c.count, 未结: c.unresolved,
      首条: c.first ? c.first.slice(0, 10) : '—', 末条: c.last ? c.last.slice(0, 10) : '—',
      类型分布: c.kinds, 状态: c.count ? 'active' : 'empty' });
  });
  fresh.总条数 = rows.length;
  return fresh;
}
function writeCatalog() {
  ensureDir(CATALOG);
  const c = catalog({ rows: read() });  /* 全量重算 = manifest 重建（Iceberg compaction 对应） */
  fs.writeFileSync(CATALOG, JSON.stringify(c, null, 2) + '\n', 'utf8');
  return { ok: true, file: CATALOG, cards: c.分册数 };
}

/** 自检：夹具 isolation + 真实分册/manifest/剪枝，不污染真账 */
function selfCheck() {
  const os = require('os');
  const t = [];
  function ck(name, fn) { try { t.push({ name: name, ok: !!(typeof fn === 'function' ? fn() : fn) }); } catch (e) { t.push({ name: name, ok: false, why: String(e && e.message || e) }); } }
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-books-'));
  const tf = path.join(d, 'total.jsonl'), pf = path.join(d, 'proj.jsonl');

  /* 2026-11-26：原写死===10，新加四册（工作/修红/能力/调查）就假红——判据不许钉死册数，
     改核"必备册都在 + SUBS 自身自洽"。 */
  ck('子账映射齐全（无死角；册数现算不写死）', Object.keys(SUBS).length >= 10
    && ['work-report', 'audit-recheck', 'audit-state', 'work-log', 'repair-log',
      'capability-log', 'investigation'].every(function (k) { return !!SUBS[k]; })
    && Object.keys(SUBS).every(function (k) { return !!SUBS[k].name && !!SUBS[k].who; }));

  ck('运行账保留同毫秒的各次调用，显式重号仍可见',()=>{
    const file=path.join(d,'suite-runlog.jsonl');
    const raw={at:'2026-12-22T07:06:10.896Z',file:'local/check',ms:0,result:'red'};
    const named={...raw,id:'suite-runlog:explicit'};
    fs.writeFileSync(file,[raw,raw,named,named].map(r=>JSON.stringify(r)).join('\n')+'\n');
    const ids=()=>read({file}).map(r=>r.id);
    const first=ids();
    fs.appendFileSync(file,JSON.stringify(raw)+'\n');
    const next=ids();
    fs.unlinkSync(file);
    return first.length===4 && first[0]!==first[1] && first[2]===named.id && first[3]===named.id &&
      next.length===5 && first.every((v,i)=>v===next[i]) && !first.includes(next[4]);
  });

  ck('夹具 append 落单文件+投影且归一', (function () {
    const row = { at: new Date().toISOString(), ok: false, machine: 'x', phase: 'p', signals: [] };
    const r = append('work-report', row, { totalFile: tf, file: pf });
    const tot = readRows(tf), proj = readRows(pf);
    return r.ok && tot.length === 1 && proj.length === 1
      && tot[0].sub === 'work-report' && tot[0].kind === '问题' && tot[0].raw.machine === 'x';
  })());

  ck('夹具出口零污染真册/真投影', (function () {
    const cf = path.join(d, 'cf.jsonl');
    const row = { at: new Date().toISOString(), ok: true, machine: 'probe', phase: path.basename(d) };
    const id = normalize('work-report', row).id;
    const result = append('work-report', row, { file: cf });
    return result.ok && readRows(cf).length === 1
      && !read({ sub: 'work-report' }).some(record => record.id === id)
      && !readRows(path.join(ROOT, SUBS['work-report'].old)).some(record => record.phase === row.phase);
  })());

  ck('主册写入失败时不写旧投影，恢复后两个读口同笔可见', (function () {
    const root = path.join(d, 'projection-after-primary');
    const primary = path.join(root, 'docs/_机器账本/_总账.jsonl');
    const projection = path.join(root, SUBS['work-report'].old);
    const row = { at: new Date().toISOString(), machine: 'projection-order' };
    fs.mkdirSync(primary, {recursive:true});
    const failure = append('work-report', row, {root});
    if (failure.ok || failure.totalOk || fs.existsSync(projection)) return false;
    fs.rmdirSync(primary);
    const recovery = append('work-report', row, {root});
    return recovery.ok && readRows(primary).length === 1 && readRows(projection).length === 1
      && JSON.stringify(readRows(primary)[0].raw) === JSON.stringify(readRows(projection)[0]);
  })());

  ck('进化和召唤的只读投影可复原。中断仅补同一原件一次，保留权限和主册', ()=>{
    for (const sub of ['evolution','summon']) {
      const root=path.join(d,sub), file=path.join(root,SUBS[sub].old);
      const primary=path.join(root,'docs/_机器账本/_总账.jsonl');
      const row={at:new Date().toISOString(),project:'p',taskId:'t',stage:'cut',runId:'one',
        ...(sub==='evolution'?{kind:'workflow-evolution'}:{source:'workflow'})};
      ensureDir(file);
      fs.writeFileSync(file,'{}\n');
      fs.chmodSync(file,0o444);
      const locked=()=>!(fs.statSync(file).mode & 0o200);
      if (!append(sub,row,{root}).ok || !locked() || readRows(file).length!==2) return false;
      const next={...row,runId:'two'};
      if (!append(sub,next,{root,noProject:true}).ok) return false;
      const before=fs.readFileSync(primary);
      if (restoreProjection(sub,{...next,stage:'other'},{root}).ok || restoreProjection(sub,{...next,code:0},{root}).ok) return false;
      if (!restoreProjection(sub,next,{root}).ok || !restoreProjection(sub,next,{root}).reused || !locked()
          || readRows(file).length!==3 || !fs.readFileSync(primary).equals(before)) return false;
    }
    return true;
  });

  ck('排障收工在只读投影下保留权限。断后只补同轮同阶段原件，不能补异文', ()=>{
    const sub='work-report', root=path.join(d,'read-only-report'), file=path.join(root,SUBS[sub].old);
    const primary=path.join(root,'docs/_机器账本/_总账.jsonl');
    const row={at:new Date().toISOString(),machine:'debug',runId:'debug-0123456789',phase:'daily-pending',ok:false};
    ensureDir(file);fs.writeFileSync(file,'');fs.chmodSync(file,0o444);
    if (!append(sub,row,{root}).ok || fs.statSync(file).mode&0o200) return false;
    const verified={...row,phase:'daily-verified',ok:true};
    if(!append(sub,verified,{root,noProject:true}).ok)return false;
    const original=fs.readFileSync(primary);
    return !restoreProjection(sub,{...verified,ok:false},{root}).ok && restoreProjection(sub,verified,{root}).ok
      && restoreProjection(sub,verified,{root}).reused && readRows(file).length===2
      && !(fs.statSync(file).mode&0o200) && fs.readFileSync(primary).equals(original);
  });

  ck('能力信号恢复须有唯一原件及匹配的记忆身份，拒绝串号与伪造',()=>{
    const sub='work-report', root=path.join(d,'memory-projection');
    const row={machine:'machine-memory',phase:'write',runId:'capgap-a0123456789b',at:new Date().toISOString(),ok:false,
      signals:[{kind:'capability-gap',text:'机器记忆 a0123456789b：验证主册中断'}]};
    const wrong={...row,runId:'capgap-b0123456789a'};
    if(!append(sub,row,{root,noProject:true}).ok|| !append(sub,wrong,{root,noProject:true}).ok)return false;
    return !restoreProjection(sub,wrong,{root}).ok && !restoreProjection(sub,{...row,ok:true},{root}).ok
      && restoreProjection(sub,row,{root}).ok && restoreProjection(sub,row,{root}).reused
      && readRows(path.join(root,SUBS[sub].old)).length===1;
  });

  ck('硬链接不可补写，同一接单的异文不可覆盖', ()=>{
    const root=path.join(d,'links'), file=path.join(root,SUBS.evolution.old);
    const other=path.join(root,'other.jsonl');
    const row={at:new Date().toISOString(),kind:'workflow-evolution',project:'p',taskId:'t',stage:'cut',runId:'one'};
    ensureDir(file);
    fs.writeFileSync(other,'{}\n');
    fs.linkSync(other,file);
    const failed=append('evolution',row,{root});
    if (failed.ok || !failed.totalOk || restoreProjection('evolution',row,{root}).ok || readRows(other).length!==1) return false;
    fs.unlinkSync(file);
    appendLine(file,{...row,code:0});
    return !restoreProjection('evolution',row,{root}).ok && readRows(file).length===1;
  });

  ck('backfill 幂等（同 hash 不重复）', (function () {
    const b1 = backfill({ totalFile: tf, dir: d });
    const before = readRows(tf).length;
    backfill({ totalFile: tf, dir: d });
    return b1.ok && readRows(tf).length === before;
  })());

  ck('read 按 sub/近窗/未结过滤', (function () {
    const now = new Date().toISOString();
    append('evolution', { at: now, action: 'heal', verdict: 'red' }, { totalFile: tf, noProject: true });
    append('summon', { at: now, summon: 'x' }, { totalFile: tf, noProject: true });
    return read({ file: tf, sub: 'evolution' }).length >= 1
      && read({ file: tf, unresolved: true }).some(function (r) { return r.sub === 'summon'; });
  })());

  ck('统一查询 query：关键字/未结/旧资料标记/来源册（真调）', (function () {
    const qdir = path.join(d, 'query-books');
    ensureDir(path.join(qdir, 'x'));
    const old = normalize('summon', { at: '2026-10-01T00:00:00Z', summon: 'OLD-KEY', gate: 'x' });
    const fresh = normalize('summon', { at: new Date().toISOString(), summon: 'NEW-KEY', action: 'ack' });
    fs.writeFileSync(path.join(qdir, 'summon.jsonl'),
      [old, fresh].map(function (r) { return JSON.stringify(r); }).join('\n') + '\n');
    const hit = query({ dir: qdir, sub: 'summon', match: 'OLD-KEY' });
    const open = query({ dir: qdir, sub: 'summon', unresolved: true });
    return hit.length === 1 && hit[0].旧资料 === true && /OLD-KEY/.test(JSON.stringify(hit[0].raw))
      && open.length === 1 && open[0].id === old.id;
  })());

  ck('业务身份 bizId：source 差异不造成重复', (function () {
    const row = { at: '2026-01-01T00:00:00Z', path: 'x', action: 'pending' };
    return bizId('pending-close', row) === bizId('pending-close', Object.assign({ source: 'backfill' }, row));
  })());

  ck('全量整合 integrate：dry-run 不写盘、报告含补缺/重复', (function () {
    const shadowRoot = path.join(d, 'integrate-preview');
    const book = path.join(shadowRoot, 'docs/_机器账本/册/summon.jsonl');
    const original = path.join(shadowRoot, SUBS.summon.old);
    const raw = { at: '2026-12-01T00:00:00Z', summon: 'unfiled' };
    const duplicate = JSON.stringify(normalize('summon', { ...raw, summon: 'in-book' })) + '\n';
    const projected = JSON.stringify(raw) + '\n';
    ensureDir(book);
    ensureDir(original);
    fs.writeFileSync(book, duplicate + duplicate, 'utf8');
    fs.writeFileSync(original, projected, 'utf8');
    const cp = require('node:child_process');
    const probe = 'process.stdout.write(JSON.stringify(require(process.argv[1]).integrate()));';
    const out = cp.spawnSync(process.execPath, ['-e', probe, __filename], {
      env: { ...process.env, TENONRAIL_CLEAN_GIT_ROOT: shadowRoot },
      encoding: 'utf8',
    });
    if (out.status !== 0) return false;
    const report = JSON.parse(out.stdout);
    return report.ok && report.apply === false && report.待补 === 1 && report.册内重复 === 1
      && fs.readFileSync(book, 'utf8') === duplicate + duplicate
      && fs.readFileSync(original, 'utf8') === projected;
  })());

  ck('回填保留两条来源，重复执行不再入册', (function () {
    const shadow = path.join(d, 'backfill-preserves-source');
    const old = path.join(shadow, SUBS['pending-close'].old);
    ensureDir(path.join(shadow, 'docs/_机器账本/.fixture'));
    ensureDir(old);
    const raw = { at: '2026-12-02T00:00:00Z', path: 'scripts/example.cjs' };
    const records = [{ ...raw, source: 'left' }, { ...raw, source: 'right' }];
    records.forEach(row => appendLine(old, row));
    const probe = 'const b=require(process.argv[1]);console.log(JSON.stringify({first:b.backfill(),next:b.backfill(),rows:b.read({sub:"pending-close"})}));';
    const out = require('node:child_process').spawnSync(process.execPath, ['-e', probe, __filename], {
      env: { ...process.env, TENONRAIL_CLEAN_GIT_ROOT: shadow }, encoding: 'utf8',
    });
    if (out.status !== 0) return false;
    const { first, next, rows } = JSON.parse(out.stdout);
    return first.added === 2 && next.added === 0 && new Set(rows.map(row => row.id)).size === 2
      && rows.map(row => row.raw.source).join(',') === 'left,right' && rows.every(row => row.source === 'backfill');
  })());

  ck('manifest 登记卡：每册含册文件/规范/检索/旧路径（册数现算）', (function () {
    const c = catalog({ rows: [normalize('summon', { at: '2026-11-01T00:00:00Z', summon: 'x' })] });
    const card = c.卡片.filter(function (x) { return x.id === 'summon'; })[0];
    return c.生成方式 === 'manifest' && c.分册数 === Object.keys(SUBS).length && card.条数 === 1
      && /册\/summon\.jsonl/.test(card.册文件) && /read summon/.test(card.检索)
      && /旧路径/.test(JSON.stringify(card));
  })());

  ck('物理分册路径：每册独立文件（非单文件）', (function () {
    const p1 = bookFile('work-report'), p2 = bookFile('machine-write');
    return p1 !== p2 && /册[\\/]work-report\.jsonl$/.test(p1) && /册[\\/]machine-write\.jsonl$/.test(p2);
  })());

  ck('探针的自检与重复登记均保留历史账，普通 API 拒绝直接写探针', () => {
    const root = path.join(d, 'probe-project');
    const lib = path.join(root, 'scripts', 'lib');
    const shelf = path.join(root, 'docs', '_机器账本', '册');
    fs.mkdirSync(lib, { recursive: true });
    fs.mkdirSync(shelf, { recursive: true });
    require('../../regression/lib/fixture-tree.cjs').copyRuntime(path.resolve(__dirname,'../..'),root,[
      'scripts/lib/tenonrail-probe-watch.cjs','scripts/lib/tenonrail-machine-books.cjs','scripts/lib/tenonrail-console-gate.cjs'
    ]);
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:TENONRAIL_|GIT_)/i.test(key)));
    const probe = path.join(lib, 'tenonrail-probe-watch.cjs');
    const test = () => require('node:child_process').spawnSync(process.execPath, [probe, '--self-check'], { cwd: root, env, encoding: 'utf8' });
    const book = path.join(shelf, 'probe-watch.jsonl');
    if (test().status !== 0 || fs.existsSync(book)) return false;
    const history = [
      {symptom:'已有症状', probe:'old'},
      {symptom:'__selftest_123', probe:'__probe__', commit:'__selftest__'},
      {symptom:'来自现场', probe:'__probe__'},
    ].map(row => JSON.stringify(row)).join('\n');
    fs.writeFileSync(book, history);
    const action = [
      "const book = require('./scripts/lib/tenonrail-machine-books.cjs'), gate = require('./scripts/lib/tenonrail-console-gate.cjs');",
      "const args = ['probe-watch','--add','--symptom=隔离症状','--probe='+process.argv[2]];",
      "const id = 'probe-' + require('node:crypto').randomUUID();",
      "const grant = { ...gate.actionEnv(process.cwd(), id, 'lib/tenonrail-machine-books', args), TENONRAIL_CONSOLE_RUNID:id };",
      "(async()=>{const result = process.argv[1] === 'direct' ? book.append('probe-watch', {}) : (await book.maintenance(args,grant)).result;",
      "console.log(JSON.stringify({result, rows:book.probeWatchRows()}));})().catch(e=>{console.error(e.message);process.exitCode=1;});",
    ].join('\n');
    const send = (mode,probe='fresh') => {
      const child = require('node:child_process').spawnSync(process.execPath, ['-e',action,mode,probe], {cwd:root,env,encoding:'utf8'});
      if (child.status !== 0) throw Error(child.stderr || '探针隔离复验失败');
      return JSON.parse(child.stdout);
    };
    if (send('direct').result.ok || fs.readFileSync(book, 'utf8') !== history) return false;
    const first = send('authorized').result, bytes = fs.readFileSync(book), stamp = fs.statSync(book).mtimeMs;
    const {result:again, rows} = send('authorized');
    const unchanged=test().status===0 && fs.readFileSync(book).equals(bytes) && fs.statSync(book).mtimeMs===stamp;
    const different=send('authorized','other'), repeated=send('authorized');
    return unchanged && different.result.added && repeated.result.added
      && repeated.rows.filter(row=>row.symptom==='隔离症状').map(row=>row.probe).join(',')==='fresh,other,fresh'
      && bytes.toString('utf8').startsWith(history+'\n')
      && first.added && !again.added && first.id === again.id && first.runId === again.runId
      && rows.length === 3 && rows.some(row => row.symptom === '来自现场');
  });

  ck('维护动作在读取旧账和写入目录之前验证派发凭据', (()=>{
    try { maintenance(['catalog','--write'],{}); return false; } catch(error) { return error.message.includes('[BLOCKED]'); }
  })());
  ck('分区剪枝：read(sub) 只读该册文件集', (function () {
    const f = bookFiles('audit-fix');
    return Array.isArray(f) && f.every(function (x) { return x.indexOf('audit-fix') >= 0; });
  })());

  ck('滚动：册超阈值按月分片；夹具永不滚动', (function () {
    /* 造一个真实存在的册文件 + 1 字节阈值，验滚动分支确实命中 */
    const bigBook = path.join(d, '册', 'probe.jsonl');
    ensureDir(bigBook);
    fs.writeFileSync(bigBook, 'x');
    const forced = currentFile(bigBook, 1, path.join(d, '册', 'probe'), true);
    const fixture = currentFile(path.join(d, 'x.jsonl'), 1, d);
    return forced.rotated === true && /^\d{4}-\d{2}\.jsonl$/.test(path.basename(forced.file))
      && fixture.rotated === false;
  })());

  ck('滚动阈值可配且默认20MB', ROTATE_BYTES === 20 * 1024 * 1024
    || /^\d+$/.test(String(process.env.TENONRAIL_BOOKS_ROTATE_BYTES || '')));

  try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {}
  /* 2026-12-20 主人令：账有唯一正路——不许脚本自己 fs 写账本目录的 jsonl。
     扫 scripts/ 下所有 .cjs 的源码，找 appendFileSync/writeFileSync 直接写
     docs/_机器账本/ 或 docs/plan-exec/ 下 .jsonl 的调用。已知夹具/快照件白名单。 */
  ck('账唯一正路：无脚本绕过 books 直接写账本 jsonl', (function () {
    const allow = new Set(['tenonrail-machine-books.cjs', 'tenonrail-package.cjs',
      'tenonrail-selfcheck-lint.cjs', 'tenonrail-machine-ledger.cjs', 'tenonrail-release-guardian.cjs']);
    const bad = [];
    const dirs = [path.join(ROOT, 'scripts'), path.join(ROOT, 'scripts', 'lib')];
    const direct = /(?:appendFileSync|writeFileSync)\s*\([^)]*?(?:docs\/_机器账本|docs\/plan-exec)[^)]*?\.jsonl/i;
    for (const dir of dirs) {
      let names = [];
      try { names = fs.readdirSync(dir); } catch (e) { continue; }
      for (const name of names) {
        if (!/\.cjs$/.test(name) || allow.has(name)) continue;
        let src = '';
        try { src = fs.readFileSync(path.join(dir, name), 'utf8'); } catch (e) { continue; }
        if (direct.test(src)) bad.push(name);
      }
    }
    return bad.length === 0 ? true : (t.push({ name: '  绕过账正路的件', ok: false, why: bad.join(',') }), false);
  })());

  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

// 固定账由账本馆派发后从本项目现算，只发布完整报告。
function publishSuiteReads(args, runId) {
  const match = /^--from=(\.tmp-reads\/[a-zA-Z0-9_-]+\.json)$/.exec(args[1]);
  if (!match || !/^--sha256=[a-f0-9]{64}$/.test(args[2])) throw Error('读集须点名本项目录制文件及其 SHA-256');
  const root = fs.realpathSync(LOCAL_ROOT);
  const file = path.join(root,match[1]), target = path.join(root,'regression','suite-labels.json');
  for (const p of [file,target]) {
    if (path.relative(p,fs.realpathSync(p)) || !fs.lstatSync(p).isFile()) throw Error('读集及标签须是本项目普通文件');
  }
  const input = fs.readFileSync(file);
  if (crypto.createHash('sha256').update(input).digest('hex') !== args[2].slice(9)) throw Error('录制文件已变化');
  const dump = JSON.parse(input);
  if (!dump.suites || typeof dump.suites!=='object' || Array.isArray(dump.suites)) throw Error('读集缺少套件映射');
  for (const key of ['suites','read','reads2','productProbes','generated']) {
    const group = dump[key];
    if (group===undefined) continue;
    if (!group || typeof group!=='object' || Array.isArray(group)) throw Error('读集映射无效：'+key);
    for (const [name, paths] of Object.entries(group)) {
      if (Object.hasOwn(Object.prototype,name) || !Array.isArray(paths) || paths.some(p=>
        typeof p!=='string' || !p || p.startsWith('/') || /[\\:\x00-\x1f]/.test(p) || p.split('/').includes('..'))) {
        throw Error('套件或项目相对读路径无效：'+name);
      }
    }
  }
  const temp = target+'.'+crypto.randomUUID()+'.tmp';
  const lock = target+'.reads.lock';
  const fd = fs.openSync(lock,'wx');
  try {
    const original = fs.readFileSync(target,'utf8');
    const existing = JSON.parse(original);
    const unknown=Object.keys(dump.suites).filter(s=>!['(outside)','(unnamed)'].includes(s) && !Object.hasOwn(existing,s));
    if (unknown.length) {
      const shelf=require('../tenonrail-suite-reads.cjs').readShelf();
      if (!shelf || unknown.some(s=>!shelf.includes(s) || Object.hasOwn(Object.prototype,s))) throw Error('录制件含未登记套件');
    }
    const generated=require('../tenonrail-suite-reads.cjs').generate(dump);
    const sorted=Object.fromEntries(Object.entries(generated.labels).sort(([a],[b])=>a<b?-1:a>b?1:0));
    const changed=JSON.stringify(existing)!==JSON.stringify(generated.labels);
    if (changed) {
      const eol=original.includes('\r\n')?'\r\n':'\n';
      fs.writeFileSync(temp,JSON.stringify(sorted,null,2).replaceAll('\n',eol)+eol,{flag:'wx',flush:true});
      if (fs.readFileSync(target,'utf8')!==original) throw Error('套件标签已被更新，请基于当前版本重算');
      fs.renameSync(temp,target);
    }
    return {runId, path:'regression/suite-labels.json', changed};
  } finally {
    fs.closeSync(fd);
    try { fs.rmSync(temp,{force:true}); } finally { fs.unlinkSync(lock); }
  }
}

// 提案只读这两册及其月份分片，缺册与坏账分别处理。
function proposalBookRows(sub) {
  if (!['repair-log','evolution'].includes(sub)) throw Error('未知提案来源');
  return localLedgerRows(sub);
}

function localLedgerRows(sub) {
  const dir=localLedgerDirectory(false);
  if (!dir) return [];
  const main=path.join(dir,sub+'.jsonl'), shard=path.join(dir,sub);
  const files=[];
  if (fs.lstatSync(main,{throwIfNoEntry:false})) files.push(main);
  const stat=fs.lstatSync(shard,{throwIfNoEntry:false});
  if (stat) {
    if (!stat.isDirectory() || path.relative(shard,fs.realpathSync(shard))) throw Error('账册的月片目录无效');
    for (const name of fs.readdirSync(shard).sort()) {
      if (/^\d{4}-\d{2}\.jsonl$/.test(name)) files.push(path.join(shard,name));
    }
  }
  const rows=[];
  for (const file of files) {
    if (!fs.lstatSync(file).isFile() || path.relative(file,fs.realpathSync(file))) throw Error('账册来源路径无效');
    const result=inspectRows(file);
    if (result.readError || result.damagedLines.length) throw Error('账册不可完整读取：'+file);
    for (const row of result.rows) rows.push(row);
  }
  return rows;
}

function localLedgerDirectory(create) {
  let dir=fs.realpathSync(LOCAL_ROOT);
  for (const name of ['docs','_机器账本','册']) {
    dir=path.join(dir,name);
    let stat=fs.lstatSync(dir,{throwIfNoEntry:false});
    if (!stat) {
      if (!create) return null;
      try { fs.mkdirSync(dir); } catch (error) { if (error.code!=='EEXIST') throw error; }
      stat=fs.lstatSync(dir);
    }
    if (!stat.isDirectory() || path.relative(dir,fs.realpathSync(dir))) throw Error('账册不在本项目');
  }
  return dir;
}

function probeWatchRows() {
  return localLedgerRows('probe-watch').map(row=>row.raw && typeof row.raw==='object' && !row.symptom ? {...row.raw,id:row.id,at:row.raw.at || row.at} : row)
    .filter(row=>!(row.probe==='__probe__' && row.commit==='__selftest__' && /^__selftest_\d+$/.test(row.symptom)))
    .sort((a,b)=>(Date.parse(a.at) || 0)-(Date.parse(b.at) || 0));
}

function recordProbe(fields,runId) {
  localLedgerDirectory(true);
  const prior=probeWatchRows().filter(row=>row.symptom===fields.symptom).at(-1);
  if (prior && ['probe','commit','note'].every(k=>(prior[k] || '')===fields[k])) return {added:false,at:prior.at,runId:prior.runId || null,id:prior.id || null};
  const card=fs.lstatSync(CATALOG,{throwIfNoEntry:false});
  if (card && (!card.isFile() || path.relative(CATALOG,fs.realpathSync(CATALOG)))) throw Error('探针账登记目录无效');
  const row={...fields,at:new Date().toISOString(),runId};
  const result=appendRecord('probe-watch',row);
  if (!result.ok) throw Error('探针登记未写入');
  return {added:true,at:row.at,runId,id:result.id};
}

// 持有本次派发后只从本项目修红账生成。旧册和月片中的同类提案均计入判重。
function publishRegressionProposals(hours,runId) {
  const {proposals}=require('../tenonrail-regression-from-bug.cjs').scan(hours);
  if (!proposals.length) return {runId, proposed:0, added:0};
  const dir=path.join(LOCAL_ROOT,'docs','_机器账本','册');
  if (path.relative(path.join(fs.realpathSync(LOCAL_ROOT),'docs','_机器账本','册'),fs.realpathSync(dir))) throw Error('进化账不在本项目');
  const lock=path.join(dir,'.regression-proposals.lock');
  const fd=fs.openSync(lock,'wx');
  try {
    fs.writeFileSync(fd,JSON.stringify({pid:process.pid,runId}),{flush:true});
    const known=new Set();
    for (const row of proposalBookRows('evolution')) {
      if (row.who==='tenonrail-regression-from-bug' && row.kind==='proposal' && row.raw?.class) known.add(row.raw.class);
    }
    const destination=currentFile(bookFile('evolution'),ROTATE_BYTES,bookShardDir('evolution'),true).file;
    const catalog=fs.lstatSync(CATALOG,{throwIfNoEntry:false});
    if (catalog && (!catalog.isFile() || path.relative(CATALOG,fs.realpathSync(CATALOG)))) throw Error('档案目录的路径无效');
    let added=0;
    for (const proposal of proposals) {
      if (known.has(proposal.class)) continue;
      const row={at:new Date().toISOString(),sub:'evolution',subName:SUBS.evolution.name,who:'tenonrail-regression-from-bug',
        kind:'proposal',id:'evol-regcase-'+crypto.createHash('sha256').update(proposal.class).digest('hex'),
        what:'回归用例提案：'+proposal.class+'｜'+proposal.proposal,outcome:'提案入账（走写稿机正路落判据，不自动加闸）',
        unresolved:false,runId,raw:proposal};
      if (!appendLine(destination,row)) throw Error('进化账写入失败：'+proposal.class);
      bumpManifest(row,destination);
      added++;
    }
    return {runId,proposed:proposals.length,added};
  } finally { try { fs.closeSync(fd); } finally { fs.unlinkSync(lock); } }
}

function publishPreventionAudit(strict, runId) {
  const release = require('./tenonrail-release-write-guard.cjs').check();
  if (release.blocked) throw Error(release.why);
  const audit = require('../tenonrail-prevention-audit.cjs');
  const rel = 'regression/manifests/prevention-audit.json';
  const output = path.join(LOCAL_ROOT, rel);
  const dir = path.dirname(output);
  if (path.relative(path.join(fs.realpathSync(LOCAL_ROOT), 'regression', 'manifests'), fs.realpathSync(dir))) {
    throw Error('防红审计账必须位于本项目的登记目录');
  }
  const prior = fs.lstatSync(output, {throwIfNoEntry:false});
  if (prior && !prior.isFile()) throw Error('防红审计账的目标不是普通文件');
  const {rows, diagnostics} = audit.report(strict);
  if (!rows.length) throw Error('防红审计取不到任何登记类，保留原报告');
  const text = JSON.stringify({at:new Date().toISOString(), rows, diagnostics, runId}, null, 2) + '\n';
  const pending = path.join(dir, '.prevention-audit-' + crypto.randomUUID() + '.tmp');
  const fd = fs.openSync(pending, 'wx');
  try {
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(pending, output);
  } finally {
    try { fs.unlinkSync(pending); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return {path:rel, classes:rows.length, diagnostics:diagnostics.length, sha256:crypto.createHash('sha256').update(text).digest('hex')};
}

function maintenance(args,env) {
  if (args[0]==='token-meter') {
    if (path.relative(fs.realpathSync(LOCAL_ROOT),fs.realpathSync(ROOT))) throw Error('[BLOCKED] 会话字节账不属于本项目');
    return require('../tenonrail-token-meter.cjs').recordAuthorized(args,env);
  }
  if (args[0]==='task-usage') {
    if (path.relative(fs.realpathSync(LOCAL_ROOT),fs.realpathSync(ROOT))) throw Error('[BLOCKED] 运行账不属于本项目');
    return require('./tenonrail-task-readings.cjs').importAuthorized(args,env);
  }
  if (args[0]==='reads-clear') {
    if (path.relative(fs.realpathSync(LOCAL_ROOT),fs.realpathSync(ROOT))) throw Error('[BLOCKED] 读集标签不属于本项目');
    return require('../tenonrail-reads-clear.cjs').publish(args,env);
  }
  if (args.length===2 && args[0]==='handover' && args[1]==='--ledger-write') {
    if (path.relative(fs.realpathSync(LOCAL_ROOT),fs.realpathSync(ROOT))) throw Error('[BLOCKED] 交接原件不属于本项目');
    return require('../tenonrail-handover.cjs').publishLedger(env).then(result=>({runId:env.TENONRAIL_CONSOLE_RUNID,result}));
  }
  if (args.length===2 && args[0]==='api-dialect-baseline' && args[1]==='--write') {
    if (path.relative(fs.realpathSync(LOCAL_ROOT),fs.realpathSync(ROOT))) throw Error('[BLOCKED] 方言基线不属于本项目');
    return require('../tenonrail-api-dialect-baseline.cjs').writeBaseline(env).then(result=>({runId:env.TENONRAIL_CONSOLE_RUNID,result}));
  }
  if (JSON.stringify(args) === '["docs-steward","--archive-drafts","--apply"]') {
    if (path.relative(fs.realpathSync(LOCAL_ROOT),fs.realpathSync(ROOT))) throw Error('[BLOCKED] 归档索引不属于本项目');
    return require('../tenonrail-docs-steward.cjs').archiveDrafts(true,env).then(result=>({runId:env.TENONRAIL_CONSOLE_RUNID,result}));
  }
  if (args[0]==='task-sheet') {
    if (path.relative(fs.realpathSync(LOCAL_ROOT),fs.realpathSync(ROOT))) throw Error('[BLOCKED] 任务单不属于本项目');
    return require('./tenonrail-task-sheet.cjs').runAuthorized(args.slice(1),env);
  }
  // 旧账与目的册均由本模块点名。维护命令不能携带覆盖项目或输出路径的参数。
  if (args[0] === 'queue' || args[0] === 'queue-next') {
    if (path.relative(fs.realpathSync(LOCAL_ROOT),fs.realpathSync(ROOT))) throw Error('队列归属与当前项目不符');
    const [which,...rest]=args;
    const id=s=>typeof s==='string' && s.trim().length>0 && !/[\x00-\x1f/\\]/.test(s)
      && !Object.hasOwn(Object.prototype,s);
    const ids=s=>typeof s==='string' && s.split(',').map(x=>x.trim()).every(id);
    const allowed=which==='queue-next' ? rest.length===1 && rest[0]==='--write' :
      require('../tenonrail-queue.cjs').acceptsTicketAction(rest)
      || rest[0]==='--slots' && rest.length===2 && /^[1-9]\d*$/.test(rest[1])
      || rest[0]==='--mark' && id(rest[1]) && ['done','ready','blocked','cutting','pending','dispatched'].includes(rest[2])
        && (rest[2]==='dispatched' ? rest.length===4 && rest[3].startsWith('--session=') && id(rest[3].slice(10)) : rest.length===3)
      || rest[0]==='--prioritize' && rest.length===2 && ids(rest[1])
      || rest.length===1 && rest[0].startsWith('--prioritize=') && ids(rest[0].slice('--prioritize='.length));
    if (!allowed) throw Error('未登记的队列写动作或参数');
    const producer=which==='queue-next'?require('../tenonrail-queue-next.cjs'):require('../tenonrail-queue.cjs');
    producer.runCommand(rest,env);
    return {runId:env.TENONRAIL_CONSOLE_RUNID,action:which};
  }
  const action = JSON.stringify(args);
  const actions = new Map([
    ['["prevention-audit","--write"]',()=>publishPreventionAudit(false,env.TENONRAIL_CONSOLE_RUNID)],
    ['["prevention-audit","--write","--require-eliminated"]',()=>publishPreventionAudit(true,env.TENONRAIL_CONSOLE_RUNID)],
    ['["init"]',writeCatalog], ['["catalog","--write"]',writeCatalog], ['["--catalog","--write"]',writeCatalog],
    ['["backfill"]',backfill], ['["split"]',splitLegacy], ['["integrate","--apply"]',()=>integrate({apply:true})],
  ]);
  if (args[0]==='probe-watch' && args[1]==='--add') {
    const fields={symptom:'',probe:'',commit:'',note:''}, seen=new Set();
    for (const arg of args.slice(2)) {
      const match=/^--(symptom|probe|commit|note)=(.+)$/u.exec(arg);
      if (!match || seen.has(match[1]) || /[\x00-\x1f]/.test(match[2]) || match[2].length>500) throw Error('探针字段无效或重复');
      seen.add(match[1]);fields[match[1]]=match[2].trim();
    }
    if (!fields.symptom || !fields.probe || fields.note.length>200) throw Error('探针需要症状和名称，备注最多 200 字');
    if (fields.commit && !/^[a-f0-9]{7,64}$/i.test(fields.commit)) throw Error('探针提交号无效');
    actions.set(action,()=>recordProbe(fields,env.TENONRAIL_CONSOLE_RUNID));
  }
  if (args[0]==='regression-proposals' && args[1]==='--write' && (args.length===2 ||
      args.length===3 && /^--hours=[1-9]\d{0,5}$/.test(args[2]))) {
    actions.set(action,()=>publishRegressionProposals(args[2]?Number(args[2].slice(8)):0,env.TENONRAIL_CONSOLE_RUNID));
  }
  if (args[0]==='suite-reads' && args.length===4 && args[3]==='--apply') actions.set(action,()=>publishSuiteReads(args,env.TENONRAIL_CONSOLE_RUNID));
  if (args[0] === 'memory-index' && args[1] === '--add') {
    const fields = {};
    for (const flag of args.slice(2)) {
      const match = /^--(topic|where|keywords|kind|note)=(.+)$/s.exec(flag);
      if (!match || Object.hasOwn(fields,match[1])) throw Error('索引字段不合法或重复');
      fields[match[1]] = match[2];
    }
    if (!fields.topic?.trim() || !fields.where?.trim()) throw Error('索引登记须给出主题和查找位置');
    actions.set(action,()=>require('./tenonrail-memory-index.cjs').add(fields));
  }
  if (!actions.has(action)) throw Error('未登记的账本维护动作或参数');
  if (path.relative(fs.realpathSync(LOCAL_ROOT),fs.realpathSync(ROOT))) throw Error('[BLOCKED] 请从账本所属项目的主仓运行维护');
  const grant = require('./tenonrail-console-gate.cjs').enterAction(ROOT,'lib/tenonrail-machine-books',args,env);
  if (!grant.ok) throw Error('[BLOCKED] ' + grant.why);
  const execute=()=>({runId:grant.runId,result:actions.get(action)()});
  if (args[0]==='probe-watch') return require('./tenonrail-deploy-state.cjs').withProjectLock(LOCAL_ROOT,'ledger-probe-watch',execute);
  return execute();
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || '';
  if (cmd==='reads-clear' && argv.includes('--apply') || cmd==='handover' && argv.includes('--ledger-write') || cmd==='api-dialect-baseline' && argv.includes('--write') || cmd==='docs-steward' && argv.includes('--apply') || cmd==='task-sheet' || (cmd==='probe-watch' && argv.includes('--add')) || (cmd==='regression-proposals' && argv.includes('--write')) || (cmd==='suite-reads' && argv.includes('--apply')) || (cmd === 'prevention-audit' && argv.includes('--write')) || ['split','backfill','init'].includes(cmd) || (cmd === 'integrate' && argv.includes('--apply')) ||
      (['catalog','--catalog'].includes(cmd) && argv.includes('--write') && !argv.includes('--json'))) {
    console.error('[BLOCKED] 账本维护由 node scripts/tenonrail-console.cjs 账本馆 <动作> --exec 派发');
    process.exit(7);
  }
  if (cmd === 'integrate') {
    const r = integrate();
    console.log('[账本馆] 全量整合' + (r.apply ? '（已落盘）' : '（dry-run 只读预演，加 --apply 才写）')
      + '：旧账 ' + r.旧账总行 + ' / 已入册 ' + r.已入册 + ' / 待补 ' + r.待补
      + ' / 册内重复 ' + r.册内重复 + (r.apply ? ' / 补入 ' + r.补入 + ' / 去重 ' + r.去重重行 : ''));
    Object.keys(r.按子账).forEach(function (s) {
      const x = r.按子账[s];
      if (x.待补 || x.重复) console.log('  ' + s.padEnd(16) + '旧' + x.旧 + ' 册' + x.册 + ' 待补' + x.待补 + ' 重复' + x.重复);
    });
    process.exit(0);
  }
  if (cmd === 'catalog' || cmd === '--catalog') {
    const c = catalog();
    if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(c, null, 2)); process.exit(0); }
    console.log('[账本馆] 档案目录(manifest O(1))：' + c.分册数 + ' 册 / ' + c.总条数 + ' 条 / 真相源 ' + c.真相源
      + (c.真实条数 != null && c.真实条数 !== c.总条数 ? ' / 实际 ' + c.真实条数 + ' 条（需 catalog --write 重建）' : ''));
    c.卡片.forEach(function (x) {
      console.log('  ' + String(x.id).padEnd(15) + String(x.name).padEnd(8) + String(x.条数).padStart(6) + ' 条 · 未结 '
        + String(x.未结).padStart(5) + ' · ' + x.首条 + '→' + x.末条 + ' · ' + x.册文件);
    });
    console.log('  查某册：node scripts/lib/tenonrail-machine-books.cjs read <册id> [小时]（只读该册＝分区剪枝）');
    process.exit(0);
  }
  if (cmd === 'query') {
    /* 统一查询：query [sub] [关键字] [--unresolved] [--limit=N] [--hours=N]
       不传 hours＝查全历史（含旧资料）。读侧唯一入口。 */
    const pos = argv.slice(1).filter(function (a) { return a.indexOf('--') !== 0; });
    const sub = /^[a-z-]+$/.test(pos[0] || '') && SUBS[pos[0]] ? pos[0] : '';
    const match = sub ? pos[1] : pos[0];
    const lim = (argv.filter(function (a) { return a.indexOf('--limit=') === 0; })[0] || '').split('=')[1];
    const hrs = (argv.filter(function (a) { return a.indexOf('--hours=') === 0; })[0] || '').split('=')[1];
    const rows = query({ sub: sub, match: match, unresolved: argv.indexOf('--unresolved') >= 0,
      limit: lim ? Number(lim) : 30, hours: hrs ? Number(hrs) : 0 });
    console.log('[账本馆] 统一查询：' + (sub || '全册') + (match ? ' / 关键字「' + match + '」' : '') + ' → ' + rows.length + ' 条（真相源=册）');
    rows.forEach(function (x) {
      console.log('  ' + x.at.slice(0, 19) + ' [' + x.kind + '] ' + x.who + ' ' + x.what + ' → ' + x.outcome
        + (x.旧资料 ? ' （旧资料）' : ''));
    });
    process.exit(0);
  }
  if (cmd === 'read') {
    const firstIsHours = /^\d+$/.test(String(argv[1] || ''));
    const sub = firstIsHours ? '' : argv[1];
    const hours = firstIsHours ? Number(argv[1]) : (Number(argv[2]) || 0);
    const r = read({ sub: sub, hours: hours, unresolved: argv.indexOf('--unresolved') >= 0 });
    r.forEach(function (x) { console.log(x.at.slice(0, 19) + ' [' + x.sub + '｜' + x.kind + '] ' + x.who + ' ' + x.what + ' → ' + x.outcome); });
    console.log('（共 ' + r.length + ' 条；' + (sub ? '册 ' + sub : '全册') + '，分区剪枝读取）');
    process.exit(0);
  }
  if (cmd === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.why ? '：' + c.why : '')); });
    process.exit(r.ok ? 0 : 1);
  }
  console.log('账本馆 · 统一写入门面（行业标准：物理分册 + manifest + 分区剪枝）');
  console.log('  node scripts/lib/tenonrail-machine-books.cjs --self-check   判据（夹具隔离）');
  console.log('  node scripts/lib/tenonrail-machine-books.cjs integrate       全量整合旧账进册（预演；实际整合由中控的 账本馆 integrate --apply --exec 派发）');
  console.log('  node scripts/tenonrail-console.cjs 账本馆 split --exec    历史总账幂等拆册（一次性迁移）');
  console.log('  node scripts/tenonrail-console.cjs 账本馆 backfill --exec 旧投影增量回填册（幂等）');
  console.log('  node scripts/lib/tenonrail-machine-books.cjs catalog        档案目录：manifest O(1) 规划');
  console.log('  node scripts/tenonrail-console.cjs 账本馆 catalog --write --exec  重建 manifest（全量对账）');
  console.log('  node scripts/lib/tenonrail-machine-books.cjs read [sub] [h]  读册（按 sub 剪枝，不扫全表）');
  console.log('  node scripts/lib/tenonrail-machine-books.cjs query [sub] [关键字] [--unresolved] [--limit=N]  统一查询（含旧资料）');
  console.log('  node scripts/tenonrail-console.cjs 账本馆 prevention-audit --write [--require-eliminated] --exec  发布本项目全量防红审计报告');
  console.log('  node scripts/tenonrail-console.cjs 账本馆 suite-reads --from=.tmp-reads/<录制件>.json --sha256=<摘要> --apply --exec  写入已录制的读集');
  console.log('  node scripts/tenonrail-console.cjs 账本馆 regression-proposals --write [--hours=N] --exec  从本项目修红账生成回归提案');
  console.log('  node scripts/tenonrail-console.cjs 账本馆 probe-watch --add --symptom=<症状> --probe=<探针名> [--commit=<提交>] [--note=<备注>] --exec  登记探针');
  console.log('  node scripts/tenonrail-console.cjs 账本馆 task-sheet <动作> <任务号> [参数] --exec  记录任务步骤');
  console.log('  门面 API：append() 唯一写入口 / query() 唯一查询口（读写全统一）');
  process.exit(0);
}

module.exports = {
  maintenance, inspectRows, restoreProjection, proposalBookRows, probeWatchRows,
  ROOT: ROOT, TOTAL: TOTAL, CATALOG: CATALOG, SUBS: SUBS,
  BOOK_DIR: BOOK_DIR, bookFile: bookFile, bookFiles: bookFiles, allBookFiles: allBookFiles,
  fpOf: fpOf, bizId: bizId, rawKey: rawKey, normalize: normalize, append: append, backfill: backfill, splitLegacy: splitLegacy,
  integrate: integrate,
  read: read, query: query, currentFile: currentFile, allFiles: allFiles,
  catalog: catalog, writeCatalog: writeCatalog,
  selfCheck: selfCheck,
};

if (require.main === module) main();
