'use strict';
/**
 * tenonrail-step-ir.cjs — 写稿机 / 落刀机 共享的「产品改动步」单一中间表示（Step IR）
 *
 * 2026-12-06 主人令（架构重构）：同一个「改动步」此前被拆成 5 种互不相通的表示
 *   （落刀机 step.op、填槽机 hit.missing、rootcause newFileMap、analyze newFileSources、
 *   拍板文本里的「新建」关键字），各渲染器各自判 missing，同一洞补 N 遍。
 *   本件把「步」收拢成唯一 IR：以落刀机 parseLand 已有的 step 为准（10 个 op 全集），
 *   往上归一派生字段（isNew / needle / className），不再新增第二套模型。
 *
 * 边界：
 *   - 字段是落刀机 step 的**超集**：保留 oldText/newText/body/name/anchor/count/from 等原字段，
 *     只追加派生字段与 claim/mark，落刀机原样可消费，不破存量稿回放。
 *   - 「missing」布尔被 op === 'write-new' 取代：新建件是与 replace 平级的一等 op。
 */

const path = require('node:path');

/** op 全集（与 tenonrail-knife-machine.cjs parseLand 的 step 一一对应） */
const OPS = [
  'write-new',       // 全文 `file`（新建件）
  'replace',         // 原文 → 换成
  'replace-fn',      // 整段换成（函数级）
  'replace-head',    // 文件头替换
  'delete-until',    // 删到
  'insert-before',   // 之前插入
  'insert-before-fn',// 函数前插入
  'insert-after',    // 下一行加上
  'suite-swap',      // 套件换成 / pass 换成
  'exact-diff',      // 精确实现 diff
];

function isNew(step) {
  return !!step && step.op === 'write-new';
}

/** 新建件的类名（去扩展名、取 basename）——套件断言 readFileSync 后 includes(class) 用 */
function classNameOf(file) {
  if (!file) return '';
  const base = String(file).split('/').pop();
  return base.replace(/\.(?:js|java|php|css|cjs|mjs|ts|tsx|jsx|html)$/i, '');
}

/** 必改字面（活路/逻辑链/套件共用的 needle）；不覆盖调用方已给的 needle */
function needleOf(step) {
  if (!step) return '';
  if (step.op === 'write-new') return '新建 ' + step.file;
  return step.oldText || step.name || step.anchor || step.file || '';
}

/** 归一：补派生字段（幂等，已算过的不重算） */
function normalize(step) {
  if (!step) return null;
  const s = Object.assign({}, step);
  if (s.isNew === undefined) s.isNew = step.op === 'write-new';
  if (!s.needle) s.needle = needleOf(step);
  if (!s.className) s.className = step.op === 'write-new' ? classNameOf(step.file) : '';
  return s;
}

function normalizeAll(steps) {
  return (steps || []).map(normalize).filter(Boolean);
}

/** 校验单个 step；返回 null=合法，否则返回错误字符串 */
function validate(step) {
  if (!step) return '缺 step';
  if (typeof step.op !== 'string' || OPS.indexOf(step.op) < 0) {
    return '未知 op：' + (step && step.op);
  }
  if (!step.file) return '缺 file';
  return null;
}

function validateAll(steps) {
  const fails = [];
  (steps || []).forEach(function (s, i) {
    const why = validate(s);
    if (why) fails.push('第 ' + (i + 1) + ' 步：' + why);
  });
  return fails;
}

/** 集中注册表：op → 渲染/执行片段（动作 act、禁止错 forbid）。
 *  22 节渲染器从 Step[] + profileOf(step) 取片段，新刀型 = 在 OP_PROFILE 加一项 + 落刀机加 execute 分支，
 *  不再各自 if(step.isNew) 特判。其余 op 走 OP_DEFAULT（replace 系）。 */
