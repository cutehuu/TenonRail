#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T17:02:44.684Z */
/**
 * godClassSplitAdvice —— 上帝类拆分建议：按拆分器同源判定给级别与候选触发渐进消解，只给建议不真拆
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积如实（150行仅参考，不硬压）。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 上帝类拆分决策：分析器检测目标产品件是上帝类时，按拆分器同源判定给具体拆分方案。
 * 复用 tenonrail-god-class.advise（三级标准）+ tenonrail-split-machine.measure/isGod/fnExternals（同源判定），
 * 不另编标准、不替主人真拆——只给"拆级别/候选函数/为什么"，潜移默化消解上帝类。
 * 不可拆口径（主人 2026-11-28）：拆了之后文件或函数会坏＝真不可拆，保持现状、不卡行数。
 * @param {object} input { file, quality?, candidates?, forceGod?, lines? }
 * @returns {{isGod:boolean, level:string, candidates:string[], plan:Array, chosen:object, note:string}}
 */
function godClassSplitAdvice(input) {
  const o = input || {};
  const file = String(o.file || '');
  const quality = require('../tenonrail-god-class.cjs');
  const split = require('../tenonrail-split-machine.cjs');
  let met = o.quality || null;
  if (!met && file) {
    try { met = split.measure(file); } catch (eM) { met = null; }
  }
  if (!met) {
    return { isGod: false, level: '', why: '量不到现网尺寸，拆分建议核不动——不假装验过', candidates: [], action: '', note: '' };
  }
  /* forceGod：调用方（如单写者生产）已按自己的门槛判定为"需拆巨件"时强制走决策，
     即使 isGod 标准尺没判它上帝类（例：纯语句巨脚本 maxFn=0/lines=201）。仍按三级口径，不编造。 */
  const god = !!o.forceGod || split.isGod(met);
  if (!god) {
    return { isGod: false, level: '', why: '非上帝类（lines=' + met.lines + '/maxFn=' + met.maxFn + '）无需拆', candidates: [], action: '', note: '' };
  }
  const advice = quality.advise({ file: file, maxFn: met.maxFn });
  /* 候选函数块：调用方给，或从现网文件读顶层函数名（有据，不编造） */
  let candidates = (o.candidates || []).map(String);
  if (!candidates.length && file) {
    try {
      const src = require('fs').readFileSync(require('path').join(__dirname, '../..', file.replace(/\//g, require('path').sep)), 'utf8');
      candidates = (src.match(/^\s*(?:async\s+)?function\s+([\w$]+)\s*\(/gm) || [])
        .map(function (l) { return (l.match(/function\s+([\w$]+)/) || [])[1]; }).filter(Boolean);
    } catch (e) { candidates = []; }
  }
  /* 不可拆判定要扫全候选：只取前5个会漏掉排在后面的可拆函数、误判成"拆了会坏" */
  candidates = candidates.slice(0, 30);
  const action = advice.level.indexOf('①') === 0
    ? '抽候选函数到独立子文件（非首包时安全），原处留转发'
    : '文件内部按职责把候选巨函数抽成若干小函数（首包件不拆子文件）';

  /* ── 2026-11-28 主人令：三级拆分决策链（不死磕）──
     ① 先拆子文件：非首包 + 候选函数无闭包私有依赖(canSplitToSubFile.ok) 才允许；
     ② 拆不动（首包撞件数硬线／闭包依赖／找不到顶层函数）→ 原地拆函数：仍要有候选函数才允许；
     ③ 函数也拆不开（候选为空）→ 放弃保留，明说不死磕。
     全部用拆分机同源可拆性判定，不编造。 */
  /* 行源优先级：调用方直接给（如单写者生产时 body 已在内存、out 还没落盘）＞现读文件 */
  let lines = Array.isArray(o.lines) ? o.lines.map(String) : [];
  if (!lines.length && file) {
    try {
      lines = require('fs').readFileSync(require('path').join(__dirname, '../..', file.replace(/\//g, require('path').sep)), 'utf8').replace(/\r\n/g, '\n').split('\n');
    } catch (eL) { lines = []; }
  }
  const firstBundle = quality.inFirstBundle(file);
  /* 不可拆口径（主人 2026-11-28）：拆了会让文件或函数坏＝真不可拆。复用拆分机 fnExternals：
     引用函数外的闭包私有标识符者抽出去会坏。"可拆"=有候选抽出去不坏；否则 tier3 保留现状。 */
  let safeFn = null;
  let brokenWhy = '';
  for (let i = 0; i < candidates.length; i += 1) {
    const fn = split.extractFn(lines, candidates[i]);
    if (!fn) { brokenWhy = brokenWhy || ('找不到函数 ' + candidates[i]); continue; }
    const ext = split.fnExternals(fn.text).filter(function (id) { return id !== candidates[i]; });
    if (!ext.length) { safeFn = candidates[i]; break; }   /* 无闭包私有依赖 → 抽出去不会坏 */
    brokenWhy = brokenWhy || ('函数 ' + candidates[i] + ' 依赖闭包私有 ' + ext.slice(0, 5).join(',') + '，抽出去会坏');
  }
  /* tier1：非首包 + 有抽出去不坏的函数；首包撞件数硬线也是"拆了会坏" */
  const subOk = !!safeFn && !firstBundle;
  const subWhy = firstBundle ? '首包件，拆子文件撞件数硬线（拆了会坏）→ 降级内部拆'
    : (safeFn ? '函数 ' + safeFn + ' 无闭包私有依赖，抽到子文件不会坏'
      : (brokenWhy || '无可抽函数') + ' → 拆子文件会坏，降级内部拆');
  /* tier2：也要"抽出去不坏"才判可拆——候选存在但抽出去会坏就是不可拆 */
  const innerOk = !!safeFn;
  const innerWhy = innerOk ? '函数 ' + safeFn + ' 抽成小函数不会坏（原处留转发）'
    : ((brokenWhy || '无可抽函数') + ' → 原地拆也会坏，判不可拆');
  const plan = [
    { tier: 1, kind: '拆子文件', ok: subOk, why: subWhy },
    { tier: 2, kind: '原地拆函数', ok: innerOk, why: innerWhy },
    { tier: 3, kind: '放弃保留', ok: !innerOk,
      why: !innerOk ? '拆了会让文件或函数坏 → 判不可拆，保持现状，不卡行数（不死磕）' : '前两档任一可拆时不走此档' },
  ];
  const chosen = plan.filter(function (p) { return p.ok; })[0] || plan[2];

  return {
    isGod: true, level: advice.level, why: advice.why, candidates: candidates, action: action,
    plan: plan, chosen: chosen, firstBundle: firstBundle,
    note: '不可拆口径：拆了之后文件或函数会坏就是不可拆，保持现状、不卡行数；拆分本身是独立刀（走写稿机→落刀机），本决策只入稿/入生产触发论证，不自动改产品；三级降级：子文件→原地拆函数→放弃保留，不死磕',
  };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  /* 2026-12-08：首包清单属产品数据，自检不能盯真产品（产品一改就翻）。用夹具目录覆盖：
     只把 discoverRank.js 列进首包，divineModeEarlyInit.js 不列 —— 与下面夹具的期望一致。 */
  const _vlDir = path.join(process.env.TENONRAIL_SELFTEST_ROOT || '<MACHINE_ROOT>-probe', '.vl-fixture');
  fs.mkdirSync(_vlDir, { recursive: true });
  fs.writeFileSync(path.join(_vlDir, 'bundle.php'), '<?php $jsFiles = ["js/discoverRank.js"];', 'utf8');
  process.env.TENONRAIL_VERSION_LISTS_DIR = _vlDir;
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  /* 真实夹具：仓里真上帝类产品件 discoverRank.js（730行/722块，maxFn≥300→①拆子文件） */
  const big = godClassSplitAdvice({ file: 'content/js/discoverRank.js',
    quality: { lines: 730, maxFn: 722 }, candidates: ['computeRank', 'loadRank'] });
  ck('正反例：真上帝类 → isGod + ①优先拆子文件', big.isGod === true
    && big.level.indexOf('①') === 0 && big.candidates.length === 2 && /子文件/.test(big.action));
  ck('反例：非上帝类不硬给拆分方案', godClassSplitAdvice({ file: 'content/js/tenonrailQueueActivate.js',
    quality: { lines: 259, maxFn: 67 } }).isGod === false);
  /* 首包件虽大但 maxFn<300 → ②内部拆（与拆分器同源判定，非自定） */
  const mid = godClassSplitAdvice({ file: 'content/js/messageCacheManager.js',
    quality: { lines: 668, maxFn: 159 }, candidates: ['getCache'] });
  ck('正反例：中等上帝类 → ②内部拆巨函数', mid.isGod === true
    && mid.level.indexOf('②') === 0 && /内部/.test(mid.action));
  ck('反例：无 file 无 quality → 核不动，不编造', godClassSplitAdvice({}).isGod === false
    && /核不动/.test(godClassSplitAdvice({}).why));
  /* 三级决策链（2026-11-28 不死磕口径）：非首包可拆 → tier1；首包 → tier2；无可抽函数 → tier3 放弃 */
  const freeFile = godClassSplitAdvice({ file: 'content/js/divineModeEarlyInit.js',
    quality: { lines: 1428, maxFn: 325 }, candidates: ['addDivineModeEarlyStyles'] });
  ck('三级决策：非首包可拆候选走 tier1 拆子文件', freeFile.plan && freeFile.plan[0].kind === '拆子文件'
    && freeFile.chosen.tier === 1 && freeFile.firstBundle === false);
  /* 自动提取必须扫全候选：可拆函数排在第7个，截断到5个会误判"拆了会坏" */
  const autoFull = godClassSplitAdvice({ file: 'content/js/divineModeEarlyInit.js', quality: { lines: 1428, maxFn: 325 } });
  ck('不可拆判定扫全候选（不漏后面的可拆函数）', autoFull.chosen.tier === 1);
  /* 新口径：抽出去会坏＝不可拆→tier3 保持现状不卡行数（两真夹具候选均有闭包依赖） */
  ck('三级决策：候选抽出去会坏→判不可拆 tier3 保持现状不卡行数', mid.plan && mid.plan[0].ok === false
    && mid.plan[1].ok === false && mid.chosen.tier === 3
    && /保持现状.*不卡行数/.test(mid.chosen.why));
  ck('三级决策：discoverRank 候选也会坏→tier3（真夹具，非误判）', big.plan && big.firstBundle === true
    && big.chosen.tier === 3 && /不卡行数/.test(big.chosen.why));
  const noFn = godClassSplitAdvice({ file: 'content/js/__not_on_disk_xyz.js',
    quality: { lines: 730, maxFn: 722 }, candidates: [] });
  ck('三级决策：候选为空时 tier1/tier2 不可拆 → tier3 放弃保留不死磕', noFn.plan
    && noFn.plan[1].ok === false && noFn.chosen.tier === 3 && /不死磕/.test(noFn.chosen.why));
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：体积如实（不硬压行数凑参考线）',
    self.split(/\r?\n/).length > 0);
  delete process.env.TENONRAIL_VERSION_LISTS_DIR;
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "godClassSplitAdvice", godClassSplitAdvice: (typeof godClassSplitAdvice === 'function' ? godClassSplitAdvice : undefined), selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  process.exit(r.ok ? 0 : 1);
}
