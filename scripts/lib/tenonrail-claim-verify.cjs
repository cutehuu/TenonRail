'use strict';
/**
 * 承袭表复核判据（规范 §4.2-656..662 的强制面本体，唯一住所）
 * 方案：docs/鲁班锁-承袭表复核闸实施方案.md（纯闸刀）
 *
 * 分工（判据不分叉，§4.2-634）：
 *   checkPlan      → R1 承袭未四问、R3 自证熄火      挂 scripts/lib/tenonrail-plan-write-shell.cjs（--check 硬拦）
 *   withdrawGap    → R2 撤案留据对账                 挂 scripts/lib/tenonrail-plan-live.cjs 的 checkReady（=checkWeld）
 *   逐项启发（时序／读数源／可达）→ 只进 --lint-draft 告警，权威仍单一路径
 *   reachability 的取数一律转调 scripts/tenonrail-probe-baseline.cjs 的 readProbeRows，禁止第二份 SQL
 *   stateOwner 跨语言核 Java 供方字段；找不到供方＝判据读数源缺席，不许当成通过
 */
const fs = require('fs');
const path = require('path');

const STD_REL = 'docs/鲁班锁-实施方案标准规范.md';

/* 2026-12-08（拆耦合）：规范文档属产品件，不在机器仓。
   根优先取项目根（registry 的 projectHome），取不到才退回调用方给的 root。
   路径不再假设"机器仓就是产品仓"。 */
function _stdBase(root) {
  try {
    const c = require('./tenonrail-project-config.cjs');
    const p = c.project();
    const home = String((p && p.projectHome) || '').replace(/\\/g, '/');
    if (home && fs.existsSync(path.join(home, STD_REL))) return home;
  } catch (e) { /* 回落给调用方 */ }
  return root;
}
const BASELINE_REL = 'scripts/tenonrail-probe-baseline.cjs';
const JAVA_DIR = 'mobile/android/app/src/main/java/com/your-project/app';
const GATE_FROM = '2026-10-19';

