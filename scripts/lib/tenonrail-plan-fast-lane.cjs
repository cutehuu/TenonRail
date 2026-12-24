'use strict';

/**
 * 鲁班锁 · 快稿通道判据（规范 §4.2-721）
 *
 * 发版阻断：唯一减项＝节数下限（四档六节）。双门、preflight 重判据、三审三核、五件套一项不减。
 * 小改（文首「快稿：小改」）：六节仍要。旁边的重流程不跑——不写三审三核、不跑 116／119／127／
 * 硬化／path:line 墙、不要求域预言和 contracts。只核三样：产品文件清单、可施工的 diff 或落刀正文、
 * 一把已经挂上 run.cjs 的 regression/local 套件。发版阻断不走这条。
 *
 * 判据只认字面（fail-closed，取不到一律按全套判）：
 *   文首前 14 行含「快稿：小改」或「快稿：发版阻断」。正文表格里的同名字面不算声明。
 *   「快稿：小改」不查队列。几个 bug、一座过场、一处已有画面，用这一档。
 *   「快稿：发版阻断」仍要文首「条目 id＝`<队列 id>`」，且该条 title 或 note 含「发版阻断」。
 *      现网实测 `热更OSS套件并行走位剪块-2026-11-02.md:138`
 *      在 §已拍板 表格里提了这五个字，按全文认会把一份常规稿拖进快稿面。
 *
 * 判定只此一家（§4.2-634）：gate 的 leak-only 真跑枝与 preflight 都转调本件，不自写第二份。
 *
 * 第六刀（2026-11-09）· 主窗直做改判层：`mode=main-window-direct` 且声明件有效时，**只在
 * queueProof 判为红（不成立）这一层**改判为「稿内 ## 已拍板 节的行首登记行，且 id 与文首逐字相同」；
 * 队列对账命中时本就没有红 ⇒ 原样绿、存量稿一字不动（不许加红）。
 * `queueProof()` 判据本体一字未动、每稿照跑、读数恒挂返回值的 `proof`。
 * 四条边界照抄 A0：默认严判／跳过名单写死代码／切回 managed 红原样回来／声明件入库且换模式单独一笔提交。
 * 模式口径只复用 `tenonrail-workflow-audit.cjs` 的 `runMode()`，不重写第二份解析。
 * 反证：`node docs/wip/_int/_knife6-counterproof.cjs`。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const FAST_MARK = '快稿：发版阻断';
const FAST_MARK_SMALL = '快稿：小改';
const BLOCK_WORD = '发版阻断';
const QUEUE_REL = 'docs/wip/_队列.json';

/** 改判名单写死在代码（A0 边界②）：只有 main-window-direct 把「队列对账」改判为「稿内登记行」。
 *  A0 的 MODE_SKIP 管体检 A1/A16，与本表语义不同，互不顶替；模式口径只复用 A0 的 runMode()。 */
const MODE_QUEUE_EXEMPT = { managed: false, 'main-window-direct': true };
const DECIDE_HEAD = '## 已拍板';
/** 行首登记行；正文（含表格）提同一句不算声明，与 FAST_MARK 只认文首 14 行同一道坎。 */
const REGISTER_LINE = /^[ \t]*快稿登记[：:][ \t]*条目[ \t]*id[ \t]*[＝=:：][ \t]*`?([A-Za-z0-9._-]{2,64})`?/;

/** 四档下限；每档点名的节必须都在，缺一条红一条并点名到「档→节」。 */
const FAST_MIN_HEADS = [
  { lane: '现网缺口清单', heads: ['现网缺口清单'] },
  { lane: '交付（diff 块）', heads: ['精确实现'] },
  { lane: '自测与邻居', heads: ['自测回归', '回归先扫'] },
  { lane: '验收与读数', heads: ['验收表', '执行记录'] },
];

function toLf(s) { return String(s == null ? '' : s).replace(/\r\n/g, '\n').replace(/\r/g, '\n'); }

