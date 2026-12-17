'use strict';
/**
 * 落刀进化闭环（一本台账分两轮行 + 两列四档 + 消费与回验转调临窗）· 预写闸
 * （docs/鲁班锁-落刀进化闭环实施方案.md，纯闸刀）
 *
 * 目标字面量（活路表标改 token，闸核 body.indexOf(c.act) 与 §逻辑链 必改列）：
 *   scripts/tenonrail-cut-retro.cjs          prevRows readJsonl ledgerKey upsertLedger round cut_cost knifeHit greenRuns isGateRedLine escalate 真改码占比 无对照 规范规则至 判据缺席
 *   scripts/lib/tenonrail-retro-rules.cjs    ruleTable escalate specLockIndex lockColumn 锁绿仍红 锁未跑 锁位不明 consumeVer readStamp
 *   scripts/lib/tenonrail-session-trace.cjs  isGateRedLine redFp windowOverlap knifeHit resultOf isRecordList
 *   scripts/tenonrail-plan-retro.cjs         一字不改（㉒：evolveKeep 是写作侧留撤，本刀不调也不导）
 *   scripts/tenonrail-plan-gate.cjs          checkReady / retroArtifact 两处挂载原文不动（消费与复验归临窗落行）
 *   docs/鲁班锁-实施方案标准规范.md     新条（当轮最大号 +1）+ 规范规则至 同笔抬一级
 *   regression/run.cjs                 cut-retro-loop
 *   本方案文档自己                      上一轮候选处置：/ 采纳：裸路径:行号 / 开刀父提交 = HEAD：（⑭ 三条形状）
 *
 * 三态：目标断言现红（落刀行、两列四档、对照、门限打印、注册都未落）；契约、形状与保持断言现绿
 *   （临窗第六稿写死的接口此刻全仓只在他们稿与预写闸里、我们没复制；`checkReady`/`checkWeld`/`retroArtifact`
 *    三处函数体此刻确实没有 consumeLedger 与 adoptReverify；两处字母常量原值；本稿三条锚形状已经写对）。
 *
 * 反锁镜像（与方案 §逻辑链/§实现细节/§原句对照/§自测回归 逐字节同）：
 *   !/把套件名 indexOf 类名当绿证据/   防「已有锁但未跑」不可达（落笔轮实测：两档真跑落回候选）
 *   !/为了少报候选改锁位判据/          防放宽判据换绿灯
 *   !/逐字全等当同一句红/              防 11/11 全等假升格（全是窗口重叠）
 *   !/把消费门只挂在翻面门/            防决策之后才要求点名（④）
 *   !/把消费门写进 checkReady/         防写进 --check 权威判定枝（⑪：checkWeld 就是 checkReady）
 *   !/该指纹本轮不再出现/              防吸纳留逃生口（临窗第六稿明写不采，⑤）
 *   !/git diff --name-only HEAD(?!\.\.)/  防不带父提交的两点写法（复验等于核"此刻存在"）
 *   !/新条不抬规范规则至/              防 §4.2-423/64 级联红
 *   !/console\.warn\(/                 防红被降级成告警
 *   !/在落刀侧再写一份留撤算法/        防 §4.2-634 孪生面：留撤只住写作侧那一扇
 *   !/拿总分钟判留撤/                  防规模冒充效率（⑦）
 *   !/用新字母门限追认在途稿/          防把 17e–17l 六份稿当场钉红（⑧）
 *   !/会话解析写进两处/                会话与台账解析只住 session-trace 与临窗的 readJsonl
 *   !/把路径写错的断言当绿/            防"绿只代表字面在"
 *   !/注册行缺失/                      防预写闸成孤儿（§4.2-522）
 *   !/把「读现网」或「跑邻居套件」算成可删项/  核验本身永不算候选
 *   !/把历史刀回算/                    台账只由当刀 --write 自记，seed 只抄事实
 *   !/缺席只写一行不落到闸/            防 ⑱：只在 --write 红一次，翻面门照样绿着过
 *   !/写出一本读入另一本/ 与 !/回写写作行/ 与 !/另建第二本台账/  ①⑨⑫ 的三面
 *   !/只写单形锚/                    防 ㉕：锚只给一种形状 ⇒ 点名或回验必有一面空转
 *   !/缺席只写一行不落到闸/            防 ⑱：只在 --write 红一次，翻面门照样绿着过
 *   !/写出一本读入另一本/ · !/回写写作行/ · !/另建第二本台账/  ①⑨⑫ 的三种走法
 *   !/无锚候选静默过关/                防无锚行进台账后被空锚 return 静默跳过（⑮）
 *   !/把本方案自己的行当上一把刀/      防一行一轮之后自比出假第二次（⑯）
 *   !/把复盘挂进 --check/              强制面只走 --ready 枝与 --cut-guard
 *   !/return \{ ok: true \}/           防缺件枝自言通过
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
/* 2026-12-10（断言过期）：方案收口后归档到 docs/历史方案/，读法要跟着文件走（同 inherit-recheck 口径）。 */
const { readDocsMd } = require('../../scripts/lib/tenonrail-docs-rel.cjs');

