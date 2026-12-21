'use strict';
/**
 * 施工顺序图研判 hint（2026-11-20i）
 *
 * 分析阶段给 orderHint／orderReason（不写稿、不代选）；--order 阶段给 actualTier／actualSteps，
 * 与可选入参 orderHint 对比记 orderHintMismatch，不据此改 exit、不写事件账。
 * 纯函数、零 IO；外部只许 analyze CLI、--order CLI、回归套件引用。
 */
const T = require('./tenonrail-draft-triage.cjs');

const TIERS = Object.freeze({ skip: true, short: true, long: true });

function hasRefactor(ask, job) {
  const a = String(ask || '');
  if (T.HEAVY_RE.test(a)) return true;
  return String(job || '') === '改造';
}

/**
 * @param {{ask?:string, fileCount?:number, recommend?:object, job?:string}} ctx
 */
function orderHintOf(ctx) {
  ctx = ctx || {};
  const ask = String(ctx.ask || '');
  const fileCount = Number(ctx.fileCount) || 0;
  const recommend = ctx.recommend || {};
  const job = String(ctx.job || '');
  const kind = recommend.kind || '';
  const isFastDraft = kind === T.KIND_FAST;
  const heavy = hasRefactor(ask, job);

  let orderHint = 'short';
  let orderReason = '';

  if (fileCount < 1) {
    orderHint = 'skip';
    orderReason = '零产品件：不修产品顺序图';
  } else if (heavy || fileCount >= 6 || (kind === T.KIND_DRAFT && fileCount >= 3)) {
    orderHint = 'long';
    orderReason = heavy
      ? '诉求含改造／重词：建议先跑 long 档 --order'
      : (fileCount >= 6
        ? '点了 ' + fileCount + ' 个产品件：long 档顺序图'
        : (recommend.why || '子稿跨件：long 档顺序图'));
  } else if (isFastDraft || (fileCount <= 2 && !heavy)) {
    orderHint = 'skip';
    orderReason = recommend.why || (isFastDraft
      ? '快稿＋小影响面：--order 可跳过（仍准许跑）'
      : '≤2 件且无改造词：--order 可跳过');
  } else {
    orderHint = 'short';
    orderReason = recommend.why || ('中等影响面 ' + fileCount + ' 件：short 档顺序图');
  }

  return { orderHint: orderHint, orderReason: orderReason };
}

/** 实步定档：只看 buildOrder 行表，不猜稿外步数 */
function actualTierOf(rows) {
  const list = rows || [];
  const n = list.length;
  const targets = {};
  list.forEach(function (r) {
    const t = String(r.target || '').replace(/\\/g, '/');
    if (t) targets[t] = true;
  });
  const fileN = Object.keys(targets).length;
  if (n === 0) return 'skip';
  if (n > 10 || fileN >= 3) return 'long';
  return 'short';
}

function hintMismatch(orderHint, actualTier) {
  if (!orderHint || !actualTier) return null;
  if (!TIERS[orderHint] || !TIERS[actualTier]) return null;
  if (orderHint === actualTier) return null;
  return {
    orderHintMismatch: '研判 orderHint=' + orderHint + '，实步 actualTier=' + actualTier,
  };
}

function attachOrderHintFields(orderRes, orderHint) {
  const base = orderRes || {};
  const rows = base.rows || [];
  const actualSteps = rows.length;
  const actualTier = actualTierOf(rows);
  const out = Object.assign({}, base, {
    actualTier: actualTier,
    actualSteps: actualSteps,
  });
  const hint = orderHint ? String(orderHint) : '';
  if (hint) {
    out.orderHint = hint;
    const mm = hintMismatch(hint, actualTier);
    if (mm) Object.assign(out, mm);
  }
  return out;
}

/** hint 无效 → 2；不一致不抬退码 */
function hintExitCode(opts) {
  opts = opts || {};
  const h = opts.orderHint;
  if (h !== undefined && h !== null && String(h) !== '' && !TIERS[String(h)]) return 2;
  return 0;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const one = orderHintOf({
    ask: '写稿',
    fileCount: 1,
    job: '小改',
    recommend: { kind: T.KIND_FAST, why: '1 件快稿' },
  });
  pass('1 件快稿 → skip', one.orderHint === 'skip' && /快稿|跳过/.test(one.orderReason));

  const three = orderHintOf({
    ask: '改 a b c',
    fileCount: 3,
    job: '改造',
    recommend: { kind: T.KIND_DRAFT, why: '3 件子稿' },
  });
  pass('3 件子稿 → long', three.orderHint === 'long');

  pass('零件 → skip', orderHintOf({ fileCount: 0, recommend: {} }).orderHint === 'skip');
  pass('改造词 2 件 → long', orderHintOf({
    ask: '改造 content/a.js content/b.js',
    fileCount: 2,
    job: '改造',
    recommend: { kind: T.KIND_FAST, why: 'x' },
  }).orderHint === 'long');

  pass('actualTier：零行 skip', actualTierOf([]) === 'skip');
  pass('actualTier：11 行 long', actualTierOf(Array(11).fill({ target: 'content/a.js' })) === 'long');
  pass('actualTier：2 文件 5 行 long', actualTierOf([
    { target: 'content/a.js' }, { target: 'content/b.js' }, { target: 'content/c.js' },
    { target: 'content/a.js' }, { target: 'content/b.js' },
  ]) === 'long');
  pass('actualTier：5 行单文件 short', actualTierOf([
    { target: 'content/a.js' }, { target: 'content/a.js' },
    { target: 'content/a.js' }, { target: 'content/a.js' }, { target: 'content/a.js' },
  ]) === 'short');

  pass('hintMismatch 一致无字段', hintMismatch('short', 'short') === null);
  pass('hintMismatch 不一致有文案', hintMismatch('skip', 'long')
    && hintMismatch('skip', 'long').orderHintMismatch.indexOf('skip') >= 0);

  const built = attachOrderHintFields({ rows: [{ target: 'a.js' }], command: '--order' }, 'skip');
  pass('attach：实步与 mismatch', built.actualSteps === 1 && built.actualTier === 'short'
    && built.orderHintMismatch);

  pass('hintExitCode 非法 hint→2', hintExitCode({ orderHint: 'bogus' }) === 2
    && hintExitCode({ orderHint: 'short' }) === 0
    && hintExitCode({}) === 0);

  pass('JSON 无 undefined', !/\bundefined\b/.test(JSON.stringify(one)));

  return { ok: ok, lines: lines };
}

module.exports = {
  TIERS: TIERS,
  orderHintOf: orderHintOf,
  actualTierOf: actualTierOf,
  hintMismatch: hintMismatch,
  attachOrderHintFields: attachOrderHintFields,
  hintExitCode: hintExitCode,
  selfCheck: selfCheck,
};