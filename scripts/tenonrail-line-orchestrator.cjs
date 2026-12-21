#!/usr/bin/env node
'use strict';

/**
 * 鲁班锁 · 流水线编排层（节拍器，2026-11-16v）
 *
 * 规格：`docs/鲁班锁-写稿机技术手册-2026-11-16.md` §9.5（五拍）／§9.6（编排层）；
 *       `docs/参考/03-参考-鲁班锁-三机串联风险与编排更优解-2026-11-16.md` §2-P3／P4。
 *
 * 本件是**第四件东西**，不属于写稿机器，也不属于落刀机器。它只做三件事：
 *   ① 选格与钉格：一圈只处理一格，把格 id 显式传给两机（两机不再各自 pick 出两格）；
 *   ② 按五拍叫机器：备稿 → 验稿 → 落刀 → 收口 → 验收，一拍一停，红了停在这一拍；
 *   ③ 装配模式下独家写共享件：事件账 append、`pointer` 标 left、熔断计数。**其余一件不写。**
 *      （独立模式没有编排层，那圈的共享件写者是落刀机器自己——它标 left 时会补记一条
 *       `chainSettled` 进事件账。两种模式互斥，永不并发，所以「写者唯一」仍成立；
 *       装配时本件 spawn 落刀机器一律带 `--no-leave`，把 pointer 写权收回来。）
 *
 * ★ 本件不 spawn 清扫机、不 spawn 排障机、不 spawn 发版机（真删机已下线）。
 *   清扫机由各 CLI 在 require.main 时自己 attach（scripts/lib/tenonrail-sweep-hook.cjs）。
 *
 * ★ 三机不互派任务：本件只 spawn 两机的 CLI，也 require 它们的**判据纯函数**
 *   （`readHead`／`treeState`／选格／拍判据）——纯函数无副作用，不等于互调。
 *   两机之间零调用：缺稿不走「叫另一台来补」，走「人起稿」——写稿机器能起骨架（`--seed`），
 *   起不了刀心与根因。
 *
 * ★ 机器不提交。第④拍只把点名命令打出来。提交归主窗（AGENTS 第 2 档；托管窗已停用）。
 *
 * ★ 熔断只读事件账。同一 HEAD 连红 3 次停轮；`chainSettled` 为真才清零——局部绿不清零
 *   （2026-11-11 发版循环空转 90 分钟的病根就是「局部成功就清零」）。
 *
 * 用法：
 *   node scripts/tenonrail-line-orchestrator.cjs --self-check
 *   node scripts/tenonrail-line-orchestrator.cjs --ledger          # B2：只读汇总事件账，不改判据、不写盘
 *   node scripts/tenonrail-line-orchestrator.cjs --next [--line=<格位表>]
 *   node scripts/tenonrail-line-orchestrator.cjs --once [--line=] [--cell=] [--dry-run] [--no-seed]
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const beatLib = require('./lib/tenonrail-line-beat.cjs');
const pickLib = require('./lib/tenonrail-line-pick.cjs');
const seedLib = require('./lib/tenonrail-draft-seed.cjs');
const roadLib = require('./lib/tenonrail-draft-roadmap.cjs');
const draftLib = require('./lib/tenonrail-draft-machine.cjs');
const knifeLine = require('./lib/tenonrail-knife-line.cjs');
const writeRetry = require('./lib/tenonrail-write-retry.cjs');

const DEFAULT_LINE = 'scripts/knife-params/playback-line.json';
const EVENT_LOG = 'docs/wip/_三机事件账.jsonl';
const FUSE_LIMIT = 3;

const argv = process.argv.slice(2);
const positional = argv.filter(function (a) { return a.indexOf('--') !== 0; });

function out(obj) { process.stdout.write(JSON.stringify(obj, null, 2) + '\n'); }
function die(code, msg, extra) {
  out(Object.assign({ verdict: code === 3 ? 'evidence-hold' : (code === 4 ? 'state-hold' : 'usage-red'), message: msg }, extra || {}));
  process.exit(code);
}
function argVal(name) {
  const inline = argv.filter(function (a) { return a.indexOf(name + '=') === 0; })[0];
  if (inline) return inline.slice(name.length + 1);
  const at = argv.indexOf(name);
  if (at >= 0 && argv[at + 1] && argv[at + 1].indexOf('--') !== 0) return argv[at + 1];
  return '';
}
function abs(rel) {
  const r = String(rel).replace(/\\/g, '/');
  return path.isAbsolute(r) ? r : path.join(ROOT, r);
}
function runNode(args) {
  return cp.spawnSync(process.execPath, args, {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 600000
  });
}
function tail(text, n) {
  return String(text || '').trim().split(/\r?\n/).slice(-(n || 6)).join('\n');
}
/* 2026-11-17：机器把结论写在 JSON 里——写稿机器「台账墙补 N 条；补后显形 M 个语义槽，退 3 停机不编」
   在 steps[].reason，而 spawnStep 原先只 tail 8 行。JSON 一长，尾部只剩 `"placeholder","census"`
   这种碎片，结论正好被截在中途：人只看到「缺内容」，却看不到机器早已说清「缺的是语义槽、机器按设计不编」。
   这里加 digest：能解析就从 message／steps[].reason／reason 抽结论行合并；非 JSON（如套件的 [OK]/[FAIL] 行）
   返回空串，交回 tail 原文——不许编一句没有的结论。 */
