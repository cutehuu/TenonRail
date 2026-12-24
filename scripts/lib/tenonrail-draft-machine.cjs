'use strict';
/**
 * 鲁班锁 · 写稿机器永久组件（第一零件：槽表派生器；第二零件：状态取证器；
 *                            第三零件：填槽器；第四零件：填空图纸 --blueprint）
 *
 * 规格来源：docs/鲁班锁-写稿机技术手册-2026-11-16.md §2 第 2 步、§3、§4.3、§10。
 *
 * ★ 2026-11-16b 修「假绿」：verdict=green 只表示「差格为零」，不再表示「派生成功」。
 *   --slots 派生出槽缺即退 1（手册 §3：槽缺归写稿机器内部补），绝不把红稿报成绿。
 *   「派生成功」与「稿绿」拆成两个字段：deriveOk / draftGreen（后者只由 --probe 判）。
 *
 * ★ 本件不实现任何第二套判据。槽表一律从现成命令正向派生：
 *     --shell            → 空骨架节名 heads[]
 *     --draft=<临时骨架>  → 闸自己印的「还缺哪几格」draftGaps[]（不是 [FAIL] 反推）
 *     checkWriteDraft()  → missing[]（转调 scripts/lib/tenonrail-plan-write-shell.cjs）
 *     规范「规范规则至」 → ruleStamp
 *     git + 产品面口径   → head / treeClean / treeDirtyFiles
 *   产品面只认 scripts/lib/tenonrail-product-surface.cjs，不另写一份目录表。
 *
 * ★ 本件是纯函数：只读格位与现网，不写稿、不写格位表、不写队列、不写事件账、
 *   不写锁、不提交、不推 pointer。共享写入一律归编排层（编排稿 §2-P2）。
 *
 * ★ 坏读数当场红：任何一项取不到写 NA(原因)，不写占位值、不静默跳过。
 *
 * 本件已落「槽表派生器」＋「状态取证器」（--probe 的 probePlan）；填槽器／盖章器属后续刀，
 * 本件不造占位实现。★ 取证器只取真闸的 exit 与 [FAIL] 条数当状态读数，不解析 [FAIL] 内容
 * 反推槽位（手册 §7 硬约束），也不复制任何判据。
 *
 * ★ 2026-11-16d 第四零件「填空图纸」：落笔前把缺哪几格一次摊开，槽源只有
 *   --shell heads[] / checkWriteDraft(真稿).missing[] / --draft 的 [写作] 段 /
 *   tenonrail-draft-selfcheck --json problems[] 四处正向读数；图纸不写稿、不解析 [FAIL]。
 *   目的：写的时候就按凹槽写，而不是等闸把缺的挑出来再返工（主人 2026-11-16 原话）。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
// 六项章的纯判定面（文首相位／退码归一／合判）另住一件：spawn 只留在本件，
// 判定要能被自检喂假读数反证（2026-11-16n）。
const chk = require('./tenonrail-draft-check.cjs');
// 交付门（第七零件，2026-11-16o）：只读 --check 的读数，不复制六项判据。
const dlv = require('./tenonrail-draft-deliver.cjs');
// 命令面核（第八零件，2026-11-16p）：只读手册与源码字面，不写盘。
const surf = require('./tenonrail-draft-surface.cjs');
// 换新器／重钉器（第九零件，2026-11-16q）：只按 --anchors 的读数改行号，不动引文与槽值。
const rnw = require('./tenonrail-draft-renew.cjs');
const REL = {
  gate: 'scripts/tenonrail-plan-gate.cjs',
  std: 'docs/鲁班锁-实施方案标准规范.md',
  line: 'scripts/knife-params/playback-line.json',
  queue: 'docs/wip/_队列.json',
  ledger: 'docs/wip/_三机事件账.jsonl',
  shellLib: 'scripts/lib/tenonrail-plan-write-shell.cjs',
  deepRoot: 'scripts/lib/tenonrail-plan-deep-root.cjs',
  surface: 'scripts/lib/tenonrail-product-surface.cjs',
  selfcheck: 'scripts/tenonrail-draft-selfcheck.cjs',
  retro: 'scripts/tenonrail-plan-retro.cjs',
};

function abs(rel) {
  /* ABS_BY_ZONE_20261208（D2 补欠账）：分家后产品件在 projectHome、机器件在 archonHome。
     一律 path.join(ROOT, rel) 会让写稿/落刀读不到产品源文件（实测 SdyVideoPlugin.java 读不到 ⇒ fill 写不出落刀正文）。 */
  const target = require('./tenonrail-paths.cjs').absOf(rel);
  if (!target) throw new Error('写稿路径缺少有效项目或越界：' + rel);
  return target;
}
function sha(s) { return crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 12); }

function spawnNode(args, env) {
  const r = cp.spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    env: Object.assign({}, process.env, env || {}),
    maxBuffer: 32 * 1024 * 1024,
    /* 2026-11-22：--draft 派生槽表挂起会把 --fill 拖成无限等（5 块落刀正文实测）。
       给超时熔断：挂起超时即 ETIMEDOUT 报 err，fill 自愈而不是陪挂。 */
    timeout: 180000,
  });
  return {
    status: r.status == null ? 1 : r.status,
    out: String(r.stdout || '') + String(r.stderr || ''),
    err: r.error ? String(r.error.message) : (r.signal ? 'killed:' + r.signal : ''),
  };
}

function spawnGit(args, cwd) {
  /* 2026-12-06 主人令：writer 身份跑 git 缺 safe.directory 会报 dubious ownership（exit 128），
     treeState 把「取不到」当「产品面脏」→ 假红拦 fill。根治：每次 git 调用自带 safe.directory。
     2026-12-09：产品面脏检查必须在项目仓跑——机器仓里也有 mobile/ 目录（搬运残留），
     在机器仓跑会把它们当产品脏件，稿永远卡 tree-dirty。cwd 缺省仍是机器仓。 */
  const at = cwd || ROOT;
  const env = Object.assign({}, process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: String(at).replace(/\\/g, '/') });
  const r = cp.spawnSync('git', args, { cwd: at, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, env: env });
  return {
    status: r.status == null ? 1 : r.status,
    out: String(r.stdout || '') + String(r.stderr || ''),
    err: r.error ? String(r.error.message) : '',
  };
}

/* 2026-12-08（拆耦合）：规范文档属产品件，不在机器仓。
   abs() 以机器仓为根，读不到产品文档；这里按项目根解析，取不到才退回 abs()。 */
function absProd(rel) {
  const s = String(rel || '');
  if (path.isAbsolute(s)) return s;
  try {
    const _c = require('./tenonrail-project-config.cjs');
    const _p = _c.project();
    const home = String((_p && _p.projectHome) || '').replace(/\\/g, '/');
    if (home) return path.join(home, s);
  } catch (e) { /* 回落 */ }
  return abs(s);
}

function readStamp() {
  try {
    const src = fs.readFileSync(absProd(REL.std), 'utf8');
    const m = src.match(/规范规则至：([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z]?)/);
    return m ? m[1] : 'NA(规范盖章戳读不到)';
  } catch (e) {
    return 'NA(规范盖章戳读不到：' + e.message + ')';
  }
}

function readHead() {
  const r = spawnGit(['rev-parse', 'HEAD']);
  const h = r.out.trim().split(/\r?\n/)[0];
  if (r.status !== 0 || !/^[0-9a-f]{7,40}$/.test(h || '')) {
    return 'NA(HEAD 取不到：' + (r.err || r.out.trim().slice(0, 120)) + ')';
  }
  return h;
}

/** C 层状态槽：产品面树净。口径单一来源＝tenonrail-product-surface.cjs。 */
function treeState() {
  const surface = require(abs(REL.surface));
  /* 产品锚与脏件检查从同一个项目根取证。 */
  const prodRoot = require('./tenonrail-paths.cjs').projectHome();
  if (!prodRoot) return { clean:false, dirty:['未定位当前产品仓'], unavailable:true };
  const r = spawnGit(['status', '--porcelain', '-z'], prodRoot);
  if (r.status !== 0) {
    return { clean: false, dirty: ['NA(git status 取不到：' + (r.err || r.out.trim()) + ')'], unavailable: true };
  }
  const dirty = [];
  String(r.out).split('\0').forEach(function (row) {
    if (!row) return;
    const rel = row.slice(3).split('\0')[0];
    if (rel && surface.isProductFile(rel)) dirty.push(rel);
  });
  return { clean: dirty.length === 0, dirty: dirty, unavailable: false };
}

/* 2026-11-16v：格位表路径可被 --line=<路径> 覆盖。
   原先写死 REL.line，`--next`／`--once` 只能跑播放核一张表 ⇒ 流水面绑死一条产品线。
   覆盖只改「读哪张表」，不改任何判据；缺省仍是 REL.line。 */
let LINE_REL = '';
function setLine(rel) {
  LINE_REL = String(rel || '').replace(/\\/g, '/');
  return LINE_REL;
}
function lineRel() { return LINE_REL || REL.line; }

function readLine() {
  try {
    return JSON.parse(fs.readFileSync(abs(lineRel()), 'utf8'));
  } catch (e) {
    return null;
  }
}

/* 选格实现只有一份（2026-11-16v）：本机认 {knife, evidence}，落刀机器认 {knife}。
   两处原先各写一遍，白名单一改就各漂各的；现在同一支 `tenonrail-line-pick.cjs`，白名单是参数。 */
const picker = require('./tenonrail-line-pick.cjs');

/** 停点格永不被选：与落刀手册 §12 同形，但本件认 {knife, evidence}（写稿机器口径）。 */
function pickDraftCell(cells) {
  return picker.pick(cells, picker.DRAFT_KINDS);
}

function parseHeads(shellText) {
  const heads = [];
  String(shellText).split(/\r?\n/).forEach(function (line) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) heads.push(m[1]);
  });
  return heads;
}

/** 只认 --draft 自己印的「[写作]」段，绝不解析 [FAIL]。 */
function parseDraftGaps(out) {
  const gaps = [];
  let inWriting = false;
  String(out).split(/\r?\n/).forEach(function (line) {
    if (/^\[写作\]/.test(line)) { inWriting = true; return; }
    if (inWriting) {
      const m = line.match(/^\s+-\s+(.+?)\s*$/);
      if (m) { gaps.push(m[1]); return; }
      if (line.trim() !== '') inWriting = false;
    }
  });
  return gaps;
}

function fileHashOrNA(rel) {
  try { return sha(fs.readFileSync(abs(rel))); } catch (e) { return 'NA(' + rel + ' 读不到：' + e.message + ')'; }
}

