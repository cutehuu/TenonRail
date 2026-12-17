#!/usr/bin/env node
'use strict';
/**
 * 写稿机／开工链断点续跑（P2-8，2026-11-23；E3 加深 2026-11-24）
 * 读收工账 + 交付凭据 + 蓝图差格，给出一条可抄命令（--run 跑一步；--follow 多步到停／上限）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const STATE_REL = 'docs/wip/_机器续跑.state.json';
const FOLLOW_DEFAULT_MAX = 12;
const oldToolsCommand = 'node scripts/tenonrail-tool-registry.cjs --sync';
const toolsCommand = 'node scripts/tenonrail-console.cjs 造零件 --exec --registry=tools --sync';
const oldCatalogCommand = 'node scripts/lib/tenonrail-machine-books.cjs catalog --write';
const catalogCommand = 'node scripts/tenonrail-console.cjs 账本馆 catalog --write --exec';

/** follow 可执行白名单（不发版、不落刀 apply；开工须 --supervisor） */
const FOLLOW_ALLOW = [
  /^node scripts\/tenonrail-draft-machine\.cjs --(?:blueprint|fill|deliver|renew|check)\b/,
  /^node scripts\/tenonrail-single-writer\.cjs --check\b/,
  /^node scripts\/tenonrail-evolution-machine\.cjs --intake\b/,
  /^node scripts\/tenonrail-kickoff-cut\.cjs(?:\s+--supervisor)?\s+docs\/wip\/\S+\.md$/,
  /* 2026-11-27 C1/C2：今晚人肉找的四条续签/同步命令纳入白名单——
     机器给了 next 却自动跑不了，等于没给。都是幂等、可审计的动作。 */
  /^node scripts\/lib\/tenonrail-deliver-receipt\.cjs --resign\s+docs\/wip\/\S+\.md$/,
  /^node scripts\/tenonrail-tool-registry\.cjs --sync$/,
  /^node scripts\/lib\/tenonrail-machine-books\.cjs catalog --write$/,
  /* --legacy-apply 故意不进自动白名单：它是灰区不可逆补账，仍须人点名（主人裁决）。 */
];
const FOLLOW_DENY = [
  /deploy-orchestrator/,
  /release-auto/,
  /tenonrail-knife-line\.cjs/,
  /deploy:fast|ota_fast|ota-only/i,
];

function norm(rel) { return String(rel || '').replace(/\\/g, '/'); }

function argVal(argv, name) {
  const hit = (argv || []).filter(function (a) { return a.indexOf(name + '=') === 0; })[0];
  return hit ? hit.slice(name.length + 1) : '';
}

