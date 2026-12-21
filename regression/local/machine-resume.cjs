'use strict';
/**
 * P2-8：写稿机／开工链 --resume
 * 防：!/下一步不是消这条红/
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const resume = require('../../scripts/lib/tenonrail-machine-resume.cjs');

/* 2026-11-23（探路净环境闸）：被 spawn 的宿主 CLI 都挂了清扫钩子，探路时会拖 3 秒以上并可能
   被 timeout 判红。这里显式给子进程净环境标记（TENONRAIL_SWEEP_OFF），是 `tenonrail-probe-env-gate` 认的写法。 */
/* 2026-11-30 令牌门改造适配：探针带令牌，模拟真实受控调用（否则裸调被令牌门 BLOCKED 而非测到真实行为）。 */
const PROBE_TOKEN = (function () {
  try { return require(path.join(ROOT, 'scripts/lib/tenonrail-console-gate.cjs')).issueEnv('suite-probe-resume', 'tenonrail-draft-machine').TENONRAIL_CONSOLE_TOKEN; }
  catch (e) { return ''; }
})();
const PROBE_ENV = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1', PROBE_ENV: '1', TENONRAIL_CONSOLE_TOKEN: PROBE_TOKEN });

function spawnCli(args) {
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-draft-machine.cjs')].concat(args || []), {
    cwd: ROOT, encoding: 'utf8', timeout: 30000, env: PROBE_ENV,
  });
}

function spawnKickoff(args) {
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-kickoff-cut.cjs')].concat(args || []), {
    cwd: ROOT, encoding: 'utf8', timeout: 30000, env: PROBE_ENV,
  });
}

function verifySpecHistory(pass, specForFile) {
  const os = require('node:os');
  const temp = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'tenonrail-spec-'));
  const reports = [path.join(root, 'receipts.jsonl')];
  const file = 'content/caption.js';
  const draft = 'docs/caption.md';
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  const git = (...args) => require('node:child_process').execFileSync('git',
    ['-c', 'user.name=fixture', '-c', 'user.email=fixture@localhost', ...args],
    { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const record = (commit, ok) => fs.appendFileSync(reports[0], JSON.stringify({ raw: {
    machine: 'kickoff', ok, runId: commit, recovery: { draft, commit, state: ok ? 'cut-verified' : 'cut-stopped' },
  } }) + '\n');
  const snapshot = () => specForFile(file, { root, reports });
  const cut = (before, after) => {
    const fence = '```';
    fs.writeFileSync(path.join(root, draft), ['## 已拍板', '| 1 | ' + after + ' |', '## 落刀正文',
      '块 1：`' + file + '`。原文：', fence, before, fence, '换成：', fence, after, fence, ''].join('\n'));
    fs.writeFileSync(path.join(root, file), after + '\n');
    git('add', '--', file, draft);
    git('commit', '-qm', after);
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '-q');
    fs.mkdirSync(path.join(root, 'content'));
    fs.mkdirSync(path.join(root, 'docs'));
    fs.writeFileSync(path.join(root, file), 'caption = previous;\n');
    git('add', '--', file);
    git('commit', '-qm', 'baseline');
    const first = cut('caption = previous;', 'caption = active;');
    record(first, false);
    pass('取消的规格不生效', snapshot().current === null);
    record(first, true);
    record(first, true);
    pass('同一验收重读一次，现行决定指向原稿', snapshot().history.length === 1 && snapshot().current.draft === draft);
    const rollback = cut('caption = active;', 'caption = previous;');
    pass('未经复验的回滚保留上次历史，现行待核', snapshot().status === 'pending-verification');
    record(rollback, true);
    pass('已验回滚保留前后行为与验收身份', snapshot().current.blocks[0].newText === 'caption = previous;');
    const next = cut('caption = previous;', 'caption = latest;');
    record(next, true);
    record(first, true);
    const final = snapshot();
    pass('同一行为再改按 Git 先后读回，迟到旧回执不覆盖', final.current.commit === next
      && final.history.map(x => x.commit).join() === [next, rollback, first].join());
    fs.appendFileSync(reports[0], '{');
    pass('凭据被截断保留历史并暂停现行判断', snapshot().status === 'incomplete' && snapshot().current === null);
  } finally {
    if (path.dirname(fs.realpathSync(root)) === temp) fs.rmSync(root, { recursive: true, force: true });
  }
}

function spawnFixtureResume(label, resolver, root, plan, ledger) {
  const driver = [
    'const [modulePath,label,resolver,root,plan,ledger]=process.argv.slice(1);',
    'const resume=require(modulePath);',
    'process.exitCode=resume.handleResume(label,resume[resolver],{root,ledgerFile:ledger,argv:["--resume","--plan="+plan]});',
  ].join(' ');
  return spawnSync(process.execPath, ['-e', driver, path.join(ROOT,'scripts/lib/tenonrail-machine-resume.cjs'),
    label, resolver, root, plan, ledger], {cwd:root, encoding:'utf8', timeout:30000, env:PROBE_ENV});
}

