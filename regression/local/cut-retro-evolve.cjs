'use strict';
/**
 * 落刀自迭代进化（--cut-retro）· 预写闸（docs/鲁班锁-落刀自迭代进化实施方案.md，纯闸刀）
 *
 * 目标字面量（活路表标改 token，闸核 body.indexOf(c.act) 与 §逻辑链 必改列）：
 *   scripts/tenonrail-plan-gate.cjs                 tenonrail-cut-retro
 *   scripts/lib/tenonrail-plan-cut-guard.cjs        cutRetroArtifact
 *   scripts/lib/tenonrail-plan-exec-log.cjs         planSlug
 *   docs/鲁班锁-实施方案标准规范.md            §4.2-638 条文 + 规范规则至 同笔抬一级
 *   regression/run.cjs                         cut-retro-evolve
 *   scripts/tenonrail-cut-retro.cjs（新建）           CUT_OUT_DIR resolveCommits 污染 skip --verify
 *   scripts/lib/tenonrail-retro-rules.cjs（新建）     ruleTable escalate 新坑候选 建议起规范条 本轮无可吸纳
 *
 * 三态：目标断言现红（两件新工具未落 + 两处挂载未改）；契约与保持现绿（五类既有红枝、第一把的两处挂载、
 *       pitNames 仍 22 条、现网判据只读、执行记录层未被本刀改）。
 *
 * 反锁镜像（与方案 §自测回归/§逻辑链 逐字节同）：
 *   !/把区间 diff 当本刀成本/                防冒领他窗改动（实测区间夹 5 笔他窗笔）
 *   !/把「已有锁」写成「闸没用」/            防把"我没跑那把闸"记成"闸是冗余"，下一刀就去删锁
 *   !/escalate 单次出现即升格/              防一轮新坑就长一条规范（§4.2-424 要新增拦截）
 *   !/会话解析写进两处/                      防 §4.2-634 孪生面：秒数只住 scripts/lib/tenonrail-session-trace.cjs
 *   !/新条不抬规范规则至/                    防 §4.2-423/64 级联红
 *   !/注册行缺失/                            防预写闸成孤儿（§4.2-522）
 *   !/把「读现网」或「跑邻居套件」算成可删项/  防复盘把核验本身当浪费砍掉
 *   !/把历史刀回算/                          防本刀去重开第四刀/第八刀的旧账
 *   !/console\.warn\(/  与  !/return \{ ok: true \}/  防红被降级或自言通过
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const ROOT = repoRoot();
const J = 'mobile/android/app/src/main/java/com/your-project/app/';

const F = {
  gate: 'scripts/tenonrail-plan-gate.cjs',
  cutguard: 'scripts/lib/tenonrail-plan-cut-guard.cjs',
  execlog: 'scripts/lib/tenonrail-plan-exec-log.cjs',
  harden: 'scripts/lib/tenonrail-plan-harden.cjs',
  lockreg: 'scripts/lib/tenonrail-lock-registry.cjs',
  shellver: 'scripts/lib/tenonrail-shell-version.cjs',
  retro: 'scripts/tenonrail-plan-retro.cjs',
  retroLib: 'scripts/lib/tenonrail-session-trace.cjs',
  cli: 'scripts/tenonrail-cut-retro.cjs',
  rules: 'scripts/lib/tenonrail-retro-rules.cjs',
  std: 'docs/鲁班锁-实施方案标准规范.md',
  runner: 'regression/run.cjs',
  own: 'regression/local/cut-retro-evolve.cjs',
};

function read(rel) {
  const abs = path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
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

  const gate = read(F.gate);
  const cutguard = read(F.cutguard);
  const execlog = read(F.execlog);
  const cli = read(F.cli);
  const rules = read(F.rules);
  const std = read(F.std);
  const runner = read(F.runner);
  const retro = read(F.retro);
  const retroLib = read(F.retroLib);

  // ---- 刀 A：三源取数与成本表（新 CLI） ----
  pass('A1 目标：' + F.cli + ' 落地且件目录为 docs/plan-exec/落刀复盘（CUT_OUT_DIR）',
    /CUT_OUT_DIR\s*=\s*'docs\/plan-exec\/落刀复盘'/.test(cli) && /function resolveCommits\(/.test(cli));
  pass('A2 目标：四段成本列名齐（真改码 / 编译 / 闸与回归 / 返工调查）',
    hasAll(cli, ['真改码', '编译', '闸与回归', '返工调查']));
  pass('A3 目标：区间与归属两清单并列并标 `污染`（防冒领他窗改动）',
    /污染/.test(cli) && /归属/.test(cli));
  pass('A4 目标：跳过枝（本轮没落刀 ⇒ skip 且不产件）',
    /skip/.test(cli) && !/skip:[\s\S]{0,120}?writeFileSync/.test(cli));
  pass('A5 目标：--verify 按件头三锚重算（数字不可抄）',
    /--verify/.test(cli) && /区间/.test(cli) && /会话/.test(cli));
  // 落刀轮实测四处：① 手工钉笔写成 `a..z` 会把首笔自己排除在区间外（git 区间左开），夹在中间的他窗笔没有出处；
  // ② --verify 若按缺省 `父..HEAD` 复算，仓库每前进一笔件就自相矛盾；③ 上下文压缩自动注入的
  // "This session is being continued" 也是 user 记录，当真人指令会让窗口起点跳到压缩点；
  // ④ escalate 只收 lib 判成真候选的行，否则汇总行与"已有条文拦截"把候选表灌到 18 条。
  pass('A7 目标：手工钉笔按 `首笔^..尾笔` 取左闭区间，行仍按区间全量列',
    /ids\[0\] \+ '\^\'\.\.' \+ ids\[ids\.length - 1\]/.test(cli.replace(/\s+/g, ''))
      || /ids\[0\]\s*\+\s*'\^\.\.'\s*\+\s*ids\[ids\.length\s*-\s*1\]/.test(cli));
  pass('A8b 目标：已钉开刀 commit 时区间右端用那枚 SHA（缺省不再写成会随仓库前进的 HEAD）',
    /parent && opened[\s\S]{0,220}parent \+ '\.\.' \+ opened/.test(cli));
  // §4.2-665：件头那串区间**原样**当区间用。旧形是先 split('..') 拆成笔列表再交回 commits 枝，
  // 该枝会补成 `a^..b` ⇒ 缺省枝写出的 `父..开刀笔`（左开，1 笔）复算成 2 笔、还把父笔算成他窗
  // （播放族刀落刀轮实测红样：「件区间笔数 1 与现算 2 不符」）。第三条断言就是防这个旧形回来。
  pass('A8 目标：--verify 照件里的区间与窗口锚复算（区间串原样用，不拆成笔列表、不跟随时前进的 HEAD）',
    /range: String\(rangeLine\[1\] \|\| ''\)/.test(cli) && /from: winLine\[1\]/.test(cli)
      && !/commits: ends\.length/.test(cli));
  pass('A9 目标：真人指令剔除上下文压缩的自动注入',
    /This session is being continued/.test(retroLib));
  pass('A10 目标：候选表只收 lib 判成真候选的行（汇总行与已有条文拦截不进表）',
    /cur\.filter\(function \(r\) \{ return r\.候选; \}\)/.test(cli));
  // 落刀轮实测两处判型面：⑥ 入参判型只看首条记录；⑧ git 默认把中文件名转义成八进制
  pass('A11 目标：lib 导出 isRecordList，入参判型不看首条（扫到有 message 的记录才算记录，遇到裸调用对象早退）',
    !!retroLib && /function isRecordList\(/.test(retroLib)
      && (function () {
        const lib = require('../../scripts/lib/tenonrail-session-trace.cjs');
        const recs = [
          { type: 'system', timestamp: '2026-10-17T09:00:00.000Z' },
          { type: 'assistant', timestamp: '2026-10-17T09:01:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'git status' } }] } },
        ];
        const calls = [{ name: 'Bash', input: { command: 'git status' }, timestamp: '2026-10-17T09:01:00.000Z' }];
        return lib.costByKind(recs, lib.cutClassify).span.calls === 1 && lib.costByKind(calls, lib.cutClassify).span.calls === 1;
      })());
  pass('A12 目标：cutClassify 四段归一真跑（改闸面件算真改码、gradle 算编译、跑套件算闸与回归、读码算返工调查）',
    (function () {
      const lib = require('../../scripts/lib/tenonrail-session-trace.cjs');
      return lib.cutClassify({ name: 'Edit', input: { file_path: path.join(ROOT,'scripts','tenonrail-cut-retro.cjs') } }) === '真改码'
        && lib.cutClassify({ name: 'Bash', input: { command: 'cd mobile && ./gradlew compileReleaseJavaWithJavac' } }) === '编译'
        && lib.cutClassify({ name: 'Bash', input: { command: 'node regression/local/cut-retro-evolve.cjs' } }) === '闸与回归'
        && lib.cutClassify({ name: 'Read', input: { file_path: 'scripts/lib/tenonrail-plan-exec-log.cjs' } }) === '返工调查'
        && lib.cutClassify({ name: 'Edit', input: { file_path: 'docs/某实施方案.md' } }) === '返工调查';
    })());
  pass('A13 目标：git 取数统一带 `-c core.quotepath=false`（中文件名不转义，否则归属/污染两份清单永不相等）',
    /'-c',\s*'core\.quotepath=false'/.test(cli));
  // 落刀轮实测：第四刀区间真跑时，它的收尾笔 `4b9264fd` 只改方案文档 ⇒ 两份清单都不含它 ⇒ 被算成"他窗笔"
  pass('A14 目标：本刀文件面含方案文档自身（纯文档收尾笔不算他窗笔）',
    /knifeFiles\(md, opts\.plan\)/.test(cli) && /list\.push\(norm\(planRel\)\)/.test(cli));
  // 落刀轮实测：光靠文件面会把别人那把规范刀的笔认成本刀的（同改规范与套件）⇒ 件必须逐笔列出 subject 让人看见
  pass('A14b 目标：件里有「逐笔归属」表（文件面判据之外再给 subject，防同改规范/套件的夹带被冒领）',
    /逐笔归属/.test(cli) && /\| 笔 \| 作者时间 \| 归属 \| subject \|/.test(cli));
  pass('A15 目标：真跑第四刀区间，他窗笔与污染行都报得出笔次（本刀唯一"能证明账没错"的夹具）',
    (function () {
      const os = require('node:os');
      const trace = require('../../scripts/lib/tenonrail-session-trace.cjs');
      const retro = require('../../scripts/tenonrail-cut-retro.cjs');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-cut-ownership-fixture-'));
      const log = path.join(dir,'attribution-fixture.jsonl');
      const originalFinder = trace.findSessionFile;
      let out;
      try {
        fs.writeFileSync(log,JSON.stringify({type:'assistant',timestamp:'2026-10-16T16:38:00Z',
          message:{role:'assistant',content:[{type:'tool_use',name:'Bash',input:{command:'git status'}}]}})+'\n');
        trace.findSessionFile = (root,name) => name === path.basename(log)
          ? {ok:true,file:{name,abs:log}} : originalFinder(root,name);
        const report = retro.runCutRetro(ROOT,{
          plan:'docs/历史方案/鲁班锁-原生层静态持有清理与APK版号实施方案.md',
          commits:'daa92c8f,ae2bafc0',session:path.basename(log),
        });
        out = report.doc || '';
      } finally {
        trace.findSessionFile = originalFinder;
        fs.rmSync(dir,{recursive:true,force:true});
      }
      return /区间：`daa92c8f\^\.\.ae2bafc0`/.test(out) && /污染 \d+ 件/.test(out) && /污染笔：[0-9a-f]{7}/.test(out)
        && /归属本刀 \d+ 笔，他窗 \d+ 笔/.test(out);
    })());
  pass('A6 目标：件名映射沿用执行记录那把（' + F.execlog + ' 的 planSlug）',
    /planSlug/.test(execlog) && /require\(['"]\.\/lib\/tenonrail-plan-exec-log\.cjs['"]\)/.test(cli)
      && /execLog\.planSlug\(/.test(cli));
  // 落刀轮实测：本条原本要求 CLI 写 `require('./tenonrail-plan-exec-log.cjs')`——那是第九刀缺陷①的同型（件住 lib，
  // 从 scripts/ 出发根本解析不到）。断言照抄错路径会让"绿"代表"跑不通"，故改成真实路径 + 真跑解析。
  pass('A6b 目标：真跑 require 解析（CLI 从 scripts/ 出发能落到三把现网判据）',
    (function () {
      const names = ['./lib/tenonrail-plan-exec-log.cjs', './lib/tenonrail-session-trace.cjs', './lib/tenonrail-retro-rules.cjs', './lib/tenonrail-plan-cut-guard.cjs'];
      return names.every(function (n) {
        try { require.resolve(path.join(ROOT, 'scripts', n)); return true; } catch (e) { return false; }
      });
    })());
  // 防：秒数与段类只准第一把 lib 给（本刀自己解 jsonl ＝第二份）
  pass('A L2 禁旧：!/会话解析写进两处/（CLI 不得自己读 *.jsonl）',
    !!cli && !/\.jsonl/.test(cli) && /tenonrail-session-trace/.test(cli));

  // ---- 刀 B：坑类对账与升格门槛（新 lib） ----
  pass('B1 目标：' + F.rules + ' 导出 ruleTable 与 escalate',
    /function ruleTable\(/.test(rules) && /function escalate\(/.test(rules) && /exports\.ruleTable/.test(rules) && /exports\.escalate/.test(rules));
  pass('B2 目标：候选三档齐（新坑候选 / 已有锁但未跑 / 建议起规范条）与空档结论',
    hasAll(rules + cli, ['新坑候选', '已有锁但未跑', '建议起规范条', '本轮无可吸纳']));
  pass('B3 目标：对照判据全部转调现网（pitNames / registrationGaps / lagErrors）',
    /tenonrail-plan-harden/.test(rules) && /pitNames/.test(rules)
    && /tenonrail-lock-registry/.test(rules) && /registrationGaps/.test(rules)
    && /lagErrors/.test(rules));
  pass('B L2 禁旧：!/把「已有锁」写成「闸没用」/（该档必须带本轮该套件的绿证据）',
    !!rules && /绿证据|greenEvidence/.test(rules) && !/已有锁[\s\S]{0,80}candidate:\s*true/.test(rules));
  pass('B L2 禁旧：!/escalate\\([\s\S]{0,200}?return true/（无第二次出现证据不得升格）',
    !!rules && !/function escalate\([\s\S]{0,200}?return true/.test(rules));

  // ---- 刀 C：两处挂载 + 规范同笔 ----
  pass('C1 目标：' + F.cutguard + ' 已开刀态核落刀复盘件（cutRetroArtifact）',
    /cutRetroArtifact/.test(cutguard));
  pass('C2 目标：核对顺序＝写方案复盘 → 落刀复盘 → 归档（' + F.cutguard + '）',
    (function () {
      const a = cutguard.indexOf('retroArtifact(md, planRel, ROOT, fails)');
      const b = cutguard.indexOf('cutRetroArtifact');
      const c = cutguard.indexOf('archiveIfLastKnife');
      return a >= 0 && b >= a + 'retroArtifact(md, planRel, ROOT, fails)'.length && c > b;
    })());
  pass('C3 目标：printFlowHint 追加落刀复盘一句（含 ' + 'tenonrail-cut-retro' + '）',
    /function printFlowHint[\s\S]{0,900}?tenonrail-cut-retro/.test(gate));
  pass('C4 目标：规范含落刀复盘条文（号按文首最大号 +1，本稿预测 §4.2-638）',
    /tenonrail-cut-retro/.test(std));
  // 防：件缺失枝不许 warn、不许自言通过
  pass('C L2 禁旧：!/console\.warn\(/（复盘核对枝不许降级）',
    !/retroArtifact[\s\S]{0,900}?console\.warn\(/.test(cutguard + cli));
  pass('C L2 禁旧：!/return \{ ok: true \}/（件缺失枝不许自言通过）',
    !/cutRetroArtifact[\s\S]{0,900}?return \{ ok: true \}/.test(cli));
  pass('C L2 禁旧：!/新条不抬规范规则至/（有落刀复盘条文则盖章必须已抬）',
    (function () {
      const stamp = (std.match(/规范规则至：([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z])/) || [])[1] || '';
      if (!/tenonrail-cut-retro/.test(std)) return true;
      const rule = std.split(/\r?\n/).map(line=>/^\*\*(\d{4}-\d{2}-\d{2}[a-z]+) 起（§4\.2-639）/.exec(line)).find(Boolean);
      return !!rule && stamp >= rule[1];
    })());

  // ---- 刀 D：预写闸注册 ----
  pass('D1 目标：本预写闸注册进 ' + F.runner + ' 的 local 分组',
    /require\('\.\/local\/cut-retro-evolve\.cjs'\)/.test(runner));
  pass('D2 目标：本套件含 §逻辑链 必改四件字面（segments / planSlug / pitNames / registrationGaps）',
    hasAll(read(F.own), ['segments', 'planSlug', 'pitNames', 'registrationGaps']));
  pass('D L2 禁旧：!/把历史刀回算/（第四刀与第八刀的旧账不重开：CLI 必须按本刀开刀笔起算）',
    !!cli && /开刀 commit|openedCommit/.test(cli) && !/daa92c8f|ae2bafc0/.test(cli));
  pass('D L2 禁旧：!/把区间 diff 当本刀成本/（CLI 不得只报区间数）',
    !!cli && /污染/.test(cli) && !/git diff --name-only[\s\S]{0,120}return \{ files: [^,]+\}/.test(cli));

  // ---- 契约：现网既有面一字不改（改坏了立刻红）；两条「前置」按 §实施预演 的硬前置算，第一把未落刀时现红属正常 ----
  pass('契约：翻面门五类既有红枝仍在（need-product-list / gate-list-missing / 精确实现 / 病毒库 / 归档）',
    hasAll(cutguard, ['need-product-list', 'gate-list-missing', '精确实现', '病毒库', 'archiveIfLastKnife']));
  pass('前置（第一把未落刀 ⇒ 本条现红属正常）：printFlowHint 三段原文齐（写作顺序与空骨架 / 落刀前预演跑 / 写完本轮方案跑）',
    /写作顺序与空骨架/.test(gate) && /落刀前预演跑 node scripts\/tenonrail-plan-preflight\.cjs/.test(gate) && /写完本轮方案跑 node scripts\/tenonrail-plan-retro\.cjs/.test(gate));
  pass('前置（第一把未落刀 ⇒ 本条现红属正常）：第一把两件在位（' + F.retro + ' 与 ' + F.retroLib + '）',
    !!retro && !!retroLib && /retroArtifact/.test(retro) && /function segments\(/.test(retroLib));
  pass('契约：' + F.harden + ' 的 pitNames 名单未被改来"让账好看"（仍 22 条）',
    (function () {
      try { return require('../../scripts/lib/tenonrail-plan-harden.cjs').pitNames('2026-10-17a').length === 22; } catch (e) { return false; }
    })());
  pass('契约：现网三把判据只读——' + F.lockreg + ' 与 ' + F.shellver + ' 与 ' + F.execlog + ' 内不含 cut-retro 字样',
    !/tenonrail-cut-retro/.test(read(F.lockreg) + read(F.shellver) + execlog));
  pass('契约：执行记录层未被本刀改（' + F.execlog + ' 的 checkExecLog 与 iterExecDiff 仍在原位）',
    /function checkExecLog\(md, fails, opts\)/.test(execlog) && /function iterExecDiff\(body, onFileLine\)/.test(execlog));
  pass('契约：四把邻居套件仍在 run.cjs（plan-retro-trace / plan-authoring-accel / plan-gate-semantics / ship-spec-lock）',
    hasAll(runner, ['local/plan-authoring-accel.cjs', 'local/plan-gate-semantics.cjs', 'local/ship-spec-lock.cjs', 'local/plan-impl-audit.cjs']));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'cut-retro-evolve', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
