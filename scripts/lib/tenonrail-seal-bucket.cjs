'use strict';
/**
 * 入库机 · 工作区分桶（只读分类，不改 git）
 * 输入：hygiene.classify + edit-guard.whoOwns
 */
const path = require('path');
const fs = require('fs');
const ephemeralRoots = require('../tenonrail-ephemeral-roots.cjs');

const ROOT = path.resolve(__dirname, '..', '..');

const SKIP_RE =
  /(?:\.release-auto\.lock$|\.qa-gates\.json$|\.deploy-status-touch$|sleep-stop\.txt$|^=$|^_pw_|^_sdyt_|^err\.txt$)/;
const BIN_RE = /\.(png|gif|jpg|jpeg|webp|ico)$/i;
const STATE_RE = /\.(state|knife-state)\.json$/i;

/* 2026-11-25（进化清单 A3）：路径先化简再分桶。
   原实现只换反斜杠，docs/../docs/wip/x.md 绕过 ^docs/wip/ 被判 machine-doc（auto 桶）。
   normalize 后落回真实路径：稿仍归 block-deliver，绝不因写法不同换桶。 */
function norm(p) {
  const s = String(p || '').replace(/\\/g, '/');
  if (!s) return '';
  const n = path.posix.normalize(s);
  return n === '.' ? '' : n;
}

/* 桶定义表＝唯一源（2026-11-24 夜：`buildBuckets` 改成**整表输出**，空桶也带定义，
   这样「含 block-deliver/ledger 桶定义」这类判据永远不会因为某轮没有该类脏件而假红）。 */
const BUCKET_MAP = {
  phantom: { label: '幻影脏件', phase: 'fix', autoApply: false },
  skip: { label: '不进库（运行时/垃圾）', phase: 'skip', autoApply: false },
  'block-binary': { label: '二进制（须专通道）', phase: 'block', autoApply: false },
  'block-state': { label: '稿状态 sidecar', phase: 'block', autoApply: false },
  'block-deliver': { label: '在途稿/_drafts', phase: 'block', autoApply: false },
  'block-handwrite': { label: '手写稿（无写稿机账）', phase: 'block', autoApply: false },
  'block-product': { label: '产品面', phase: 'block', autoApply: false },
  'block-hand-knife': { label: '手落刀面（vue 岛等）', phase: 'block', autoApply: false },
  'block-unknown': { label: '表外路径', phase: 'block', autoApply: false },
  ledger: { label: '账本', phase: 'auto', autoApply: true },
  'machine-doc': { label: '机器文档', phase: 'auto', autoApply: true },
  'machine-code': { label: '闸面脚本/套件', phase: 'auto-c', autoApply: true },
  product: { label: '产品（误归）', phase: 'block', autoApply: false },
};

function bucketMeta(bucketId) {
  return BUCKET_MAP[bucketId] || { label: bucketId, phase: 'block', autoApply: false };
}

function bucketIds() {
  return Object.keys(BUCKET_MAP);
}

// A compatibility junction is a read view of the registered product, not machine worktree input.
function productJunctions(root, project = require('./tenonrail-paths.cjs').currentProject()) {
  const junctions = new Set();
  if (!project?.takenOver || !project.projectHome) return junctions;
  let owner;
  try { owner = fs.realpathSync.native(project.projectHome); } catch { return junctions; }
  if (!owner || !path.relative(root, owner)) return junctions;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isSymbolicLink()) continue;
    try {
      const target = fs.realpathSync.native(path.join(root, entry.name));
      if (!path.relative(path.join(owner, entry.name), target)) junctions.add(entry.name);
    } catch { /* Invalid or unreadable junctions remain in the ordinary scan. */ }
  }
  return junctions;
}

