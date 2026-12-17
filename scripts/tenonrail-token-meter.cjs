'use strict';
/**
 * TOKEN-METER · 成本账单计量件（规范 §4.2-725；题面＝docs/wip/_派单-COST-CUTOVER-2026-11-04.txt §八 第 3 节）
 *
 * 每拍/每轮把「跑了哪些命令、各读入多少字节、写出多少字节」记进 jsonl。
 * 这是账单，不是判据：本件不产出任何红绿判定，不接进双门／preflight／五件套／clean，
 * 取不到的数一律打 NA(原因) 并照写这一行，退出码只用于「用法错」（与其它 tenonrail-* 件同一惯例）。
 *
 * 口径只此一家＝scripts/lib/tenonrail-session-trace.cjs 的 contentBytes/billOf，本件只转调，不另算一份字节。
 * 游标写在自己产出的行里（kind=beat 那行的 cursor 字段）⇒ 单文件自含进度，不需要第二份状态文件。
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const trace = require('./lib/tenonrail-session-trace.cjs');

const OUT_DIR_REL = 'docs/plan-exec/成本读数';
const FILE_PREFIX = '_token-meter-';
const MAX_READ_BYTES = 8 * 1024 * 1024;
const PENDING_CAP = 300;
const USAGE = [
  '用法：node scripts/tenonrail-token-meter.cjs --report|--selftest [参数]',
  '  账本馆 --exec token-meter  扫本窗会话件的增量，把这一拍的字节账 append 进 jsonl（写入失败时返回错误）',
  '  --report    汇总当日账单，打印字节/调用分布（只打印，不判定）',
  '  --selftest  夹具反跑三形（正常／半行／缺 result），证「取不到也照写、不退非零」',
  '  --actor <会话短 id>   --root <仓库根>   --date <YYYY-MM-DD>   --top <N>',
  '  --session <会话件绝对路径>   --out-dir <目录>   --max-read <字节>',
  '  --tasks --band=compact|full|off [--project=<项目>] [--task=<任务>] [--run=<ID>] [--json]   单次读取，含进行中任务',
  '  --tasks [--run=<ID>] [--json]   查看最近任务与宿主读数',
  '  --tasks --summary [--task-root=<工程根>] [--json]   查看分工种统计，各指标分别报告实测覆盖数',
  '  账本馆 --exec task-usage --import-task-usage=<JSONL>     导入宿主按任务导出的最终用量，按轮次和样本去重',
  '  '+require('./lib/tenonrail-task-readings.cjs').CLAUDE_USAGE,
  '本件不是闸：不进双门/preflight/五件套/clean；数字取不到打 NA(原因)。',
].join('\n');

function argvGet(args, name) {
  const k = '--' + name;
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i] || '');
    if (a.indexOf(k + '=') === 0) return a.slice(k.length + 1);
    if (a === k) return String(args[i + 1] == null ? '' : args[i + 1]);
  }
  return '';
}

function repoRoot(args) {
  const r = argvGet(args, 'root');
  return r ? path.resolve(r) : path.resolve(__dirname, '..');
}

function today(args) {
  const d = argvGet(args, 'date');
  if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const n = new Date();
  const p2 = function (v) { return (v < 10 ? '0' : '') + v; };
  // 账单按主人的日子分片，不能用 toISOString（本机 UTC+8，凌晨那两拍会被写成"昨天"）
  return n.getFullYear() + '-' + p2(n.getMonth() + 1) + '-' + p2(n.getDate());
}

function billPath(root, args) {
  const dir = argvGet(args, 'out-dir') || path.join(root, OUT_DIR_REL);
  return path.join(dir, FILE_PREFIX + today(args) + '-' + (argvGet(args, 'actor') || 'NA') + '.jsonl');
}

function headShort(root) {
  try {
    return String(execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' })).trim();
  } catch (e) {
    return 'NA(git 取不到)';
  }
}

function findSession(root, args, na) {
  const override = argvGet(args, 'session');
  if (override) {
    if (!fs.existsSync(override)) { na.push('NA(会话件不在盘)'); return null; }
    return { name: path.basename(override), abs: override };
  }
  const q = trace.sessionDir(root);
  if (!q.ok) { na.push('NA(会话目录取不到:' + (q.slug || '') + ')'); return null; }
  const actor = argvGet(args, 'actor');
  const files = trace.listSessions(q.dir);
  if (!files.length) { na.push('NA(会话目录空)'); return null; }
  if (actor) {
    const hit = files.filter(function (f) { return f.name.indexOf(actor) === 0; })[0];
    if (!hit) { na.push('NA(该 actor 没有会话件)'); return null; }
    return hit;
  }
  return files[0];
}

/** 从 offset 读到 EOF（上限 maxBytes），只吃到最后一个整行——半行留给下一拍，不计进本拍。 */
function readSlice(abs, offset, maxBytes, na) {
  let st = null;
  try { st = fs.statSync(abs); } catch (e) { na.push('NA(会话件读不到)'); return { text: '', consumed: 0, size: 0 }; }
  const size = st.size;
  if (offset > size) {
    na.push('NA(游标超过文件长度:' + offset + '>' + size + '⇒当整读)');
    offset = 0;
  }
  const want = Math.min(maxBytes, Math.max(0, size - offset));
  if (want <= 0) return { text: '', consumed: 0, size: size, capped: false };
  const buf = Buffer.alloc(want);
  let fd = -1;
  let got = 0;
  try {
    fd = fs.openSync(abs, 'r');
    got = fs.readSync(fd, buf, 0, want, offset);
  } catch (e) {
    na.push('NA(增量读失败:' + (e && e.message ? e.message : e) + ')');
    return { text: '', consumed: 0, size: size };
  } finally {
    if (fd >= 0) fs.closeSync(fd);
  }
  const raw = buf.slice(0, got);
  const nl = raw.lastIndexOf(0x0a);
  if (nl < 0) {
    na.push('NA(本拍没吃到整行)');
    return { text: '', consumed: 0, size: size, capped: want < size - offset };
  }
  const capped = want < size - offset;
  return { text: raw.slice(0, nl + 1).toString('utf8'), consumed: nl + 1, size: size, capped: capped };
}

