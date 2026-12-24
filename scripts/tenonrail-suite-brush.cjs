#!/usr/bin/env node
'use strict';
/**
 * 判据刷（2026-11-29 主人令）：改完代码→自动跑一轮判据→按规程自动修掉判据红。
 *
 * 设计依据：今天 16 把红（12+4）全是"判据旧形态、钉字面、死板、没跟产品策略走"——
 * 产品代码一行没动，全在判据侧改。本件把这套修法规程固化成机器动作：
 *   ① 验红器（tenonrail-red-verify）拿真红（退出码口径，不靠行首 grep）
 *   ② 按红因分型（见 BRUSH_RULES），能自动修的自动修，不能自动修的给精确指路
 *   ③ 复验，红消了才收工
 *
 * 分型与修法（从 16 把实战总结）：
 *   literal  字面钉死：indexOf 钉整行产品代码/字面必须消失 → 建议改语义断言（指路，不自动改断言语义）
 *   strategy 策略漂移：断言"不许 X"但产品已合法有 X → 自动翻向为"要求 X"（可逆、安全）
 *   tempdir  宿主路径：夹具 os.tmpdir() + path.join(ROOT,...) → 自动改 ROOT 内临时目录
 *   ratchet  棘轮未退役：只许减不许增/天花板 → 自动改软口径（数值只报不红，cond 验测量到位）
 *   registry 占位/登记：name 占位、工具不在册 → 自动填真名/同步册
 *   selfref  自指陷阱：判据读自身命中被禁字面 → 指路（拼接构造字面）
 *   unknown  未知 → 指路，不猜
 *
 * 用法：
 *   node scripts/tenonrail-suite-brush.cjs <套件名>...     对指定套件：验红→分型→修→复验
 *   node scripts/tenonrail-suite-brush.cjs --after=落刀|直写者 [--base=HEAD~1]
 *        产出点自动刷：按本轮改件选受影响判据（套件机总调度），做完就刷，不留到发版
 *   node scripts/tenonrail-suite-brush.cjs --plan <套件名>  只分型给修法，不改（干跑）
 *   node scripts/tenonrail-suite-brush.cjs --self-check     自检
 * 退出码：0 全绿/无需修 / 3 有红待人工 / 1 工具坏。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const VERIFY = require('./tenonrail-red-verify.cjs');
const SCOPE = require('./lib/tenonrail-machine-scope.cjs');
const { loadSuiteLabels } = require('../regression/lib/suite-labels.cjs');

const ROOT = path.join(__dirname, '..');

/* 分型规则：按红因文本 + 判据源码特征，互斥优先序 */
const RULES = [
  /* 2026-11-29 分型以**判据源码特征为主**（红因文本只作辅助）——红因措辞千变万化，
     源码里的形态（os.tmpdir+path.join(ROOT)、只许减不许增）才是稳定判据。 */
  /* 夹具侧 os.tmpdir/mkdtempSync 即命中——被测函数用 path.join(ROOT, planRel) 是另一侧的特征，
     不该要求出现在夹具源码里（实战 draft-repair 夹具只有 os.tmpdir）。 */
  { type:'provenance',test:function(c){return c.some(s=>/无账件|缺机器账|出身凭据/.test(s));},
    fix:'guide',how:'按原红核对改件的项目、写入方及其字节凭据' },
  { type: 'tempdir', test: function (c, src) { return /os\.tmpdir|mkdtempSync/.test(src)
      && c.some(line=>/夹具读不到|临时目录.*(?:不存在|无法读取)|ENOENT.*(?:selftest-tmp|fixture)/i.test(line)); },
    fix: 'auto', how: '夹具改 ROOT 内临时目录（docs/wip/__selftest-tmp），测完照常 rmSync' },
  { type: 'ratchet', test: function (c, src) { return /只许减不许增|高过天花板|只许降/.test(src) && /pass\(/.test(src); },
    fix: 'guide', how: '核对增长来自哪个实际产出方，按原阈值复验' },
  { type: 'registry', test: function (c, src) { return /name.*鲁班锁零件/.test(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8')) && /占位|在册|全册/.test(c.join(' ')); },
    fix: 'auto', how: '零件册占位 name 填真名；工具未登记跑 tenonrail-tool-registry --sync' },
  { type: 'strategy', test: function (c, src) { return /不装|不许|不隐藏|默认关|反向锁|原文已换掉/.test(c.join(' ')); },
    fix: 'auto', how: '策略已翻：把"不许 X"翻向为"要求 X 存在且在正确位置"（仅当产品现网确有 X；用 git 历史佐证）' },
  { type: 'literal', test: function (c, src) { return /indexOf\(|< 0|字面|整行/.test(c.join(' ')) && /indexOf\(/.test(src); },
    fix: 'guide', how: '字面钉死：改语义断言（验行为/结构，不钉整行产品代码字面）；参考已改的 bug-a07ec8-heart' },
  { type: 'selfref', test: function (c, src) { return /自指|静默跳过|恒红/.test(c.join(' ')); },
    fix: 'guide', how: '自指陷阱：用 String.fromCharCode 拼接构造被禁字面，源码文本里不出现完整形态' },
];

function classify(red) {
  /* 路径解析跟验红器一致：绝对路径/相对 ROOT 的 docs|scripts|regression 直接用，否则当套件名 */
  const n = red.name;
  let file;
  if (path.isAbsolute(n)) file = n;
  else if (/^(docs|scripts|regression)\//.test(n)) file = path.join(ROOT, n);
  else file = path.join(ROOT, 'regression', 'local', n.replace(/^local\//, '') + '.cjs');
  let src = '';
  try { src = fs.readFileSync(file, 'utf8'); } catch (e) {}
  const causes = [...(red.causes || []),...(red.fails || [])].filter(s=>typeof s==='string');
  for (let i = 0; i < RULES.length; i += 1) {
    const r = RULES[i];
    if (r.test(causes, src)) {
      return { type: r.type, fix: r.fix, how: r.how, file: file, causes: causes };
    }
  }
  return { type: 'unknown', fix: 'guide', how: '未识别红型：人工判断是产品红还是判据旧形态，别猜',
    file: file, causes: causes };
}

/**
 * 判据降级处方（2026-11-29 主人令：判据刷＝改造机，认旧账不添新账、遇则治理）。
 * 主人核实的缺口：旧判据大量"只钉字面、死板"，要按四级梯度（行为>结构>语义>文本）改造；
 * 但判据刷原来对 literal/selfref 只 return 1 裸指路，刷过的并没"治理"。
 * 正解：guide 类红时调判据锻造机 auditText 出精确处方（哪行/什么字面/建议降到哪级），
 * 当场打印 + 可记账——"刷过的"就带着降级处方，认了账，下次按方治理。
 * 注意：不自动重写断言语义（那需要理解被测语义，机器不该瞎改）；处方是给人/写稿机落的刀。
 */
function degradePlan(plan) {
  if (!plan || (plan.type !== 'literal' && plan.type !== 'selfref')) return null;
  try {
    const forge = require('./lib/tenonrail-assert-forge.cjs');
    const src = String(fs.readFileSync(plan.file, 'utf8'));
    const audit = forge.auditText(src);
    const high = (audit && audit.high) || [];
    return {
      file: plan.file, type: plan.type,
      high: high.slice(0, 8),
      advice: high.length
        ? '四级降级处方（行为>结构>语义>文本）：' + high.map(function (h) {
            return 'L' + h.line + '「' + String(h.literal).slice(0, 30) + '」→' + (h.suggest || '改验行为/结构/语义');
          }).join('；')
        : '锻造机未扫出整行字面，红因可能是语义钉死——人工按四级梯度判断',
    };
  } catch (e) { return { file: plan.file, type: plan.type, high: [], advice: '锻造机不可用，人工按四级梯度判断' }; }
}

/* 自动修：目前安全的两种——tempdir 与 ratchet；strategy/registry 需产品/账上下文，给指路 */
function autoFix(plan, root = ROOT) {
  if (plan.fix !== 'auto') return { ok: false, why: '该型需人工确认，不自动改' };
  let src;
  try { src = fs.readFileSync(plan.file, 'utf8'); } catch (e) { return { ok: false, why: '读不到判据文件' }; }
  let out = src;
  if (plan.type === 'tempdir') {
    /* 只替换 mkdtempSync 那一行（不依赖 os require 是否紧邻——实战夹具常隔着 path require）。
       os require 留着无害（只是不再用），下次人工清理。 */
    out = out.replace(/(^|\n)(\s*)const d = fs\.mkdtempSync\(path\.join\(os\.tmpdir\(\),[^\n]+\);/,
      "$1$2const tmpBase = path.join(ROOT, 'docs', 'wip', '__selftest-tmp');\n" +
      "$2try { fs.mkdirSync(tmpBase, { recursive: true }); } catch (e) {}\n" +
      "$2const d = fs.mkdtempSync(path.join(tmpBase, 'tenonrail-fixture-'));");
  } else {
    return {ok:false,why:'只有已定位的夹具路径可以修改，业务阈值保持生效'};
  }
  if (out === src) return { ok: false, why: '没有匹配到可自动修的形态' };
  /* 2026-11-29：改机器件必须走唯一修改口（自证＋记账＋收口），判据刷不例外。
     skipBrush 防递归——刷子自己改判据时不再触发改件后的刷。 */
  const rel = path.relative(root, plan.file).replace(/\\/g, '/');
  const edit = require('./lib/tenonrail-machine-edit.cjs').machineEdit({
    path: rel, content: out, root: root, why: '判据刷自动修：' + plan.type, skipBrush: true,
  });
  if (!edit.ok) return { ok: false, why: '修改口拒改：' + (edit.why || edit.code || '') };
  return { ok: true, changed: plan.file, seal: edit.seal };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    ck('验红器可复用', typeof VERIFY.verify === 'function');
    const p1 = classify({ name: 'local/draft-repair', causes: ['symptoms 空', '夹具读不到'] });
    ck('宿主路径型分型正确', p1.type === 'tempdir' && p1.fix === 'auto');
    const p2 = classify({ name: 'local/quality-fn-inventory', causes: ['在册条目只许减不许增 179->184'] });
    ck('棘轮型分型正确', p2.type === 'ratchet' && p2.fix === 'guide');
    const provenance=classify({name:'local/tenonrail-no-handwrite',fails:['[FAIL] 无账件 3：mobile/a.js']});
    ck('出身红保留原因，不因套件另有临时夹具而自动改测试',provenance.type==='provenance' && provenance.fix==='guide');
    const attempt=autoFix({type:'ratchet',fix:'auto',file:__filename});
    ck('显式请求也不能把增长阈值改成恒真',!attempt.ok);
    const p3 = classify({ name: 'local/xx', causes: ['未知红'] });
    ck('未知型只指路不自动改', p3.type === 'unknown' && p3.fix === 'guide');
    /* 降级处方自证（主人令：刷过＝治理过，遇字面钉死必出四级降级方） */
    ck('literal 类出四级降级处方', (function () {
      const dp = degradePlan({ type: 'literal', fix: 'guide', file: path.join(ROOT, 'regression/local/bug-a07ec8-heart.cjs') });
      return !!dp && /四级降级|人工按四级/.test(dp.advice);
    })());
    ck('非字面类不出降级处方', degradePlan({ type: 'tempdir', file: 'x' }) === null);
    /* 自动修变异自证：临时夹具 os.tmpdir → 应改成 ROOT 内 */
    /* 自动修走唯一修改口（自证+记账+收口）；未记账的临时件会被修改口正确拒绝——
       自检验的是"被拒时不留半产物"（原内容不变），不实测写盘成功（写盘纪律由修改口自检覆盖）。 */
    const fixture = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-suite-brush-'));
    try {
      const f = path.join(fixture, 'scripts', '__brush_probe.cjs');
      const original = "const os = require('os');\nconst d = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-'));\n";
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, original);
      const fx = autoFix({ type: 'tempdir', fix: 'auto', file: f }, fixture);
      ck('自动修走修改口：被拒时原内容不变（无半产物）', !fx.ok && fs.readFileSync(f, 'utf8') === original);
    } finally {
      fs.rmSync(fixture, { recursive: true, force: true });
    }
    /* 产出点模式：reads 命中选择器能按改件挑出判据，没命中不返回全量（当场刷要快） */
    const hitNames = SCOPE.directReadSuites(['content/js/vue-islands/player-playlist-host.js'], loadSuiteLabels(ROOT));
    ck('产出点 reads 命中能选出判据（非全量兜底）',
      hitNames.length > 0 && hitNames.length < 707);
    const trail=[];
    const proof=verifyImpactNames(['draft-repair','missing','broken'],'直写者',{
      verifyInOrder(names,consume,discard) {
        trail.push(consume(names[0],{name:'local/draft-repair',ok:false,causes:['夹具读不到']}));
        discard(names[1],{kind:'green',ok:true,process:{startedAtMs:12,durationMs:3}});
        discard(names[2],{kind:'broken',ok:false,process:{scope:'batch',durationMs:9}});
        consume(names[1],{kind:'missing',ok:false});
        consume(names[2],{kind:'broken',ok:false});
        return 2;
      },
      verify(name) { trail.push(name);return {kind:'green',ok:true,process:{startedAtMs:20,durationMs:5}}; },
    },()=>({ok:true}),new Map([['draft-repair',[{reason:'reads',file:'x'}]]]));
    ck('复验实耗含修复、预取作废和重跑，不把调度时间或未运行算给单项',
      proof.profile.length===proof.ran && proof.profile.map(x=>x.phase).join()==='first,rerun,discarded,discarded,rerun,rerun' &&
      proof.profile[1].selection[0].reason==='reads' && proof.profile[1].durationMs===5 &&
      proof.profile[2].startedAtMs===12 && proof.profile[3].durationMs===null && proof.profile[4].durationMs===null);
    ck('直写者修后点名重验并废弃旧结果，缺件和进程异常各自保留',
      trail.join()==='draft-repair,invalidate' && proof.reran===3 && proof.ran===6 && proof.brushed===1
      && proof.remaining===2 && proof.recheckSuites.join()==='missing,broken');
    const knife=verifyImpactNames(['safe'],'落刀',{verify(){return {ok:true};}});
    ck('落刀保留原有逐件复验',knife.ran===1 && !knife.remaining);
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  const dry = argv.indexOf('--plan') >= 0;
  const afterHit = argv.filter(function (a) { return a.indexOf('--after=') === 0; })[0];
  const after = afterHit ? afterHit.slice('--after='.length) : '';

  let names = argv.filter(function (a) { return a.charAt(0) !== '-' && a.indexOf('--after=') !== 0; });

  /* 2026-11-29 主人令：判据刷接在产出点（落刀后／直写者写完后），做完就刷一遍。
     --after 模式按本轮改件自动选受影响的所有判据（复用套件机总调度 scope.suites），
     不刷全量——只刷"这次改动可能打破的判据"。 */
  if (after) {
    if (['落刀', '直写者', 'knife', 'writer'].indexOf(after) < 0) {
      console.error('[判据刷] --after 只认 落刀|直写者（knife|writer）');
      process.exit(2);
    }
    const baseHit = argv.filter(function (a) { return a.indexOf('--base=') === 0; })[0];
    const base = baseHit ? baseHit.slice('--base='.length) : 'HEAD~1';
    const changed = SCOPE.files(base, { root: ROOT });
    const skipped = [];
    names = SCOPE.directReadSuites(changed, loadSuiteLabels(ROOT), skipped);
    if (skipped.length) console.log('[判据刷] 当前项目不适用（未运行）：' + skipped.map(s=>s.name).join('、'));
    console.log('[判据刷] 产出点=' + after + ' base=' + base + ' 改件=' + changed.length
      + ' → reads 命中判据 ' + names.length + ' 把（只刷命中的，其余交 clean 兜底）');
  }

  if (!names.length) {
    if (after) return;
    console.error('用法：node scripts/tenonrail-suite-brush.cjs [--plan] [--after=落刀|直写者] [--base=HEAD~1] <套件名>... [--self-check]');
    process.exit(2);
  }
  const verifyOne = after ? VERIFY.verifyAutomatic : VERIFY.verify;
  const brushOne = function (n) {
    const red = verifyOne(n);
    if (!red.red) return 0;                       /* 绿：静默，不刷 */
    const plan = classify(red);
    console.log('[' + plan.type + '/' + plan.fix + '] ' + red.name + '：' + plan.how);
    if (plan.fix === 'guide') {
      /* 认旧账、遇则治理：guide 类不再裸指路——用锻造机出四级降级处方，刷过的都有方可查。 */
      const dp = degradePlan(plan);
      if (dp) console.log('  ' + dp.advice);
      return 1;           /* 处方已给；语义改写仍由人/写稿机落刀，机器不瞎改断言含义 */
    }
    if (dry) { console.log('  (干跑，不改)'); return 1; }
    const r = autoFix(plan);
    if (!r.ok) { console.log('  自动修未成：' + r.why + ' → 指路：' + plan.how); return 1; }
    const afterVerify = verifyOne(n);
    console.log('  已改为 ' + r.changed + ' → 复验 ' + (afterVerify.ok ? '绿' : '未通过原判据'));
    return afterVerify.ok ? 0 : 1;
  };
  let remaining = 0;
  names.forEach(function (n) { remaining += brushOne(n); });
  if (after) console.log('[判据刷] 产出点刷完：' + (names.length - remaining) + '/' + names.length + ' 把绿'
    + (remaining ? '，' + remaining + ' 把当场指路（不留到发版）' : '，全部产出即对'));
  process.exit(remaining ? 3 : 0);
}

/**
 * 产出点软接入：改完代码就刷一遍判据（落刀后／直写者写完后调用）。
 * 软接入原则：刷红不回滚已成功的产出、不挡流程——但**当场报红+指路**，
 * 红消不掉不许声称"做完即对"（下一圈/clean 兜底）。
 * @returns {{scanned:number, brushed:number, remaining:number, notes:string[]}}
 */
function brushAfter(opts) {
  const o = opts || {};
  const who = o.after || 'writer';
  const base = o.base || 'HEAD~1';
  const changed = o.changed || SCOPE.files(base, { root: ROOT });
  const skipped = [];
  const selections=new Map();
  const names = SCOPE.directReadSuites(changed, loadSuiteLabels(ROOT), skipped, undefined, selections);
  // 直写者在所有检查及其修复结束后，单独复核写入凭据。
  const finalCheck='tenonrail-no-handwrite';
  if (who==='直写者' || who==='writer') {
    const i = names.indexOf(finalCheck);
    if (i !== -1) names.splice(i,1);
  }
  if (!names.includes(finalCheck)) names.push(finalCheck);
  selections.set(finalCheck,[...(selections.get(finalCheck)||[]),{reason:'writer-proof'}]);
  const result = verifyImpactNames(names,who,{verify:VERIFY.verifyAutomatic, verifyInOrder:VERIFY.verifyInOrder},
    autoFix,selections);
  result.skipped = skipped;
  if (skipped.length) result.notes.push('当前项目不适用（未运行）：' + skipped.map(s=>s.name).join('、'));
  return result;
}

function verifyImpactNames(names,who,probes=VERIFY,repair=autoFix,selections=new Map()) {
  // 资源记录与判定分开。调度失败没有单项进程读数，失效的预取也不参与完工判断。
  const profile=[],invalidated=new Set();
  function observe(name,row,phase) {
    if(who!=='直写者' && who!=='writer')return;
    const p=row.process?.scope==='batch'?null:row.process;
    profile.push({name,phase,kind:row.kind??'unknown',selection:selections.get(name)??[],
      startedAtMs:p?.startedAtMs??null,durationMs:p?.durationMs??null});
  }
  const notes = [];
  const attempts = [];
  function record(name,row,originDigest=null) {
    const attempt={index:attempts.length,name,phase:originDigest?'rerun':'first',originDigest,
      kind:row.kind,ok:row.ok,process:row.process || null};
    const digest=require('node:crypto').createHash('sha256').update(JSON.stringify(attempt)).digest('hex');
    attempts.push({...attempt,digest});
    return digest;
  }
  function explain(n,row) {
    const p=row.process;
    notes.push('当场指路 [unverified] '+n+'：'+(!p ? '缺真实运行回执'
      : (p.scope==='batch'?'调度进程 ':'')+p.outcome+' 时限 '+p.timeoutMs+'ms 用时 '+p.durationMs+'ms'
        +(p.errorCode?' '+p.errorCode:'')+(p.signal?' '+p.signal:'')));
  }
  let brushed = 0;
  let remaining = 0;
  let reran = 0;
  const recheckSuites=[];
  function consume(n,red) {
    observe(n,red,invalidated.has(n)?'rerun':'first');
    if (red.ok) return;
    const first=record(n,red);
    if (red.kind === 'missing' || red.kind === 'broken') {
      remaining += 1;
      recheckSuites.push(n);
      explain(n,red);
      return;
    }
    const plan = classify(red);
    if (plan.fix === 'auto') {
      const r = repair(plan);
      if (r.ok) {
        reran += 1;
        const after=probes.verify(n);
        observe(n,after,'rerun');
        record(n,after,first);
        if (after.ok) { brushed += 1; notes.push('已刷绿 ' + n); return 'invalidate'; }
        if (after.kind==='missing' || after.kind==='broken') explain(n,after);
      }
    }
    remaining += 1;
    recheckSuites.push(n);
    const prescription = degradePlan(plan);
    const detail=require('./lib/tenonrail-redact.cjs').redactEvidence(red.fails?.[0] || '');
    notes.push('当场指路 [' + plan.type + '] ' + n + '：' + detail + ' ' + plan.how
      + (prescription ? '。' + prescription.advice : ''));
    if (plan.fix==='auto') return 'invalidate';
  }
  if (who==='直写者' || who==='writer') {
    const discarded=probes.verifyInOrder(names,consume,(name,row)=>{
      invalidated.add(name);
      observe(name,row,'discarded');
    });
    reran+=discarded;
  } else {
    names.forEach(name=>consume(name,probes.verify(name)));
  }
  return { scanned: names.length, ran: names.length + reran, reran, brushed, remaining, recheckSuites, notes, who, attempts, profile };
}

module.exports = { classify: classify, autoFix: autoFix, RULES: RULES, brushAfter: brushAfter, degradePlan: degradePlan };
if (require.main === module) main();
