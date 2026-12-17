'use strict';
/**
 * 写稿机／落刀机入口的正路。
 * 无参数与 --help 印这几行。闸红时先印 hint，禁止把红项当待填清单。
 * 2026-11-25 唯一入口口径：写稿只给 --ask，agent 不学 analyze/seed/fill；
 * 那些是内部件（机器与套件用），教学留在 --guide，不进首屏。
 */
const LINES = [
  '写稿：node scripts/tenonrail-draft-machine.cjs --ask="<需求+产品路径>"（唯一对外入口；只收需求，缺什么它用人话回问；不要学内部件 analyze/seed/fill）',
  '已有稿/补需求：永不沿用旧稿——每次 --ask 都起唯一戳新稿；要改某一稿用显式 --plan=<稿>（修稿口令，不是接着补）；禁止编辑器改（Write／StrReplace）。内部件教学只在 --guide，agent 不必看',
  '落刀：node scripts/tenonrail-kickoff-cut.cjs [--supervisor] <稿>（交付绿后监督可自决开工；deliver→相位→凭据→ready→apply→收口门面入库）。编排格位仍走 tenonrail-knife-line --once --line=<格位表> --cell=<格id>。施工语言优先落刀正文；有 ```diff 才核精确实现',
  '续跑：发版链红→deploy-orchestrator resume；写稿中断→tenonrail-draft-machine.cjs --resume [--plan=] [--run|--follow]；开工中断→tenonrail-kickoff-cut.cjs --resume [--follow --supervisor]（交付绿后无 supervisor 不停在开工闸）',
  '灰区改件：改 scripts/regression/docs 走唯一修改口 node scripts/lib/tenonrail-machine-edit.cjs --path=<件> --file=<新内容>（落盘+权威自证+记账+收口一条龙，产出即正确）；机器自己改件经 tenonrail-writer-exit 自动 follow；不依赖 Cursor Save 钩',
];

const HINT = '下一步不是消这条红，是 node scripts/tenonrail-draft-machine.cjs --ask="<需求+产品路径>" 让它接着补。禁止打开闸源码消红。施工语言是落刀正文';

function text() {
  return LINES.join('\n');
}

function hintFor(planRel) {
  const rel = String(planRel || '').replace(/\\/g, '/');
  /* HINT 现在指唯一入口 --ask，不再内嵌 <稿> 占位符；仍把具体稿名附上，
     让"接着补"有落点，但不教 agent 内部件命令。 */
  return HINT + (rel ? '　当前稿：' + rel : '');
}

function selfCheck() {
  const checks = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }
  /* 2026-12-01 临窗改机器件修改口后 LINES[2]=kickoff-cut（格位在正文里）、LINES[4]=machine-edit
     （唯一修改口），旧断言还钉 knife-line/edit-tail 字面 ⇒ 假红。判据跟正向走：验正路入口在。 */
  t('五行都在', LINES.length === 5 && /--ask/.test(LINES[0]) && /--ask/.test(LINES[1])
    && /tenonrail-kickoff-cut/.test(LINES[2]) && /resume/.test(LINES[3]) && /tenonrail-machine-edit/.test(LINES[4]));
  t('首屏唯一入口：只指 --ask，不教内部件', /--ask/.test(LINES[0]) && !/先 --analyze|--seed <稿>/.test(LINES[0]) && /内部件/.test(LINES[0]));
  t('已有稿仍发 --ask，不教 blueprint/fill 流程', /--ask/.test(LINES[1])
    && !/先 --blueprint|再 --fill/.test(LINES[1]) && /--guide/.test(LINES[1]));
  t('灰区 writer-exit', /writer-exit/.test(LINES[4]));
  t('落刀拒总规划总图纸', /tenonrail-kickoff-cut/.test(LINES[2]));
  /* 总图纸 --plan --zone、claims 先于 fillCell 是内部件规则，归 --guide 教学（tenonrail-draft-guide 自检钉），
     不再要求出现在 agent 首屏——2026-11-25 唯一入口口径。 */
  t('hint 点名唯一入口 --ask', /--ask/.test(HINT) && /不是消这条红/.test(HINT) && !/--blueprint/.test(HINT));
  t('hint 禁止闸源码消红', /禁止打开闸源码消红/.test(HINT));
  t('落刀正文是施工语言', /落刀正文/.test(LINES[2]) && /落刀正文/.test(HINT));
  t('hintFor 换稿名', /foo\.md/.test(hintFor('docs/wip/_drafts/foo.md')));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { LINES: LINES, HINT: HINT, text: text, hintFor: hintFor, selfCheck: selfCheck };

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  process.exit(r.ok ? 0 : 1);
}