/** 上一拍游标：本账单文件最后一条 kind=beat 且同 actor＋同会话件的行。 */
function lastCursor(file, actor, sessionName) {
  if (!fs.existsSync(file)) return { offset: 0, pending: {} };
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return { offset: 0, pending: {} }; }
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const ln = lines[i];
    if (!ln) continue;
    let r = null;
    try { r = JSON.parse(ln); } catch (e) { continue; }
    if (!r || r.kind !== 'beat') continue;
    if (actor && r.actor !== actor) continue;
    if (sessionName && r.session !== sessionName) continue;
    return { offset: Number(r.cursor && r.cursor.offset) || 0, pending: (r.cursor && r.cursor.pending) || {} };
  }
  return { offset: 0, pending: {} };
}

function foldLate(bill, pending) {
  let late = 0;
  const ids = Object.keys(pending || {});
  for (let i = 0; i < ids.length; i++) {
    const hit = (bill.results || []).filter(function (x) { return x && x.toolUseId === ids[i]; })[0];
    if (hit) late += Number(hit.bytes) || 0;
  }
  return late;
}

function nextPending(bill, carried) {
  const out = {};
  let n = 0;
  const ids = Object.keys(carried || {});
  ids.forEach(function (id) {
    const got = (bill.results || []).some(function (x) { return x && x.toolUseId === id; });
    if (!got && n < PENDING_CAP) { out[id] = carried[id]; n++; }
  });
  (bill.openUses || []).forEach(function (u) {
    if (n >= PENDING_CAP) return;
    out[u.id] = { name: u.name, bytes: Number(u.bytes) || 0 };
    n++;
  });
  return out;
}

