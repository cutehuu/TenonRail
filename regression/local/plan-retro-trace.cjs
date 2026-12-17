'use strict';
/**
 * 写方案耗时复盘自迭代 · 预写闸（docs/鲁班锁-写方案耗时复盘自迭代实施方案.md，纯闸刀）
 *
 * 目标字面量（活路表标改 token，闸核 body.indexOf(c.act) 与 §逻辑链 必改列）：
 *   scripts/tenonrail-plan-gate.cjs                 printFlowHint   tenonrail-plan-retro
 *   scripts/lib/tenonrail-plan-cut-guard.cjs        retroArtifact（须 `../` 转调 + require 失败自己 push 红）
 *   scripts/tenonrail-plan-preflight.cjs            tenonrail-plan-retro（体检行提示）
 *   docs/鲁班锁-实施方案标准规范.md            §4.2-637 条文 + 规范规则至 同笔抬一级
 *   regression/run.cjs                         plan-retro-trace
 *   scripts/lib/tenonrail-session-trace.cjs（新建）  slugOf sessionDir listSessions pickWindow toEpoch classify segments costByKind classifyFail ISO_LEN OWNERS
 *   scripts/tenonrail-plan-retro.cjs（新建）          OUT_DIR RETRO_FROM skip verify retroArtifact 会话件 窗口 窗口内 分段表 可吸纳候选 结论
 *
 * 三态：目标断言现红（两件新工具未落 + 三处挂载未改）；契约与保持断言现绿（--check 权威、五类既有红枝、printFlowHint 前两段原文、pitNames 22 条、四把邻居注册）。
 *
 * 反锁镜像（与方案 §自测回归 逐字节同）：
 *   !/把复盘挂进 --check/            防写作期门被加度量核对（顺序倒置，且逼人先填件）
 *   !/会话解析写进 CLI 两处/          防 §4.2-634 孪生面：解析只住 lib
 *   !/把耗时数字写进方案正文/         防抄数字冒充实测（件里数字须 --verify 可复算）
 *   !/新条不抬规范规则至/             防 §4.2-423/64 级联红
 *   !/注册行缺失/                     防预写闸成孤儿（§4.2-522）
 *   !/把「读现网」或「跑邻居套件」算成可删项/  防复盘把核验本身当浪费砍掉（不可违背 1）
 *   !/console.warn/                    防复盘枝把红降级成告警
 *   !/return \{ ok: true \}/           防件缺失枝自言通过（方案 §实现细节 同串）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const LIB_REL = 'scripts/lib/tenonrail-session-trace.cjs';
const CLI_REL = 'scripts/tenonrail-plan-retro.cjs';
const METER_REL = 'scripts/tenonrail-token-meter.cjs';

function read(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function hasAll(hay, list) {
  return list.every(function (t) { return hay.indexOf(t) >= 0; });
}

/** 真跑夹具：ISO 与毫秒两种 timestamp 并存 + tool_use 归属 + 相邻同类合并 */
function traceFixture() {
  const rows = [
    { type: 'user', timestamp: '2026-10-17T09:00:00.000Z', message: { role: 'user', content: [{ type: 'text', text: '继续写下一刀的方案' }] } },
    { type: 'active-leaf', timestamp: 1792182267168 },
    { type: 'assistant', timestamp: '2026-10-17T09:01:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node -e "fs.readdirSync(\'docs\')"' } }] } },
    { type: 'assistant', timestamp: '2026-10-17T09:02:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --lint-draft docs/x.md' } }] } },
    { type: 'user', timestamp: '2026-10-17T09:02:30.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: '[lint 告警] 共 22 条\n[FAIL] 示例' }] } },
    { type: 'assistant', timestamp: '2026-10-17T09:03:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'docs/某实施方案.md' } }] } },
    { type: 'assistant', timestamp: '2026-10-17T09:04:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node regression/run.cjs local --only=plan-impl-audit' } }] } },
    { type: 'assistant', timestamp: '2026-10-17T09:05:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'docs/某实施方案.md' } }] } },
    { type: 'user', timestamp: '2026-10-17T09:06:00.000Z', message: { role: 'user', content: [{ type: 'text', text: '[SYSTEM NOTIFICATION - NOT USER INPUT]' }] } },
  ];
  const dir = path.join(os.tmpdir(), 'tenonrail-retro-fixture-project');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'fixture.jsonl');
  fs.writeFileSync(file, rows.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n', 'utf8');
  return { dir: dir, file: file, rows: rows };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const gate = read('scripts/tenonrail-plan-gate.cjs');
  const cutguard = read('scripts/lib/tenonrail-plan-cut-guard.cjs');
  const preflight = read('scripts/tenonrail-plan-preflight.cjs');
  const std = read('docs/鲁班锁-实施方案标准规范.md');
  const runner = read('regression/run.cjs');
  const libSrc = read(LIB_REL);
  const cliSrc = read(CLI_REL);

  let lib = null;
  try { lib = require('../../' + LIB_REL); } catch (eLib) { lib = null; }
  const fx = traceFixture();

  // ---- 刀 A：会话取数与分段判据（单一来源） ----
  pass('A1 目标：' + LIB_REL + ' 已落地并导出八个判据名（落刀轮补 costByKind：段类汇总只住这一处）',
    !!lib && hasAll(libSrc, ['function slugOf', 'function sessionDir', 'function listSessions', 'function pickWindow', 'function classify', 'function segments', 'function classifyFail', 'function costByKind'])
    && ['slugOf', 'sessionDir', 'listSessions', 'pickWindow', 'classify', 'segments', 'classifyFail', 'costByKind'].every(function (k) { return typeof lib[k] === 'function'; }));
  pass('A2 目标：ISO_LEN 与 OWNERS 口径在位（.qoder-cn 优先，国际版兜底）',
    /ISO_LEN\s*=\s*20/.test(libSrc) && /'\.qoder-cn'/.test(libSrc) && /\.qoder-cn'[\s\S]{0,40}'\.qoder'/.test(libSrc));
  pass('A3 目标：slugOf 真跑（<MACHINE_HOME> → <MACHINE_HOME>）',
    !!lib && lib.slugOf('<MACHINE_HOME>') === '<MACHINE_HOME>');
  pass('A4b 目标：指定会话名在 qoder 目录没有时改去 Cursor 转录找（复算和写件用同一份）',
    !!lib && /function findSessionFile\(/.test(libSrc) && (function () {
      const cur = lib.listCursorSessions(process.cwd());
      if (!cur.length) return /listCursorSessions\(root\)/.test(libSrc);
      const hit = lib.findSessionFile(process.cwd(), cur[0].name);
      return hit && hit.ok === true && hit.cursor === true && hit.file && hit.file.name === cur[0].name;
    })());
  pass('A4 目标：sessionDir 真跑（本机实测两份目录之一命中，且返回 owner）',
    !!lib && (function () {
      const r = lib.sessionDir(process.cwd());
      return r && r.ok === true && /projects/.test(String(r.dir)) && String(r.owner || '').length > 0;
    })());
  pass('A5 目标：pickWindow 忽略毫秒型 timestamp（active-leaf 不混进窗口）',
    !!lib && (function () {
      const picked = lib.pickWindow(fx.rows, '2026-10-17T09:00:00.000Z', '2026-10-17T09:59:59.000Z');
      return (picked || []).every(function (r) { return typeof r.timestamp === 'string' && String(r.timestamp).length > 20; })
        && (picked || []).length === 8;
    })());
  pass('A5b 目标：窗口刻度按换过时区后的时刻比（git 的 +08:00 与件里的 Z 混写也不串轮）',
    !!lib && (function () {
      const picked = lib.pickWindow(fx.rows, '2026-10-17T09:00:00.000Z', '2026-10-17T17:04:00+08:00');
      return (picked || []).length === 6;
    })());
  pass('A6 目标：classify 段类归一（lint / check / suite-one / write-doc / trace / scratch 各中一条）',
    !!lib && lib.classify({ name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --lint-draft docs/x.md' } }) === 'lint'
    && lib.classify({ name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --check docs/x.md' } }) === 'check'
    && lib.classify({ name: 'Bash', input: { command: 'node regression/run.cjs local --only=plan-impl-audit' } }) === 'suite-one'
    && lib.classify({ name: 'Bash', input: { command: 'node regression/run.cjs local' } }) === 'suite-full'
    && lib.classify({ name: 'Edit', input: { file_path: 'docs/某实施方案.md' } }) === 'write-doc'
    && lib.classify({ name: 'Bash', input: { command: 'node -e "fs.readdirSync(process.cwd())"' } }) === 'trace'
    && lib.classify({ name: 'Write', input: { file_path: 'docs/wip/_tmp.cjs' } }) === 'scratch');
  pass('A6c 目标：压缩段逐字记录里的工具路径能还原成 write-doc（jsonl 被抽走之后仍可复算）',
    !!lib && typeof lib.parseCompactionDir === 'function' && (function () {
      const dir = path.join(os.tmpdir(), 'tenonrail-retro-compaction-' + process.pid);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'segment_000.md'), [
        '# HISTORICAL',
        '## Verbatim turns',
        '',
        '### Turn 1 (Human)',
        '<timestamp>Saturday, Nov 7, 2026, 5:16 AM (UTC+8)</timestamp>',
        '<user_query>写</user_query>',
        '',
        '### Turn 2 (Assistant)',
        '[tool_request: Write]',
        '- path: e:/your-project/docs/wip/某走廊实施方案.md',
        '- contents: 状态：未开刀',
        '',
      ].join('\n'), 'utf8');
      const recs = lib.parseCompactionDir(dir, '某走廊实施方案');
      const calls = lib.callsOf(recs);
      return calls.length === 1 && lib.classify(calls[0]) === 'write-doc'
        && String(calls[0].timestamp || '').indexOf('2026-11-06T21:16:00.000Z') === 0;
    })());
  pass('A7 目标：segments 相邻同类合并并给 ms/n/reds（夹具里 lint 段含 1 次红返回）',
    !!lib && (function () {
      const calls = lib.pickWindow(fx.rows, '2026-10-17T09:00:00.000Z', '2026-10-17T09:59:59.000Z');
      const segs = lib.segments(calls);
      const lint = (segs || []).filter(function (s) { return s.kind === 'lint'; })[0];
      return !!lint && lint.n >= 1 && lint.ms >= 0 && lint.reds >= 1;
    })());
  pass('A8 目标：classifyFail 未命中即「未分类」新坑候选（禁当无候选吞掉）',
    !!lib && (function () {
      const r = lib.classifyFail('[FAIL] 某把闸从没见过的报错形状 xyz', [], {});
      return !!r && r.candidate === true && /未分类/.test(String(r.kind));
    })());
  pass('A12 目标：闸的汇总行（结尾冒号或只有节名）不算独立坑候选',
    !!lib && (function () {
      const a = lib.classifyFail('preflight      [FAIL] 预演红 4 条：', [], {});
      const b = lib.classifyFail('[FAIL] 鲁班锁-某实施方案.md 逻辑链', [], {});
      const c = lib.classifyFail('[FAIL] 某件 精确实现缺唯一目标列（规范 §4.2-496）', [], {});
      return a.candidate === false && /汇总行/.test(String(a.kind))
        && b.candidate === false && /汇总行/.test(String(b.kind))
        && c.candidate === false && c.spec === '§4.2-496';
    })());
  // 落地实测：58 份落刀件里 38 份的候选就是这句抬头——两道门的裁决句不算独立坑，真红在下一行
  pass('A13 目标：两道门的裁决句与工具用法红不算坑候选（抬头/滑手不进「建议起规范条」）',
    !!lib && (function () {
      const a = lib.classifyFail('[FAIL] 第二道门闸未过，按闸改方案，禁止退回改回归', [], {});
      const b = lib.classifyFail('[FAIL] 第一道门回归未过，先按回归改产品或停方案，禁止改旧套件', [], {});
      const c = lib.classifyFail('[FAIL] --write 须带 --plan=', [], {});
      return a.candidate === false && /汇总行/.test(String(a.kind))
        && b.candidate === false && /汇总行/.test(String(b.kind))
        && c.candidate === false && /用法错误/.test(String(c.kind));
    })());
  // 落刀轮实测：候选表 11 条里 7 条是 §4.2-119 C/127/630 的既有红——红样自带条文号就不算新坑
  pass('A11 目标：红样自带 §4.2 号 ⇒ 归「已有条文拦截」且不算候选',
    !!lib && (function () {
      const a = lib.classifyFail('[FAIL] x L2 必须从原句禁止列来：`!/console.warn/` 未出现在自测回归（规范 §4.2-119 C）', [], {});
      const b = lib.classifyFail('[FAIL] 逻辑链必改未进代码：`costByKind`（规范 §4.2-127）', [], {});
      return a.candidate === false && /已有条文拦截/.test(String(a.kind)) && a.spec === '§4.2-119'
        && b.candidate === false && b.spec === '§4.2-127';
    })());
  pass('A9 目标：costByKind 按段类汇总成一个段类一行，段类切换不丢时间（相邻两段之间那笔归前一段类）',
    !!lib && (function () {
      const calls = lib.pickWindow(fx.rows, '2026-10-17T09:00:00.000Z', '2026-10-17T09:59:59.000Z');
      const cost = lib.costByKind(calls);
      const kinds = (cost.rows || []).map(function (r) { return r.kind; });
      const wd = (cost.rows || []).filter(function (r) { return r.kind === 'write-doc'; })[0];
      const sumMs = (cost.rows || []).reduce(function (a, r) { return a + r.ms; }, 0);
      return kinds.length === new Set(kinds).size && kinds.length === 4
        && !!wd && wd.n === 2 && wd.runs === 2 && wd.ms === 60000
        && cost.span.lastMs - cost.span.firstMs === 240000 && sumMs === 240000;
    })());
  pass('A10 目标：单条间隔超 ACTIVE_GAP_CAP_MS 的按封顶计（挂机不记成干活）',
    !!lib && (function () {
      const rows = [{
        type: 'assistant', timestamp: '2026-10-17T09:00:00.000Z',
        message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'docs/某实施方案.md' } }] },
      }, {
        type: 'assistant', timestamp: '2026-10-17T09:30:00.000Z',
        message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node scripts/tenonrail-plan-gate.cjs --check docs/x.md' } }] },
      }];
      const cost = lib.costByKind(rows);
      const wd = cost.rows.filter(function (r) { return r.kind === 'write-doc'; })[0];
      return wd.ms === lib.ACTIVE_GAP_CAP_MS;
    })());
  pass('A L2 禁旧：!/会话解析写进 CLI 两处/（CLI 里不得自己解 *.jsonl）',
    !!cliSrc && !/\.jsonl[\s\S]{0,200}?split\('\\n'\)/.test(cliSrc) && /tenonrail-session-trace/.test(cliSrc));

  // ---- 刀 B：复盘件产出与跳过 ----
  pass('B1 目标：' + CLI_REL + ' 落地且产出目录为 docs/plan-exec/耗时复盘',
    /OUT_DIR\s*=\s*'docs\/plan-exec\/耗时复盘'/.test(cliSrc));
  pass('B2 目标：跳过枝在位（无写稿 ⇒ skip 且不产件）',
    /skip/.test(cliSrc) && /write-doc/.test(cliSrc) && !/skip[\s\S]{0,120}?writeFileSync/.test(cliSrc));
  pass('B3 目标：可复算三锚字段（会话件 / 窗口 / 分段表）+ 结论行',
    hasAll(cliSrc, ['会话件', '窗口', '分段表', '可吸纳候选', '结论', '本轮无可吸纳']));
  pass('B4 目标：--verify 枝按件头锚重算比对（数字不可抄）',
    /--verify/.test(cliSrc) && /segments/.test(cliSrc));
  pass('B5 目标：retroArtifact(md, planRel, root, fails) 由 CLI 导出给翻面门转调',
    /function retroArtifact\(md, planRel, root, fails\)/.test(cliSrc) && /retroArtifact:\s*retroArtifact/.test(cliSrc));
  // 防：件缺失枝不许 warn、不许自言通过（与 ship-native-app.cjs:140 的无 else 枝同型）
  pass('B5b L2 禁旧：!/return { ok: true }/（件缺失枝不许自言通过）',
    !/retroArtifact[sS]{0,900}?return { ok: true }/.test(cliSrc));
  pass('B6 L2 禁旧：!/if \\(fs\\.existsSync\\([A-Za-z]+\\)\\) \\{[\\s\\S]{0,240}\\n\\}(?!\\s*else)/（缺件必须有红枝）',
    !/if \(fs\.existsSync\([A-Za-z]+\)\) \{[\s\S]{0,240}\n\}(?!\s*else)/.test(cliSrc));
  pass('B7 L2 禁旧：!/console\\.warn\\(/（复盘枝不许把红降级）',
    !/retroArtifact[\s\S]{0,600}?console\.warn\(/.test(cliSrc + cutguard));
  // 落刀轮实测：锚「会话件共多少条」会随本轮继续增长（14316→14353），复算永远对不上 ⇒ 锚必须取窗口内条数
  pass('B8 目标：件锚与 --verify 都取「窗口内 N 条」（不是会增长的会话件总条数）',
    /L\.push\('窗口：' \+ got\.from \+ ' → ' \+ got\.to \+ '（窗口内 ' \+ got\.windowCount/.test(cliSrc)
      && /\^窗口：\(\\S\+\) → \(\\S\+\)（窗口内 \(\\d\+\) 条\/m/.test(cliSrc)
      && /got\.windowCount\) !== String\(winLine\[3\]\)/.test(cliSrc));
  pass('B9 目标：--verify 比对段数、调用数、活跃分钟三项（只比一项＝抄得过去）',
    /段数不符/.test(cliSrc) && /调用数不符/.test(cliSrc) && /活跃分钟不符/.test(cliSrc));

  // ---- 刀 C：强制面挂载 + 入口可见 + 规范同笔 ----
  pass('C1 目标：printFlowHint 串含 tenonrail-plan-retro（可见性挂强制路径，§4.2-630 同机制）',
    /function printFlowHint[\s\S]{0,600}?tenonrail-plan-retro/.test(gate));
  pass('C 契约：!/把复盘挂进 --check/ —— --check 判定路径不含复盘核对',
    !/function checkPlanFile[\s\S]{0,3000}?retro/i.test(gate) && !/checkPlanLeakOnly[\s\S]{0,600}?retroArtifact/.test(gate));
  pass('C2 契约：printFlowHint 前两段原文一字未动（写作顺序与空骨架 / 落刀前预演）',
    /写作顺序与空骨架/.test(gate) && /落刀前预演跑 node scripts\/tenonrail-plan-preflight\.cjs/.test(gate));
  pass('C3 目标：cut-guard 复盘核对挂在归档之前（顺序锁，件没核就被归档带走＝红）',
    (function () {
      const a = cutguard.indexOf('retroArtifact');
      const b = cutguard.indexOf('archiveIfLastKnife');
      return a >= 0 && b >= 0 && a < b;
    })());
  pass('C4 契约：cut-guard 五类既有红枝仍在（need-product-list / gate-list-missing / 精确实现 / 病毒库 / 归档）',
    hasAll(cutguard, ['need-product-list', 'gate-list-missing', '精确实现', '病毒库', 'archiveIfLastKnife']));
  pass('C5 目标：preflight 体检行追加复盘提示（不新增硬拦项）',
    /tenonrail-plan-retro/.test(preflight));
  pass('C6 目标：规范含 tenonrail-plan-retro 条文（号按文首最大号 +1，本稿预测 §4.2-637）',
    /tenonrail-plan-retro/.test(std));
  // 落刀轮实测：写 `./tenonrail-plan-retro.cjs` 时 MODULE_NOT_FOUND 被 cut-guard 归档那个空 catch 一起吞掉，
  // 翻面门看着绿其实整枝没跑；版本门不追旧稿，否则现存 11 份已开刀方案各添一条没法过的红
  pass('C8 目标：cut-guard 用 ../ 转调 CLI 且 require 失败自己 push 红（不许静默）',
    /require\('\.\.\/tenonrail-plan-retro\.cjs'\)/.test(cutguard)
      && !/require\('\.\/tenonrail-plan-retro\.cjs'\)/.test(cutguard)
      && /catch \(eRetro\)[\s\S]{0,300}?fails\.push/.test(cutguard));
  pass('C9 目标：真跑 require 解析（从 scripts/lib 出发能落到 CLI）',
    (function () {
      try {
        require.resolve('../tenonrail-plan-retro.cjs', { paths: [path.join(ROOT, 'scripts', 'lib')] });
        return true;
      } catch (e) { return false; }
    })());
  pass('C10 目标：复盘件有版本门（RETRO_FROM 2026-10-17c，旧稿不追溯）',
    /RETRO_FROM\s*=\s*'2026-10-17c'/.test(cliSrc) && /String\(ver\) < RETRO_FROM/.test(cliSrc));
  // 落刀轮实测：终点取「现在」会把开工轮的编译与返工记到写方案轮头上
  pass('C7 目标：窗口终点＝这份方案最后一次写入，起点是方案短名第一次出现',
    /const to = lastWrite \|\| from;/.test(cliSrc)
      && /prompts\[i\]\.text\.indexOf\(short\)/.test(cliSrc)
      && !/const to = firstCommit && fc <= now \? firstCommit : nowIso\(\);/.test(cliSrc)
      && !/return \{ from: from, to: nowIso\(\)/.test(cliSrc));
  pass('C L2 禁旧：!/新条不抬规范规则至/（有复盘条文则盖章必须已抬）',
    (function () {
      const stamp = (std.match(/规范规则至：([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z])/) || [])[1] || '';
      if (!/tenonrail-plan-retro/.test(std)) return true;
      return /^2026-10-(1[7-9]|[2-9][0-9])/.test(stamp);
    })());

  // ---- 刀 D：预写闸注册与不可删项保护 ----
  pass('D1 目标：本预写闸注册进 regression/run.cjs 的 local 分组',
    /require\('\.\/local\/plan-retro-trace\.cjs'\)/.test(runner));
  pass('D 契约：四把邻居套件仍在 run.cjs（plan-authoring-accel / plan-gate-semantics / ship-spec-lock / plan-impl-audit）',
    hasAll(runner, ['local/plan-authoring-accel.cjs', 'local/plan-gate-semantics.cjs', 'local/ship-spec-lock.cjs', 'local/plan-impl-audit.cjs']));
  pass('D2 目标：本套件含 §逻辑链 必改三件字面（segments / sessionDir / classifyFail）',
    hasAll(read('regression/local/plan-retro-trace.cjs'), ['segments', 'sessionDir', 'classifyFail']));
  pass('D3 L2 禁旧：!/把「读现网」或「跑邻居套件」算成可删项/ —— trace 与 suite-full 两段不得被标候选',
    !!lib && (function () {
      const t = lib.classifyFail('[OK] 读现网 trace 60 次', [], {});
      const s = lib.classifyFail('全量 local 357 套 all passed', [], {});
      return /trace|suite/.test(String(t.kind)) ? t.candidate !== true : true
        && (/suite-full|trace/.test(String(s.kind)) ? s.candidate !== true : true);
    })());
  pass('D4 契约：pitNames 词典未被本刀改动来"让归因好看"（仍 22 条）',
    (function () {
      try { return require('../../scripts/lib/tenonrail-plan-harden.cjs').pitNames('2026-10-17a').length === 22; } catch (e) { return false; }
    })());

  // ---- 刀 E：TOKEN-METER 账单面（规范 §4.2-725；题面＝_派单-COST-CUTOVER-2026-11-04.txt §八 第 3 节）----
  const meterSrc = read(METER_REL);
  const selfSrc = read('regression/local/plan-retro-trace.cjs');
  const cleanManifest = read('regression/manifests/ci-clean-smoke.json');
  pass('E1 目标：字节口径只此一家在 scripts/lib/tenonrail-session-trace.cjs（contentBytes 与 billOf 都导出，配对靠 tool_use_id，未等到结果的进 openUses）',
    !!lib && typeof lib.contentBytes === 'function' && typeof lib.billOf === 'function'
      && /contentBytes: contentBytes/.test(libSrc) && /billOf: billOf/.test(libSrc) && /tool_use_id/.test(libSrc)
      && /openUses/.test(libSrc));
  pass('E2 目标：新件 scripts/tenonrail-token-meter.cjs 在盘，三态齐（--beat／--report／--selftest）且账单落 docs/plan-exec/成本读数',
    meterSrc.length > 0 && hasAll(meterSrc, ['--beat', '--report', '--selftest', 'docs/plan-exec/成本读数']));
  pass('E3 账单不是判据：本件不进任何门禁名单（regression/run.cjs 与 ci-clean-smoke 都不点名 tenonrail-token-meter）',
    meterSrc.length > 0 && runner.indexOf('tenonrail-token-meter') < 0 && cleanManifest.indexOf('tenonrail-token-meter') < 0);
  pass('E4 真跑：--selftest 退 0 且六项齐（S1 到 S6；子进程退非 0 会抛，抛即本格红）', (function () {
    try {
      const o = execFileSync(process.execPath,
        [path.join(ROOT, METER_REL.replace(/\//g, path.sep)), '--selftest', '--root', ROOT], { encoding: 'utf8' });
      return /\[自测\] 6 项，未通过 0 项/.test(o) && /S1/.test(o) && /S6/.test(o);
    } catch (e) { return false; }
  })());
  pass('E5 L2 禁旧：!/readFileSync(sess/ —— 会话件只许增量读（实测最大一枚 142,072,694B），游标 cursor.offset 只推进到最后一个整行',
    meterSrc.length > 0 && !/readFileSync\(sess/.test(meterSrc) && /readSync/.test(meterSrc)
      && /cursor\.offset/.test(meterSrc));
  pass('E6 体积自限：每拍一行、按命令名聚合、单拍读取上限在册（MAX_READ_BYTES／by_name／offset_to 三枚字面齐）',
    hasAll(meterSrc, ['MAX_READ_BYTES', 'by_name', 'offset_to']));
  pass('E7 L2 禁旧：!/把账单做成红绿判定/ —— 本件正文不打闸形红，非零退出只许出现在用法分支一处',
    meterSrc.length > 0 && !/\[FAIL\]/.test(meterSrc) && !/\[RED\]/.test(meterSrc)
      && (meterSrc.match(/process\.exit\(2\)/g) || []).length === 1);
  pass('E8 本地日分片：账单文件按本机日子命名（toISOString 那形会把凌晨那两拍写成"昨天"的账）',
    /getFullYear\(\)/.test(meterSrc) && !/toISOString\(\)\.slice\(0, 10\)/.test(meterSrc));
  pass('E9 目标：本刀三件路径字面在本套件正文在册（被改件含锁件自己时，§4.2-174 要它自述全文路径）',
    hasAll(selfSrc, [METER_REL, LIB_REL, 'regression/local/plan-retro-trace.cjs']));

  try { fs.unlinkSync(fx.file); fs.rmdirSync(fx.dir); } catch (eFx) { /* 夹具删不掉不算红 */ }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'plan-retro-trace', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