function classifyPath(rel, ctx) {
  const p = norm(rel);
  const phantomSet = ctx.phantomSet || {};
  const kind = ctx.realMap && ctx.realMap[p] ? ctx.realMap[p].kind : ctx.untrackedSet && ctx.untrackedSet[p] ? 'new' : 'unknown';

  if (phantomSet[p]) {
    return { path: p, bucket: 'phantom', kind: kind, next: 'node scripts/tenonrail-git-hygiene.cjs --fix-phantom' };
  }
  if (SKIP_RE.test(p) || p.indexOf('docs/plan-exec/发布记录/.') === 0) {
    return { path: p, bucket: 'skip', kind: kind };
  }
  /* 2026-12-10 主人令（发版记录是运行时产物，永不入库）：旧规则只跳过**点文件**，
     普通 deploy-*.stdout.txt / *.log 全被「账本」桶收进去 —— 实测入库机把 1658 个日志
     塞进一笔 git commit，把 git 挂死 35 分钟（index.lock 0 CPU 死锁），整条发版链跟着卡死。
     正路：**未跟踪**的发版记录一律 skip；已跟踪的（少量状态账）照旧按改动处理。 */
  if (p.indexOf('docs/plan-exec/发布记录/') === 0 && kind === 'new') {
    return { path: p, bucket: 'skip', kind: kind, why: '发版记录运行时日志（未跟踪，不入库）' };
  }
  /* 2026-12-05 主人令：本机临时根（.worktrees/_e-root/_ximu-seed/…）由 ephemeral-roots 注册表统一认，
     命中即 skip，不再落 block-unknown；注册表是唯一源，不靠 .git/info/exclude 兜。 */
  if (ephemeralRoots.isLocalRoot(p)) {
    return { path: p, bucket: 'skip', kind: kind, why: '本机临时根（ephemeral-roots 注册）' };
  }
  if (kind === 'new' && ctx.productJunctions?.has(p.split('/')[0])) {
    return { path: p, bucket: 'skip', kind: kind, why: '已接管产品目录的兼容联接，由产品仓管理' };
  }
  if (kind === 'new' && /^docs\/历史方案\/[^/]+-待核文件\//.test(p)) {
    return { path: p, bucket: 'skip', kind: kind, why: '结案归档的本地待核副本，由归档流程管理' };
  }
  if (STATE_RE.test(p)) {
    return { path: p, bucket: 'block-state', kind: kind };
  }
  if (BIN_RE.test(p)) {
    return {
      path: p,
      bucket: 'block-binary',
      kind: kind,
      why: 'CRLFLOCK/二进制须专桶；暂不走 tenonrail-commit 批量',
    };
  }
  if (/^docs\/wip\/_drafts\//.test(p)) {
    return {
      path: p,
      bucket: 'block-deliver',
      kind: kind,
      next: 'node scripts/tenonrail-draft-machine.cjs --deliver ' + p,
    };
  }
  if (/^docs\/归档待办\//.test(p)) {
    return {
      path: p,
      bucket: 'block-handwrite',
      kind: kind,
      next: '须写稿机 --seed 入账或主人点名 legacy',
    };
  }
  if (/^tools\/vue-/.test(p)) {
    return {
      path: p,
      bucket: 'block-hand-knife',
      kind: kind,
      next: '落刀 apply 物证或撤出工作区',
    };
  }
  const editGuard = require('./tenonrail-edit-guard.cjs');
  const own = editGuard.whoOwns(p);
  if (!own.ok && own.owner === 'unknown') {
    return { path: p, bucket: 'block-unknown', kind: kind, why: own.route };
  }
  if (own.owner === 'product') {
    return { path: p, bucket: 'block-product', kind: kind, next: '写稿机 → 落刀机' };
  }
  if (own.owner === 'ledger') {
    return { path: p, bucket: 'ledger', kind: kind, owner: own.route };
  }
  if (own.owner === 'machine') {
    if (/\.md$/i.test(p)) {
      return {
        path: p,
        bucket: 'machine-doc',
        kind: kind,
        next: 'node scripts/lib/tenonrail-edit-guard.cjs --doc-check ' + p,
      };
    }
    return {
      path: p,
      bucket: 'machine-code',
      kind: kind,
      next: editGuard.suggestVerify(p, { root: ROOT }).cmd,
    };
  }
  if (own.owner === 'suite') {
    return { path: p, bucket: 'machine-code', kind: kind, owner: own.route };
  }
  if (own.owner === 'draft') {
    return {
      path: p,
      bucket: 'block-deliver',
      kind: kind,
      next: '写稿机 --fill / --deliver（禁止点名入库）',
    };
  }
  return { path: p, bucket: 'block-unknown', kind: kind, why: own.route || '未分类' };
}

