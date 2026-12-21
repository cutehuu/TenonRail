'use strict';
/**
 * tenonrail-correctness-scan · 三路合并定级 + 两向 recall（刀 E）
 * （docs/鲁班锁-真正确性检查实施方案.md）
 *
 * 三路：合同差集（tenonrail-probe-contract-audit）/ 现网计数双榜（tenonrail-probe-baseline）/
 *       生命周期缺列（tenonrail-probe-lifecycle）。合并成一张缺口台账，每条带证据、合同与归案。
 *
 * 考卷分两组，一次跑同时验两件事（这才是「全量」能立住的根据）：
 *   甲＝还没修的已知项 ⇒ 必须被排进榜；排不出＝机器有洞（红）。
 *   乙＝上一把已落地的已知项 ⇒ 必须已经**不在**榜上；还在＝那把刀没真修好（红）。
 *   两组的每一条都必须有归面结论；「榜是空的」不等于「没病」（§4.2-645 同型）。
 *
 * 用法：node scripts/tenonrail-correctness-scan.cjs [--hours=24] [--no-net] [--top=12] [--write] [--json]
 */
const fs = require('fs');
const path = require('path');
const c = require('./lib/tenonrail-probe-contract.cjs');
const audit = require('./tenonrail-probe-contract-audit.cjs');
const life = require('./tenonrail-probe-lifecycle.cjs');
const base = require('./tenonrail-probe-baseline.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT_JSONL = 'docs/plan-exec/正确性缺口台账.jsonl';
const OUT_MD = 'docs/plan-exec/正确性缺口台账.md';
const BASELINE_REL = 'docs/plan-exec/探针基线.jsonl';
const reg = require('./lib/tenonrail-lock-registry.cjs');
const qa = require('./lib/tenonrail-qa-path-map.cjs');

/**
 * 甲组（未修）：临窗《近半小时未消报障》刀 A–S，十九条
 * 乙组（已修）：上一把《近半小时现网故障维修》刀 A–K，九条（J 不落地另计；本行曾写「十条」，与实数不符，2026-10-19 播放族刀复核当轮改正）
 * 面：合同 / 入库 / 计数 / 生命周期 / src（三路外，须由推演与手测接）
 * 查：在代码或现网里认这条的形状
 * 已复核（§4.2-662）：'语义'＝当轮打开数据流确认为现象；'形状'＝只命中代码形状，
 *   现象未证（判据一律降为候选，不计命中也不计漏排，更不得当产品刀的改动点来源）。
 *   缺列按 '形状' 处理——形状命中不等于现象成立，这是播放族刀 13 点撤 7 条的直接教训。
 */
const KNOWN = [
  { 组: '甲', 案: '未消报障', 项: '幻灯点击仍播上一篇', 面: 'src', 查: { 文件: 'content/js/home/home-recommend.js', 形: /var lists = \[state\.recommendState\.items, state\.slideshowItems\];/ } },
  { 组: '甲', 案: '未消报障', 项: 'prepare 装上一首地址', 面: '生命周期', 已复核: '形状', 查: { 文件: 'content/player-shell/nativePlaylistPrepare.js', 形: /url: core\._nativeUrl,/ } },
  { 组: '甲', 案: '未消报障', 项: '原生表空只记账不重推', 面: 'src', 已复核: '形状', 查: { 文件: 'content/js/tenonrailCutAlign.js', 形: /noteFlushMiss\(want, packCueN/ } },
  { 组: '甲', 案: '未消报障', 项: '邻曲拆句挡住当前曲', 面: 'src', 已复核: '形状', 查: { 文件: 'content/player-shell/lyricSplitMiss.js', 形: /if \(sid && tid && sid !== tid\) \{/ } },
  { 组: '甲', 案: '未消报障', 项: '跟读只读原生空表', 面: 'src', 已复核: '形状', 查: { 文件: 'content/player-shell/followRead.js', 形: /function cues\(\) \{\s*var list = getCues\(\);/ } },
  { 组: '甲', 案: '未消报障', 项: '点击甩开在飞预取', 面: '生命周期', 已复核: '语义', 查: { 文件: 'content/js/tenonrailAudioAccess.js', 形: /if \(bag && bag\.p && !\(playNow && !bag\.fired\)\)/ } },
  { 组: '甲', 案: '未消报障', 项: '第二枝播放中仍记标签偏移', 面: '入库', 查: { reason: 'label-off-center' } },
  { 组: '甲', 案: '未消报障', 项: '行高探针拿 1.2 对表上 1.5', 面: '合同', 已复核: '语义', 查: { 字段: 'yiLine', 文件: 'content/js/tenonrailNativeEnterColor.js', 形: /st\.yiLine\) - 1\.2/ } },
  { 组: '甲', 案: '未消报障', 项: '过渡帧记唱片压标题', 面: '入库', 已复核: '形状', 查: { reason: 'vinyl-over-title' } },
  { 组: '甲', 案: '未消报障', 项: 'addNext 刚返回就记引擎滞后', 面: '入库', 查: { reason: 'eng-lag' } },
  { 组: '甲', 案: '未消报障', 项: '要播时迷你条不转圈', 面: '入库', 查: { reason: 'no-show' } },
  { 组: '甲', 案: '未消报障', 项: '本机拆句记成故障', 面: '入库', 查: { reason: 'prefetch-local' } },
  { 组: '甲', 案: '未消报障', 项: '无拼音源记缺拼音', 面: '入库', 查: { reason: 'cues-missing-py' } },
  { 组: '甲', 案: '未消报障', 项: '原生表空只记 java-empty', 面: 'src', 查: { 文件: 'content/js/nativePlayerCues.js', 形: /reason: 'java-empty'/ } },
  { 组: '甲', 案: '未消报障', 项: '详情等网络才画第一笔', 面: 'src', 查: { 文件: 'content/js/momentDetailModule.js', 形: /const res = await fetch\(SdyNativeConfig\.absApi\('api\/get-moment-detail\.php/ } },
  { 组: '甲', 案: '未消报障', 项: '脚本没挂上就记 no-tag 入库', 面: '入库', 查: { reason: 'no-tag' } },
  { 组: '甲', 案: '未消报障', 项: '会员页成功写成 net', 面: '入库', 查: { reason: 'net' } },
  { 组: '甲', 案: '未消报障', 项: '纯色成功 color-ok 入库', 面: '入库', 查: { reason: 'color-ok' } },
  { 组: '甲', 案: '未消报障', 项: '切窗仍记 tid-mis（第二道门之后还在记）', 面: '计数', 查: { reason: 'tid-mis' } },

  { 组: '乙', 案: '现网故障维修', 项: 'prepare 成功仍记 cut miss', 面: '合同', 查: { 文件: 'content/player-shell/nativePlaylistSeekHit.js', 形: /reason: base\.reason \|\| \(ok \? 'ok' : 'fail'\),/ } },
  { 组: '乙', 案: '现网故障维修', 项: 'seek-stale-exp 仍入库', 面: '入库', 查: { reason: 'seek-stale-exp', 要入库: true } },
  { 组: '乙', 案: '现网故障维修', 项: '起播 pos=0 记 rebuf', 面: '生命周期', 查: { 文件: 'content/js/nativePlayDiagProbe.js', 形: /function rebuf\(self, st\) \{\s*\r?\n\s*if \(self\._bufNoted\) return;\s*\r?\n(?!.*currentTime)/ } },
  { 组: '乙', 案: '现网故障维修', 项: '滚动横条记 ui-miss（无贴顶上限）', 面: '合同', 查: { 文件: 'content/js/tenonrailHomeRecStripVis.js', 形: /wrapY >= extra\.navB - 8 && \(r\.height/ } },
  { 组: '乙', 案: '现网故障维修', 项: '纯色逼 yiWt=700', 面: '合同', 查: { 文件: 'content/js/tenonrailNativeEnterColor.js', 形: /st\.yiWt\) !== 700/ } },
  { 组: '乙', 案: '现网故障维修', 项: '播放中记 label-off-center（第一枝未加门）', 面: '合同', 查: { 文件: 'content/js/tenonrailNativeEnterColor.js', 形: /Number\(st\.labelDx\) < 0\) && Math\.abs\(\) */ } },
  { 组: '乙', 案: '现网故障维修', 项: '未登录洪泛 login-required 入库', 面: '入库', 查: { reason: 'login-required', 要入库: true } },
  { 组: '乙', 案: '现网故障维修', 项: '被切那单记 work-fail', 面: '生命周期', 查: { 文件: 'content/js/tenonrailPlayWorkSettle.js', 形: /if \(ok && total < 500[^\n]*\n(?!.*cutN)/ } },
  { 组: '乙', 案: '现网故障维修', 项: '过期签挡 arm（列表行仍带旧签）', 面: '生命周期', 查: { 文件: 'content/js/tenonrailPrefetchArm.js', 形: /var cached = String\(item\.playback_url \|\| urlOf\(item\.id\) \|\| ''\);\s*\r?\n\s*if \(cached\)/ } },
];

function reasonUniverse() {
  const map = {};
  c.extractProbeContracts(ROOT).forEach(function (r) {
    if (!r.reason) return;
    (map[r.reason] = map[r.reason] || []).push(r);
  });
  return map;
}

/**
 * 登记缺口榜（面「登记」）：判据一律转调现网两份，不落第三份。
 *   未入质检域 = `regression/local/qa-change-gate.cjs:45` 同一判据形状（mustMapRel 且 domainsFor 为空），只是把「改动触发」换成全量存量。
 *   落刀必红   = 已有域却 `hasAcceptHook` 假，产品笔一落 `qa-change-gate` 即红（本刀只登记，代改归 §缺口派生单 点名的案）。
 */
function rankRegistrationGaps() {
  const map = qa.loadPathMap(ROOT);
  const files = [];
  c.scanRoots().forEach(function (dir) { c.walk(dir, ROOT, files); });
  const exempt = qa.loadExempt(ROOT);
  const named = {};
  KNOWN.forEach(function (k) { if (k.查 && k.查.文件) named[k.查.文件] = k.案 + '·' + k.项; });
  const gaps = reg.registrationGaps(ROOT, files);
  const out = [];
  const 无钩子 = [];
  const 无域无钩子 = [];
  gaps.forEach(function (g) {
    if (!qa.mustMapRel(g.rel, map)) return;
    const abs = path.join(ROOT, g.rel.replace(/\//g, path.sep));
    let src = '';
    try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { src = ''; }
    const hook = qa.hasAcceptHook(src);
    const hasDomain = qa.domainsFor(g.rel, map).length > 0;
    const 登记 = '登记字面=' + (g.literal ? '有' : '无') + ' ' + (g.inBaseline ? '在基线' : '不在基线');
    if (!hasDomain && hook) {
      out.push({ rel: g.rel, 级别: '高', 项: '未入质检域（有 accept 挂钩、探针在跑，但任何域套件都看不见它）',
        合同: 'regression/domains/path-map.json · ' + reg.PATH_MAP_REL, 补证: 登记 });
    } else if (!hasDomain) {
      无域无钩子.push(g.rel);
    } else if (!hook && !qa.isExemptFile(qa.canonicalProductRel(g.rel), exempt)) {
      if (named[g.rel]) {
        out.push({ rel: g.rel, 级别: '中', 项: '有质检域但无 accept 挂钩且不在豁免表（落刀必红）',
          合同: reg.PATH_MAP_REL + ' 的钩子判据与 regression/local/qa-probe-exempt.json',
          补证: 'domains=' + qa.domainsFor(g.rel, map).join('/') + ' 点名它的已知项=' + named[g.rel] });
      }
      无钩子.push(g.rel);
    }
  });
  const CONTRACT = 'regression/domains/path-map.json · ' + reg.PATH_MAP_REL;
  if (无域无钩子.length) {
    out.push({ rel: CONTRACT, 级别: '低', 项: '未入质检域且无 accept 挂钩：' + 无域无钩子.length + ' 处（整域不在质检网里）',
      合同: CONTRACT, 补证: 无域无钩子.slice(0, 6).join(' , ') });
  }
  if (无钩子.length) {
    out.push({ rel: CONTRACT, 级别: '低', 项: '有域但无 accept 挂钩且不在豁免表：' + 无钩子.length + ' 处（谁改谁红，落刀轮按产品清单复核）',
      合同: CONTRACT, 补证: 无钩子.slice(0, 6).join(' , ') });
  }
  return out;
}

function buildRows(opts) {
  opts = opts || {};
  const drift = audit.diffHardExpectations();
  const persisted = audit.rankSuccessPersisted();
  const twin = audit.rankTwinDrift();
  const lifeRank = life.rankLifecycleMissing();
  const rows = [];
  drift.未定.forEach(function (d) {
    rows.push({ 面: '合同', 级别: '高', 项: '写死期望值 ' + d.value + ' 在行为表找不到同值', 证据: d.file + ':' + d.line, 合同: 'docs/鲁班锁-行为表.md', 补证: d.expr });
  });
  persisted.forEach(function (p) {
    rows.push({ 面: '入库', 级别: '高', 项: '词形「' + p.词形 + '」的 reason 按现网名单仍会进维修单：' + p.reason, 证据: p.file + ':' + p.line, 合同: c.CRASHLOG_REL + ' 的噪声串与早退表', 补证: 'probe=' + p.probe + ' persist字段=' + p.persist字段 });
  });
  if (!twin.ok) {
    rows.push({ 面: '合同', 级别: '高', 项: 'JS 与 PHP 两份噪声词表漂移', 证据: c.CRASHLOG_REL + ' × ' + c.NOISE_PHP_REL, 合同: '同一串词只能住一处', 补证: '只在JS:' + twin.onlyJs.join(',') + ' 只在PHP:' + twin.onlyPhp.join(',') });
  }
  const follow = audit.rankFollowChannel();
  if (follow.length) {
    rows.push({ 面: '计数', 级别: '判据缺席', 项: 'follow 通道 reason ' + follow.length + ' 个：POST api/follow-read/probe.php，只有那条 fetch 失败才兜底 persist ⇒ 崩溃表里没它们不等于沉默',
      证据: 'api/follow-read/probe.php', 合同: '本刀取数面只读崩溃表 ⇒ 这批 reason 是盲区，盲区必须上榜而不是消失在榜外',
      补证: follow.slice(0, 8).map(function (f) { return f.reason + '(' + f.probe + ' ' + f.sites.length + ' 处)'; }).join(' , ') + '（全量逐条：node scripts/tenonrail-probe-contract-audit.cjs --json 的 followChannel）' });
  }
  lifeRank.forEach(function (g) {
    if (!g.缺列.length) return;
    rows.push({ 面: '生命周期', 级别: g.级别, 项: g.名 + ' 缺列：' + g.缺列.join('/'), 证据: g.sites.length ? g.sites[0].file + ':' + g.sites[0].line : '(无点位)', 合同: life.LEDGER_REL, 补证: g.说 + '（共 ' + g.sites.length + ' 处点位：' + g.sites.slice(0, 3).map(function (s) { return s.file + ':' + s.line; }).join(' , ') + '）' });
  });
  rankRegistrationGaps().forEach(function (g) {
    rows.push({ 面: '登记', 级别: g.级别, 项: g.项, 证据: g.rel, 合同: g.合同, 补证: g.补证 });
  });
  if (opts.net) {
    base.rankFlood(opts.net.rows).forEach(function (f) {
      rows.push({ 面: '计数', 级别: f.n >= 60 ? '高' : '中', 项: '洪泛：' + f.key + ' ×' + f.n, 证据: '窗 ' + opts.net.window.since + ' → ' + opts.net.window.until, 合同: '占比 ' + (f.share * 100).toFixed(1) + '%', 补证: '窗内 accept 事件 ' + opts.net.rows.length + ' 条' });
    });
    base.rankCoOccurrence(opts.net.rows).forEach(function (x) {
      rows.push({ 面: '计数', 级别: '中', 项: '共现恒真：' + x.reason + ' 的样本里 ' + x.字段 + ' 全为 ' + x.恒为 + '（' + x.n + ' 条）——门字段已说明这条不是故障', 证据: '窗 ' + opts.net.window.since + ' → ' + opts.net.window.until, 合同: '该 reason 的语义定义（行为表/规范）', 补证: '误报候选：恒伴随 ' + x.字段 + '=' + x.恒为 });
    });
    base.rankSilent(opts.net.rows).forEach(function (s) {
      rows.push({ 面: '计数', 级别: '低', 项: '沉默：' + s.reason + ' 有调用点而窗内 0 行', 证据: s.sites.slice(0, 2).join(' , '), 合同: '该 reason 是否还在被走到', 补证: 'probe=' + (s.probe || '?') + ' 点位 ' + s.sites.length + ' 处' });
    });
  } else {
    rows.push({ 面: '计数', 级别: '判据缺席', 项: '本轮没跑现网取数：' + (opts.netAbsent || '离线'), 证据: 'scripts/tenonrail-probe-baseline.cjs', 合同: '空榜不许当没病', 补证: '计数面未覆盖 ⇒ 计数类条目按未命中算，计数榜不产「没病」结论' });
  }
  return rows;
}

/** 面 → 本刀刀号（哪一路把这条排出来的）；派生刀认领哪个案子写在 归案 里 */
const FACE_KNIFE = { 合同: '刀 B', 入库: '刀 B', 计数: '刀 C', 生命周期: '刀 D', 登记: '刀 F' };

/** 每条缺口补 归刀 与 归案：本刀案名只出现在 登记 行，产品面一律归案不认领 */
function deriveSheet(rows) {
  return rows.map(function (r) {
    const hit = KNOWN.filter(function (k) {
      if (k.面 !== r.面) return false;
      if (k.查.reason) return String(r.项).indexOf(k.查.reason) >= 0 || String(r.证据).indexOf(k.查.reason) >= 0;
      if (k.查.文件) return String(r.证据).indexOf(k.查.文件) === 0 || String(r.项).indexOf(k.查.文件) >= 0;
      return false;
    })[0];
    let 归案;
    if (hit) 归案 = hit.案 + '·' + hit.项;
    else if (r.面 === '登记') 归案 = '真正确性检查案（登记行，产品笔归 §缺口派生单 点名的案）';
    else 归案 = '新排（§执行记录 回填归案）';
    return Object.assign({}, r, { 归刀: FACE_KNIFE[r.面] || '', 归案: 归案 });
  });
}

/** 缺列即红：归刀 不认刀号、或归案 空 ⇒ 这条缺口没派出去，等于没查 */
function missingColumns(rows) {
  return rows.filter(function (r) {
    return !/^刀 [A-H]$/.test(String(r.归刀 || '')) || !String(r.归案 || '').trim();
  });
}

/**
 * 账码双向核（防账漂）：台账在而码里已无＝漂，码里有而台账无＝缺。
 * 只按稳定键比（面 + 文件:行号），计数类行的键含时间窗，每轮都变，不参与双向核。
 * 账不在 ⇒ 判据缺席（不许返回空数组当通过）。
 */
function diffLedgerVsCode(rows, opts) {
  opts = opts || {};
  const abs = path.join(ROOT, OUT_JSONL.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) {
    return { 缺席: '台账不在盘上（' + OUT_JSONL + '）：首轮由 --write 生成，之后每轮对账', 新增: [], 消失: [] };
  }
  const keyOf = function (r) { return String(r.面) + '|' + String(r.证据 || ''); };
  const stable = function (r) {
    if (r.面 === '计数') return false;                       // 键含时间窗，每轮必变，不参与双向核（由棘轮基线兜）
    if (r.面 === '登记') return /^[^\s,]+$/.test(String(r.证据 || ''));   // 登记榜的键就是件名（无行号）
    return /^[^\s,]+:[0-9]+$/.test(String(r.证据 || ''));
  };
  const old = fs.readFileSync(abs, 'utf8').split(/\r?\n/).filter(Boolean).map(function (l) {
    let o = null;
    try { o = JSON.parse(l); } catch (e) { return null; }
    return o && stable(o) ? { key: keyOf(o), 项: o.项, 有归刀: Object.prototype.hasOwnProperty.call(o, '归刀') } : null;
  }).filter(Boolean);
  const cur = rows.filter(stable).map(function (r) { return { key: keyOf(r), 项: r.项 }; });
  const oldKeys = {}, curKeys = {};
  old.forEach(function (r) { oldKeys[r.key] = r; });
  cur.forEach(function (r) { curKeys[r.key] = r; });
  const 新增 = cur.filter(function (r) { return !oldKeys[r.key]; });
  const 消失 = old.filter(function (r) { return !curKeys[r.key]; });
  // 旧账没 归刀 列＝本判据之前那版口径写的，第一次对账只报不拦（重建基线由 --write 完成）
  const 旧口径 = old.length > 0 && old.some(function (r) { return !r.有归刀; });
  if (旧口径) return { 缺席: '旧账没有 归刀 列＝本判据之前的口径写的，第一轮只报不拦，由 --write 重建基线（新增 ' + 新增.length + ' 条、消失 ' + 消失.length + ' 条）', 新增: 新增, 消失: 消失, 建基线: true };
  if (opts.writing && 消失.length) {
    return { 缺席: '--write 将抹掉 ' + 消失.length + ' 条旧账（改一侧名单的同型走法）；先人核再重写', 新增: 新增, 消失: 消失 };
  }
  return { 缺席: '', 新增: 新增, 消失: 消失 };
}

/** 一条已知项现在到底「在不在榜上/还在不在」 */
function inspect(k, ctx) {
  const q = k.查 || {};
  if (q.reason) {
    const hits = ctx.uni[q.reason] || [];
    if (ctx.组 === '甲' && ctx.flat && ctx.flat.indexOf(q.reason) >= 0) return { 在: true, 证据: '已在榜（合同/计数/共现/入库任一面原文）：' + q.reason };
    if (!hits.length) return { 在: false, 证据: '代码里已无该 reason 字面' };
    const persisting = hits.filter(function (r) { return c.persistRoute(ROOT, r.reason, r.probe, r.persist) === '崩溃表'; });
    if (q.要入库 === true) return { 在: persisting.length > 0, 证据: hits.length + ' 处字面，其中真会进崩溃表 ' + persisting.length + ' 处（' + (hits[0].file + ':' + hits[0].line) + '）' };
    const bad = hits.filter(function (r) { return c.classifyReason(r.reason) !== '故障态' && c.persistRoute(ROOT, r.reason, r.probe, r.persist) === '崩溃表'; });
    return { 在: bad.length > 0, 证据: bad.length ? bad.length + ' 处仍按非故障词入库（' + bad[0].file + ':' + bad[0].line + '）' : '词在但已不入库/已归故障' };
  }
  if (q.文件 && q.形) {
    let src = '';
    try { src = fs.readFileSync(path.join(ROOT, q.文件.replace(/\//g, path.sep)), 'utf8'); } catch (e) { return { 在: false, 证据: q.文件 + ' 读不到（判据缺席）' }; }
    const m = src.match(q.形);
    return { 在: !!m, 证据: m ? q.文件 + ' 仍含该形：' + m[0].replace(/\s+/g, ' ').slice(0, 70) : q.文件 + ' 已无该形' };
  }
  return { 在: false, 证据: '考题没写查法（出题漏）' };
}

/** 两向考卷 */
function recallAgainstKnown(rows, opts) {
  const uni = reasonUniverse();
  const ctx = { uni: uni, net: opts.net, 组: '甲', flat: rows.map(function (r) { return r.项 + '|' + r.证据 + '|' + r.补证; }).join(String.fromCharCode(10)) };
  const out = KNOWN.map(function (k) {
    ctx.组 = k.组;
    const got = inspect(k, ctx);
    // §4.2-662：形状命中不等于现象成立。缺列＝旧账兼容按语义，但条数要在摘要里点名（不许静默）
    const 已复核 = k.已复核 || '语义';
    const 候选 = k.组 === '甲' && 已复核 === '形状';
    const 期望在 = k.组 === '甲';
    const ok = 期望在 ? got.在 : !got.在;
    return {
      组: k.组, 案: k.案, 项: k.项, 面: k.面, 已复核: 已复核, 缺列: !k.已复核 ? 1 : 0,
      期望: 候选 ? '形状在，语义未复核（不得当改动点来源）'
        : (期望在 ? '必须在榜' : '代码形状必须已消失（未发版时计数面不算）'),
      实测: got.在 ? '在' : '不在',
      判定: 候选 ? '候选（形状未复语义）'
        : (ok ? (期望在 ? '命中' : '已修成立') : (期望在 ? '机器漏排（洞）' : '没真修好或已回炉')),
      证据: got.证据,
    };
  });
  return out;
}

function summarize(recall) {
  const 甲 = recall.filter(function (r) { return r.组 === '甲'; });
  const 乙 = recall.filter(function (r) { return r.组 === '乙'; });
  const src = recall.filter(function (r) { return r.面 === 'src'; }).length;
  const 甲命中 = 甲.filter(function (r) { return r.判定 === '命中'; }).length;
  const 甲漏 = 甲.filter(function (r) { return r.判定 === '机器漏排（洞）'; }).length;
  const 甲候选 = 甲.filter(function (r) { return r.判定 === '候选（形状未复语义）'; }).length;
  const 缺列 = recall.filter(function (r) { return r.缺列; }).length;
  const 乙坏 = 乙.filter(function (r) { return r.判定 === '没真修好或已回炉'; }).length;
  const 甲可判 = 甲.length - 甲候选;
  return {
    甲: 甲.length, 甲命中: 甲命中, 甲漏: 甲漏, 乙: 乙.length, 乙回炉: 乙坏, 三路外: src,
    甲候选: 甲候选, 甲可判: 甲可判, 未标已复核: 缺列,
    甲率: 甲可判 ? 甲命中 / 甲可判 : 0,   // 候选不进分子也不进分母（§4.2-662）
  };
}

function main() {
  const argn = function (pre, d) { const a = process.argv.find(function (x) { return x.indexOf(pre) === 0; }); return a ? a.split('=')[1] : d; };
  const hours = Number(argn('--hours=', '24'));
  const top = Number(argn('--top=', '12'));
  const offline = process.argv.indexOf('--no-net') >= 0;
  let net = null, netAbsent = '';
  if (!offline) {
    const got = base.readProbeRows(ROOT, hours);
    if (got.absent) netAbsent = got.absent; else net = got;
  } else netAbsent = '--no-net';

  const rows = deriveSheet(buildRows({ net: net, netAbsent: netAbsent }));
  const 缺列 = missingColumns(rows);
  const ledgerDiff = diffLedgerVsCode(rows, { writing: process.argv.indexOf('--write') >= 0 });
  const recall = recallAgainstKnown(rows, { net: net });
  const sum = summarize(recall);
  const 洞 = recall.filter(function (r) { return r.判定 === '机器漏排（洞）'; });
  const 回炉 = recall.filter(function (r) { return r.判定 === '没真修好或已回炉'; });
  const 缺席 = rows.filter(function (r) { return r.级别 === '判据缺席'; });

  if (process.argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify({ 摘要: sum, 缺口: rows, 考卷: recall }, null, 2) + '\n');
  } else {
    const byFace = {};
    rows.forEach(function (r) { byFace[r.面] = (byFace[r.面] || 0) + 1; });
    process.stdout.write('[合并] 缺口 ' + rows.length + ' 条：' + Object.keys(byFace).map(function (k) { return k + ' ' + byFace[k]; }).join(' / ') + '\n');
    ['高', '中'].forEach(function (lv) {
      rows.filter(function (r) { return r.级别 === lv; }).slice(0, top).forEach(function (r) {
        process.stdout.write('  ' + lv + ' [' + r.面 + '] ' + r.项 + ' @ ' + r.证据 + '\n');
      });
    });
    process.stdout.write('[考卷·甲（未修必须在榜）] ' + sum.甲命中 + '/' + sum.甲可判 + ' 命中（可判＝甲 ' + sum.甲 + ' 减候选 ' + sum.甲候选 + '），机器漏排 ' + sum.甲漏 + ' 条；三路外（源码逻辑/听感，须推演与手测接）' + sum.三路外 + ' 条\n');
    process.stdout.write('[考卷·候选] 形状命中而语义未复核 ' + sum.甲候选 + ' 条（§4.2-662，不进甲率）；没标 已复核 列的旧条目 ' + sum.未标已复核 + ' 条，本轮按语义兼容\n');
    process.stdout.write('[考卷·乙（已修必须消失）] ' + sum.乙 + ' 条，其中窗内仍在＝没真修好 ' + sum.乙回炉 + ' 条\n');
    洞.forEach(function (r) { process.stdout.write('  洞 [' + r.面 + '] ' + r.项 + ' —— ' + r.证据 + '\n'); });
    回炉.forEach(function (r) { process.stdout.write('  回炉 [' + r.案 + '] ' + r.项 + ' —— ' + r.证据 + '\n'); });
    缺席.forEach(function (r) { process.stdout.write('  缺席 ' + r.项 + ' —— ' + r.补证 + '\n'); });
    process.stdout.write('[归案] 派生单 ' + rows.length + ' 条，缺列（没刀认领／没案归）' + 缺列.length + ' 条\n');
    缺列.slice(0, top).forEach(function (r) {
      process.stdout.write('  高 缺列 [' + r.面 + '] ' + r.项 + ' @ ' + r.证据 + '（归刀=' + (r.归刀 || '(空)') + ' 归案=' + (r.归案 || '(空)') + '）\n');
    });
    process.stdout.write('[账码双向] 台账新增 ' + ledgerDiff.新增.length + ' 条、台账消失 ' + ledgerDiff.消失.length + ' 条'
      + (ledgerDiff.缺席 ? '；判据缺席：' + ledgerDiff.缺席 : '') + '\n');
    ledgerDiff.消失.slice(0, top).forEach(function (r) { process.stdout.write('  高 账漂（旧账有条、本轮码里排不出）' + r.key + ' —— ' + r.项 + '\n'); });
    ledgerDiff.新增.slice(0, top).forEach(function (r) { process.stdout.write('  中 账缺（本轮新排、旧账无条）' + r.key + ' —— ' + r.项 + '\n'); });
  }

  if (process.argv.indexOf('--write') >= 0) {
    const jAbs = path.join(ROOT, OUT_JSONL.replace(/\//g, path.sep));
    const mAbs = path.join(ROOT, OUT_MD.replace(/\//g, path.sep));
    const bAbs = path.join(ROOT, BASELINE_REL.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(jAbs), { recursive: true });
    fs.writeFileSync(jAbs, rows.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n');
    const L = ['# 正确性缺口台账（三路合并 · 机器生成，别手改）', '',
      '生成：`node scripts/tenonrail-correctness-scan.cjs --write`；取数窗：' + (net ? net.window.since + ' → ' + net.window.until : '判据缺席（' + netAbsent + '）'), '',
      '摘要：缺口 ' + rows.length + ' 条；考卷甲（未修必须在榜）' + sum.甲命中 + '/' + sum.甲可判 + ' 命中（候选 ' + sum.甲候选 + ' 不进甲率）、漏排 ' + sum.甲漏 + '、三路外 ' + sum.三路外 + '；考卷乙（已修必须消失）' + sum.乙 + ' 条、没真修好 ' + sum.乙回炉 + ' 条；归案缺列 ' + 缺列.length + ' 条', '',
      '| 级别 | 面 | 项 | 证据 | 合同 | 补证 | 归刀 | 归案 |', '|---|---|---|---|---|---|---|---|'];
    rows.forEach(function (r) {
      L.push('| ' + r.级别 + ' | ' + r.面 + ' | ' + r.项 + ' | ' + r.证据 + ' | ' + r.合同 + ' | ' + r.补证 + ' | ' + r.归刀 + ' | ' + r.归案 + ' |');
    });
    const byCase = {};
    rows.forEach(function (r) { byCase[r.归案] = (byCase[r.归案] || 0) + 1; });
    L.push('', '## 派生（按归案聚合：谁落产品码）', '', '| 归案 | 条数 |', '|---|---|');
    Object.keys(byCase).sort(function (a, b) { return byCase[b] - byCase[a]; }).forEach(function (kk) {
      L.push('| ' + kk + ' | ' + byCase[kk] + ' |');
    });
    L.push('', '## 考卷逐条', '', '| 组 | 案 | 已知项 | 该由哪面接 | 已复核 | 期望 | 实测 | 判定 | 证据 |', '|---|---|---|---|---|---|---|---|---|');
    recall.forEach(function (r) { L.push('| ' + r.组 + ' | ' + r.案 + ' | ' + r.项 + ' | ' + r.面 + ' | ' + r.已复核 + (r.缺列 ? '（缺列，旧账兼容）' : '') + ' | ' + r.期望 + ' | ' + r.实测 + ' | ' + r.判定 + ' | ' + r.证据 + ' |'); });
    fs.writeFileSync(mAbs, L.join('\n') + '\n');
    const baseline = { 生成: new Date().toISOString(), 取数窗: net ? net.window.since + ' → ' + net.window.until : '判据缺席（' + netAbsent + '）',
      缺口: rows.length, 甲: sum.甲, 甲命中: sum.甲命中, 甲漏排: sum.甲漏, 乙回炉: sum.乙回炉, 归案缺列: 缺列.length,
      甲率: Number(sum.甲率.toFixed(3)) };
    fs.appendFileSync(bAbs, JSON.stringify(baseline) + '\n');
    process.stdout.write('[写入] ' + OUT_JSONL + '（' + rows.length + ' 条）与 ' + OUT_MD + '（考卷 ' + recall.length + ' 条）与 ' + BASELINE_REL + '（棘轮基线追加一笔）\n');
  }
  // 红＝甲组有漏排（机器有洞）／乙组有回炉（上一把没修对）／归案缺列（缺口没派出去）／账漂（旧账有条本轮排不出）
  // 判据缺席只报不拦（离线不该拦别人开工）；台账首轮不在盘上不算漂，由 --write 建基线
  const 账漂 = ledgerDiff.消失.length > 0 || !!ledgerDiff.缺席;
  const red = 洞.length > 0 || 回炉.length > 0 || 缺列.length > 0 || 账漂;
  process.stdout.write(red
    ? '[考卷未过] 见上面「洞 / 回炉 / 缺列 / 账漂」四类（缺席只报不拦）\n'
    : '[考卷过] 甲组全排得出、乙组全消失、每条缺口有刀认领有案可归、账码一致\n');
  return red ? 1 : 0;
}

module.exports = { KNOWN: KNOWN, FACE_KNIFE: FACE_KNIFE, buildRows: buildRows, deriveSheet: deriveSheet, missingColumns: missingColumns,
  rankRegistrationGaps: rankRegistrationGaps, diffLedgerVsCode: diffLedgerVsCode,
  recallAgainstKnown: recallAgainstKnown, summarize: summarize, reasonUniverse: reasonUniverse };

if (require.main === module) process.exit(main());
