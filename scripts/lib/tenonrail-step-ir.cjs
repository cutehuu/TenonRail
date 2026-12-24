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

// 普通稿按可执行步骤原序给出先决条件、保护项和恢复点。不能据此签发落刀。
const ORDER_MARK='<!-- sdy:order-v1 -->';
const blockId=text=>require('node:crypto').createHash('sha256').update(text).digest('hex').slice(0,12);
function orderedBlocks(steps) {
  if(!Array.isArray(steps)||!steps.length)return;
  const blocks=[];
  for(const s of steps){
    if(!s?.file || /[\r\n\x60]/.test(s.file))return;
    if(s.op==='write-new' && s.body?.trim()){
      blocks.push({file:s.file,before:null,after:s.body.endsWith('\n')?s.body:s.body+'\n'});
    }else if(s.op==='replace' && (s.count??1)===1 && s.oldText?.trim() &&
        (s.newText?.trim() || (s.delete===true && s.newText==='')) && s.oldText!==s.newText){
      blocks.push({file:s.file,before:s.oldText,after:s.newText});
    }else return;
  }
  return blocks;
}

function operation(block) {
  const {before,after}=block;
  if(before===null)return '确认路径不存在再新建，复核新件入口，禁止覆盖已有文件';
  if(!after)return '先查引用，有剩余调用则保留。删除后复查引用，不删相邻声明';
  const alias=/^export \{ ([\w$]+) as ([\w$]+) \};\n/.exec(after);
  if(alias && before.startsWith('export ')){
    const [,from,to]=alias;
    if(after===alias[0]+before)
      return '先保留 '+from+' 并增加别名 '+to+'，核对两个导出指向同一实现，不迁移调用方。旧名无法导入则不通过';
    if(after===alias[0]+before.slice(7))
      return '先确认没有调用方依赖 '+from+'，再对外改名为 '+to+'，保留局部绑定，复查所有导入。仍有旧名调用则停止移除';
  }
  return '只替换本块，保留块外内容，复查新值和受影响的调用';
}

function renderOrder(blocks) {
  const lines=['**施工顺序**　先核对原话要求和改前行为，保留失败样例。原文不唯一、依赖未就绪或保护项不明时停止。'];
  blocks.forEach((b,i)=>{
    const original=b.before===null?'原路径不存在':'原文块 '+blockId(b.before);
    const target=b.after?'目标块 '+blockId(b.after):'目标为空';
    lines.push((i+1)+'. \x60'+b.file+'\x60　'+operation(b)+'。恢复点为正文第 '+(i+1)+' 项（'+original+'，'+target+'）。');
  });
  lines.push('逐项核对正文与实物，复跑改前失败样例和保护用例。不通过时停止后续步骤，按逆序仅撤回已执行项。先核对本次完整改后内容及位置，存在后续修改则不覆盖。');
  if(blocks.some(b=>b.before===null))lines.push('新建件只撤销本次创建且内容未变的文件。');
  return lines.join('\n');
}

// 原顺序来自写稿时的步骤，另一边由落刀解析器独立还原。摘要只供人定位，核对使用完整文本。
function orderRef(md) {
  if(!md.includes(ORDER_MARK))return '';
  const blocks=orderedBlocks(readSteps(md));
  if(!blocks)throw Error('施工步骤无法还原');
  const hash=require('node:crypto').createHash('sha256').update(JSON.stringify(blocks)).digest('hex');
  return '<!-- sdy:bound-order '+hash+' -->';
}