function runBeat(root, args, strict = false) {
  const na = [];
  const maxBytes = Number(argvGet(args, 'max-read') || '') || MAX_READ_BYTES;
  const actor = argvGet(args, 'actor') || '';
  const sess = findSession(root, args, na);
  const file = billPath(root, args);
  const cur = sess ? lastCursor(file, actor, sess.name) : { offset: 0, pending: {} };
  let slice = { text: '', consumed: 0, size: 0, capped: false };
  let bill = { calls: 0, inBytes: 0, outBytes: 0, assistantBytes: 0, byName: {}, results: [], openUses: [], records: 0, badLines: 0 };
  if (sess) {
    slice = readSlice(sess.abs, cur.offset, maxBytes, na);
    const recs = [];
    const lines = slice.text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i]) continue;
      try { recs.push(JSON.parse(lines[i])); } catch (e) { bill.badLines++; }
    }
    bill.records = recs.length;
    bill = Object.assign(bill, trace.billOf(recs));
    bill.results = bill.results || [];
    bill.openUses = bill.openUses || [];
  }
  const late = foldLate(bill, cur.pending);
  const pending = sess ? nextPending(bill, cur.pending) : cur.pending || {};
  if (slice.capped) na.push('NA(本拍截断在 ' + (cur.offset + slice.consumed) + '/' + slice.size + ' 字节，余下留给下一拍)');
  if (bill.badLines) na.push('NA(坏行跳过 ' + bill.badLines + ' 条)');
  if (!sess) na.push('NA(没有可扫的会话件)');
  const row = {
    t: new Date().toISOString(),
    kind: 'beat',
    actor: actor || (sess ? String(sess.name).replace(/\.jsonl$/i, '') : 'NA'),
    session: sess ? sess.name : 'NA',
    root: root,
    head: headShort(root),
    offset_from: cur.offset,
    offset_to: cur.offset + slice.consumed,
    session_bytes: slice.size,
    records: bill.records,
    calls: bill.calls,
    in_bytes: bill.inBytes,
    out_bytes: bill.outBytes,
    late_in_bytes: late,
    assistant_bytes: bill.assistantBytes,
    by_name: bill.byName,
    na: na,
    cursor: { offset: cur.offset + slice.consumed, pending: pending },
  };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(row) + '\n',{encoding:'utf8',flush:true});
  } catch (e) {
    if(strict)throw e;
    console.log('[账单] 写盘失败：' + (e && e.message ? e.message : e) + '（本件不判红，只报这一格）');
  }
  console.log('[账单] ' + row.t + ' 会话=' + row.session + ' 调用=' + row.calls
    + ' 读入=' + row.in_bytes + 'B 写出=' + row.out_bytes + 'B 助手正文=' + row.assistant_bytes + 'B'
    + ' 游标=' + row.offset_from + '→' + row.offset_to + ' 挂起配对=' + Object.keys(pending).length
    + (na.length ? ' NA=' + na.join('；') : ''));
  console.log('[账单] 落点=' + file);
  return 0;
}