function buildHygieneCtx(opts) {
  const o = opts || {};
  const hygiene = require('../tenonrail-git-hygiene.cjs');
  const c = (o.paths && o.paths.length)
    ? hygiene.classifyPaths(o.paths)
    : hygiene.classify();
  const ctx = {
    phantomSet: {},
    realMap: {},
    untrackedSet: {},
    productJunctions: productJunctions(ROOT),
    _hygiene: c,
  };
  c.phantom.forEach(function (p) { ctx.phantomSet[norm(p)] = true; });
  c.real.forEach(function (r) { ctx.realMap[norm(r.path)] = r; });
  c.untracked.forEach(function (p) { ctx.untrackedSet[norm(p)] = true; });
  return ctx;
}

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

function argVals(argv, name) {
  const p = '--' + name + '=';
  const out = [];
  argv.forEach(function (a) { if (a.indexOf(p) === 0) out.push(a.slice(p.length)); });
  return out;
}

function ensureBucketShells(buckets) {
  bucketIds().forEach(function (id) {
    if (buckets[id]) {
      if (buckets[id].autoApply && !buckets[id].batches) buckets[id].batches = [];
      return;
    }
    const meta = bucketMeta(id);
    buckets[id] = {
      id: id,
      label: meta.label,
      phase: meta.phase,
      autoApply: meta.autoApply,
      files: [],
      batches: [],
    };
  });
  return buckets;
}

/** 从 argv 解析计划路径：--file= / --scope=staged|full */
function resolvePlanPaths(argv) {
  const files = argVals(argv || [], 'file').map(norm).filter(Boolean);
  if (files.length) return { paths: files, source: 'file', note: '点名 ' + files.length + ' 件' };
  const scope = argVal(argv || [], 'scope') || '';
  if (scope === 'staged') {
    const c = require('../tenonrail-git-hygiene.cjs').classify();
    const paths = (c.staged || []).map(norm).filter(Boolean);
    return { paths: paths, source: 'staged', note: '暂存面 ' + paths.length + ' 件', hygienePeek: c };
  }
  return { paths: null, source: 'full', note: '全脏树' };
}

/** 点名路径逐件分桶（窄扫 hygiene，不 classify 全树） */
function classifyPathsListed(paths, ctxIn) {
  const ctx = ctxIn || buildHygieneCtx({ paths: paths });
  return (paths || []).map(function (rel) {
    const p = norm(rel);
    const cl = classifyPath(p, ctx);
    return Object.assign({ path: p }, cl);
  });
}

/** 点名入库前：路径必须落在可自动入库桶（与 --apply 自动桶同源，防旁路 commit 产品/稿） */
function validateExplicitPaths(paths) {
  const ctx = buildHygieneCtx({ paths: paths });
  /* 2026-11-25（进化清单 S2）：同一个干净路径要判两次——
     带 phantomSet 判「本轮是不是幻影」，去掉后判「它本来属于哪一类」。
     只有本来就在 auto 桶的机器件才可按 no-op 放行；产品/稿即使没改也仍拒。 */
  const noPhantom = Object.assign({}, ctx, { phantomSet: {} });
  const blocked = [];
  const noop = [];
  (paths || []).forEach(function (rel) {
    /* 2026-12-05 主人令：批量撤稿。已跟踪且已从盘上删除的 _drafts 稿，允许 explicit 收（撤稿方向）。
       只在「盘上确已不存在 + HEAD 里有」时放行，不放开未删/产品/新稿。 */
    const pn = norm(rel);
    /* 2026-12-05：docs/wip 下的 review 副本是发版 ship-spec-lock 的输入，允许入库（不是新稿）。 */
    if (/^docs\/wip\/[^/]+-review\.md$/i.test(pn) && require('fs').existsSync(path.join(ROOT, pn))) return;
    if ((/^docs\/wip\/(?:_drafts\/[^/]+\.md|_int\/[^/]+|_[^/]+\.md|[^/]+-review\.md)$/i.test(pn)) && !require('fs').existsSync(path.join(ROOT, pn))
      && require('child_process').spawnSync('git', ['cat-file', '-e', 'HEAD:' + pn], { cwd: ROOT, stdio: 'ignore' }).status === 0) {
      return;
    }
    const cl = classifyPath(rel, ctx);
    const meta = bucketMeta(cl.bucket);
    if (meta.autoApply) return;
    if (cl.bucket === 'phantom' && bucketMeta(classifyPath(rel, noPhantom).bucket).autoApply) {
      noop.push(norm(rel));
      return;
    }
    blocked.push({
      path: norm(rel),
      bucket: cl.bucket,
      hint: cl.next || cl.why || cl.owner || meta.label,
    });
  });
  return { ok: !blocked.length, blocked: blocked, noop: noop };
}

