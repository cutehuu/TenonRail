#!/usr/bin/env node
'use strict';
/**
 * 变异前置闸（2026-11-25）——挡住"字节变了但判据照样绿"的假变异。
 *
 * 病灶：Gap A 修复时把 `leaveSearchPage` 改成 `leaveSearchPageMUTANT`，
 * 判据断言 `/leaveSearchPage/` 仍命中 ⇒ 假绿。当时误判为"时序/缓存"，
 * 真因是变异没让断言失效。仓里已有的"SHA 变了"先例只证明字节变了，
 * 不证明判据字面失效——本件补第二道闸。
 *
 * 三道闸（跑判据之前先过）：
 *   ① 原文本命中 pattern（否则"变异前绿"前提不成立）
 *   ② 替换后字节真变
 *   ③ 替换后 pattern 不再命中（挡假变异）
 *
 * 2026-11-26 扩「变异生成」（主人问"变异自证该有个专门零件"）：
 *   此前本件只守卫变异（validate），生成靠每个套件手写——实测散在 5 个套件、
 *   我连写 4 次还写错过一次（变异没落盘却报绿）。`generate()` 现在统一产变异体：
 *   给原文本 + 要打掉的断言正则，自动选一个真正能让断言失效的替换（多策略），
 *   每个候选都过上面三闸，只返回通过的那一个。套件不再手写变异逻辑。
 *
 * 纯函数，不写盘、不 spawn；实际改盘/恢复由调用方做。
 *
 *   node scripts/tenonrail-mutation-gate.cjs --text-from=@file --pattern='leaveSearchPage' --replacement=X
 *   node scripts/tenonrail-mutation-gate.cjs --generate --text-from=@file --pattern='route === .draft.' --self-check
 */
const fs = require('fs');
const path = require('path');

function asRegExp(pattern) {
  if (pattern instanceof RegExp) return pattern;
  return new RegExp(String(pattern || ''));
}

/**
 * 校验一次变异是否有效。
 * @param {string} before 原文本
 * @param {{pattern: string|RegExp, replacement: string}} opts
 * @returns {{ok:boolean, why:string, after:string, gates:object}}
 */
function validate(before, opts) {
  const o = opts || {};
  const src = String(before == null ? '' : before);
  const re = asRegExp(o.pattern);
  const replacement = String(o.replacement == null ? '' : o.replacement);
  const gates = {};
  /* 用新 RegExp 实例测，避免 /g 的 lastIndex 串味。 */
  gates.beforeHit = new RegExp(re.source, re.flags.replace(/g/g, '')).test(src);
  const after = src.replace(re, replacement);
  gates.changed = after !== src;
  gates.assertionBroken = !new RegExp(re.source, re.flags.replace(/g/g, '')).test(after);
  const ok = gates.beforeHit && gates.changed && gates.assertionBroken;
  let why = '';
  if (!gates.beforeHit) why = '原文本不命中 pattern：变异前判据就不成立，自证无意义';
  else if (!gates.changed) why = '替换后字节没变：变异没落';
  else if (!gates.assertionBroken) why = '假变异：替换后 pattern 仍命中（追加后缀不破坏子串匹配）';
  return { ok: ok, why: why, after: after, gates: gates };
}

/**
 * 变异生成（2026-11-26）：给原文本 + 要打掉的断言正则，自动产一个能过三闸的变异体。
 * 不猜语义，只按通用策略枚举候选、用 validate 三闸筛选——能打掉断言的才返回。
 * @param {string} before 原文本
 * @param {string|RegExp} pattern 断言/被变异的正则
 * @param {{replacement?:string}} opts 可选指定替换（指定则只验该候选）
 * @returns {{ok:boolean, after:string, replacement:string, strategy:string, why:string, tried:number}}
 */
function generate(before, pattern, opts) {
  const o = opts || {};
  const src = String(before == null ? '' : before);
  const re = asRegExp(pattern);
  const reClean = new RegExp(re.source, re.flags.replace(/g/g, ''));
  const hit = reClean.exec(src);
  if (!hit) return { ok: false, after: src, replacement: '', strategy: '', why: '原文本不命中 pattern（断言前提不成立）', tried: 0 };
  const matched = hit[0];
  /* 策略表：从"最小改动"到"结构翻转"，逐个试，第一个过三闸的胜出。
     关键是 replacement 必须让 reClean 不再命中 matched——追加后缀不算（validate ③ 会挡）。 */
  const strategies = [];
  if (o.replacement != null) strategies.push(['given', String(o.replacement)]);
  strategies.push(['neutral', 'MUTATED']);                     // 换成中性标识
  strategies.push(['remove', '']);                              // 删掉命中段
  /* 翻转常见布尔/枚举字面 */
  if (/true|false/.test(matched)) strategies.push(['bool-flip', matched.replace(/true/, 'false').replace(/false/, 'true')]);
  if (/draft|direct|refuse/.test(matched)) {
    strategies.push(['enum-flip', matched.replace(/draft/g, 'MUT_DRAFT').replace(/direct/g, 'MUT_DIRECT').replace(/refuse/g, 'MUT_REFUSE')]);
  }
  /* 命中段里第一个标识符改名（避开追加后缀陷阱：改中间不让子串继续命中） */
  const idMatch = matched.match(/[A-Za-z_$][\w$]*/);
  if (idMatch && idMatch.index > 0) {
    strategies.push(['id-mid', matched.slice(0, idMatch.index) + idMatch[0] + 'X' + matched.slice(idMatch.index + idMatch[0].length)]);
  }
  let tried = 0;
  for (let i = 0; i < strategies.length; i += 1) {
    const strategy = strategies[i][0];
    const replacement = strategies[i][1];
    tried += 1;
    const v = validate(src, { pattern: re, replacement: replacement });
    if (v.ok) return { ok: true, after: v.after, replacement: replacement, strategy: strategy, why: '', tried: tried };
  }
  return { ok: false, after: src, replacement: '', strategy: '',
    why: '所有策略都被三闸挡住（可能 pattern 太宽/断言与字节脱钩），请人工设计变异', tried: tried };
}