/** 收工账 next 里「（…）」是说明，续跑只认 node 命令本体 */
function cmdFromNext(next) {
  const s = String(next || '').trim();
  if (!s) return '';
  const cut = s.split(/[（(]/)[0].trim();
  if (/^node scripts\/lib\/tenonrail-deliver-receipt\.cjs --resign docs\/wip\/[^\s]+\.md$/.test(cut)) return cut;
  if (/^node scripts\/[A-Za-z0-9_.-]+\.cjs\b/.test(cut)) return cut.replace(/\s+/g, ' ').trim();
  return '';
}

function planExists(plan, root = ROOT) {
  const p = norm(plan);
  if (!p || !/\.md$/i.test(p)) return false;
  try { return fs.existsSync(path.join(root, p)); } catch (e) { return false; }
}

function planFromText(blob) {
  const m = String(blob || '').match(/docs\/[\w./\-_]+\.md/);
  return m ? norm(m[0]) : '';
}

function readReports(opts) {
  const wr = require('./tenonrail-work-report.cjs');
  const o = opts || {};
  const ro = { sinceHours: Number(o.sinceHours) || 168 };
  if (o.ledgerFile) ro.file = o.ledgerFile;
  else if (String(process.env.TENONRAIL_WORK_REPORT_FILE || '').trim()) {
    ro.file = String(process.env.TENONRAIL_WORK_REPORT_FILE).trim();
  }
  let rows = wr.read(ro);
  if (o.machine) rows = rows.filter(function (r) { return r.machine === o.machine; });
  rows.sort(function (a, b) { return (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0); });
  return rows;
}

function latestForPlan(rows, plan) {
  const p = norm(plan);
  if (!p) return rows[0] || null;
  const hit = rows.filter(function (r) {
    if (norm(r.next || '').indexOf(p) >= 0) return true;
    return (r.signals || []).some(function (s) { return norm(s.target) === p; });
  });
  return (hit[0] || rows[0]) || null;
}

function deriveDraftCmd(plan) {
  const dm = require('./tenonrail-draft-machine.cjs');
  let bp;
  try { bp = dm.deriveBlueprint(plan); } catch (e) {
    return { cmd: 'node scripts/tenonrail-draft-machine.cjs --blueprint ' + plan, why: '蓝图读失败，先摊开差格' };
  }
  if (!bp || (bp.na && bp.na.length)) {
    return { cmd: 'node scripts/tenonrail-draft-machine.cjs --blueprint ' + plan, why: '先 --blueprint 定位差格' };
  }
  const req = (bp.slots || []).filter(function (s) { return s && !s.optional; });
  if (req.length) {
    return {
      cmd: 'node scripts/tenonrail-draft-machine.cjs --blueprint ' + plan,
      why: '尚差 ' + req.length + ' 格，先蓝图定下一格',
    };
  }
  return { cmd: 'node scripts/tenonrail-draft-machine.cjs --deliver ' + plan, why: '机械槽已空，走交付门' };
}

/**
 * @param {{ argv?: string[], plan?: string, sinceHours?: number, ledgerFile?: string, run?: boolean }} opts
 */
function resolveDraftResume(opts) {
  const o = opts || {};
  const argv = o.argv || [];
  const hours = Number(argVal(argv, '--hours')) || o.sinceHours || 168;
  const run = argv.indexOf('--run') >= 0 || o.run === true;
  let plan = norm(argVal(argv, '--plan') || o.plan || '');

  const rows = readReports({ machine: 'draft', sinceHours: hours, ledgerFile: o.ledgerFile });
  if (!plan) {
    const latest = rows[0];
    if (latest) {
      const sig = (latest.signals || []).filter(function (s) { return /\.md$/i.test(norm(s.target)); })[0];
      if (sig) plan = norm(sig.target);
      else plan = planFromText(latest.next);
    }
  }
  if (!plan) {
    return {
      ok: false, code: 2,
      why: '近 ' + hours + 'h 没有写稿机收工账，也没有 --plan=：给稿路径',
      cmd: '',
    };
  }
  if (!planExists(plan,o.root)) {
    return { ok: false, code: 2, why: '稿不在盘：' + plan, cmd: '', plan: plan };
  }

  const rec = require('./tenonrail-deliver-receipt.cjs');
  if (rec.verify(plan,o.root).ok) {
    return {
      ok: true, code: 0, plan: plan, run: run,
      cmd: 'node scripts/tenonrail-kickoff-cut.cjs ' + plan,
      why: '交付凭据已绿：续开工落刀链',
    };
  }

  const latest = latestForPlan(rows, plan);
  if (latest && !latest.ok && latest.next) {
    const fromLedger = cmdFromNext(latest.next);
    if (fromLedger && fromLedger.indexOf(plan) >= 0) {
      return { ok: true, code: 0, plan: plan, run: run, cmd: fromLedger, why: '收工账 next（' + latest.phase + '）' };
    }
    if (latest.signals && latest.signals.some(function (s) {
      return s.kind === 'draft-machine-gap' || s.kind === 'tool-anomaly';
    })) {
      return {
        ok: true, code: 0, plan: plan, run: run,
        cmd: 'node scripts/tenonrail-evolution-machine.cjs --intake --hours=1',
        why: '机器件缺口：先进化机 intake',
      };
    }
    if (latest.signals && latest.signals.some(function (s) { return s.kind === 'pending-commit' || s.kind === 'part-gap'; })) {
      return {
        ok: true, code: 0, plan: plan, run: run,
        cmd: 'node scripts/tenonrail-single-writer.cjs --check',
        why: '暂存面／流程缺环：先单写者闸',
      };
    }
  }

  const derived = deriveDraftCmd(plan);
  return { ok: true, code: 0, plan: plan, run: run, cmd: derived.cmd, why: derived.why };
}

function isKickoffRow(r) {
  const wr = require('./tenonrail-work-report.cjs');
  return wr.isKickoffMachine(r && r.machine, r);
}

/**
 * @param {{ argv?: string[], plan?: string, sinceHours?: number, ledgerFile?: string, run?: boolean, supervisor?: boolean }} opts
 */
function resolveKickoffResume(opts) {
  const o = opts || {};
  const argv = o.argv || [];
  const hours = Number(argVal(argv, '--hours')) || o.sinceHours || 168;
  const run = argv.indexOf('--run') >= 0 || o.run === true;
  const supervisor = argv.indexOf('--supervisor') >= 0 || o.supervisor === true;
  let plan = norm(argVal(argv, '--plan') || o.plan || '');

  const rows = readReports({ sinceHours: hours, ledgerFile: o.ledgerFile }).filter(isKickoffRow);
  if (!plan) {
    const latest = rows[0];
    if (latest) {
      plan = planFromText(latest.next);
      if (!plan) {
        const t = (latest.signals || []).map(function (s) { return norm(s.target); })
          .filter(function (x) { return /\.md$/i.test(x); })[0];
        if (t) plan = t;
      }
    }
  }
  if (!plan) {
    return {
      ok: false, code: 2,
      why: '近 ' + hours + 'h 没有开工链收工账，也没有 --plan=：给稿路径',
      cmd: '',
    };
  }
  if (!planExists(plan,o.root)) {
    return { ok: false, code: 2, why: '稿不在盘：' + plan, cmd: '', plan: plan };
  }

  const latest = latestForPlan(rows, plan);
  let cmd = '';
  let why = '开工链可重入（已完成步会跳过）';
  if (latest && latest.next) {
    const fromLedger = cmdFromNext(latest.next);
    if (fromLedger && fromLedger.indexOf('kickoff-cut') > 0) cmd = fromLedger;
  }
  if (!cmd) {
    cmd = 'node scripts/tenonrail-kickoff-cut.cjs' + (supervisor ? ' --supervisor' : '') + ' ' + plan;
  } else if (supervisor && cmd.indexOf('--supervisor') < 0) {
    cmd = cmd.replace('tenonrail-kickoff-cut.cjs ', 'tenonrail-kickoff-cut.cjs --supervisor ');
  }
  if (latest && !latest.ok && latest.signals) {
    const st = (latest.signals[0] && latest.signals[0].text) || '';
    if (/deliver 红|交付/.test(st)) {
      why = '上次停在交付：先写稿机补齐';
      cmd = 'node scripts/tenonrail-draft-machine.cjs --resume --plan=' + plan;
    } else if (/ready 红|全仓闸/.test(st)) {
      why = '上次停在 ready：修闸后重跑开工链';
    } else if (/apply 红/.test(st)) {
      why = '上次停在 apply：对照红项修稿或产品后重跑';
    } else if (/cut-guard/.test(st)) {
      why = '上次停在 cut-guard：对齐守卫清单后重跑';
    }
  }

  return { ok: true, code: 0, plan: plan, run: run, cmd: cmd, why: why };
}

function runCmd(cmd) {
  const canonical = String(cmd || '').trim().replace(/\s+/g,' ');
  if (!isFollowCmd(canonical)) return {code:7,timedOut:false,out:'[BLOCKED] 续跑动作未登记'};
  let delegated = canonical;
  const tools = canonical === oldToolsCommand || canonical === toolsCommand;
  if (tools || canonical === oldCatalogCommand || canonical === catalogCommand) {
    // 旧收工账保留原文。仅在中控已派发的写稿或开工续跑中翻译这一条固定维护动作。
    const gate=require('./tenonrail-console-gate.cjs');
    let parent;
    try {parent=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || 'null');} catch {parent=null;}
    if (!parent || !['tenonrail-draft-machine','tenonrail-kickoff-cut'].includes(parent.machine) ||
        !Array.isArray(parent.args) || !parent.args.includes('--resume') ||
        !parent.args.some(arg=>arg==='--follow'||arg==='--run') || !gate.verifyAction(ROOT,parent.machine,parent.args).ok) {
      return {code:7,timedOut:false,out:'[BLOCKED] 重建目录需要本次续跑的中控凭据'};
    }
    delegated = tools ? toolsCommand : catalogCommand;
    const words = delegated.split(' ').slice(1);
    if (parent.taskId) words.push('--task-id=' + parent.taskId);
    return spawnStep(words);
  }
  const receipt = /^(?:node scripts\/lib\/tenonrail-deliver-receipt\.cjs|node scripts\/tenonrail-console\.cjs 写稿 --exec) --resign (docs\/[^\s]+\.md)$/.exec(canonical);
  if (receipt) return spawnStep(['scripts/tenonrail-draft-machine.cjs','--resign',receipt[1]]);
  const parts = delegated.split(/\s+/);
  if (parts[0] !== 'node' || parts.length < 2) {
    return { code: 1, timedOut: false, out: '无法解析：' + cmd };
  }
  return spawnStep(parts.slice(1));
}

