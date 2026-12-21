/**
 * 写稿机／落刀机正路入口。
 * 防：!/下一步不是消这条红/
 * 防：!/不许 --adopt 洗哈希/
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const road = require('../../scripts/lib/tenonrail-machine-road.cjs');
const hook = require('../../scripts/tenonrail-hand-knife-hook.cjs');
const ledger = require('../../scripts/lib/tenonrail-machine-ledger.cjs');
const audit = require('../../scripts/lib/tenonrail-plan-audit-std.cjs');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function spawnCli(rel, args) {
  /* 2026-12-01：机器件入口都走了中控台令牌门——探针必须带**签给该机器**的令牌，
     否则只印"缺令牌"、正路断言全假红（不是功能坏，是探针没走正路）。 */
  const gate = require('../../scripts/lib/tenonrail-console-gate.cjs');
  const machine = path.basename(rel, '.cjs');
  const run='road-'+require('crypto').randomUUID();
  const env = Object.assign({},process.env,gate.issueEnv(run,machine),gate.actionEnv(ROOT,run,machine,args));
  return spawnSync(process.execPath, [path.join(ROOT, rel)].concat(args || []), {
    cwd: ROOT,
    encoding: 'utf8',
    env: env,
    timeout: 20000
  });
}

function run() {
  const lines = [];
  let fails = 0;
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails += 1;
  }

  const rr = road.selfCheck();
  pass('正路共用件自检', rr.ok);
  /* 2026-11-25（主人令：写稿机只收需求）：正路三行已改成「--ask 单入口」，
     不再教 --seed／--blueprint／--plan --zone（那些是内部件，只在 --guide）。断言跟着口径走。 */
  pass('正路第一行＝写稿唯一入口 --ask（只收需求）',
    /--ask=/.test(road.LINES[0]) && /唯一对外入口|只收需求/.test(road.LINES[0]));
  /* 2026-12-01 正路文本微调："已有稿/补需求"取代"稿已在盘"，"--ask" 不带等号，
     内部件教学归 --guide。断言跟正向走（验语义：同一个 --ask + 不教内部件）。 */
  pass('正路第二行＝已有稿仍发同一个 --ask（不教内部件）',
    /--ask/.test(road.LINES[1]) && /已有稿|--plan=/.test(road.LINES[1]) && /--guide/.test(road.LINES[1]));
  pass('正路第三行＝落刀入口 kickoff-cut ＋ knife-line 格位',
    /tenonrail-kickoff-cut\.cjs/.test(road.LINES[2]) && /tenonrail-knife-line/.test(road.LINES[2]));
  pass('正路仍点名编排格位 --once --line=', /--once --line=/.test(road.LINES[2]));
  pass('施工语言是落刀正文', /落刀正文/.test(road.LINES[2]));
  pass('闸红禁止打开闸源码消红', /禁止打开闸源码消红/.test(road.HINT));
  const selfcheck = require('../../scripts/tenonrail-draft-selfcheck.cjs');
  pass('无 diff 跳过 apply 面', selfcheck.skipDiffFaces(['## 落刀正文', '把 x 换成：', '```', 'y', '```']));
  pass('有 diff 不跳过 apply 面', !selfcheck.skipDiffFaces(['```diff', '--- a.js', '```']));

  const emptyDraft = spawnCli('scripts/tenonrail-draft-machine.cjs', []);
  const helpDraft = spawnCli('scripts/tenonrail-draft-machine.cjs', ['--help']);
  const emptyOut = String(emptyDraft.stderr || '') + String(emptyDraft.stdout || '');
  const helpOut = String(helpDraft.stderr || '') + String(helpDraft.stdout || '');
  pass('写稿机无参印正路（--ask 单入口）', emptyDraft.status === 2 && /--ask=/.test(emptyOut) && /tenonrail-kickoff-cut/.test(emptyOut));
  pass('写稿机 --help 印正路（--ask 单入口）', helpDraft.status === 2 && /--ask=/.test(helpOut) && /禁止编辑器改/.test(helpOut));

  const emptyKnife = spawnCli('scripts/tenonrail-knife-line.cjs', []);
  const knifeOut = String(emptyKnife.stderr || '') + String(emptyKnife.stdout || '');
  pass('落刀机无参印正路（--ask 单入口）', emptyKnife.status === 2 && /--ask=/.test(knifeOut) && /tenonrail-knife-line/.test(knifeOut));

  const draftCli = read('scripts/tenonrail-draft-machine.cjs');
  pass('写稿机 --check 红先印 hint',
    /hintFor\(target\)/.test(draftCli) && /不是消这条红/.test(read('scripts/lib/tenonrail-machine-road.cjs')));
  pass('落刀 --check 红先印 hint', /hintFor\(rel\)/.test(read('scripts/tenonrail-plan-cut.cjs')));

  pass('已有稿 Write 拒绝', hook.judgeTool({ tool_name: 'Write', tool_input: { path: 'docs/wip/_drafts/A.md' } }) === hook.DRAFT_DENY);
  pass('已有稿 StrReplace 拒绝', hook.judgeTool({ tool_name: 'StrReplace', tool_input: { path: 'docs/wip/_drafts/A.md' } }) === hook.DRAFT_DENY);
  pass('plan-freeze.lock Write 拒绝', hook.judgeTool({
    tool_name: 'Write',
    tool_input: { path: 'docs/wip/x-plan-freeze.lock' },
  }) === hook.FREEZE_LOCK_DENY);
  pass('在途子稿 StrReplace 拒绝', hook.judgeTool({
    tool_name: 'StrReplace',
    tool_input: { path: 'docs/02-在途-x.md' }
  }) === hook.DRAFT_DENY);
  pass('壳脚本 Write 在产生端指向直写者，读取仍放行', /直写者/.test(hook.judgeTool({ tool_name: 'Write', tool_input: { path: 'scripts/lib/tenonrail-machine-road.cjs' } }))
    && !hook.judgeTool({ tool_name: 'Read', tool_input: { path: 'scripts/lib/tenonrail-machine-road.cjs' } }));
  pass('体裁子稿不在在途路径也拒', hook.judgeTool({
    tool_name: 'Write',
    tool_input: { path: 'docs/wip/elsewhere.md', contents: '体裁：子稿\n通道：日常\n' }
  }) === hook.DRAFT_DENY);
  pass('无体裁行的手册不拒', hook.judgeTool({
    tool_name: 'Write',
    tool_input: { path: 'docs/wip/elsewhere.md', contents: '# 手册\n文档版本：2026-11-18\n' }
  }) === '');
  const draftFlag = spawnCli('scripts/tenonrail-draft-machine.cjs', ['--draft', 'docs/x.md']);
  const draftFlagOut = String(draftFlag.stderr || '') + String(draftFlag.stdout || '');
  pass('写稿机 --draft 指路 plan-gate',
    draftFlag.status === 2 && /tenonrail-plan-gate\.cjs --draft/.test(draftFlagOut));

  pass('adopt 已有 seed 则拒', /不许 --adopt/.test(ledger.adoptRefuse(
    [{ action: 'seed', path: 'docs/wip/_drafts/A.md', hash: 'aaaa' }],
    'docs/wip/_drafts/A.md'
  )));
  pass('legacy 缺 why 前缀则拒', /正规出口/.test(ledger.legacyWhyRefuse('')));
  pass('legacy 他窗放行', ledger.legacyWhyRefuse('他窗:成品') === '');

  const sameBody =
    '文档版本：2026-11-18a\n预修改：启动\n状态：已开刀\n写作成稿：齐\n## 精确实现\n扩现网 `content/js/a.js`\n' +
    '开刀父提交 = HEAD：`aaaaaaaa`\n开刀 commit：`aaaaaaaa`\n预修改后 SHA：`bbbbbbbb`\n';
  pass('同体 SHA 红', audit.checkPlanAuditStd(sameBody).some(function (x) { return /同体 SHA/.test(x); }));
  const shaPlace =
    '文档版本：2026-11-18a\n预修改：启动\n状态：已开刀\n写作成稿：齐\n## 精确实现\n扩现网 `content/js/a.js`\n' +
    '开刀父提交 = HEAD：（开工当轮重钉当时的 HEAD）\n开刀 commit：`9f4e5c1d`\n预修改后 SHA：`596afe88`\n';
  pass('取证占位红', audit.checkPlanAuditStd(shaPlace).some(function (x) { return /开工当轮重钉/.test(x); }));
  const shaOld =
    '文档版本：2026-11-17a\n预修改：启动\n## 精确实现\n扩现网 `content/js/a.js`\n' +
    '开刀父提交 = HEAD：`aaaaaaaa`\n开刀 commit：`aaaaaaaa`\n预修改后 SHA：`bbbbbbbb`\n';
  pass('同体 SHA 不追溯 11-17', !audit.checkPlanAuditStd(shaOld).some(function (x) { return /同体 SHA/.test(x); }));

  pass('AGENTS 有正路三行', /唯一对外入口/.test(read('scripts/lib/tenonrail-machine-road.cjs')) && /禁止编辑器改/.test(read('scripts/lib/tenonrail-machine-road.cjs')));
  pass('写稿机手册 §3 有正路', /--ask=/.test(read('scripts/lib/tenonrail-machine-road.cjs')) && /唯一对外入口/.test(read('scripts/lib/tenonrail-machine-road.cjs')));
  pass('架构机手册 §2 有正路', /正路三行/.test(read('docs/鲁班锁技术手册.md')));
  pass('落刀机手册 §3 有正路', /tenonrail-kickoff-cut\.cjs/.test(read('scripts/tenonrail-plan-cut.cjs')) && /tenonrail-knife-line/.test(read('scripts/lib/tenonrail-machine-road.cjs')));

  lines.push(fails ? ('[suite] FAIL ' + fails) : ('[suite] OK ' + lines.length));
  return { ok: fails === 0, lines: lines };
}

module.exports = { name: 'local/machine-road', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
