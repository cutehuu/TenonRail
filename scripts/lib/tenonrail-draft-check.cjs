'use strict';

/**
 * 鲁班锁 · 六项章执行器的纯判定面（写稿机器 A 层第六零件，2026-11-16n）
 *
 * 规格：docs/鲁班锁-写稿机技术手册-2026-11-16.md §3／§1.1。
 *
 * 分工：本件只放**不 spawn 的判定**（文首相位、退码归一、六项合判），
 * 真正跑命令的 `checkSix()` 留主件（`scripts/lib/tenonrail-draft-machine.cjs`），
 * 因为 spawn 只该住一处，自检才能喂假读数做反证。
 *
 * ★ 六项仍只 spawn 两件命令；稿面聚合器含 orderalign 面（2026-11-20 第 6 步：落刀步序↔`--order` 表，
 *   不一致归 A 层 exit 1）。其余转调：`tenonrail-draft-selfcheck.cjs` 八面＋独立面，
 *   第六项 `tenonrail-plan-cut.cjs --check` 单独一件。本件不复制 spawn 侧判定（§4.2-634）。
 *
 * ★ 相位只认**文首状态行**：`headOpened()` 只看前 30 行。
 *   2026-11-16m 教训：plan-gate 侧用的是全文正则 `/状态：\s*已开刀/`，
 *   正文把判据字面当反例引用就会把相位读成「已开刀」；本件从这里起只认文首，
 *   是为了让写稿机器自己的读数不被正文引文污染（闸侧口径未动，改稿不改闸）。
 */

const HEAD_LINES = 30;

// 六项章＝两件现成命令（不新写判据）。顺序即输出顺序。
const SIX = [
  {
    id: 'draft-selfcheck',
    what: '稿面八面：门1 --draft／门2 --check／preflight／apply --check／锚／节号／申报↔实测／未填占位',
    script: 'scripts/tenonrail-draft-selfcheck.cjs',
    args: function (rel) { return [rel, '--json']; },
  },
  {
    id: 'plan-cut',
    what: '第六项 plan-cut --check：拆步／对准行号／把闸门卡进凹槽（未开刀稿结构性红）',
    script: 'scripts/tenonrail-plan-cut.cjs',
    args: function (rel) { return ['--check', rel]; },
  },
];

/** 文首相位：只认前 30 行的行首状态行，正文引文一律不算。 */
/** 「这轮已放弃」显式信号：文首（前 30 行）有 `放弃：<原因>` 行。
 *  2026-12-07 主人令：未成稿与刚开的新稿机器分不开，所以放弃必须显式声明，并写明原因。
 *  刻意不复用状态槽：状态槽已被「文首须写未开刀/已开刀」的闸占用，加值会冲突。 */
function headAbandoned(md) {
  const head = String(md || '').replace(/\r\n/g, '\n').split('\n').slice(0, HEAD_LINES).join('\n');
  return /^放弃[：:]\s*\S/m.test(head);
}

function headOpened(md) {
  const head = String(md || '').replace(/\r\n/g, '\n').split('\n').slice(0, HEAD_LINES).join('\n');
  return /^状态[：:]\s*已开刀/m.test(head);
}

/**
 * 退码归一到手册 §3 的四档语义。
 * `tenonrail-draft-selfcheck` 的 2 是「取不到稿或没给路径」，那是**证据不足**不是用法红；
 * 归 3 才不会被写成「机器用法错」而让人去改判据。`plan-cut` 的 2 保持用法红。
 */
function normExit(item) {
  const id = String((item && item.id) || '');
  const exit = Number(item && item.exit);
  if (id === 'draft-selfcheck' && exit === 2) return 3;
  return exit;
}

/**
 * 六项合判（纯函数，自检喂假读数反证）。
 * 优先级：取证不足(3) → 状态槽(4，含「未开刀」这一档) → 用法(2) → 差格(1) → 全绿(0)。
 * ★ 「红」不只认退出码：第六项 `tenonrail-plan-cut.cjs --check` 对未开刀稿**打印 `[用法] 文首不是已开刀`
 *   却退 0**（2026-11-16n 实测，`machine.inspect()` 把未开刀当提示不当失败）。只认退码会把它读成绿，
 *   于是「六项全绿」盖在一份根本没开的稿上——正是本机器要灭的假绿。故 `usage>0` 也算红。
 * ★ 「未开刀稿的第六项红」归 4 不归 1：那是状态槽未满足（手册 §3 退码表末行明列「未开刀」），
 *   不是稿写错了，也不是机器用法错。归 1 会让写稿机器去补一份根本不该开的稿。
 */
function judgeSix(inp) {
  const raw = (inp && inp.items) || [];
  const opened = !!(inp && inp.opened);
  if (!raw.length) {
    return { ok: false, exitCode: 3, verdict: 'evidence-hold', gaps: ['六项读数缺失'], structural: '' };
  }
  const items = raw.map(function (it) {
    return { id: it.id, exit: normExit(it), usage: Number((it && it.usage) || 0) };
  });
  function red(i) { return i.exit !== 0 || i.usage > 0; }
  const gaps = items.filter(red).map(function (i) {
    return i.id + '：' + (i.exit !== 0 ? 'exit=' + i.exit : '用法红×' + i.usage);
  });
  function has(n) { return items.some(function (i) { return i.exit === n; }); }

  if (has(3)) return { ok: false, exitCode: 3, verdict: 'evidence-hold', gaps: gaps, structural: '' };
  const cut = items.filter(function (i) { return i.id === 'plan-cut'; })[0];
  if (!opened && cut && red(cut)) {
    return {
      ok: false, exitCode: 4, verdict: 'state-hold', gaps: gaps,
      structural: 'not-opened（第六项对未开刀稿结构性不适用，手册 §1.1；不属任何机器的红）',
    };
  }
  if (has(4)) return { ok: false, exitCode: 4, verdict: 'state-hold', gaps: gaps, structural: 'tree-dirty／HEAD 漂移' };
  if (has(2)) return { ok: false, exitCode: 2, verdict: 'usage-red', gaps: gaps, structural: '' };
  if (!gaps.length) return { ok: true, exitCode: 0, verdict: 'green', gaps: [], structural: '' };
  return { ok: false, exitCode: 1, verdict: 'six-red', gaps: gaps, structural: '' };
}

/** 六项要跑的命令（绝对路径 + 参数），由主件 spawn。 */
function sixRuns(planRel, root) {
  const base = root || require('path').join(__dirname, '..', '..');
  return SIX.map(function (s) {
    return { id: s.id, what: s.what, args: [require('path').join(base, s.script)].concat(s.args(planRel)) };
  });
}

module.exports = {
  HEAD_LINES: HEAD_LINES,
  SIX: SIX,
  headOpened: headOpened,
  headAbandoned: headAbandoned,
  normExit: normExit,
  judgeSix: judgeSix,
  sixRuns: sixRuns,
};
