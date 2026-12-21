#!/usr/bin/env node
'use strict';
/**
 * 架构机 · 工具登记册（2026-11-23，P1-7 的机器化）
 *
 * 为什么要有它：今天的复盘问"为什么 21 个工具没人引用却没人知道"——因为"工具清单"一直是
 * **人写在手册里的表**，加新工具时没有任何机器动作要求登记，于是"新增了但没人跑"这件事
 * 机器从来没见过。判据写在文档里＝靠人记；登记册写成账＋套件，才是机器能力。
 *
 * 用法：
 *   node scripts/tenonrail-console.cjs 造零件 --exec --registry=tools --sync     把当前 scripts/tenonrail-*.cjs 全量写进登记册（新增补、消失标 removed）
 *   node scripts/tenonrail-tool-registry.cjs --check    校验：盘上每个工具都在册、册里每个都在盘上
 *   node scripts/tenonrail-tool-registry.cjs --report   打印"无引用"清单（P1-7 处置对象）
 *
 * 登记册：`regression/manifests/tenonrail-tools.json`
 *   { version, at, tools: { "<rel>": { refs, kind, status, when } } }
 *   kind: core（被代码引用）| fixture（套件夹具）| manual（按需/体检器，必须写 when）
 *   status: active | review（待处置）| removed
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REG_REL = 'regression/manifests/tenonrail-tools.json';
const EXIT = require('./lib/tenonrail-exit-codes.cjs');

function listTools() {
  return fs.readdirSync(path.join(ROOT, 'scripts'))
    .filter(function (f) { return /^tenonrail-.*\.cjs$/.test(f); })
    .map(function (f) { return 'scripts/' + f.replace(/\\/g, '/'); })
    .sort();
}

function refsMap() {
  const out = {};
  const r = cp.spawnSync('git', ['grep', '-lz', '', '--', 'scripts', 'regression', 'docs'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw Error('Git 引用扫描未完成，保留原登记册');
  // NUL 分隔使中文路径不受调用方 core.quotepath 影响。在盘工具由同一清单扫描，
  // 新建工具尚未进入暂存面时，也应计入它对既有工具的引用。
  const files = new Set(String(r.stdout || '').split('\0').filter(Boolean));
  const tools = listTools();
  for (const rel of tools) if (!files.has(rel) && fs.lstatSync(path.join(ROOT,rel)).isFile()) files.add(rel);
  const cache = {};
  /* 登记册自身不算引用（否则每个在册工具都自带 1 处"引用"，永远删不掉）。
     同理排除其它机器产物目录：manifests 下的账、_机器写账.jsonl 这类账本不是调用点。 */
  const SELF_REL = 'regression/manifests/tenonrail-tools.json';
  files.forEach(function (f) {
    if (!/\.(cjs|js|json|md|php)$/.test(f)) return;
    if (f === SELF_REL) return;
    if (/^regression\/manifests\//.test(f)) return;
    if (/^docs\/wip\/_机器写账\.jsonl$/.test(f)) return;
    let txt = '';
    try { txt = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return; }
    cache[f] = txt;
  });
  tools.forEach(function (rel) {
    const base = path.basename(rel, '.cjs');
    let n = 0;
    Object.keys(cache).forEach(function (f) {
      if (f === rel) return;
      if (cache[f].indexOf(base) >= 0) n += 1;
    });
    out[rel] = n;
  });
  return out;
}

function readReg() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, REG_REL), 'utf8')); } catch (e) { return null; }
}

// 已退役暂存口的迁移说明随工具同步和公开意图投影一起更新。不得执行待登记脚本。
function reflectManualUsage(tools) {
  const name='scripts/tenonrail-git-stage-app.cjs';
  const record=tools[name];
  if (!record || record.status!=='active' || record.kind!=='manual') return;
  const file=path.join(ROOT,name);
  if (!fs.existsSync(file)) return;
  const line=/^const usage='([^'\r\n]+)';$/m.exec(fs.readFileSync(file,'utf8'));
  if (line && line[1].includes('此入口只读，不生成暂存清单')) record.when=line[1];
}

