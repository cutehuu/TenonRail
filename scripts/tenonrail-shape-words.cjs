#!/usr/bin/env node
'use strict';
/**
 * 形态词对账零件（shape-words）—— 把"回读原话逐词列验收条件"从 agent 负担变成机器端上桌。
 *
 * 病因：第一念反复写"★开工第一动作：回读派发账 input 原文，逐词列出验收条件——尤其
 * '自动/全部/不用我管/连起来'这类形态词，逐个落成自证项"（tenonrail-first-thought-guide.cjs:31/68）。
 * 但这是文本自觉，实测我多次把"自动"缩水成"手动+一步自动"。input 原文就在 tenonrail-console.cjs:135
 * 手边，机器直接列出形态词+待对账项，不必靠 agent 记得逐词读。
 *
 * 用法：node scripts/tenonrail-shape-words.cjs --text=<原话> | --self-check
 * 输出：命中的形态词 + 每条待对账句（照着做就是"逐词列验收条件"）。
 */
'use strict';

// 形态词：主人的话里一旦出现，就意味着"不能缩水"，必须逐条对账。
const SHAPES = [
  { word: '自动', check: '全程自动跑完，中间不许停下来问人/点名手动' },
  { word: '全部', check: '列全集并逐个核，不许抽样/挑几个' },
  { word: '不用我管', check: '端到端闭环，最终只交结果，不把决策推回' },
  { word: '连起来', check: '串成一条链，每环都要真接上，不许分段手动拼' },
  { word: '串起来', check: '串成一条链，每环都要真接上，不许分段手动拼' },
  { word: '能机器化的都', check: '逐条盘点，能做成机器的不许留在文本' },
  { word: '精简', check: '做减法，删掉冗余，不许越加越多' },
  { word: '不要再问', check: '有正路直接做，不许拆成做不做选择题' },
  { word: '每个/所有', check: '枚举全集，逐个覆盖，不许以偏概全' },
];

function match(text) {
  const s = String(text || '');
  const hits = SHAPES.filter(x => new RegExp(x.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(s));
  return { count: hits.length, hits: hits.map(x => ({ word: x.word, check: x.check })) };
}
function lines(text) {
  const r = match(text);
  if (!r.count) return [];
  return ['【形态词对账·机器已列】本话含 ' + r.count + ' 个形态词，逐条对账（不许缩水）：']
    .concat(r.hits.map((h, i) => '  ' + (i + 1) + ') 「' + h.word + '」→ ' + h.check));
}
/** 逐句端上桌（D4 补）：把原话按句拆开编号——机器只拆句、不替 agent 判断哪些是真验收条件。 */
function sentences(text) {
  const parts = String(text || '').split(/[。！？；\n]+/).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return [];
  return ['【原话逐句·逐条对账】机器拆句端上桌，逐句核是否是验收条件（不替你判断）：']
    .concat(parts.map((s, i) => '  ' + (i + 1) + '. ' + s));
}
function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push([n, !!ok]);
  ck('识别自动', match('自动帮我做完').count >= 1);
  ck('识别全部/连起来', match('全部串起来').count >= 2);
  ck('识别不用我管', match('不用我管').count >= 1);
  ck('普通话不误报', match('今天天气不错').count === 0);
  ck('lines有形态词时出对账项', lines('自动全部').length >= 3);
  ck('lines无形态词时为空', lines('随便看看').length === 0);
  ck('逐句拆句编号', sentences('自动做完。全部核对。不要问我。').length === 4);
  ck('逐句空输入为空', sentences('').length === 0);
  t.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
  return t.every(c => c[1]) ? 0 : 1;
}
function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) process.exit(selfCheck());
  const a = argv.find(x => x.indexOf('--text=') === 0);
  if (a) { console.log(lines(a.slice(7)).join('\n')); return; }
  console.log('用法：node scripts/tenonrail-shape-words.cjs --text=<原话> | --self-check');
}
if (require.main === module) main();
module.exports = { SHAPES, match, lines, sentences, selfCheck };
