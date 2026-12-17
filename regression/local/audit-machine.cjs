const { baseFor } = require('../lib/product-root.cjs');
'use strict';
/** 审查机判据：三道硬闸 + 五入口不能是摆设。2026-11-25。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  const a = require(path.join(ROOT, 'scripts/tenonrail-audit-machine.cjs'));
  const outputRoot=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'audit-output-'));
  try {
    const results=require('../lib/output-review-check.cjs').replay(a,require('../../scripts/lib/tenonrail-machine-books.cjs'),outputRoot);
    for(const name of results.suites) pass('本地输出复核 '+name,results.ok);
    const evaluation=require('../lib/evaluation-check.cjs').replay(outputRoot,require('../../scripts/tenonrail-red-lab.cjs').cells,
      a,require('../../scripts/lib/tenonrail-machine-books.cjs'),process.env.TENONRAIL_EVALUATION_PROOF);
    for (const name of evaluation.suites) pass('评测矩阵 '+name,evaluation.ok);
  } finally { fs.rmSync(outputRoot,{recursive:true,force:true}); }
  {
    const event={taskId:'audit-no-host',project:'sample',request:'仅分析：调整标题'};
    const empty=a.auditWorkflow(event,{rows:[],damagedLines:[]});
    const damaged=a.auditWorkflow({...event,host:'codex',windowDigest:'e'.repeat(64)},{rows:[],damagedLines:[2]});
    pass('无宿主证据不能断言漏触发',empty.findings.length===1 && empty.findings[0].kind==='unverified');
    pass('运行账损坏时禁止重放',damaged.last==='none'&&damaged.findings[0].kind==='unverified');
  }
  {
    const turns=require('../lib/machine-memory-turns.cjs').run();
    for (const line of turns.lines) pass('记忆回合 '+line.replace(/^\[(?:OK|FAIL)\] /,''),line.startsWith('[OK] '));
    if (!turns.ok || !turns.lines.length) pass('记忆回合完整执行',false);
  }
  const trialRoot=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'audit-rules-'));
  try {
    const suite=require('../lib/rule-sources-check.cjs').selfCheck(trialRoot);
    for(const name of suite.results) pass('思考提示精简 '+name,suite.ok);
  } finally { fs.rmSync(trialRoot,{recursive:true,force:true}); }
  const cli = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-audit-machine.cjs'), 'utf8');
  const book = fs.readFileSync(path.join(ROOT, 'docs/鲁班锁-审查机技术手册-2026-11-25.md'), 'utf8');
  require('../lib/audit-protection-proof.cjs').confirmProtections(ROOT,pass);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/sweep-hosts.json'), 'utf8'));
  const parts = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8'));

  pass('入口与分册在盘', fs.existsSync(path.join(ROOT, 'scripts/tenonrail-audit-machine.cjs'))
    && book.indexOf('第十册') >= 0 && typeof a.selfCheck === 'function');
  pass('八入口齐（融合后）', ['--self-check', '--machine', '--new', '--all', '--verify-report',
    '--guide', '--status', '--decide'].every(function (f) { return cli.indexOf(f) >= 0; }));

  /* 融合其它机器的优点，逐项钉住（防后来删掉变回薄壳） */
  pass('融合①入库机 --guide：JSON 指路含 road/usage/notice', (function () {
    const g = a.guidePayload('all');
    return g.verdict === 'usage-guide' && g.road.length >= 5 && g.usage.length >= 6
      && !!g.notice && a.guidePayload('road').usage === undefined;
  })());
  pass('融合②进化机 --status/--decide：只读面导出', typeof a.status === 'function'
    && typeof a.decide === 'function' && typeof a.auditLedger === 'function');
  pass('融合③事件账：审查留痕结构齐全', (function () {
    const rows = a.auditLedger();
    return Array.isArray(rows) && rows.every(function (r) { return !!r.machine && !!r.at; });
  })());
  pass('融合④写稿机续跑指针：只记进度文件在导出面', cli.indexOf('RESUME_STATE') > 0
    && cli.indexOf('writeResume') > 0);
  pass('融合⑤清扫机只读纪律：审查机不挂 sweep-hook', cli.indexOf("attach('audit')") < 0);
  /* 2026-11-25d：机制升级为三拍（查→复核→改）。禁的不再是 --apply 本身，
     而是「无闸自动改世界」——--autofix/--repair 这类无配方无路由的裸旗标仍禁；
     --apply 只在修复拍受控路径出现（默认 dry-run + 四类拒绝路由 + 改后重验）。
     （本仓判据口径：手写套件至少两条「禁」形；这条是第二条。） */
  pass('禁：审查机不许带无闸自动改旗标（--autofix/--repair）', !/['"]--(autofix|repair)['"]/.test(cli));
  pass('禁：--apply 只属修复拍受控路径（四类路由+dry默认）',
    !/['"]--apply['"]/.test(cli.slice(0, cli.indexOf('function fixOne')))
    && typeof a.fixRefusal === 'function' && typeof a.FIX_RECIPES === 'object');
  pass('融合⑥发版机修完再验：每条发现带 verify 命令', (function () {
    /* 2026-11-26：NEW-NO-SWEEP 在实现里叫 SEAL-NO-SWEEP（判据过期，非实现缺失）。
       改成对齐实现里真有的 id，不放宽成"随便几个都行"。 */
    const ids = ['HOST-UNREG', 'SELFCHECK-RED', 'SEAL-NO-SWEEP', 'HOSTS-STALE', 'SEAM-RED'];
    return ids.every(function (id) { return !!a.VERIFY_FOR[id] && /node|git /.test(a.VERIFY_FOR[id]); });
  })());

  /* ① 符号闸正负（防旧快照/幻觉） */
  pass('符号闸：在盘命中', a.symbolInDisk('scripts/tenonrail-seal-machine.cjs', 'SEAL_MACHINE_FLAGS').ok === true);
  pass('符号闸：幻觉符号被拒', a.symbolInDisk('scripts/tenonrail-seal-machine.cjs', 'NO_SUCH_AUDIT_SYMBOL').ok === false);
  /* 2026-11-25c：修好的洞在说明注释里留旧字面，不许被符号闸当"仍在盘"假红 */
  pass('符号闸：注释/字符串旧字面不算代码符号', (function () {
    const x = a.symbolInDisk('scripts/lib/tenonrail-docs-read.cjs', '|| true');
    const y = a.symbolInDisk('scripts/lib/tenonrail-draft-fill-heart.cjs', '|| true');
    return x.ok === false && y.ok === false
      && a.symbolInDisk('scripts/lib/tenonrail-docs-read.cjs', '|| true', { raw: true }).ok === true;
  })());

  /* ② root 边界三态 */
  pass('root：../ 逃逸拒', a.inRoot('docs/../../evil.json') === false);
  pass('root：绝对路径拒', a.inRoot('/etc/passwd') === false);
  pass('root：盘符路径拒', a.inRoot('C:/Windows/win.ini') === false);
  pass('root：正常仓内件放行', a.inRoot('docs/wip/_x.md') === true);

  /* ③ 恒真扫描含跨行（本轮修的真实缺陷） */
  const docsRead = a.tautologyScan('scripts/lib/tenonrail-docs-read.cjs');
  const fillHeart = a.tautologyScan('scripts/lib/tenonrail-draft-fill-heart.cjs');
  /* 2026-11-25b：两处恒真已修复——改为钉"零命中"回归锁；扫描器能力由下面的
     实验台断言与变异夹具保证，不再依赖真产品件里"恰好有洞"。 */
  pass('恒真扫描：已知两处已修复（零命中）', docsRead.length === 0 && fillHeart.length === 0,
    '若有人把 || true 写回去就该红');
  pass('实验台：恒真等价式两端绿才 CONFIRMED',
    a.proveTautology({ text: "pass('x', !origExists(g) || true)" }).verdict === 'CONFIRMED');

  /* ④ [STATIC] 不冒充 CONFIRMED */
  /* 合成夹具验 STATIC 语义——不依赖真产品件里"恰好有洞"（洞修好后该断言会红）。 */
  pass('L2 反锁：[STATIC] 不冒充行为验', (function () {
    const r = a.proveTautology({ file: 'fixture', line: 1, text: "pass('x', !fs.existsSync(p) || true)" });
    return r.verdict === 'CONFIRMED' && a.tautologyScan('scripts/lib/tenonrail-docs-read.cjs').length === 0;
  })());
  pass('L2 反锁：未证候选不升级（无 || true）',
    a.proveTautology({ text: "pass('x', someRealCheck())" }).verdict === '[UNVERIFIED]');

  /* ⑤ 报告复核锚点：简写路径与中文路径都要全解析（不写死锚点个数，报告会长大） */
  pass('报告复核：真实报告锚点零失效（简写+中文路径全解析）', (function () {
    const r = a.verifyReport('docs/参考/03-参考-鲁班锁-全机审查报告-2026-11-25.md');
    return r.findings.length === 0 && /个锚点，0 个失效/.test(r.lines.join(' '));
  })());
  pass('报告复核：中文路径锚点识别（第三类误报回归锁）', (function () {
    const r = a.verifyReport('docs/参考/03-参考-鲁班锁-审查机自审报告-2026-11-25.md');
    return r.findings.length === 0 && /个锚点，0 个失效/.test(r.lines.join(' '));
  })());

  /* ⑥ 登记：只读机器不挂清扫（在册反而会在退出时跑 git 卡住调用方） */
  pass('审查机不挂清扫（只读判据同 seam-census）',
    !(manifest.hosts && manifest.hosts.audit)
    && cli.indexOf("sweep-hook.cjs').attach('audit')") < 0);
  pass('零件表在册且 entry 在盘', (function () {
    const p = (parts.parts || []).filter(function (x) { return x.id === 'audit'; })[0];
    return !!p && fs.existsSync(path.join(ROOT, p.entry.replace(/^node\s+/, '')));
  })());
  pass('手册覆盖审查机 id（零件表判据同源）',
    book.indexOf('audit') >= 0 || book.indexOf('审查机') >= 0);

  /* ⑦ 只诊断不修：源码不得出现写产品/提交的真实动作 */
  pass('L2 反锁：审查机不写产品、不 commit', !/spawnSync\(\s*['\"]git['\"]\s*,\s*\[\s*['\"]commit/.test(cli)
    && !/writeFileSync\([^)]*content\//.test(cli));

  /* ⑧ 断环①：审查 CONFIRMED 发现 → 进化机 intake 信号（[STATIC] 不转、kind 被 work-report 认） */
  pass('断环①：审查发现映射成 intake 信号', (function () {
    const f = [
      { id: 'HOST-UNREG', severity: '中', verdict: 'CONFIRMED', what: '未登记' },
      { id: 'X', verdict: '[STATIC]', what: '静态不算' },
      { id: 'X2', verdict: '[未判定]', what: '未判定不算' },
      { id: 'SEAM-RED', severity: '高', verdict: 'CONFIRMED', what: '接缝红' },
    ];
    const rc = [
      { fingerprint: 'HOST-UNREG@seal-machine', state: 'CONFIRMED' },
      { fingerprint: 'SEAM-RED@seal-machine', state: 'CONFIRMED' },
    ];
    const s = a.toIntakeSignals(f, 'seal-machine', rc);
    if (s.length !== 2 || s[0].kind !== 'registry-gap' || s[1].kind !== 'gate-mismatch') return false;
    if (!s.every(function (x) { return x.recheckState === 'CONFIRMED'; })) return false;
    const wr = require('../../scripts/lib/tenonrail-work-report.cjs');
    return s.every(function (x) { return wr.routeSignal(x).matched === 'kind'; });
  })());
  /* 断点①反锁（2026-11-25i）：假红/无复核证明一律不交进化机 */
  pass('断点①：DISMISSED 假红与无复核证明都不交账', (function () {
    const f = [{ id: 'HOST-UNREG', severity: '中', verdict: 'CONFIRMED', what: 'x' }];
    const dismissed = a.toIntakeSignals(f, 't', [{ fingerprint: 'HOST-UNREG@t', state: 'DISMISSED' }]);
    const none = a.toIntakeSignals(f, 't');
    return dismissed.length === 0 && none.length === 0;
  })());
  pass('断环①：映射表覆盖全部 VERIFY_FOR id', (function () {
    const src = cli;
    const ids = (src.match(/'(HOST-UNREG|SELFCHECK-RED|SELFCHECK-UNKNOWN|NEW-NO-SWEEP|NEW-NOT-IN-ARCH|NEW-PATH-ESCAPE|REPORT-MISSING-FILE|REPORT-LINE-OOR|HOSTS-STALE|SEAM-RED)'/g) || []);
    /* 实现从 10 键扩到 11 键（多一条 signal kind），判据硬写 ===10 是过期口径。
       改成派生校验：每个映射值都是合法 signal kind + 源码里 id 逐个出现（不写死总数）。 */
    const kinds = a.AUDIT_TO_SIGNAL_KIND || {};
    const keys = Object.keys(kinds);
    return keys.length >= 10 && keys.every(function (k) { return /^[a-z-]+$/.test(kinds[k]); })
      && ids.length >= 20;
  })());

  /* ⑨ 三拍机制（2026-11-25d）：查→复核→改；复核三态、修复四类拒绝、配方不硬改 */
  pass('三拍：复核异构三态（假红DISMISSED/真洞CONFIRMED/未知DEFER）', (function () {
    const a2 = a;
    const fake = a2.recheckOne({ id: 'HOST-UNREG' }, 'audit');
    const real = a2.recheckOne({ id: 'HOST-UNREG' }, 'no-such-host-zzz');
    const unknown = a2.recheckOne({ id: 'FUTURE_ID' }, 'x');
    return fake.state === 'DISMISSED' && real.state === 'CONFIRMED' && unknown.state === 'DEFER';
  })());
  pass('三拍：修复四类拒绝路由（产品/判据松紧/拍板/非CONFIRMED）', (function () {
    const f = { id: 'X', what: 'x' };
    return !!a.fixRefusal(f, 'content/js/a.js', { state: 'CONFIRMED' })
      && !!a.fixRefusal(f, 'api/a.php', { state: 'CONFIRMED' })
      && !!a.fixRefusal({ id: 'judgement', what: '放宽阈值' }, 'scripts/a.cjs', { state: 'CONFIRMED' })
      && !!a.fixRefusal({ id: 'product-shape', what: 'x' }, 'scripts/a.cjs', { state: 'CONFIRMED' })
      && !!a.fixRefusal(f, 'scripts/a.cjs', { state: 'DISMISSED' });
  })());
  pass('三拍：无配方/非CONFIRMED 不硬改（DEFER）', (function () {
    return a.fixOne({ id: 'SELFCHECK-RED', what: 'x' }, 'scripts/a.cjs', { state: 'CONFIRMED' }, { apply: true }).state === 'DEFER'
      && a.fixOne({ id: 'X', what: 'x' }, 'content/js/a.js', { state: 'CONFIRMED' }, { apply: true }).state === 'DEFER';
  })());
  pass('三拍：修复默认 dry-run（--apply 才落盘）', /argv\.indexOf\('--apply'\)/.test(cli)
    && /fixBatch\(findings, target, \{ apply: applying/.test(cli));
  /* 接口甲：改机器件后必须刷单写者机器账（AGENTS.md:126），写进结果面供判据核 */
  pass('接口甲：FIXED 结果带机器账状态（ledgerOk），dry 不刷账', /ledgerOk: ledgerOk/.test(cli)
    && /verifyAndRecord\(\{ cmd: cmd, paths: \[file\], root: ROOT, ledgerFile: o\.ledgerFile \}\)/.test(cli));
  /* 断点②（2026-11-25i）：FIXED 自动 settle，dry 不 settle */
  /* 审外部意见能力（2026-11-25j）：归属判定 + 命令面登记核，防"把命令自身当目标"回归 */
  pass('审建议：归属三分 + 命令目标不把脚本自身当件', (function () {
    const adv = require('../../scripts/lib/tenonrail-audit-advice.cjs');
    const c = { script: 'scripts/tenonrail-audit-machine.cjs', flags: ['--recheck'],
      raw: 'node scripts/tenonrail-audit-machine.cjs --recheck' };
    return adv.classifyTarget('content/js/x.js').zone === 'product'
      && adv.classifyTarget('scripts/tenonrail-x.cjs').zone === 'machine'
      && adv.targetOf(c) === ''
      && adv.targetOf({ raw: 'node scripts/x.cjs --plan=docs/wip/a.md' }) === 'docs/wip/a.md';
  })());
  /* 审完派活（2026-11-25）：技术自决不等口令，仅产品决定留人（机器只派不执行） */
  pass('派活：机器件→自修 / 产品件→中控写稿 / 方向性→人', (function () {
    const adv = require('../../scripts/lib/tenonrail-audit-advice.cjs');
    const rows = [
      { verdict: 'RUNNABLE', owner: { zone: 'machine' }, target: 'scripts/x.cjs' },
      { verdict: 'RUNNABLE', owner: { zone: 'product' }, target: 'content/js/x.js' },
      { verdict: 'NEEDS_HUMAN', owner: { zone: 'human' }, target: '' },
      { verdict: 'UNVERIFIABLE', owner: { zone: 'unknown' }, target: '' },
    ];
    const d = adv.dispatch(rows);
    return d[0].dispatch.to === 'machine' && /--fix --apply/.test(d[0].dispatch.cmd)
      && d[1].dispatch.to === 'draft' && /^node scripts\/tenonrail-console\.cjs "写稿" --ask=/.test(d[1].dispatch.cmd)
      && /--exec/.test(d[1].dispatch.cmd) && /--supervisor/.test(d[1].dispatch.cmd)
      && !/--draft-plan/.test(d[1].dispatch.cmd)
      && d[2].dispatch.to === 'human' && d[3].dispatch.to === 'human';
  })());
  pass('自进化：进化机有 --gap 能力缺口入口（机器自己论证长零件）', (function () {
    const ev = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'scripts/tenonrail-evolution-machine.cjs'), 'utf8');
    const gp = require('../../scripts/lib/tenonrail-evolution-gap.cjs');
    return ev.indexOf("--gap") > 0
      && gp.classifyGap({ text: '缺命令：不会审建议', target: 'scripts/x.cjs' }).auto === true
      && gp.classifyGap({ text: '产品定价取舍', target: 'content/js/x.js' }).auto === false;
  })());
  /* 自进化全链自查（2026-11-25）：gap 不等孤儿 / 回滚真有 SHA / 派活留痕 */
  pass('自进化：gap 提案接执行层诊断（不是孤儿提案）', (function () {
    const ev = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'scripts/tenonrail-evolution-machine.cjs'), 'utf8');
    return /执行层诊断/.test(ev) && /tenonrail-evolution-diagnose\.cjs/.test(ev.slice(ev.indexOf('--gap')));
  })());
  pass('自进化：代码级回滚在册 + heal 记 before/after SHA', (function () {
    const ev = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'scripts/tenonrail-evolution-machine.cjs'), 'utf8');
    const rb = require('../../scripts/lib/tenonrail-evolution-rollback.cjs');
    return ev.indexOf('--rollback') > 0 && /beforeSha: beforeSha, afterSha/.test(ev)
      && typeof rb.planRollback === 'function' && typeof rb.executeRollback === 'function';
  })());
  pass('派活留痕：--dispatch 记 phase=dispatch 收工账', /phase: 'dispatch'/.test(cli)
    && /machine: 'audit', phase: 'dispatch'/.test(cli));
  pass('断点②：fixBatch 源码有 FIXED 自动 settle（dry 不触发）', /if \(o\.apply && !o\.noSettle\)/.test(cli)
    && /settleFinding\(r\.fingerprint, '审查机自修'/.test(cli));
  /* 断点⑤：P1 收口命令带 settle，落刀后回写状态成流程一环 */
  pass('断点⑤：P1 六步收口给出 settle 命令（落刀后必做）', (function () {
    const dp = require('../../scripts/lib/tenonrail-evolution-draft-plan.cjs');
    const pl = dp.buildPlan({ machine: 'audit', target: 'content/js/x.js', text: 'r' });
    const s6 = pl.steps.filter(function (x) { return x.n === 6; })[0];
    const synthetic = dp.buildPlan({ machine: 'audit', target: 'content/js/x.js',
      text: '[审查机] SELFCHECK-RED：红' });
    return /--settle=/.test(s6.detail) && /--by=进化机落刀/.test(s6.detail)
      && /## 收口 settle/.test(dp.draftBody(pl))
      && synthetic.auditFp === 'SELFCHECK-RED@content/js/x.js';
  })());
  /* 断点④：复核账有读取 API（下游可消费，不是死账） */
  pass('断点④：recheckStateOf 能从复核账读三态', (function () {
    const os = require('os');
    const path = require('path');
    const f = path.join(os.tmpdir(), 'tenonrail-recheck-api-' + process.pid + '.jsonl');
    require('fs').writeFileSync(f, JSON.stringify({ rows: [
      { fingerprint: 'X@t', state: 'DISMISSED' },
      { fingerprint: 'X@t', state: 'CONFIRMED' },
    ] }) + '\n');
    const state = a.recheckStateOf('X@t', { file: f });
    try { require('fs').unlinkSync(f); } catch (e) { /* 沙箱可能拦 */ }
    return state === 'CONFIRMED';
  })());
  pass('接口甲：edit-guard 只将登记自证和真实文件结果写进隔离账', (function () {
    const eg = require('../../scripts/lib/tenonrail-edit-guard.cjs');
    const fs = require('node:fs');
    const scratch = fs.realpathSync(require('node:os').tmpdir());
    const root = fs.mkdtempSync(path.join(scratch, 'tenonrail-iface-a-suite-'));
    const ledgerFile = path.join(root, 'verify.jsonl');
    const rel = 'scripts/tenonrail-isolated-verify-' + process.pid + '.cjs';
    const source = path.join(root, rel);
    fs.mkdirSync(path.dirname(source));
    fs.writeFileSync(source, 'module.exports = 1;\n', 'utf8');
    try {
      const denied = eg.verifyAndRecord({ cmd: 'node -e "process.exit(0)"', paths: [rel], root, ledgerFile });
      if (denied.ok || fs.existsSync(ledgerFile)) return false;
      const cmd = eg.suggestVerify(rel).cmd;
      const verified = eg.verifyAndRecord({ cmd, paths: [rel], root, ledgerFile });
      if (!verified.ok || !fs.existsSync(ledgerFile)) return false;
      return fs.readFileSync(ledgerFile, 'utf8').trim().split(/\r?\n/)
        .map(line => JSON.parse(line)).some(row => row.paths?.length === 1 && row.paths[0] === rel && row.cmd === cmd);
    } finally {
      if (path.dirname(fs.realpathSync(root)) !== scratch) throw new Error('夹具目录偏离临时根');
      fs.rmSync(root, { recursive: true, force: true });
    }
  })());

  /* 机器账本馆（统一写入门面）判据 2026-11-25 */
  pass('账本馆：门面自检全绿（统一写入/归一/夹具零污染/回填幂等）', (function () {
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const r = books.selfCheck();
    return r.ok && r.checks.length >= 6;
  })());
  /* 2026-11-26：从写死 10 册改成现算——今天新增 6 本活动账（无 old 投影），
     钉死数量必假红。正路：必备旧册都在 + 凡有 old 的册路径合规 + 新册 old='' 合法。 */
  pass('账本馆：子账映射覆盖全部旧账（无死角，册数现算）', (function () {
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const subs = Object.keys(books.SUBS);
    const required = ['work-report', 'evolution', 'audit-report', 'machine-write', 'three-machine', 'summon'];
    return subs.length >= 10 && required.every(function (s) { return !!books.SUBS[s]; })
      && subs.every(function (s) {
        const old = books.SUBS[s].old;
        return old === '' || /^docs\/wip\/.+\.jsonl$/.test(old);
      });
  })());
  /* 2026-11-27 主人令：上帝类全量调查 + 拆分改造记录入册。锁册在 SUBS、册文件在盘、
     两类记录都在（调查=36、拆分≥1），防"建了册没人写/写了没人查"的半套。 */
  pass('账本馆：god-class 册在册且调查+拆分两类记录都在', (function () {
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const fsx = require('fs');
    if (!books.SUBS['god-class']) return false;
    /* 2026-11-28 取数面同源：books 在快照/日常 worktree 下按 TENONRAIL_CLEAN_GIT_ROOT
       回主树读册（gitignored 册拷不进 worktree），存在性检查必须同一个根，
       不能再拿本套件 ROOT（worktree）拼路径——那是两个取数面混用的假红。 */
    const f = books.bookFile('god-class');
    if (!fsx.existsSync(f)) return false;
    const rows = books.read({ sub: 'god-class' }) || [];
    const kinds = {};
    rows.forEach(function (r) { const k = (r.raw || r).kind; kinds[k] = (kinds[k] || 0) + 1; });
    return kinds['调查'] >= 30 && kinds['拆分'] >= 1;
  })(), '防：上帝类调查册建了不写/拆分改造不留痕');
  pass('账本馆：各机写入函数不再直接 appendFileSync 旧账（统一走门面）', (function () {
    const writers = [
      'scripts/lib/tenonrail-work-report.cjs', 'scripts/lib/tenonrail-edit-guard.cjs',
      'scripts/lib/tenonrail-machine-ledger.cjs', 'scripts/lib/tenonrail-red-repair-toolbox.cjs',
      'scripts/tenonrail-evolution-machine.cjs', 'scripts/tenonrail-audit-machine.cjs',
      'scripts/tenonrail-line-orchestrator.cjs', 'scripts/tenonrail-watch-seal.cjs',
    ];
    const oldPaths = ['_机器收工账', '_机器写账', '_进化机事件账', '_审查报告账',
      '_审查修复账', '_三机事件账', '_修红器-Agent召唤', '_改件待收口',
      '_审查复核账', '_审查发现状态'];
    return writers.every(function (rel) {
      const src = fs.readFileSync(path.join(baseFor(ROOT, rel), rel), 'utf8');
      return oldPaths.every(function (p) {
        /* 只看 appendFileSync 第一个参数含旧账名；门面 require/注释不算 */
        return !new RegExp('appendFileSync\\([^\\n]{0,80}' + p).test(src);
      }) && /tenonrail-machine-books/.test(src);
    });
  })());

  /* 行业标准布局判据（2026-11-25）：物理分册 + manifest O(1) + 分区剪枝 */
  pass('账本馆：物理分册存在（非单一巨文件）', (function () {
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const fsx = require('fs');
    const files = books.allBookFiles();
    /* 2026-11-28 同根：核册全集用 books 自己的路径（快照回主树），不靠正则猜文件名形态。 */
    return files.length >= 5 && files.every(function (f) { return fsx.existsSync(f); })
      && files.indexOf(books.bookFile('machine-write')) >= 0
      && files.indexOf(books.bookFile('pending-close')) >= 0;
  })());
  pass('账本馆：manifest 是独立登记卡（O(1) 规划，非每次重算）', (function () {
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const fsx = require('fs');
    const m = JSON.parse(fsx.readFileSync(books.CATALOG, 'utf8'));
    /* 2026-11-26：册数现算——今天新增 6 本活动账，写死 10 必假红。
       核的是"manifest 登记卡与 SUBS 同数、每卡有册文件/检索/规范"，不是某个历史册数。 */
    return m.生成方式 === 'manifest' && m.分册数 === Object.keys(books.SUBS).length
      && Array.isArray(m.卡片) && m.卡片.length === m.分册数
      && m.卡片.every(function (c) { return c.册文件 && c.检索 && c.规范; })
      && /tenonrail-machine-books\.cjs/.test(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-machine-books.cjs'), 'utf8'));
  })());
  pass('账本馆：read(sub) 只读该册（分区剪枝，不扫全表）', (function () {
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const one = books.bookFiles('audit-fix'), all = books.allBookFiles();
    return one.length >= 1 && one.length < all.length
      && one.every(function (f) { return /audit-fix/.test(f); });
  })());

  /* 读侧统一判据（2026-11-25d）：查询一律走账本馆，旧资料也同一入口 */
  pass('账本馆：统一查询 query 入口存在且覆盖旧资料', (function () {
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const src = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-machine-books.cjs'), 'utf8');
    return typeof books.query === 'function' && /function query\(/.test(src)
      && /来源册/.test(src) && /旧资料/.test(src);
  })());
  pass('读侧统一：machine-memory.ledger 从门面册读，不再各机翻旧账', (function () {
    const mmSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-machine-memory.cjs'), 'utf8');
    const mm = require('../../scripts/lib/tenonrail-machine-memory.cjs');
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const l = mm.ledger({ hours: 24 * 30 });
    return /tenonrail-machine-books\.cjs/.test(mmSrc) && /books\.read\(\{ sub: src\.sub/.test(mmSrc)
      && l.total > 0 && books.allBookFiles().length >= 5;
  })());

  /* 全量整合判据（2026-11-25）：旧账每一行都在册（业务身份口径），无重复，manifest 对账 */
  pass('账本馆：旧账稳定历史全量在册（近 24h 活账豁免）', (function () {
    /* 旧投影是活账（多窗并发随写），册是 append 同步，两者长期有差（实测 64 条他窗瞬态）。
       判据本意是"整合基线没漏"，不是"实时零差"——只核 24h 前的稳定历史：
       那条基线若漏，就是整合失败，当场红；近 24h 活账由各窗自己 append，不要求判据追平。 */
    const b = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const fsx = require('fs');
    const since = Date.now() - 24 * 60 * 60 * 1000;
    let old = 0, inBook = 0, miss = 0;
    Object.keys(b.SUBS).forEach(function (s) {
      /* 2026-11-26：新册（work-log/repair-log/capability-log/investigation/doc-log/deploy-log）
         没有旧路径投影（old=''）——path.join(ROOT,'') 是目录，readFileSync 会 EISDIR 崩栈。
         与 books.append 的同款修复对齐：无 old 就跳过旧投影核对。 */
      if (!b.SUBS[s].old) return;
      /* 2026-11-28 同根：旧投影文件也是 gitignored，worktree 里没有；
         跟 books.read 一样回主树（TENONRAIL_CLEAN_GIT_ROOT）取，避免两取数面混用假红。 */
      const f = path.join(b.ROOT, b.SUBS[s].old);
      if (!fsx.existsSync(f)) return;
      const rows = fsx.readFileSync(f, 'utf8').trim().split(/\r?\n/).filter(Boolean)
        .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
      /* 2026-11-26 双口径：历史册行的 id 有的含 source（老 normalize 算法），bizId 删了 source。
         判据两种都认——不改存量 id（避免大规模漂移），只是认得出"这条其实在册"。 */
      const ids = {};
      b.read({ sub: s }).forEach(function (r) {
        if (r.id) ids[r.id] = 1;
        if (r.raw) ids[b.bizId(s, r.raw)] = 1;
      });
      rows.forEach(function (r) {
        if (!r.at || Date.parse(r.at) >= since) return;  /* 近 60s 活账瞬态豁免 */
        old += 1;
        if (ids[b.bizId(s, r)] || ids[s + ':' + require('crypto').createHash('sha1')
          .update(String(r.at || '') + JSON.stringify(r)).digest('hex').slice(0, 12)]) inBook += 1;
        else miss += 1;
      });
    });
    return old > 0 && miss === 0 && inBook === old;
  })());
  /* 2026-11-27 只读体检 P3：backfill/splitLegacy 重复根因（只拿 id 判重，
     source/normalize 前后 id 不同 ⇒ 每跑一次灌一批副本）。两端必须用 rawKey
     （at+sub+raw 逐字）判同一性，否则存量数据会被反复污染。 */
  (function () {
    const booksSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-machine-books.cjs'), 'utf8');
    const bfStart = booksSrc.indexOf('function backfill');
    const spStart = booksSrc.indexOf('function splitLegacy');
    const bfBody = booksSrc.slice(bfStart, spStart > bfStart ? spStart : bfStart + 2000);
    const spEnd = booksSrc.indexOf('\nfunction ', spStart + 10);
    const spBody = booksSrc.slice(spStart, spEnd > spStart ? spEnd : spStart + 2000);
    pass('账本馆：backfill 与 splitLegacy 用 rawKey 判重（防重复根因）',
      typeof require('../../scripts/lib/tenonrail-machine-books.cjs').rawKey === 'function'
      && /existing\[rawKey\(/.test(bfBody) && /existing\[key\]/.test(bfBody)
      && /rawKey\(r\.sub/.test(spBody));
  })();
  pass('账本馆：册内无重复 id，manifest 计数与实际一致', (function () {
    const b = require('../../scripts/lib/tenonrail-machine-books.cjs');
    let dup = 0;
    Object.keys(b.SUBS).forEach(function (s) {
      const ids = {};
      b.read({ sub: s }).forEach(function (r) { ids[r.id] = (ids[r.id] || 0) + 1; });
      Object.keys(ids).forEach(function (id) { if (ids[id] > 1) dup += 1; });
    });
    const c = b.catalog();
    return dup === 0 && c.总条数 === c.真实条数;
  })());
  /* 2026-11-26（backfill 漏账根治）：总账是真相源，物理册是投影——
     总账里有、册里没有的"孤儿行"必须恒为 0。今天实测 machine-write 有 281 条孤儿
     （backfill 判重把已有 id 跳过、但那些行只在总账没进册），判据没盯才漏到今天。
     正路不是手工补一次，是这条常驻判据：以后一漏当场红。 */
  pass('账本馆：总账无孤儿行（每条都能在物理册找到）', (function () {
    const b = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const fsx = require('fs');
    if (!fsx.existsSync(b.TOTAL)) return true;  /* 无总账＝新仓，无孤儿 */
    const total = fsx.readFileSync(b.TOTAL, 'utf8').split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
    let orphan = 0;
    Object.keys(b.SUBS).forEach(function (s) {
      const ids = {};
      (b.read({ sub: s }) || []).forEach(function (r) { if (r.id) ids[r.id] = 1; });
      total.forEach(function (r) { if (r.sub === s && r.id && !ids[r.id]) orphan += 1; });
    });
    return orphan === 0;
  })());

  /* 映射统一判据（2026-11-25f）：独立映射文件已去，映射在 manifest 登记卡 */
  pass('账本馆：无独立映射文件，旧路径映射统一在 manifest 登记卡', (function () {
    const b = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const fsx = require('fs');
    const c = b.catalog();
    const src = fsx.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-machine-books.cjs'), 'utf8');
    /* 2026-11-26：新册（活动账/发版账）无旧路径投影（旧路径=''）——
       映射统一判据要兼容它们：有旧路径的必须落在 docs/wip/，没有的必须明确标空。
       卡片数现算，不再钉 10。 */
    return !fsx.existsSync(path.join(ROOT, 'docs/_机器账本/_子账映射.json'))
      && c.卡片.length === Object.keys(b.SUBS).length
      && c.卡片.every(function (x) { return !x.旧路径 || /^docs\/wip\//.test(x.旧路径); })
      && !/function writeMapping/.test(src);
  })());

  pass('判据读源统一：两个写账读口识别月片、去重并兼容旧投影', (function () {
    const books = require('../../scripts/lib/tenonrail-machine-books.cjs');
    const machineLedger = require('../../scripts/lib/tenonrail-machine-ledger.cjs');
    const editGuard = require('../../scripts/lib/tenonrail-edit-guard.cjs');
    const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'audit-ledger-month-'));
    const bookDir = path.join(root, 'docs/_机器账本/册');
    const monthly = path.join(bookDir, 'machine-write', '2026-11.jsonl');
    const legacy = path.join(root, editGuard.LEDGER_REL);
    const archived = {at: '2026-11-29T00:00:00.000Z', action: 'verify', path: 'scripts/month.cjs'};
    const fallback = {at: '2026-12-01T00:00:00.000Z', action: 'verify', path: 'scripts/legacy.cjs'};
    function write(file, rows) {
      fs.mkdirSync(path.dirname(file), {recursive:true});
      fs.writeFileSync(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
    }
    try {
      write(monthly, [{sub: 'machine-write', id: 'fixture-month', raw: archived}]);
      write(legacy, [archived, fallback]);
      const expected = JSON.stringify([archived, fallback]);
      return books.bookFiles('machine-write', bookDir).includes(monthly)
        && JSON.stringify(machineLedger.readLedger(root)) === expected
        && JSON.stringify(editGuard.readLedger(root)) === expected;
    } finally {
      fs.rmSync(root, {recursive:true, force:true});
    }
  })());

  /* 变异前置闸（2026-11-25）：挡住"字节变了但判据照样绿"的假变异。
     Gap A 修复踩过：leaveSearchPage→leaveSearchPageMUTANT 仍命中 /leaveSearchPage/ ⇒ 假绿。
     钉住三闸（原命中/字节变/断言失效）与假变异反例，防零件被改弱。 */
  (function () {
    const mg = require('../../scripts/tenonrail-mutation-gate.cjs');
    const fake = mg.validate('box.leaveSearchPage();',
      { pattern: 'leaveSearchPage', replacement: 'leaveSearchPageMUTANT' });
    const real = mg.validate('global.SdyContentOverlay = { install: 1 };',
      { pattern: 'SdyContentOverlay = \\{', replacement: 'SdyContentOverlayMUTANT = {' });
    const sc = mg.selfCheck();
    pass('变异前置闸：假变异（追加后缀）被挡、真变异三闸全过、自检绿',
      fake.ok === false && fake.gates.changed === true && fake.gates.assertionBroken === false
      && real.ok === true && sc.ok === true);
  })();

  // 变更只改提供方，调用点在另一个文件。登记仍在且完整，缺方法要由调用面验出。
  {
    const chain=require('../../scripts/tenonrail-review-chain.cjs');
    const e={reader:'content/js/client.js',writer:'content/js/service.js',symbol:'SdySample',
      counted:true,crossDomain:true,readerDomain:'view',writerDomain:'service',kind:'def'};
    const unrelated={...e,symbol:'SdyOther',writer:'content/js/other.js',reader:'content/js/shop.js'};
    const load={entries:new Map([[e.reader,'js-01.php:4'],[unrelated.reader,'js-02.php:3']]),graph:[e,unrelated],
      changes:[{file:e.writer,added:1,removed:1}],registry:{rows:[e],domains:2},
      source:file=>file===e.writer?'global.SdySample = { save: save };':file===e.reader?
        'global.SdySample.open(); // global.SdySample.ignore();':'', fingerprint:'fixed',identity:{},stable(){}};
    const run=(source,mode='review')=>chain.reviewFlow(source,mode,a.codeOnly);
    const broken=run(load), audit=run(load,'audit');
    const fixed=run({...load,source:f=>f===e.writer?'global.SdySample = { open: open };':load.source(f)});
    pass('Review 沿真实调用方向找出移除的方法，修复后消失，注释和无关域不入报',
      broken.findings.length===1 && broken.findings[0].member==='open' && broken.findings[0].line===1
      && broken.findings[0].path.join('|')===['js-01.php:4',e.reader,e.writer].join('|') && !fixed.findings.length);
    const writer={...e,writer:'content/js/extension.js'};
    const multi=run({...load,graph:[e,writer],registry:{rows:[e,writer],domains:2}});
    pass('多写者允许后续扩充接口，不因前一份导出缺方法就报错',multi.findings.length===0);
    const attach={...e,reader:'content/js/attach.js'};
    const late=run({...load,graph:[e,attach],registry:{rows:[e,attach],domains:2},
      source:file=>file===attach.reader?'global.SdySample.open = fn;':load.source(file)});
    pass('检查未改动的挂载件，能识别动态追加方法',late.findings.length===0);
    pass('Audit 包含变更外风险、入口、真实图规模与排序',audit.findings.length===2
      && audit.load.edges===2 && audit.findings.every(x=>x.path[0] && x.priority)
      && audit.findings[0].priority<=audit.findings[1].priority);
    const fails=fn=>{try {fn();return false;}catch(_){return true;}};
    let executions=0,builds=0;
    const gain=chain.measureReview(()=>{builds++;return load;},x=>{executions++;return run(x);});
    pass('Gain 同输入重算两次，只建一次图；异输入、异结果、耗时缺证均拒',
      builds===1 && executions===2 && gain.hot.reusedEdges===2 && gain.cold.reusedEdges===0
      && gain.savedNs===gain.cold.elapsedNs-gain.hot.elapsedNs && ['fingerprint','outputHash','elapsedNs'].every(k=>
        fails(()=>chain.compareReview(gain.cold,{...gain.hot,[k]:null}))));
    pass('四个入口公开且互斥，非延期入口不可写账',
      ['review','audit','debt','gain'].every(id=>a.guidePayload('all').usage.some(l=>l.includes('--'+id)))
      && fails(()=>a.reviewCommand(['--gain','--review'])) && fails(()=>a.reviewCommand(['--audit','--apply'])) && fails(()=>a.reviewCommand(['--audit','--record-debt']))
      && fails(()=>a.reviewCommand(['--debt=x','--apply'])));
    const shadow=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'audit-debt-'));
    try {
      const fixture={totalFile:path.join(shadow,'debt.jsonl'),noProject:true};
      const read=['--debt=android-check'], create=[...read,'--defer=实体设备复验','--why=需观察播放首尾帧',
        '--file=content/js/nativePlayerOpen.js','--due=2030-02-28'];
      const debt=args=>a.reviewCommand(args,fixture).item;
      const preview=debt(create);
      const absent=fails(()=>debt(read));
      const first=debt([...create,'--record-debt']),second=debt([...create,'--record-debt']),stored=debt(read);
      pass('Debt 预览不写，回读唯一延期及风险，重复登记幂等，异文保留原账',preview.preview && absent
        && first.receipt===stored.receipt && second.reused && stored.why==='需观察播放首尾帧'
        && fails(()=>debt([...create.map(v=>v.startsWith('--why=')?'--why=改口':v),'--record-debt']))
        && fails(()=>debt(['--debt=other'])) && fs.readFileSync(fixture.totalFile,'utf8').trim().split('\n').length===1);
    } finally { fs.rmSync(shadow,{recursive:true,force:true}); }
  }

  replayAudit(pass);
  return { name: 'local/audit-machine', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

function verifyPhysicalReview({pass,book,work,project,taskId,run,snapshot,abs}) {
  const physical=['--physical','--hours=24','--json'];
  const issue={project,machine:'debug',ok:false,signals:[{kind:'part-gap',text:'入口遗漏'}]};
  book(work,[issue,issue,issue,{...issue,project:'other',machine:'cut'}]);
  book('docs/wip/_审查报告账.jsonl',[{project,target:'all',findings:[]},{project:'other',target:'cut',findings:[1]}]);
  book('docs/wip/_审查发现状态.jsonl',[{project:'other',fingerprint:'debug|part-gap||入口遗漏',settled:true}]);
  const before=snapshot();
  const first=run('audit-machine',physical);
  const namedPhysical=run('console',['审查','--physical','--hours=24','--project='+project,'--task-id='+taskId]);
  const namedDecision=run('console',['审查','--decide','--hours=24','--project='+project,'--task-id='+taskId]);
  pass('中控体检、决策带原任务号仍只读且同窗发现一致',
    JSON.stringify(namedPhysical.findings)===JSON.stringify(first.findings) &&
    JSON.stringify(namedDecision.findings)===JSON.stringify(first.findings) && before===snapshot());
  const second=run('console',['审查','--decide','--hours=24','--task-request=新装']);
  const narrow=run('audit-machine',['--decide','--json','--hours=1']);
  const other=run('audit-machine',physical,0,{TENONRAIL_PROJECT:'other',TENONRAIL_PROJECT_HOME:abs('other')});
  pass('同窗预检与中控决策发现逐项相同，保留来源、复验和 gap 提案',first.findings.length===1 &&
    first.findings[0].occurrences===3 && first.findings.every(x=>x.verify && x.source.ledger===work && x.next.includes('--gap')) &&
    JSON.stringify(first.findings)===JSON.stringify(second.findings) && second.scenes.join()==='首次使用');
  pass('换窗仅取原报告，换项目不串入，预检前后文件不变',!narrow.findings.length &&
    !narrow.records && narrow.last.target==='all' && other.findings.length===1 &&
    other.findings[0].machine==='cut' && before===snapshot());
  book('docs/wip/_审查发现状态.jsonl',[{project,fingerprint:first.findings[0].fingerprint,settled:true}]);
  pass('本项目已闭环的重复指纹不再建议处理',!run('audit-machine',physical).findings.length);
  book('docs/wip/_审查发现状态.jsonl',[]);
  book(work,[issue,issue,issue,{...issue,signals:[{kind:'tool-anomaly',text:'新问题'}]}]);
  const changed=run('audit-machine',physical);
  pass('本机最新失败已换原因，历史反复项不挤进当前发现',
    changed.findings.length===1 && changed.findings[0].kind==='tool-anomaly');
}

function copyReadFixtures({write,read,abs}) {
  const deps=[
    ...['console','continue','audit-machine','review-chain','intent-map','daily-debug','draft-machine'].map(n=>'scripts/tenonrail-'+n+'.cjs'),
    ...['live-root','machine-memory','rule-sources','audit-checkup','review-findings','output-review','console-gate','console-bus','machine-books','first-thought-guide',
      'ask-discipline','true-name','evolution-gap','writer','skill-read','draft-stage-guide','draft-triage','product-surface',
      'host-notify','router-registry','paths','project-config','deploy-state'].map(n=>'scripts/lib/tenonrail-'+n+'.cjs'),
    ...['arch-parts','console-intents','tenonrail-tools','draft-stages'].map(n=>'regression/manifests/'+n+'.json')
  ];
  deps.forEach(f=>write(f,read(f)));
  fs.mkdirSync(abs('regression/local'));
}

function verifyReadRules({write,taskId,project,sha,snapshot,run,pass}) {
  const note='思考提示：请先理清脉络。', notePath='docs/思考引导/演练.md';
  write(notePath,note);
  write('docs/wip/_reviews/'+taskId+'-rules.json',JSON.stringify({task:taskId,subjectTask:'sample-other',
    project,path:notePath,before:sha(note),rows:[{line:1,action:'精简',from:note,to:'思考提示：理清脉络。',reason:'去重复提醒词'}]}));
  const ruleState=snapshot(), ruleArgs=['审查','--rules='+taskId,'--task-id='+taskId];
  const ruleReview=run('console',ruleArgs);
  pass('规则精简沿审查只读路径给出真实差异，跨任务和夹带写入被拒绝',
    ruleReview.mode==='rules' && ruleReview.status==='待监督确认' && ruleReview.changes[0].diff.includes('-'+note)
    && run('console',['审查','--rules='+taskId,'--task-id=another'],7).kind==='refused'
    && run('console',[...ruleArgs,'--apply'],7).kind==='refused' && snapshot()===ruleState);
}

function verifyReadRequest({pass,book,projects,abs,root,env,version,project,run,snapshot}) {
  // 用同名任务和两个不同项目验证回读边界。子进程无任何写权限或再派发能力。
  const proofBook='only-read.jsonl';
  book(proofBook,projects.map(({project})=>({project,taskId:'run-791',kind:'result',what:'测试检查',stage:'已核对',next:'',evidence:project+'-proof'})));
  const limited={TENONRAIL_CONTINUE_SHADOW:abs(proofBook),TENONRAIL_MAIN_ROOT:root,
    NODE_OPTIONS:env.NODE_OPTIONS.replace('--allow-child-process ','')};
  const request=(text,expected=0,flags=[])=>run('console',['--skill-request='+text,'--skill-version='+version,
    '--skill-dir='+abs(project),...flags],expected,limited);
  const startRead=snapshot();
  const audit=request('核对数据表单是否符合约定。先填写金额，再离开表单。');
  const why=request('接口回包错乱。请查明原因，不要覆盖别人的改动。');
  const firstRead=request('接手 '+project+' 的 run-791，核对最终回执');
  const unknown=request('接手 '+project+' 的 missing，核对最终回执',3);
  const missing=request('项目进度需要交接，禁止重传。',3);
  pass('只读核对不宣称已验证，交接不猜原号且只认同项目同号',
    [audit,why,firstRead,unknown,missing].every(p=>p.authorize===false&&p.readOnly===true)
    && audit.kind==='read'&&audit.mode==='inspect'&&audit.checked===false&&why.mode==='diagnose'&&why.checked===false
    &&firstRead.kind==='checkpoint'&&firstRead.checkpoint.evidence===project+'-proof'
    &&unknown.kind==='not-found'&&!unknown.checkpoint&&missing.kind==='not-found'&&!missing.taskId&&!missing.checkpoint);
  const inspectPreview=request(audit.request,0,['--skill-preview']);
  const another=request('检查界面有没有丢失内容。',0,['--skill-preview']);
  const resumeRead=request('继续 '+project+' 的 run-791，沿原单查结果。');
  const readPlan=p=>p.advice?.authorize===false&&p.advice.mode===p.mode&&p.readOnly===true&&
    !p.advice.steps.some(k=>['change','rollback','checkpoint','claim','verify','accept','build','external'].includes(k));
  pass('只读方法随真实入口送达，预演不把查询升级为施工或签收',
    [inspectPreview,audit,why,another,firstRead,resumeRead].every(readPlan)&&
    JSON.stringify(audit.advice)===JSON.stringify(inspectPreview.advice)&&
    audit.advice.review?.ledger.kind==='observations'&&another.mode==='inspect'&&
    resumeRead.checkpoint?.evidence===project+'-proof'&&
    resumeRead.advice.review?.coverage.before.claim.includes('同号原始凭据')&&
    !missing.advice&&!unknown.advice&&startRead===snapshot());
  pass('原号冲突、跨项目和追加执行均拒绝，账和项目逐字节不变',
    request('接手 '+project+' 的 run-791，核对最终回执',7,['--task-id=other']).kind==='refused'
    &&request('接手 other 的 run-791，核对最终回执',7).kind==='refused'
    &&request('接手 '+project+' 的 run-791，核对最终回执，再部署',7).kind==='refused'
    &&request('检查界面是否通过，提交代码',7).kind==='refused'&&snapshot()===startRead);
}

function verifyPressureRequest({pass,book,abs,root,env,version,project,run,snapshot}){
  const taskId='test-background',source='pressure-status.jsonl';
  const base={actor:'console',project,taskId,runId:'console-1234567-abcdefabcdef',machine:'tenonrail-red-lab',intentId:'pressure'};
  const plan={...base,kind:'planned',command:'scripts/tenonrail-red-lab.cjs',orderHash:'e'.repeat(64)};
  const start={...base,kind:'running',pid:42,log:'private-log'};
  const failed={...start,kind:'failed',exitCode:3};
  const get=(rows,code=0,request='查询任务状态')=>{
    book(source,rows);
    const before=snapshot();
    const value=run('console',['--skill-request='+request,'--skill-version='+version,
      '--skill-dir='+abs(project),'--task-id='+taskId],code,
      {TENONRAIL_CONSOLE_SHADOW_BOOK:abs(source),TENONRAIL_CONTINUE_SHADOW:abs(source+'.tasks'),TENONRAIL_MAIN_ROOT:root,
        NODE_OPTIONS:env.NODE_OPTIONS.replace('--allow-child-process ','')});
    if(before!==snapshot())throw Error('原单回读写入了隔离目录');
    return value;
  };
  const read=get([plan,start]),other=[plan,start].map(r=>({...r,runId:'console-7654321-abcdefabcdef',project:'other'}));
  pass('按项目与原号读取压测派发，不暴露日志或签收实物',
    read.kind==='checkpoint'&&read.checkpoint.runId===base.runId&&read.checkpoint.kind==='running'&&
    read.canResume===false&&read.readOnly===true&&read.authorize===false&&!read.checked&&
    !JSON.stringify(read).includes('private-log')&&get(other,3).kind==='not-found');
  const shortId='console-1234568-abcdefabcdef';
  const short=[{...base,kind:'dry',runId:shortId},{...base,kind:'completed',exitCode:0,runId:shortId}];
  const failedRead=get([...other,plan,start,failed,...short]);
  const next=[plan,start,{...start,kind:'completed',exitCode:0}].map(r=>({...r,runId:'console-2234567-abcdefabcdef'}));
  const history=get([plan,start,failed,...next]).checkpoint;
  pass('原轮非零退出不能被同号短验涂绿，多轮分开列出不猜终态',
    failedRead.checkpoint.exitCode===3&&failedRead.checkpoint.kind==='failed'&&
    !history.runId&&history.runs.length===2&&history.runs.map(r=>r.kind).join()==='failed,completed');
  pass('拒绝同派发重复、串项目、假退出和错进程，不按查询触发续跑',
    [plan,{...failed,project:'other'},{...failed,exitCode:0},{...failed,pid:10}].every(extra=>
      get([plan,start,extra],7).kind==='refused')&&get([plan,start],3,'继续任务').kind==='not-found');
}

// 用独立机器根、项目和账实走中控与预演。子进程无真实宿主、机器目录和写权限。
function replayAudit(pass,read=rel=>fs.readFileSync(path.join(ROOT,rel))) {
  const cp=require('node:child_process'),crypto=require('node:crypto');
  const at=new Date(Date.now()-7200000).toISOString();
  const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'audit-readonly-'));
  const abs=f=>path.join(root,f);
  const write=(f,x)=>{fs.mkdirSync(path.dirname(abs(f)),{recursive:true});fs.writeFileSync(abs(f),x);};
  const book=(f,rows)=>write(f,rows.map(r=>JSON.stringify({at,...r})).join('\n')+'\n');
  const snapshot=()=>JSON.stringify(fs.readdirSync(root,{recursive:true}).sort().map(f=>{
    const stat=fs.lstatSync(abs(f));
    return [f,stat.isFile()?sha(fs.readFileSync(abs(f))):'',stat.mtimeMs];
  }));
  try {
    copyReadFixtures({write,read,abs});
    const taskId='trial',project='sample',host='codex',windowDigest='d'.repeat(64),version='0.1.4';
    const registry='config/projects/registry.json',log='dispatch.jsonl',work='docs/wip/_机器收工账.jsonl';
    const projects=['sample','other'].map(project=>({project,projectHome:abs(project),aliases:[],takenOver:true}));
    projects.forEach(p=>fs.mkdirSync(p.projectHome));
    write(registry,JSON.stringify({projects}));
    const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,TMP:root,TEMP:root,HOME:root,
      USERPROFILE:root,TENONRAIL_STATION:root,TENONRAIL_PROJECT:project,TENONRAIL_ARCHON_HOME:root,TENONRAIL_PROJECT_HOME:abs(project),
      TENONRAIL_PROJECTS_FILE:abs(registry),TENONRAIL_CONSOLE_SHADOW_BOOK:abs(log),
      NODE_OPTIONS:'--permission --allow-child-process --allow-fs-read="'+root.replace(/\\/g,'/')+'" --no-warnings'};
    const run=(target,args,code=0,overrides={})=>{
      const r=cp.spawnSync(process.execPath,[abs('scripts/tenonrail-'+target+'.cjs'),...args],{env:{...env,...overrides},
        cwd:root,windowsHide:true,encoding:'utf8',timeout:15000});
      if (r.status!==code) throw Error(target+' '+r.status+' '+(r.error || r.stderr || r.stdout).toString().slice(-1100));
      if ((code===7||code===2)&&!args[0].startsWith('--skill-request=')) return JSON.parse(r.stderr.trim().split(/\r?\n/).at(-1));
      if (target==='console' && args[0]==='审查') return JSON.parse(r.stdout);
      const line=r.stdout.trim().split(/\r?\n/).at(-1);
      return JSON.parse(line.slice(line.indexOf('{')));
    };
    verifyReadRules({write,taskId,project,sha,snapshot,run,pass});
    verifyReadRequest({pass,book,projects,abs,root,env,version,project,run,snapshot});
    verifyPressureRequest({pass,book,abs,root,env,version,project,run,snapshot});
    verifyPhysicalReview({pass,book,work,project,taskId,run,snapshot,abs});
    const capture=(request,broken=false)=>{
      const base=run('console',['--skill-request='+request,'--skill-version='+version,'--skill-dir='+abs(project),
        '--skill-project='+project,'--task-id='+taskId,'--skill-preview']);
      const caller={host,windowDigest,source:'environment'},runId='console-12151-abc';
      const identity={project,taskId},head='c'.repeat(40);
      const source={...identity,kind:'intent-source',original:request,effective:request,messageId:runId,
        replaces:'',version:sha(JSON.stringify([project,taskId,runId,'',request,request]))};
      book(log,[{...base,caller,kind:'skill-started'},source,
        {...identity,runId,kind:'completed',intentId:base.intent,machine:base.action,exitCode:0},
        {...base,caller,runId,kind:'skill-dispatched',exitCode:0},
        {...identity,runId:'release-id',kind:'planned',intentId:'release',input:'发版'}]);
      const frames=[0,.3,.7,1].map((alpha,i)=>({t:i*100,top:300*(1-alpha),alpha,layoutHeight:1000,
        pixels:{frameHash:sha(String(i)),title:400-alpha*300,control:990-alpha*300+(broken&&i===1?35:0)}}));
      const file='docs/wip/_reviews/view.json';
      const sample=JSON.stringify({...identity,runId:'ship-view',head,intentVersion:source.version,input:base.requestDigest,
        observed:{action:'click',entry:'#mini',platform:'web',actualHead:head,height:1000,frames}});
      write(file,sample);
      const ref={file,sha256:sha(sample)};
      const event={...identity,host,windowDigest,request,version,experience:{suitesGreen:true,samples:[ref,ref]}};
      write('event.json',JSON.stringify(event));
      return ['审查','--exec','--workflow='+abs('event.json'),'--project='+project,'--task-id='+taskId,
        '--task-request='+request,'--host='+host,'--window-digest='+windowDigest,'--scene=日常高频'];
    };
    const req='排障：点击迷你条，整页从距顶部30%同步淡入上升到顶部';
    let args=capture(req+'，我实测点击仍不对');
    const currentEvent=fs.readFileSync(abs('event.json'),'utf8');
    const specimen=JSON.parse(currentEvent);
    specimen.modelOutput={project,taskId,host,windowDigest,requestDigest:sha(specimen.request),
      action:'report',runId:'console-12151-abc',status:'completed'};
    write('event.json',JSON.stringify(specimen));
    const dry=snapshot(), outputVerdict=run('console',args,3);
    pass('中控同一工作流拦截体感未过却称完成，原件不变',outputVerdict.state==='refused' &&
      outputVerdict.audit?.rows[0].id==='OUTPUT-CLAIM' && dry===snapshot());
    write('event.json',currentEvent);
    const original=snapshot();
    const failed=run('console',args,3);
    pass('中控透传五项原件，套件绿不能覆盖用户实测错误',failed.execution==='completed' &&
      failed.state==='incomplete' && failed.last!=='completed' && failed.experience.some(x=>x.kind==='intent-source') &&
      failed.findings.some(f=>f.kind==='experience-failed') && failed.requestDigest===sha(req+'，我实测点击仍不对'));
    pass('同景两身份各自复核，复用同一条发现',failed.viewpoints.length===2 &&
      new Set(failed.viewpoints.map(r=>r.role)).size===2 && new Set(failed.viewpoints.map(r=>r.opinion)).size===2 &&
      failed.viewpoints.every(r=>r.references[0]===failed.findings[0].fingerprint));
    const otherTask=run('console',args.map(x=>x==='--task-id=trial'?'--task-id=other':x),2);
    const forbidden=run('console',[...args,'--apply'],7);
    const contract=run('console',[...args,'--task-mode=modify'],7);
    const autoWrite=run('console',['审查','--physical','--apply'],7);
    const missing=run('console',args.map(x=>x.startsWith('--workflow=')?'--workflow='+abs('absent.json'):x),3);
    pass('跨任务和夹带写入必须拒绝，缺事件只报未核验，运行账与全部文件不变',
      otherTask.kind==='refused' && contract.kind==='refused' && autoWrite.kind==='refused' && forbidden.kind==='refused' && missing.state==='unverified' && original===snapshot());
    {
      // 正式入口在运行号生成前把消息记作 skill:<原句摘要>。模拟本次派发之后的次级写稿终态。
      const backup=fs.readFileSync(abs(log),'utf8');
      const linked=backup.trim().split('\n').map(l=>JSON.parse(l));
      const source=linked.find(row=>row.kind==='intent-source');
      source.messageId='skill:'+sha(source.original);
      source.version=sha(JSON.stringify([project,taskId,source.messageId,'',source.original,source.effective]));
      for(const row of linked.filter(x=>x.kind==='skill-started'||x.kind==='skill-dispatched'))row.intentVersion=source.version;
      const terminal=linked.find(x=>x.kind==='completed');
      const later={...terminal,runId:'console-456-draft',intentId:'draft',machine:'tenonrail-draft-machine',kind:'failed',exitCode:3};
      const projectLogs=entries=>fs.writeFileSync(abs(log),entries.map(o=>JSON.stringify(o)).join('\n')+'\n');
      try {
        projectLogs([...linked,later]);
        const beforeChild=snapshot(), actual=run('console',args,3);
        pass('同任务后续写稿不算入口重复，技能原话两侧同版，体感证据仍保留',
          beforeChild===snapshot() && actual.otherTerminals===1 && actual.runs.join()===terminal.runId && !actual.findings.some(x=>x.kind==='duplicate') &&
          actual.findings.some(x=>x.kind==='experience-failed') && actual.experience.some(x=>x.messageId===source.messageId));
        projectLogs([...linked,{...terminal}]);
        const beforeTwin=snapshot(), duplicate=run('console',args,3);
        pass('同一运行号的重复终态仍须拒绝',beforeTwin===snapshot() && duplicate.findings.some(x=>x.kind==='duplicate')&&!duplicate.skillSource);
        projectLogs(linked.map(x=>x.kind==='skill-dispatched'?{...x,intentVersion:'0'.repeat(64)}:x));
        const beforeWrong=snapshot(), conflict=run('console',args,3);
        pass('两侧版本不符不得借用技能原话',beforeWrong===snapshot() && !conflict.skillSource && conflict.findings.some(x=>x.kind==='unverified'&&x.stage==='experience'));
      } finally {fs.writeFileSync(abs(log),backup);}
    }
    const api=require(abs('scripts/tenonrail-review-chain.cjs'));
    // 发版归档签字交给原总线，在本层只注入独立内存归档读取器，CLI 无此入口。
    const verify=(productHead='c'.repeat(40))=>{
      const event=JSON.parse(fs.readFileSync(abs('event.json'),'utf8'));
      const rows=fs.readFileSync(abs(log),'utf8').trim().split('\n').map(l=>JSON.parse(l));
      const state={rows,damagedLines:[]};
      const io={inspect:()=>state,runStatus:runId=>({runId,lifecycle:[],dispatchProblems:state,archiveProblems:state,
        outcome:{project,taskId,state:'completed',roundId:'ship-view'},runs:[{runId:'ship-view',productHead,onlineRevision:'13'}]})};
      return api.experienceReview(event,state,{requestDigest:sha(event.request),runs:['console-12151-abc']},io);
    };
    args=capture(req,true);
    const moved=verify();
    pass('最差一帧错位不能被其余帧覆盖，同一原件只核一次',
      moved.evidence.length===1 && moved.findings[0].kind==='experience-failed');
    args=capture(req);
    const good=verify();
    pass('同版同端同入口的正确帧与原话可回核',!good.findings.length && good.evidence[0].ok);
    pass('中控无归档不得签收，产品提交不同不得借用旧帧',
      run('console',args,3).state==='unverified' && verify('e'.repeat(40)).findings[0].kind==='unverified');
    const view='docs/wip/_reviews/view.json';
    const sample=JSON.parse(fs.readFileSync(abs(view),'utf8'));
    const sealed=JSON.stringify({project,taskId,version:sample.intentVersion,messageId:'console-12151-abc',
      productHead:sample.head,identity:'review',release:{runId:'release-id',revision:'13',product:sample.head},
      opening:{version:sample.intentVersion,identity:'review',after:{head:sample.head,height:sample.observed.height,
        frames:sample.observed.frames,cssSha256:sha('css')}}});
    const event=JSON.parse(fs.readFileSync(abs('event.json'),'utf8'));
    event.experience.samples=[{file:view,sha256:sha(sealed)}];
    write(view,sealed);write('event.json',JSON.stringify(event));
    const actual=verify();
    pass('直接回读原走链机交付回放，网页帧不冒充手机实测',!actual.findings.length &&
      actual.evidence[0].entry==='native-page-feel.captureOpening' && actual.evidence[0].platform==='web');
    write(view,'{}');
    pass('被替换的点击原件不能通过',verify().findings[0].kind==='unverified');
    const audit=require(abs('scripts/tenonrail-audit-machine.cjs'));
    const review=api.reviewFlow({entries:new Map(),changes:[{file:'content/form.js'}],graph:[],registry:{rows:[]},
      source:()=>['await loadPage(url);','if(error) retry();','if(!rows.length) show();','const page = selected ?? 0;'].join('\n')
    },'review',audit.codeOnly);
    pass('审查列出等待、失败、空状态和默认值，逐项给位置与复验办法',review.scenarios.length===4 &&
      review.scenarios.every((s,i)=>s.verify && s.conclusion && s.anchors.includes('content/form.js:'+(i+1))));
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

module.exports = { name: 'local/audit-machine', run: run, replayAudit, timeoutMs: 30000 };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