function headOf(md) { return toLf(md).split('\n').slice(0, 14).join('\n'); }

function hasMark(md) {
  const head = headOf(md);
  return head.indexOf(FAST_MARK) >= 0 || head.indexOf(FAST_MARK_SMALL) >= 0;
}
function isSmallMark(md) { return headOf(md).indexOf(FAST_MARK_SMALL) >= 0 && headOf(md).indexOf(FAST_MARK) < 0; }

/** 小改旁路只留这三样。六节下限仍由 checkFastLane 核。发版阻断不会进这里。 */
function checkSmallSubstance(md, root) {
  const fails = [];
  const src = toLf(md);
  if (!isSmallMark(src)) return fails;
  const base = root || ROOT;
  const listLine = (src.match(/^本刀产品文件清单：[^\n]*/m) || [''])[0];
  // 与写稿定位、落刀共用产品路径定义，保留单行清单和逐行列举两种写法。
  const surface=require('./tenonrail-product-surface.cjs');
  const bullets=[...src.matchAll(/^-[ \t]+`?([^\s`]+)/gm)].map(m=>m[1]);
  if (!surface.draftProductPaths(listLine).length && !bullets.some(surface.isDraftProductPath)) {
    fails.push('小改须有可解析的产品文件清单（按产品目录和站点入口核对）');
  }
  /* 2026-11-24（主人问出来的洞）：函数超长只能拆分、修法要对照行业最优——可这两条判据
     原来只挂在**方案面**，快稿通道一路免检，于是「选什么修法」在小改里零对照也能过。
     小改加一条轻量硬判据：已拍板里必须写清「行业最优解」或「不选行业最优解 + 理由」。 */
  // 技术选型只从施工依据取，不能要求把它伪装成用户决定。未绑定的存量稿沿用原节。
  const decided = decidedSection(src,/^<!-- tenonrail-intent /m.test(src));
  const hasBest = /行业最优解/.test(decided);
  if (!hasBest) {
    fails.push('小改须在已拍板里写『行业最优解：…』或『不选行业最优解：<理由>』（不许不对照就动手）');
  } else if (/不选行业最优解/.test(decided)) {
    /* 2026-11-27 零学习成本：原判据 /不选行业最优解[：:]\s*\S{4,}/ 卡死了标点与空格
       （「不选行业最优解：明确 bug 修复」因"明确"仅2字符+空格被误判没理由）。
       改成语义判定：取"不选行业最优解"之后到行尾的任意文本，剥掉标点/空白/表格竖线，
       还剩≥2个字符就算给了理由——任何自然语言写法都过，但不许光秃秃一句没正文（防假绿）。 */
    const noPickLine = (decided.split(/\r?\n/).find(function (l) { return /不选行业最优解/.test(l); }) || '');
    const after = noPickLine.slice(noPickLine.indexOf('不选行业最优解') + '不选行业最优解'.length);
    const reasonBody = after.replace(/[\s：:。，、；;（）()【】\[\]|`*#>~-]/g, '');
    if (reasonBody.length < 2) {
      fails.push('小改写了「不选行业最优解」但没给理由');
    }
  }
  let landBad = '';
  let landSteps = 0;
  try {
    const km = require('./tenonrail-knife-machine.cjs');
    const land = km.parseLand(src, []);
    const machine = km.parseMachineSteps(src);
    landSteps = (land.steps || []).length + (machine.steps || []).length;
    if ((land.problems || []).length) landBad = land.problems[0];
  } catch (e) {
    landBad = '落刀正文拆不开';
  }
  if (landBad) fails.push('小改落刀正文认不出：' + String(landBad).slice(0, 80));
  else if (!landSteps && !/```diff/.test(src)) {
    fails.push('小改须有可拆的落刀正文，或精确实现里的 diff');
  }
  const suites = src.match(/regression\/local\/[\w.-]+\.cjs/g) || [];
  if (!suites.length) {
    fails.push('小改须点名一把 regression/local 套件');
  } else {
    const rel = suites[0];
    const abs = path.join(base, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) fails.push('小改套件不在盘上：' + rel);
    else {
      const runAbs = path.join(base, 'regression', 'run.cjs');
      let run = '';
      try { run = fs.readFileSync(runAbs, 'utf8'); } catch (e2) { run = ''; }
      if (run.indexOf(path.basename(rel)) < 0) fails.push('小改套件未挂 regression/run.cjs：' + rel);
    }
  }
  return fails;
}

/** 文首那行只认「条目 id＝`X`」与「条目 id: X」两形，取不到返回空串。 */
function laneId(md) {
  const m = headOf(md).match(/条目\s*id\s*[＝=:：]\s*`?([A-Za-z0-9._-]{2,64})`?/);
  return m ? m[1] : '';
}

function hasHead(md, name) {
  return new RegExp('^##[ \t]*' + name, 'm').test(toLf(md));
}

/** 模式口径只此一家：延迟 require 把依赖面收到最小，也避开顶层循环加载。 */
function modeOf(root) {
  return require('../tenonrail-workflow-audit.cjs').runMode(root);
}

/** 只取「## 已拍板」一节（到下一个 ## 或文末）；节缺返回空串。 */
function decidedSection(md,technical=false) {
  const title=technical ? /^## 施工依据（技术判断）$/ : /^##[ \t]*已拍板/;
  const lines = toLf(md).split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (title.test(lines[i])) { start = i; break; }
  }
  if (start < 0) return '';
  const body = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^##[ \t]*/.test(lines[i])) break;
    body.push(lines[i]);
  }
  return body.join('\n');
}