// 自动占位有时来自旧钩子把临时文件误收进空提交范围。它从未成为工具，
// 不给它制造退役历史。任何一处无法证明都保留原有退役检查。
function transientRegistration(root, rel, row) {
  if (!/^scripts\/tenonrail-[a-z0-9._-]+\.cjs$/i.test(rel)
      || !row || row.status !== 'active' || row.kind !== 'core' || row.refs !== 1
      || row.when !== '（新登记，待补何时用）' || Object.keys(row).length !== 4
      || fs.lstatSync(path.join(root,rel),{throwIfNoEntry:false})) return false;
  const run = args=>cp.spawnSync('git',args,{cwd:root,windowsHide:true,encoding:'utf8',timeout:30000});
  const matches = (args,expected='')=>{
    const v=run(args);
    return v.status===0 && v.stdout.trim()===expected;
  };
  const top=run(['rev-parse','--show-toplevel']);
  if (top.status!==0 || !top.stdout.trim() || path.relative(root,top.stdout.trim())) return false;
  if (!matches(['rev-parse','--is-shallow-repository'],'false') ||
      !matches(['ls-files','--stage','--',rel]) ||
      !matches(['log','--all','--full-history','--no-renames','-1','--format=%H','--',rel])) return false;
  const refs = run(['grep','-l','-z','-F','--untracked','-e',path.basename(rel,'.cjs'),
    '--','*.cjs','*.js','*.json','*.md','*.php']);
  return [0,1].includes(refs.status) && refs.stdout.split('\0').every(f=>!f || f===REG_REL || /^\.tmp\/对话账-(?:原话|回复|动作)-[^/]+\.md$/.test(f) || /^docs\/(_机器账本|_机器记忆)\//.test(f));
}
function sync() {
  const tools = listTools();
  const refs = refsMap();
  const old = readReg();
  if (fs.existsSync(path.join(ROOT,REG_REL)) && (!old || !old.tools || Array.isArray(old.tools) || typeof old.tools !== 'object')) throw Error('已有登记册无法核对，保留原件');
  const oldTools = (old && old.tools) || {};
  const next = {};
  let added = 0;
  tools.forEach(function (rel) {
    const prev = oldTools[rel] || null;
    const r = refs[rel] || 0;
    const kind = prev && prev.kind ? prev.kind : (r > 0 ? 'core' : 'manual');
    let status = prev && prev.status ? prev.status : (kind === 'manual' ? 'review' : 'active');
    /* 2026-12-09 主人令（待删清单可收口）：review＝「建议删」，但被引用（refs>0）的工具不可能是删除候选。
       原来这类仍挂 review，清单只增不减 ⇒ 套件 ④（≤7）恒红、改这套件永远过不了自证。
       现在：refs>0 的 review 按事实复位 active，并补一条「什么时候跑」；refs=0 的仍留 review 等处置。 */
    if (status === 'review' && r > 0) status = 'active';
    /* 2026-12-18 补：removed 的语义是『盘上已不在』。文件仍在盘上却标 removed 是误标
       （同步面漏扫/历史遗留），按既有『removed 以盘上为准』原则复位 active，
       否则被误标工具永远无法复位，判据⑤『已删工具留账』把它当已删而恒红。 */
    if (status === 'removed' && fs.existsSync(path.join(ROOT, rel))) status = 'active';
    const prevWhen = (prev && prev.when) || '';
    /* 占位句不算「说得出什么时候跑」：复位 active 时必须换成真口径。
       注意判据把整句括号（…）视为占位，所以口径不能整体套括号。 */
    const placeholder = !prevWhen || /待填|^（.*）$/.test(prevWhen);
    const when = (!placeholder ? prevWhen : '')
      || (status === 'active' ? '随现有调用点触发（refs ' + r + '，见调用方）' : '（待填：什么时候跑；说不出来就删）');
    next[rel] = {
      refs: r,
      kind: kind,
      status: status,
      when: when,
    };
    if (!prev) added += 1;
  });
  /* 2026-12-09 主人令（账实对齐）：removed 必须以**盘上是否还在**为准，不是「本次扫描面里没有」。
     原来 removed = 册里有、next 里没有；而 listTools() 只扫 scripts/tenonrail-*.cjs（顶层），
     册里却收着 scripts/lib/*.cjs —— 这些件只要还在盘，每跑一次 sync 就被判 removed，
     且没有后继/理由 ⇒ 工具册 ⑤ 恒红、产品提交被挡（实测 tenonrail-safe-patch.cjs 在盘可跑、册标 removed）。
     现在：册里不在扫描面但盘上仍在的件，原样保留；若原标 removed 则按 kind 复位（lib/core→active）。 */
  const removed = [], misregistered = [];
  Object.keys(oldTools).forEach(function (k) {
    if (next[k]) return;
    if (fs.existsSync(path.join(ROOT, k))) {
      const row = Object.assign({}, oldTools[k]);
      if (row.status === 'removed') row.status = row.kind === 'manual' ? 'review' : 'active';
      next[k] = row;
      return;
    }
    if (transientRegistration(ROOT,k,oldTools[k])) {
      misregistered.push(k);
      return;
    }
    removed.push(k);
  });
  /* 真变化才更新 at：新增工具，或"新标记 removed"（旧状态还不是 removed）。
     已标记的 removed 每次都算 removed.length>0，旧版据此更新 at ⇒ 每次 sync 都变 ⇒
     发版收口三轮 add 追不上（同型坑第三次）。 */
  const newlyRemoved = removed.filter(function (k) { return (oldTools[k] || {}).status !== 'removed'; });
  removed.forEach(function (k) { next[k] = Object.assign({}, oldTools[k], { status: 'removed' }); });
  reflectManualUsage(next);
  const contentChanged = misregistered.length > 0 || added > 0 || newlyRemoved.length > 0 || Object.keys(next).some(key=>next[key].when!==oldTools[key]?.when);
  const pen = require('./lib/tenonrail-derived-pen.cjs');
  pen.writeIfChanged(REG_REL, {
    version: 1,
    at: pen.stableAt(REG_REL, contentChanged),
    note: '工具登记册：每个 scripts/tenonrail-*.cjs 必须在此有一行。kind=manual 的必须写 when（什么时候跑），说不出来就该删。',
    tools: require('./lib/tenonrail-router-registry.cjs').projectPublicIntents('tools', { tools: next }).tools,
  });
  console.log('[tool-registry] 已同步：在册 ' + Object.keys(next).length + '（新增 ' + added + '，消失 ' + removed.length + '）');
  if (misregistered.length) console.log('[tool-registry] 纠正未入库临时路径误登记：'+misregistered.join('、'));
  const review = Object.keys(next).filter(function (k) { return next[k].status === 'review'; });
  console.log('[tool-registry] 待处置（status=review）：' + review.length + ' 个 —— node scripts/tenonrail-tool-registry.cjs --report');
  return 0;
}

function check() {
  const tools = listTools();
  const reg = readReg();
  const fails = [];
  if (!reg) {
    console.error('[tool-registry] 登记册读不到：' + REG_REL);
    return 2;
  }
  const inReg = reg.tools || {};
  const missing = tools.filter(function (t) { return !inReg[t]; });
  /* 扫描面只到 scripts/tenonrail-*.cjs；册里的 scripts/lib/*.cjs 不在扫描面，但盘上在就不算幽灵。 */
  const ghost = Object.keys(inReg).filter(function (k) {
    return inReg[k].status !== 'removed' && tools.indexOf(k) < 0 && !fs.existsSync(path.join(ROOT, k));
  });
  const noWhen = Object.keys(inReg).filter(function (k) {
    const e = inReg[k];
    /* status=review 的不要求写 when（它们已判"建议删"，处置动作就是删或补一条正路）；
       只有 active 的 manual 类必须说得出"什么时候跑"。 */
    return e.status === 'active' && e.kind === 'manual' && !String(e.when || '').trim().replace(/^（.*）$/, '');
  });
  if (missing.length) fails.push('新增工具没登记 ' + missing.length + ' 个：' + missing.slice(0, 8).join(', '));
  if (ghost.length) fails.push('册里有、盘上没有 ' + ghost.length + ' 个：' + ghost.slice(0, 8).join(', '));
  if (noWhen.length) fails.push('manual 类没写「什么时候跑」' + noWhen.length + ' 个：' + noWhen.slice(0, 8).join(', '));
  if (fails.length) {
    fails.forEach(f => console.error('[tool-registry] ' + f));
    if (missing.length) console.error('同步登记：node scripts/tenonrail-console.cjs 造零件 --exec --registry=tools --sync');
    return EXIT.CODES.RED_NEEDS_SESSION;
  }
  console.log('[tool-registry] 通过：在册 ' + tools.length + ' 个（manual ' + Object.keys(inReg).filter(function (k) { return inReg[k].kind === 'manual' && inReg[k].status !== 'removed'; }).length + ' 个都有 when）');
  return 0;
}

function report() {
  for (const line of require('./lib/tenonrail-evolution-gap.cjs').queryCatalogLines()) console.log(line);
  const reg = readReg();
  if (!reg) { console.error('[tool-registry] 登记册读不到'); return 2; }
  const rows = Object.keys(reg.tools).filter(function (k) { return reg.tools[k].status !== 'removed'; })
    .map(function (k) { return { rel: k, e: reg.tools[k] }; })
    .sort(function (a, b) { return a.e.refs - b.e.refs; });
  const zero = rows.filter(function (r) { return r.e.refs === 0; });
  console.log('[tool-registry] 无引用（refs=0）：' + zero.length + ' 个');
  zero.forEach(function (r) { console.log('  ' + r.rel + '　kind=' + r.e.kind + '　when=' + (r.e.when || '（空）')); });
  return 0;
}

/**
 * 2026-11-23（主人令：「并不是所有不可逆都要我点头，技术上论证过可删那就删，不要无脑」）：
 * 把「能不能删」从"请示"变成**判据**，判据过了就删，不需要主人逐个人工点头。
 * 四条同时满足才许删：
 *   ① `refs === 0`（代码/文档/套件里都查不到引用；只算登记册自己不算）
 *   ② 有明确后继（`--successor=`；确实没有后继的写 `--successor=none` 并说明为什么不需要）
 *   ③ `--why=` 写清"为什么可以删"（不是"没人用"，而是"被什么取代/一次性已完成"）
 *   ④ git 里在册（删了可恢复）—— 由 `git rm` 保证
 * 删除后登记册保留这一行（status=removed + 时间/后继/理由），**账不消失**。
 */
function planRetirement(root, rel, successor, why) {
  /* 2026-12-09 主人令：退役受理面原本只到 scripts/tenonrail-*.cjs，scripts/lib/*.cjs 这类库件
     既进不了退役（无后继/理由可记），又因扫描面不到而被 sync 误判 removed ⇒ ⑤ 恒红。
     按「登记册里有的件都可退役」放宽到 scripts 下任意 .cjs（路径仍须是普通相对路径）。 */
  if (!/^scripts\/(?:tenonrail-[a-z0-9._-]+|lib\/[a-z0-9._-]+)\.cjs$/i.test(rel) || !successor || !why) {
    return { ok: false, why: '退役只接受登记的工具及明确后继和理由' };
  }
  if (successor === path.basename(rel, '.cjs') || successor === rel) {
    return { ok: false, why: '待退役工具不能作为自己的后继' };
  }
  const clean = cp.spawnSync('git', ['status', '--porcelain', '--', rel, REG_REL], { cwd: root, encoding: 'utf8' });
  if (clean.status !== 0 || clean.stdout.trim()) {
    return { ok: false, why: '工具或登记册有未入库改动或无法确认状态' };
  }
  for (const file of [rel, REG_REL]) {
    const tracked = cp.spawnSync('git', ['cat-file', '-e', 'HEAD:' + file], { cwd: root, stdio: 'ignore' });
    if (tracked.status !== 0) return { ok: false, why: '退役要求 Git 中可恢复：' + file };
  }
  const ref = cp.spawnSync('git', ['grep', '-l', '-z', '-F', '--untracked', '-e', path.basename(rel, '.cjs'),
    '--', '*.cjs', '*.js', '*.json', '*.md', '*.php'], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (ref.status !== 0 && ref.status !== 1) return { ok: false, why: '引用搜索失败' };
  const blockers = ref.stdout.split('\0').filter(file => file && file !== rel && file !== REG_REL
    && !/^docs\/(_机器账本|_机器记忆)\//.test(file));
  if (blockers.length) return { ok: false, why: '仍有引用：' + blockers.slice(0, 6).join('、') };
  const abs = path.join(root, REG_REL);
  const before = fs.readFileSync(abs, 'utf8');
  const register = JSON.parse(before);
  const row = register.tools && register.tools[rel];
  if (!row || row.status === 'removed') return { ok: false, why: '工具没有现役登记' };
  const at = new Date().toISOString();
  Object.assign(row, { status: 'removed', refs: 0, removedAt: at, successor, removedWhy: why });
  register.at = at;
  return { ok: true, registerPath: REG_REL, abs, before, next: JSON.stringify(register, null, 2) + '\n' };
}

// 生产端只接受中控按完整参数签发的两个固定登记动作。
function maintain(argv) {
  const op = JSON.stringify(argv);
  const full = JSON.stringify(['--registry=tools','--sync']);
  const intents = JSON.stringify(['--registry=tools','--sync-public-intents','--write']);
  if (op !== full && op !== intents) return EXIT.CODES.USAGE;
  const grant = require('./lib/tenonrail-console-gate.cjs').enterAction(ROOT,'tenonrail-part-catalog',argv);
  if (!grant.ok) { console.error('[BLOCKED] 工具登记须经中控“造零件”派发：'+grant.why); return EXIT.CODES.BLOCKED; }
  return op === full ? sync() : projectIntents(true);
}

function projectIntents(write) {
    const book = readReg();
    const before = JSON.stringify(book);
    reflectManualUsage(book.tools);
    require('./lib/tenonrail-router-registry.cjs').projectPublicIntents('tools', book);
    const changed = JSON.stringify(book) !== before;
    if (write && changed) require('./lib/tenonrail-derived-pen.cjs').writeIfChanged(REG_REL, book);
    console.log(JSON.stringify({ changed, entries: Object.entries(book.tools).filter(([, tool]) => tool.intents).map(([file, tool]) => [file, tool.intents]) }));
    return 0;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.some(a => a === '--sync' || a === '--write' || a.startsWith('--delete='))) {
    const removal = argv.some(a => a.startsWith('--delete='));
    console.error('[BLOCKED] ' + (removal
      ? '使用中控“改机器件 --exec --delete”，点名路径、后继、原因和原件摘要'
      : '使用中控“造零件 --exec --registry=tools”，带 --sync 或 --sync-public-intents --write'));
    return EXIT.CODES.BLOCKED;
  }
  if (argv.length===1 && argv[0]==='--sync-public-intents') return projectIntents(false);
  if (argv.length===1 && argv[0]==='--check') return check();
  if (argv.length===1 && argv[0]==='--report') return report();
  console.log('用法：node scripts/tenonrail-console.cjs 造零件 --exec --registry=tools --sync');
  console.log('只读：node scripts/tenonrail-tool-registry.cjs --check | --report | --sync-public-intents');
  console.log('删件判据（四条同时满足才许删）：refs=0 / 有后继 / 有理由 / 在册（git 可恢复）。不需要逐个人工点头。');
  return 2;
}

if (require.main === module) {
  const rc = main();
  process.exit(EXIT.emit(rc));
}
module.exports = { transientRegistration, maintain, listTools: listTools, readReg: readReg, check: check, planRetirement };