function spawnStep(args) {
  const r = cp.spawnSync(process.execPath, args, {
    cwd: ROOT, encoding: 'utf8', timeout: 15 * 60 * 1000, windowsHide: true,
  });
  const timedOut = !!(r.error && r.error.code === 'ETIMEDOUT');
  const tail = (String(r.stdout || '') + String(r.stderr || '')).trim().split(/\r?\n/).slice(-5).join(' ');
  return {
    code: timedOut ? 124 : (r.status == null ? 1 : r.status),
    timedOut: timedOut,
    out: tail.slice(0, 280),
  };
}

function isFollowCmd(cmd) {
  const c = String(cmd || '').replace(/\s+/g, ' ').trim();
  if (!c || /[;&|]/.test(c)) return false;
  if (FOLLOW_DENY.some(function (re) { return re.test(c); })) return false;
  if (/^node scripts\/tenonrail-console\.cjs 写稿 --exec --resign docs\/[^\s]+\.md$/.test(c)) return true;
  if (c === toolsCommand || c === catalogCommand || /^node scripts\/tenonrail-draft-machine\.cjs --resume --plan=docs\/[^\s]+\.md$/.test(c)) return true;
  return FOLLOW_ALLOW.some(function (re) { return re.test(c); });
}

function isKickoffCmd(cmd) {
  return /tenonrail-kickoff-cut\.cjs/.test(String(cmd || ''));
}