function digestOf(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return '';
  let j = null;
  try { j = JSON.parse(s.slice(a, b + 1)); } catch (e) { return ''; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return '';
  const parts = [];
  function add(x) {
    const v = String(x == null ? '' : x).trim();
    if (v && parts.indexOf(v) < 0) parts.push(v);
  }
  add(j.message);
  add(j.reason);
  (Array.isArray(j.steps) ? j.steps : []).forEach(function (st) {
    if (!st) return;
    add(st.reason);
    add(st.message);
    /* 2026-11-17：填格那步的真正结论常在 na 里（「NA(余红 N 条需人取证…)」），
       reason 只说「台账墙已齐」。不抽 na，digest 就会给出自相矛盾的半句。 */
    (Array.isArray(st.na) ? st.na : []).forEach(add);
    /* 2026-11-17：名单也不许被吞。fillCell 已算出的具体格名、蓝图步的 slotNames，
       都要能出现在人眼前——否则只看得见「缺 4 条」，看不见缺哪 4 条。 */
    if (Array.isArray(st.unfillableNames) && st.unfillableNames.length) {
      add('语义槽名单：' + st.unfillableNames.join('、'));
    }
    if (Array.isArray(st.slotNames) && st.slotNames.length) {
      const all = st.slotNameCount || st.slotNames.length;
      const rest = all - st.slotNames.length;
      add('蓝图余格(' + all + ')：' + st.slotNames.join('、') + (rest > 0 ? ' 等 ' + rest + ' 个未列' : ''));
    }
  });
  (Array.isArray(j.na) ? j.na : []).forEach(add);
  if (!parts.length && Array.isArray(j.gaps) && j.gaps.length) add('gaps: ' + j.gaps.join('；'));
  if (!parts.length && j.verdict) add('verdict=' + j.verdict + (j.exitCode != null ? ' exit=' + j.exitCode : ''));
  if (j.verdict === 'exhausted-rounds') {
    add('补证三轮耗尽：交人拍板（非 C 层 tree-dirty／frozen）');
  }
  return parts.join(' ｜ ');
}

/* ── 事件账：append-only，本件是唯一写者 ───────────────────────────── */
/* 目标态探针（2026-11-17）：读与格位表同 stem 的旁路登记账 `*.probes.json`。
   三态：'green'（套件 run().ok === true，且真有此登记）／'red'（ok === false）／
   'NA(原因)'（账缺、格未登记、套件文件缺、run 抛错、ok 非布尔）。
   ★ 两条不许：
     ① 不许拿 cell.suite 当探针——那是落刀后的验收套件，未必查这把刀的病
        （B-03/B-04 绑 vue-page-gate，它现在绿，但反证 legacy 与 copyText 白名单的病仍在）。
        探针只认显式登记、且真查此病的那一个，默认全关。
     ② 不许走 `regression/run.cjs --only=`——ci-subset 的 env:clean-red 会滤掉 perf-budget，
        matched 0 会让真探针永远取不到。直接 require 套件本体调 run()，绕开那层过滤。 */
function probeTarget(lineRel, cell) {
  const probePath = abs(String(lineRel).replace(/\.json$/, '.probes.json'));
  let map = null;
  try { map = JSON.parse(fs.readFileSync(probePath, 'utf8')); }
  catch (e) { return 'NA(探针账不可读或不存在)'; }
  const wanted = map && map.probes && map.probes[cell.id];
  if (!wanted) return 'NA(格未登记探针：出口默认关闭)';
  const rel = 'regression/local/' + String(wanted).replace(/\.cjs$/, '') + '.cjs';
  if (!fs.existsSync(abs(rel))) return 'NA(探针套件不在盘上：' + rel + ')';
  try {
    const suite = require(path.join(ROOT, rel));
    if (!suite || typeof suite.run !== 'function') return 'NA(探针套件没有 run 接口)';
    const r = suite.run();
    if (!r || typeof r.ok !== 'boolean') return 'NA(探针 run() 没给布尔 ok)';
    return r.ok ? 'green' : 'red';
  } catch (e) {
    return 'NA(探针 run() 抛错：' + (e && e.message ? e.message : String(e)) + ')';
  }
}

function readEvents() {
  const p = abs(EVENT_LOG);
  if (!fs.existsSync(p)) return [];
  const rows = [];
  fs.readFileSync(p, 'utf8').split(/\r?\n/).forEach(function (ln) {
    if (!ln.trim()) return;
    try { rows.push(JSON.parse(ln)); } catch (e) { /* 坏行跳过：账本不是判据来源，进不来就进不来 */ }
  });
  return rows;
}
function appendEvent(row) {
  /* 统一写入门面：总账真相源 + 三机事件投影 */
  const w = require('./lib/tenonrail-machine-books.cjs').append('three-machine', row);
  return !!w.ok;
}

/* ── 共享件写入：只此一处 ───────────────────────────────────────── */
function markLeft(lineRel, id) {
  const p = abs(lineRel);
  const seen = fs.readFileSync(p, 'utf8');
  const q = JSON.parse(seen);
  let hit = false;
  (q.cells || []).forEach(function (c) {
    if (c && c.id === id) { c.pointer = 'left'; hit = true; }
  });
  if (!hit) return false;
  if (fs.readFileSync(p, 'utf8') !== seen) return false;
  const w = writeRetry.writeJsonRetry(p, q);
  return !!(w && w.ok);
}
function headSha(h) {
  return /^[0-9a-f]{7,40}$/.test(String(h || ''));
}
function recordSettled(row) {
  if (!headSha(row && row.head)) return 'head-missing';
  return appendEvent(row) ? '' : 'event-failed';
}
function tryMarkLeft(lineRel, id) {
  try {
    return markLeft(lineRel, id);
  } catch (e) {
    return false;
  }
}

function selfCheck() {
  const rows = [];
  let ok = true;
  function pass(name, cond, detail) {
    rows.push({ name: name, ok: !!cond, detail: detail || '' });
    if (!cond) ok = false;
  }
  const four = [
    ['选格共用件', pickLib.selfCheck()],
    ['骨架生成', seedLib.selfCheck()],
    ['总图纸解析', roadLib.selfCheck()],
    ['五拍判据', beatLib.selfCheck()],
    ['落刀流水判据', knifeLine.selfCheck()],
    ['写盘重试', writeRetry.selfCheck()],
  ];
  four.forEach(function (it) {
    const r = it[1];
    const bad = (r.lines || []).filter(function (l) { return l.indexOf('[FAIL]') === 0; });
    pass(it[0] + '：' + ((r.lines || []).length) + ' 项', !!r.ok, bad.slice(0, 2).join(' / '));
  });
  /* 两机钉格入口必须真存在：编排层全靠 --cell 把格钉死，缺了它等于回到「各自 pick」。 */
  const draftCli = fs.readFileSync(abs('scripts/tenonrail-draft-machine.cjs'), 'utf8');
  const knifeCli = fs.readFileSync(abs('scripts/tenonrail-knife-line.cjs'), 'utf8');
  pass('写稿机器支持 --cell 钉格', draftCli.indexOf("'--cell'") >= 0);
  pass('落刀流水支持 --cell 钉格', knifeCli.indexOf("'--cell'") >= 0);
  pass('写稿机器支持 --line 换表', draftCli.indexOf("'--line'") >= 0);
  pass('落刀流水支持 --line 换表', knifeCli.indexOf("'--line'") >= 0);
  pass('事件账路径在 docs/wip 下', EVENT_LOG.indexOf('docs/wip/') === 0);
  /* 2026-11-17 目标态出口：探针账与格位表同 stem，出口只在显式登记时启用。 */
  const probeSrc = fs.readFileSync(abs('scripts/tenonrail-line-orchestrator.cjs'), 'utf8');
  pass('目标态探针走套件本体 run() 而非 --only（绕开 env 过滤）',
    /suite\.run\(\)/.test(probeSrc) && probeSrc.indexOf("'--only=' + cell.suite") >= 0);
  pass('探针三态只有 green 喂给出口（red/NA 不当绿）',
    /probeState === 'green'/.test(probeSrc) && /targetReached: probeState === 'green'/.test(probeSrc));
  pass('目标态出口写 pointer 且事件账与真落刀分账',
    /action: 'target-reached'/.test(probeSrc) && /chainSettled: true/.test(probeSrc));
  /* 2026-11-18l：写稿机焊的预修改负锁（*-heart.cjs）绿＝现网还没改。
     拿它当目标态探针会在未开刀时 pointer=left，两份日常稿都会被跳过。 */
  const probeDir = abs('scripts/knife-params');
  let heartInProbe = false;
  fs.readdirSync(probeDir).forEach(function (f) {
    if (!/\.probes\.json$/.test(f)) return;
    let map = null;
    try { map = JSON.parse(fs.readFileSync(path.join(probeDir, f), 'utf8')); } catch (e) { map = null; }
    Object.keys((map && map.probes) || {}).forEach(function (k) {
      if (/-heart$/.test(String(map.probes[k] || ''))) heartInProbe = true;
    });
  });
  pass('负锁 heart 套件不进目标态探针账', heartInProbe === false);
  pass('日常两稿格位表在盘上', fs.existsSync(abs('scripts/knife-params/daily-pay-splash-line.json')));
  pass('标 left 走写盘重试', /writeJsonRetry/.test(fs.readFileSync(abs('scripts/tenonrail-line-orchestrator.cjs'), 'utf8')));
  pass('标 left 失败走 leave-failed', /leave-failed/.test(fs.readFileSync(abs('scripts/tenonrail-line-orchestrator.cjs'), 'utf8'))
    && /tryMarkLeft/.test(fs.readFileSync(abs('scripts/tenonrail-line-orchestrator.cjs'), 'utf8')));
  pass('离开记账认提交号且失败要说出来', /function recordSettled/.test(probeSrc)
    && /head-missing/.test(probeSrc) && /event-failed/.test(probeSrc));
  pass('套件绿离开后印 cut-guard', /离开后核：node scripts\/tenonrail-plan-gate\.cjs --cut-guard/.test(probeSrc));
  pass('认领格不起稿：闸面改动直接改（闸面刀档已下线）',
    /认领\|离开全量\|发版闸/.test(probeSrc) && /direct-face/.test(probeSrc));
  pass('独立落刀标 left 也走写盘重试', /writeJsonRetry/.test(knifeCli) && /leave-failed/.test(knifeCli));
  pass('事件账追加走重试', /appendFileRetry/.test(fs.readFileSync(abs('scripts/tenonrail-line-orchestrator.cjs'), 'utf8'))
    && /appendFileRetry/.test(knifeCli));
  /* 2026-11-17 转述层：机器结论在 JSON 里，tail 8 行会把它截掉。digest 只抽不编。 */
  pass('步骤摘要把机器的结论捞出来（不只剩 JSON 碎片）',
    digestOf('{"message":"填格非绿，停在填格","steps":[{"reason":"补后显形 4 个语义槽，退 3 停机不编"}]}')
      .indexOf('4 个语义槽') >= 0);
  pass('非 JSON 输出不编结论（交回 tail 原文）', digestOf('[OK] a\n[FAIL] b') === '');
  pass('坏 JSON 不冒充有结论', digestOf('{不是合法json') === '');
  /* 2026-11-17：填格那步的结论只在 na 里（「余红 N 条需人取证」），必须捞得到。
     这条锁的是「台账墙已齐＋exit 1」那处自相矛盾不再漏给人。 */
  pass('摘要捞得到填格步的 na（余红需人取证）',
    digestOf('{"message":"填格非绿","steps":[{"name":"fill","reason":"台账墙已齐（待补 0）",'
      + '"na":["NA(余红 3 条需人取证；不解析、不反推槽位)"]}]}').indexOf('余红 3 条需人取证') >= 0);
  /* 2026-11-17：只报人数＝让人回去翻骨架稿。名单必须一起捞出来。 */
  pass('摘要捞得到语义槽名单（不只报人数）',
    digestOf('{"steps":[{"name":"fill","unfillable":2,"unfillableNames":["三态表","判据去向"]}]}')
      .indexOf('三态表、判据去向') >= 0);
  pass('摘要捞得到蓝图余格名单（蓝图步不只剩四个数字）',
    digestOf('{"steps":[{"name":"blueprint","slotNameCount":2,"slotNames":["原句对照","逻辑链"]}]}')
      .indexOf('原句对照、逻辑链') >= 0);
  pass('摘要余格被截断时明说还差几个（不静默少列）',
    digestOf('{"steps":[{"name":"blueprint","slotNameCount":16,"slotNames":["甲","乙"]}]}')
      .indexOf('等 14 个未列') >= 0);
  pass('熔断阈值与守卫同档（3）', FUSE_LIMIT === 3);
  /* 2026-11-16z 整链论证：提示里点到本机没有的子命令，等于把人送去吃一次 usage 红。
     这条锁住「提示里的开关必须是真开关」——目前本机只有 --next／--once 两拍入口。 */
  const selfSrc = fs.readFileSync(abs('scripts/tenonrail-line-orchestrator.cjs'), 'utf8');
  /* 断言体自己不能带那串字面，否则查的是自己（拆开拼：源码里就没有连续那一串）。 */
  const GHOST = '--' + 'reset';
  pass('熔断提示不指向本机没有的子命令', selfSrc.indexOf(GHOST) < 0);
  pass('树脏时点名文件并给提交命令', /dirtyFiles: base\.treeDirtyFiles/.test(selfSrc));
  /* B2：--ledger 只做只读汇总。这里只钉「汇总函数是纯的、带只读标记」；
     CLI 分支「不写盘」由 regression/local/line-orchestrator.cjs 真跑前后比对账本钉死。
     ★ 不再用源码切片自证：断言自己的字面也在源码里，三次都先命中自己（取数四坑同族）。 */
  pass('--ledger 汇总函数是纯函数且带只读标记', typeof beatLib.ledgerOf === 'function'
    && beatLib.ledgerOf([]).readOnly === true && beatLib.ledgerOf([]).count === 0);
  return { ok: ok, checks: rows };
}

// 独立开发任务使用自己的分支、索引、基线与收尾凭据。交付保留分支。
function developmentTree(action, id, line, cellId, root = ROOT, peer = '', merge = '') {
  if (merge && (action!=='review' || !peer || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(merge))) throw Error('合并取证须点名两项复审任务和完整提交号');
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) || !['start', 'status', 'review', 'baseline', 'once', 'finish'].includes(action)) {
    throw Error('用法：--worktree=start|status|review|baseline|once|finish --task=<小写任务号> [--line=<格位表> --cell=<格>]');
  }
  const area = path.join(root, '.tenonrail', 'state', 'runtime', 'development', id);
  const tree = path.join(area, 'tree');
  const branch = 'codex/task-' + id;
  const gitEnv = require('./lib/tenonrail-project-git.cjs').gitTargetEnv();
  const git = (cwd, ...args) => cp.execFileSync('git', ['--no-optional-locks', '--literal-pathspecs', ...args], {
    cwd, env:gitEnv, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  }).trimEnd();
  const read = name => {
    try { return JSON.parse(fs.readFileSync(path.join(area, name), 'utf8')); }
    catch (err) { if (err.code === 'ENOENT') return null; throw err; }
  };
  const save = (name, value) => {
    const file = path.join(area, name);
    const tmp = file + '.' + require('node:crypto').randomUUID();
    fs.writeFileSync(tmp, JSON.stringify(value) + '\n', { flag: 'wx' });
    fs.renameSync(tmp, file);
  };
  const dirty = cwd => git(cwd, 'status', '--porcelain=v1', '--untracked-files=all', '-z').split('\0').filter(Boolean);
  let task = read('task.json');
  if (['status','review'].includes(action) && !task) throw Error('任务未建');
  function acceptedArtifacts() {
    const draft = JSON.parse(git(root, 'show', task.base + ':' + task.line)).cells.find(c => c.id === task.cell).draft;
    if (!/^docs\/(?:[^/]+\/)*[^/]+\.md$/u.test(draft) || draft.split('/').includes('..')) throw Error('格位未登记有效稿件');
    const test = 'docs/wip/_knife-test/' + path.posix.basename(draft, '.md') + '.jsonl';
    return { test, draft, paths: [task.line, EVENT_LOG, test, 'regression/local/virus-stamp.txt'] };
  }
  const localFiles = () => new Set(['?? .workbuddy/.console-key',
    '?? docs/plan-exec/发布记录/.knife-shell-note.json', '?? ' + acceptedArtifacts().draft + '.knife-state.json']);
  function proofState(paths) {
    return Object.fromEntries(paths.map(p => {
      try { return [p, require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(tree, p))).digest('hex')]; }
      catch (error) { if (error.code === 'ENOENT') return [p, null]; throw error; }
    }));
  }
  function proofMatches(state) {
    const proof = state.beat?.proof;
    if (!proof || !state.beat.settled) return false;
    const paths = acceptedArtifacts().paths;
    // Git 确认验收提交仍在本分支，含暂存、未暂存和验收后的提交。
    git(tree, 'merge-base', '--is-ancestor', state.beat.head, state.head);
    const changed = git(tree, 'diff', '--name-only', '-z', state.beat.head).split('\0').filter(Boolean);
    return changed.every(file => paths.includes(file))
      && state.pending.every(entry => paths.includes(entry.slice(3)))
      && JSON.stringify(proof) === JSON.stringify(proofState(paths));
  }
  const snapshot = () => {
    const exists = fs.existsSync(path.join(tree, '.git'));
    if (exists && (path.relative(fs.realpathSync(tree), fs.realpathSync(git(tree, 'rev-parse', '--show-toplevel'))) !== ''
      || git(tree, 'symbolic-ref', '--short', 'HEAD') !== branch
      || fs.realpathSync(git(tree, 'rev-parse', '--path-format=absolute', '--git-common-dir'))
        !== fs.realpathSync(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir')))) throw Error('工作树归属与登记不一致');
    const head = exists ? git(tree, 'rev-parse', 'HEAD') : null;
    const changes = exists ? dirty(tree) : [];
    const local = exists ? localFiles() : new Set();
    const pending = changes.filter(entry => !local.has(entry));
    const localOnly = changes.filter(entry => local.has(entry));
    const delivery = read('delivery.json');
    return { id, branch, tree, task, head, pending, localOnly, baseline: read('baseline.json'), beat: read('beat.json'),
      delivery, delivered: !!head && !pending.length && delivery?.head === head, active: read('operation.json') };
  };
  if (action === 'status') return snapshot();
  if (action === 'review') {
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(task.base)) throw Error('复审任务缺少已登记的 Git 基线');
    const state = snapshot();
    if (!state.head || state.active || state.pending.length) throw Error('复审需要已入库、没有在途动作的任务树');
    git(tree,'merge-base','--is-ancestor',task.base,state.head);
    const files = git(tree,'diff','--name-only','--no-renames','-z',task.base,state.head,'--').split('\0').filter(Boolean);
    const names = new Set(git(tree,'ls-tree','-r','--name-only','-z',task.base).split('\0'));
    const {draft}=acceptedArtifacts();
    const baselineDraft=git(tree,'show',task.base+':'+draft);
    const declaredProductPaths=require('./lib/tenonrail-plan-deep-root.cjs').productScopePaths(baselineDraft);
    const rules = new Set();
    for (const file of ['AGENTS.md',draft,...(declaredProductPaths || []),...files]) {
      let dir = path.posix.dirname(file);
      while (true) {
        const rule = path.posix.join(dir,'AGENTS.md');
        if (names.has(rule)) rules.add(rule);
        if (dir==='.') break;
        dir=path.posix.dirname(dir);
      }
    }
    const blob = file => git(tree,'rev-parse','--verify',task.base+':'+file);
    const packet = {id, branch, base:task.base, head:state.head, cell:task.cell, suite:task.suite,
      draft:{path:draft,blob:blob(draft)}, declaredProductPaths, rules:[...rules].sort().map(file=>({path:file,blob:blob(file)})),
      files, delivery:state.delivered ? state.delivery : null};
    if (peer) {
      if (peer===id) throw Error('并行复审需两个不同任务');
      const other=developmentTree('review',peer,null,null,root);
      const ignoreCase=cp.spawnSync('git',['config','--bool','--get','core.ignorecase'],{cwd:root,env:gitEnv,encoding:'utf8',windowsHide:true});
      if (![0,1].includes(ignoreCase.status)) throw Error('无法读取 Git 路径大小写规则');
      const key=name=>ignoreCase.stdout.trim()==='true' ? name.toLowerCase() : name;
      function intersections(leftPaths,rightPaths) {
        const matches=[];
        for (const left of leftPaths) for (const right of rightPaths) {
          const a=key(left), b=key(right);
          if (a===b || a.startsWith(b+'/') || b.startsWith(a+'/')) matches.push({left,right});
        }
        return matches;
      }
      packet.peer={id:peer,base:other.base,head:other.head,files:other.files,declaredProductPaths:other.declaredProductPaths};
      packet.overlaps=intersections(files,other.files);
      // 旧稿或纯闸稿可能没有可解析的产品清单，此时无法判断两份申报的交集。
      packet.declaredOverlaps=declaredProductPaths && other.declaredProductPaths
        ? intersections(declaredProductPaths,other.declaredProductPaths) : null;
      packet.sameBase=packet.base===other.base;
      if (merge) {
        const destination=git(root,'rev-parse','HEAD');
        const parents=git(root,'rev-list','--parents','-n','1',merge).split(' ');
        if (parents.length!==3 || parents[0]!==merge || state.head===other.head || !parents.slice(1).includes(state.head) || !parents.slice(1).includes(other.head)) throw Error('合并的两个直接父提交与任务头不符');
        git(root,'merge-base','--is-ancestor',merge,destination);
        if (!packet.sameBase || packet.overlaps.length) throw Error('基线不同或实改路径重叠，须独立复审冲突解决');
        const expected=[...files,...other.files].sort();
        const actual=git(root,'diff','--name-only','--no-renames','-z',task.base,merge,'--').split('\0').filter(Boolean).sort();
        if (JSON.stringify(expected)!==JSON.stringify(actual)) throw Error('合并增减了两个任务以外的改件');
        for (const input of [packet,other]) {
          if (!input.files.length) continue;
          for (let at=0;at<input.files.length;at+=64) {
            const slice=input.files.slice(at,at+64);
            const entries=head=>git(root,'ls-tree','-rz',head,'--',...slice);
            if (entries(input.head)!==entries(merge)) throw Error('合并树未保留任务的文件类型、模式或内容');
          }
        }
        packet.integration={merge,parents:parents.slice(1),destination,tree:git(root,'rev-parse',merge+'^{tree}'),files:expected};
      }
    }
    return packet;
  }
  if (!task && action !== 'start') throw Error('任务未建');
  fs.mkdirSync(area, { recursive: true });
  // 原子签出操作所有权。异常终止时保留操作身份，接手可核对进程与树，不会重复开刀。
  const operationPath = path.join(area, 'operation.json');
  const operation = { id, action, pid: process.pid, at: new Date().toISOString() };
  const claim = operationPath + '.' + require('node:crypto').randomUUID();
  fs.writeFileSync(claim, JSON.stringify(operation), { flag: 'wx' });
  try { fs.linkSync(claim, operationPath); }
  finally { fs.unlinkSync(claim); }
  try {
    task = read('task.json');
    if (action === 'start' && !task) {
      if (!/^scripts\/knife-params\/[\w.\-\u3400-\u9fff]+\.json$/.test(line) || !cellId) throw Error('启动须点名格位表和格');
      const base = git(root, 'rev-parse', 'HEAD');
      const selected = JSON.parse(git(root, 'show', base + ':' + line)).cells?.find(c => c.id === cellId);
      if (!selected || !/^[a-z0-9][a-z0-9-]*$/.test(selected.suite || '')) throw Error('基线中没有点名格或点名套件');
      // 仅在启动时冻结基线，后续重试沿用同一提交。
      if (fs.existsSync(tree) || git(root, 'branch', '--list', branch)) throw Error('已有未归属本任务的分支或工作树');
      task = { base, line, cell: cellId, suite: selected.suite, branch };
      save('task.json', task);
    }
    if (action === 'start' && ((line && line !== task.line) || (cellId && cellId !== task.cell))) throw Error('任务号已绑定其他格');
    if (action === 'start' && !fs.existsSync(tree)) git(root, 'worktree', 'add', '-b', branch, tree, task.base);
    const state = snapshot();
    if (!state.head) throw Error('工作树尚未建成');
    if (action === 'finish' && state.delivered) return { ...state, active: null };
    if (action === 'once' && state.beat?.settled) {
      if (!proofMatches(state)) throw Error('原格已离开，其后改件须另开格复验');
      return { ...state, active: null };
    }
    const run = (args, label) => {
      const result = cp.spawnSync(process.execPath, args, { cwd: tree, encoding: 'utf8', windowsHide: true,
        env: { ...gitEnv, TENONRAIL_SWEEP_OFF: '1' }, maxBuffer: 24 * 1024 * 1024 });
      fs.writeFileSync(path.join(area, label + '.log'), (result.stdout || '') + (result.stderr || ''));
      if (result.error) throw result.error;
      return result;
    };
    if (action === 'baseline' || (action === 'start' && !state.baseline)) {
      if (state.pending.length || state.head !== task.base) throw Error('基线须在干净的任务原始提交上验证');
      const r = run(['regression/run.cjs', 'local', '--only=' + task.suite], 'baseline');
      const count = /\[regression\] pass=(\d+) suites=1\b/.exec(r.stdout || '');
      save('baseline.json', { head: task.base, suite: task.suite, code: r.status,
        passed: r.status === 0 && Number(count?.[1]) > 0, assertions: Number(count?.[1]) || 0 });
    } else if (action === 'once') {
      if (!state.baseline?.passed) throw Error('任务基线未绿');
      const r = run(['scripts/tenonrail-line-orchestrator.cjs', '--once', '--line=' + task.line, '--cell=' + task.cell], 'beat');
      const raw = String(r.stdout || '');
      const start = /(?:^|\n)(?=\{\s*"verdict")/.exec(raw);
      let parsed;
      try { parsed = JSON.parse(raw.slice(start ? start.index : 0).trim()); } catch { /* 原文留日志 */ }
      const settled = r.status === 0 && parsed?.cell === task.cell && parsed.pointerMarked === true && parsed.verdict === 'left';
      save('beat.json', { head: git(tree, 'rev-parse', 'HEAD'), code: r.status, cell: parsed?.cell || null,
        proof: settled ? proofState(acceptedArtifacts().paths) : null, verdict: parsed?.verdict || 'unreadable', settled });
    } else if (action === 'finish') {
      if (!state.baseline?.passed || !state.beat?.settled || state.pending.length || state.head === task.base) {
        throw Error('待交付：需通过基线、格位真实验收、点名入库及干净任务树');
      }
      // 验收后允许只提交格位表和本轮账。其余内容发生变化须重新验收。
      const artifacts = acceptedArtifacts();
      if (!proofMatches(state)) throw Error('验收后的改动尚未复验');
      const testRows = fs.readFileSync(path.join(tree, artifacts.test), 'utf8').trimEnd().split(/\r?\n/).map(s => JSON.parse(s));
      const receipt = testRows.filter(row => row.plan === artifacts.draft).pop();
      if (!receipt || receipt.pass !== true) throw Error('点名稿缺通过的验收凭据');
      const lastSuite = run(['regression/run.cjs', 'local', '--only=' + task.suite], 'delivery');
      if (lastSuite.status !== 0 || !/\[regression\] pass=[1-9]\d* suites=1\b/.test(lastSuite.stdout)
        || snapshot().pending.length || git(tree, 'rev-parse', 'HEAD') !== state.head) throw Error('交付树复核未通过');
      save('delivery.json', { head: state.head, base: task.base, branch, suite: task.suite, at: new Date().toISOString() });
    }
  } finally { fs.unlinkSync(operationPath); }
  return snapshot();
}


function main() {
  if (argVal('--worktree')) {
    try {
      const action = argVal('--worktree');
      const result = developmentTree(action, argVal('--task'), argVal('--line'), argVal('--cell'), ROOT, argVal('--peer'), argVal('--merge'));
      out(result);
      process.exitCode = action === 'status' ? 0 : result.baseline?.passed === false ? 3
        : action === 'once' && !result.beat?.settled ? 3 : 0;
    } catch (error) { die(3, error.message); }
    return;
  }
  /* 召唤收件箱（2026-11-22 夜）：机器内送达，不依赖 Cursor 钩子。 */
  try { require('./lib/tenonrail-summon-inbox.cjs').announce(); } catch (eSummon) { /* 收件箱不挡命令 */ }
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    out({ verdict: r.ok ? 'green' : 'self-check-red', command: '--self-check', checks: r.checks });
    process.exit(r.ok ? 0 : 2);
  }
  /* B2 ledger：只读，一回合一数，不进 --next/--once 的拍，也不写事件账。 */
  if (argv.indexOf('--ledger') >= 0) {
    const led = beatLib.ledgerOf(readEvents());
    out(Object.assign({ verdict: 'ledger', command: '--ledger', source: EVENT_LOG }, led));
    process.exit(0);
  }
  const bad = argv.filter(function (a, i) {
    if (a === '--ledger') return false;
    if (/^--task-id=[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/.test(a)) return false;
    if (a === '--once' || a === '--next' || a === '--dry-run' || a === '--no-seed') return false;
    if (a.indexOf('--line') === 0 || a.indexOf('--cell') === 0) return false;
    if (i > 0 && (argv[i - 1] === '--line' || argv[i - 1] === '--cell')) return false;
    return a.indexOf('--') === 0 || positional.indexOf(a) >= 0;
  });
  if (bad.length) die(2, '不认识的参数：' + bad.join('，'));
  if (argv.indexOf('--once') < 0 && argv.indexOf('--next') < 0) {
    die(2, '用法：node scripts/tenonrail-line-orchestrator.cjs --next|--once [--line=<格位表>] [--cell=<格id>] [--task-id=<原任务>] [--dry-run] [--no-seed] 或 --worktree=start|status|review|baseline|once|finish --task=<编号>（review 可加 --peer=<并行任务>，合并后可再加 --merge=<完整提交号>）');
  }

  const lineRel = String(argVal('--line') || DEFAULT_LINE).replace(/\\/g, '/');
  if (!fs.existsSync(abs(lineRel))) die(2, '格位表不存在：' + lineRel);
  let queue = null;
  try { queue = JSON.parse(fs.readFileSync(abs(lineRel), 'utf8')); } catch (e) {
    die(2, '格位表不是合法 JSON：' + lineRel);
  }
  const cells = (queue && queue.cells) || [];
  const cellArg = argVal('--cell');
  let cell = cellArg ? pickLib.byId(cells, cellArg) : pickLib.pick(cells, pickLib.DRAFT_KINDS);
  if (cellArg && !cell) die(2, '格位表里取不到该格：' + cellArg);
  /* 已 left 的格不再处理：`--cell` 是「这一圈钉哪一格」，不是「把做完的格再跑一遍」。
     否则同格套件绿会再写一条 chainSettled，把熔断计数清零——那是熔断后门。 */
  if (cellArg && cell && cell.pointer === 'left') {
    die(2, '格「' + cell.id + '」已 pointer=left，不再重跑；要补做请另起一格');
  }

  const stopCells = pickLib.stops(cells, pickLib.DRAFT_KINDS);
  if (!cell) {
    out({
      verdict: 'no-next-cell', command: argv.indexOf('--once') >= 0 ? '--once' : '--next',
      line: lineRel, stopCells: stopCells,
      message: '没有可处理的下一格（kind ∈ {knife, evidence}）；剩余未 left 的都是停点格，永不被选——队列空，不是绿',
      boundary: '编排层只选格与派拍；停点格挡总表写成完成，不挡后面的刀',
    });
    process.exit(0);
  }

  const head = draftLib.readHead();
  const tree = draftLib.treeState();
  const events = readEvents();
  const fuse = beatLib.fuseOf(events, head, FUSE_LIMIT);
  const draft = cell.draft || '';
  const draftExists = !!draft && fs.existsSync(abs(draft));
  let phase = 'missing';
  let cutText = '';
  /* 取证件的「完」不看开刀行，看六项绿。这里先测一次并缓存：
     `--next` 的预告与 `--once` 的执行必须同源，否则预告「验收·leave」、真跑「not-six-green」，
     人会按预告以为这一格已经完了（2026-11-16y 整机检测撞到）。 */
  let sixGreen = null;
  let checkCache = null;
  let checkStatus = null;
  let docKind = '';
  if (draftExists) {
    let headText = '';
    try { headText = fs.readFileSync(abs(draft), 'utf8').slice(0, 4000); } catch (e) { headText = ''; }
    try { docKind = require('./lib/tenonrail-plan-deep-root.cjs').parseIdentity(headText).kind; } catch (e) { docKind = ''; }
    phase = draftLib.headOpened(headText) ? 'opened' : 'pre';
    if (phase === 'opened' && cell.kind === 'knife') {
      const c = runNode(['scripts/tenonrail-plan-cut.cjs', '--check', '--read-only', draft]);
      cutText = String(c.stdout || '') + String(c.stderr || '');
    }
    if (phase === 'opened' && cell.kind === 'evidence') {
      const c = runNode(['scripts/tenonrail-draft-machine.cjs', '--check', draft]);
      checkStatus = c.status;
      try { checkCache = JSON.parse(String(c.stdout || '')); } catch (e) { checkCache = null; }
      sixGreen = checkCache ? (c.status === 0 && checkCache.sixGreen === true) : null;
    }
  }
  /* 探针只对「有稿 + 未开刀的产品刀」有意义——已开刀的刀走原五拍，取证件/停点格不探。
     三态里只有字面 'green' 才转成 targetReached=true；'red' 与任何 NA 一律 false。 */
  const probeState = (draftExists && phase === 'pre' && cell.kind === 'knife')
    ? probeTarget(lineRel, cell) : 'NA(此格形态不探目标态)';
  const taskFlags=argv.filter(a=>a.startsWith('--task-id='));
  if (taskFlags.length>1) die(2,'一格只能点名一个原任务');
  const paths=cell.kind==='knife' && draftExists && require('./lib/tenonrail-paths.cjs');
  const home=paths && paths.projectHome();
  const split=paths && (!home || path.relative(ROOT,home) || path.relative(ROOT,paths.currentProject()?.projectHome || ROOT))
    && require('./lib/tenonrail-knife-machine.cjs').productFiles(fs.readFileSync(abs(draft),'utf8')).length>0;
  let verdict = beatLib.decideBeat(cell, {
    draftExists: draftExists, phase: phase, cutText: cutText,
    suiteOk: null, treeDirty: !tree.clean, sixGreen: sixGreen,
    targetReached: probeState === 'green',
    docKind: docKind,
  });

  // 已交付的拆仓稿由开工链核验和翻相位，不再直跑写稿交付或用目标探针顶替入库。
  if (split && phase==='pre' && (verdict.action==='target-reached'
      || verdict.action==='draft-once' && require('./lib/tenonrail-deliver-receipt.cjs').verify(draft).ok))
    verdict={beat:'落刀',action:'apply',exitCode:0,terminal:false,why:'拆仓产品格由中控核原稿并开工'};
  const base = {
    command: argv.indexOf('--once') >= 0 ? '--once' : '--next',
    line: lineRel, cell: cell.id, kind: cell.kind, draft: draft,
    beat: verdict.beat, action: verdict.action, why: verdict.why,
    targetProbe: probeState,
    head: head, treeClean: tree.clean, fuse: fuse,
    /* 树脏时必须点名是哪几个产品文件（2026-11-16z）：原先只说「树不干净」，
       人得自己 git status 猜是哪一个、是不是自己的。取不到就写 NA，不写空数组冒充干净。 */
    treeDirtyFiles: tree.unavailable ? ['NA(' + (tree.dirty || ['取不到'])[0] + ')'] : (tree.dirty || []),
  };
  if (argv.indexOf('--next') >= 0) {
    out(Object.assign({ verdict: 'next-beat' }, base));
    process.exit(0);
  }
  if (argv.indexOf('--dry-run') >= 0) {
    out(Object.assign({ verdict: 'dry-run', would: verdict, steps: [] }, base));
    process.exit(0);
  }
  if (fuse.blown) {
    const row = beatLib.eventRow({
      at: new Date().toISOString(), cell: cell.id, beat: verdict.beat, machine: 'orchestrator',
      action: 'fuse', verdict: 'fuse', exitCode: 2, head: head, treeClean: tree.clean,
    });
    const eventLedger = appendEvent(row) ? '' : 'event-failed';
    /* 2026-11-16z：原先这里提示「先修根因再跑重置开关」——本机根本没有那个子命令，
       人照着提示跑只会再吃一次 usage 红。熔断只认**本 HEAD** 的账：修完根因一定会产生新提交，
       head 一变计数自然归零；同一 HEAD 上真要继续，只有把根因修进同一个提交里才有意义。
       所以这句提示要给机制，不给一个不存在的开关。 */
    out(Object.assign({
      verdict: 'fuse',
      eventLedger: eventLedger,
      message: (eventLedger ? '事件账没写上。' : '') + '同一 HEAD 连红 ' + fuse.fail + ' 次：停轮，先修根因。熔断只认本 HEAD 的账——'
        + '修完的改动提交后 HEAD 就变了，计数自动归零（没有也不需要额外的重置开关；'
        + '本机只有 --next／--once／--dry-run／--no-seed／--line／--cell）',
      row: row,
    }, base));
    process.exit(2);
  }

  const steps = [];
  function spawnStep(machine, args, label) {
    const r = runNode(args);
    const raw = String(r.stdout || '') + String(r.stderr || '');
    const timedOut = !!(r.error && r.error.code === 'ETIMEDOUT');
    let parsed = null;
    try {
      const a = raw.indexOf('{');
      const b = raw.lastIndexOf('}');
      if (a >= 0 && b > a) parsed = JSON.parse(raw.slice(a, b + 1));
    } catch (eP) { parsed = null; }
    steps.push({
      machine: machine, label: label, exitCode: timedOut ? 124 : r.status,
      timeout: timedOut,
      slotsVersion: (parsed && typeof parsed.slotsVersion === 'string') ? parsed.slotsVersion : '',
      digest: digestOf(raw),
      tail: tail(raw, 8),
    });
    return r.status;
  }
  /* 第⑤拍盘点（2026-11-20b）：验收这一拍跑的是落刀机，它收工会写一份过程账（含信号与下一步）。
     读回来塞进这一拍的输出——「落刀发现稿结构坏了／套件是红」当场能看见归谁修，
     不用等人去翻 docs/wip/_机器收工账.jsonl。读不到不挡推进：账是旁证，不是判据。 */
  function knifeSignalsSince(sinceMs) {
    try {
      const wr = require('./lib/tenonrail-work-report.cjs');
      const rows = wr.read({ sinceHours: 1 }).filter(function (r) {
        if ((Date.parse(String(r.at)) || 0) < sinceMs - 2000) return false;
        return wr.isKnifeLineMachine(r.machine, r);
      });
      const last = rows[rows.length - 1];
      if (!last) return [];
      return (last.signals || []).map(function (s) {
        const rt = wr.routeSignal(s);
        return { kind: rt.kind, owner: rt.owner, zone: rt.zone, text: s.text, next: last.next || '' };
      });
    } catch (e) { return []; }
  }

  function settle(exitCode, verdictWord, extra) {
    const slotsVersion = steps.map(function (s) { return s && s.slotsVersion; })
      .filter(Boolean).slice(-1)[0] || '';
    const row = beatLib.eventRow({
      at: new Date().toISOString(), cell: cell.id, beat: verdict.beat,
      /* 最后一步才是这一拍的动作：apply 拍最后是 knife，备稿拍最后是 draft。
         取 steps[0] 会把 apply 记成 draft、把验收记成 suite。 */
      machine: (steps.length && steps[steps.length - 1].machine) || 'orchestrator',
      action: verdict.action, verdict: verdictWord, exitCode: exitCode,
      head: head, treeClean: tree.clean, slotsVersion: slotsVersion, chainSettled: false,
    });
    const eventLedger = appendEvent(row) ? '' : 'event-failed';
    out(Object.assign({
      verdict: verdictWord, exitCode: exitCode, eventLedger: eventLedger, steps: steps,
      boundary: '一圈一格：处理完就停；不提交、不推总表；pointer 只在验收绿时写',
    }, base, extra || {}));
    /* 事件账没写上不许假装已记账：熔断按这本账算，丢一行就会少一红/少一结清。 */
    process.exit(eventLedger ? (exitCode === 0 ? 1 : exitCode) : exitCode);
  }

  /* 目标态出口：病已被并行窗修掉，没落刀、没改产品，但这一格确实完结。
     写 pointer=left + chainSettled=true（与 leave 同档，熔断因此清零），
     事件账用 action='target-reached' 与真落刀的 'leave' 区分，探针读数留痕可审。 */
  if (verdict.action === 'target-reached') {
    const marked = tryMarkLeft(lineRel, cell.id);
    if (!marked) settle(1, 'leave-failed', { message: '目标态绿但格位表没写上 pointer=left。下一圈再标，不改产品。' });
    const row = beatLib.eventRow({
      at: new Date().toISOString(), cell: cell.id, beat: '验收', machine: 'orchestrator',
      action: 'target-reached', verdict: marked ? 'target-reached' : 'leave-failed', exitCode: 0,
      head: head, treeClean: tree.clean, chainSettled: true,
    });
    const whyRec = recordSettled(row);
    if (whyRec) {
      out(Object.assign({
        verdict: whyRec, exitCode: 1, steps: [], pointerMarked: true,
        message: whyRec === 'head-missing'
          ? '指针已离开，但 HEAD 不是提交号，不记 chainSettled。'
          : '指针已离开，事件账没写上。',
      }, base));
      process.exit(1);
    }
    out(Object.assign({
      verdict: 'target-reached', exitCode: 0, steps: [], pointerMarked: marked,
      message: '目标态探针绿且本刀未开刀：病已被并行窗修掉，不落空刀、不改产品、不补稿，'
        + 'pointer 已标 left 结案。探针读数见 targetProbe',
      boundary: '出口只结案不落刀；产品零改动；chainSettled=true 只在这一拍写',
    }, base));
    process.exit(0);
  }

  // ① 备稿：缺稿起骨架
  if (verdict.action === 'seed') {
    if (argv.indexOf('--no-seed') >= 0) {
      settle(2, 'seed-forbidden', { message: '缺稿且给了 --no-seed：不造稿，交人起稿' });
    }
    /* 2026-11-19 闸面刀下线（§4.2-763）：认领／离开全量／发版闸 这几类格要改的是图纸与账本，
       属闸面改动，直接改。不再起稿——继续 --seed 只会被分诊拒（退 5），白白多一拍。 */
    if (/认领|离开全量|发版闸/.test(String(draft || ''))) {
      settle(2, 'direct-face', { message: '认领／离开全量／发版闸＝闸面改动，直接改图纸与账本；闸面刀档已下线（§4.2-763）' });
    }
    /* 2026-11-25 主人令：写稿机只收需求——体裁由分析器定，编排层不再替它传档（这是旁路的另一个入口）。
       evidence 格要让分析器判成取证件：诉求里点明「取证」、不点产品件即可。 */
    const evidenceAsk = cell.kind === 'evidence' ? ['--title=取证'] : [];
    const code = spawnStep('draft', ['scripts/tenonrail-draft-machine.cjs', '--seed', draft].concat(evidenceAsk), 'seed');
    if (code !== 0) settle(code == null ? 1 : code, 'seed-red', { message: '起骨架失败：不接着填，交人看' });
    settle(0, 'seeded', { message: '骨架已起：停。下一圈再叫 --once 补槽（一次只做一拍）' });
  }

  // ① 备稿：有稿未开刀，写稿机器补槽判章
  if (verdict.action === 'draft-once') {
    let code = spawnStep('draft',
      ['scripts/tenonrail-draft-machine.cjs', '--once', '--line=' + lineRel, '--cell=' + cell.id], 'draft-once');
    /* 2026-11-16z 自动修稿：**锚漂是唯一能机械修的一族**（只改行号、不动引文、有唯一性判据）。
       原先这一拍只会报红，要人另开一次 `--renew --write` 再回来重跑——「自动补稿」于是在
       最常见的那族红上断了。现在同一拍里先修再判：修得动就复跑一次，修完仍红才交人。
       只在未开刀稿上动手：已开刀稿冻结，重钉＝另写一刀（手册 §8，脚本自己也会退 4）。 */
    let renewed = null;
    if (code !== 0 && phase !== 'opened') {
      const anc = runNode(['scripts/tenonrail-draft-machine.cjs', '--anchors', draft]);
      let aj = null;
      try { aj = JSON.parse(String(anc.stdout || '')); } catch (e) { aj = null; }
      const drift = aj && typeof aj.driftCount === 'number' ? aj.driftCount : 0;
      if (drift > 0) {
        const rn = runNode(['scripts/tenonrail-draft-machine.cjs', '--renew', draft, '--write']);
        let rj = null;
        try { rj = JSON.parse(String(rn.stdout || '')); } catch (e) { rj = null; }
        renewed = {
          driftBefore: drift,
          exitCode: rn.status,
          written: rj && rj.edits ? rj.edits.length : 0,
          driftLeft: rj && rj.driftLeft != null ? rj.driftLeft : 'NA(读不到)',
        };
        if (rn.status === 0 && renewed.written > 0) {
          code = spawnStep('draft',
            ['scripts/tenonrail-draft-machine.cjs', '--once', '--line=' + lineRel, '--cell=' + cell.id], 'draft-once-after-renew');
        }
      }
    }
    /* 2026-11-16v 实测校正：**未开刀稿的六项第六项结构性必红**（闸口径：未开刀不给写）。
       所以 exit 4 不能一律读成「稿坏了」。判据用 `--check` 的 `structural` 字段：
       只红在 `not-opened`（且没有别的差格）⇒ 这份稿的机器活已经干完，停在这里等人写开工。
       别的一律按红处理——不许把「没写完」读成「等开工」。 */
    let checkJson = null;
    if (code !== 0) {
      const c = runNode(['scripts/tenonrail-draft-machine.cjs', '--check', draft]);
      try { checkJson = JSON.parse(String(c.stdout || '')); } catch (e) { checkJson = null; }
    }
    const onlyNotOpened = !!(checkJson && String(checkJson.structural || '').indexOf('not-opened') >= 0
      && (checkJson.gaps || []).every(function (g) { return g.indexOf('draft-selfcheck') < 0; }));
    if (code !== 0 && !onlyNotOpened) {
      settle(code == null ? 1 : code, 'draft-red', {
        message: '写稿机器这一格未绿：停在这一拍，不落刀',
        renewed: renewed || 'NA(未重钉：无锚漂或已开刀)',
      });
    }
    settle(4, 'await-open', {
      message: '槽齐、自检绿、机器这段干完了：停。等人写开工（改相位行不归任何机器）',
      note: code === 0 ? '本次 --once 直接绿' : '仅第六项因未开刀结构性红（手册 §1.1），非稿坏',
      renewed: renewed || null,
    });
  }

  // ② 验稿 + ③ 落刀：已开刀且还有待写步，先过交付门再落
  if (verdict.action === 'apply') {
    /* ② 验稿：`--deliver` 是「绿 ≠ 可交」那道门。它排在落刀**之前**——
       落刀一写产品，稿里的 diff 块就过期，交付门必然转红，那一米就再也测不到了。
       （2026-11-16v 首次真跑绿档时确认：这一拍跑在已开刀、未 apply 的瞬态上。） */
    const dlv = split ? 0 : spawnStep('draft', ['scripts/tenonrail-draft-machine.cjs', '--deliver', draft], 'deliver');
    if (dlv !== 0) {
      settle(dlv == null ? 3 : dlv, 'not-deliverable', {
        message: '交付门未过（六项未全绿或凭据不齐）：不落刀。补稿或补凭据后再来',
      });
    }
    const code = spawnStep('knife',
      ['scripts/tenonrail-knife-line.cjs', '--once', '--line=' + lineRel, '--cell=' + cell.id, '--no-leave'].concat(taskFlags), 'knife-once');
    if (code !== 0) settle(code == null ? 1 : code, 'knife-red', { message: split ? '中控未确认原任务落刀和入库，指针不离开，不重派' : '落刀未完成：指针不离开，下一圈再查' });
    settle(0, 'applied', {
      /* 2026-11-27 新口径：落刀机在 applied/leave 出口自动点名入库（--no-leave 也照常提交）。
         编排层不再给人 commitHint——装配链上的入库由落刀机一处完成，避免双写。 */
      message: '这一份已落，产品件已由落刀机自动入库（第④拍收口）。',
      commitHint: '',
    });
  }
  if (verdict.action === 'not-cut-draft') {
    settle(2, 'not-cut-draft', {
      message: '这篇是' + (docKind || '总规划／总图纸') + '，不是落刀子稿。子稿另起；落刀机只吃子稿或快稿。',
    });
  }
  if (verdict.action === 'stop-cell') {
    /* 2026-11-16y：`--cell` 钉到停点格（device/hold/stamp/out）时，原先落到最后那句
       「判据给了没见过的动作：stop-cell」——读起来像机器内部坏了，实际是人钉错了格。
       停点格本来只挡总表、不派拍，这不是异常，是用法。 */
    settle(1, 'stop-cell', {
      message: verdict.why + '——钉格请钉产品刀或取证件格；停点格只挡总表写成完成，不派拍',
    });
  }
  if (verdict.action === 'dirty-tree') {
    /* 第④拍「收口」在这里落地：机器不提交，但必须把「提交哪几个文件」说到能照着敲。
       原先只说「树不干净」，人不查 git status 就不知道是这一刀刚落下的，还是别的窗留下的。 */
    settle(1, 'dirty-tree', {
      message: verdict.why,
      dirtyFiles: base.treeDirtyFiles,
      commitHint: split ? '保留原任务与改件，核对中控入库回执；格位不收取外部脏件。' : '稿未入库由落刀机自动提交；若 dirtyFiles 是上一刀的产品件，下一圈 --once 的 leave 出口会自动补入库。'
        + '仍红说明入库机拒了（暂存面/幻影件/CRLFLOCK），按它的报错修——不能跳过。',
    });
  }
  if (verdict.action === 'bad-draft' || verdict.action === 'suite-red') {
    settle(1, verdict.action, { message: verdict.why });
  }

  // ⑤ 验收：落刀机带 --no-leave 跑套件；套件绿时它自己标 leave-delegated，指针由本层标
  if (verdict.action === 'need-suite') {
    if (!cell.suite) settle(1, 'no-suite', { message: '产品刀没有点名套件：落刀后无法验收，先补格位表' });
    /* 验收拍原先直接 spawn `regression/run.cjs`，从不叫落刀机。改叫落刀机 --no-leave：
       套件、leave-delegated 一次走完（真删机已下线，不再点灯）。 */
    const acceptAt = Date.now();
    const code = spawnStep('knife',
      ['scripts/tenonrail-knife-line.cjs', '--once', '--line=' + lineRel, '--cell=' + cell.id, '--no-leave'].concat(taskFlags,split ? ['--accept-only'] : []),
      'knife-accept');
    const knifeSigs = knifeSignalsSince(acceptAt);
    if (code !== 0) {
      settle(code == null ? 1 : code, 'suite-red', {
        message: '验收未绿：套件红或落刀机未收口（见 steps）；另写一刀，不改这份稿',
        recordSignals: knifeSigs,
      });
    }
    const marked = tryMarkLeft(lineRel, cell.id);
    if (!marked) settle(1, 'leave-failed', { message: '套件绿但格位表没写上 pointer=left。下一圈再标，不改产品。' });
    const row = beatLib.eventRow({
      at: new Date().toISOString(), cell: cell.id, beat: '验收', machine: 'orchestrator',
      action: 'leave', verdict: marked ? 'green' : 'leave-failed', exitCode: 0,
      head: head, treeClean: tree.clean, chainSettled: true,
    });
    const whyRec = recordSettled(row);
    if (whyRec) {
      out(Object.assign({
        verdict: whyRec, exitCode: 1, steps: steps, pointerMarked: true,
        message: whyRec === 'head-missing'
          ? '指针已离开，但 HEAD 不是提交号，不记 chainSettled。'
          : '指针已离开，事件账没写上。',
      }, base));
      process.exit(1);
    }
    out(Object.assign({
      verdict: 'left', exitCode: 0, steps: steps, pointerMarked: marked, recordSignals: knifeSigs,
      message: '步已在盘上、套件绿、pointer 已标 left。这一格完——不是总表完成，也不是可以发版。'
        + '离开后核：node scripts/tenonrail-plan-gate.cjs --cut-guard ' + draft,
      boundary: '一圈一格：处理完就停；chainSettled=true 只在这一拍写',
    }, base));
    process.exit(0);
  }
  if (verdict.action === 'need-six') {
    /* 取证件六项没绿。读数在算 verdict 时已测过（`sixGreen` 缓存），这里只负责把退码原样交出去：
       红在哪一环就停在哪一环，绝不替它写 left。 */
    if (!checkCache) settle(3, 'check-unreadable', { message: '六项读数取不到（NA 不许当绿）：不标 left' });
    const why = (checkCache.gaps || []).join('；') || String(checkCache.structural || '未全绿');
    settle(checkStatus || 1, 'not-six-green', {
      message: '六项未全绿：取证件也要过六项才准 left，不落刀不等于不验。红在：' + why,
      structural: checkCache.structural || '',
    });
  }
  if (verdict.action === 'leave') {
    /* 2026-11-16y 修假绿：取证件没有套件可跑，原先这一支**直接**标 left——稿子只要文首写了
       「状态：已开刀」，四节全空也照样 pointer=left，还写 chainSettled=true 把熔断计数清零。
       判据层注释写的是「验的是六项绿」，实现里一行没验；这正是本套机器要灭的那种假绿。
       补上：六项没绿就把退码原样交出去，红在哪一环停在哪一环。 */
    let cj = checkCache;
    let st = checkStatus;
    if (!cj) {
      const chk = runNode(['scripts/tenonrail-draft-machine.cjs', '--check', draft]);
      st = chk.status;
      try { cj = JSON.parse(String(chk.stdout || '')); } catch (e) { cj = null; }
    }
    if (!cj) settle(3, 'check-unreadable', { message: '六项读数取不到（NA 不许当绿）：不标 left' });
    if (st !== 0 || cj.sixGreen !== true) {
      const why = (cj.gaps || []).join('；') || String(cj.structural || '未全绿');
      settle(st || 1, 'not-six-green', {
        message: '六项未全绿：取证件也要过六项才准 left，不落刀不等于不验。红在：' + why,
        structural: cj.structural || '',
      });
    }
    const marked = tryMarkLeft(lineRel, cell.id);
    if (!marked) settle(1, 'leave-failed', { message: '六项绿但格位表没写上 pointer=left。下一圈再标，不改产品。' });
    const row = beatLib.eventRow({
      at: new Date().toISOString(), cell: cell.id, beat: verdict.beat, machine: 'orchestrator',
      action: 'leave', verdict: marked ? 'green' : 'leave-failed', exitCode: 0,
      head: head, treeClean: tree.clean, chainSettled: true,
    });
    const whyRec = recordSettled(row);
    if (whyRec) {
      out(Object.assign({
        verdict: whyRec, exitCode: 1, steps: steps, pointerMarked: true,
        message: whyRec === 'head-missing'
          ? '指针已离开，但 HEAD 不是提交号，不记 chainSettled。'
          : '指针已离开，事件账没写上。',
      }, base));
      process.exit(1);
    }
    out(Object.assign({
      verdict: 'left', exitCode: 0, steps: steps, pointerMarked: marked,
      message: '取证件无产品步：六项绿即完，pointer 已标 left',
    }, base));
    process.exit(0);
  }

  settle(1, 'unknown-action', { message: '判据给了没见过的动作：' + verdict.action + '（不猜，停）' });
}

module.exports = { developmentTree };
if (require.main === module) {
  /* 2026-12-03 主人令「外部不能调编排层，只留中控一条正路」。
     编排层内部调写稿机 + 交付绿自动落刀照常（那是主人认可的正常链路）；
     但编排层本身不裸对外——写动作必须持中控令牌，只读放行。 */
  const _argv = process.argv.slice(2);
  const _flags = new Set(_argv.filter(function (a) { return a.indexOf("--") === 0; }).map(function (a) { return a.split("=", 1)[0]; }));
  const mergeView=_argv.length===4 && _argv.some(a=>/^--merge=(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(a));
  const peerView = (_argv.length === 3 || mergeView) && _argv.includes('--worktree=review')
    && _argv.some(a=>/^--peer=[a-z0-9][a-z0-9-]{0,39}$/.test(a));
  const view = (_argv.length===2 || peerView) && _argv.some(a=>/^--worktree=(status|review)$/.test(a))
    && _argv.some(a=>/^--task=[a-z0-9][a-z0-9-]{0,39}$/.test(a));
  const preview = !_flags.has("--worktree") && (_argv.includes("--dry-run") || _argv.includes("--self-check"));
  const _writes = ["--next", "--once", "--worktree", "--cell", "--line"].some(function (f) { return _flags.has(f); });
  if (_writes && !view && !preview) {
    const _gate = require("./lib/tenonrail-console-gate.cjs");
    const _v = _gate.enterAction(require("path").resolve(__dirname, ".."), "tenonrail-line-orchestrator", _argv);
    if (!_v.ok) {
      console.error("[BLOCKED] [编排层·令牌门] " + _v.why + "　本层只由鲁班锁内部持令牌调用，外部禁调（写稿走中控写稿，落刀走中控落刀）");
      process.exit(7);
    }
  }
  main();
}