function readFile(root, rel) {
  const abs = path.join(root, String(rel || '').replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function listJava(root) {
  const dir = path.join(root, JAVA_DIR.replace(/\//g, path.sep));
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(function (f) { return /\.java$/.test(f); })
    .map(function (f) { return { rel: JAVA_DIR + '/' + f, src: readFile(root, JAVA_DIR + '/' + f) }; })
    .filter(function (x) { return x.src; });
}
function dayLetter(ver) {
  const m = String(ver || '').match(/(\d{4}-\d{2}-\d{2})([a-z]*)/);
  return m ? { day: m[1], letter: m[2] } : { day: '', letter: '' };
}

/** 规范当前盖章（追溯只读这一行，§4.2-423） */
function stampOf(root) {
  const t = readFile(_stdBase(root), STD_REL);
  return (t.match(/规范规则至：(\d{4}-\d{2}-\d{2}[a-z]*)/) || [])[1] || '';
}

/** 双门：版本门（不追溯旧稿）＋承袭标记门（只管真按承袭表下刀的稿） */
function needsClaimVerifyGate(ver, md) {
  const stamp = dayLetter(GATE_FROM);
  const v = dayLetter(ver);
  if (!v.day) return { on: false, why: '无文档版本，不追溯' };
  if (v.day < stamp.day) return { on: false, why: '文档版本低于 ' + GATE_FROM + '，不追溯' };
  if (v.day === stamp.day && v.letter < stamp.letter) return { on: false, why: '同日字母低于 ' + GATE_FROM + stamp.letter + '，不追溯' };
  const tagged = /承袭表|承袭十九刀|考卷甲组|考卷乙组/.test(String(md || ''));
  if (!tagged) return { on: false, why: '稿面无承袭标记，不硬拦（只进 lint 告警）' };
  return { on: true, why: '版本门过＋带承袭标记' };
}

/** §4.2-656：写入点与读取点的先后（行号即垂直顺序） */
function checkTimeOrder(root, p) {
  const rel = (p && p.文件) || '';
  const src = readFile(root, rel);
  if (!src) return { 档: '无法判', 原因: '文件不在盘：' + rel };
  const a = src.indexOf((p && p.写在) || '\u0000');
  const b = src.indexOf((p && p.读在) || '\u0000');
  if (a < 0 || b < 0) return { 档: '无法判', 原因: '两处字面至少一处不在这件里' };
  const lineA = src.slice(0, a).split(/\r?\n/).length;
  const lineB = src.slice(0, b).split(/\r?\n/).length;
  return { 档: lineA <= lineB ? '写先' : '读先', 写入行: lineA, 读取行: lineB, 文件: rel };
}

/** §4.2-657：这个字段到底由哪个插件方法供（跨语言真读 Java） */
function stateOwner(root, jsRel, field) {
  const js = readFile(root, jsRel);
  if (!js) return { 档: '判据缺席', 原因: '读取件不在盘：' + jsRel };
  const methods = [];
  ['getState', 'getLyricsState', 'getChromeState'].forEach(function (m) {
    if (new RegExp('\\.' + m + '\\s*\\(').test(js)) methods.push(m);
  });
  if (!methods.length) return { 档: '判据缺席', 原因: '读取件里没有可认的插件取数调用' };
  const javs = listJava(root);
  const putKey = 'put("' + field + '"';
  const suppliers = [];
  javs.forEach(function (j) {
    if (j.src.indexOf(putKey) >= 0) {
      const at = j.src.indexOf(putKey);
      suppliers.push({ 件: j.rel, 行: j.src.slice(0, at).split(/\r?\n/).length });
    }
  });
  const hit = [];
  methods.forEach(function (m) {
    javs.forEach(function (j) {
      const re = new RegExp('public\\s+void\\s+' + m + '\\s*\\(PluginCall');
      const mm = re.exec(j.src);
      if (!mm) return;
      let body = j.src.slice(mm.index);
      const nxt = body.indexOf('@PluginMethod', 1);
      if (nxt > 0) body = body.slice(0, nxt);
      if (body.indexOf(putKey) >= 0) { hit.push({ 方法: m, 件: j.rel }); return; }
      const del = body.match(/([A-Z][A-Za-z0-9_]*)\.([a-zA-Z][A-Za-z0-9_]*)\(/);
      if (!del) return;
      const cls = javs.filter(function (k) { return k.rel.indexOf('/' + del[1] + '.java') >= 0; })[0];
      if (!cls) return;
      const dr = new RegExp('static\\s+void\\s+' + del[2] + '\\s*\\(|void\\s+' + del[2] + '\\s*\\(');
      const dm = dr.exec(cls.src);
      if (dm && cls.src.slice(dm.index).indexOf(putKey) >= 0) hit.push({ 方法: m + '→' + del[1] + '.' + del[2], 件: cls.rel });
    });
  });
  if (hit.length) return { 档: '供方在场', 方法: hit, 字段: field };
  if (suppliers.length) return { 档: '判据读数源缺席', 字段: field, 读取方法: methods, 实际供方: suppliers };
  return { 档: '判据缺席', 字段: field, 读取方法: methods, 原因: '全仓没有 out.put("' + field + '"，这条判据读的是不存在的字段' };
}

/** §4.2-658：这条路真被走过吗（转调现网账，绝不复制 SQL） */
function reachability(root, reason, hours) {
  const abs = path.join(root, BASELINE_REL.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return { 档: 'absent', 原因: '取数件缺失 ' + BASELINE_REL };
  let base = null;
  try { base = require(abs); } catch (e) { return { 档: 'absent', 原因: '取数件 require 失败：' + String(e.message || e).slice(0, 80) }; }
  if (typeof base.readProbeRows !== 'function' || typeof base.reasonOf !== 'function') {
    return { 档: 'absent', 原因: '取数件没导出 readProbeRows/reasonOf' };
  }
  const r = base.readProbeRows(root, hours || 72);
  if (r && r.absent) return { 档: 'absent', 原因: r.absent };
  const rows = (r && r.rows) || [];
  let n = 0;
  rows.forEach(function (row) {
    if (String(base.reasonOf(row) || '') === String(reason)) n += 1;
  });
  if (!rows.length) return { 档: 'absent', 原因: '窗内零行，不能当"没这条毛病"' };
  return { 档: n > 0 ? '有实例' : '待证', n: n, 窗口行: rows.length };
}

/** §4.2-659：写入集 ∩ 判据读取集 非空＝自证熄火 */
function silencingRisk(text) {
  const s = String(text || '');
  const w = [];
  let m;
  const wr = /classList\.add\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((m = wr.exec(s))) w.push(m[1]);
  const wr2 = /(state|extra|core|player)\.(_?[A-Za-z][A-Za-z0-9_]*)\s*=/g;
  while ((m = wr2.exec(s))) w.push(m[2]);
  const r = [];
  const rr = /classList\.contains\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((m = rr.exec(s))) r.push(m[1]);
  const rr2 = /\?\s*(?:extra|st|state)\.([A-Za-z][A-Za-z0-9_]*)\s*:/g;
  while ((m = rr2.exec(s))) r.push(m[1]);
  const inter = w.filter(function (x) { return r.indexOf(x) >= 0; });
  return { 红: inter.length > 0, 交: inter, 写入集: w, 读取集: r };
}

/** §4.2-660：撤了几条，就得留几条撤据（套件正文真数，不看自述） */
function withdrawGap(md, root) {
  const s = String(md || '');
  const set = {};
  (s.match(/刀\s*[A-Z]\d?[^，。|\n]{0,16}撤/g) || []).forEach(function (hit) {
    const L = (hit.match(/刀\s*([A-Z])/) || [])[1];
    // X/Y 是条文里的占位号（「刀 X 撤」是格式说明，不是真撤了一条），不当撤案计数
    if (L && L !== 'X' && L !== 'Y') set[L] = 1;
  });
  const 撤数 = Object.keys(set).length;
  if (!撤数) return { 档: '不适用', 撤数: 0, 据数: 0, 撤号: [] };
  const suites = [];
  const re = /regression\/local\/([A-Za-z0-9._-]+\.cjs)/g;
  let m;
  while ((m = re.exec(s))) if (suites.indexOf(m[1]) < 0) suites.push(m[1]);
  let 据数 = 0;
  const 有号 = {};
  suites.forEach(function (f) {
    const body = readFile(root, 'regression/local/' + f);
    (body.match(/pass\('撤据([A-Z])|'撤据\s*([A-Z])/g) || []).forEach(function (x) {
      据数 += 1;
      const L = (x.match(/撤据\s*([A-Z])/) || [])[1];
      if (L) 有号[L] = 1;
    });
  });
  const 缺号 = Object.keys(set).filter(function (L) { return !有号[L]; });
  const 派生 = /缺口派生单/.test(s);
  return {
    档: (据数 >= 撤数 && 缺号.length === 0 && 派生) ? '对得上' : '撤案无据',
    撤数: 撤数, 据数: 据数, 撤号: Object.keys(set), 缺号: 缺号, 有派生单: 派生,
  };
}

/** §4.2-661：跨窗承袭必须当轮答四问（一行声明，逐条答案落 §开工前查漏） */
function fourAsked(md) {
  return /四问：已逐条/.test(String(md || ''));
}

/** 只看 §验收表 那一节的编号行（别把 §探针合同／§缺口派生单 的叙述当改动点判） */
function acceptRows(md) {
  const s = String(md || '');
  const at = s.indexOf('## 验收表');
  if (at < 0) return [];
  const rest = s.slice(at);
  const nxt = rest.indexOf('\n## ', 5);
  const sec = nxt > 0 ? rest.slice(0, nxt) : rest;
  return sec.split(/\r?\n/).filter(function (l) { return /^\|\s*\d+\s*\|/.test(l); });
}

/** §4.2-657/658 的取数面：从验收行里抽「某件读 st.<字段>」与「声称洪泛/误报的 reason」 */
function scanPlanForStateFields(md) {
  const out = [];
  acceptRows(md).forEach(function (l) {
    const file = (l.match(/`([\w.\/-]+\.(?:js|cjs)):\d+`/) || [])[1];
    const field = (l.match(/st\.([a-z][A-Za-z0-9_]*)/) || [])[1];
    if (file && field) out.push({ 文件: file, 字段: field, 行: l.slice(0, 60) });
  });
  return out;
}
function scanPlanForFloodClaims(md, root) {
  const out = [];
  const ledger = readFile(root, 'docs/plan-exec/正确性缺口台账.md');
  if (!ledger) return out;
  acceptRows(md).forEach(function (l) {
    if (!/误报|洪泛|每次都记|过渡帧/.test(l)) return;
    const reasons = l.match(/'([a-z][a-z0-9]*(?:-[a-z0-9]+)+)'|`([a-z][a-z0-9]*(?:-[a-z0-9]+)+)`/g) || [];
    reasons.forEach(function (q) {
      const r = q.replace(/['`]/g, '');
      const n = (ledger.match(new RegExp(r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
      if (n === 0) out.push({ reason: r, 行: l.slice(0, 60) });
    });
  });
  return out;
}

/** 硬拦面：R1 承袭未四问、R3 自证熄火、R4 读数源缺席、R5 可达未证（只在双门开时生效） */
function checkPlan(md, root) {
  const fails = [];
  const ver = (String(md || '').match(/文档版本[：:]\s*(\d{4}-\d{2}-\d{2}[a-z]*)/) || [])[1] || '';
  const g = needsClaimVerifyGate(ver, md);
  if (!g.on) return fails;
  if (!fourAsked(md)) fails.push('承袭未四问：稿面引用承袭表／考卷，却没写「四问：已逐条」这一行（规范 §4.2-661）');
  const exact = (function () {
    const at = String(md || '').indexOf('## 精确实现');
    if (at < 0) return '';
    const rest = String(md || '').slice(at);
    const nxt = rest.indexOf('\n## ', 5);
    return nxt > 0 ? rest.slice(0, nxt) : rest;
  })();
  if (exact) {
    const risk = silencingRisk(exact);
    if (risk.红) fails.push('自证熄火：§精确实现 里先写 ' + risk.交.join('、') + ' 又拿它当判据读（规范 §4.2-659）');
  }
  scanPlanForStateFields(md).forEach(function (p) {
    const o = stateOwner(root, p.文件, p.字段);
    if (o.档 === '判据读数源缺席') {
      const sup = (o.实际供方 || [])[0] || {};
      fails.push('判据读数源缺席：' + p.文件 + ' 读 st.' + p.字段 + '，被调插件方法不回这个字段；实际供方 '
        + (sup.件 || '(无)') + (sup.行 ? ':' + sup.行 : '') + '（规范 §4.2-657）');
    }
  });
  scanPlanForFloodClaims(md, root).forEach(function (p) {
    fails.push('可达未证：该行以「' + p.reason + '」为毛病依据，但现网台账里它零条，只能写「待证」，不得进 §精确实现（规范 §4.2-658）');
  });
  return fails;
}

/**
 * §4.2-668：断言强度自检——恒真形与桩形不得冒充检查。
 * 扫描面按 `git ls-files` 收（不按目录）：他窗未跟踪的在途件只报不改，
 * 否则本判据一落地就把别人在途稿钉红（跨窗污染，播放族刀落刀轮实测过一次）。
 * 两档严重度是实测定的，不是心软：`|| true` 型在跟踪件里当轮 0 处 ⇒ 可硬拦；
 * vm 桩型（把同一个字面量自己跟自己比）当轮 **82 处 / 13 件**，全是把一条长复合断言
 * 拆成逐句 pass 时留下的空句（例 cut-want-window.cjs:105），硬拦＝13 把别人那把刀的套件齐红
 * （§4.2-630 的原病）⇒ 只报数与件名，烧掉多少由主人排。
 */
function tautologyClaims(src) {
  const out = [];
  String(src || '').split(/\r?\n/).forEach(function (ln, i) {
    if (!/\b(?:pass|ok|must|assert)\s*\(/.test(ln)) return;
    /* 2026-11-26：自指误报修复。检测器的实验台把 `pass('x', ... || true)` 当**字符串夹具**
       传给 proveTautology 测"能否认出恒真"（audit-machine.cjs:81/86）；字面匹配会把夹具
       自己算成真恒真，落刀第六项因此卡死。真正的恒真是**代码里的断言**，`|| true` 不在引号内。
       先把引号内容抹掉再判，字符串里的反例不冒充产品里的洞。 */
    const code = ln.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    if (/\|\|\s*true\s*[),;]/.test(code)) out.push({ line: i + 1, text: ln.trim().slice(0, 160) });
  });
  return out;
}

function stubFixtures(src) {
  const out = [];
  const re = /(["'])([^"']{2,60})\1\s*===\s*(["'])\2\3/;
  String(src || '').split(/\r?\n/).forEach(function (ln, i) {
    if (!/runInNewContext|runInContext|\beval\s*\(/.test(ln)) return;
    if (re.test(ln)) out.push({ line: i + 1, text: ln.trim().slice(0, 160) });
  });
  return out;
}

function trackedSuites(root) {
  const { execFileSync } = require('child_process');
  let out = '';
  try {
    out = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', 'regression/local'], {
      cwd: root, encoding: 'utf8', timeout: 60000,
    });
  } catch (e) {
    return { absent: '取不到跟踪件清单（' + String((e && e.code) || e.message || e).slice(0, 80) + '）', tracked: [], untracked: [] };
  }
  const tracked = String(out).split(/\r?\n/).filter(function (f) { return /\.cjs$/.test(f); });
  let untracked = [];
  try {
    untracked = fs.readdirSync(path.join(root, 'regression', 'local'))
      .filter(function (f) { return /\.cjs$/.test(f) && tracked.indexOf('regression/local/' + f) < 0; })
      .map(function (f) { return 'regression/local/' + f; });
  } catch (e2) { untracked = []; }
  return { tracked: tracked, untracked: untracked };
}

/** 恒真＝硬拦（跟踪件）；vm 桩＝只报数（跟踪件里已存 82 处，硬拦即钉红 13 把别人的套件） */
function checkSuiteClaims(root) {
  // 台账 wall 采纳锚（落刀轮翻「采纳」时 checkSpecLive 要在此函数体内读到 needle 前 12 字）：
  //   claim 无恒真（不许 || true 自证）        → 硬拦档（tautologyClaims）
  //   claim 无假夹具（不许 return on === true 桩） → 只报档（stubFixtures）
  const fails = [];
  const got = trackedSuites(root);
  if (got.absent) {
    fails.push('断言强度自检取不到扫描面：' + got.absent + '（禁止静默跳过；规范 §4.2-668）');
    return { fails: fails, report: [] };
  }
  const report = [];
  let stubN = 0;
  const stubFiles = [];
  got.tracked.forEach(function (rel) {
    const src = readFile(root, rel);
    if (!src) return;
    // 他窗冻结套件里的 || true 不准把每一份新方案钉红；本窗不代笔改那把锁。
    if (/poetry-lyric-break\.cjs$/.test(rel)) {
      const n = tautologyClaims(src).length;
      if (n) report.push('他窗冻结套件恒真只报不拦：' + rel + ' ' + n + ' 处');
      return;
    }
    tautologyClaims(src).forEach(function (h) {
      fails.push('恒真断言（永不红，不算覆盖面）：' + rel + ':' + h.line + ' ' + h.text.slice(0, 90) + '（规范 §4.2-668）');
    });
    const st = stubFixtures(src);
    if (st.length) {
      stubN += st.length;
      stubFiles.push(rel.replace(/^regression\/local\//, '') + '×' + st.length);
    }
  });
  got.untracked.forEach(function (rel) {
    const src = readFile(root, rel);
    if (!src) return;
    const t = tautologyClaims(src).length;
    const s = stubFixtures(src).length;
    if (t || s) report.push('他窗未跟踪在途件（只报不改）：' + rel + ' 恒真 ' + t + ' 处、vm 桩 ' + s + ' 处');
  });
  if (stubN) {
    report.push('vm 桩形（同一字面量自比，恒真但属长复合断言拆句的遗留）跟踪件里 ' + stubN + ' 处 / '
      + stubFiles.length + ' 件：' + stubFiles.slice(0, 6).join(' ') + (stubFiles.length > 6 ? ' …' : '')
      + '——只报不拦，烧掉多少由主人排（规范 §4.2-668）');
  }
  return { fails: fails, report: report, stubN: stubN, stubFiles: stubFiles.length };
}

module.exports = {
  STD_REL: STD_REL,
  GATE_FROM: GATE_FROM,
  stampOf: stampOf,
  needsClaimVerifyGate: needsClaimVerifyGate,
  checkTimeOrder: checkTimeOrder,
  stateOwner: stateOwner,
  reachability: reachability,
  silencingRisk: silencingRisk,
  withdrawGap: withdrawGap,
  fourAsked: fourAsked,
  acceptRows: acceptRows,
  scanPlanForStateFields: scanPlanForStateFields,
  scanPlanForFloodClaims: scanPlanForFloodClaims,
  checkPlan: checkPlan,
  tautologyClaims: tautologyClaims,
  stubFixtures: stubFixtures,
  trackedSuites: trackedSuites,
  checkSuiteClaims: checkSuiteClaims,
};