function hasSupervisorFlag(cmd) {
  return /--supervisor\b/.test(String(cmd || ''));
}

function readFollowState() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, STATE_REL), 'utf8'));
  } catch (e) { return null; }
}

function writeFollowState(row) {
  try {
    fs.mkdirSync(path.dirname(path.join(ROOT, STATE_REL)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, STATE_REL), JSON.stringify(row, null, 2) + '\n', 'utf8');
  } catch (e) { /* 写不下不挡续跑 */ }
}

/**
 * 交付已绿时，未带 --supervisor 不得自动跑 kickoff（开工闸）。
 */
function kickoffGateMessage(plan) {
  return '交付已绿：须主人「开工」或 `--supervisor` 后跑 `node scripts/tenonrail-kickoff-cut.cjs --resume --follow --supervisor --plan='
    + plan + '`';
}

/**
 * @param {string} label
 * @param {function} resolveFn
 * @param {{ argv?: string[], plan?: string, sinceHours?: number, ledgerFile?: string }} opts
 */
function printFollow(label, resolveFn, opts) {
  const o = opts || {};
  const argv = o.argv || [];
  const supervisor = argv.indexOf('--supervisor') >= 0;
  const max = Math.max(1, Number(argVal(argv, '--max')) || FOLLOW_DEFAULT_MAX);
  /* 2026-11-27 修跑偏：原来是 argVal(argv, 'plan')，而 argv 里是 `--plan=xxx`——
     argVal 匹配 `name+'='` 前缀，'plan=' 在 '--plan=xxx' 里 indexOf=2≠0，永远取不到 ⇒
     planPin 恒空 ⇒ 从收工账取最新稿 ⇒ 明明钉了 --plan 却跑去续另一份稿。
     正解：name 传 '--plan'（186/113 行的 resolve 都是这么取）。 */
  let planPin = norm(argVal(argv, '--plan') || o.plan || '');
  const seenFail = {};
  let lastOkCmd = '';

  for (let step = 1; step <= max; step += 1) {
    const res = resolveFn(Object.assign({}, o, { argv: argv, plan: planPin || o.plan, run: false }));
    if (!res.ok) {
      process.stderr.write('[' + label + '] ' + (res.why || '无法续跑') + '\n');
      return res.code || 2;
    }
    if (res.plan) planPin = norm(res.plan);
    if (!res.cmd) {
      process.stderr.write('[' + label + '] 没有下一步命令\n');
      return 2;
    }
  if (isKickoffCmd(res.cmd) && !hasSupervisorFlag(res.cmd) && !supervisor) {
      const rec = require('./tenonrail-deliver-receipt.cjs');
      if (planPin && rec.verify(planPin).ok) {
        process.stdout.write('[' + label + '] ' + kickoffGateMessage(planPin) + '\n');
        writeFollowState({ at: new Date().toISOString(), label: label, plan: planPin, step: step,
          stopped: 'kickoff-gate', cmd: res.cmd });
        return 0;
      }
    }
    if (!isFollowCmd(res.cmd)) {
      process.stderr.write('[' + label + '] 拒绝执行（不在 follow 白名单）：' + res.cmd + '\n');
      return 3;
    }
    if (res.cmd === lastOkCmd) {
      process.stdout.write('[' + label + '] 完成：下一步与上步成功命令相同\n');
      writeFollowState({ at: new Date().toISOString(), label: label, plan: planPin, step: step,
        stopped: 'done-repeat', cmd: res.cmd });
      return 0;
    }
    process.stdout.write('[' + label + '] 第 ' + step + '/' + max + ' 步：' + res.why + '\n');
    process.stdout.write('下一步：' + res.cmd + '\n');
    let cmdRun = res.cmd;
    if (isKickoffCmd(cmdRun) && supervisor && !hasSupervisorFlag(cmdRun)) {
      cmdRun = cmdRun.replace('tenonrail-kickoff-cut.cjs ', 'tenonrail-kickoff-cut.cjs --supervisor ');
    }
    const rr = runCmd(cmdRun);
    writeFollowState({
      at: new Date().toISOString(), label: label, plan: planPin, step: step,
      cmd: cmdRun, exitCode: rr.code, why: res.why,
    });
    process.stdout.write('[续跑] 退码 ' + rr.code + (rr.timedOut ? '（超时）' : '')
      + (rr.out ? '：' + rr.out : '') + '\n');
    if (rr.code !== 0) {
      seenFail[res.cmd] = (seenFail[res.cmd] || 0) + 1;
      if (seenFail[res.cmd] >= 2) {
        process.stdout.write('[续跑] 同一命令连续失败 2 次，停（防空转）\n');
        return rr.code;
      }
      process.stdout.write('[续跑] 修完再：`node scripts/tenonrail-draft-machine.cjs --resume --follow --plan='
        + (planPin || '<稿>') + '`\n');
      return rr.code;
    }
    lastOkCmd = res.cmd;
  }
  process.stdout.write('[续跑] 已达步数上限 ' + max + '（可加 --max=N）\n');
  return 1;
}