function run() {
  const fixture = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-machine-resume-suite-'));
  try { return runFixture(fixture); }
  finally { fs.rmSync(fixture, {recursive:true, force:true}); }
}

function runFixture(fixture) {
  const lines = [];
  let fails = 0;
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails += 1;
  }

  const sc = resume.selfCheck();
  pass('resume 库 selfCheck', sc.ok);

  const emptyLedger = path.join(fixture, 'empty.jsonl');
  fs.writeFileSync(emptyLedger, '', 'utf8');
  const miss = spawnSync(process.execPath, [
    path.join(ROOT, 'scripts/tenonrail-draft-machine.cjs'), '--resume',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000,
    env: Object.assign({}, PROBE_ENV, { TENONRAIL_WORK_REPORT_FILE: emptyLedger }) });
  const missOut = String(miss.stdout || '') + String(miss.stderr || '');
  pass('写稿 --resume 无账无 plan exit 2', miss.status === 2);
  pass('写稿 --resume 无状态给用法', /--plan=|没有写稿机收工账/.test(missOut));

  const tmp = path.join(fixture, 'work.jsonl');
  const plan = 'docs/wip/_drafts/resume-suite.md';
  const planFull = path.join(fixture, plan);
  fs.mkdirSync(path.dirname(planFull), { recursive: true });
  fs.writeFileSync(planFull, '# suite\n文档版本：2026-11-23\n状态：未开刀\n', 'utf8');
  const wr = require('../../scripts/lib/tenonrail-work-report.cjs');
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  wr.end({
    machine: 'draft', phase: 'fill', ok: false, head: 'abc',
    next: 'node scripts/tenonrail-draft-machine.cjs --blueprint ' + plan,
    signals: [{ kind: 'draft-structure', target: plan, text: 'x', severity: 'blocking' }],
  }, { file: tmp });

  const okDraft = spawnFixtureResume('写稿', 'resolveDraftResume', fixture, plan, tmp);
  const okOut = String(okDraft.stdout || '');
  const stepLines = okOut.split(/\r?\n/).filter(function (ln) { return /^下一步：/.test(ln); });
  pass('写稿 --resume 有账印唯一下一步', okDraft.status === 0 && stepLines.length === 1
    && stepLines[0].indexOf('--blueprint') > 0);

  const koMiss = spawnSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-kickoff-cut.cjs'), '--resume'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
    env: Object.assign({}, PROBE_ENV, { TENONRAIL_WORK_REPORT_FILE: emptyLedger }),
  });
  pass('开工 --resume 无账 exit 2', koMiss.status === 2);

  const kickRep = wr.fromKickoff({
    ok: false, plan: plan, steps: [{ id: 'apply', ok: false, note: '红' }],
  });
  pass('fromKickoff 收工 machine=kickoff', kickRep.machine === 'kickoff' && kickRep.channel === 'assembly');
  wr.end(kickRep, { file: tmp });
  const okKo = spawnFixtureResume('开工', 'resolveKickoffResume', fixture, plan, tmp);
  const koOut = String(okKo.stdout || '');
  pass('开工 --resume 给出 kickoff-cut', okKo.status === 0 && /下一步：.*kickoff-cut/.test(koOut));

  const road = require('../../scripts/lib/tenonrail-machine-road.cjs');
  pass('正路三行点名 --resume', /--resume/.test(road.LINES[3]));
  pass('正路三行点名 --follow', /--follow/.test(road.LINES[3]));
  pass('续跑状态路径导出', resume.STATE_REL === 'docs/wip/_机器续跑.state.json');
  /* 2026-11-27 C1/C2：续跑白名单纳入今晚人肉找的三条幂等命令；
     legacy-apply 是灰区不可逆动作，故意不进白名单（反向锁，防被顺手放宽）。 */
  pass('续跑白名单：凭据续签自动', resume.isFollowCmd('node scripts/lib/tenonrail-deliver-receipt.cjs --resign docs/wip/x.md'));
  pass('续跑白名单：工具册同步自动', resume.isFollowCmd('node scripts/tenonrail-tool-registry.cjs --sync'));
  pass('反锁：legacy-apply 仍须人点名（不进自动白名单）',
    !resume.isFollowCmd('node scripts/lib/tenonrail-machine-ledger.cjs --legacy-apply content/js/a.js --why=他窗:x'));
  // 状态由机器库写入机器根，产品仓的忽略规则不会保护它。
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  pass('续跑状态已 gitignore', resume.STATE_REL === 'docs/wip/_机器续跑.state.json' &&
    gi.split(/\r?\n/).some(line => line === resume.STATE_REL || line === '/' + resume.STATE_REL));

  lines.push(fails ? ('[suite] FAIL ' + fails) : ('[suite] OK ' + lines.length));
  verifySpecHistory(pass, require('../../scripts/tenonrail-continue.cjs').specForFile);
  return { ok: fails === 0, lines: lines };
}

module.exports = { name: 'local/machine-resume', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}