const ROOT = repoRoot();
const B = '\u0060';
const CLI_REL = 'scripts/tenonrail-cut-retro.cjs';
const RULES_REL = 'scripts/lib/tenonrail-retro-rules.cjs';
const TRACE_REL = 'scripts/lib/tenonrail-session-trace.cjs';
const WCLI_REL = 'scripts/tenonrail-plan-retro.cjs';
const LIVE_REL = 'scripts/lib/tenonrail-plan-live.cjs';
const GUARD_REL = 'scripts/lib/tenonrail-plan-cut-guard.cjs';
const GATE_REL = 'scripts/tenonrail-plan-gate.cjs';
const PLAN_REL = 'docs/鲁班锁-落刀进化闭环实施方案.md';
const LEDGER_REL = 'docs/plan-exec/耗时复盘/_台账.jsonl';

function read(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function hasAll(hay, list) {
  return list.every(function (t) { return hay.indexOf(t) >= 0; });
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const cli = read(CLI_REL);
  const rules_ = read(RULES_REL);
  const trace = read(TRACE_REL);
  const wcli = read(WCLI_REL);
  const live = read(LIVE_REL);
  const guard = read(GUARD_REL);
  const gate = read(GATE_REL);
  const std = read('docs/鲁班锁-实施方案标准规范.md');
  const runner = read('regression/run.cjs');
  const own = read('regression/local/cut-retro-loop.cjs');
  const plan = readDocsMd(PLAN_REL, ROOT);

  // ---- 刀 A：一本台账的落刀行（读写全转调临窗） ----
  pass('A1 目标：' + CLI_REL + ' 转调临窗的三个判据（`readJsonl` / `upsertLedger` / `ledgerKey`，从 `tenonrail-plan-retro.cjs` 取）',
    /require\('\.\/tenonrail-plan-retro\.cjs'\)/.test(cli)
      && hasAll(cli, ['readJsonl', 'upsertLedger', 'ledgerKey']));
  pass('A2 目标：落刀行照九字段组装并带 `round` 与 `cut_cost`（⑫ 一行一轮）',
    hasAll(cli, ['round', 'cut_sha', 'window_count', 'samples', 'anchor', 'cut_cost']));
  pass('A3 目标：写出侧与读入侧同键——`prevRows` 不再用 `planSlug` 当件名键，跨刀账走 `readJsonl`',
    /function prevRows\(/.test(cli) && !/prevRows[\s\S]{0,220}execLog\.planSlug\(/.test(cli) && /readJsonl\(/.test(cli));
  pass('A4 目标：`--verify` 把落刀行与件内数字双向对一次、同 key 唯一，且绝不回写 `round` 为写作的行（⑫）',
    /--verify/.test(cli) && /唯一/.test(cli) && /round/.test(cli) && /写作/.test(cli));
  pass('A5 目标：临窗判据缺席时 loud 红（`判据缺席`），禁止本刀自建第二份读写（§打架取舍 ②）',
    /判据缺席/.test(cli) && /typeof [\w.]+\.readJsonl/.test(cli));
  pass('A6 目标：`--ledger-seed` 动作在位（把盘上既有件登记成行并标来源）',
    /--ledger-seed/.test(cli) && /登记既有件/.test(cli));
  pass('A7 保持：全仓只有一本台账路径（临窗定名；禁 `落刀复盘/台账.md` 与 `复盘台账.jsonl`）',
    !/落刀复盘\/台账\.md/.test(cli + rules_ + wcli + guard + gate)
      && !/复盘台账\.jsonl/.test(cli + rules_ + wcli + guard + gate)
      && !fs.existsSync(path.join(ROOT, 'docs/plan-exec/落刀复盘/台账.md'))
      && !fs.existsSync(path.join(ROOT, 'docs/plan-exec/复盘台账.jsonl')));
  pass('A8 保持：本刀不自己打开台账文件（读写只走 `readJsonl`/`upsertLedger`；路径常量只住临窗那一份，`!/会话解析写进两处/` 的台账那一半）',
    !/_台账/.test(cli) && !/耗时复盘\/_台账/.test(rules_));

  pass('A9 目标：每条候选必出一个锚（⑮ 三取法 + 无锚必带 reason），空锚静默＝等于没记账',
    /cutAnchorFor/.test(cli) && /noAnchorReason/.test(cli) && /无锚候选/.test(cli));
  pass('A10 目标：跨刀第二次的 prev 行排除本方案（⑯ 一行一轮之后同方案过滤会命中我自己的写作行＝假第二次）',
    /prevLedgerRow/.test(cli) && !/r\.plan === self/.test(cli));
  pass('A11 目标：本稿点过名的锚写进落刀行的 `处置` 数组（给消费端当已结减项，防同一句锚被抄进每份未来稿）',
    /处置/.test(cli) && /anchor/.test(cli));

  pass('A12 目标：台账 `plan` 用整份 basename、`key` 由 `ledgerKey` 现拼（⑲：光看件名形状不算，现网读入侧还用会剥名的 `planSlug`）',
    /ledgerKey\(planShortName\(planRel\) \+ '\.md'/.test(cli) && !/ledgerKey\([^)]*planSlug/.test(cli));

  pass('A13 目标（审稿次要 5）：seed 行带 `口径：历史件原样`，对照只取 `口径：钉住` 的行 ⇒ 历史口径不许进差值（⑦）',
    /历史件原样/.test(cli) && /钉住/.test(cli) && /prevLedgerRow/.test(cli));
  pass('A14 目标（审稿次要 8）：`--write` 与临窗不同轮，且 upsert 前 readJsonl 一次、同 key 数字未变则跳过（幂等，不做文件锁）',
    /幂等|跳过/.test(cli) && /readJsonl\(/.test(cli) && /upsertLedger\(/.test(cli));

  // ---- 刀 B：两列四档 ----
  pass('B1 目标：specLockIndex 解析规范 §6 表末列「闸：…」得 §号→闸名集合（不新建名单件）',
    /function specLockIndex\(/.test(rules_));
  pass('B2 目标：真跑 specLockIndex 能从现网规范解析出至少 3 个 §号且含 §4.2-639',
    (function () {
      try {
        const m = require('../../scripts/lib/tenonrail-retro-rules.cjs');
        if (typeof m.specLockIndex !== 'function') return false;
        const idx = m.specLockIndex(ROOT) || {};
        return Object.keys(idx).length >= 3 && String((idx['§4.2-639'] || []).join(' ')).indexOf('cut-retro-evolve') >= 0;
      } catch (e) { return false; }
    })());
  pass('B3 目标：绿证据带结构与命令（不再只回套件名字符串）',
    /套件: /.test(cli) && /命令: /.test(cli) && /结果: /.test(cli));
  pass('B4 目标：`锁位` 列取值出台（并含 `无锚候选` 与 `处置`），不与临窗档位词撞名（⑬⑮⑰）',
    hasAll(rules_, ['锁绿仍红', '锁未跑', '无锁位', '锁位不明', '无锚候选']) && /function lockColumn\(/.test(rules_));
  pass('B5 目标：真跑 escalate 两列——`第二次` 取 knifeHit 返回值、`锁位` 取 lockColumn，命中即 `建议起规范条`',
    (function () {
      try {
        const m = require('../../scripts/lib/tenonrail-retro-rules.cjs');
        if (typeof m.escalate !== 'function' || typeof m.ruleTable !== 'function') return false;
        const t = m.ruleTable(ROOT, '2026-10-17a', 'docs/x.md');
        const idx = typeof m.specLockIndex === 'function' ? m.specLockIndex(ROOT) : {};
        const runs = [{ 套件: 'ship-spec-lock', 命令: 'node regression/run.cjs local --only=ship-spec-lock', 结果: 'all passed' }];
        const row = [{ 类: '未分类', 字样: '[FAIL] 某条（规范 §4.2-639）', 笔次: 'aaaaaaa' }];
        const hit = m.escalate(row, [], t, runs, idx, null, null);
        const miss = m.escalate(row, [], t, [], idx, null, null);
        if (typeof m.LOCK_GREEN_RED !== 'string' || typeof m.LOCK_NOT_RUN !== 'string') return false;
        return !!hit.length && hit[0].锁位 === m.LOCK_GREEN_RED && miss.length && miss[0].锁位 === m.LOCK_NOT_RUN;
      } catch (e) { return false; }
    })());
  pass('B6 目标：落刀 CLI 的 `第二次` 列只取 `knifeHit` 的返回值，不在 CLI 里重写窗口或指纹匹配（判据一处，归 lib）',
    /knifeHit\(/.test(cli) && !/function knifeHit\(/.test(cli) && !/windowOverlap\([\s\S]{0,60}redFp/.test(cli));
  pass('B7 真跑（含缺席分支）：lib 有 knifeHit 就验两行为（重叠⇒候选、分开且同指纹⇒锁未覆盖）；没有就要求本刀 `判据缺席` 红枝',
    (function () {
      try {
        const m = require('../../scripts/lib/tenonrail-session-trace.cjs');
        if (typeof m.knifeHit === 'function' && typeof m.redFp === 'function') {
          const fp = m.redFp('[FAIL] gate 缺成本件 docs/a.md（笔 88ce8875）');
          const w = { from: '2026-10-17T00:00:00.000Z', to: '2026-10-17T02:00:00.000Z' };
          const far = { from: '2026-10-17T05:00:00.000Z', to: '2026-10-17T06:00:00.000Z' };
          return m.knifeHit([fp], '[FAIL] gate 缺成本件 docs/b.md（笔 0dcef652）', w, w) === '候选'
            && m.knifeHit([fp], '[FAIL] gate 缺成本件 docs/b.md（笔 0dcef652）', w, far) === '锁未覆盖';
        }
        return /判据缺席/.test(cli);
      } catch (e) { return /判据缺席/.test(cli); }
    })());
  pass('B8 真跑（含缺席分支）：lib 有 redFp 就验"同坑换 SHA 与行号仍是同一指纹"（⑥ 反面）；没有就要求本刀 `判据缺席` 红枝',
    (function () {
      try {
        const m = require('../../scripts/lib/tenonrail-session-trace.cjs');
        if (typeof m.redFp === 'function') {
          return m.redFp('[FAIL] gate：缺成本件 docs/a.md（笔 88ce8875）第 3 次')
            === m.redFp('[FAIL] gate：缺成本件 docs/b.md（笔 0dcef652）第 9 次');
        }
        return /判据缺席/.test(cli);
      } catch (e) { return /判据缺席/.test(cli); }
    })());
  pass('B12 目标：真跑 specLockIndex 分两态（表读不到⇒ok:false；有行无闸⇒ok:true 且该号空），lockColumn 据此出 `锁位不明`／`无锁位`（⑳）',
    (function () {
      try {
        const m = require('../../scripts/lib/tenonrail-retro-rules.cjs');
        if (typeof m.lockColumn !== 'function' || typeof m.specLockIndex !== 'function') return false;
        const r = m.specLockIndex(path.join(require('os').tmpdir(), 'no-such-root-') + Date.now());
        if (!r || r.ok !== false) return false;
        const lk = { spec: '§4.2-639', 锁: 'cut-retro-evolve' };
        return m.lockColumn(lk, { idx: {}, ok: false }, []) === '锁位不明'
          && m.lockColumn(lk, { idx: { '§4.2-639': [] }, ok: true }, []) === '无锁位';
      } catch (e) { return false; }
    })());
  pass('B13 目标：真跑 runs 结构体（同锁跑绿仍出⇒`锁绿仍红`；跑过但没绿或没跑⇒`锁未跑`），退化成套件名数组就判不中（㉑）',
    (function () {
      try {
        const m = require('../../scripts/lib/tenonrail-retro-rules.cjs');
        if (typeof m.lockColumn !== 'function') return false;
        const lk = { spec: '§4.2-639', 锁: 'x' };
        const lock = { idx: { '§4.2-639': ['cut-retro-evolve'] }, ok: true };
        const green = [{ 套件: 'cut-retro-evolve', 命令: 'node regression/run.cjs local --only=cut-retro-evolve', 结果: 'all passed' }];
        const notGreen = [{ 套件: 'cut-retro-evolve', 命令: 'x', 结果: 'suite FAIL' }];
        return m.lockColumn(lk, lock, green) === '锁绿仍红'
          && m.lockColumn(lk, lock, notGreen) === '锁未跑'
          && m.lockColumn(lk, lock, ['cut-retro-evolve']) === '锁未跑';
      } catch (e) { return false; }
    })());
  pass('B14 目标（⑳ 的误伤面）：真跑 specLockIndex——规范多一行 §4.2 仍 ok:true，只有表头四列名对不上才 ok:false（本刀自己加 §4.2-641 那一笔不得把全部锁位打成 锁位不明）',
    (function () {
      try {
        const m = require('../../scripts/lib/tenonrail-retro-rules.cjs');
        if (typeof m.specLockIndex !== 'function') return false;
        const os = require('os');
        const mk = function (name, lines) {
          const dir = fs.mkdtempSync(path.join(os.tmpdir(), name));
          fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
          fs.writeFileSync(path.join(dir, 'docs', '鲁班锁-实施方案标准规范.md'), lines.join('\n'), 'utf8');
          return dir;
        };
        const head = '| # | 漏因 | 上次实例（须打开才写） | 规则 |';
        const row = (n) => '| ' + n + ' | **x** | y | 闸：' + B + 'cut-retro-evolve' + B + '；' + B + 'ship-spec' + B + ' §4.2-' + n + ' |';
        const many = mk('lock-many-', [head, '|---|---|---|---|', row(639), row(640), row(641), row(642)]);
        const bad = mk('lock-bad-', ['| # | 漏因 | 规则 |', '|---|---|---|', row(639)]);
        return m.specLockIndex(many).ok === true && !!m.specLockIndex(many).idx['§4.2-639']
          && m.specLockIndex(bad).ok === false;
      } catch (e) { return false; }
    })());
  pass('B9 目标：`isGateRedLine` 只住 ' + TRACE_REL + ' 并导出，落刀 CLI 改转调（不留第二份）',
    /function isGateRedLine\(/.test(trace) && /isGateRedLine: isGateRedLine|exports\.isGateRedLine/.test(trace)
      && !/function isGateRedLine\(/.test(cli));
  pass('B10 目标（禁旧）：!/把套件名 indexOf 类名当绿证据/（现网那份还在 ⇒ 本条现红，落刀后必须消失）',
    !/String\(g\)\.indexOf\(key\)/.test(rules_));
  pass('B11 保持：现网四个结论词不动（`建议起规范条`/`新坑候选`/`本轮无可吸纳`），本刀只加两列',
    hasAll(rules_, ['建议起规范条', '新坑候选', '本轮无可吸纳']));

  // ---- 刀 C：消费与回验只转调 + 三条形状 ----
  pass('C1 保持（永久）：`checkReady` 与 `checkWeld` 两个函数体此刻（且落刀后始终）没有 consumeLedger（⑪）',
    (function () {
      /* 形参表已加 steps，不再钉死；只锁「两个函数都在、weld 原样转调 ready」。 */
      const weldAt = live.search(/function checkWeld\(/);
      const readyAt = live.search(/function checkReady\(/);
      if (weldAt < 0 || readyAt < 0) return false;
      const weld = live.slice(weldAt, weldAt + 200);
      const ready = live.slice(readyAt, readyAt + 2600);
      return /return checkReady\(md(?:, \w+)?\);/.test(weld)
        && weld.indexOf('consumeLedger') < 0 && ready.indexOf('consumeLedger') < 0;
    })());
  pass('C1b 保持：`--check` 判定枝与 `retroArtifact` 挂载顺序都不动（C-2 站只读不改）',
    !/checkPlanFile[\s\S]{0,4000}?consumeLedger/.test(gate)
      && guard.indexOf('retroArtifact(md, planRel, ROOT, fails)') >= 0
      && guard.indexOf('retroArtifact(md, planRel, ROOT, fails)') < guard.indexOf('cutRetroArtifact')
      && guard.indexOf('cutRetroArtifact') < guard.indexOf('archiveIfLastKnife'));
  pass('C2 保持：本刀不实现第二份消费或复验（rules、落刀 CLI、session-trace 三件都不定义 `consumeLedger`/`adoptReverify`；写作 CLI 是临窗的地盘，本套件不核它）',
    !/function consumeLedger\(|function adoptReverify\(/.test(rules_ + cli + trace));
  pass('C10 目标：三面红的第①面——collect 判据缺席时返回 `{ ok: false, fails: [判据缺席…] }`，`--write` 才走现网那条 exit(1)',
    /fails: \['落刀收尾：判据缺席/.test(cli) && /if \(!r\.ok\)/.test(cli));
  pass('C11 目标：三面红的第③面——已开刀枝把"账没落"与"判据缺席"送进 --cut-guard（翻面门拦得住，不等临窗）',
    /落刀行没落进台账/.test(cli) && /消费判据缺席|判据缺席（闭环半截/.test(cli));
  pass('C3 形状：本稿 §已拍板 有 `上一轮候选处置：` 且逐条点名（第十刀两条候选都在）',
    /上一轮候选处置：/.test(plan) && /采纳：scripts\/lib\/tenonrail-retro-rules\.cjs:83/.test(plan) && /不采纳：他窗归属/.test(plan));
  pass('C4 形状（㉕ 双形合同）：§已拍板 每条采纳锚既给裸形（喂 consumeLedger 的 indexOf）又给反引号形（喂 parseAdoptAnchors 的正则）；不采纳只给裸形',
    (function () {
      const blk = plan.slice(plan.indexOf('上一轮候选处置：'), plan.indexOf('不可违背'));
      const bare = (blk.match(/采纳：(?!`)[A-Za-z0-9_.\/-]+:\d+/g) || []).length;
      const tick = (blk.match(/采纳：`[A-Za-z0-9_.\/-]+:\d+`/g) || []).length;
      return /上一轮候选处置：/.test(plan) && bare >= 1 && tick >= 1 && !/不采纳：`/.test(blk);
    })());
  pass('C4b 禁旧：!/只写单形锚/（只裸形⇒回验采不到锚直接 return；只反引号⇒点名永不命中；两种都是空转）',
    (function () {
      const blk = plan.slice(plan.indexOf('上一轮候选处置：'), plan.indexOf('不可违背'));
      const bare = (blk.match(/采纳：(?!`)[A-Za-z0-9_.\/-]+:\d+/g) || []).length;
      const tick = (blk.match(/采纳：`[A-Za-z0-9_.\/-]+:\d+`/g) || []).length;
      return bare >= 1 && tick >= 1;
    })());
  pass('C5 形状（㉕ 同格合同）：`开刀父提交 = HEAD：` 与短 SHA 必须在同一格——跨格他们的正则取不到父，只红一条泛化的未钉',
    /开刀父提交 = HEAD：[^|\r\n]*`/.test(plan) && !/开刀父提交 = HEAD：\s*\|/.test(plan));
  pass('C6 形状：处置块的锚路径此刻真存在（不许指一个不存在或本刀不会改的文件）',
    (function () {
      const blk = plan.slice(plan.indexOf('上一轮候选处置：'), plan.indexOf('不可违背'));
      const list = (blk.match(/采纳：([A-Za-z0-9_./-]+):\d+/g) || []).map(function (s) { return s.replace(/^采纳：/, '').replace(/:\d+$/, ''); });
      return list.length >= 1 && list.every(function (rel) { return fs.existsSync(path.join(baseFor(ROOT, rel), rel)); });
    })());
  pass('C7 禁旧：!/该指纹本轮不再出现/（吸纳不许留逃生口，临窗第六稿明写不采）',
    !/该指纹本轮不再出现/.test(cli + rules_ + wcli) && !/不再出现/.test(cli));
  pass('C8 禁旧：!/git diff --name-only HEAD(?!\\.\\.)/（本刀不许拿不带父提交的两点写法当复验）',
    !/diff[', ]+[--]{0,2}name-only[', ]+['"]?HEAD['"]?(?!\.\.)/.test(cli + rules_));
  pass('C9 保持：printFlowHint 末段可加台账一句，但前面各段原文一字不动',
    /写作顺序与空骨架/.test(gate) && /落刀前预演跑 node scripts\/tenonrail-plan-preflight\.cjs/.test(gate)
      && /写完本轮方案跑 node scripts\/tenonrail-plan-retro\.cjs/.test(gate));

  // ---- 刀 D：同口径对照 ----
  pass('D1 保持：本刀不碰写作侧那件（㉒）——落刀 CLI 不调 `evolveKeep`、不产 `进化：` 字样，写作侧函数体逐字不动',
    !/evolveKeep/.test(cli) && !/进化：/.test(cli) && /function evolveKeep\(prevMs, nextMs\)/.test(wcli));
  pass('D2 保持：留撤函数体逐字未改（三条原文仍在原位）',
    /if \(!\(prevMs > 0\) \|\| !\(nextMs >= 0\)\) return '无对照';/.test(wcli)
      && /return nextMs < prevMs \? '留' : '撤';/.test(wcli));
  pass('D3 目标：落刀件出对照段（同口径同轮次才比；不齐只写 `无对照（口径不齐）`）',
    hasAll(cli, ['无对照（口径不齐）', '真改码占比', '人钉']) && /round/.test(cli));
  pass('D4 目标：对照取上一行按 `round` 与 `cut_sha` 时刻取，且两轮都得是人钉（禁止"目录里最新那份"与推断窗口当基线，⑦㉔）',
    /上一刀|上一轮/.test(cli) && !/readdirSync\(dir\)[\s\S]{0,200}mtimeMs/.test(cli));

  // ---- 刀 E：门限走盖章三态、既有字母一律不抬 ----
  pass('E1 目标：落刀件打印门限三态并转调 `consumeVer`/`readStamp`（不复制判据）',
    /门限：/.test(cli) && /consumeVer/.test(cli) && /readStamp/.test(cli));
  pass('E2 真跑（含缺席分支）：临窗落了 `consumeVer` 就验三态；没落则要求本刀有 `判据缺席` 红枝（不许静默）',
    (function () {
      try {
        const m = require('../../scripts/tenonrail-plan-retro.cjs');
        if (typeof m.consumeVer === 'function') {
          return m.consumeVer('2026-10-17e', '2026-10-17l') === 'skip'
            && m.consumeVer('2026-10-17l', '2026-10-17l') === 'check'
            && m.consumeVer('2026-10-18a', '2026-10-17l') === 'report';
        }
        return /判据缺席/.test(cli);
      } catch (e) { return /判据缺席/.test(cli); }
    })());
  pass('E3 保持：两处记账门限原值不动（抬它＝把新义务强加给 17e–17l 在途稿，⑧）',
    /const CUT_RETRO_FROM = '2026-10-17d';/.test(cli) && /RETRO_FROM = '2026-10-17c';/.test(wcli));
  pass('E4 目标：规范新增落刀进化闭环条文并同笔抬 `规范规则至：`（新条不抬戳＝级联红）',
    (function () {
      const stamp = (std.match(/规范规则至：([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z]*)/) || [])[1] || '';
      // 旧判据写的是 /^2026-10-(1[7-9][e-z]|…)/，换日到 19 而字母是 a 就误红（字母段假设只对 17 那天成立）。
      // 正解＝按「日不同比日、日同比字母」比下限，别把某一天的字母区间写死进锁里。
      const day = stamp.slice(0, 10), letter = stamp.slice(10);
      const FLOOR = '2026-10-17e';
      const covers = day > FLOOR.slice(0, 10) || (day === FLOOR.slice(0, 10) && letter >= FLOOR.slice(10));
      return /锁绿仍红/.test(std) && /_台账\.jsonl/.test(std) && covers;
    })());

  // ---- 刀 F：预写闸与注册 ----
  pass('F1 目标：本预写闸注册进 regression/run.cjs 的 local 分组',
    /require\('\.\/local\/cut-retro-loop\.cjs'\)/.test(runner));
  pass('F2 自证：本套件含 §逻辑链 必改字面与 §自测回归 目标字面（prevRows / ruleTable / escalate / greenRuns / isGateRedLine / checkReady / retroArtifact / evolveKeep / 无对照 / 规范规则至 / CUT_RETRO_FROM）',
    !!own && hasAll(own, ['prevRows', 'ruleTable', 'escalate', 'greenRuns', 'isGateRedLine', 'checkReady',
      'retroArtifact', 'evolveKeep', '无对照', '真改码占比', '规范规则至', 'CUT_RETRO_FROM', '判据缺席', 'lockColumn', 'runs', 'specLockIndex', '双形', '历史件原样', '同格']));
  pass('F3 自证：真跑解析——本套件转调的六件都能从仓库根 resolve 到（`!/把路径写错的断言当绿/`）',
    (function () {
      const rels = [CLI_REL, RULES_REL, TRACE_REL, WCLI_REL, LIVE_REL, GUARD_REL];
      return rels.every(function (r) {
        try { require.resolve(path.join(ROOT, r)); return true; } catch (e) { return false; }
      });
    })());
  pass('F4 自证：本套件把 §逻辑链/§实现细节/§原句对照/§自测回归 的 28 条反锁逐字节镜像（三处同形）',
    (function () {
      const list = ['!/把套件名 indexOf 类名当绿证据/', '!/为了少报候选改锁位判据/', '!/逐字全等当同一句红/',
        '!/把消费门只挂在翻面门/', '!/把消费门写进 checkReady/', '!/该指纹本轮不再出现/',
        '!/git diff --name-only HEAD(?!\\.\\.)/', '!/新条不抬规范规则至/', '!/console\\.warn\\(/',
        '!/在落刀侧再写一份留撤算法/', '!/拿总分钟判留撤/', '!/用新字母门限追认在途稿/', '!/会话解析写进两处/',
        '!/把路径写错的断言当绿/', '!/注册行缺失/', '!/把「读现网」或「跑邻居套件」算成可删项/', '!/把历史刀回算/',
        '!/把复盘挂进 --check/', '!/无锚候选静默过关/', '!/把本方案自己的行当上一把刀/',
        '!/缺席只写一行不落到闸/', '!/写出一本读入另一本/', '!/回写写作行/', '!/另建第二本台账/', '!/只写单形锚/', '!/return \\{ ok: true \\}/'];
      return list.every(function (t) { return own.indexOf(t) >= 0; });
    })());

  // ---- 契约：现网既有面一字不改 ----
  pass('契约：第十刀三道挂载与两类挂载红枝仍在（retroArtifact / cutRetroArtifact / 两个 catch）',
    hasAll(guard, ['retroArtifact', 'cutRetroArtifact', 'catch (eRetro)', 'catch (eCut)']));
  pass('契约：翻面门五类既有红枝仍在（need-product-list / gate-list-missing / 精确实现 / 病毒库 / 归档）',
    hasAll(guard, ['need-product-list', 'gate-list-missing', '精确实现', '病毒库', 'archiveIfLastKnife']));
  pass('契约：落刀侧两件里不出现临窗那把的判据定义（`readJsonl`/`knifeHit`/`consumeLedger`/`upsertLedger` 只在写作侧或 session-trace，落刀侧只转调 ⇒ 谁先落都不必抢名）',
    !/function readJsonl\(|function knifeHit\(|function consumeLedger\(|function upsertLedger\(/.test(cli + rules_));
  pass('契约：临窗那把已落地的一面未被本刀动（resolveWindow 与窗口口径行还在）',
    /function resolveWindow\(root, recs, planRel\)/.test(wcli) && /窗口口径：方案名/.test(wcli));
  pass('契约：会话判据四处仍在并被现网转调（resultOf / isRecordList / costByKind / classifyFail）',
    hasAll(trace, ['function resultOf(', 'function isRecordList(', 'function costByKind(', 'function classifyFail(']));
  pass('契约：`pitNames` 词典未被本刀改动来"让档位好看"（仍 22 条）',
    (function () {
      try { return require('../../scripts/lib/tenonrail-plan-harden.cjs').pitNames('2026-10-17a').length === 22; } catch (e) { return false; }
    })());
  pass('契约：两份既有成本件与两份既有写作件真读得到（本刀拿它们当 seed 样本，不回算）',
    fs.existsSync(path.join(ROOT, 'docs/plan-exec/落刀复盘/鲁班锁-写方案耗时复盘自迭代实施方案.md'))
      && fs.existsSync(path.join(ROOT, 'docs/plan-exec/落刀复盘/鲁班锁-落刀自迭代进化实施方案.md'))
      && fs.existsSync(path.join(ROOT, 'docs/plan-exec/耗时复盘/鲁班锁-写方案耗时复盘自迭代实施方案.md'))
      && fs.existsSync(path.join(ROOT, 'docs/plan-exec/耗时复盘/鲁班锁-落刀进化闭环实施方案.md')));
  pass('契约：三把邻居判据仍被现网转调（harden / lock-registry / shell-version）',
    /tenonrail-plan-harden/.test(rules_) && /tenonrail-lock-registry/.test(rules_) && /tenonrail-shell-version/.test(rules_));
  pass('契约：本刀不改产品面（清单为无；产品目录里不含台账与消费门字样）',
    !/上一轮候选处置|consumeLedger|_台账/.test(read('content/js/tenonrailHomePageLoad.js')));

  // ---- 禁旧（保持断言，命中即红） ----
  pass('禁旧：!/escalate 单次出现即升格/（第二次判据取上一把刀行且窗口不重叠）',
    !!rules_ && !/function escalate\([\s\S]{0,200}?return true/.test(rules_) && /knifeHit|prev/.test(rules_ + cli));
  pass('禁旧：!/console\\.warn\\(/ 与 !/return \\{ ok: true \\}/（缺账与缺席两枝只 push 红）',
    !/console\.warn\(/.test(cli + rules_) && !/return \{ ok: true \}/.test(rules_)
      && !/consumeLedger[\s\S]{0,900}?return \{ ok: true \}/.test(cli));
  pass('禁旧：!/把历史刀回算/（本刀不替第九刀第十刀补账：CLI 无写死历史笔次）',
    !/bad5bfbb|e4df5668/.test(cli));
  pass('禁旧：!/在落刀侧再写一份留撤算法/ 与 !/拿总分钟判留撤/',
    !/'留' : '撤'/.test(cli) && !/无对照[\s\S]{0,60}变[快慢]/.test(cli));
  pass('禁旧：!/把「读现网」或「跑邻居套件」算成可删项/（真跑夹具与 resolve 是本套件自身义务）',
    /require\.resolve\(/.test(own) && /escalate\(/.test(own) && /knifeHit\(/.test(own) && /readJsonl/.test(own));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'cut-retro-loop', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