/** 机器核登记行：节内、行首、且 id 与文首 laneId 逐字相同。节缺／行缺／不一致三态各有自己的 why。 */
function registerProof(id, md) {
  if (!id) return { ok: false, why: '没有条目 id' };
  const sec = decidedSection(md);
  if (!sec) return { ok: false, why: '稿内没有「' + DECIDE_HEAD + '」节' };
  let found = '';
  sec.split('\n').forEach(function (l) {
    const m = l.match(REGISTER_LINE);
    if (m && !found) found = m[1];
  });
  if (!found) return { ok: false, why: '「' + DECIDE_HEAD + '」节内没有行首登记行（快稿登记：条目 id＝`X`）' };
  if (found !== id) {
    return { ok: false, why: '登记行 id＝' + found + ' 与文首条目 id＝' + id + ' 不一致' };
  }
  return { ok: true, where: DECIDE_HEAD, id: found };
}

/** 队列只读对账：不加锁、不写回；读不到／解析不动／条目不存在／没带词，一律 ok=false 并给 why。 */
function queueProof(id, root) {
  if (!id) return { ok: false, why: '没有条目 id' };
  const abs = path.join(root || ROOT, QUEUE_REL.replace(/\//g, path.sep));
  let j;
  try {
    j = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (e) {
    return { ok: false, why: '队列读不到或解析不动（' + QUEUE_REL + '）' };
  }
  const items = j && Array.isArray(j.items) ? j.items : [];
  const it = items.filter(function (x) { return String(x && x.id) === String(id); })[0];
  if (!it) return { ok: false, why: '队列没有条目 ' + id };
  const where = ['title', 'note'].filter(function (k) {
    return String(it[k] || '').indexOf(BLOCK_WORD) >= 0;
  });
  if (!where.length) return { ok: false, why: '条目 ' + id + ' 的 title/note 都没有「' + BLOCK_WORD + '」' };
  return { ok: true, where: where.join('/') };
}

/** 返回 {fast, id, fails, missing}：fails 只装本件自己的红，别 judgement 由调用方照跑。 */
function checkFastLane(md, root) {
  const src = toLf(md);
  if (!hasMark(src)) return { fast: false, fails: [], missing: [] };
  if (isSmallMark(src)) {
    const missingSmall = [];
    FAST_MIN_HEADS.forEach(function (l) {
      l.heads.forEach(function (h) {
        if (!hasHead(src, h)) missingSmall.push(l.lane + '→' + h);
      });
    });
    return {
      fast: missingSmall.length === 0,
      id: '',
      small: true,
      fails: missingSmall.length ? [
        '快稿四档下限缺节：' + missingSmall.join('、') + '（快稿：小改不查队列；六节齐之后只再核清单、diff 或落刀正文、一把已挂上的套件）',
      ] : [],
      missing: missingSmall,
    };
  }
  const id = laneId(src);
  if (!id) {
    return {
      fast: false,
      missing: [],
      fails: ['文首写了「' + FAST_MARK + '」但没有「条目 id＝`<队列 id>`」那一行：快稿标记无处对账，本稿按全套判（规范 §4.2-721）'],
    };
  }
  /* 判据本体照跑、读数照打：queueProof 每稿都执行，返回值恒挂 proof，不因模式被吞。 */
  const p = queueProof(id, root);
  const mode = modeOf(root);
  /* A0 边界①：落回 managed／declared=false／模式值不认识 ⇒ 一律队列对账严判。 */
  const exempt = mode.declared === true && MODE_QUEUE_EXEMPT[mode.mode] === true;
  /* 只改「判为红」这一层：p.ok 时本就没有红 ⇒ 原样绿、存量稿一字不动（不许加红）。
     p.ok=false 且改判态才核登记行；非改判态那条红逐字原样回来。 */
  const reg = (exempt && !p.ok) ? registerProof(id, src)
    : { ok: false, why: '未启用（队列对账已命中或模式 ' + mode.mode + ' 走严判）' };
  const accepted = (exempt && !p.ok) ? reg : p;
  if (!accepted.ok) {
    const why = exempt
      ? '队列对账不适用（' + mode.mode + '；队列读数：'
        + (p.ok ? '命中 ' + p.where : p.why) + '），但稿内登记行不成立：' + reg.why
      : '快稿标记未成立：' + p.why;
    return {
      fast: false, missing: [], id: id, proof: p,
      modeProof: mode, exempt: exempt, register: reg,
      fails: [why + ' ⇒ 节数下限不降，本稿按全套判（规范 §4.2-721）'],
    };
  }
  const missing = [];
  FAST_MIN_HEADS.forEach(function (l) {
    l.heads.forEach(function (h) {
      if (!hasHead(src, h)) missing.push(l.lane + '→' + h);
    });
  });
  const fails = missing.length ? [
    '快稿四档下限缺节：' + missing.join('、')
      + '（缺任意一节即红；条目 ' + id + ' 对账命中「' + BLOCK_WORD + '」＝' + accepted.where
      + '，本件只降节数下限，双门／`plan-apply --check`／预演红清单／§4.2-712 三审三核／五件套一项不减）',
  ] : [];
  return {
    fast: true, id: id, proof: p, modeProof: mode, exempt: exempt, register: reg,
    fails: fails, missing: missing,
  };
}

module.exports = {
  FAST_MARK: FAST_MARK,
  FAST_MARK_SMALL: FAST_MARK_SMALL,
  isSmallMark: isSmallMark,
  checkSmallSubstance: checkSmallSubstance,
  BLOCK_WORD: BLOCK_WORD,
  QUEUE_REL: QUEUE_REL,
  FAST_MIN_HEADS: FAST_MIN_HEADS,
  hasMark: hasMark,
  laneId: laneId,
  hasHead: hasHead,
  queueProof: queueProof,
  MODE_QUEUE_EXEMPT: MODE_QUEUE_EXEMPT,
  DECIDE_HEAD: DECIDE_HEAD,
  decidedSection: decidedSection,
  registerProof: registerProof,
  checkFastLane: checkFastLane,
};
