#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 进化机诊断层（2026-11-23，主人令）
 *
 * 主人原话（2026-11-23）：「进化机不是靠自愈表啊，而是应该根据情况选择修复 bug 还是增加零件，
 * 还是完善逻辑，按表查有什么用，能出现的肯定都是未知 bug，表里怎么可能会有。」
 *
 * 所以这一件**不看**「修复表里有没有这条红」，只看现场四件事：
 *   ① 红说的事落在哪 —— 现存的机器件？不存在的件／函数／登记项？判据措辞？还是产品面／钱？
 *   ② 谁能动它 —— scripts|regression|docs = 机器可动；content|api|includes|mobile|pay = 机器不许动。
 *   ③ 拿什么验 —— 同族套件（regression/local/<x>.cjs 或 <x>-heart.cjs）在不在盘。
 *   ④ 有没有模板 —— 长零件那一路要有可套的模板才算「会做」，没有就出取证计划，不猜。
 *
 * 判出四类之一，每类都给一条**可执行计划**（文件／套件／命令／验证），未知一律归
 * `logic/low`（先取证再定性），**绝不输出「表里没有」**。
 *
 * 四类：
 *   bug   —— 现存机器件坏了／行为与判据不符 ⇒ 改那个件，跑它的套件（有就点名）。
 *   part  —— 缺一个件／一段接线／一个登记项（说不存在的那种红）⇒ 长零件（有模板就套，没模板先出形状）。
 *   logic —— 判据、口径、阈值、顺序、文案这类「规则不够」⇒ 改 owning 件的判据并补断言。
 *   human —— 产品面／钱／对外承诺／不可逆 ⇒ 机器只出工单与证据，不落刀。
 *
 * 纯函数：不 spawn、不写盘；`probe` 可注入（单测用）。
 */

const MODES = Object.freeze({ BUG: 'bug', PART: 'part', LOGIC: 'logic', HUMAN: 'human' });

/* 真停点词（与 AGENTS §④/§③b 同一口径）：出现即 human，机器不许自己判。
   2026-11-23：第一版收了「商店/价格/解析/钱」这类宽词，实测把「六个商店按钮文案」「产品文件清单
   （content／api／includes／mobile／pay）」也判成停点——判据要窄到「真的在改对外承诺或收钱」。 */
const HUMAN_WORDS = /不可逆|删数据|删对象|删历史|对外承诺|转正式版|上架|商店上架|DNS|支付通道|收费口径|定价|产品定位|主人拍板|待主人拍板/;
/* 缺东西的词：指向「零件/接线/登记项不存在」那一类。 */
const PART_WORDS = /缺件|缺零件|缺一个|未登记|没登记|没有对应|不存在|取不到|不能为空|no such|not found|Cannot find|MODULE_NOT_FOUND|未接上|没接上|未挂上|missing/i;
/* 判据/规则类词：指向「规则本身不够」。 */
const LOGIC_WORDS = /判据|口径|阈值|顺序|重复|不一致|不符|应为|应为|应当|必须|不许|越界|白名单|黑名单|形状|文案|题不对|歧义/;
/* 「坏了」的词：指向现存件的行为坏了。 */
const BUG_WORDS = /崩溃|抛错|异常|失败|exit\s*[1-9]|FAIL|超时|timeout|死循环|卡死|不生效|写不进|读不到|算错/i;

const PRODUCT_DIRS = /^(content|api|includes|mobile|pay|download|share|legal)\//;
const MACHINE_DIRS = /^(scripts|regression|docs)\//;