function readText(from) {
  const s = String(from || '');
  if (!s) return '';
  if (s.charAt(0) === '@') {
    const p = path.resolve(s.slice(1));
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  }
  return s;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function add(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  /* 真因反例：追加后缀不破坏子串匹配，必须被第③闸挡住。 */
  const fake = validate('box.leaveSearchPage();', { pattern: 'leaveSearchPage', replacement: 'leaveSearchPageMUTANT' });
  add('假变异（追加后缀）被挡：字节变了但断言仍命中', fake.ok === false
    && fake.gates.changed === true && fake.gates.assertionBroken === false
    && /假变异/.test(fake.why));
  /* 正例：改在字面中间，三闸全过。 */
  const real = validate('global.SdyContentOverlay = { install: install };',
    { pattern: 'SdyContentOverlay = \\{', replacement: 'SdyContentOverlayMUTANT = {' });
  add('真变异三闸全过', real.ok === true && real.gates.beforeHit
    && real.gates.changed && real.gates.assertionBroken);
  /* 原不命中：前提不成立。 */
  const noHit = validate('nothing here', { pattern: 'needle', replacement: 'X' });
  add('原文本不命中即红', noHit.ok === false && !noHit.gates.beforeHit && /判据就不成立|前提不成立/.test(noHit.why));
  /* 字节没变：替换成自己。 */
  const noChange = validate('abc', { pattern: 'b', replacement: 'b' });
  add('字节没变即红', noChange.ok === false && !noChange.gates.changed && /没变/.test(noChange.why));
  /* /g 标志不串味：连续两次结果一致。 */
  const gpat = /needle/g;
  const g1 = validate('needle needle', { pattern: gpat, replacement: 'X' });
  const g2 = validate('needle needle', { pattern: gpat, replacement: 'X' });
  add('/g 标志不串味（两次结果一致）', g1.ok === g2.ok && g1.after === g2.after);
  /* 纯函数不碰盘：调用前后某文件字节不变。 */
  const probe = path.join(__dirname, 'tenonrail-mutation-gate.cjs');
  const h1 = fs.statSync(probe).size;
  validate(fs.readFileSync(probe, 'utf8').slice(0, 100), { pattern: 'x', replacement: 'y' });
  const h2 = fs.statSync(probe).size;
  add('纯函数不碰盘', h1 === h2);
  /* 变异生成自检（2026-11-26） */
  const gen1 = generate('if (r.route === "draft") return x;', /route === "draft"/);
  add('generate：自动产出过三闸的变异体',
    gen1.ok === true && gen1.after !== 'if (r.route === "draft") return x;'
    && !/route === "draft"/.test(gen1.after) && gen1.tried >= 1);
  const gen2 = generate('nothing here', /needle/);
  add('generate：原不命中即红（不硬造变异）', gen2.ok === false && gen2.tried === 0 && /前提不成立/.test(gen2.why));
  /* 变异真落盘：独立复算 after 的两个可证伪事实（字节变 + 断言不再命中），不复用 generate 的自报 */
  const origin = 'if (r.route === "draft") return x;';
  const pat = /route === "draft"/;
  const replayAfter = gen1.after;
  add('变异真落盘：after 字节真变 + 断言真不再命中（非假绿）',
    replayAfter !== origin && pat.test(origin) === true && pat.test(replayAfter) === false
    && gen1.after.length > 0);
  return { ok: ok, lines: lines };
}

function main() {
  const args = process.argv.slice(2);
  if (args.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.lines.forEach(function (l) { console.log(l); });
    process.exit(r.ok ? 0 : 1);
  }
  function val(name) {
    const eq = '--' + name + '=';
    for (let i = 0; i < args.length; i += 1) {
      if (args[i].indexOf(eq) === 0) return args[i].slice(eq.length);
      if (args[i] === '--' + name) return args[i + 1] || '';
    }
    return '';
  }
  const from = val('text-from');
  const pattern = val('pattern');
  if (!pattern) {
    console.error('用法：node scripts/tenonrail-mutation-gate.cjs --text-from=@file|<文本> --pattern=<regex> --replacement=<串> [--self-check]');
    console.error('     node scripts/tenonrail-mutation-gate.cjs --generate --text-from=@file|--text=<串> --pattern=<regex>');
    process.exit(2);
  }
  if (args.indexOf('--generate') >= 0) {
    const src = val('text') ? val('text') : readText(from);
    const g = generate(src, pattern, val('replacement') !== '' ? { replacement: val('replacement') } : {});
    console.log(JSON.stringify(g, null, 2));
    process.exit(g.ok ? 0 : 1);
  }
  const r = validate(readText(from), { pattern: pattern, replacement: val('replacement') });
  console.log(JSON.stringify({ ok: r.ok, why: r.why, gates: r.gates }, null, 2));
  process.exit(r.ok ? 0 : 1);
}

module.exports = { validate: validate, generate: generate, selfCheck: selfCheck };
if (require.main === module) main();