function runReport(root, args) {
  const dir = argvGet(args, 'out-dir') || path.join(root, OUT_DIR_REL);
  const top = Number(argvGet(args, 'top') || '') || 10;
  if (!fs.existsSync(dir)) {
    console.log('[分布] NA(账单目录不存在：' + dir + ')——本件落地前的拍没有读数，不折算成钱或百分比（派单 §五.10）');
    return 0;
  }
  const day = today(args);
  const rows = [];
  fs.readdirSync(dir).forEach(function (n) {
    if (n.indexOf(FILE_PREFIX + day) !== 0 || !/\.jsonl$/i.test(n)) return;
    let text = '';
    try { text = fs.readFileSync(path.join(dir, n), 'utf8'); } catch (e) { return; }
    text.split('\n').forEach(function (ln) {
      if (!ln) return;
      try { rows.push(JSON.parse(ln)); } catch (e) { /* 坏行跳过，不算红 */ }
    });
  });
  if (!rows.length) {
    console.log('[分布] NA(' + day + ' 没有账单行)——先跑 node scripts/tenonrail-console.cjs 账本馆 --exec token-meter --actor=<会话短 id>');
    return 0;
  }
  const agg = {};
  let beats = 0, inBytes = 0, outBytes = 0, calls = 0, assistantBytes = 0, naCount = 0;
  rows.forEach(function (r) {
    if (!r || r.kind !== 'beat') return;
    beats++;
    inBytes += Number(r.in_bytes) || 0;
    outBytes += Number(r.out_bytes) || 0;
    calls += Number(r.calls) || 0;
    assistantBytes += Number(r.assistant_bytes) || 0;
    naCount += (r.na || []).length;
    const by = r.by_name || {};
    Object.keys(by).forEach(function (k) {
      const v = by[k] || {};
      if (!agg[k]) agg[k] = { c: 0, i: 0, o: 0 };
      agg[k].c += Number(v.c) || 0;
      agg[k].i += Number(v.i) || 0;
      agg[k].o += Number(v.o) || 0;
    });
  });
  const list = Object.keys(agg).map(function (k) { return [k, agg[k]]; });
  list.sort(function (a, b) { return b[1].i - a[1].i; });
  console.log('[分布] 日=' + day + ' 拍=' + beats + ' 调用=' + calls
    + ' 读入=' + inBytes + 'B 写出(入参)=' + outBytes + 'B 助手正文=' + assistantBytes + 'B NA 格=' + naCount);
  console.log('[分布] 读入最多的前 ' + Math.min(top, list.length) + ' 类命令（字节＝进上下文的返回）：');
  list.slice(0, top).forEach(function (x) {
    console.log('  ' + x[0] + ' 调用=' + x[1].c + ' 读入=' + x[1].i + 'B 入参=' + x[1].o + 'B');
  });
  console.log('[分布] 口径：账单不是判据；字节＝UTF-8 字节，不折算 token／钱（派单 §五.10 与 §八.5）。');
  return 0;
}