function normRel(p) { return String(p || '').replace(/\\/g, '/').replace(/^\.\//, ''); }

function pathsIn(blob) {
  const out = [];
  const re = /((?:content|api|includes|mobile|pay|download|share|legal|scripts|regression|docs)\/[\w.\-/]+\.(?:cjs|js|mjs|php|css|html|json|jsonl|md|java|xml))/g;
  let m;
  while ((m = re.exec(String(blob || '')))) {
    const p = normRel(m[1]);
    if (out.indexOf(p) < 0) out.push(p);
  }
  return out;
}

function defaultProbe() {
  const fs = require('fs');
  const path = require('path');
  const root = path.resolve(__dirname, '..', '..');
  return {
    exists: function (rel) { try { return fs.existsSync(path.join(root, rel)); } catch (e) { return false; } },
    suitesFor: function (rel) {
      /* 同族套件：文件名的每个 ASCII 词都能当线索，取命中最多的那一把（-heart 也算同族）。 */
      const base = String(rel.split('/').pop() || '').replace(/\.(cjs|js|mjs|php|css|html)$/, '');
      const words = (base.match(/[A-Za-z][A-Za-z0-9]+/g) || [])
        .map(function (w) { return w.toLowerCase(); })
        .filter(function (w) { return w.length >= 4 && !/^(index|main|core|util)$/.test(w); });
      if (!words.length) return [];
      let names = [];
      try { names = fs.readdirSync(path.join(root, 'regression', 'local')).filter(function (f) { return /\.cjs$/.test(f); }); }
      catch (e) { return []; }
      const hits = [];
      names.forEach(function (f) {
        const low = f.toLowerCase();
        const score = words.filter(function (w) { return low.indexOf(w) >= 0; }).length;
        if (score) hits.push({ rel: 'regression/local/' + f, score: score });
      });
      hits.sort(function (a, b) { return b.score - a.score; });
      return hits.map(function (h) { return h.rel; });
    },
  };
}

/**
 * 判一条红该走哪条路。
 * @param {object} red {zone, gate, message, blob, causes}
 * @param {object} [opts] {probe, hasTemplate}
 * @returns {{mode:string, why:string, confidence:string, auto:boolean, evidence:Array, plan:object}}
 */
function diagnose(red, opts) {
  const o = opts || {};
  const probe = o.probe || defaultProbe();
  const r = red || {};
  const blob = String(r.blob || [r.gate, r.message, r.why].filter(Boolean).join(' | '));
  const paths = pathsIn(blob);
  const exists = paths.filter(function (p) { return probe.exists(p); });
  const missing = paths.filter(function (p) { return !probe.exists(p); });
  const evidence = [];
  paths.forEach(function (p) { evidence.push({ kind: probe.exists(p) ? 'file-exists' : 'file-missing', detail: p }); });
  const machinePaths = exists.filter(function (p) { return MACHINE_DIRS.test(p); });
  const productPaths = exists.filter(function (p) { return PRODUCT_DIRS.test(p); });
  const suites = machinePaths.length ? (probe.suitesFor(machinePaths[0]) || []) : [];
  if (suites.length) evidence.push({ kind: 'suite', detail: suites[0] });

  /* ① 真停点优先：产品面／钱／对外承诺／不可逆 —— 机器只出工单。 */
  if (HUMAN_WORDS.test(blob)) {
    return {
      mode: MODES.HUMAN, confidence: 'high', auto: false,
      why: '命中真停点词（产品面／钱／对外承诺／不可逆）',
      evidence: evidence,
      plan: { kind: 'ticket', why: '这不是机器能自己判的：写清证据与选项，等主人一句话',
        cmd: 'node scripts/tenonrail-evolution-machine.cjs --prescribe ' + JSON.stringify(String(blob).slice(0, 120)) },
    };
  }
  if (!machinePaths.length && productPaths.length) {
    return {
      mode: MODES.HUMAN, confidence: 'mid', auto: false,
      why: '红落在产品件上，机器不许改产品（走写稿机→落刀机）',
      evidence: evidence,
      plan: { kind: 'ticket', why: '起稿：node scripts/tenonrail-draft-machine.cjs --analyze --target=' + productPaths[0],
        cmd: 'node scripts/tenonrail-draft-machine.cjs --triage --target=' + productPaths[0] },
    };
  }

  /* ② 写稿机的「语义槽／写完门」类红：这是**规则/填槽**问题，不是停点，也不是缺件。
     （2026-11-23 实测：104 条待办里绝大多数是这一类，原来全被路由成「转人 edit-guard」。） */
  if (/语义槽|写完门|draft\/(?:fill|deliver)|拍板\d+\s*无唯一现网锚|小改须有/.test(blob)) {
    return {
      mode: MODES.LOGIC, confidence: 'high', auto: false,
      why: '写稿机的语义槽/写完门规则类红：改填槽器或给稿补锚，不碰产品件',
      evidence: evidence,
      plan: {
        kind: 'harden-judge',
        file: 'scripts/lib/tenonrail-draft-fill-heart.cjs',
        why: '先看是哪一格：填槽器缺能力就长能力（copyLand/copyEvidence 这条路），稿缺锚就补锚；'
          + '两种都不许靠放宽写完门把红涂绿',
        cmd: 'node regression/run.cjs local --only=writing-machine',
        verify: 'regression/local/writing-machine.cjs',
      },
    };
  }

  /* ②b 缺东西 ⇒ 长零件（part）：先看有没有可套的模板。 */
  if (PART_WORDS.test(blob) && (missing.length || /缺件|未登记|MODULE_NOT_FOUND|Cannot find|没接上|未挂上/i.test(blob))) {
    const anchor = missing[0] || machinePaths[0] || '';
    const hasTemplate = typeof o.hasTemplate === 'function' ? !!o.hasTemplate(anchor) : false;
    return {
      mode: MODES.PART, confidence: missing.length ? 'high' : 'mid', auto: hasTemplate,
      why: '缺一个件/接线/登记项：这类不是「修错」，是「补上」',
      evidence: evidence,
      plan: {
        kind: 'add-part',
        file: anchor,
        why: hasTemplate
          ? '有可套模板：按模板落件＋同笔登记（run.cjs／ci-subset／suite-labels）'
          : '没有可套模板：先出零件形状（入口/边界/自证口）再落，别硬写',
        cmd: hasTemplate && anchor
          ? 'node scripts/tenonrail-suite-machine.cjs --repair ' + anchor
          : 'node scripts/tenonrail-draft-machine.cjs --analyze --target=' + (anchor || '(待定)'),
        verify: suites[0] || '',
      },
    };
  }

  /* ③ 现存机器件 + 坏了 ⇒ 修 bug。 */
  if (machinePaths.length && BUG_WORDS.test(blob)) {
    const file = machinePaths[0];
    return {
      mode: MODES.BUG, confidence: 'high', auto: !!suites.length,
      why: '红指向现存的机器件，且有「坏了」的读数：改那个件，用它的套件验',
      evidence: evidence,
      plan: {
        kind: 'fix-file', file: file,
        why: suites.length ? '改完跑同族套件（它就是这件的行为判据）' : '没有同族套件：先补一把再改（否则改了没人证）',
        cmd: 'node scripts/lib/tenonrail-edit-guard.cjs --check ' + file,
        verify: suites[0] || '',
      },
    };
  }

  /* ④ 判据/口径/顺序类 ⇒ 完善逻辑。 */
  if ((machinePaths.length || suites.length) && LOGIC_WORDS.test(blob)) {
    const file = machinePaths[0] || '';
    return {
      mode: MODES.LOGIC, confidence: 'mid', auto: false,
      why: '红是「规则本身不够」（判据/口径/顺序/重复），不是某件崩了：改 owning 件的判据并补断言',
      evidence: evidence,
      plan: {
        kind: 'harden-judge', file: file,
        why: '判据放宽/收紧都算改判据：改完必须同笔补正反用例，不许只改断言把红涂绿',
        cmd: file ? 'node scripts/lib/tenonrail-edit-guard.cjs --check ' + file : 'node scripts/tenonrail-evolution-machine.cjs --prescribe "<红>"',
        verify: suites[0] || '',
      },
    };
  }

  /* ⑤ 认不出 ⇒ 先取证（不是「表里没有」，是「读数还不够」）。 */
  return {
    mode: MODES.LOGIC, confidence: 'low', auto: false,
    why: '读数不足以定性（既没有可定位的件，也没有缺件/规则类读数）：先取证再判',
    evidence: evidence,
    plan: {
      kind: 'gather-evidence',
      why: '取证三件：① 复跑那条红的套件拿原话 ② --prescribe 看处方 ③ 看 owner 归属',
      cmd: 'node scripts/tenonrail-evolution-machine.cjs --prescribe ' + JSON.stringify(String(blob).slice(0, 120)),
      verify: '',
    },
  };
}

function selfCheck() {
  const checks = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }
  const probe = {
    exists: function (p) { return ['scripts/lib/tenonrail-clean-reds.cjs', 'regression/local/clean-decision.cjs', 'content/js/a.js'].indexOf(p) >= 0; },
    suitesFor: function (p) { return /tenonrail-clean-reds|clean/.test(p) ? ['regression/local/clean-decision.cjs'] : []; },
  };
  const bug = diagnose({ zone: 'green', gate: 'g', blob: 'scripts/lib/tenonrail-clean-reds.cjs 抛错 exit 1' }, { probe: probe });
  t('bug：现存机器件＋坏了 ⇒ 修那个件，点名同族套件',
    bug.mode === 'bug' && bug.plan.file === 'scripts/lib/tenonrail-clean-reds.cjs' && bug.plan.verify === 'regression/local/clean-decision.cjs' && bug.auto === true);
  const part = diagnose({ zone: 'gray', gate: 'g', blob: 'scripts/lib/tenonrail-没有这件.cjs 缺件 MODULE_NOT_FOUND' }, { probe: probe });
  t('part：不存在的件＋缺件词 ⇒ 长零件（没模板就出形状，不硬写）',
    part.mode === 'part' && part.plan.kind === 'add-part' && part.auto === false && /--analyze/.test(part.plan.cmd));
  const partTpl = diagnose({ zone: 'gray', gate: 'g', blob: 'regression/local/x.cjs 未登记' }, { probe: probe, hasTemplate: function () { return true; } });
  t('part：有模板时可自动（走套件机 --repair）', partTpl.mode === 'part' && partTpl.auto === true && /--repair/.test(partTpl.plan.cmd));
  const logic = diagnose({ zone: 'gray', gate: 'g', blob: 'scripts/lib/tenonrail-clean-reds.cjs 判据口径不一致：阈值 40 与清单不符' }, { probe: probe });
  t('logic：判据/口径类 ⇒ 改 owning 件判据＋补断言（不许只涂绿）',
    logic.mode === 'logic' && logic.plan.kind === 'harden-judge' && /补正反用例/.test(logic.plan.why));
  const human = diagnose({ zone: 'red', gate: 'g', blob: '定价 产品定位 待主人 拍板' }, { probe: probe });
  t('human：真停点词优先 ⇒ 只出工单不落刀', human.mode === 'human' && human.auto === false && human.plan.kind === 'ticket');
  const humanProd = diagnose({ zone: 'gray', gate: 'g', blob: 'content/js/a.js 收藏上限不对' }, { probe: probe });
  t('human：红落在产品件上 ⇒ 转写稿机（机器不碰产品）',
    humanProd.mode === 'human' && /--triage/.test(humanProd.plan.cmd));
  const unknown = diagnose({ zone: 'green', gate: 'g', blob: '某条从没见过的红 XYZ-42' }, { probe: probe });
  t('未知：不给「表里没有」，给取证计划（mode=logic/low，绝不 auto）',
    unknown.mode === 'logic' && unknown.confidence === 'low' && unknown.auto === false
      && unknown.plan.kind === 'gather-evidence' && /prescribe/.test(unknown.plan.cmd));
  t('四类齐且每类都有可执行计划（cmd 非空）',
    [bug, part, logic, human, unknown].every(function (d) { return !!(d.plan && d.plan.cmd); }));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  MODES: MODES,
  diagnose: diagnose,
  pathsIn: pathsIn,
  selfCheck: selfCheck,
  HUMAN_WORDS: HUMAN_WORDS,
  PART_WORDS: PART_WORDS,
  LOGIC_WORDS: LOGIC_WORDS,
  BUG_WORDS: BUG_WORDS,
};

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
  process.exit(r.ok ? 0 : 1);
}