/**
 * 仅列路径分桶（不扫全脏件）——点名 explicit / 预演短路径
 */
function buildPlanFromListed(paths, opts) {
  const ctx = (opts && opts.ctx) || buildHygieneCtx({ paths: paths });
  const listed = classifyPathsListed(paths, ctx);
  const buckets = {};
  bucketIds().forEach(function (id) {
    const meta = bucketMeta(id);
    buckets[id] = {
      id: id,
      label: meta.label,
      phase: meta.phase,
      autoApply: meta.autoApply,
      files: [],
      batches: [],
    };
  });
  listed.forEach(function (it) {
    if (!buckets[it.bucket]) {
      const meta = bucketMeta(it.bucket);
      buckets[it.bucket] = {
        id: it.bucket,
        label: meta.label,
        phase: meta.phase,
        autoApply: meta.autoApply,
        files: [],
        batches: [],
      };
    }
    buckets[it.bucket].files.push({
      path: it.path,
      bucket: it.bucket,
      hint: it.next || it.why || it.owner || '',
    });
  });
  const BATCH = (opts && opts.batchSize) || 25;
  bucketIds().filter(function (id) { return bucketMeta(id).autoApply; }).forEach(function (id) {
    const b = buckets[id];
    const plain = b.files.map(function (f) { return f.path; });
    for (let i = 0; i < plain.length; i += BATCH) {
      b.batches.push({
        n: Math.floor(i / BATCH) + 1,
        count: Math.min(BATCH, plain.length - i),
        files: plain.slice(i, i + BATCH),
        message: 'docs: 入库机 ' + id + ' (' + (Math.floor(i / BATCH) + 1) + ')',
      });
    }
  });
  ensureBucketShells(buckets);
  const hy = ctx._hygiene || {};
  return {
    hygiene: {
      phantom: (hy.phantom || []).length,
      real: (hy.real || []).length,
      untracked: (hy.untracked || []).length,
      staged: (hy.staged || []).length,
      listedOnly: true,
      planSource: 'listed',
    },
    planSource: 'listed',
    items: listed,
    buckets: buckets,
    phase: 'C-ledger-doc-code',
  };
}

const PLAN_FAST_THRESHOLD = Number(process.env.TENONRAIL_SEAL_PLAN_FAST_THRESHOLD || 80);

/**
 * --plan / --apply / --text=入库 统一取 plan：有点名或 --scope=staged 走 buildPlanFromListed，否则全树 buildBuckets
 */
function buildPlanForArgv(argv, opts) {
  const o = opts || {};
  const resolved = resolvePlanPaths(argv || []);
  if (resolved.source === 'staged' && (!resolved.paths || !resolved.paths.length)) {
    const empty = buildPlanFromListed([], o);
    empty.hygiene.planFastHint = '暂存面空：用 --file= 点名或去掉 --scope=staged';
    return empty;
  }
  if (resolved.paths && resolved.paths.length) {
    return buildPlanFromListed(resolved.paths, o);
  }
  const plan = buildBuckets(o);
  plan.planSource = 'full';
  const dirtyN = (plan.hygiene.phantom || 0) + (plan.hygiene.real || 0) + (plan.hygiene.untracked || 0);
  /* 2026-11-25（进化清单 S1/S6）：只 warn，不自动切 staged——避免漏掉未暂存的机器改动。
     文案把现成 hygiene 命令写全，临窗不必再翻手册。 */
  plan.hygiene.planFastHint = dirtyN >= PLAN_FAST_THRESHOLD
    ? '脏件≥' + PLAN_FAST_THRESHOLD + '：只提示不自动切 staged（避免漏未暂存机器改动）；临窗走 explicit --file= 或 --plan --scope=staged；先 node scripts/tenonrail-git-hygiene.cjs --fix-phantom 清幻影再入库'
    : '';
  return plan;
}