function verifyOrder(md,actual) {
  const refs=md.match(/^<!-- sdy:bound-order [^\n]*$/gm) || [];
  if(!md.includes(ORDER_MARK) && !refs.length && !/^\*\*施工顺序\*\*　先核对原话要求/m.test(md))return;
  if((refs.length || /^<!-- tenonrail-intent /m.test(md)) && (refs.length!==1 || refs[0]!==orderRef(md)))
    throw Error('施工步骤与受理时绑定的原改法不一致');
  const headers=md.match(/^## 步骤[^\n]*$/gm);
  const blocks=orderedBlocks(readSteps(md));
  if(headers?.length!==1 || !headers[0].endsWith(ORDER_MARK) || !blocks || blocks.length!==actual.length)
    throw Error('施工步骤缺失、重复或数量与正文不同');
  const section=md.slice(md.indexOf(headers[0])).split(/\n## /)[0];
  const tail=section.match(/^## 步骤[^\n]*\n+```json\n[\s\S]*?\n```\n([\s\S]*)$/);
  if(!tail || tail[1].trim()!==PROPOSED_MARK+'\n\n'+renderOrder(blocks))
    throw Error('施工顺序、保护项或恢复点与步骤不符');
  blocks.forEach((b,i)=>{
    const a=actual[i];
    if(b.file!==a.file || b.before!==a.before || b.after!==a.after)
      throw Error('施工步骤与实际正文顺序或内容不符，第 '+(i+1)+' 项');
  });
}

// 旧稿保留原取材方式。已绑定的步骤只从稿内还原，调用方另交步骤时须先与原件一致。
function stepsForFill(source,supplied,fromSeed=false) {
  const md=source.replace(/\r\n/g,'\n');
  const persisted=readSteps(md);
  const passed=Array.isArray(supplied)&&supplied.length;
  if(fromSeed && passed && !md.includes('## 步骤 <!-- sdy:ir -->'))
    throw Error('填槽交接失败：新稿缺少分析生成的步骤');
  if(fromSeed && orderedBlocks(supplied) && !md.includes(ORDER_MARK))
    throw Error('填槽交接失败：新稿缺少施工顺序');
  if(!md.includes(ORDER_MARK) && !/^<!-- sdy:bound-order |^\*\*施工顺序\*\*　先核对原话要求/m.test(md))
    return passed?supplied:persisted;
  try {
    const steps=passed?supplied:persisted;
    verifyOrder(md,orderedBlocks(steps)||[]);
    if(passed && !require('node:util').isDeepStrictEqual(normalizeAll(persisted),normalizeAll(JSON.parse(JSON.stringify(steps)))))
      throw Error('步骤附带的取锚或保护条件变化');
    return normalizeAll(persisted);
  } catch(error) {throw Error('填槽交接失败：'+error.message);}
}

function stepsSection(steps, opts) {
  const proposed = !!(opts && opts.proposed);
  /* 提醒行放在围栏**之后**：放前面会让 readSteps 解析不出步骤（实测 1→0 条，会毁链）。 */
  const blocks=proposed && orderedBlocks(steps);
  return '\n## 步骤 <!-- sdy:ir -->'+(blocks?' '+ORDER_MARK:'')+'\n\n```json\n' + JSON.stringify(steps || []) + '\n```\n'
    + (proposed ? '\n' + PROPOSED_MARK + '\n' : '')
    + (blocks ? '\n'+renderOrder(blocks)+'\n' : '');
}

/** 自证（被 selfcheck 引用） */
function selfCheck() {
  const t = function (name, ok) { if (!ok) throw new Error('selfCheck 红：' + name); };
  t('op 全集 10 个', OPS.length === 10);
  t('建议标记：proposed 时写出、不传时不写',
    stepsSection([]).indexOf(PROPOSED_MARK) < 0 && stepsSection([], { proposed: true }).indexOf(PROPOSED_MARK) >= 0);
  t('isNew 只认 write-new', isNew({ op: 'write-new' }) === true && isNew({ op: 'replace' }) === false);
  t('classNameOf 去扩展名', classNameOf('mobile/android/app/src/store/java/com/tenonrail/app/SdyWxPayPlugin.java') === 'SdyWxPayPlugin');
  const n = normalize({ op: 'write-new', file: 'a/b/C.java' });
  t('normalize 补 isNew/needle/className',
    n.isNew === true && n.needle === '新建 a/b/C.java' && n.className === 'C');
  t('validate 拒未知 op', validate({ op: 'nope', file: 'a' }) !== null);
  t('validate 收合法 step', validate({ op: 'replace', file: 'a' }) === null);
  t('profileOf 注册表：write-new 有专属片段、其余走默认',
    profileOf({ op: 'write-new', file: 'a/b/C.java' }).act({ file: 'a/b/C.java' }) === '新建 a/b/C.java'
    && profileOf({ op: 'replace', file: 'x.js', needle: 'oldFn' }).act({ file: 'x.js', needle: 'oldFn' }) === 'oldFn');
  t('OP_PROFILE 覆盖全 10 op', OPS.every(function (op) { return !!OP_PROFILE[op]; }));
  const pair=[{op:'replace',file:'content/ports.js',oldText:'export function f() {',
    newText:'export { f as g };\nexport function f() {'},
    {op:'replace',file:'content/use.js',oldText:'f();',newText:'g();'}];
  const order=stepsSection(pair,{proposed:true}),actual=orderedBlocks(pair);
  verifyOrder(order,actual);
  const rejects=(md,a=actual)=>{try{verifyOrder(md,a);return false;}catch{return true;}};
  t('保留兼容口在前，复核调用方在后',order.includes('增加别名 g') && order.indexOf('1. ')<order.indexOf('2. '));
  t('乱序、漏步和同数换块均拒绝',rejects(order,actual.slice().reverse()) &&
    rejects(order,actual.slice(1)) && rejects(order,[actual[0],{...actual[1],after:'h();'}]));
  t('恢复点不随意改写',rejects(order.replace('恢复点','跳过')));
  const extra=[{op:'write-new',file:'content/new.js',body:'run();'},
    {op:'replace',file:'content/old.js',oldText:'call();',newText:'',delete:true}];
  const ref=orderRef(order);
  t('保留绑定时不能整节丢失或同数替换',rejects(ref+'\n') &&
    rejects(ref+'\n'+stepsSection(pair.slice().reverse(),{proposed:true}),actual.slice().reverse()));
  let missing=false;try{stepsForFill('',pair,true);}catch(e){missing=/填槽交接/.test(e.message);}
  t('首稿缺整节不能退到空步骤',missing);
  const bound=ref+'\n'+order;
  t('填槽回读与显式交接一致',stepsForFill(bound)[1].file===pair[1].file &&
    stepsForFill(bound.replace(/\n/g,'\r\n'),normalizeAll(pair)).length===2);
  for(const changed of [pair.slice(1),pair.slice().reverse(),[pair[0],{...pair[1],needle:'other'}]]){
    let stopped=false;try{stepsForFill(bound,changed);}catch(e){stopped=/填槽交接/.test(e.message);}
    t('错序、漏步或取锚变化不能进入填槽',stopped);
  }
  const edit=stepsSection(extra,{proposed:true});
  verifyOrder(edit,orderedBlocks(extra));
  t('新建与删除各有前置条件',edit.includes('原路径不存在') && edit.includes('有剩余调用则保留'));
  t('旧稿和未决步骤不冒充完整方案',!stepsSection(pair).includes(ORDER_MARK) &&
    !stepsSection([{op:'replace',file:'content/a.js',oldText:'a',newText:''}],{proposed:true}).includes(ORDER_MARK));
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
  orderRef,verifyOrder,stepsForFill,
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