function runSelftest(root, args) {
  const os = require('os');
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-selftest-'));
  const sess = path.join(box, 'sess-self.jsonl');
  const use = function (id, name, input, ts) {
    return JSON.stringify({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content: [{ type: 'tool_use', id: id, name: name, input: input }] } });
  };
  const res = function (id, text, ts) {
    return JSON.stringify({ type: 'user', timestamp: ts, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
  };
  const outDir = path.join(box, 'out');
  const lines = [
    use('a1', 'Bash', { command: 'node x.cjs' }, '2026-11-04T02:00:00.000Z'),
    res('a1', 'x'.repeat(1000), '2026-11-04T02:00:01.000Z'),
    use('a2', 'Read', { file_path: 'a.md' }, '2026-11-04T02:00:02.000Z'),
    use('a3', 'Edit', { file_path: 'b.md', new_string: 'y'.repeat(500) }, '2026-11-04T02:00:03.000Z'),
    res('a3', 'ok', '2026-11-04T02:00:04.000Z'),
  ];
  fs.writeFileSync(sess, lines.join('\n') + '\n', 'utf8');
  const actor = 'sess-self';
  const call = function (extra) {
    return runBeat(box,['--actor',actor,'--session',sess,'--out-dir',outDir].concat(extra || []),true);
  };
  const rowsOf = function () {
    const f = path.join(outDir, FILE_PREFIX + today([]) + '-' + actor + '.jsonl');
    if (!fs.existsSync(f)) return [];
    return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  };
  call();
  const first = rowsOf()[rowsOf().length - 1];
  fs.appendFileSync(sess, res('a2', 'z'.repeat(2000), '2026-11-04T02:00:05.000Z') + '\n', 'utf8');
  call();
  const second = rowsOf()[rowsOf().length - 1];
  fs.appendFileSync(sess, '{"type":"assistant","timestamp":"2026', 'utf8');
  call();
  const third = rowsOf()[rowsOf().length - 1];
  call();
  const fourth = rowsOf()[rowsOf().length - 1];
  const checks = [
    ['S1 首拍：三次调用、按名分账（Bash 读入 1000＋Edit 读入 2＝1002）、Edit 入参 536 记进写出，没结果的 a2 挂进游标',
      first && first.calls === 3 && first.in_bytes === 1002 && first.by_name.Bash.i === 1000
        && first.by_name.Edit.o === 536 && first.out_bytes > 0 && !!first.cursor.pending.a2],
    ['S2 结果后到：late_in_bytes 把 a2 的 2000B 折进来，本拍零调用＝不重复计数',
      second && second.calls === 0 && second.late_in_bytes === 2000 && second.in_bytes === 0],
    ['S3 半行不吞：只append了半行 ⇒ 游标不动、调用 0、NA 里点名原因',
      third && third.offset_to === second.offset_to && third.calls === 0 && (third.na || []).length > 0],
    ['S4 幂等：第四拍零调用零字节、游标不动',
      fourth && fourth.calls === 0 && fourth.in_bytes === 0 && fourth.offset_from === fourth.offset_to],
    ['S5 账单不是判据：四拍全部退 0（execFileSync 非 0 会抛，跑到这里就是证据）', rowsOf().length === 4],
    ['S6 体积自限：每拍一行、按命令名聚合，不逐调用刷屏', rowsOf().every(function (r) { return r.kind === 'beat' && !!r.by_name; })],
  ];
  let bad = 0;
  checks.forEach(function (c) {
    if (!c[1]) bad++;
    console.log('[自测] ' + (c[1] ? '通过' : '不通过') + '：' + c[0]);
  });
  try { fs.rmSync(box, { recursive: true, force: true }); } catch (e) { /* 清不掉也只报 */ }
  console.log('[自测] ' + checks.length + ' 项，未通过 ' + bad + ' 项（本件不判红；未通过由开刀轮的套件咬）');
  return 0;
}

async function recordAuthorized(args, env) {
  const root = repoRoot([]);
  const grant = require('./lib/tenonrail-console-gate.cjs').enterAction(root,'lib/tenonrail-machine-books',args,env || {});
  if (!grant.ok) return {ok:false,why:'[BLOCKED] 会话字节采样须经所属项目的中控账本馆'};
  const options = args.slice(1);
  const names = new Set();
  const validators = {
    actor: value => /^[A-Za-z0-9._-]{1,100}$/.test(value),
    session: value => !!value && !/[\x00-\x1f]/.test(value),
    date: value => /^\d{4}-\d{2}-\d{2}$/.test(value),
    'max-read': value => /^[1-9]\d*$/.test(value) && Number(value) <= MAX_READ_BYTES,
  };
  if(args[0]!=='token-meter' || !options.every(option=>{
    const match=/^--([a-z-]+)=(.*)$/.exec(option);
    if(!match || !Object.hasOwn(validators,match[1]) || names.has(match[1]) || !validators[match[1]](match[2]))return false;
    names.add(match[1]);
    return true;
  })) throw Error('会话采样只接收本项目的 --actor=、--session=、--date= 或 --max-read=');
  const trueRoot=fs.realpathSync(root);
  return require('./lib/tenonrail-deploy-state.cjs').withProjectLock(trueRoot,'token-meter',()=>{
    for(const rel of ['docs','docs/plan-exec',OUT_DIR_REL]){
      const p=path.join(trueRoot,rel),stat=fs.lstatSync(p,{throwIfNoEntry:false});
      if(stat && (!stat.isDirectory() || path.relative(p,fs.realpathSync(p))))throw Error('[BLOCKED] 字节账目录不属于本项目');
    }
    const bill=billPath(trueRoot,options),info=fs.lstatSync(bill,{throwIfNoEntry:false});
    if(info && (!info.isFile() || path.relative(bill,fs.realpathSync(bill))))throw Error('[BLOCKED] 字节账须为本项目的普通文件');
    if(info && info.size){
      const fd=fs.openSync(bill,'r'),byte=Buffer.alloc(1);
      try{
        if(fs.readSync(fd,byte,0,1,info.size-1)!==1||byte[0]!==10)throw Error('字节账末尾未完成，保留原件');
      }finally{fs.closeSync(fd);}
    }
    const result=runBeat(trueRoot,options,true);
    return {ok:true,runId:grant.runId,exit:result};
  });
}

async function main() {
  const args = process.argv.slice(2);
  const root = repoRoot(args);
  if (args.some(arg=>/^--beat(?:=|$)/.test(arg))) {
    console.error('[BLOCKED] 请用 node scripts/tenonrail-console.cjs 账本馆 --exec token-meter --actor=<编号>');
    return 7;
  }
  if (args.some(a=>/^--import-(?:task-usage|claude-result)(?:=|$)/.test(a))) {
    console.error('[BLOCKED] 请用 node scripts/tenonrail-console.cjs 账本馆 --exec task-usage 导入本项目的宿主读数。');
    return 7;
  }
  if (args.includes('--tasks')) {
    const readings = require('./lib/tenonrail-task-readings.cjs');
    const runId = argvGet(args, 'run');
    const extra = args.filter(arg => arg.startsWith('--task-root=')).map(arg => arg.slice('--task-root='.length)).filter(Boolean);
    const roots = new Set([root, ...extra].map(base => fs.realpathSync(base)));
    const mode=argvGet(args,'band');
    if(mode || argvGet(args,'task') || argvGet(args,'project')) {
      if(args.includes('--summary')) throw Error('单次任务和窗口汇总分开查询');
      const board=readings.readBoard([...roots],{project:argvGet(args,'project'),taskId:argvGet(args,'task'),runId});
      readings.displayBoard(board,mode||'full',args.includes('--json'));
      return board.current?0:1;
    }
    // 点名时保留同宿主的前后区间用来排除重叠，最后才筛本次派发。
    const raw = [...roots].flatMap(base => readings.tasks(base));
    const tasks = readings.uniqueTasks(raw,{runId});
    if (args.includes('--summary')) {
      const summary = readings.summarizeTasks(tasks);
      if (args.includes('--json')) console.log(JSON.stringify(summary, null, 2));
      else for (const row of summary) {
        console.log(row.kind + ' ' + row.tasks + ' 项 · 耗时中位数 '
          + (row.elapsedMs.median == null ? '缺证' : row.elapsedMs.median + ' ms') + ' · 成本 USD '
          + (row.costUsd.total == null ? '缺证' : row.costUsd.total.toFixed(6))
          + '（' + row.costUsd.observed + '/' + row.tasks + ' 有证）');
      }
      return 0;
    }
    if (args.includes('--json')) console.log(JSON.stringify(tasks, null, 2));
    else {
      const known = (value, unit = '') => value == null ? '缺证' : String(value) + unit;
      if (!tasks.length) console.log('无匹配的直写任务读数');
      for (const task of tasks.slice(-20)) {
        console.log(task.runId + ' ' + task.path
          + ' · 命令耗时 ' + known(task.wallMs, ' ms')
          + ' · Agent 耗时 ' + known(task.host?.agentMs, ' ms')
          + ' · 输入 / 输出 token ' + known(task.host?.inputTokens) + ' / ' + known(task.host?.outputTokens)
          + ' · 成本 USD ' + known(task.host?.costUsd)
          + ' · 施工自证 ' + known(task.directChecks, ' 次')
          + ' · 入库复用 ' + known(task.reuse?.rate == null ? null : (task.reuse.rate * 100).toFixed(1), '%')
          + ' · 判据 ' + known(task.latestTest));
      }
    }
    return 0;
  }
  if (args.indexOf('--selftest') >= 0) process.exit(runSelftest(root, args));
  if (args.indexOf('--report') >= 0) process.exit(runReport(root, args));

  console.log(USAGE);
  process.exit(2);
}

module.exports = { OUT_DIR_REL: OUT_DIR_REL, FILE_PREFIX: FILE_PREFIX, MAX_READ_BYTES: MAX_READ_BYTES, readSlice: readSlice, lastCursor: lastCursor, recordAuthorized, runReport: runReport };

if (require.main === module) main().then(code => { process.exitCode = code; }, error => {
  console.error('[任务读数] ' + error.message);
  process.exitCode = 2;
});