function readPlanVer(rel) {
  try {
    const p = path.isAbsolute(rel) ? rel : abs(rel);
    const src = fs.readFileSync(p, 'utf8');
    const m = src.slice(0, 4000).match(/文档版本：([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z]?)/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}

/**
 * 填空图纸的槽清单（纯函数，手册 §2 第 2 步／§7）。
 *
 * ★ 签名里根本没有 --check 的输出：结构上无法从 [FAIL] 反推槽位。
 * ★ 槽源四处，全是正向读数：
 *     checkWriteDraft(真稿).missing[]  → 骨架槽
 *     --draft 的 [写作] 段              → 机械槽(台账墙) / 语义槽
 *     selfcheck --json problems[]       → 差格
 *     --shell heads[] − 稿内已有节      → 空壳节（高于盖章档只报不拦，标 optional）
 * ★ 不写稿、不判稿绿、不复制判据。稿绿只归 --probe。
 */
function blueprintSlots(a) {
  const heads = Array.isArray(a && a.heads) ? a.heads : [];
  const present = Array.isArray(a && a.present) ? a.present : [];
  const missing = Array.isArray(a && a.missing) ? a.missing : [];
  const draftGaps = Array.isArray(a && a.draftGaps) ? a.draftGaps : [];
  const gaps = Array.isArray(a && a.gaps) ? a.gaps : [];
  const selfDeclared = Array.isArray(a && a.selfDeclared) ? a.selfDeclared : [];
  const gateMode = (a && a.gateMode) || 'NA(版本门读数缺失)';
  const slots = [];

  missing.forEach(function (m) {
    slots.push({
      kind: '骨架槽', slot: String(m), source: 'checkWriteDraft(真稿).missing[]',
      fillBy: '按 --shell 原文骨架逐格 Read 现网，写 路径:行号 + 反引号原文（--text 第 2 步）',
    });
  });
  draftGaps.forEach(function (g) {
    const wall = /这面墙还没变成检查/.test(String(g));
    const gs = String(g);
    let fillBy = wall ? '--fill 自动补墙' : '人工取证，停机不编（研判稿 R3）';
    if (/落刀正文|施工语言|可拆步/.test(gs)) {
      fillBy = '拍板清单 ## 落刀正文 用「块 N + 原文围栏 + 换成围栏」（见 --guide landSyntax）；--fill --claims= 会自动抄进稿';
    } else if (/已拍板|拍板/.test(gs)) {
      fillBy = '写 docs/wip/_claims-*.md 编号行 + --claims= 文件路径（见 --guide claimsSyntax），禁止内联文本';
    }
    slots.push({
      kind: wall ? '机械槽(台账墙)' : '语义槽', slot: gs, source: '--draft 的 [写作] 段',
      fillBy: fillBy,
    });
  });
  gaps.forEach(function (g) {
    slots.push({
      kind: '差格',
      slot: typeof g === 'string' ? g : String((g && g.item) || JSON.stringify(g)),
      source: 'tenonrail-draft-selfcheck --json problems[]',
      fillBy: '按该面现成判据补齐，不另建第二套判据',
    });
  });
  // 自报槽（§4.2-633）：稿子自己在「节清单对照」勾了 `· X ✓`，正文却没有 `## X`。
  // 这不是「骨架缺节」，是「清单与实物不符」——照抄骨架也修不掉，只能补这一节或删这一勾。
  // 与空壳节不重报：同一节既在骨架里又被勾了（如「分刀」），只出一条——用更严的那条。
  const selfNames = selfDeclared.map(function (f) {
    const m = /勾了「·\s*([^\s✓」]+)/.exec(String(f));
    return m ? m[1].trim() : '';
  }).filter(Boolean);
  heads.filter(function (h) {
    return present.indexOf(h) < 0 && selfNames.indexOf(h) < 0;
  }).forEach(function (h) {
    slots.push({
      kind: '空壳节', slot: String(h), optional: true,
      source: '--shell heads[] − 稿内已有节', gateMode: gateMode,
      fillBy: gateMode.indexOf('report-only') >= 0
        ? '高于盖章档只报不拦；要齐则按 --text 第 2 步逐节 Read 现网'
        : '按 --text 第 2 步逐节 Read 现网',
    });
  });
  selfDeclared.forEach(function (f) {
    slots.push({
      kind: '自报槽', slot: String(f),
      source: 'checkSelfDeclaredHeads(真稿)：节清单对照勾项 − 正文节',
      fillBy: '补上这一节，或把「节清单对照」里那一勾去掉（勾项须与实物同一份稿对得上）',
    });
  });
  // 引文槽（2026-11-16k）：锚后没有紧邻原文 ⇒ 唯一性不可验，等于没引。
  // 必填，不是 optional：一份稿的 路径:行号 若不能验，就不能拿它当「已 Read 现网」的证据。
  // 按 file:line 去重（同一句锚可能被稿里两处引用），把稿内行号收进 source 里说清改哪几处。
  const bareAnchors = Array.isArray(a && a.bareAnchors) ? a.bareAnchors : [];
  const bareMap = {};
  const bareOrder = [];
  bareAnchors.forEach(function (b) {
    const key = String((b && b.file) || '') + ':' + String((b && b.line) || '');
    if (!bareMap[key]) {
      bareMap[key] = { file: (b && b.file) || '', line: (b && b.line) || '', mdLines: [] };
      bareOrder.push(key);
    }
    if (b && b.mdLine) bareMap[key].mdLines.push(b.mdLine);
  });
  bareOrder.forEach(function (key) {
    const b = bareMap[key];
    slots.push({
      kind: '引文槽', slot: key,
      source: 'auditAnchors(真稿)：锚后无紧邻原文，唯一性不可验' +
        (b.mdLines.length ? '（稿 :' + b.mdLines.join('、:') + '）' : ''),
      fillBy: '--fill 机械补：在该行锚后紧邻贴现网该行原文（逐字）；行短于 8 字／读不到不猜。'
        + '--renew 不补 bare。不可验的锚才删掉这条引证',
    });
  });
  const staleCiteAnchors = Array.isArray(a && a.staleCiteAnchors) ? a.staleCiteAnchors : [];
  const staleMap = {};
  const staleOrder = [];
  staleCiteAnchors.forEach(function (b) {
    const key = String((b && b.file) || '') + ':' + String((b && b.line) || '');
    if (!staleMap[key]) {
      staleMap[key] = { file: (b && b.file) || '', line: (b && b.line) || '', mdLines: [] };
      staleOrder.push(key);
    }
    if (b && b.mdLine) staleMap[key].mdLines.push(b.mdLine);
  });
  staleOrder.forEach(function (key) {
    const b = staleMap[key];
    slots.push({
      kind: '引文槽', slot: key,
      source: 'auditAnchors(真稿)：stale-cite，行号所指行已与稿内引文不一致' +
        (b.mdLines.length ? '（稿 :' + b.mdLines.join('、:') + '）' : ''),
      fillBy: '重新 Read 现网该行，改锚后紧邻原文（逐字）；--renew 不处理 stale-cite',
    });
  });
  return slots;
}

/* ─────── 第三层「格式槽」／第四层「锚体检」（2026-11-16l 拆件） ─────── */

/**
 * 这两层都是纯函数（读文件、读 --shell 全文，不写盘、不判绿），与主流程零耦合，
 * 2026-11-16l 原样搬到独立文件：原文件 1467 行已逼近 1500 行质量棘轮线。
 *
 * ★ 导出名与形状一字未改：CLI `--anchors`、`writing-machine` 套件、`--self-check`
 *   全部零改动——拆的是文件位置，不是契约。
 */
const draftFormat = require('./tenonrail-draft-format.cjs');
const draftAnchors = require('./tenonrail-draft-anchors.cjs');

const shellFormatSlots = draftFormat.shellFormatSlots;
const auditAnchors = draftAnchors.auditAnchors;
const anchorsExitCode = draftAnchors.anchorsExitCode;
const fillBareQuotes = draftAnchors.fillBareQuotes;

function attachHeart(rel, opts, res) {
  const heart = require('./tenonrail-draft-fill-heart.cjs');
  const out = heart.applyPlan(rel, { dryRun: !!(opts && opts.dryRun), root: ROOT,
    shell: process.argv.indexOf('--shell') >= 0, steps: (opts && opts.steps) || [] });
  res.filledHeart = out.filled || 0;
  if (out.shell) res.heartShell = true;
  res.heartUnfillable = out.unfillable || [];
  res.heartHitN = Number(out.heartHitN || 0);
  res.suiteRel = out.suiteRel || '';
  res.reviewRel = out.reviewRel || '';
  if (out.wrote) res.written = true;
  if (out.reason) {
    res.reason = (res.reason ? res.reason + '；' : '') + out.reason;
  }
  return out;
}

function maybeEvidenceBoost(rel, res, opts) {
  if (!res || opts && opts.dryRun) return;
  if (res.frozen || res.exitCode === 4) return;
  if (res.exitCode !== 3 && !(res.unfillable && res.unfillable.length)) return;
  require('./tenonrail-draft-evidence-boost.cjs').supplementRounds(rel, res, {
    dryRun: !!(opts && opts.dryRun),
    probePlan: probePlan,
  });
}

function fillQuotesNow(rel, full, dryRun, res) {
  const src = fs.readFileSync(full, 'utf8');
  const plan = fillBareQuotes(src, ROOT);
  res.filledQuotes = plan.filled;
  if (plan.filled <= 0 || plan.src === src) return Object.assign(plan, { wrote: false });
  if (dryRun) return Object.assign(plan, { wrote: false });
  if (res && !res.backup) {
    try {
      const backup = path.join(os.tmpdir(), 'tenonrail-dm-fill-backup-' + process.pid + '-' + Date.now() + '.md');
      fs.copyFileSync(full, backup);
      res.backup = path.basename(backup) + '（系统临时目录）';
    } catch (e) { /* 备份失败仍写引文：可 git checkout */ }
  }
  fs.writeFileSync(full, plan.src, 'utf8');
  try { require('./tenonrail-machine-ledger.cjs').record(ROOT, 'fill', rel); } catch (e) { /* pre-commit 兜底 */ }
  return Object.assign(plan, { wrote: true });
}

/**
 * 填空图纸（手册 §4.3）：对一份真稿，落笔前把「还缺哪几格」一次摊开。
 *
 * ★ slotsVersion 复用 deriveSlots() 的指纹，不另造第二套版本账（手册 §1 三元组）。
 * ★ [写作] 差格取 probePlan(真稿)，不是 deriveSlots 里那份临时骨架的差格——
 *   前者是「这份稿缺什么」，后者是「这张槽表本身有几面墙」，两者混用就是假读数。
 * ★ 不写稿、不写共享件、不提交；--check 的 [FAIL] 只由 probePlan 数条数当状态读数。
 */
function deriveBlueprint(planRel, opts) {
  opts = opts || {};
  const na = [];
  const rel = String(planRel || '').replace(/\\/g, '/');
  const full = path.isAbsolute(rel) ? rel : abs(rel);
  if (!rel || !fs.existsSync(full)) {
    return { ok: false, plan: rel, slots: [], na: ['NA(取不到目标稿：' + rel + ')'] };
  }
  let src = '';
  try { src = fs.readFileSync(full, 'utf8'); } catch (e) {
    return { ok: false, plan: rel, slots: [], na: ['NA(目标稿读不到：' + e.message + ')'] };
  }
  const deepRootId = require('./tenonrail-plan-deep-root.cjs');
  const ident = deepRootId.parseIdentity(src);
  const zoneLib = require('./tenonrail-draft-zone.cjs');
  function attachTree(bp) {
    const tree = treeState();
    bp.treeClean = tree.clean;
    bp.treeDirtyFiles = tree.dirty;
    bp.planVer = readPlanVer(rel);
    bp.identity = ident;
    return bp;
  }
  if (ident.kind === deepRootId.KIND_PLAN) {
    return attachTree({
      ok: true, plan: rel, genre: deepRootId.KIND_PLAN, genreSource: 'identity',
      zone: false, planDoc: true, slots: [], slotCount: 0, requiredCount: 0, optionalCount: 0,
      na: [], problems: [], gaps: [],
      boundary: '总规划不套产品刀四十一节，不交给 --roadmap。一块另写总图纸。',
    });
  }
  if (ident.kind === deepRootId.KIND_DRAWING && ident.lane !== deepRootId.LANE_ZONE && !zoneLib.isZoneDoc(src)) {
    const hasGrid = /^##\s+分格表/m.test(src);
    const slots = hasGrid ? [] : [{ id: 'grid', required: true, hint: '日常总图纸缺 ## 分格表' }];
    return attachTree({
      ok: true, plan: rel, genre: deepRootId.KIND_DRAWING, genreSource: 'identity',
      zone: false, slots: slots, slotCount: slots.length,
      requiredCount: slots.filter(function (x) { return !x.optional; }).length,
      optionalCount: 0, na: [], problems: hasGrid ? [] : ['日常总图纸缺 ## 分格表'], gaps: [],
      boundary: '日常总图纸不套产品刀四十一节，也不套特区十六节。',
    });
  }
  const closeLib = require('./tenonrail-draft-closeout.cjs');
  if (closeLib.isCloseDoc(src)) {
    return attachTree(closeLib.blueprintFromAudit(closeLib.auditClose(src), rel));
  }
  if (zoneLib.isZoneDoc(src) || (ident.kind === deepRootId.KIND_DRAWING && ident.lane === deepRootId.LANE_ZONE)) {
    function zoneExists(p) {
      try { return fs.existsSync(abs(p)); } catch (e) { return false; }
    }
    function zoneRead(p) {
      try { return fs.readFileSync(abs(p), 'utf8'); } catch (e) { return ''; }
    }
    let outsideFiles = [];
    try {
      outsideFiles = fs.readdirSync(abs('content/js')).filter(function (f) {
        return /\.js$/.test(f);
      }).map(function (f) { return 'content/js/' + f; });
    } catch (e) { outsideFiles = []; }
    const audit = zoneLib.auditZone(src, {
      exists: zoneExists, read: zoneRead, outsideFiles: outsideFiles,
    });
    const bp = zoneLib.blueprintFromAudit(audit, rel);
    return attachTree(bp);
  }
  // 体裁门（手册 §6）：套错体裁就是套错凹槽——反锁红了不派生，交人定体裁，
  // 不许拿产品刀骨架去补一份纯闸稿（2026-11-16d 实弹：补一节唤醒一批产品刀判据）。
  const g = matchGenre({ src: src, genre: opts.genre });
  if (!g.ok) {
    return {
      ok: false, plan: rel, genre: g.genre, genreSource: g.source, genreFails: g.fails,
      slots: [], slotCount: 0, requiredCount: 0, optionalCount: 0,
      na: (g.fails || []).concat(na),
      boundary: '体裁反锁红 ⇒ 停派生，退 3 停机；不按任何骨架补格',
    };
  }
  const planVer = readPlanVer(rel);
  const s = deriveSlots({ planVer: planVer, plan: rel, genre: g.genre, genreSource: g.source });
  const p = probePlan(rel);
  na.push.apply(na, s.na || []);
  na.push.apply(na, p.na || []);

  let skeleton = [];
  try {
    skeleton = require(abs(REL.shellLib)).checkWriteDraft(src).missing || [];
  } catch (e) {
    na.push('NA(checkWriteDraft 转调失败：' + e.message + ')');
  }
  // 自报槽取同一个判据函数（§4.2-633），不解析 --check 的红行：
  // 清单勾了没写，机器能直接算出来，没道理只留「红了 14 条」这个数。
  let selfDeclared = [];
  try {
    const rootLib = require(abs(REL.deepRoot));
    selfDeclared = rootLib.checkSelfDeclaredHeads(src) || [];
  } catch (e) {
    na.push('NA(checkSelfDeclaredHeads 转调失败：' + e.message + ')');
  }
  const ruleStamp = s.ruleStamp;
  let gateMode = 'NA(版本门读数缺失)';
  if (!/^NA\(/.test(ruleStamp) && planVer) {
    gateMode = planVer > ruleStamp ? 'higher-than-stamp(report-only)'
      : (planVer === ruleStamp ? 'equal-to-stamp(full)' : 'below-stamp(legacy)');
  }
  // 第四层 · 锚体检：落笔前把会漂的锚摊开。bare（锚后无紧邻原文）不是「可接受状态」，
  // 它是缺格——摊成「引文槽」必填（2026-11-16k），否则「不可验」会被当成「没问题」。
  const audit = auditAnchors(src);
  const slots = blueprintSlots({
    heads: s.heads, present: parseHeads(src), missing: skeleton,
    draftGaps: p.writingGaps || [], gaps: s.gaps, gateMode: gateMode,
    selfDeclared: selfDeclared,
    bareAnchors: (audit.anchors || []).filter(function (x) { return x.status === 'bare'; }),
    staleCiteAnchors: (audit.anchors || []).filter(function (x) { return x.status === 'stale-cite'; }),
  });

  // 第三层 · 格式槽：节已在，但节内形态不按 --shell 骨架写（手册 §6）。
  // 与空壳节互斥：整节缺只归空壳节槽，节在才查格内形态 —— 同一节不会报两条。
  const fmtSlots = s.shellText ? shellFormatSlots(s.shellText, src) : [];
  fmtSlots.forEach(function (x) { slots.push(x); });

  const required = slots.filter(function (x) { return !x.optional; });
  const bpBase = {
    ok: na.length === 0,
    plan: rel,
    planVer: planVer || 'NA(稿头未写文档版本)',
    genre: g.genre,
    genreSource: g.source,
    genreDeclared: g.declared || '',
    ruleStamp: ruleStamp,
    gateMode: gateMode,
    slotsVersion: s.slotsVersion,
    head: s.head,
    treeClean: s.treeClean,
    slots: slots,
    slotCount: slots.length,
    requiredCount: required.length,
    optionalCount: slots.length - required.length,
    skeletonGaps: skeleton,
    formatSlots: fmtSlots,
    formatSlotCount: fmtSlots.length,
    // 第四层 · 锚体检摘要：落笔前把会漂的锚摊开；不改稿、不判绿（红归 --check）。
    anchorAudit: {
      total: audit.total, ok: audit.okCount, drift: audit.driftCount, ambiguous: audit.ambiguousCount,
      bare: audit.bareCount, staleCite: audit.staleCiteCount, missing: audit.missingCount,
      driftRows: audit.drift, missingRows: audit.missing, staleCiteRows: audit.staleCite,
      bareSlots: slots.filter(function (x) { return x.kind === '引文槽'; }).map(function (x) { return x.slot; }),
    },
    writingGaps: p.writingGaps || [],
    failCount: p.failCount,
    draftGreen: p.draftGreen,
    na: na,
    boundary: '槽源只有四处正向读数；不解析 [FAIL]、不写稿、不写格位表／队列／事件账／锁',
  };
  try {
    return require('./tenonrail-draft-guide.cjs').enrichBlueprint(bpBase);
  } catch (eGuide) {
    bpBase.guideError = String(eGuide && eGuide.message || eGuide);
    return bpBase;
  }
}

/**
 * 稿绿判据（手册 §10 反证 5）：门输出带 [FAIL] 而退出码 0，仍算红。
 * 抽成纯函数供自检喂假读数反证，不让判定藏在一次 spawn 里没法测。
 */
function isDraftGreen(r) {
  return !!(r && r.draftExit === 0 && r.checkExit === 0 &&
    r.failCount === 0 && r.writingGapCount === 0);
}

/**
 * 状态取证器（手册 §3 --probe）：对一份真稿现跑双门，只取状态读数。
 *
 * ★ 只数条数、只记 exit，绝不解析 [FAIL] 内容反推槽位（手册 §7 硬约束）。
 * ★ 不改稿、不写台账：--fill-names 一律带 --dry-run 只读预览，只为把「落笔前应撞的墙」
 *   变成可观察的槽缺读数（规范 §4.2-641：墙要在写方案当时撞上，不许等 --check 挑出来）。
 * ★ 系统临时目录的稿只用来做自检反证，不跑台账补句预览（它不是仓内件面）。
 */
function probePlan(planRel) {
  const na = [];
  const rel = String(planRel || '').replace(/\\/g, '/');
  const full = path.isAbsolute(rel) ? rel : abs(rel);
  if (!rel || !fs.existsSync(full)) {
    return { ok: false, plan: rel, na: ['NA(取不到目标稿：' + rel + ')'] };
  }
  let probeHead = '';
  try { probeHead = fs.readFileSync(full, 'utf8').slice(0, 800); } catch (e) {
    return { ok: false, plan: rel, na: ['NA(目标稿读不到：' + e.message + ')'] };
  }
  const probeRefuse = require('./tenonrail-plan-deep-root.cjs').refuseShellGenre(probeHead);
  if (probeRefuse) {
    const treeSkip = treeState();
    return {
      ok: true, plan: rel, skipShell: true, refuseKind: probeRefuse,
      planVer: readPlanVer(rel) || 'NA(稿头未写文档版本)',
      draftExit: 2, checkExit: 2, failCount: 0, writingGapCount: 0, writingGaps: [],
      wallCount: 0, nonWallGaps: [], nonWallGapCount: 0, fillNamesPending: { walls: 0, anchors: 0, holdForHuman: false, exit: 2 },
      draftGreen: false, verdict: 'not-cut-draft',
      head: readHead(), treeClean: treeSkip.clean, treeDirtyFiles: treeSkip.dirty, na: [],
      boundary: probeRefuse + '不进 --draft／--check 子稿闸（套错模板停机）',
    };
  }
  const env = { TENONRAIL_EVOLVE_RERUN: '1' };
  const d = spawnNode([abs(REL.gate), '--draft=' + full], env);
  const c = spawnNode([abs(REL.gate), '--check=' + full], env);

  /* 2026-12-08：红稿的检查可能输出 JSON（checks[].ok）而不是 [FAIL] 文本；
   两种形态都数，否则输出形状一变 failCount 恒 0、断言恒红。 */
const _failText = (String(c.out).match(/\[FAIL\]/g) || []).length;
const _failJson = (String(c.out).match(/"ok"\s*:\s*false/g) || []).length;
const failCount = _failText + _failJson;
  const writingGaps = parseDraftGaps(d.out);
  const wallCount = writingGaps.filter(function (g) { return /这面墙还没变成检查/.test(g); }).length;
  // 这两组都来自 --draft 自己印的 [写作] 段（合规槽），不是 [FAIL] 反推。
  // 墙＝已验证可机械填；非墙差格＝语义槽，机器不许编（研判稿 R3）。
  const nonWallGaps = writingGaps.filter(function (g) { return !/这面墙还没变成检查/.test(g); });

  let fillNames = 'NA(系统临时目录稿，不跑台账补句预览)';
  if (!path.isAbsolute(rel)) {
    const f = spawnNode([abs(REL.retro), '--plan=' + rel, '--fill-names', '--dry-run'], env);
    const fm = String(f.out).match(/补了墙\s+(\d+)\s+条、锚\s+(\d+)\s+条/);
    if (fm) {
      fillNames = { walls: Number(fm[1]), anchors: Number(fm[2]), holdForHuman: f.status === 2, exit: f.status };
    } else {
      na.push('NA(--fill-names --dry-run 读数取不到：' + (f.err || String(f.out).trim().slice(0, 120)) + ')');
    }
  }
  if (d.err) na.push('NA(--draft 转调失败：' + d.err + ')');
  if (c.err) na.push('NA(--check 转调失败：' + c.err + ')');

  const tree = treeState();
  // 严口径：两门 exit 0、零 [FAIL]、零 [写作] 差格，三条同时成立才算稿绿。
  const draftGreen = isDraftGreen({
    draftExit: d.status, checkExit: c.status,
    failCount: failCount, writingGapCount: writingGaps.length,
  });

  return {
    ok: true,
    plan: rel,
    planVer: readPlanVer(rel) || 'NA(稿头未写文档版本)',
    draftExit: d.status,
    checkExit: c.status,
    failCount: failCount,
    writingGapCount: writingGaps.length,
    writingGaps: writingGaps,
    wallCount: wallCount,
    nonWallGaps: nonWallGaps,
    nonWallGapCount: nonWallGaps.length,
    fillNamesPending: fillNames,
    draftGreen: draftGreen,
    verdict: draftGreen ? 'green' : 'slots-have-gaps',
    head: readHead(),
    treeClean: tree.clean,
    treeDirtyFiles: tree.dirty,
    na: na,
    boundary: '只取真闸 exit 与 [FAIL] 条数当状态读数；不解析红项反推槽位、不写稿、不写台账',
  };
}

/**
 * 六项章执行器（手册 §3 --check，2026-11-16n 第六零件）。
 *
 * ★ 只转调、不复制判据：两项现成命令＝`tenonrail-draft-selfcheck.cjs`（已聚合八面：门1／门2／
 *   preflight／apply／锚／节号／申报↔实测／占位）＋`tenonrail-plan-cut.cjs --check`（第六项）。
 * ★ 相位只认文首状态行（`chk.headOpened`）——正文引文不算，2026-11-16m 假红的教训。
 * ★ 合判由纯函数 `chk.judgeSix` 给（优先级 3 → 4 → 2 → 1 → 0），本函数只负责 spawn 与取证。
 * ★ 不改稿、不写共享件、不盖任何锁；章只在人读的 JSON 里，不在磁盘上。
 */
function checkSix(planRel, opts) {
  const o = opts || {};
  const na = [];
  const rel = String(planRel || '').replace(/\\/g, '/');
  const full = path.isAbsolute(rel) ? rel : abs(rel);
  if (!rel || !fs.existsSync(full)) {
    return { ok: false, plan: rel, na: ['NA(取不到目标稿：' + rel + ')'], exitCode: 3 };
  }
  const md = fs.readFileSync(full, 'utf8');
  const sixRefuse = require('./tenonrail-plan-deep-root.cjs').refuseShellGenre(md);
  if (sixRefuse) {
    return {
      ok: true, plan: rel, skipShell: true, refuseKind: sixRefuse,
      planVer: readPlanVer(rel) || 'NA(稿头未写文档版本)',
      opened: chk.headOpened(md), slotsVersion: o.slotsVersion || '',
      head: readHead(), treeClean: treeState().clean, treeDirtyFiles: treeState().dirty,
      verdict: 'not-cut-draft', sixGreen: false, exitCode: 2,
      gaps: [sixRefuse + '不跑子稿六项（套错模板停机）'], structural: sixRefuse,
      items: [], na: [], artifacts: [],
      boundary: sixRefuse + '不转调 --shell 六项',
    };
  }
  const opened = chk.headOpened(md);
  /* 2026-11-16v：`[用法] 这份稿没有拆出步` 对**零步体裁**是正常形态——取证件与闸面刀本来
     就没有落刀步，`plan-cut` 自己也印 `[evidence 绿]` 或直接跑参数检查。原先所有 `[用法]` 行
     一律算红，于是这两类稿永远到不了六项绿，整条流水线只能在产品刀上跑（「普适所有稿」卡在这一行）。
     收窄口径而不是放宽：产品刀没拆出步照旧计红（那才是真坏稿）；「文首不是已开刀」对任何体裁照旧计红
     ——它才是假绿风险（会 print 在退码 0 的稿上）。 */
  const genreHit = matchGenre({ src: md });
  const zeroStepGenre = !!(genreHit && genreHit.ok && (genreHit.genre === '取证件' || genreHit.genre === '闸面刀'));
  const env = { TENONRAIL_EVOLVE_RERUN: '1' };
  const items = chk.sixRuns(rel, ROOT).map(function (r) {
    const res = spawnNode(r.args, env);
    const outText = String(res.out || '');
    const errText = String(res.err || '');
    if (res.err) na.push('NA(' + r.id + ' 转调失败：' + errText.slice(0, 160) + ')');
    const usageAll = outText.match(/^\[用法\][^\n]*/gm) || [];
    const usageRed = usageAll.filter(function (ln) {
      if (zeroStepGenre && /没有拆出步/.test(ln)) return false;
      /* 已开刀且还有待写步：plan-cut 打这一行却退 0，这是落刀正态，不是用法红。
         把它计进 usage 会让编排层 --deliver 永远挡 apply（2026-11-18 付费/开屏两稿）。 */
      if (/文首已开刀只表示允许写这一份/.test(ln)) return false;
      /* 2026-11-23（D1 批1）：刀已经全落完时 plan-cut 打「图纸上的步已经在盘上」也退 0，
         那是落刀完成的读数，不是用法红。不豁免的话，**任何落完的稿 --check 永远绿不了**
         （六项里第六项恒红 ⇒ 锁签不出、postflight 一直缺锁）。 */
      if (/图纸上的步已经在盘上/.test(ln)) return false;
      return true;
    });
    return {
      id: r.id,
      what: r.what,
      exit: res.status == null ? 124 : res.status,
      usage: usageRed.length,
      failCount: (outText.match(/\[FAIL\]/g) || []).length + (outText.match(/"ok"\s*:\s*false/g) || []).length,
      usageLines: usageRed.slice(0, 3),
      usageExempt: zeroStepGenre ? usageAll.filter(function (ln) { return /没有拆出步/.test(ln); }) : [],
      tail: outText.trim().split('\n').slice(-4),
    };
  });
  const tree = treeState();
  const j = chk.judgeSix({ opened: opened, items: items });
  return {
    ok: true,
    plan: rel,
    planVer: readPlanVer(rel) || 'NA(稿头未写文档版本)',
    opened: opened,
    /* 自己现算 deriveSlots 指纹（§1 三元组同源）：此前写 o.slotsVersion（调用方传的，
       通常空）⇒ 全仓 checkSix 永远吐空凭据，CLI --deliver 与 ask 都"写完不等于凭据齐"。
       opts 仅作兜底（外部显式指定时兼容）。 */
    slotsVersion: deriveSlots({
      planVer: readPlanVer(rel), plan: rel, genre: (genreHit && genreHit.genre) || '',
    }).slotsVersion || o.slotsVersion || '',
    head: readHead(),
    treeClean: tree.clean,
    treeDirtyFiles: tree.dirty,
    verdict: j.verdict,
    sixGreen: j.ok,
    exitCode: j.exitCode,
    gaps: j.gaps,
    structural: j.structural,
    items: items,
    na: na,
    artifacts: [],
    boundary: '只转调现成六项、只出读数；不写稿、不写共享件、不盖锁、不改判据（§4.2-634）',
  };
}

// 待复审仍是未交付。只转交原话核验产生的唯一缺项，附上本版稿和差异的指纹。
function pendingReview(draft, gate) {
  const intent=draft?.intent, review=intent?.review;
  if (gate?.verdict!=='write-incomplete' || gate.deliverable!==false || gate.exitCode!==1 ||
      gate.blockedBy?.length!==1 || draft?.ok!==false || draft.missing?.length!==1 ||
      intent?.checked!==true || intent.ok!==false || intent.missing?.length!==1 ||
      draft.missing[0]!==intent.missing[0] || gate.blockedBy[0]!=='写未完：'+intent.missing[0] ||
      review?.ok!==false || review.needsReview!==true || review.findings?.length!==1 ||
      review.version!==intent.version || ![intent.sha256,intent.version,review.identity].every(x=>/^[a-f0-9]{64}$/.test(x))) return null;
  return {identity:review.identity,version:intent.version,sha256:intent.sha256};
}

function cleanFillForReview(fill,delivery) {
  if (!fill || ['failed','na','heartUnfillable','nonWallGaps','missing'].some(key=>fill[key]?.length)) return false;
  if (!fill.unfillable?.length) return fill.ok===true && fill.exitCode===0;
  // probePlan 会把同一条原话复审缺口也列为语义槽。只认本次交付核过的原文，不合并第二条错误。
  return [0,3].includes(fill.exitCode) && fill.unfillable.length===1 && !!delivery?.reviewPending
    && delivery.blockedBy?.length===1 && delivery.blockedBy[0]==='写未完：'+fill.unfillable[0];
}

// 退 3 时只允许读取等待原因，绝不从这里签收或盖章。
function probeReviewOnly(fill,plan,opts) {
  if (fill?.exitCode!==3 || fill.unfillable?.length!==1 ||
      !String(fill.unfillable[0]).startsWith('原话对照 ') || !plan || fill.dryRun) return null;
  const delivery=deliverOne(plan,opts);
  return cleanFillForReview(fill,delivery) ? delivery : null;
}

/**
 * 交付薄层（2026-11-16o，第七零件）：跑六项 → 交门判定。不写盘、不动稿。
 * ★ 二段式：`checkSix()` 只出读数，`dlv.deliverGate()` 只判能不能交——
 *   把「绿」和「可交付」分成两个字段，正是这台机器不造假绿的根。
 */
function verifyDraftCitations(root,full,source,draft) {
  if (!draft.ok || /^(?:档|体裁)：取证件/m.test(source) || !/^##\s+落刀正文/m.test(source)) return draft;
  const rel=path.relative(root,full).replace(/\\/g,'/');
  if (path.isAbsolute(rel) || !rel || /^\.{2}(?:\/|$)/.test(rel))
    return {ok:false,missing:['稿路径超出当前机器仓']};
  // Same reader and same review file as plan-cut. No draft or product writes during delivery.
  const drift=require('./knife-parts/line-drift.cjs').seat(root,rel,false);
  return drift.ok ? draft : {...draft,ok:false,missing:[...(draft.missing || []),...drift.lines]};
}

function deliverOne(planRel, opts) {
  const o = opts || {};
  const chkRes = checkSix(planRel, o);
  if (!chkRes.ok) return { ok: false, plan: planRel, na: chkRes.na, exitCode: 3 };
  const freezeSt = require('./tenonrail-draft-freeze-state.cjs');
  const freezeCtx = freezeSt.resolveFreezeContext(ROOT, planRel);
  const gateOpts = { plan: planRel, freezeCtx: freezeCtx };
  const gate = dlv.deliverGate(chkRes, gateOpts);
  let chosen = gate;
  let phase = gate.deliverable ? 'cut' : '';
  let writeDraft = null;
  /* 未开刀不走 cut 交付门：plan-cut not-opened 退 4 会让人跳过 --deliver 口头宣布完成。
     写完门只认 checkWriteDraft（施工语言齐），齐了才准盖「写作成稿：齐」。 */
  if (!chkRes.opened) {
    try {
      const full = path.isAbsolute(chkRes.plan) ? chkRes.plan : path.join(ROOT, chkRes.plan);
      const source=fs.readFileSync(full,'utf8');
      writeDraft=verifyDraftCitations(ROOT,full,source,require('./tenonrail-plan-write-shell.cjs').checkWriteDraft(source,o.steps));
    } catch (e) {
      writeDraft = { ok: false, missing: ['稿读不到：' + String(e && e.message || e)] };
    }
    chosen = dlv.writeCompleteGate(chkRes, writeDraft, gateOpts);
    phase = 'write';
  }
  const reviewPending=pendingReview(writeDraft,chosen);
  return {
    ok: true,
    command: '--deliver',
    ...(reviewPending ? {reviewPending} : {}),
    plan: chkRes.plan,
    planVer: chkRes.planVer,
    slotsVersion: chkRes.slotsVersion,
    head: chkRes.head,
    opened: chkRes.opened,
    sixGreen: chkRes.sixGreen,
    deliverable: chosen.deliverable,
    verdict: chosen.verdict,
    exitCode: chosen.exitCode,
    blockedBy: chosen.blockedBy,
    artifacts: chosen.artifacts,
    freezeSha256: chosen.freezeSha256,
    freezeLock: chosen.freezeLock,
    freezeBlob: chosen.freezeBlob,
    phase: phase,
    writeDraftOk: writeDraft ? writeDraft.ok : null,
    items: chkRes.items.map(function (i) {
      return { id: i.id, exit: i.exit, usage: i.usage, failCount: i.failCount };
    }),
    boundary: '只转调 --check 的读数并交门判定；不写稿、不写共享件、不盖锁、不改判据（§4.2-634）。齐由 CLI 在可交后盖。',
  };
}

/**
 * 落笔判定（纯函数，供自检反证 2 喂假读数）。
 * ★ 只有「所有 [写作] 差格都是台账墙」才准写；混进一个语义槽就整份不落笔。
 * ★ 墙数取不到＝取证不足；墙数 0＝本拍无事可做，稿绿与否交 probe 如实说。
 */
function fillDecision(before, opts) {
  const unfillable = Array.isArray(before && before.nonWallGaps) ? before.nonWallGaps.slice() : [];
  if (unfillable.length) {
    /* 2026-11-20：显式 --shell 时允许写盘，但只铺空壳（表头由机器给、内容待填）。
       默认仍按反证 2 不落笔——写半截稿骗自己的口子不放开。 */
    if (opts && opts.allowShell) {
      return { canWrite: true, unfillable: unfillable, walls: 0, shell: true,
        reason: '显式 --shell：语义槽仍缺 ' + unfillable.length + ' 格，只铺空壳骨架' };
    }
    return { canWrite: false, unfillable: unfillable, walls: 0,
      reason: 'A 层语义槽未齐（' + unfillable.length + ' 格），按反证 2 不落笔、停机不编（要先铺骨架就加 --shell）' };
  }
  const p = before && before.fillNamesPending;
  const walls = (p && typeof p === 'object') ? p.walls : -1;
  if (walls < 0) {
    return { canWrite: false, unfillable: unfillable, walls: -1,
      reason: '取证不足：待补墙数取不到，停机不编', evidenceHold: true };
  }
  if (walls === 0) {
    return { canWrite: false, unfillable: unfillable, walls: 0,
      reason: '台账墙已齐（待补 0）', nothingToDo: true };
  }
  return { canWrite: true, unfillable: unfillable, walls: walls, reason: '' };
}

/**
 * 填槽器（手册 §3 --fill）：机械槽＝台账墙＋引文槽（现网该行原文）。
 *
 * ★ 墙的写盘前置：未开刀（C 层冻结）＋ 树净 ＋ 所有 [写作] 差格都是墙 ＋ 待补墙 > 0。
 * ★ 引文槽：语义槽未齐时仍补裸锚原文；不猜落刀正文／精确实现。
 * ★ 转调现成 tenonrail-plan-retro.cjs --fill-names，不复制 bindWalls/fillLedgerNames 判定。
 * ★ 只写格位表点名的那一份稿；写前备份到系统临时目录；不写队列／格位表／事件账／锁。
 * ★ 语义槽列 unfillable[] 退 3 停机不编；[FAIL] 只当状态读数，绝不反推槽位。
 */
/**
 * 余红的「名单」——2026-11-17 补。
 *
 * 病根：fillCell 三个出口里有两处只报人数（"余 4 条 [FAIL]"），na 干脆是空的；
 * 而 runOnce 又把 unfillable 压成 `.length`。于是人只看得见"缺内容"、看不见"缺什么"，
 * 只能回去逐节读骨架稿——机器算得出来的事，却交回给人翻。
 *
 * ★ 这里不派生蓝图。实测 B-03 上一次 `deriveBlueprint` ≈46s，填格步再跑一遍会把一拍
 *   从 ~50s 拖到 ~100s（2026-11-17 实撞：整条命令被沙箱 SIGTERM）。名单的正规来源是
 *   `--once` 第③步**已经派生过**的 slots（`gapsOf` 带 slotNames），这里只把手上已有的
 *   名单说出去；没有就如实指路，绝不拿 `[FAIL]` 行反推槽位。
 */
function redNa(rel, failCount, names) {
  const list = (Array.isArray(names) ? names : []).map(String).filter(Boolean);
  if (!list.length) {
    return 'NA(余红 ' + failCount + ' 条需人取证；名单见本轮 blueprint 步的 slotNames，'
      + '或 --blueprint ' + rel + ' 的 slots[]；不解析、不反推槽位)';
  }
  return 'NA(余红 ' + failCount + ' 条需人取证；余格 ' + list.length + ' 个：'
    + list.slice(0, 12).join('、') + (list.length > 12 ? ' 等' : '') + ')';
}

function blockSemanticInFreezeWindow(win, opts, res) {
  const freezeSt = require('./tenonrail-draft-freeze-state.cjs');
  if (!win || !win.frozenNotOpened) return false;
  if (freezeSt.semanticFillAllowedInFreeze(win, opts)) return false;
  res.exitCode = 4;
  res.frozenWindow = true;
  res.reason = '已冻结未开刀：只准补台账墙与引文；R1–R3 语义槽走 --fill --claims=，行号走 --renew';
  return true;
}

function maybeRefreshFreezeLock(planRel, res) {
  if (!res || !res.written || res.dryRun) return;
  const freezeSt = require('./tenonrail-draft-freeze-state.cjs');
  const win = freezeSt.resolveWindow(ROOT, planRel);
  if (!win.frozenNotOpened) return;
  const ref = freezeSt.refreshFreezeLock(ROOT, planRel);
  res.freezeRefresh = ref;
  if (!ref.ok) {
    res.na.push('NA(冻结哈希未更新：' + (ref.why || '') + '；须重跑 --check 与 --deliver)');
  }
}

function fillCell(opts) {
  opts = opts || {};
  const res = {
    cell: opts.cell || null, plan: null, ok: false, reason: '',
    exitCode: 2, frozen: false, frozenNotOpened: false, written: false, dryRun: !!opts.dryRun,
    filledWalls: 0, filledQuotes: 0, unfillable: [], backup: null,
    before: null, after: null, na: [], treeClean: null,
    boundary: '机械槽＝台账墙＋引文槽＋拍板；语义槽按唯一 path:line 填，填不了停机不编；不写产品树',
  };

  // 反证 8：一次两格拒绝。
  if (Array.isArray(opts.cells) && opts.cells.length !== 1) {
    res.reason = '一次两格拒绝（手册 §10 反证 8）';
    return res;
  }
  const cell = String(opts.cell || (Array.isArray(opts.cells) ? opts.cells[0] : '') || '');
  let rel = String(opts.plan || '').replace(/\\/g, '/');
  if (!rel && cell) {
    const q = readLine();
    const c = q && (q.cells || []).filter(function (x) { return x && x.id === cell; })[0];
    if (c && c.draft) rel = c.draft;
  }
  if (!rel) { res.reason = '取不到目标稿（给 --plan= 或格位表带 draft）'; return res; }
  const full = path.isAbsolute(rel) ? rel : abs(rel);
  if (!fs.existsSync(full)) { res.reason = '取不到目标稿：' + rel; return res; }
  res.plan = rel;

  // 反证 7：已开刀稿冻结（C 层状态槽，手册 §5）。放在路径形态检查之前，
  // 让自检用系统临时目录的稿也能测到冻结，不必在仓里造文件。
  let headText = '';
  try { headText = fs.readFileSync(full, 'utf8').slice(0, 4000); } catch (e) {
    res.na.push('NA(稿头读不到：' + e.message + ')');
  }
  const refuseKind = require('./tenonrail-plan-deep-root.cjs').refuseShellGenre(headText);
  if (refuseKind) {
    res.reason = refuseKind + '不填子稿台账墙（套错模板停机，不走 --fill-names）';
    res.exitCode = 2;
    return res;
  }
  if (/^状态：已开刀/m.test(headText)) {
    res.frozen = true;
    res.reason = 'C 层状态槽：稿已开刀，冻结拒改（手册 §10 反证 7）';
    res.exitCode = 4;
    return res;
  }
  const freezeSt = require('./tenonrail-draft-freeze-state.cjs');
  const freezeWin = freezeSt.resolveWindow(ROOT, rel);
  res.frozenNotOpened = !!freezeWin.frozenNotOpened;
  if (res.na.length) { res.reason = '取证不足，停机不编'; res.exitCode = 3; return res; }
  if (path.isAbsolute(rel)) {
    res.reason = '--fill 只接受仓内相对路径（转调件按 root 拼路径）';
    return res;
  }

  const tree = treeState();
  res.treeClean = tree.clean;
  if (!tree.clean) {
    /* 2026-11-23 主人令：产品面占用**按重合判**——别窗占 A 件、本刀只动 B 件就该放行。
       （清单未知且占用面非空 ⇒ 保守停：不能凭空断言"不重合"。） */
    const lane = (function () {
      try { return require('../tenonrail-product-lane.cjs').overlapForDraft(rel); } catch (e) { return null; }
    })();
    res.lane = lane ? { occupied: lane.occupied.length, mine: lane.mine.length, overlap: lane.overlap } : null;
    const blocked = !lane || lane.block;
    if (blocked) {
      res.reason = 'C 层状态槽：产品面有未入库改动'
        + (lane && lane.overlap.length
          ? '，且与本刀重合：' + lane.overlap.join('、')
          : '；本刀清单未知，无法证明不重合（先写清单或等占用面清空）');
      res.exitCode = 4;
      return res;
    }
    console.log('[fill] 产品面有别窗脏件 ' + lane.occupied.length + ' 件，与本刀不重合，继续');
  }

  const before = probePlan(rel);
  if (!before.ok || before.na.length) {
    res.na = before.na;
    res.reason = '取证不足：真闸读数缺失，停机不编';
    res.exitCode = 3;
    return res;
  }
  res.before = {
    draftExit: before.draftExit, checkExit: before.checkExit,
    failCount: before.failCount, writingGapCount: before.writingGapCount,
    wallCount: before.wallCount, nonWallGapCount: before.nonWallGapCount,
    fillNamesPending: before.fillNamesPending, draftGreen: before.draftGreen,
  };

  const decision = fillDecision(before, { allowShell: process.argv.indexOf('--shell') >= 0 });
  res.unfillable = decision.unfillable;
  if (!decision.canWrite) {
    const q = fillQuotesNow(rel, full, opts.dryRun, res);
    res.reason = decision.reason;
    if (q.filled > 0) {
      res.written = q.wrote;
      res.reason = (decision.reason || '') + '；机械补引文 ' + q.filled + ' 条';
    }
    if (!decision.nothingToDo && !decision.evidenceHold) {
      if (blockSemanticInFreezeWindow(freezeWin, opts, res)) return res;
      attachHeart(rel, opts, res);
      const afterHeart = probePlan(rel);
      if (afterHeart.ok && afterHeart.draftGreen) {
        res.ok = true;
        res.exitCode = 0;
        res.reason = (res.reason || '') + '；语义槽已填，稿双门绿';
        return res;
      }
      if (afterHeart.ok && afterHeart.writingGapCount === 0) {
        res.ok = true;
        res.unfillable = [];
        res.exitCode = 1;
        res.reason = (res.reason || '') + '；刀心已填，稿仍余 ' + afterHeart.failCount + ' 条 [FAIL]（状态读数，不是语义槽）';
        res.na.push(redNa(rel, afterHeart.failCount, afterHeart.nonWallGaps));
        return res;
      }
      if (afterHeart.ok) {
        res.unfillable = (afterHeart.nonWallGaps || res.unfillable || []).slice();
      }
    }
    if (decision.nothingToDo) {
      res.ok = true;
      res.exitCode = before.draftGreen ? 0 : 1;
      if (!before.draftGreen) {
        res.na.push(redNa(rel, before.failCount));
      }
    } else {
      res.exitCode = 3;
    }
    maybeEvidenceBoost(rel, res, opts);
    return res;
  }
  const pending = decision.walls;

  // 备份（可回退），再转调现成件。dryRun 只报不写。
  if (opts.dryRun) {
    res.ok = true;
    res.reason = 'DRY-RUN：待补墙 ' + pending + ' 条，未写盘';
    res.exitCode = 1;
    return res;
  }
  try {
    const backup = path.join(os.tmpdir(), 'tenonrail-dm-fill-backup-' + process.pid + '-' + Date.now() + '.md');
    fs.copyFileSync(full, backup);
    res.backup = path.basename(backup) + '（系统临时目录）';
  } catch (e) {
    res.na.push('NA(备份写不出：' + e.message + ')');
    res.reason = '备份失败即不落笔（可回退是写盘前置）';
    res.exitCode = 3;
    return res;
  }

  const f = spawnNode([abs(REL.retro), '--plan=' + rel, '--fill-names'], { TENONRAIL_EVOLVE_RERUN: '1' });
  const fm = String(f.out).match(/\[OK\]\s*补了墙\s+(\d+)\s+条/);
  if (f.status !== 0 || !fm) {
    res.na.push('NA(--fill-names 转调失败：' + (f.err || String(f.out).trim().slice(0, 140)) + ')');
    res.reason = '转调现成补墙件失败，不声称已补';
    res.exitCode = 3;
    return res;
  }
  res.written = true;
  res.filledWalls = Number(fm[1]);
  fillQuotesNow(rel, full, false, res);
  maybeRefreshFreezeLock(rel, res);

  // 复跑真闸验收：墙必须清零，余红如实记录，绝不把补墙等同于稿绿。
  const after = probePlan(rel);
  if (!after.ok || after.na.length) {
    res.na = after.na;
    res.reason = '补墙后复跑取证不足';
    res.exitCode = 3;
    return res;
  }
  res.after = {
    draftExit: after.draftExit, checkExit: after.checkExit,
    failCount: after.failCount, writingGapCount: after.writingGapCount,
    wallCount: after.wallCount, nonWallGapCount: after.nonWallGapCount,
    fillNamesPending: after.fillNamesPending, draftGreen: after.draftGreen,
  };
  const afterPending = (after.fillNamesPending && typeof after.fillNamesPending === 'object')
    ? after.fillNamesPending.walls : null;
  if (afterPending !== 0) {
    res.reason = '补墙后待补墙仍为 ' + String(afterPending) + '，判红不推进';
    res.exitCode = 1;
    return res;
  }
  res.ok = true;
  if (after.nonWallGapCount > 0) {
    if (blockSemanticInFreezeWindow(freezeWin, opts, res)) return res;
    attachHeart(rel, opts, res);
    const afterHeart = probePlan(rel);
    if (afterHeart.ok && afterHeart.draftGreen) {
      res.exitCode = 0;
      res.reason = '台账墙补 ' + res.filledWalls + ' 条；语义槽已填，稿双门绿';
      return res;
    }
    if (afterHeart.ok && afterHeart.writingGapCount === 0) {
      res.unfillable = [];
      res.exitCode = 1;
      res.reason = '台账墙补 ' + res.filledWalls + ' 条；刀心已填，稿仍余 ' + afterHeart.failCount + ' 条 [FAIL]（状态读数，不是语义槽）';
      res.na.push(redNa(rel, afterHeart.failCount, afterHeart.nonWallGaps));
      return res;
    }
    /* 2026-11-20：0 锚时 fill-heart 只铺空壳（结构由机器保证、内容待填）。
       这种情况必须写盘——否则作者只能从空白节手写结构，正是「少一列就撞格式红」的来源。
       空壳有显式标记，--check 仍会红，不会被当成写完。 */
    if (res.heartShell) {
      res.exitCode = 0;
      res.reason = '台账墙补 ' + res.filledWalls + ' 条；语义槽只铺空壳（拍板缺锚，内容待填；补锚后重跑 --fill 会带出现网原文）';
      return res;
    }
    res.unfillable = ((afterHeart && afterHeart.nonWallGaps) || after.nonWallGaps).slice();
    res.reason = '台账墙补 ' + res.filledWalls + ' 条已验真；语义槽仍余 ' +
      res.unfillable.length + ' 格，退 3 停机不编';
    res.exitCode = 3;
    maybeEvidenceBoost(rel, res, opts);
  } else if (after.draftGreen) {
    res.reason = '台账墙补 ' + res.filledWalls + ' 条，稿双门绿';
    res.exitCode = 0;
  } else {
    res.reason = '台账墙补 ' + res.filledWalls + ' 条，稿仍余 ' + after.failCount + ' 条 [FAIL]（槽缺，待内部补）';
    /* 2026-11-17：这一档原先只报人数、连 na 都是空的——B-01 就卡在这里，
       "余 4 条"是看见了，"哪 4 条"全靠人回去读骨架稿。名单照正向蓝图取，取不到如实指路。 */
    res.na.push(redNa(rel, after.failCount, after.nonWallGaps));
    res.exitCode = 1;
  }
  return res;
}

/**
 * 体裁门（手册 §6）：四档口径不新造，判据转调 tenonrail-plan-deep-root.cjs。
 *
 *   planGenre(md)          → 读稿文首「体裁：」行（闸的既有口径，缺省＝产品刀）
 *   checkGenreMismatch(md) → 反锁：自称闸面刀却点名产品件／自称取证件却有 diff 块
 *
 * 优先级：稿文首体裁行 > ctx.genre（CLI --genre）> 产品刀（闸缺省）。
 * 反锁非空 ⇒ 套错体裁：机器**停派生**（调用方退 3），不许静默按产品刀骨架人肉补格。
 * 不新增业务线字段、不复制分档表——两套条件会分开漂移（落刀机器已钉过的教训）。
 */
function matchGenre(ctx) {
  ctx = ctx || {};
  const src = typeof ctx.src === 'string' ? ctx.src : '';
  const res = {
    genre: '', source: '', fails: [], ok: true,
    declared: '', explicit: ctx.genre ? String(ctx.genre) : '',
  };
  let deepRoot;
  try { deepRoot = require(abs(REL.deepRoot)); } catch (e) {
    res.ok = false;
    res.fails.push('NA(体裁判据件读不到：' + e.message + ')');
    res.genre = ctx.genre || 'NA(体裁未知)';
    res.source = 'NA';
    return res;
  }

  const m = /^体裁：\s*([^\s|（(；;，,]+)/m.exec(src);
  res.declared = m ? m[1] : '';
  if (res.declared) {
    res.genre = deepRoot.planGenre(src);
    res.source = 'plan(inline 文首体裁行)';
    res.identity = deepRoot.parseIdentity(src);
    if (String(res.genre).slice(0, 2) === 'X:') {
      res.ok = false;
      res.fails.push('体裁：\'' + String(res.genre).slice(2) + '\' 不在层表内（总规划／总图纸／子稿／快稿）也不在三档内（产品刀／闸面刀／取证件）（规范 §4.2-724）');
    }
  } else if (res.explicit) {
    // 稿里没声明时才认 CLI 指定的档，且必须是闸认得的层或三档之一（闸自己拒拼错，机器不静默回落）。
    const probe = '体裁：' + res.explicit + '\n';
    const g = deepRoot.planGenre(probe);
    res.identity = deepRoot.parseIdentity(probe);
    if (String(g).slice(0, 2) === 'X:') {
      res.ok = false;
      res.genre = String(g).slice(2);
      res.source = 'argv(拼错)';
      res.fails.push('--genre=' + res.explicit + ' 不在三档内（拼错的分档参数不判＝没判，规范 §4.2-724）');
      return res;
    }
    res.genre = g;
    res.source = 'argv(CLI --genre)';
  } else {
    res.genre = deepRoot.planGenre('');
    res.source = 'default(闸缺省产品刀)';
  }

  // 反锁只在拿到稿原文时跑：无稿可判时不编造结论。
  if (src && res.ok) {
    try {
      const mismatch = deepRoot.checkGenreMismatch(src) || [];
      if (mismatch.length) { res.ok = false; res.fails = res.fails.concat(mismatch); }
    } catch (e) {
      res.ok = false;
      res.fails.push('NA(体裁反锁转调失败：' + e.message + ')');
    }
  }
  return res;
}

/**
 * 派生槽表。opts:
 *   planVer  目标稿文首「文档版本」（没有就按最低版本门派生，并在输出里标 NA）
 *   plan     可选，给了才跑 tenonrail-draft-selfcheck --json 取实测差格
 *   cell     格位 id（只记入输出，不改格位表）
 *   genre    体裁（手册 §6）：缺省原样跑 --shell＝产品刀，保持旧行为不变
 *   genreSource 体裁来源（只记入输出，供事件账显形）
 */
function deriveSlots(opts) {
  opts = opts || {};
  const na = [];
  const artifacts = [];

  const genre = opts.genre || '';
  const shellRun = spawnNode([abs(REL.gate), '--shell'].concat(genre ? ['--genre=' + genre] : []));
  const shellText = shellRun.out;
  const heads = parseHeads(shellText);
  if (shellRun.status !== 0 || !heads.length) {
    na.push('NA(--shell 退出 ' + shellRun.status + ' 或未吐节名：' + (shellRun.err || shellText.slice(0, 120)) + ')');
  }
  // 体裁行必须与请求的档一致：闸吐错档（或拼错退 2）时不许当产品刀骨架用。
  if (genre && shellRun.status === 0) {
    const gt = /^体裁：\s*([^\s|（(；;，,]+)/m.exec(shellText);
    if (!gt || gt[1] !== genre) {
      na.push('NA(--shell 吐出的体裁行与请求不符：请求 ' + genre + '，实得 ' + (gt ? gt[1] : '无体裁行') + ')');
    }
  }


  // 版本门：把目标稿的「文档版本」原样喂给真闸，槽表随盖章漂移才显形（治 R2）。
  const planVer = opts.planVer || '';
  const probeText = (planVer ? '文档版本：' + planVer + '\n' : '') + shellText;

  let missing = [];
  try {
    const lib = require(abs(REL.shellLib));
    missing = lib.checkWriteDraft(probeText).missing || [];
  } catch (e) {
    na.push('NA(checkWriteDraft 转调失败：' + e.message + ')');
  }

  // 闸自己印的差格（含 bindWalls 的历史墙）。临时文件放系统临时目录，不进仓库。
  let draftGaps = [];
  let draftExit = -1;
  let tmp = '';
  try {
    tmp = path.join(os.tmpdir(), 'tenonrail-draft-machine-shell-' + process.pid + '-' + Date.now() + '.md');
    fs.writeFileSync(tmp, probeText, 'utf8');
    const d = spawnNode([abs(REL.gate), '--draft=' + tmp]);
    draftExit = d.status;
    draftGaps = parseDraftGaps(d.out);
    if (d.err) na.push('NA(--draft 转调失败：' + d.err + ')');
    artifacts.push(tmp);
  } catch (e) {
    na.push('NA(临时骨架写不出：' + e.message + ')');
  } finally {
    try { if (tmp && fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (e) { /* 临时件，不构成判据 */ }
  }

  // 实测差格只在给了稿时取；槽表派生阶段没有稿，不许编。
  let gaps = [];
  let gapsNote = 'NA(槽表派生阶段未给稿，实测差格归 --check)';
  if (opts.plan) {
    try {
      const sc = spawnNode([abs(REL.selfcheck), opts.plan, '--json'], { TENONRAIL_EVOLVE_RERUN: '1' });
      const parsed = JSON.parse((sc.out.match(/\{[\s\S]*\}\s*$/) || ['{}'])[0]);
      gaps = Array.isArray(parsed.problems) ? parsed.problems : [];
      gapsNote = sc.status === 0 ? '实测差格零格' : '实测差格 ' + gaps.length + ' 条（selfcheck exit ' + sc.status + '）';
    } catch (e) {
      na.push('NA(tenonrail-draft-selfcheck --json 解析失败：' + e.message + ')');
    }
  }

  const ruleStamp = readStamp();
  const head = readHead();
  const tree = treeState();
  if (/^NA\(/.test(ruleStamp)) na.push(ruleStamp);
  if (/^NA\(/.test(head)) na.push(head);
  if (tree.unavailable) na.push('NA(产品面树净判据取不到)');

  const shellHash = sha(shellText);
  // planVer 必须入指纹：同为「高于盖章」的两份稿（11-04a 与 11-16a）槽集相同，
  // 但稿版本变了就是另一张槽表，事件账要能显形（手册 §4.3／编排稿 §2-P6 治 R2）。
  // genre 同理：同一稿按产品刀／闸面刀派生出的槽集不同，指纹必须分开（手册 §6）。
  const slotsVersion = sha(JSON.stringify({
    shellHash: shellHash, missing: missing, draftGaps: draftGaps,
    ruleStamp: ruleStamp, planVer: planVer || 'NA(未给稿版本)',
    genre: genre || 'default(产品刀)',
  }));

  // 手册 §3：退出码 1＝槽缺／差格非零。派生出差格就绝不能叫 green，
  // 否则编排层会把一份双门红的稿当成绿稿推进下一拍（编排稿 R1「互相点头」）。
  const hasGaps = missing.length > 0 || draftGaps.length > 0 || gaps.length > 0;
  let verdict = hasGaps ? 'slots-have-gaps' : 'green';
  if (na.length) verdict = 'evidence-hold';
  else if (!tree.clean) verdict = 'tree-dirty';

  return {
    deriveOk: na.length === 0,
    // --slots 只派生槽表，不判稿绿；稿绿由 --probe / --check 判（手册 §3）。
    draftGreen: null,
    cell: opts.cell || null,
    plan: opts.plan || null,
    planVer: planVer || 'NA(未给目标稿版本，槽表按最低版本门派生)',
    genre: genre || '产品刀',
    genreSource: opts.genreSource || (genre ? 'argv' : 'default(闸缺省产品刀)'),
    heads: heads,
    headCount: heads.length,
    shellHash: shellHash,
    // 骨架原文进返回：格式槽要从它派生「节内形态」（手册 §6 第三层），不另 spawn 一次。
    shellText: shellText,
    missing: missing,
    draftGaps: draftGaps,
    draftExit: draftExit,
    gaps: gaps,
    gapsNote: gapsNote,
    ruleStamp: ruleStamp,
    head: head,
    treeClean: tree.clean,
    treeDirtyFiles: tree.dirty,
    slotsVersion: slotsVersion,
    verdict: verdict,
    na: na,
    artifacts: artifacts.map(function (p) { return path.basename(p) + '（系统临时目录，已清理）'; }),
  };
}

/** 下一格：只打印、不派生、不写。停点格与已 left 格永不被选。 */
/** 把一格摊成「选格读数」。--cell= 与 nextCell 共用同一份形状，避免两处各拼一次。 */
function cellFact(c) {
  if (!c) return null;
  const draft = c.draft || 'NA(格位无 draft 路径)';
  let exists = false;
  try { exists = !!c.draft && fs.existsSync(abs(c.draft)); } catch (e) { exists = false; }
  return {
    ok: true,
    cell: c.id,
    kind: c.kind,
    draft: draft,
    draftExists: exists,
    // 过期判据（稿头「开刀父提交 = HEAD」vs 现 HEAD）本轮未实现，显式标 NA，不猜、不推进。
    stale: exists ? 'NA(过期判据本轮未实现，交编排层重钉)' : false,
    pointer: c.pointer || null,
  };
}

/** 显式钉格（--cell=，2026-11-16v）：编排层把「这一圈处理哪一格」钉死，不让两机各自 pick。 */
function cellFactById(id) {
  const q = readLine();
  if (!q) return null;
  return cellFact(picker.byId(q.cells, id));
}

function nextCell() {
  const q = readLine();
  if (!q) return { ok: false, why: 'NA(格位表读不到)', cell: null };
  const stops = picker.stops(q.cells, picker.DRAFT_KINDS);
  const c = pickDraftCell(q.cells);
  if (!c) {
    return {
      ok: true, cell: null,
      why: '没有可写的下一格（kind ∈ {knife, evidence}）；剩余未 left 的都是停点格，永不被选',
      stopCells: stops,
    };
  }
  return cellFact(c);
}

/** 手册 §10 自检反证：只在系统临时目录取证，不建仓库、不碰任何共享件。 */
/* 2026-11-19 · 去重器：同名 `## ` 出现多次时，判据只读第一份，后面那份被静默忽略。
   实证：一份稿里 7 对「骨架占位 ＋ 实内容」并存，实现审计永远读到「未落刀」，假红二十几条。
   规则：同名只保留正文最长的一份（等长保留靠后那份，实内容通常在后面），其余整节删掉。
   纯函数：只算新文本与将删清单，不写盘；写盘由命令面 --dedup 负责（默认干跑、--write 才落）。 */
function dedupPlan(src) {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const idx = [];
  lines.forEach(function (l, i) { if (/^##\s+/.test(l)) idx.push(i); });
  const segs = idx.map(function (i, k) {
    const j = k + 1 < idx.length ? idx[k + 1] : lines.length;
    return { name: lines[i].trim(), start: i, end: j, size: lines.slice(i + 1, j).join('\n').trim().length };
  });
  const byName = {};
  segs.forEach(function (s) { (byName[s.name] = byName[s.name] || []).push(s); });
  const drops = [];
  Object.keys(byName).forEach(function (name) {
    const list = byName[name];
    if (list.length < 2) return;
    let keep = list[0];
    list.forEach(function (s) { if (s.size >= keep.size) keep = s; });
    list.forEach(function (s) {
      if (s !== keep) drops.push({ name: name, line: s.start + 1, blank: s.size, keptLine: keep.start + 1, seg: s });
    });
  });
  if (!drops.length) return { src: src, drops: [], changed: false };
  const out = lines.slice();
  drops.slice().sort(function (a, b) { return b.seg.start - a.seg.start; }).forEach(function (d) {
    out.splice(d.seg.start, d.seg.end - d.seg.start);
  });
  return {
    src: out.join('\n'),
    drops: drops.map(function (d) { return { name: d.name, line: d.line, blank: d.blank, keptLine: d.keptLine }; }),
    changed: true
  };
}

function selfCheck() {
  const project = require('./tenonrail-paths.cjs').currentProject();
  if (!project?.takenOver || !project.project) return { ok: true, skipped: 'no-product', checks: [{ name: '独立公开仓未接管产品：写稿机自检不适用，跳过', ok: true }], slotsVersion: 'skipped', ruleStamp: 'NA(跳过)', head: 'NA(跳过)', treeClean: true, treeDirtyFiles: [] };
  const checks = [];
  function ck(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail || '' }); }
  /* 2026-11-28 零件A：机器影响面闸。知道"本次只改了哪些机器件"的调用方可设
     TENONRAIL_SCOPE_SELFCHECK=<逗号分隔零件文件名> 只跑相关零件自检；不设=全套（向后兼容、保安全）。
     注意：写稿 CLI 起稿时没有"本次改件"上下文（git diff 与本次写稿无关），所以默认全跑，
     只有套件机/进化机等明确知道改件的场景才传——收窄归机器一处管，不是各机自己猜。 */
  const scopeRaw = String(process.env.TENONRAIL_SCOPE_SELFCHECK || '').trim();
  const scopeSet = scopeRaw ? scopeRaw.split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean) : null;
  function partSelf(name) {
    return !scopeSet || scopeSet.indexOf(name) >= 0;
  }
  /* 组合表／档准入的唯一出处，自检直接转调它，不另抄一份判断。 */
  const deepRoot = require('./tenonrail-plan-deep-root.cjs');

  const before = [fileHashOrNA(lineRel()), fileHashOrNA(REL.queue), fileHashOrNA(REL.ledger)].join('|');
  const s = deriveSlots({});

  const shellAgain = spawnNode([abs(REL.gate), '--shell']);
  const headsAgain = parseHeads(shellAgain.out);

  ck('--shell exit 0 且吐节名', shellAgain.status === 0 && headsAgain.length > 0, 'status=' + shellAgain.status + ' heads=' + headsAgain.length);
  ck('槽表节名＝现跑 --shell 节名（不是手抄表）',
    JSON.stringify(s.heads) === JSON.stringify(headsAgain),
    '派生 ' + s.heads.length + ' 节／现跑 ' + headsAgain.length + ' 节');
  ck('槽表不认假骨架：checkWriteDraft 对空串与对骨架的 missing 不同', (function () {
    try {
      const lib = require(abs(REL.shellLib));
      const a = JSON.stringify(lib.checkWriteDraft('').missing || []);
      const b = JSON.stringify(lib.checkWriteDraft(shellAgain.out).missing || []);
      return a !== b;
    } catch (e) { return false; }
  })(), '转调现成 checkWriteDraft，不自造判定');
  ck('规范盖章戳取到', !/^NA\(/.test(s.ruleStamp), String(s.ruleStamp));
  ck('HEAD 取到', !/^NA\(/.test(s.head), String(s.head).slice(0, 12));
  ck('产品面口径走 tenonrail-product-surface.cjs', (function () {
    try {
      const p = require(abs(REL.surface));
      return p.isProductFile('content/js/a.js') === true && p.isProductFile('docs/a.md') === false;
    } catch (e) { return false; }
  })(), 'content/ 算产品面、docs/ 不算');
  ck('停点格永不被选中', (function () {
    const fake = [
      { id: 'D1', kind: 'device', pointer: null },
      { id: 'H1', kind: 'hold', pointer: null },
      { id: 'S1', kind: 'stamp', pointer: null },
      { id: 'O1', kind: 'out', pointer: null },
      { id: 'K1', kind: 'knife', pointer: null, draft: 'docs/wip/_drafts/x.md' },
      { id: 'K2', kind: 'knife', pointer: 'left', draft: 'docs/wip/_drafts/y.md' },
    ];
    const c = pickDraftCell(fake);
    return !!c && c.id === 'K1';
  })(), 'device/hold/stamp/out/left 全跳过');
  ck('槽表版本指纹可复算且只记不拦', /^[0-9a-f]{12}$/.test(s.slotsVersion), s.slotsVersion);
  const high = deriveSlots({ planVer: '2026-11-16a' });
  ck('槽表版本指纹随盖章档变化（治 R2）',
    s.slotsVersion !== high.slotsVersion,
    '无版本档指纹 ' + s.slotsVersion + ' ／高于盖章档指纹 ' + high.slotsVersion);
  ck('坏读数写 NA 不写占位绿', Array.isArray(s.na), 'na=' + s.na.length);
  ck('共享件字节未被自检改动',
    before === [fileHashOrNA(lineRel()), fileHashOrNA(REL.queue), fileHashOrNA(REL.ledger)].join('|'),
    '格位表／队列／事件账');
  /* 2026-11-25b（全机审查 W8）：原式前提不成立时恒 true（当前状态零覆盖）。
     改为双向：有 na 必 evidence-hold、无 na 不得 evidence-hold；树脏必 tree-dirty、树净不得 tree-dirty。 */
  ck('取证不足不伪装绿（双向）',
    s.na.length ? s.verdict === 'evidence-hold' : s.verdict !== 'evidence-hold',
    'verdict=' + s.verdict + ' na=' + s.na.length);
  ck('树脏时不写绿（双向）',
    s.treeClean ? s.verdict !== 'tree-dirty' : s.verdict === 'tree-dirty',
    '产品面脏件=' + s.treeDirtyFiles.length + ' verdict=' + s.verdict);

  // ── 2026-11-16b 治「假绿」的三条反证 ──────────────────────────────
  // 反证一：派生出差格时 verdict 绝不能是 green（本轮缺陷的现场）。
  ck('派生成功≠稿绿：差格非零不写 green',
    (s.missing.length + s.draftGaps.length + s.gaps.length) === 0 || s.verdict !== 'green',
    'verdict=' + s.verdict + ' 差格=' + (s.missing.length + s.draftGaps.length + s.gaps.length));

  // 反证二、三：造一份系统临时目录的必红稿，probePlan 不许把它报绿。
  let redProbe = null;
  let redTmp = '';
  let probeErr = '';
  try {
    redTmp = path.join(os.tmpdir(), 'tenonrail-dm-red-probe-' + process.pid + '-' + Date.now() + '.md');
    fs.writeFileSync(redTmp, '文档版本：2099-01-01a\n\n正文：空（自检反证用必红稿）\n', 'utf8');
    redProbe = probePlan(redTmp);
  } catch (e) {
    probeErr = String(e && e.message || e);
  } finally {
    try { if (redTmp && fs.existsSync(redTmp)) fs.unlinkSync(redTmp); } catch (e) { /* 临时件不构成判据 */ }
  }
  ck('已知双门红稿的 --probe 不报绿',
    !!redProbe && redProbe.ok && redProbe.draftGreen === false && redProbe.verdict !== 'green',
    redProbe ? ('draftExit=' + redProbe.draftExit + ' checkExit=' + redProbe.checkExit + ' FAIL=' + redProbe.failCount) : 'probe 取证失败：' + probeErr);
  ck('红稿的双门读数可复算（不靠猜）',
    !!redProbe && redProbe.ok && redProbe.checkExit !== 0 && redProbe.draftExit !== 0,
    redProbe ? ('draftExit=' + redProbe.draftExit + ' checkExit=' + redProbe.checkExit + ' FAIL=' + redProbe.failCount) : 'probe 取证失败：' + probeErr);

  // ── 2026-11-16c 填槽器四条反证（手册 §10 反证 2／5／7／8）────────────
  ck('缺槽不落笔：混进一个语义槽就整份不写盘',
    fillDecision({ nonWallGaps: ['活路节'], fillNamesPending: { walls: 40 } }).canWrite === false,
    '喂假读数测纯判定，不在仓里造文件');
  if (partSelf('tenonrail-draft-guide.cjs') || partSelf('tenonrail-change-mold.cjs')) {
    const review = require('./tenonrail-draft-guide.cjs').selfCheck();
    ck('四档指引与最小完整实现的取舍回执',review.ok,review.checks.filter(row=>!row.ok).map(row=>row.name).join('、'));
  }
  if (partSelf('tenonrail-draft-fill-heart.cjs')) ck('语义填格零件自检绿',
    require('./tenonrail-draft-fill-heart.cjs').selfCheck().ok === true,
    '拍板空不编／短词不进针／不改标记');
  /* 2026-11-17：余红不许只报人数（B-01 现场：看见「余 4 条」，看不见哪 4 条，只能回去读骨架稿）。
     有名单报名单；没名单必指路（blueprint 的 slots[]）；两种都不许退回「只剩一个数字」。 */
  ck('余红 na 没名单时必指路（不许只报人数）',
    (function () {
      const s = redNa('docs/x.md', 4, []);
      return /需人取证/.test(s) && /blueprint/.test(s) && /slots\[\]/.test(s);
    })(), redNa('docs/x.md', 4, []));
  ck('余红 na 有名单就报名单（不只报数）',
    /三态表、判据去向/.test(redNa('docs/x.md', 2, ['三态表', '判据去向'])),
    redNa('docs/x.md', 2, ['三态表', '判据去向']));
  ck('[FAIL] 而退出码 0 仍算红',
    isDraftGreen({ draftExit: 0, checkExit: 0, failCount: 1, writingGapCount: 0 }) === false &&
    isDraftGreen({ draftExit: 0, checkExit: 0, failCount: 0, writingGapCount: 0 }) === true,
    '严口径两枝都测，判据不许放宽');
  let frozenProbe = null;
  let frozenTmp = '';
  try {
    frozenTmp = path.join(os.tmpdir(), 'tenonrail-dm-frozen-probe-' + process.pid + '-' + Date.now() + '.md');
    fs.writeFileSync(frozenTmp, '状态：已开刀\n文档版本：2026-11-16a\n\n正文：自检用\n', 'utf8');
    frozenProbe = fillCell({ plan: frozenTmp, dryRun: true });
  } catch (e) { frozenProbe = null; } finally {
    try { if (frozenTmp && fs.existsSync(frozenTmp)) fs.unlinkSync(frozenTmp); } catch (e) { /* 临时件不构成判据 */ }
  }
  ck('已开刀稿拒改：C 层冻结、零写盘、退 4',
    !!frozenProbe && frozenProbe.frozen === true && frozenProbe.written === false && frozenProbe.exitCode === 4,
    frozenProbe ? ('frozen=' + frozenProbe.frozen + ' exit=' + frozenProbe.exitCode) : '冻结取证失败');
  const twoCells = fillCell({ cells: ['P1-01a', 'P1-02a'] });
  ck('一次两格拒绝退 2 且不写盘',
    twoCells.exitCode === 2 && twoCells.written === false,
    'exit=' + twoCells.exitCode + ' written=' + twoCells.written);

  // ── 2026-11-16d 填空图纸四条反证（手册 §10 反证 2／7／13 的延伸）────────
  ck('图纸不凭空造槽：四个正向源全空时零槽',
    blueprintSlots({ heads: [], present: [], missing: [], draftGaps: [], gaps: [] }).length === 0,
    '喂纯空读数测纯判定');
  ck('图纸不重复造槽：骨架节已在稿内时零槽',
    blueprintSlots({ heads: ['活路'], present: ['活路'], missing: [], draftGaps: [], gaps: [] }).length === 0,
    'heads − present 的差集');
  /* 2026-11-25b（全机审查 W5）：原来读自己源码查 '--check' 字面（改名即失效的假绿）。
     改为行为验：喂带 [FAIL]／门2 字样的输入，输出的槽位不得变成 --check 命令。 */
  ck('图纸槽源不含 --check：喂 [FAIL] 输入也不反推槽位', (function () {
    const out = blueprintSlots({
      heads: ['活路'], present: [], missing: ['[FAIL] 六项红'],
      draftGaps: ['[FAIL] 取证不足 --check 应停机'], gaps: [],
    });
    return out.every(function (s) {
      const text = JSON.stringify(s);
      return !/^\s*node .*--check/.test(String(s.fillBy || '')) && text.indexOf('[OK] 六项绿') < 0;
    });
  })(), '结构上无法从 [FAIL] 反推槽位（手册 §7）');
  let bpProbe = null;
  let bpTmp = '';
  try {
    bpTmp = path.join(os.tmpdir(), 'tenonrail-dm-blueprint-probe-' + process.pid + '-' + Date.now() + '.md');
    fs.writeFileSync(bpTmp,
      '文档版本：2026-11-16a\n状态：未开刀\n\n[FAIL] 绝不该变成槽的一行假红\n正文：空（自检反证用）\n', 'utf8');
    bpProbe = deriveBlueprint(bpTmp);
  } catch (e) { bpProbe = null; } finally {
    try { if (bpTmp && fs.existsSync(bpTmp)) fs.unlinkSync(bpTmp); } catch (e) { /* 临时件不构成判据 */ }
  }
  ck('真稿里的 [FAIL] 字面不变成槽，骨架槽仍按现网函数派生',
    !!bpProbe && bpProbe.ok &&
    bpProbe.slots.filter(function (x) { return x.slot.indexOf('绝不该变成槽') >= 0; }).length === 0 &&
    bpProbe.skeletonGaps.indexOf('活路节') >= 0,
    bpProbe ? ('slots=' + bpProbe.slotCount + ' skeleton=' + JSON.stringify(bpProbe.skeletonGaps)) : '图纸取证失败');

  // ── 2026-11-16e 体裁门四条反证（手册 §6：套错体裁＝套错凹槽）──────────
  const gProd = deriveSlots({});
  const gEv = deriveSlots({ genre: '取证件' });
  const gGateDead = deriveSlots({ genre: '闸面刀' });
  /* 2026-11-19：闸面刀下线后，"分档真改槽集"的载体换成取证件（四格 vs 四十节）；
     闸面刀这一格改成反向断言——档不在写路，连凹槽都不该派生出来。 */
  ck('体裁分档真改槽集：取证件只四格、远窄于产品刀；闸面刀已派生不出槽集',
    gProd.headCount === 40 && gEv.headCount === 4
      && gProd.heads.indexOf('函数推演') >= 0 && gGateDead.headCount === 0,
    '产品刀 ' + gProd.headCount + ' 节／取证件 ' + gEv.headCount + ' 节／闸面刀 ' + gGateDead.headCount + ' 节');
  ck('体裁入指纹：同稿两档不共用一张槽表',
    gProd.slotsVersion !== gEv.slotsVersion,
    gProd.slotsVersion + ' vs ' + gEv.slotsVersion);
  /* 2026-11-19 闸面刀档下线（主人令）：读兼容、写禁止。判据三处同一张表，不许各说一套。 */
  ck('闸面刀已下线：不可写，但历史稿仍读得出（读兼容／写禁止）',
    !deepRoot.writableTier('闸面刀') && deepRoot.TIER_LIST.indexOf('闸面刀') >= 0
      && deepRoot.parseIdentity('体裁：闸面刀\n本刀产品文件清单：无\n').tier === '闸面刀');
  ck('组合表：层不接受档（「总图纸＋闸面刀」「总规划＋产品刀」必须红）',
    deepRoot.combosCheck('体裁：总图纸\n档：闸面刀\n通道：日常\n').length > 0
      && deepRoot.combosCheck('体裁：总规划\n档：产品刀\n通道：特区\n').length > 0);
  ck('组合表：快稿不给取证件，子稿给',
    deepRoot.combosCheck('体裁：快稿\n档：取证件\n通道：日常\n').length > 0
      && deepRoot.combosCheck('体裁：子稿\n档：取证件\n通道：日常\n').length === 0);
  ck('分诊台：闸面诉求不起稿、产品件起稿、参考文档直写',
    (function () {
      const t = require('./tenonrail-draft-triage.cjs');
      return t.triage({ ask: '改发版机 chain 灯', target: 'docs/wip/a.md' }).action === 'direct'
        && t.triage({ ask: '落刀', target: 'content/js/a.js' }).action === 'draft'
        && t.triage({ ask: '方案', target: 'docs/03-参考-x.md' }).action === 'doc';
    })());
  if (partSelf('tenonrail-draft-analyze.cjs')) ck('分析器：只说写稿一件产品→快稿，不代选行业最优',
    (function () {
      const a = require('./tenonrail-draft-analyze.cjs').selfCheck();
      return a.ok;
    })());
  ck('体裁反锁：自称闸面刀却点名产品件 ⇒ 停派生不编',
    (function () {
      const r = matchGenre({ src: '体裁：闸面刀\n本刀产品文件清单：content/js/a.js\n' });
      return r.ok === false && r.fails.some(function (f) { return /闸面刀 却点名产品件/.test(f); });
    })(), '转调 checkGenreMismatch，不复制分档判据');
  ck('拼错体裁不静默回落产品刀',
    (function () {
      const r = matchGenre({ src: '', genre: '四不像' });
      const r2 = matchGenre({ src: '体裁：四不像\n' });
      return r.ok === false && r2.ok === false;
    })(), '--genre 拼错与稿内拼错都退 3，不许按产品刀跑');
  ck('总图纸／总规划是层不是拼错档',
    (function () {
      const a = matchGenre({ src: '体裁：总图纸\n通道：特区\n## 围墙\n' });
      const b = matchGenre({ src: '体裁：总规划\n通道：特区\n' });
      const c = matchGenre({ src: '体裁：子稿\n档：闸面刀\n通道：日常\n本刀产品文件清单：无\n' });
      return a.ok && a.genre === '总图纸' && b.ok && b.genre === '总规划'
        && c.ok && c.genre === '闸面刀';
    })(), '层走身份，档仍给 --shell');

  // ── 2026-11-16f 产品面对象门两条反证（手册 §6 第二层：对不存在的对象不施判）──
  // 判据对象是「本刀改动的产品 SQL 写路」；零产品件的刀没有这个对象。
  // 口径只有一处：稿里显式声明「本刀产品文件清单：无」才关门，其余一律照旧全考。
  const hp2 = require('./tenonrail-plan-harden.cjs').hasProductSurface;
  ck('对象门：明写「产品文件清单：无」才关门',
    hp2('本刀产品文件清单：无（纯闸刀）\n') === false && hp2('本刀产品文件清单：无\n') === false,
    '两形「无」都认');
  ck('对象门：产品刀与未写清单一律开门（不放宽）',
    hp2('本刀产品文件清单：content/js/a.js\n') === true &&
    hp2('本刀产品文件清单：\n\n## 活路\n') === true &&
    hp2('## 活路\n正文\n') === true,
    '没写清单／空标题／有文件 ⇒ 全按有产品面处理，宁可多考');

  // ── 2026-11-16g 活路 CLI 形态三条反证（手册 §6 第二层第二族）──────
  // 纯 CLI 刀没有 addEventListener，也没有「点击 → 函数」链；判据只在这个形态下收 scripts 站，
  // 且只核「文件在、行号在、反引号原文在该行附近」。页面刀口径必须一字不动（零放宽）。
  const liveG = require('./tenonrail-plan-live.cjs');
  const liveHead = '文档版本：2026-11-16a\n状态：未开刀\n\n## 活路\n\n非点击驱动。CLI 入口即脚本入口。\n\n'
    + '| 站 | 出处 | 动作 | 落地 |\n|---|---|---|---|\n';
  ck('活路 CLI 形态：站表原文对不上必红',
    liveG.checkLive(liveHead
      + '| A-01 | `scripts/lib/tenonrail-plan-live.cjs:1` `绝不存在的一行` | 收 | 改 |\n')
      .some(function (f) { return /活路原文不在/.test(f); }),
    '只核原文回读，不冒充点击');
  ck('活路 CLI 形态：站表齐就不报活路红（不拿点击模型判死）',
    liveG.checkLive(liveHead
      + '| A-01 | `scripts/lib/tenonrail-plan-live.cjs:1` `\'use strict\';` | 收 | 改 |\n').length === 0,
    '零页面站＋非点击驱动＋scripts 站＝CLI 形态');
  ck('活路页面刀不放宽：非点击驱动仍须写 regression|scripts 入口',
    liveG.checkLive(liveHead
      + '| A-01 | `content/js/a.js:10` `function foo() {` | 收 | 改 |\n')
      .some(function (f) { return /非点击驱动.*§4\.2-520/.test(f); }),
    '页面站照旧走点击/调用链，CLI 分支只认零页面站');

  // ── 2026-11-16i 格式槽（第三层）三条＋锚体检（第四层）五条反证（手册 §6）──────
  // 格式槽：节在、但节内形态不按 --shell 骨架写。正向来源是骨架全文，不读 [FAIL]。
  const shellFix = '体裁：闸面刀\n\n## 分刀\n\n| 刀 | 说明 | 套件 |\n|---|---|---|\n| A |  |  |\n\n'
    + '## 自测回归\n\n| # | 件 | 目标赋值 | 禁止错赋值（!/ 反锁） | 套件 |\n|---|---|---|---|---|\n| 1 |  |  |  |  |\n\n'
    + '## 执行记录\n\n- 键：值\n';
  const fmtLack = '## 分刀\n\n| 刀 | 说明 | 套件 |\n|---|---|---|\n| A | x | y |\n\n'
    + '## 自测回归\n\n| # | 件 | 套件 |\n|---|---|---|\n| 1 | a | b |\n\n## 执行记录\n\n- 键：值\n';
  const fmtFull = '## 分刀\n\n| 刀 | 说明 | 套件 |\n|---|---|---|\n| A | x | y |\n\n'
    + '## 自测回归\n\n| # | 件 | 目标赋值 | 禁止错赋值（!/ 反锁） | 套件 |\n|---|---|---|---|---|\n| 1 | a | b | c | d |\n\n'
    + '## 执行记录\n\n- 键：值\n';
  ck('格式槽：节在但表头缺列必报（骨架 5 列、稿写 3 列）',
    shellFormatSlots(shellFix, fmtLack).some(function (x) {
      return /表头缺列/.test(x.slot) && /禁止错赋值/.test(x.slot);
    }),
    '按 --shell 骨架列名判，缺一列就报，不按红项反推');
  ck('格式槽：列名齐就零槽（不误报多报）',
    shellFormatSlots(shellFix, fmtFull).length === 0,
    '宁可少报，不拿模糊匹配凑数');
  ck('格式槽：整节缺归空壳节，不重复报格式槽',
    shellFormatSlots(shellFix, '## 分刀\n\n| 刀 | 说明 | 套件 |\n|---|---|---|\n| A | x | y |\n')
      .every(function (x) { return !/自测回归/.test(x.slot); }),
    '整节缺＝空壳节槽的活，两处不重报');

  const osM = require('os');
  const aDir = fs.mkdtempSync(path.join(osM.tmpdir(), 'tenonrail-anchor-'));
  fs.mkdirSync(path.join(aDir, 'scripts', 'lib'), { recursive: true });
  const aBody = [];
  for (let i = 1; i <= 30; i++) aBody.push('// 第' + i + '行');
  aBody[9] = 'function target(a, b) {';
  aBody[24] = 'function other(x) {';
  aBody[25] = 'function other(x) {';
  fs.writeFileSync(path.join(aDir, 'scripts', 'lib', 't.cjs'), aBody.join('\n') + '\n', 'utf8');
  ck('锚体检：窗口内命中记 ok',
    auditAnchors('看 `scripts/lib/t.cjs:10` `function target(a, b) {` 这行。', aDir).okCount === 1,
    '行号对且原文在附近');
  const aDrift = auditAnchors('看 `scripts/lib/t.cjs:20` `function target(a, b) {` 这行。', aDir);
  ck('锚体检：行号漂但原文唯一 ⇒ drift 并给建议行号',
    aDrift.driftCount === 1 && aDrift.drift[0].suggestLine === 10,
    '只给建议行号，不改稿（改稿是人的事）');
  ck('锚体检：引用行已变、窗口仍含引文 ⇒ stale-cite（不进 ok／drift）', (function () {
    const staleDir = fs.mkdtempSync(path.join(osM.tmpdir(), 'tenonrail-anchor-stale-'));
    fs.mkdirSync(path.join(staleDir, 'scripts', 'lib'), { recursive: true });
    const sb = [];
    for (let i = 1; i <= 15; i++) sb.push('// ' + i);
    sb[8] = 'function target(a, b) {';
    sb[9] = 'function renamed(a, b) {';
    fs.writeFileSync(path.join(staleDir, 'scripts', 'lib', 't.cjs'), sb.join('\n') + '\n', 'utf8');
    const aStale = auditAnchors('看 `scripts/lib/t.cjs:10` `function target(a, b) {` 这行。', staleDir);
    try { fs.rmSync(staleDir, { recursive: true, force: true }); } catch (e) { /* temp */ }
    return aStale.staleCiteCount === 1 && aStale.okCount === 0 && aStale.driftCount === 0;
  })(), '勘误 A-1：须重新取证，不是重钉行号');
  const aAmb = auditAnchors('看 `scripts/lib/t.cjs:20` `function other(x) {` 这行。', aDir);
  ck('锚体检：原文命中多行 ⇒ ambiguous，不猜',
    aAmb.ambiguousCount === 1 && aAmb.driftCount === 0,
    '两处就不猜（与 knife-parts/line-drift.cjs 同口径）');
  ck('锚体检：无紧邻原文 ⇒ bare，不冒充已验',
    auditAnchors('看 `scripts/lib/t.cjs:12` 这一处（无原文）。', aDir).bareCount === 1,
    '唯一性不可验就如实说，不当 ok');
  ck('锚体检：反引号里就是路径:行号时不把它当原文（防引文整体错位）',
    (function () {
      const r = auditAnchors('| A | `scripts/lib/t.cjs:10` | 收 |\n', aDir);
      return r.bareCount === 1 && r.ambiguousCount === 0 && r.driftCount === 0;
    })(),
    '引用串自身不是原文——2026-11-16h 实证：收进来会让其后引文整体错位');

  // 引文槽（2026-11-16k）：bare 不是「可接受状态」，它是缺格。落笔前就该摊在图纸上。
  ck('引文槽：bare 锚进图纸且必填，同一 file:line 只造一条（稿内行号收进 source）', (function () {
    const bare = auditAnchors(
      '| A | `scripts/lib/t.cjs:12` |\n| B | `scripts/lib/t.cjs:12` |\n', aDir
    ).anchors.filter(function (x) { return x.status === 'bare'; });
    const sl = blueprintSlots({ bareAnchors: bare });
    const got = sl.filter(function (x) { return x.kind === '引文槽'; });
    return got.length === 1 && got[0].slot === 'scripts/lib/t.cjs:12' && !got[0].optional &&
      /:1、:2/.test(got[0].source);
  })(), '两处引用同一条锚只造一格，必填（不可验＝不能当证据）');
  ck('引文槽正反一对：补上紧邻原文即消失（不是永远挂着一条）', (function () {
    const bare = auditAnchors('看 `scripts/lib/t.cjs:10` 这一处。', aDir)
      .anchors.filter(function (x) { return x.status === 'bare'; });
    const fixed = auditAnchors('看 `scripts/lib/t.cjs:10` `function target(a, b) {` 这一处。', aDir);
    const n0 = blueprintSlots({ bareAnchors: bare }).filter(function (x) { return x.kind === '引文槽'; }).length;
    const n1 = blueprintSlots({
      bareAnchors: fixed.anchors.filter(function (x) { return x.status === 'bare'; }),
    }).filter(function (x) { return x.kind === '引文槽'; }).length;
    return n0 === 1 && n1 === 0 && fixed.okCount === 1;
  })(), '补原文 ⇒ bare 转 ok ⇒ 引文槽归零');
  ck('引文槽机械补：bare 按现网该行补紧邻原文即转 ok', (function () {
    const out = fillBareQuotes('看 `scripts/lib/t.cjs:10` 这一处。', aDir);
    const after = auditAnchors(out.src, aDir);
    return out.filled === 1 && after.okCount === 1 && after.bareCount === 0
      && /function target\(a, b\) \{/.test(out.src);
  })(), '--fill 补的是现网第 10 行，不是编的');
  ck('引文槽机械补：行短于 8 字不猜', (function () {
    const shortDir = fs.mkdtempSync(path.join(osM.tmpdir(), 'tenonrail-anchor-short-'));
    fs.mkdirSync(path.join(shortDir, 'scripts', 'lib'), { recursive: true });
    fs.writeFileSync(path.join(shortDir, 'scripts', 'lib', 's.cjs'), 'ok\n', 'utf8');
    const out = fillBareQuotes('看 `scripts/lib/s.cjs:1` 这一处。', shortDir);
    try { fs.rmSync(shortDir, { recursive: true, force: true }); } catch (e) { /* 临时 */ }
    return out.filled === 0 && out.skipped.length === 1;
  })(), '短行不可验，不停机乱补');
  ck('不传 bareAnchors 时不出引文槽（不凭空虚报）',
    blueprintSlots({ heads: [], present: [], missing: [], draftGaps: [], gaps: [] })
      .every(function (x) { return x.kind !== '引文槽'; }),
    '没读数就没有这一格');
  ck('anchorsExitCode：bare 默认不红、--strict 才红；drift／missing／stale-cite 退 1；缺读数退 2', (function () {
    const mk = (o) => Object.assign({ driftCount: 0, missingCount: 0, bareCount: 0, staleCiteCount: 0 }, o);
    return anchorsExitCode(mk({ bareCount: 2 }), false) === 0 &&
      anchorsExitCode(mk({ bareCount: 2 }), true) === 1 &&
      anchorsExitCode(mk({ driftCount: 1 }), false) === 1 &&
      anchorsExitCode(mk({ missingCount: 1 }), true) === 1 &&
      anchorsExitCode(mk({ staleCiteCount: 1 }), false) === 1 &&
      anchorsExitCode(null, false) === 2;
  })(), '退几由纯函数定，不藏在 spawn 里');

  // 六项章（2026-11-16n）：相位只认文首、退码归一、合判优先级——全部喂假读数，不 spawn。
  const six = chk.judgeSix;
  ck('headOpened 只认文首状态行', chk.headOpened('# 稿\n\n状态：已开刀。人写开工。\n') === true &&
    chk.headOpened('# 稿\n\n正文说：不许靠改文首状态行蒙过去。\n') === false,
    '正文引文不算状态声明（2026-11-16m 假红的机器侧口径）');
  ck('headOpened 不认文末才出现的状态行', (function () {
    const body = [];
    for (let i = 0; i < 40; i++) body.push('第' + (i + 1) + ' 行');
    body.push('状态：已开刀');
    return chk.headOpened(body.join('\n')) === false;
  })(), '前 ' + chk.HEAD_LINES + ' 行以外不算文首');
  ck('judgeSix：六项全 0 才是绿', (function () {
    const r = six({ opened: false, items: [{ id: 'draft-selfcheck', exit: 0 }, { id: 'plan-cut', exit: 0, usage: 0 }] });
    return r.ok && r.exitCode === 0 && r.verdict === 'green' && r.gaps.length === 0;
  })(), '绿要真的零红，不是「没报错」');
  ck('judgeSix：未开刀稿第六项红归 4 不归 1', (function () {
    const r = six({ opened: false, items: [{ id: 'draft-selfcheck', exit: 0 }, { id: 'plan-cut', exit: 0, usage: 1 }] });
    return !r.ok && r.exitCode === 4 && r.verdict === 'state-hold' && /not-opened/.test(r.structural);
  })(), 'plan-cut 对未开刀稿退 0 只打 [用法]，只认退码就会把它读成绿');
  ck('judgeSix：同一读数在已开刀态归 1（相位一换，红就变成稿的）', (function () {
    const r = six({ opened: true, items: [{ id: 'draft-selfcheck', exit: 0 }, { id: 'plan-cut', exit: 0, usage: 1 }] });
    return !r.ok && r.exitCode === 1 && r.verdict === 'six-red';
  })(), '相位不改判据，只改归属');
  ck('judgeSix：draft-selfcheck 的 2 归 3（取不到稿是证据不足，不是用法红）', (function () {
    const r = six({ opened: true, items: [{ id: 'draft-selfcheck', exit: 2 }, { id: 'plan-cut', exit: 0 }] });
    return r.exitCode === 3 && r.verdict === 'evidence-hold';
  })(), '退码归一只在 normExit 一处');
  ck('judgeSix：取证优先于状态槽与用法', (function () {
    const a = six({ opened: false, items: [{ id: 'draft-selfcheck', exit: 3 }, { id: 'plan-cut', exit: 0, usage: 2 }] });
    const b = six({ opened: true, items: [{ id: 'draft-selfcheck', exit: 2 }, { id: 'plan-cut', exit: 4 }] });
    return a.exitCode === 3 && b.exitCode === 3;
  })(), '3 在 4／2 之前：取不到证就别判状态');
  ck('judgeSix：零读数不当绿', six({ opened: true, items: [] }).exitCode === 3, '没读数就没有这一章');

  // 交付门（2026-11-16o）：绿是必要条件，凭据齐才是充分条件。全部喂假读数，不 spawn。
  const dg = dlv.deliverGate;
  const dGreen = {
    plan: 'x.md', planVer: '2026-11-16o', head: 'abc1234', slotsVersion: 'sv1',
    opened: true, sixGreen: true, verdict: 'green', exitCode: 0, gaps: [], structural: '',
    items: [{ id: 'draft-selfcheck', exit: 0, failCount: 0 }, { id: 'plan-cut', exit: 0, failCount: 0 }],
  };
  {
    const version='1'.repeat(64),identity='2'.repeat(64),sha256='3'.repeat(64);
    const review={ok:false,version,identity,needsReview:true,findings:['审查原件']};
    const intent={ok:false,checked:true,review,version,sha256,missing:['唯一阻断']};
    const draft={ok:false,missing:[...intent.missing],intent};
    const gate={verdict:'write-incomplete',deliverable:false,exitCode:1,blockedBy:['写未完：唯一阻断']};
    ck('复审等待不交付，须有同版本同阻断和唯一待审原因',pendingReview(draft,gate)?.identity===identity
      && !pendingReview(draft,{...gate,deliverable:true}) && !pendingReview(draft,{...gate,blockedBy:['别的错误']})
      && !pendingReview({...draft,missing:[...draft.missing,'引文漂移']},gate)
      && [{needsReview:false},{version:sha256},{identity:''},{findings:['审查原件','行为失败']}]
        .every(change=>!pendingReview({...draft,intent:{...intent,review:{...review,...change}}},gate)));
    ck('填槽失败、缺证和部分填槽不得转入复审等待',cleanFillForReview({ok:true,exitCode:0})
      && [{ok:false},{exitCode:1},{na:['缺依据']},{heartUnfillable:['锚']},{failed:['自检']},{missing:['空槽']}]
        .every(change=>!cleanFillForReview({ok:true,exitCode:0,...change})));
    const wait={...gate,reviewPending:pendingReview(draft,gate)};
    const stopped={ok:false,exitCode:3,unfillable:['唯一阻断']};
    ck('复审同一阻断在填槽和交付重复出现只等一次，其他缺口仍报错',
      cleanFillForReview(stopped,wait) && !cleanFillForReview(stopped,gate)
      && !cleanFillForReview({...stopped,unfillable:['错稿']},wait)
      && !cleanFillForReview({...stopped,na:['读数缺失']},wait)
      && !cleanFillForReview({...stopped,unfillable:['唯一阻断','另错']},wait));
  }
  ck('deliverGate：六项绿且凭据齐 ⇒ 可交付，artifacts 三类齐',
    (function () {
      const r = dg(dGreen);
      const kinds = (r.artifacts || []).map(function (a) { return a.kind; }).sort().join(',');
      return r.deliverable === true && r.exitCode === 0 && r.verdict === 'deliverable' &&
        r.blockedBy.length === 0 && kinds === 'draft,readings,stamp';
    })(), '六项绿 ＋ 凭据齐，两个条件都成立才放行');
  ck('deliverGate：六项绿但凭据缺 ⇒ 退 3 不可交付（绿 ≠ 可交）', (function () {
    const a = dg(Object.assign({}, dGreen, { head: '' }));
    const b = dg(Object.assign({}, dGreen, { planVer: 'NA(稿头未写文档版本)' }));
    const c = dg(Object.assign({}, dGreen, { items: [] }));
    return a.exitCode === 3 && b.exitCode === 3 && c.exitCode === 3 &&
      a.deliverable === false && /凭据缺/.test(a.blockedBy.join(''));
  })(), '不做这一层，下游就只能自己看退出码——那正是 --check 撞过的坑');
  ck('deliverGate：非绿透传原码，不改写成「交付失败」', (function () {
    const st = dg({ plan: 'x.md', exitCode: 4, sixGreen: false, verdict: 'state-hold',
      gaps: ['plan-cut：用法红×1'], structural: 'not-opened', items: [{ id: 'a', exit: 0 }] });
    const six1 = dg(Object.assign({}, dGreen, { exitCode: 1, sixGreen: false, verdict: 'six-red', gaps: ['b：exit=1'] }));
    return st.exitCode === 4 && st.verdict === 'state-hold' && /not-opened/.test(st.blockedBy.join('')) &&
      six1.exitCode === 1 && six1.verdict === 'six-red';
  })(), '4 是状态槽未满足，写成交付失败会让人去改判据放行');
  ck('deliverGate：退出码 0 却说不出六项绿 ⇒ 3 取证不足（读数自相矛盾）', (function () {
    const a = dg(Object.assign({}, dGreen, { sixGreen: undefined }));
    const b = dg(null);
    return a.exitCode === 3 && b.exitCode === 3 && a.deliverable === false && b.deliverable === false;
  })(), '精简读数不许过门');
  ck('交付门不写盘、不自己 spawn：只转调 checkSix 与 deliverGate（§4.2-634）', (function () {
    const src = String(deliverOne);
    return /checkSix\(/.test(src) && /deliverGate\(/.test(src) && !/spawn/.test(src) &&
      !/writeFileSync/.test(String(dg)) && !/writeFileSync/.test(src);
  })(), '二段式：--check 出读数，本门只判能不能交');
  ck('写完门和落刀同查原文，表格转义可读，错误引文在盖齐前阻断且原稿不变', (function () {
    const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'tenonrail-write-citation-'));
    try {
      const full=path.join(dir,'docs/wip/_drafts/p.md');
      fs.mkdirSync(path.dirname(full),{recursive:true});
      fs.mkdirSync(path.join(dir,'content'));
      fs.writeFileSync(path.join(dir,'content/choice.js'),'if (first || second) {\n');
      const tick=String.fromCharCode(96);
      const trial=part=>{
        const src='## 落刀正文\n| '+tick+'content/choice.js:1'+tick+' '+tick+'if (first \\|\\| '+part+') {'+tick+' |\n';
        fs.writeFileSync(full,src);
        const draft=verifyDraftCitations(dir,full,src,{ok:true,missing:[]});
        const result=dlv.writeCompleteGate({...dGreen,opened:false},draft);
        return result.deliverable===(part==='second') && fs.readFileSync(full,'utf8')===src
          && (part==='second' || result.blockedBy.some(msg=>msg.includes('对不上唯一行')));
      };
      return trial('second') && trial('third');
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  })(), '已开刀走原交付门，未施工稿引用须能落刀');
  ck('写完门：未开刀＋checkWriteDraft.ok＋凭据齐 ⇒ write-complete', (function () {
    const w = dlv.writeCompleteGate(Object.assign({}, dGreen, { opened: false }), { ok: true, missing: [] });
    return w.deliverable === true && w.exitCode === 0 && w.verdict === 'write-complete' && w.phase === 'write';
  })(), '未开刀不因 plan-cut 退 4；写完才是这一相位的终点');
  ck('写完门：checkWriteDraft 没过 ⇒ write-incomplete 退 1，不退 4', (function () {
    const w = dlv.writeCompleteGate(Object.assign({}, dGreen, { opened: false, exitCode: 4, sixGreen: false, verdict: 'state-hold' }),
      { ok: false, missing: ['落刀正文可拆步或精确实现 diff'] });
    return w.deliverable === false && w.exitCode === 1 && w.verdict === 'write-incomplete'
      && /写未完/.test((w.blockedBy || []).join(''));
  })(), '退 1 才是「稿没写完」；退 4 会让人把 --deliver 当成可跳过');
  ck('写完门：已开刀不走写完门', (function () {
    const w = dlv.writeCompleteGate(dGreen, { ok: true, missing: [] });
    return w.deliverable === false && w.verdict === 'not-write-phase';
  })(), '已开刀仍走 cut 交付门');
  ck('deliverOne 未开刀转调 writeCompleteGate', /writeCompleteGate\(/.test(String(deliverOne)),
    '未开刀终点必须过写完门，不能停在 deliverGate 的 4');

  // 命令面核（2026-11-16p，第八零件）：只守诚实——写出来的必须真、标了未落地的必须真没落地。
  // 全部喂假文本与假源码，不读真手册、不读真文件（真手册的读数归 --surface 自己报）。
  const surfDoc = [
    '```',
    'node scripts/a.cjs --ok',
    'node scripts/nowhere.cjs --x',
    'node scripts/a.cjs --dead',
    '# unlanded: 以下未落地',
    'node scripts/a.cjs --done',
    '```',
    '```',
    'node scripts/a.cjs --next | --once',
    '```',
  ].join('\n');
  const surfSrc = {
    'scripts/a.cjs': "const UNIMPLEMENTED = ['--dead'];\nargv.indexOf('--ok');\nargv.indexOf('--done');\nargv.indexOf('--next');\nargv.indexOf('--once');",
    'scripts/nowhere.cjs': null,
  };
  const sr = surf.surfaceDiff({ docText: surfDoc, sources: surfSrc });
  ck('命令面核：写了的脚本必须存在（missing）／写了的命令必须在源码里（ghost）',
    sr.counts.missing === 1 && sr.counts.ghost === 1 &&
    sr.missing[0].file === 'scripts/nowhere.cjs' && sr.ghost[0].cmd === '--dead',
    '手册说有的，必须真有；这一档不红，手册就又开始长幽灵命令');
  ck('命令面核：标了未落地的必须真没落地（已落地 ⇒ stale，标记过期同样是谎）',
    sr.counts.stale === 1 && sr.stale[0].cmd === '--done' && sr.ok === false && sr.exitCode === 1,
    '只查一个方向会漏掉「说是欠账其实早还完了」，那种表比不写还误事');
  ck('命令面核：围栏外不算命令表，多枝按 | 切，出围栏复位未落地段',
    sr.rows === 6 && (function () {
      const d = ['正文提一句 node scripts/nowhere.cjs --x 不算', '```', '# unlanded: 以下未落地',
        'node scripts/a.cjs --later', '```', '```', 'node scripts/a.cjs --ok', '```'].join('\n');
      const r = surf.surfaceDiff({ docText: d, sources: { 'scripts/a.cjs': "argv.indexOf('--ok');argv.indexOf('--later');" } });
      return r.rows === 2 && r.pending.length === 0 && r.stale.length === 1;
    })(), '--later 已落地却标了未落地 ⇒ stale；第二块的 --ok 不许继承上一块的段');

  // 换新器（2026-11-16q，第九零件）：重钉只改「drift 且唯一可定位、且非区间锚」的行号。
  // 全部喂假读数（假 audit），不读真文件、不写盘——真稿的重钉读数归 --renew 自己报。
  const rnwSrc = [
    '一 `scripts/a.cjs:12` `const alpha = 1;`',
    '二 `scripts/a.cjs:20-29` `beta();`',
    '三 `scripts/a.cjs:40` `gamma();` `scripts/b.cjs:8` `delta();`',
  ].join('\n');
  const rnwAudit = { anchors: [
    { file: 'scripts/a.cjs', line: 12, mdLine: 1, quote: 'const alpha = 1;', status: 'drift', suggestLine: 30 },
    { file: 'scripts/a.cjs', line: 20, to: 29, mdLine: 2, quote: 'beta();', status: 'drift', suggestLine: 44 },
    { file: 'scripts/a.cjs', line: 40, mdLine: 3, quote: 'gamma();', status: 'drift', suggestLine: 55 },
    { file: 'scripts/b.cjs', line: 8, mdLine: 3, quote: 'delta();', status: 'drift', suggestLine: 9 },
    { file: 'scripts/c.cjs', line: 5, mdLine: 4, quote: 'eps();', status: 'ambiguous' },
    { file: 'scripts/d.cjs', line: 6, mdLine: 5, quote: '', status: 'bare' },
  ] };
  const rnwPlan = rnw.renewPlan(rnwSrc, rnwAudit);
  ck('换新器：只钉 drift 单行锚，区间锚进 manual、ambiguous 进 blocked、bare 不动',
    rnwPlan.edits.length === 3 && rnwPlan.manual.length === 1 &&
    rnwPlan.manual[0].to === 29 && rnwPlan.blocked.length === 1 &&
    rnwPlan.bareCount === 1 && rnwPlan.driftTotal === 4 && rnwPlan.repairable === 3,
    '区间锚漂了以后起止是几行无从确定，改一头就是造一条新假锚');
  ck('换新器：同一行两条锚按列位从右到左替换，左位移不串味',
    (function () {
      const out = rnw.applyRenew(rnwSrc, rnwPlan.edits);
      const l3 = out.split('\n')[2];
      return out.split('\n')[0].indexOf('scripts/a.cjs:30') >= 0 &&
        out.split('\n')[1].indexOf('scripts/a.cjs:20-29') >= 0 &&
        l3.indexOf('scripts/a.cjs:55') >= 0 && l3.indexOf('scripts/b.cjs:9') >= 0 &&
        l3.indexOf('gamma();') >= 0 && l3.indexOf('delta();') >= 0;
    })(), '同行两锚若从左往右改，第一条长度一变第二条的列位就错——错得还很像对的');
  ck('去重器：同名两节只留正文最长的一份（等长留靠后）', (function () {
    const md = ['# t', '## 实现审计', '未落刀', '', '## 变更日志', '', '## 实现审计', '网页枝：a.js:1 完成度：未开刀', '漏洞：无', '改坏：无', ''].join('\n');
    const r = dedupPlan(md);
    return r.changed && r.drops.length === 1 && r.drops[0].name === '## 实现审计'
      && r.drops[0].line === 2 && r.src.indexOf('未落刀') < 0 && r.src.indexOf('网页枝') > 0;
  })(), '判据只读第一份：不删占位那份，实内容就永远被静默忽略');
  ck('去重器：无重复时零改动（幂等）', (function () {
    const md = ['# t', '## 甲', 'x', '', '## 乙', 'y', ''].join('\n');
    const r = dedupPlan(md);
    return !r.changed && r.drops.length === 0 && r.src === md;
  })(), '幂等是硬要求：重跑一次不许再删一遍，否则第二次会把保留下来的那份也吃掉');
  ck('去重器：不同名各一份不动', (function () {
    const md = ['## 甲', 'aaa', '## 乙', 'bbb'].join('\n');
    const r = dedupPlan(md);
    return !r.changed && r.src.split('\n').length === 4;
  })(), '只碰同名节，别的节一个字节都不许动');
  ck('换新器：退码四分支（钉完 0／还有漂 1／取证不足 3／读数缺失 2）',
    rnw.renewExitCode({ driftLeft: 0, ambiguousCount: 0, missingCount: 0 }) === 0 &&
    rnw.renewExitCode({ driftLeft: 2 }) === 1 &&
    rnw.renewExitCode({ driftLeft: 0, ambiguousCount: 1 }) === 3 &&
    rnw.renewExitCode({ driftLeft: 0, missingCount: 1 }) === 3 &&
    rnw.renewExitCode(null) === 2,
    'ambiguous 在这里算 3 而 --anchors 记 0：体检只出读数，执行器说「钉完了」就必须真能定位');

  if (partSelf('tenonrail-draft-order.cjs')) {
    const ordSc = require('./tenonrail-draft-order.cjs').selfCheck();
    ck('施工顺序图纯件自检绿', ordSc.ok,
      (ordSc.lines || []).filter(function (l) { return /FAIL/.test(l); }).join(' | '));
  }

  if (partSelf('tenonrail-draft-order-hint.cjs')) {
    const hintSc = require('./tenonrail-draft-order-hint.cjs').selfCheck();
    ck('orderHint 纯件自检绿', hintSc.ok,
      (hintSc.lines || []).filter(function (l) { return /FAIL/.test(l); }).join(' | '));
  }

  if (partSelf('tenonrail-draft-freeze-state.cjs')) {
    const frzSc = require('./tenonrail-draft-freeze-state.cjs').selfCheck();
    ck('冻结凭据对账纯件自检绿', frzSc.ok,
      (frzSc.lines || []).filter(function (l) { return /FAIL/.test(l); }).join(' | '));
  }
  ck('deliverGate：有 plan-freeze.lock 且现稿 sha 不一致 ⇒ 3（A-3）', (function () {
    const r = dg(dGreen, { freezeCtx: { lock: { sha256: 'locksha' }, planSha256: 'livesha' } });
    return r.exitCode === 3 && r.deliverable === false && /冻结凭据/.test((r.blockedBy || []).join(''));
  })(), '凭据齐不等于对着当前冻结态');
  ck('deliverGate：锁与现稿 sha 对齐时可交且 artifacts 含 freeze', (function () {
    const r = dg(dGreen, {
      freezeCtx: { lock: { sha256: 'same', blob: 'bb' }, planSha256: 'same', lockFile: 'docs/wip/_z-plan-freeze.lock' },
    });
    const kinds = (r.artifacts || []).map(function (a) { return a.kind; }).sort().join(',');
    return r.deliverable === true && kinds === 'draft,freeze,readings,stamp';
  })(), '');

  if (partSelf('tenonrail-draft-zone.cjs')) {
    const zoneLibSc = require('./tenonrail-draft-zone.cjs');
    const zsc = zoneLibSc.selfCheck();
    ck('特区骨架自检绿', zsc.ok,
      (zsc.lines || []).filter(function (l) { return /FAIL/.test(l); }).join(' | '));
  }
  let zBp = null;
  let zFill = null;
  let zProbe = null;
  let zSix = null;
  let zTmp = '';
  try {
    const built = require('./tenonrail-draft-plan.cjs').buildPlan({
      target: 'docs/wip/_drafts/zone-selfcheck.md', zone: true, cells: 2,
      ver: '2026-11-18a', title: '自检特区',
    });
    zTmp = path.join(os.tmpdir(), 'tenonrail-zone-bp-' + process.pid + '.md');
    fs.writeFileSync(zTmp, built.md, 'utf8');
    zBp = deriveBlueprint(zTmp);
    zFill = fillCell({ plan: zTmp, dryRun: true });
    zProbe = probePlan(zTmp);
    zSix = checkSix(zTmp);
  } catch (e) {
    zBp = { ok: false, err: String(e && e.message || e) };
  } finally {
    try { if (zTmp && fs.existsSync(zTmp)) fs.unlinkSync(zTmp); } catch (e) { /* 临时件不构成判据 */ }
  }
  ck('特区总图纸 --blueprint 不套产品刀四十一节',
    !!zBp && zBp.zone === true && zBp.genre === '总图纸' && !zBp.genreFails,
    zBp ? ('slots=' + zBp.slotCount + ' required=' + zBp.requiredCount) : '未派生');
  ck('特区总图纸不填墙／不进 --draft／不跑六项',
    !!zFill && zFill.written === false && zFill.exitCode === 2 && /不填子稿台账墙/.test(zFill.reason)
      && !!zProbe && zProbe.skipShell === true && zProbe.verdict === 'not-cut-draft'
      && !!zSix && zSix.skipShell === true && zSix.exitCode === 2 && zSix.items.length === 0,
    zFill ? zFill.reason : '未测填格');
  let pBp = null;
  let pTmp = '';
  try {
    pTmp = path.join(os.tmpdir(), 'tenonrail-plan-bp-' + process.pid + '.md');
    fs.writeFileSync(pTmp, '体裁：总规划\n通道：特区\n方法论、顺序\n', 'utf8');
    pBp = deriveBlueprint(pTmp);
  } catch (e) {
    pBp = { ok: false, err: String(e && e.message || e) };
  } finally {
    try { if (pTmp && fs.existsSync(pTmp)) fs.unlinkSync(pTmp); } catch (e) { /* 临时件不构成判据 */ }
  }
  ck('总规划 --blueprint 不套四十一节也不套十六节',
    !!pBp && pBp.ok && pBp.planDoc === true && pBp.genre === '总规划' && pBp.requiredCount === 0 && pBp.zone !== true,
    pBp ? ('genre=' + pBp.genre + ' zone=' + pBp.zone) : '未派生');

  return {
    ok: checks.every(function (c) { return c.ok; }),
    checks: checks,
    slotsVersion: s.slotsVersion,
    ruleStamp: s.ruleStamp,
    head: s.head,
    treeClean: s.treeClean,
    treeDirtyFiles: s.treeDirtyFiles,
  };
}

/** 交付成功的"盖章三件"（2026-11-28 根修：单点定义，CLI --deliver 与零成本入口 --ask 都调它）。
 *  此前 finishDeliver 只写在 CLI 主入口，ask 直调 lib.deliverOne 判绿却没盖章——稿面"写作成稿：未齐"，
 *  落刀门 draft-not-green 拒开。盖章是交付成功的同一步，不是事后补票。
 *  @returns {boolean} 是否真盖了章（未绿不盖、只记一次 check） */
function finishDeliver(planRel, r) {
  const rel = String(planRel || '').split(String.fromCharCode(92)).join('/');
  const rec = require('./tenonrail-deliver-receipt.cjs');
  const ledger = function (action) {
    try { require('./tenonrail-machine-ledger.cjs').record(ROOT, action, rel); } catch (e) { /* 记账失败不挡盖章 */ }
  };
  if (r && r.exitCode === 0 && r.deliverable !== false) {
    // --ask 与 --deliver 共用交付口。只记本次中控原派发，不从历史稿补绑。
    const runId=process.env.TENONRAIL_WORKFLOW_DISPATCH;
    if(runId && runId===process.env.TENONRAIL_CONSOLE_RUNID && /^docs\/wip\/_drafts\/[^/\\:]+\.md$/.test(rel)) {
      try {
        const {taskId,args}=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
        const ask=args?.find(arg=>arg.startsWith('--ask='))?.slice(6);
        const project=require('./tenonrail-paths.cjs').currentProject();
        if(taskId && project?.takenOver && project.projectHome) {
          const file=path.resolve(ROOT,rel);
          if(path.relative(file,fs.realpathSync(file))) throw Error('稿路径不可核验');
          const {steps,problems}=require('./tenonrail-knife-machine.cjs').parseLand(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n'),[]);
          r.implementation=require('./tenonrail-change-mold.cjs').draftImplementation({
            project:project.project,taskId,runId,home:project.projectHome,steps,problems,delivery:r,ask});
        }
      } catch { console.error('[写稿] 本单改法分析缺证，不代签产品测试'); }
    }
    rec.stampDraft(rel, r.phase || (r.opened ? 'cut' : 'write'));
    ledger('deliver');
    rec.write(rel, r);
    return true;
  }
  if (r && r.ok) ledger('check');
  return false;
}

module.exports = {
  REL: REL,
  ROOT: ROOT,
  deriveSlots: deriveSlots,
  dedupPlan: dedupPlan,
  probePlan: probePlan,
  checkSix: checkSix,
  deliverOne: deliverOne,
  finishDeliver: finishDeliver,
  cleanFillForReview, probeReviewOnly,
  deliverGate: dlv.deliverGate,
  writeCompleteGate: dlv.writeCompleteGate,
  missingArtifacts: dlv.missingArtifacts,
  surfaceDiff: surf.surfaceDiff,
  parseDocCommands: surf.parseDocCommands,
  renewPlan: rnw.renewPlan,
  applyRenew: rnw.applyRenew,
  renewExitCode: rnw.renewExitCode,
  openedHeadRollbackEdits: rnw.openedHeadRollbackEdits,
  applyOpenedHeadLines: rnw.applyOpenedHeadLines,
  canRenewOpenedWrite: rnw.canRenewOpenedWrite,
  headOpened: chk.headOpened,
  fillCell: fillCell,
  fillDecision: fillDecision,
  isDraftGreen: isDraftGreen,
  blueprintSlots: blueprintSlots,
  shellFormatSlots: shellFormatSlots,
  auditAnchors: auditAnchors,
  fillBareQuotes: fillBareQuotes,
  anchorsExitCode: anchorsExitCode,
  deriveBlueprint: deriveBlueprint,
  matchGenre: matchGenre,
  readPlanVer: readPlanVer,
  nextCell: nextCell,
  cellFact: cellFact,
  cellFactById: cellFactById,
  pickDraftCell: pickDraftCell,
  selfCheck: selfCheck,
  treeState: treeState,
  readStamp: readStamp,
  readHead: readHead,
  readLine: readLine,
  lineRel: lineRel,
  setLine: setLine,
  pickKinds: picker.DRAFT_KINDS,
  picker: picker,
};