function buildBuckets(opts) {
  const hygiene = require('../tenonrail-git-hygiene.cjs');
  const c = hygiene.classify();
  const phantomSet = {};
  c.phantom.forEach(function (p) { phantomSet[norm(p)] = true; });
  const realMap = {};
  c.real.forEach(function (r) { realMap[norm(r.path)] = r; });
  const untrackedSet = {};
  c.untracked.forEach(function (p) { untrackedSet[norm(p)] = true; });

  const ctx = { phantomSet, realMap, untrackedSet, productJunctions: productJunctions(ROOT) };
  const paths = []
    .concat(c.phantom.map(norm))
    .concat(c.real.map(function (r) { return norm(r.path); }))
    .concat(c.untracked.map(norm));
  const seen = {};
  const items = [];
  paths.forEach(function (p) {
    if (!p || seen[p]) return;
    seen[p] = true;
    items.push(classifyPath(p, ctx));
  });

  const buckets = {};
  /* 2026-11-24 夜：先按定义表把**所有**桶建出来（空桶 files=[]），再往里装件。
     这样 `--plan --json` 永远带全桶定义，判据不会因「某轮恰好没有该类脏件」而假红。 */
  bucketIds().forEach(function (id) {
    const meta = bucketMeta(id);
    buckets[id] = {
      id: id,
      label: meta.label,
      phase: meta.phase,
      autoApply: meta.autoApply,
      files: [],
    };
  });
  items.forEach(function (it) {
    if (!buckets[it.bucket]) {
      const meta = bucketMeta(it.bucket);
      buckets[it.bucket] = {
        id: it.bucket,
        label: meta.label,
        phase: meta.phase,
        autoApply: meta.autoApply,
        files: [],
      };
    }
    buckets[it.bucket].files.push(it);
  });

  bucketIds().filter(function (id) { return bucketMeta(id).autoApply; }).forEach(function (id) {
    if (!buckets[id]) {
      const meta = bucketMeta(id);
      buckets[id] = {
        id: id,
        label: meta.label,
        phase: meta.phase,
        autoApply: meta.autoApply,
        files: [],
        batches: [],
      };
    }
  });

  const BATCH = (opts && opts.batchSize) || 25;
  Object.keys(buckets).forEach(function (id) {
    const b = buckets[id];
    b.batches = [];
    if (!b.autoApply) return;
    const plain = b.files.map(function (f) { return f.path; });
    for (let i = 0; i < plain.length; i += BATCH) {
      b.batches.push({
        n: Math.floor(i / BATCH) + 1,
        count: Math.min(BATCH, plain.length - i),
        files: plain.slice(i, i + BATCH),
        message: 'docs: 入库机 ' + id + ' (' + (Math.floor(i / BATCH) + 1) + ')',
        cmd: 'node scripts/tenonrail-seal-machine.cjs --apply [--dry-run] --only=' + id +
          (plain.length > BATCH ? ' --max-batches=1' : '') +
          '　# 内核：tenonrail-seal-commit → tenonrail-commit',
      });
    }
  });

  return {
    hygiene: {
      phantom: c.phantom.length,
      real: c.real.length,
      untracked: c.untracked.length,
      staged: c.staged.length,
      planSource: 'full',
    },
    planSource: 'full',
    items: items,
    buckets: buckets,
  };
}

module.exports = {
  ROOT: ROOT,
  buildBuckets: buildBuckets,
  buildPlanForArgv: buildPlanForArgv,
  buildPlanFromListed: buildPlanFromListed,
  resolvePlanPaths: resolvePlanPaths,
  buildHygieneCtx: buildHygieneCtx,
  productJunctions: productJunctions,
  classifyPath: classifyPath,
  classifyPathsListed: classifyPathsListed,
  validateExplicitPaths: validateExplicitPaths,
  bucketMeta: bucketMeta,
  bucketIds: bucketIds,
};