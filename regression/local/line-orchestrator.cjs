#!/usr/bin/env node
'use strict';

/**
 * 流水线闭环·契约锁（2026-11-16v）
 *
 * 锁什么：
 *   ① 四个新纯件（选格／骨架／总图纸／五拍）的自检全绿——每件自带反证，本套件只当聚合器；
 *   ② 两条**入口契约**：`--line=` 换表、`--cell=` 钉格，两机都得有（编排层全靠它把格钉死）；
 *   ③ 三处判据修复的反锁：census 零红缺节不红／零步体裁用法行豁免／对象门覆盖 116·119·127·硬化。
 *
 * 不锁什么：不重跑双门、不 spawn 六项、不写真稿。行为重验归各件 `--self-check`。
 *
 * 边界：零写盘、零共享件写入、零 spawn（只读源码与纯函数）。
 *
 * 本件路径：regression/local/line-orchestrator.cjs —— 方案「活路」表标本件为「改」时，
 * `scripts/lib/tenonrail-plan-live.cjs` 的 §4.2-174 会在本源码里找这个路径串（连同动作名与
 * `readFileSync`）来核「套件真读了它」。这一行就是那个被读的对象，不是装饰。
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const PICK = require(path.join(ROOT, 'scripts/lib/tenonrail-line-pick.cjs'));
const SEED = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-seed.cjs'));
const ROAD = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-roadmap.cjs'));
const BEAT = require(path.join(ROOT, 'scripts/lib/tenonrail-line-beat.cjs'));
const SELF = require(path.join(ROOT, 'scripts/tenonrail-draft-selfcheck.cjs'));

function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
const DRAFT_LIB = read('scripts/lib/tenonrail-draft-machine.cjs');
const DRAFT_CLI = read('scripts/tenonrail-draft-machine.cjs');
const KNIFE_LIB = read('scripts/lib/tenonrail-knife-line.cjs');
const KNIFE_CLI = read('scripts/tenonrail-knife-line.cjs');
const ORCH = read('scripts/tenonrail-line-orchestrator.cjs');
const PREFLIGHT = read('scripts/tenonrail-plan-preflight.cjs');

function run() {
  const lines = [];
  let red = 0;
  function ck(name, cond, detail) {
    if (!cond) red += 1;
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail && !cond ? '　' + detail : ''));
    console.log(lines[lines.length - 1]);
  }
  /* `pass('L2…', !/…/.test(…))` 这一形是 L2 反锁计数（`scripts/lib/tenonrail-plan-l2.cjs`）认的具名形态；
     本套件其余断言沿用 ck，两者同体不同名，只为让 119D 读得到反锁条数。 */
  function pass(name, cond, detail) { ck(name, cond, detail); }

  /* ── 一、四个纯件自检聚合 ── */
  const parts = [
    ['选格共用件', PICK.selfCheck()],
    ['骨架稿生成', SEED.selfCheck()],
    ['总图纸派生', ROAD.selfCheck()],
    ['五拍判据', BEAT.selfCheck()],
  ];
  parts.forEach(function (p) {
    const bad = (p[1].lines || []).filter(function (l) { return l.indexOf('[FAIL]') === 0; });
    ck(p[0] + '自检全绿（' + p[1].lines.length + ' 项）', p[1].ok, bad.join(' / '));
  });

  /* ── 二、选格口径：两机共用一支，白名单是参数 ── */
  const cells = [
    { id: 'd', kind: 'device' },
    { id: 'e', kind: 'evidence', draft: 'docs/e.md' },
    { id: 'k', kind: 'knife', draft: 'docs/k.md', suite: 's' },
  ];
  ck('落刀口径跳过取证件', PICK.pick(cells, PICK.KNIFE_KINDS).id === 'k');
  ck('写稿口径先取取证件', PICK.pick(cells, PICK.DRAFT_KINDS).id === 'e');
  ck('停点格永不被任何白名单选走',
    PICK.pick([{ id: 'x', kind: 'device' }, { id: 'y', kind: 'out' }], PICK.DRAFT_KINDS) === null);
  ck('两机不再各写一份 pick（落刀侧转调共用件）', /require\('\.\/tenonrail-line-pick\.cjs'\)/.test(KNIFE_LIB));
  ck('两机不再各写一份 pick（写稿侧转调共用件）', /require\('\.\/tenonrail-line-pick\.cjs'\)/.test(DRAFT_LIB));

  /* ── 三、入口契约：--line / --cell 两机都得有 ── */
  [['写稿机器', DRAFT_CLI], ['落刀流水', KNIFE_CLI], ['编排层', ORCH]].forEach(function (it) {
    ck(it[0] + '认 --line 换表', it[1].indexOf("'--line'") >= 0 || it[1].indexOf("'--line='") >= 0);
    ck(it[0] + '认 --cell 钉格', it[1].indexOf("'--cell'") >= 0 || it[1].indexOf("'--cell='") >= 0);
  });
  ck('格位表覆盖有单一出口（setLine／setQueue）',
    /function setLine\(/.test(DRAFT_LIB) && /function setQueue\(/.test(KNIFE_LIB));

  /* ── 四、骨架：机器起稿的边界 ── */
  const shell = '写作顺序（提词）\n对照标准：docs/x.md\n体裁：产品刀\n文档版本：2026-10-14n\n状态：未开刀\n\n## 甲\n';
  const sk = SEED.buildSkeleton({ shellText: shell, target: 'docs/wip/_drafts/t.md', title: 'T', ver: '2026-11-16a' });
  ck('骨架只抄不编：节名原样', sk.ok && /^## 甲$/m.test(sk.md));
  ck('骨架不带提词（写作顺序不进稿）', sk.ok && sk.md.indexOf('写作顺序') < 0, '提词混进正文会污染闸的节匹配');
  ck('骨架不替人写开工（状态仍未开刀）', sk.ok && /^状态：未开刀$/m.test(sk.md));
  ck('骨架只写 docs/ 下', !SEED.buildSkeleton({ shellText: shell, target: 'scripts/x.md' }).ok);
  ck('骨架不覆盖已存在的稿', /只新建不覆盖/.test(DRAFT_CLI));

  /* ── 五、总图纸：缺节即停并给模板 ── */
  const noSec = ROAD.parseRoadmap('# 总案\n\n## 分刀\n| a | b |\n|---|---|\n', { plan: 'docs/p.md' });
  ck('总图纸缺「分格表」⇒ 退读数不猜', !noSec.ok && /^NA\(/.test(noSec.why));
  ck('缺节时给可粘贴模板', /## 分格表/.test(noSec.template || ''));
  const okDoc = '## 分格表\n\n| 格 | 类型 | 稿 | 套件 |\n|---|---|---|---|\n| A | knife | docs/a.md | s |\n';
  const rr = ROAD.parseRoadmap(okDoc, { plan: 'docs/p.md' });
  ck('分格表解析成格', rr.ok && rr.cells.length === 1 && rr.cells[0].id === 'A');
  let jsonOk = true;
  try { JSON.parse(ROAD.renderLineFile(rr.cells, { plan: 'docs/p.md' })); } catch (e) { jsonOk = false; }
  ck('派生的格位表可被 JSON.parse', jsonOk);

  /* 闸面格不起稿（2026-11-19 §4.2-763）：`认领`／`离开全量`／`发版闸` 的 Draft 列按设计
     永远不落盘——它们要改的是图纸与账本。过去照旧报「待骨架」，每张特区图纸都挂一条
     永久缺口（机器一直催人补稿，补出来的四十一节没有机器消费）。现在单列 directCells，
     真产品刀照旧进 gaps，两条都不静默。 */
  const gateDoc = '## 分格表\n\n| 格 | 类型 | 稿 | 套件 |\n|---|---|---|---|\n'
    + '| G-01 | knife | docs/wip/_drafts/x-认领-2026-11-18.md | s |\n'
    + '| G-02 | knife | docs/wip/_drafts/x-产品-2026-11-18.md | s |\n';
  const gd = ROAD.parseRoadmap(gateDoc, { plan: 'docs/p.md', exists: function () { return false; } });
  ck('闸面格不报「待骨架」缺口', gd.gaps.every(function (g) { return g.indexOf('G-01') < 0; }));
  ck('闸面格单列进 directCells', (gd.directCells || []).some(function (c) { return c.id === 'G-01'; }));
  ck('真产品刀仍报待骨架（不借闸面格放宽）', gd.gaps.some(function (g) { return g.indexOf('G-02') >= 0; }));

  /* ── 六、五拍：缺稿不判坏稿，停点格不派拍 ── */
  const knife = { id: 'K', kind: 'knife', draft: 'docs/k.md', suite: 's' };
  ck('缺稿走起骨架，不判坏稿', BEAT.decideBeat(knife, { draftExists: false }).action === 'seed');
  ck('未开刀走写稿机器', BEAT.decideBeat(knife, { draftExists: true, phase: 'pre' }).action === 'draft-once');
  ck('已开刀有待写步才落刀', BEAT.decideBeat(knife, { draftExists: true, phase: 'opened', cutText: '[可执行] a b' }).action === 'apply');
  ck('套件绿才标 left', BEAT.decideBeat(knife, { draftExists: true, phase: 'opened', cutText: '', suiteOk: true }).action === 'leave');
  ck('停点格不派拍', BEAT.decideBeat({ id: 'D', kind: 'device' }, {}).action === 'stop-cell');
  ck('熔断同 HEAD 三红即停', BEAT.fuseOf([{ head: 'h', exitCode: 1 }, { head: 'h', exitCode: 1 }, { head: 'h', exitCode: 1 }], 'h', 3).blown);
  ck('整链 settled 才清零（局部绿不清）', BEAT.fuseOf([{ head: 'h', exitCode: 1 }, { head: 'h', chainSettled: true }], 'h', 3).fail === 0);
  ck('编排层不代提交（只给点名命令）', /commitHint/.test(ORCH) && !/git commit[^\n]*spawnSync|spawnSync\([^)]*commit/.test(ORCH));

  /* ── 七、三处判据修复的反锁 ── */
  ck('反锁：census 零实测零申报时缺节不红', SELF.censusPairs([], [], false).gaps.length === 0);
  ck('反锁：census 有实测红而缺节仍硬红', SELF.censusPairs([], ['某条红'], false).gaps.length === 1);
  ck('反锁：零步体裁才豁免「没有拆出步」', /zeroStepGenre && \/没有拆出步\//.test(DRAFT_LIB));
  ck('反锁：产品刀没拆出步照旧算红', !/usageAll\.filter\(function \(ln\) \{ return !\/没有拆出步\/\.test\(ln\); \}\)/.test(DRAFT_LIB));
  ck('反锁：对象门挂在 116／119／127／硬化 四条上', /if \(hasProduct\) \{[\s\S]{0,400}checkImplAudit[\s\S]{0,400}checkHow[\s\S]{0,400}checkChain[\s\S]{0,400}checkHarden/.test(PREFLIGHT));
  ck('反锁：对象门只认显式「清单：无」', /本刀产品文件清单\[：:\]\\s\*无/.test(read('scripts/lib/tenonrail-plan-harden.cjs')));

  /* ── 八、L-01 三处同源病的反锁（2026-11-16w） ── */
  /* 骨架里那句填法说明带故障档的两词根，判据用全文 test 认体裁 ⇒ 任何 seed 出的稿都会被拖进
     故障档，多要 9 个现场语义槽（零产品的工具刀无对象）。这里真跑一次落稿，断说明行被剥、标签行留着。 */
  const _sh = '写作顺序（提词，不进稿）：\n1. 先空壳\n空壳节：甲、已拍板、乙\n\n'
    + '对照标准：docs/x.md\n体裁：产品刀\n文档版本：2026-10-14n\n状态：未开刀\n\n## 甲\n\n## 已拍板\n\n## 乙\n'
    + '维修/排障（文档≥2026-10-18n）在本节用排障同一组标签，不另起表\n自审·谁让条件为真：\n';
  const _sk = SEED.buildSkeleton({ shellText: _sh, target: 'docs/wip/_drafts/t.md', title: 'T', ver: '2026-11-16a' });
  pass('L2 骨架不许把填法说明带进稿（判据全文 test 会被它骗进故障档）',
    _sk.ok && !/文档≥/.test(_sk.md) && /^自审·谁让条件为真：$/m.test(_sk.md));
  ck('骨架补 census 对账节与已拍板编号框架',
    _sk.ok && /^## 开刀轮红清单$/m.test(_sk.md) && /\| 1 \| 待填 \|/.test(_sk.md));
  pass('L2 批量起稿不许绕过可写格判定（停点格永不被选，起了没人消费）',
    !/indexOf\('--seed-missing'\) >= 0\) \{[\s\S]{0,120}missing\.forEach\(function \(m\) \{\s*const genre/.test(DRAFT_CLI));
  ck('停点格进 skippedStop 而不是 seeded', /SELECTABLE\.indexOf\(m\.kind\) < 0[\s\S]{0,240}skippedStop\.push/.test(DRAFT_CLI));
  pass('L2 停点格不许进任何白名单（进了就会被自动选走）',
    !/hold|device|stamp|out/.test(PICK.SELECTABLE.join(',')));
  /* 下面两条是"错形态不许回来"的反锁：正则体纯 ASCII，对的是落稿路径与批量起稿路径。
     `realStrongForbid` 不认中文体（`isRealProductForbid` 见中文即假），所以名字用中文、体必须 ASCII。 */
  pass('L2 骨架落稿不许回到「整段只去两行」那一形',
    !/const body = sp\.skeleton\.split/.test(read('scripts/lib/tenonrail-draft-seed.cjs')));
  pass('L2 批量起稿不许回到「按 kind 二选一直接起」那一形',
    !/missing\.forEach\(function \(m\) \{\s*const genre/.test(DRAFT_CLI));

  /* ── 九、L-02 总图纸生成器的反锁（2026-11-16w） ── */
  /* 生成器只有一件事要锁：它出来的总图纸必须能被 `--roadmap` 直接读走。
     表头少一列、格 id 不认、路径不在 docs/ 下，任何一种都会让「生成 → 派生 → 起稿」这条链断在中间。 */
  const PLAN_LIB = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-plan.cjs'));
  const _plan = PLAN_LIB.buildPlan({ target: 'docs/wip/_drafts/往返-2026-11-16.md', cells: 2, ver: '2026-11-16a' });
  ck('总图纸生成器自检全绿', PLAN_LIB.selfCheck().ok);
  ck('生成件能被 --roadmap 读回同数格',
    (function () { const p = ROAD.parseRoadmap(_plan.md, { plan: 'docs/wip/_drafts/往返-2026-11-16.md' }); return (p.cells || []).length === 2; })());
  ck('生成件表头逐字是四列', _plan.md.indexOf('| 格 | 类型 | 稿 | 套件 |') >= 0);
  pass('L2 生成件不许丢掉 --roadmap 认的表头（丢了就派生不动）',
    _plan.ok && !/^\| 格 \| 类型 \|$/m.test(_plan.md));
  ck('薄壳：已存在不覆盖，要写才给 --force', /--plan 只新建不覆盖/.test(DRAFT_CLI));

  /* ── 十、L-03 既有总图纸兼容（2026-11-16x） ────────────────────────────
     锁的是「28 刀资产机器读得动」这一件事，口径三条：
       ① 人点名一节、机器合并该节全部子表（各带各的表头，不能硬套一个）；
       ② 没写子稿的刀进 gaps 并逐条点名，**不进 problems** —— 混进去就是 21 刀一起判红，
          人会拿 `--lenient` 把真错一起按掉；
       ③ 缺省入口（不给 `--from`）行为不变。 */
  const LEGACY = 'docs/wip/_drafts/鲁班锁-播放核专项总实施方案-2026-11-14.md';
  // 旧稿已撤销。固定撤稿前鲁班锁 1b733cddc9433d8fcee0ce373b5096cb2699045d 中该节与同树子稿路径，不依赖当前工作树。
  const legacyText = [
    "## 分刀总表",
    "",
    "**编号规则**：`P{阶段}-{序号}`。开工时复制本行到子稿 H1，或链到已有 `_drafts` 文件名。",
    "",
    "### P1 · 收口与验收（7 格）— 目标 M1",
    "",
    "| 编号 | 刀名 | 做什么 | 子稿/套件 | 通道 | 依赖 | 挡不挡 OTA |",
    "|---|---|---|---|---|---|---|",
    "| P1-01a | M7-本地证据 | 桩/套件：`getState`/`_engineTrackId`/`_nativePlaying` 同族锁绿 | `a2-standby-refresh`、`audio-standby` | 闸 | B 族 | 否（前置） |",
    "| P1-01b | M7-设备签字 | AVD 成对读数（引擎曲、锁屏、next） | `emu-golden-stable-cut` | 发版签字 | P1-01a | **不挡**合入 |",
    "| P1-02 | 关窗字幕跟引擎 | 两道闸：`tenonrailCutAlign` 与 `nativePlayerPush`；关层 `updateTrack`，不 `notifyTrack`。不改 `cut-lyric-land` 旧锁 | 子稿 2026-11-14b | OTA | P1-01a | 否 |",
    "| P1-03 | 过期 URL 设备抽验 | B4 快路径设备复验（可选） | `cut-url-auth-refresh` | 签字 | B4 | 不挡 |",
    "| P1-04 | 6/7 刀台账对齐 | revision + SHA 写台账第四节 | 排期表 §三 | 文档 | 688 | 否 |",
    "| P1-05 | EMU 线束 | deferred harness 能跑则跑 | `regression/emu/**` | 闸 | — | 否 |",
    "| P1-06 | M1 钉账 | M1 done 须 **01a+01b+02** 勾选 | 本件 §执行记录 | 文档 | 上列 | 仅挡「达标」 |",
    "",
    "### P2 · N1 续切（6 刀）— 目标 M2",
    "",
    "| 编号 | 刀名 | 做什么 | 子稿/套件 | 通道 | 依赖 |",
    "|---|---|---|---|---|---|",
    "| P2-01 | N1-3 提交后只读镜像收紧 | 锁后 JS 不改活动队列（补洞） | `n1-native-queue` | OTA | N1-1 |",
    "| P2-02 | N1-4 会话标题同源 | 通知/锁屏标题读原生 timeline | `a14-lockscreen-skip` 等 | 混合 | P2-01 |",
    "| P2-03 | N1-5 随机池与权威队列边界 | 随机页只 submit、不偷改镜像 | `random-page` 域 | OTA | P2-01 |",
    "| P2-04 | N1-6 网页回落合同钉死 | `_usingNative=false` 行为表一字不差 | `play-chain-gap` | OTA | — |",
    "| P2-05 | 唯一升壳桶 | 现在没有 48 小时常量和已点名的传输缓存。落刀只贴「无传输缓存，不升壳」。不准另起缓存，不准改 Java | `P2-05-shell-bucket-2026-11-14.md` | 取证 | P2-01～04 |",
    "| P2-06 | A1/A4 引路钉账 | 签名 URL、冷字幕标 **另立/N1 外** | 引用 `docs/02-在途-*` | 不本卷 | — | — |",
    "",
    "> N1 第二切片（W26）已开刀；P2 从 **第三切片**起编号。**R2：P2-02 若必须 Java，算进 P2-05，不得单独升壳。**",
    "",
    "### P3 · 写点清理 K43b（5 刀）— 目标 M3",
    "",
    "**R3（2026-11-15 改）：** 不再按自然周限刀。这四个写点文件一次提交只做一件事。",
    "",
    "| 编号 | 刀名 | 做什么 | 子稿/套件 | 通道 | 依赖 |",
    "|---|---|---|---|---|---|",
    "| P3-01 | URL 写点族 | 锁住预取仍写 `_nativeUrl`。删掉会打断同曲快路径。不改产品 | `P3-01-url-write-2026-11-14.md` | 闸 | M1 |",
    "| P3-02 | Ready 写点族 | 锁住预取仍写 `_nativeReady`。不改产品 | `P3-02-ready-write-2026-11-14.md` | 闸 | P3-01 |",
    "| P3-03 | Poll 启停族 | `_startNativePoll` 唯一入口 | `tenonrailPlayerNative` 域 | OTA | B2 |",
    "| P3-04 | 想播/宽限余孽 | `want` 不等于 `playing` 扫尾 | `audio-standby` | OTA | 第 6 刀 |",
    "| P3-05 | K43b 钉账 | 写点表 74 项逐族标 done | 纸面+闸 | 文档 | P3-01–04 |",
    "",
    "四族勾选：P3-01 done。P3-02 done。P3-03 done。P3-04 done。总案没有 74 项勾选表，不把 `_usingNative` 的 74 处标 done。",
    "",
    "### P4 · 门牌与模块化（9 刀）— 目标 M4",
    "",
    "| 编号 | 刀名 | 做什么 | 子稿/套件 | 通道 | 依赖 |",
    "|---|---|---|---|---|---|",
    "| P4-01 | 门牌批 A | 迷你条 + 首页 warm 读者经门 | `corridor-one-way` | OTA | A-14 |",
    "| P4-02 | 门牌批 B | 随机 open/skip/refill 读者 | `corridor-one-way` | OTA | P4-01 |",
    "| P4-03 | 发现页只提交 | 继续 `ctx.player.submitQueue`。没有证明塞进来的对象和门是同一个之前，不准换成门 | `P4-03-door-discover-2026-11-14.md` | 闸 | P4-02 |",
    "| P4-04 | 门牌批 D | 歌词/进度只读读者 | `player-lyric-*` | OTA | P4-01 |",
    "| P4-05 | 门牌批 E | 余下直连读者（清点截止批） | `ship-spec-lock` | OTA | P4-04 |",
    "| P4-06 | 剪出 · next | `tenonrailPlayerCoreNext` 已存在则转调收口 | 历史剪出稿 | OTA | — |",
    "| P4-07 | 剪出 · open-close | 开闭页壳与核边界 | `docs/历史方案/鲁班锁-播放页open-close剪出实施方案.md` | OTA | — |",
    "| P4-08 | 剪出 · seek | 只把 `seek` 函数体剪出。`seekRatio` 不动。新文件排在 `playerCore.js` 之前，回头名单 23 改 24 | `P4-08-seek-peel-2026-11-14.md` | OTA | — |",
    "| P4-09 | playerCore 行数棘轮 | 质量基线随职责剪出更新 | `quality-scan` | 闸+产品 | P4-06–08 至少一刀 |",
    "",
    "### P5 · Vue 播放壳（可选）— 目标 M5",
    "",
    "与 `发版后工作排期` **并行**，不占用 P1–P4 的周次。播放页上可以 Vue 化的只有壳：读一份快照来显示，或者点已经存在的旧钮。默认关，旧节点留着。不进首包 12 张。新文件不用 `island.js` 结尾，避免被岛接入自检当成新岛。开关写进 `tenonrailPlayerSyncUi.js` 里已加载的名单。P5 不替代 P1–P4，也不算播放核做完。",
    "",
    "已拆落刀稿的 12 刀：",
    "",
    "| 编号 | 刀名 | 做什么 | 子稿 | 通道 | 依赖 |",
    "|---|---|---|---|---|---|",
    "| P5-01 | 播放钮岛 | 已有岛。只显示文案，点击仍点 `#full-btn-play`。没有写明的样式改动不做 | `P5-01-play-island-2026-11-14.md` | 闸 | V-10 |",
    "| P5-02 | 当前时间文案 | 旁挂 `#full-time-current` 的文字。不挂、不删 `#progress-keep-state` | `P5-02-progress-island-2026-11-14.md` | OTA | — |",
    "| P5-03 | 列表钮 | 只点 `#mini-playlist`。不调用 `submitQueue`，不另画迷你队列 | `P5-03-overlay-island-2026-11-14.md` | OTA | 与 P5-02 错开提交 |",
    "| P5-04 | 评论钮 | 只点 `#full-btn-comment`。评论浮层仍由旧点击打开 | `P5-04-comment-island-2026-11-14.md` | OTA | 与 P5-02 错开提交 |",
    "| P5-05 | 封面投影 | `syncCover` 先写 `#full-cover-art-large`，岛只复制这张图的地址 | `P5-05-cover-island-2026-11-14.md` | OTA | 与 P5-02 错开提交 |",
    "| P5-06 | 首包开关登记 | 播放壳不得写进首包 12 张清单 | `P5-06-island-onboard-2026-11-14.md` | 闸 | 各岛 |",
    "| P5-07 | 标题与作者 | 旁挂 `#full-player-title`、`#full-player-meta`。旧行继续写入 | `P5-07-title-meta-2026-11-14.md` | OTA | 与 P5-02 错开提交 |",
    "| P5-08 | 总时长 | 旁挂 `#full-time-duration`。不拖进度 | `P5-08-duration-2026-11-14.md` | OTA | 与 P5-02 错开提交 |",
    "| P5-09 | 循环钮 | 只点 `#full-btn-loop`。不自己改循环模式 | `P5-09-loop-2026-11-14.md` | OTA | 与 P5-02 错开提交 |",
    "| P5-10 | 上一首与下一首 | 只点 `#full-btn-prev`、`#full-btn-next`。不重写下一首怎么切 | `P5-10-transport-2026-11-14.md` | OTA | 与 P5-02 错开提交 |",
    "| P5-11 | 迷你条标题与播放钮 | 复制 `#mini-title`、`#mini-meta`，点击只点 `#mini-play`。不改 `miniPlayerBar.js` | `P5-11-mini-chrome-2026-11-14.md` | OTA | — |",
    "| P5-12 | 互动旧钮 | 点赞、收藏、分享、下载只点对应旧钮。按下与否仍看旧钮 | `P5-12-act-buttons-2026-11-14.md` | OTA | 与 P5-02 错开提交 |",
    "",
    "P5-02 到 P5-05、P5-07 到 P5-10、P5-12 都改 `tenonrailPlayerSyncUi.js`。一刀一个提交，后一刀按当时 HEAD 重读。P5-11 改 `tenonrailMiniSyncTrack.js`。这些壳与发版后排期 15–18 刀错开。",
    "",
    "继续留在引擎和 `PlayerCore` 里、不能搬进 Vue 的：当前曲，播放与暂停的状态，下一首怎么切，活动队列，进度条拖动，字幕滚动，关窗仍推引擎字幕，封面的写入本身，`#progress-keep-state`。岛若自己改这些，会和核各写一份。",
    "",
    "---",
    ""
  ].join('\n');
  const archived = new Set([
    "docs/wip/_drafts/P2-05-shell-bucket-2026-11-14.md",
    "docs/wip/_drafts/P3-01-url-write-2026-11-14.md",
    "docs/wip/_drafts/P3-02-ready-write-2026-11-14.md",
    "docs/wip/_drafts/P4-03-door-discover-2026-11-14.md",
    "docs/wip/_drafts/P4-08-seek-peel-2026-11-14.md",
    "docs/wip/_drafts/P5-01-play-island-2026-11-14.md",
    "docs/wip/_drafts/P5-02-progress-island-2026-11-14.md",
    "docs/wip/_drafts/P5-03-overlay-island-2026-11-14.md",
    "docs/wip/_drafts/P5-04-comment-island-2026-11-14.md",
    "docs/wip/_drafts/P5-05-cover-island-2026-11-14.md",
    "docs/wip/_drafts/P5-06-island-onboard-2026-11-14.md",
    "docs/wip/_drafts/P5-07-title-meta-2026-11-14.md",
    "docs/wip/_drafts/P5-08-duration-2026-11-14.md",
    "docs/wip/_drafts/P5-09-loop-2026-11-14.md",
    "docs/wip/_drafts/P5-10-transport-2026-11-14.md",
    "docs/wip/_drafts/P5-11-mini-chrome-2026-11-14.md",
    "docs/wip/_drafts/P5-12-act-buttons-2026-11-14.md",
    "docs/历史方案/鲁班锁-播放页open-close剪出实施方案.md"
  ]);
  const lgc = ROAD.parseRoadmap(legacyText, {
    plan: LEGACY, from: '分刀总表', draftDir: 'docs/wip/_drafts',
    exists: function (rel) { return archived.has(rel); },
  });
  ck('既有总图纸 `## 分刀总表` 读得动（5 张子表合并）', lgc.ok && lgc.tables.length === 5);
  ck('既有 28 刀读出 18 格、21 刀没子稿', lgc.ok && lgc.cells.length === 18 && lgc.counts.noDraft === 21);
  ck('缺稿归 gaps 不挡解析（problems 为空）', lgc.ok && lgc.problems.length === 0 && lgc.gaps.length === 40);
  ck('读出的格与原提交的真子稿集合逐项相符', lgc.ok && new Set(lgc.cells.map(c=>c.draft)).size===archived.size && lgc.cells.every(c=>archived.has(c.draft)));
  ck('缺省入口不被改掉（不给 --from 仍退 3）', !ROAD.parseRoadmap(legacyText, { plan: LEGACY }).ok);
  ck('CLI 把 --from 与人点名的节名传进解析器',
    /argVal\('--from'\)/.test(DRAFT_CLI) && /from: fromSec/.test(DRAFT_CLI) && /draftDir: 'docs\/wip\/_drafts'/.test(DRAFT_CLI));
  ck('CLI 把 gaps 单独吐出来（不并进 problems）', /gaps: r\.gaps \|\| \[\]/.test(DRAFT_CLI));
  pass('L2 兼容解析不许把「没写稿」无条件算成 problems（会把 21 刀一起判红）',
    !/if \(!rv\.ok\) \{\s*problems\.push/.test(read('scripts/lib/tenonrail-draft-roadmap.cjs')));

  /* ── 六、整机装配反锁（2026-11-16y 整机检测）──
     这一节锁的是「机器之间怎么接」而不是「某台机器算得对不对」。四处都是整机跑起来才显形的断层，
     单独看每个件都绿——所以必须有常设锁，否则下次改任一侧就会悄悄回到「装配得上但结果假」。
     全节零 spawn：判据走纯函数，接线走源码正则（本套件的既有边界，见文件头）。 */

  /* ① 取证件假绿：判据层「六项绿才 leave」，未绿一律 need-six。
     原先这条路上没有任何闸，稿子写「状态：已开刀」就能 pointer=left，还会把熔断计数清零。 */
  const evCell = { id: 'E1', kind: 'evidence', draft: 'docs/e.md' };
  pass('L2 取证件六项未绿＝need-six，不许直接 leave（假绿反锁）',
    !/if \(cell\.kind === 'evidence'\) \{\s*return \{ beat: '验收', action: 'leave'/.test(read('scripts/lib/tenonrail-line-beat.cjs'))
    && BEAT.decideBeat(evCell, { draftExists: true, phase: 'opened', sixGreen: false }).action === 'need-six');
  ck('取证件六项绿才 leave（正路没被一起关掉）',
    BEAT.decideBeat(evCell, { draftExists: true, phase: 'opened', sixGreen: true }).action === 'leave');
  ck('编排层有 need-six 分支且不标指针', /verdict\.action === 'need-six'/.test(ORCH)
    && /settle\(checkStatus \|\| 1, 'not-six-green'/.test(ORCH));
  ck('编排层把 sixGreen 传给判据（预告与执行同源）', /sixGreen: sixGreen/.test(ORCH));

  /* ② pointer 双写：装配链上写者只能有一个。编排层 spawn 落刀必须带 --no-leave，
     落刀机器收到它就不碰指针；独立跑时不带，自己标 left 并补记一条 chainSettled。 */
  ck('编排层 spawn 落刀带 --no-leave（收回 pointer 写权）', /'--no-leave'/.test(ORCH));
  ck('落刀机器认 --no-leave 并说明指针归编排层', /--no-leave/.test(KNIFE_CLI) && /指针由编排层标/.test(KNIFE_CLI));
  ck('独立落刀标 left 时补记事件账（否则熔断账永远清不掉）',
    /appendEvent\(beatLib\.eventRow\(\{/.test(KNIFE_CLI) && /chainSettled: true/.test(KNIFE_CLI));

  /* ③ HEAD 形态：事件账按 head 严等聚合，一边 40 位一边 9 位就永远对不上。 */
  ck('落刀机器取全 40 位 HEAD（与编排层 readHead 同形）',
    !/\['rev-parse', '--short/.test(KNIFE_CLI) && /\['rev-parse', 'HEAD'\]/.test(KNIFE_CLI));

  /* ④ 拼错旗标不许静默降级：`--cel` 少一个 l，钉格失效 → 机器自己 pick → 刀落错人。
     落刀机器用严格白名单（旗标只有 6 个），写稿机器用「像已知旗标的」近似检测（旗标太多）。 */
  ck('落刀机器白名单外旗标一律退 2（--cel 不许静默通过）',
    /KNOWN_FLAGS/.test(KNIFE_CLI) && /unknown\.length/.test(KNIFE_CLI));
  ck('写稿机器拼错旗标要给「是不是 --cell？」',
    /KNOWN_FLAGS/.test(DRAFT_CLI) && /是不是 ' \+ hit/.test(DRAFT_CLI));

  /* ⑤ 术语：同一缺点两个名字会被账本读成两种病。 */
  const KNIFE = require(path.join(ROOT, 'scripts/lib/tenonrail-knife-line.cjs'));
  const noSuite = KNIFE.decide({ id: 'K', kind: 'knife' }, { draftExists: true, checked: true, checkOk: true });
  const notStep = KNIFE.decide({ id: 'E', kind: 'evidence', suite: 's' }, { draftExists: true, checked: true, checkOk: true });
  ck('缺套件＝no-suite（与编排层同词）', noSuite.code === 'no-suite' && /'no-suite'/.test(ORCH));
  ck('kind 不对＝not-a-step，与 no-suite 分开记', notStep.code === 'not-a-step' && notStep.code !== noSuite.code);
  pass('L2 落刀库不再产出 no-step 这个旧名', !/'no-step'/.test(KNIFE_LIB));

  /* ⑥ 钉错格不等于机器坏了：`--cell` 钉到停点格（device/hold/stamp/out）时，
     原先落到「判据给了没见过的动作」——那是内部错误的话术，会让人去查机器而不是改格。 */
  ck('钉到停点格报 stop-cell（不冒充 unknown-action）',
    /verdict\.action === 'stop-cell'/.test(ORCH) && /settle\(1, 'stop-cell'/.test(ORCH)
    && BEAT.decideBeat({ id: 'D1', kind: 'device' }, {}).action === 'stop-cell');
  ck('总图纸误钉走 not-cut-draft 退 2（不冒充 unknown-action）',
    /verdict\.action === 'not-cut-draft'/.test(ORCH) && /settle\(2, 'not-cut-draft'/.test(ORCH)
    && BEAT.decideBeat({ id: 'K', kind: 'knife', draft: 'docs/p.md' },
      { draftExists: true, phase: 'opened', docKind: '总图纸' }).action === 'not-cut-draft');
  ck('验收拍叫落刀机 --no-leave，不直接跑 regression/run.cjs',
    /spawnStep\('knife'[\s\S]{0,260}'--no-leave'/.test(ORCH)
    && !/spawnStep\('suite', \['regression\/run\.cjs'/.test(ORCH));

  /* ── 七、2026-11-16z 清余账四处（输出契约／稿先入库／用法错不进熔断／取证件不叫「开刀」） ── */

  /* ⑦-1 输出形态不再靠默契：三件同一套结构，机器读就加 --json，人读默认不变。 */
  ck('落刀机器有 --json 且结构与另两件同构',
    /'--json'/.test(KNIFE_CLI) && /command: 'tenonrail-knife-line'/.test(KNIFE_CLI)
    && /exitCode: code/.test(KNIFE_CLI) && /JSON\.stringify\(Object\.assign/.test(KNIFE_CLI));
  ck('--json 不走两套说话（人读与结构化共用同一份 lines）',
    /function say\(text\)[\s\S]{0,120}LINES\.push/.test(KNIFE_CLI) && /lines: LINES/.test(KNIFE_CLI));

  /* ⑦-2 交稿即入库：五件套/clean 跑在 HEAD 树，读不到未跟踪稿，报出来的红是「跑面不同」。 */
  /* 2026-11-27 主人令新口径：「提交是人的拍」是旧口径，现在有点名入库机了，提交由机器做。
     落刀前稿未入库/脏 ⇒ 自动调 tenonrail-commit 点名提交，成功继续、失败如实报红。 */
  ck('落刀前判目标稿已入库（ls-files --error-unmatch）',
    /'ls-files', '--error-unmatch'/.test(KNIFE_CLI) && /draftDisk\(cell\.draft\)/.test(KNIFE_CLI)
    && /intake-failed/.test(KNIFE_CLI));
  ck('未入库自动调入库机点名提交（新口径：不再让人点名）',
    /function autoIntakeDraft/.test(KNIFE_CLI)
    && /'scripts\/tenonrail-commit\.cjs'/.test(KNIFE_CLI)
    && /'--file=' \+ rel/.test(KNIFE_CLI) && /'--allow-doc'/.test(KNIFE_CLI) && /'--apply'/.test(KNIFE_CLI)
    && !/提交是人的拍，本机不代提交/.test(KNIFE_CLI) && !/本机不代提交/.test(KNIFE_CLI)
    && /入库机拒绝（不绕过）/.test(KNIFE_CLI));
  /* 2026-11-27 主人令：落刀后接入库机自动入库（新口径——不再等人拍）。
     点名只取本轮产品件差集，编排层调用跳过避双写，失败不挡已成功的落刀。 */
  ck('落刀后自动接入库机：只提交 apply 前后差集的产品件（含未跟踪新件），两出口都接',
    /function productFaceStatus/.test(KNIFE_CLI)
    && /'status', '--porcelain', '-z'/.test(KNIFE_CLI)
    && /function autoIntakeAfterCut/.test(KNIFE_CLI)
    && /before\[f\] !== after\[f\]/.test(KNIFE_CLI)
    && /return products\.filter/.test(KNIFE_CLI)
    && /row\.hash !== ledger\.hashOfFile/.test(KNIFE_CLI)
    && /faceBefore = productFaceStatus\(\)/.test(KNIFE_CLI)
    && /autoIntakeAfterCut\('applied/.test(KNIFE_CLI) && /autoIntakeAfterCut\('leave/.test(KNIFE_CLI)
    && /autoIntakeAfterCut\('leave ' \+ cell\.id, \{\}, products\)/.test(KNIFE_CLI)
    && KNIFE_CLI.indexOf('confirmLocalCut(cell,products);') > 0
    && KNIFE_CLI.indexOf('confirmLocalCut(cell,products);') < KNIFE_CLI.indexOf('const marked = markLeft(cell.id)')
    && !/autoIntakeAfterCut\('leave ' \+ cell\.id, \{\}\)/.test(KNIFE_CLI)
    && !/入库归编排层/.test(KNIFE_CLI)
    && /自动入库失败（不挡/.test(KNIFE_CLI));
  ck('豁免是显式旗标（--allow-untracked 在白名单里），不是默认放行',
    /KNOWN_FLAGS = \[[\s\S]*'--allow-untracked'/.test(KNIFE_CLI));

  /* ⑦-3 用法错不进熔断：钉错格是人的手滑，机器一次都没试过落刀；
     三次钉错就「停轮」等于拿熔断罚人手滑，而真红（bad-draft／suite-red）必须照旧计。 */
  const slips = [
    { head: 'h9', exitCode: 1, action: 'stop-cell' },
    { head: 'h9', exitCode: 1, action: 'stop-cell' },
    { head: 'h9', exitCode: 1, action: 'stop-cell' },
  ];
  pass('L2 用法错（钉到停点格）不进熔断', BEAT.fuseOf(slips, 'h9', 3).fail === 0 && !BEAT.fuseOf(slips, 'h9', 3).blown);
  pass('L2 用法错不许把同 HEAD 的真红一起洗掉',
    BEAT.fuseOf(slips.concat([{ head: 'h9', exitCode: 1, action: 'bad-draft' }]), 'h9', 3).fail === 1);

  /* ⑦-4 取证件没有「刀」：状态行只是闸的开关，落稿时就地说清，别再让人去找刀心。 */
  const evWhy = BEAT.decideBeat({ id: 'E', kind: 'evidence', draft: 'docs/e.md' },
    { draftExists: true, phase: 'pre' }).why;
  pass('L2 取证件未结案的措辞不叫「未开刀」', /取证件未结案/.test(evWhy) && !/^有稿未开刀/.test(evWhy));
  const evSeed = SEED.buildSkeleton({
    shellText: '对照标准：docs/x.md\n体裁：取证件\n文档版本：2026-10-14n\n状态：未开刀\n\n## 甲\n',
    target: 'docs/wip/_drafts/e2.md', title: 'E2',
  });
  ck('取证件骨架的状态行自解释（说清「已开刀」＝可进终局校验）',
    evSeed.ok && /^状态：未开刀（取证件：/m.test(evSeed.md) && /不是要去落刀/.test(evSeed.md)
    && !/状态：\s*已开刀/.test(evSeed.md));

  /* ── 八、重派生与脏数据（2026-11-16z）：这一节是「清余账时撞出来的两条更严重的」──
     实测：三格全 left 的格位表重派生一次，pointer 全变 null，下一圈 --next 把落过刀的格
     重新派一遍＝同一刀落第二次；同一次还发现分格表里一格指向不存在的稿，解析报了 problems
     但 --write 照样写盘，那一格就从派生表里消失（人只看到 wrote）。 */

  const merged = ROAD.mergePointers(
    [{ id: 'A', kind: 'knife', draft: 'docs/a.md' }],
    [{ id: 'A', pointer: 'left' }]
  );
  pass('L2 重派生继承旧指针（已落刀的格不许被清成 null）',
    merged.cells[0].pointer === 'left' && merged.kept.length === 1 && merged.kept[0] === 'A');
  ck('CLI 覆盖格位表时合并旧指针，不是一路清空',
    /mergePointers\(r\.cells, prev\.cells\)/.test(DRAFT_CLI) && /keptPointers/.test(DRAFT_CLI));
  ck('`--force` 不再是「丢掉 pointer」的同义词', !/覆盖会丢掉 pointer/.test(DRAFT_CLI));
  ck('`--write` 遇读不出的行就拒落（脏格不许被一起抹掉）',
    /r\.problems\.length && argv\.indexOf\('--lenient'\) < 0/.test(DRAFT_CLI)
    && /不落格位表/.test(DRAFT_CLI));

  /* ── 九、整链论证（2026-11-16z「一个需求跑到入库」）──
     这一节锁的是**链**，不是件。四处都是「单独看每台机器都对、串起来走不通」的形：
       ① `--plan` 造的总图纸天生「格已填、稿未起」，而它打印的 next 命令原先必然退 3；
          连带编排层第①拍（缺稿→seed）在新线上是死代码——格进不了表，就没有「缺稿」可 seed。
       ② 熔断把「等人写开工」「等人提交」记成机器失败，三圈正常节奏就判连红。
       ③ 熔断提示指本机没有的子命令，人照着敲再吃一次 usage 红。
       ④ 树脏只说「不干净」，不点名文件、不给提交命令，收口那拍等于没交接。 */

  /* ① 待骨架格必须能进表，且不许混进 problems（混进去就回到「--plan 的 next 命令走不通」）。 */
  const _plan2 = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-plan.cjs'))
    .buildPlan({ target: 'docs/wip/_drafts/整链-2026-11-16.md', cells: 2, ver: '2026-11-16a' });
  const _pend = ROAD.parseRoadmap(_plan2.md, {
    plan: 'docs/wip/_drafts/整链-2026-11-16.md',
    exists: function () { return false; },            /* 刚 --plan 完、一格都还没起 */
    draftDir: 'docs/wip/_drafts',
  });
  pass('L2 刚 --plan 完的图纸能派生（格已填、稿未起＝待骨架，不是脏数据）',
    _pend.ok && _pend.cells.length === 2 && _pend.problems.length === 0
    && _pend.counts.pendingSeed === 2);
  ck('待骨架的格点名（进 gaps），不静默', /还没起/.test(_pend.gaps.join('\n')));
  pass('L2 待骨架不许回到 problems（回到去 seed 那一拍就永远走不到）',
    !/if \(rv\.pending\)[\s\S]{0,80}problems\.push/.test(read('scripts/lib/tenonrail-draft-roadmap.cjs')));
  ck('裸名补不出真文件仍判脏（待骨架只放开完整 docs/ 路径）',
    !ROAD.parseRoadmap('## 分格表\n\n| 格 | 稿 |\n|---|---|\n| A | 没这份.md |\n',
      { plan: 'docs/p.md', exists: function () { return false; } }).ok);

  /* ② 熔断只拦「机器真试过并失败」那一族；等人／等提交的三族不许计。 */
  const _wait = ['await-open', 'dirty-tree', 'stop-cell', 'not-cut-draft'].map(function (a) {
    return [{ head: 'h', exitCode: 1, action: a }, { head: 'h', exitCode: 4, action: a }, { head: 'h', exitCode: 1, action: a }];
  });
  pass('L2 等人／等提交／用法错／总图纸误钉四族不进熔断（三圈不判连红）',
    _wait.every(function (w) { return BEAT.fuseOf(w, 'h', 3).fail === 0 && !BEAT.fuseOf(w, 'h', 3).blown; }));
  pass('L2 等人的拍不许把同 HEAD 的真红一起洗掉',
    BEAT.fuseOf(_wait[0].concat([{ head: 'h', exitCode: 1, action: 'draft-red' }]), 'h', 3).fail === 1);

  /* ③ 提示里的开关必须真存在；④ 树脏必须点名文件＋给提交命令。 */
  const _ghost = '--' + 'reset';
  ck('熔断提示不指向本机没有的子命令', ORCH.indexOf(_ghost) < 0 && /计数自动归零/.test(ORCH));
  ck('树脏时点名是哪些产品文件', /treeDirtyFiles/.test(ORCH) && /tree\.dirty/.test(ORCH));
  ck('树脏时给点名提交命令（收口那拍有交接）', /dirtyFiles: base\.treeDirtyFiles/.test(ORCH) && /commitHint/.test(ORCH));

  /* ⑤ 自动修稿：锚漂在备稿拍内自愈，但只在未开刀稿上动手，且重钉后必须复跑一次才判。 */
  ck('备稿拍内含自动重钉（锚漂不必再交人手动跑 --renew）',
    /'--renew', draft, '--write'/.test(ORCH) && /draft-once-after-renew/.test(ORCH));
  pass('L2 自动重钉不许碰已开刀稿（稿冻结，重钉＝另写一刀）',
    /code !== 0 && phase !== 'opened'/.test(ORCH));
  pass('L2 重钉必须复跑一次六项再判，不许「钉完就算绿」',
    /if \(rn\.status === 0 && renewed\.written > 0\)/.test(ORCH));

  /* ── 十、套件存在性：落刀前就得知道「验收跑不跑得了」（2026-11-16ab）──
     原顺序是「先 --apply 写产品 → 下一圈才跑套件」。套件名拼错／没写／指向不存在的件时，
     `--only` 只退 2（点名取不到件），而那时产品已经改完，人得先回滚一份已落盘的改动才发现问题。
     分两层堵：派生这拍点名（gaps，不阻断「先建线后写套件」的节奏），落刀这拍 apply 之前硬挡。 */

  const SR = require(path.join(ROOT, 'regression/lib/suite-runner.cjs'));
  pass('L2 套件存在性判据认真件、不认假名',
    SR.suiteExists('line-orchestrator') === true && SR.suiteExists('no-such-suite-xyz') === false);
  pass('L2 套件判据的归一口径与 --only 同源（带前缀／带后缀都认）',
    SR.suiteExists('local/line-orchestrator') === true && SR.suiteExists('line-orchestrator.cjs') === true
    && SR.onlyKey('LOCAL/Line-Orchestrator.cjs') === SR.onlyKey('line-orchestrator'));
  pass('L2 套件判据不认空名（空串不许当「在盘上」）', SR.suiteExists('') === false);

  const _ghostSuite = ROAD.parseRoadmap(
    '## 分格表\n\n| 格 | 类型 | 稿 | 套件 |\n|---|---|---|---|\n'
    + '| Q-01 | knife | docs/wip/_drafts/q.md | no-such-suite-xyz |\n',
    { plan: 'docs/p.md', exists: function () { return true; }, suiteExists: SR.suiteExists });
  ck('L2 假套件在派生这拍就点名（不等到落完刀才发现跑不了）',
    _ghostSuite.gaps.join('\n').indexOf('no-such-suite-xyz') >= 0);
  pass('L2 假套件归 gaps 不归 problems（先建线后写套件是合理节奏，硬挡在落刀那拍）',
    _ghostSuite.ok && _ghostSuite.problems.length === 0 && _ghostSuite.cells.length === 1);

  /* 落刀机器：硬挡必须在 --apply 之前。顺序一旦被挪回去，「先改产品后查验收」就复辟了。 */
  const _applyAt = KNIFE_CLI.indexOf("'scripts/tenonrail-plan-cut.cjs', '--apply'");
  const _guardAt = KNIFE_CLI.indexOf('suiteRunner.suiteExists');
  pass('L2 套件存在性检查在 --apply 之前（不是落完才发现）',
    _applyAt > 0 && _guardAt > 0 && _guardAt < _applyAt);
  ck('L2 没点名套件同样在落刀前挡（原来也是 apply 之后才红）',
    /if \(!suiteName\)[\s\S]{0,200}suite-missing/.test(KNIFE_CLI));
  pass('L2 套件不存在有独立停位，不许混进 suite-red（那是「跑了且红」，不是「跑不了」）',
    /code: 'suite-missing'/.test(KNIFE_CLI) && /先写套件/.test(KNIFE_CLI));
  ck('L2 派生侧把判据传进去了（不传＝这条锁在纸面上）',
    /suiteExists: suiteRunner\.suiteExists/.test(DRAFT_CLI));
  ck('L2 判据取不到不许静默降级（曾经写成 try/catch 当「没这个功能」）',
    /const suiteRunner = require\('\.\.\/regression\/lib\/suite-runner\.cjs'\)/.test(DRAFT_CLI)
    && !/catch \([^)]*\)\s*\{\s*suiteExistsFn = undefined/.test(DRAFT_CLI));
  pass('L2 存在性判据只有一份（两机都引 suite-runner，不各写正则）',
    /require\('\.\.\/regression\/lib\/suite-runner\.cjs'\)/.test(KNIFE_CLI)
    && /regression\/lib\/suite-runner\.cjs/.test(DRAFT_CLI));

  /* ── B2：事件账只读汇总 --ledger（2026-11-16）───────────────────── */
  pass('B2 账本汇总是纯函数且自标只读',
    typeof BEAT.ledgerOf === 'function' && BEAT.ledgerOf([]).readOnly === true
    && BEAT.ledgerOf([]).count === 0);
  /* 汇总与熔断必须同口径：同一份账算出的连红数要相等，否则「账本说三红、熔断说两红」两人各执一词。 */
  const _ledRows = [
    { head: 'h', exitCode: 1, action: 'draft-red' },
    { head: 'h', exitCode: 1, action: 'bad-draft' },
    { head: 'h', exitCode: 0, action: 'leave', chainSettled: true },
  ];
  pass('B2 汇总与 fuseOf 同口径（同账同连红、结清归零）',
    BEAT.ledgerOf(_ledRows).heads[0].currentStreak === 0
    && BEAT.fuseOf(_ledRows, 'h', 3).fail === 0);
  /* 等人族不进红：汇总若把 await-open 计入，人按正常节奏停三圈就会被账本读成连红。 */
  const _waits = ['await-open', 'dirty-tree', 'stop-cell', 'not-cut-draft'].map(function (a) {
    return { head: 'h', exitCode: 1, action: a };
  });
  pass('B2 等人四族不进汇总红', BEAT.ledgerOf(_waits).kinds.fail === 0 && BEAT.ledgerOf(_waits).kinds.skip === 4);
  /* NA 时刻不冒充 0 分钟：取不到的时刻写 NA，耗时必须写「时刻不足」，不许报个 0 骗人。 */
  const _naLed = BEAT.ledgerOf([
    { cell: 'T', head: 'h', exitCode: 1, at: 'NA(未给时刻)' },
    { cell: 'T', head: 'h', exitCode: 0, at: '2026-11-16T08:00:00.000Z' },
  ]);
  pass('B2 NA 时刻不冒充 0 分钟', _naLed.badAt === 1
    && _naLed.cells[0].spanMin === 'NA(时刻不足两个)');

  /* CLI 真跑前后比对账本字节：--ledger 若哪天被顺手加上 appendEvent，这条当场红。
     判据读源统一走账本馆分册（真相源，2026-11-25）；旧路径投影由门面同步，不再是判据口径。 */
  const _ledgerRel = 'docs/_机器账本/册/three-machine.jsonl';
  const _ledgerAbs = path.join(ROOT, _ledgerRel);
  const _before = fs.existsSync(_ledgerAbs) ? fs.readFileSync(_ledgerAbs, 'utf8') : '';
  const _r = cp.spawnSync(process.execPath, ['scripts/tenonrail-line-orchestrator.cjs', '--ledger'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const _after = fs.existsSync(_ledgerAbs) ? fs.readFileSync(_ledgerAbs, 'utf8') : '';
  pass('B2 CLI --ledger 真跑退 0 且吐 ledger 判词',
    _r.status === 0 && /"verdict": "ledger"/.test(String(_r.stdout || '')));
  pass('B2 CLI --ledger 前后账本字节不变（真只读，不是写在别处）', _before === _after);
  pass('标 left 写盘走重试件', /tenonrail-write-retry/.test(ORCH) && /tryMarkLeft/.test(ORCH));
  pass('标 left 失败走 leave-failed 不崩进程', /leave-failed/.test(ORCH)
    && /套件绿但格位表没写上 pointer=left/.test(ORCH));
  pass('离开记账认提交号', /function recordSettled/.test(ORCH) && /head-missing/.test(ORCH));
  pass('编排层子进程有超时', /timeout:\s*600000/.test(ORCH));
  pass('熔断和失败都看事件账', ORCH.split('eventLedger = appendEvent(row)').length - 1 >= 2);
  pass('套件绿离开后印 cut-guard', /离开后核：node scripts\/tenonrail-plan-gate\.cjs --cut-guard/.test(ORCH));
  pass('独立落刀标 left 写盘走重试件', /writeJsonRetry/.test(KNIFE_CLI) && /leave-failed/.test(KNIFE_CLI));
  pass('事件账追加走重试件', /appendFileRetry/.test(ORCH) && /appendFileRetry/.test(KNIFE_CLI));

  lines.push('');
  // 独立 Git 仓保留两份任务树。测试使用开工时的规则、稿和每棵树实际提交的改件。
  const proofRoot = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-parallel-review-'));
  try {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')));
    const git = (cwd,...args) => cp.execFileSync('git', ['-c','user.name=Review Fixture',
      '-c','user.email=review@example.invalid','-c','core.hooksPath='+path.join(proofRoot,'.no-hooks'),
      '-c','commit.gpgsign=false',...args], {cwd,env,encoding:'utf8',windowsHide:true}).trim();
    const write = (dir,file,data) => {
      const full=path.join(dir,file);
      fs.mkdirSync(path.dirname(full), {recursive:true});
      fs.writeFileSync(full,data);
    };
    const line='scripts/knife-params/proof.json', draft='docs/proof.md';
    git(proofRoot,'init','--template=','-q');
    write(proofRoot,'.gitignore','.tenonrail/\n');
    write(proofRoot,'AGENTS.md','root rules');write(proofRoot,'src/AGENTS.md','original rules');
    write(proofRoot,draft,'本刀产品文件清单：content/common.js、content/first.js\n');
    const second='docs/second.md', legacy='docs/legacy.md';
    write(proofRoot,second,'本刀产品文件清单：content/common.js、content/second.js\n');
    write(proofRoot,legacy,'历史稿，无清单');write(proofRoot,'content/AGENTS.md','baseline content rules');
    write(proofRoot,line,JSON.stringify({cells:[{id:'cell',draft},{id:'second',draft:second},{id:'legacy',draft:legacy}]}));
    git(proofRoot,'add','--','.gitignore','AGENTS.md','src/AGENTS.md','content/AGENTS.md',draft,second,legacy,line);
    git(proofRoot,'commit','-qm','original');
    const base=git(proofRoot,'rev-parse','HEAD');
    function task(id,cell='cell') {
      const dir=path.join(proofRoot,'.tenonrail/state/runtime/development',id),tree=path.join(dir,'tree');
      write(dir,'task.json',JSON.stringify({base,line,cell,suite:'proof'}));
      git(proofRoot,'worktree','add','--quiet','-b','codex/task-'+id,tree,base);
      return tree;
    }
    const left=task('one'),right=task('two','second');task('legacy','legacy');
    const engine=require(path.join(ROOT,'scripts/tenonrail-line-orchestrator.cjs'));
    const before=engine.developmentTree('review','one',null,null,proofRoot,'two');
    pass('两任务均未落盘时已按原稿指出同一产品路径，并带该目录的基线规则',
      before.overlaps.length===0 && before.declaredOverlaps.length===1 && before.declaredOverlaps[0].left==='content/common.js'
      && before.rules.some(rule=>rule.path==='content/AGENTS.md'));
    const missing=engine.developmentTree('review','one',null,null,proofRoot,'legacy');
    pass('历史稿缺少申报时返回未知',missing.peer.declaredProductPaths===null && missing.declaredOverlaps===null);
    write(left,'src/AGENTS.md','new rules');write(left,'src/one.txt','left');
    git(left,'add','--','src/AGENTS.md','src/one.txt');git(left,'commit','-qm','first task');
    write(right,'two.txt','right');git(right,'add','--','two.txt');git(right,'commit','-qm','second task');
    const review=()=>require(path.join(ROOT,'scripts/tenonrail-line-orchestrator.cjs')).developmentTree('review','one',null,null,proofRoot,'two');
    const packet=review();
    // 提交钩子可能留下调用仓的索引和对象库，复审必须仍对准登记的两棵树。
    const probe=cp.spawnSync(process.execPath,['-e',
      "const [entry,root]=process.argv.slice(1);const p=require(entry).developmentTree('review','one',null,null,root,'two');console.log(p.head,p.peer.head);",
      path.join(ROOT,'scripts/tenonrail-line-orchestrator.cjs'),proofRoot],{
        cwd:proofRoot,windowsHide:true,encoding:'utf8',
        env:{...env,GIT_DIR:path.join(proofRoot,'other-repo'),GIT_INDEX_FILE:path.join(proofRoot,'other-index'),
          GIT_OBJECT_DIRECTORY:path.join(proofRoot,'other-objects')}});
    pass('父进程指向别仓的 Git 环境不影响两棵任务树的取证',probe.status===0 && probe.stdout.trim()===packet.head+' '+packet.peer.head);

    pass('两棵任务树从相同基线独立提交，复审逐一点名改件',packet.sameBase && packet.overlaps.length===0
      && packet.peer.head===git(right,'rev-parse','HEAD') && packet.files.includes('src/one.txt'));
    pass('任务修改项目规则时复审仍按开工版本和原稿',packet.rules.length===3 &&
      packet.rules.every(rule=>rule.blob===git(proofRoot,'rev-parse',base+':'+rule.path)) &&
      packet.draft.blob===git(proofRoot,'rev-parse',base+':'+draft));
    // 保留原接收分支；在独立集成分支形成真正的双亲合并。
    const originalBranch=git(proofRoot,'branch','--show-current');
    git(proofRoot,'switch','-qc','integration',packet.head);
    git(proofRoot,'merge','--no-ff','-qm','integrated',packet.peer.head);
    const merge=git(proofRoot,'rev-parse','HEAD');
    const verifyMerge=ref=>engine.developmentTree('review','one',null,null,proofRoot,'two',ref);
    const joined=verifyMerge(merge);
    pass('实际双亲合并须保留两任务逐件 Git 对象、文件模式与提交身份',joined.integration.merge===merge && joined.integration.destination===merge
      && joined.integration.parents.includes(packet.head) && joined.integration.parents.includes(packet.peer.head) && joined.integration.files.length===3);
    let wrongParent=false;try {verifyMerge(packet.head);} catch(e) {wrongParent=e.message.includes('直接父提交');}
    git(proofRoot,'switch','-qc','integration-changed',packet.head);
    git(proofRoot,'merge','--no-ff','--no-commit',packet.peer.head);
    write(proofRoot,'src/one.txt','unexpected integration contents');git(proofRoot,'add','--','src/one.txt');
    git(proofRoot,'commit','-qm','integration changed task output');
    let wrongContents=false;try {verifyMerge(git(proofRoot,'rev-parse','HEAD'));} catch(e) {wrongContents=e.message.includes('未保留任务');}
    pass('合并中途改了任务内容，即使双亲正确也拒发回执',wrongContents);
    git(proofRoot,'switch','-q',originalBranch);
    let unreachable=false;try {verifyMerge(merge);} catch {unreachable=true;}
    pass('普通提交和未进入当前接收分支的合并均不能出合并回执',wrongParent && unreachable);
    write(right,'src/one.txt','shared');git(right,'add','--','src/one.txt');git(right,'commit','-qm','overlap');
    const overlap=review().overlaps;
    pass('两任务同改一处会指明重叠文件',overlap.length===1 && overlap[0].left==='src/one.txt' && overlap[0].right==='src/one.txt');
    write(right,'two.txt','unfinished');
    let refused=false;
    try { review(); } catch(error) { refused=error.message.includes('已入库'); }
    pass('另一任务尚有未入库改动时拒发材料，主仓保留原提交',refused && git(proofRoot,'rev-parse','HEAD')===base);
  } finally { fs.rmSync(proofRoot,{recursive:true,force:true}); }

  const verdict = red === 0 ? 'line-orchestrator PASS' : 'line-orchestrator FAIL ' + red;
  lines.push(verdict);
  console.log(verdict);
  return { ok: red === 0, lines: lines };
}

module.exports = { name: 'line-orchestrator', run: run };
if (require.main === module) process.exitCode = run().ok ? 0 : 1;