function handleResume(label, resolveFn, opts) {
  const argv = (opts && opts.argv) || [];
  if (argv.indexOf('--follow') >= 0) return printFollow(label, resolveFn, opts || {});
  const res = resolveFn(Object.assign({}, opts || {}, {
    run: argv.indexOf('--run') >= 0,
  }));
  return printResume(label, res);
}

function printResume(label, res) {
  const r = res || {};
  if (!r.ok) {
    process.stderr.write('[' + label + '] ' + (r.why || '无法续跑') + '\n');
    return r.code || 2;
  }
  process.stdout.write('[' + label + '] ' + r.why + '\n');
  process.stdout.write('下一步：' + r.cmd + '\n');
  if (r.run && r.cmd) {
    const rr = runCmd(r.cmd);
    process.stdout.write('[续跑] 退码 ' + rr.code + (rr.timedOut ? '（超时）' : '')
      + (rr.out ? '：' + rr.out : '') + '\n');
    return rr.code;
  }
  return 0;
}

function selfCheck() {
  const os = require('os');
  const checks = [];
  function add(name, ok) { checks.push({ name: name, ok: !!ok }); }

  add('cmdFromNext 去说明', cmdFromNext('node scripts/tenonrail-draft-machine.cjs --fill a --plan=docs/x.md（或 renew）')
    === 'node scripts/tenonrail-draft-machine.cjs --fill a --plan=docs/x.md');
  add('cmdFromNext 拒绝非白名单', !cmdFromNext('rm -rf /'));

  const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-resume-'));
  try {
  const tmp = path.join(fixture,'work.jsonl');
  const wr = require('./tenonrail-work-report.cjs');
  const plan = 'docs/wip/_drafts/resume-self.md';
  const planFull = path.join(fixture, plan);
  fs.mkdirSync(path.dirname(planFull), { recursive: true });
  fs.writeFileSync(planFull, '# 自检\n文档版本：2026-11-23\n状态：未开刀\n', 'utf8');
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  wr.end({
    machine: 'draft', phase: 'fill', ok: false, head: 'abc',
    next: 'node scripts/tenonrail-draft-machine.cjs --blueprint ' + plan,
    signals: [{ kind: 'draft-structure', target: plan, text: 'fill 红', severity: 'blocking' }],
  }, { file: tmp });
  const dr = resolveDraftResume({ plan: plan, ledgerFile: tmp, root:fixture });
  add('写稿 resume 认账上 next', dr.ok && dr.cmd.indexOf('--blueprint') > 0);

  wr.end(wr.fromKickoff({ ok: false, plan: plan, steps: [{ id: 'ready', ok: false, note: '闸红' }] }), { file: tmp });
  const kr = resolveKickoffResume({ plan: plan, ledgerFile: tmp, root:fixture });
  add('开工 resume 给出 kickoff', kr.ok && kr.cmd.indexOf('kickoff-cut') > 0);

  const empty = resolveDraftResume({ ledgerFile: path.join(os.tmpdir(), 'tenonrail-resume-miss-' + process.pid + '.jsonl') });
  add('无账无 plan 红', empty.ok === false && empty.code === 2);

  add('follow 白名单认 blueprint', isFollowCmd('node scripts/tenonrail-draft-machine.cjs --blueprint docs/wip/x.md'));
  add('follow 拒发版', !isFollowCmd('node scripts/deploy-orchestrator.cjs ota_fast'));
  add('kickoff 无 supervisor 须_gate', kickoffGateMessage('docs/wip/a.md').indexOf('--supervisor') > 0);
  /* 2026-11-27 防跑偏：--plan/--max 是带 -- 的 flag，argVal 必须传全名才取得到。
     旧版传 'plan'/'max' ⇒ indexOf=2≠0 ⇒ planPin/max 恒空 ⇒ 钉了稿还去续收工账最新那份。 */
  add('follow 钉稿：argVal 认 --plan 不认裸 plan',
    argVal(['--resume', '--plan=docs/wip/pinned.md'], '--plan') === 'docs/wip/pinned.md'
    && argVal(['--resume', '--plan=docs/wip/pinned.md'], 'plan') === '');
  add('follow max：argVal 认 --max',
    argVal(['--follow', '--max=7'], '--max') === '7');

  } finally { fs.rmSync(fixture,{recursive:true,force:true}); }

  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT,
  cmdFromNext: cmdFromNext,
  resolveDraftResume: resolveDraftResume,
  resolveKickoffResume: resolveKickoffResume,
  runCmd: runCmd,
  isFollowCmd: isFollowCmd,
  printResume: printResume,
  printFollow: printFollow,
  handleResume: handleResume,
  STATE_REL: STATE_REL,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.includes('--run') || argv.includes('--follow')) {
    console.error('[BLOCKED] 请从中控的写稿或落刀改件入口派发本稿的 --resume --run 或 --follow'); process.exit(7);
  }
  const mode = argv.indexOf('--kickoff') >= 0 ? 'kickoff' : 'draft';
  const resolveFn = mode === 'kickoff' ? resolveKickoffResume : resolveDraftResume;
  const code = handleResume(mode === 'kickoff' ? '开工' : '写稿', resolveFn, { argv: argv });
  process.exit(code);
}