const OP_PROFILE = {
  'write-new': {
    act: function (s) { return '新建 ' + s.file; },
    forbid: function () { return '不建到别的包'; },
  },
  'replace': {
    act: function (s) { return s.needle || s.file; },
    forbid: function (s) { return '不把 ' + (s.needle || s.file) + ' 留给邻居'; },
  },
  'replace-fn': {
    act: function (s) { return s.needle || s.name || s.file; },
    forbid: function (s) { return '不把 ' + (s.needle || s.name || s.file) + ' 留给邻居'; },
  },
  'replace-head': {
    act: function (s) { return s.needle || s.file; },
    forbid: function (s) { return '不把 ' + (s.needle || s.file) + ' 留给邻居'; },
  },
  'delete-until': {
    act: function (s) { return '删到 ' + (s.needle || s.start || s.file); },
    forbid: function () { return '不删多了'; },
  },
  'insert-before': {
    act: function (s) { return '在 ' + (s.anchor || s.file) + ' 前插入'; },
    forbid: function () { return '不插错位'; },
  },
  'insert-before-fn': {
    act: function (s) { return '在 function ' + (s.name || s.file) + ' 前插入'; },
    forbid: function () { return '不插错位'; },
  },
  'insert-after': {
    act: function (s) { return '在 ' + (s.anchor || s.file) + ' 后插入'; },
    forbid: function () { return '不插错位'; },
  },
  'suite-swap': {
    act: function (s) { return '换套件 ' + s.file; },
    forbid: function () { return '不换错套件'; },
  },
  'exact-diff': {
    act: function (s) { return s.needle || s.file; },
    forbid: function (s) { return '不把 ' + (s.needle || s.file) + ' 留给邻居'; },
  },
};
const OP_DEFAULT = {
  act: function (s) { return s.needle || s.file; },
  forbid: function (s) { return '不把 ' + (s.needle || s.file) + ' 留给邻居'; },
};
function profileOf(step) {
  return (step && OP_PROFILE[step.op]) || OP_DEFAULT;
}

/** 从稿里的「## 步骤」节读回 Step[]（CLI 路径也读 IR，不再重解析落刀正文） */
function readSteps(src) {
  const m = String(src || '').match(/## 步骤[^\n]*\n+```json\n([\s\S]*?)\n```/);
  if (!m) return [];
  try { return JSON.parse(m[1]); } catch (e) { return []; }
}

/** 产「## 步骤」节文本（写稿时持久化 Step[]） */
/** 建议 op 的标记行（放在 JSON 围栏之外，readSteps 不受影响）。 */
const PROPOSED_MARK = '<!-- 建议 op（由 ask 派生）：逐条核对后再落刀；确认即视为同意。 -->';

function stepsSection(steps, opts) {
  const proposed = !!(opts && opts.proposed);
  /* 提醒行放在围栏**之后**：放前面会让 readSteps 解析不出步骤（实测 1→0 条，会毁链）。 */
  return '\n## 步骤 <!-- tenonrail:ir -->\n\n```json\n' + JSON.stringify(steps || []) + '\n```\n'
    + (proposed ? '\n' + PROPOSED_MARK + '\n' : '');
}

/** 自证（被 selfcheck 引用） */
function selfCheck() {
  const t = function (name, ok) { if (!ok) throw new Error('selfCheck 红：' + name); };
  t('op 全集 10 个', OPS.length === 10);
  t('建议标记：proposed 时写出、不传时不写',
    stepsSection([]).indexOf(PROPOSED_MARK) < 0 && stepsSection([], { proposed: true }).indexOf(PROPOSED_MARK) >= 0);
  t('isNew 只认 write-new', isNew({ op: 'write-new' }) === true && isNew({ op: 'replace' }) === false);
  t('classNameOf 去扩展名', classNameOf('mobile/android/app/src/store/java/com/your-project/app/SdyWxPayPlugin.java') === 'SdyWxPayPlugin');
  const n = normalize({ op: 'write-new', file: 'a/b/C.java' });
  t('normalize 补 isNew/needle/className',
    n.isNew === true && n.needle === '新建 a/b/C.java' && n.className === 'C');
  t('validate 拒未知 op', validate({ op: 'nope', file: 'a' }) !== null);
  t('validate 收合法 step', validate({ op: 'replace', file: 'a' }) === null);
  t('profileOf 注册表：write-new 有专属片段、其余走默认',
    profileOf({ op: 'write-new', file: 'a/b/C.java' }).act({ file: 'a/b/C.java' }) === '新建 a/b/C.java'
    && profileOf({ op: 'replace', file: 'x.js', needle: 'oldFn' }).act({ file: 'x.js', needle: 'oldFn' }) === 'oldFn');
  t('OP_PROFILE 覆盖全 10 op', OPS.every(function (op) { return !!OP_PROFILE[op]; }));
  return { ok: true };
}

module.exports = {
  OPS: OPS,
  isNew: isNew,
  classNameOf: classNameOf,
  needleOf: needleOf,
  normalize: normalize,
  normalizeAll: normalizeAll,
  OP_PROFILE: OP_PROFILE,
  profileOf: profileOf,
  readSteps: readSteps,
  stepsSection: stepsSection,
  validate: validate,
  validateAll: validateAll,
  selfCheck: selfCheck,
};

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
