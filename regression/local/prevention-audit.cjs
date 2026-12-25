'use strict';
/**
 * 判据：防红审计机 `tenonrail-prevention-audit`（2026-11-24 主人令：
 * 「应该有一个机制，能让机器来验是不是机器级防红」）
 *
 * 钉七件事：
 *   ① 审计机在盘，能逐类给裁定（machine-level / gate-only / unguarded）；
 *   ② 「只有闸不算防红」：把能力换成纯判据（不改世界）⇒ 判 gate-only（用夹具反证）；
 *   ③ 「等人喊不算防红」：能力没被链子自动调用 ⇒ 判 gate-only；
 *   ④ 「名字对不上不算」：类没有 CLASS_MATCH ⇒ 判 unguarded；
 *   ⑤ 现有五类真跑一遍：必须全 machine-level（掉下来就红）；
 *   ⑥ 实际收单验修单及根因说明，成功才清单、留修复理由；
 *   ⑦ 在隔离项目核对审计报告的派发、内容与失败时的原件。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const ROOT = path.join(__dirname, '..', '..');
const AUDIT = path.join(ROOT, 'scripts', 'tenonrail-prevention-audit.cjs');


function checkAck(pass) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-prevention-ack-'));
  try {
    require('../lib/fixture-tree.cjs').copyRuntime(ROOT,dir,['scripts/tenonrail-red-repair-machine.cjs','scripts/tenonrail-red-trace.cjs']);
    const station = path.join(dir, 'station');
    const ticket = path.join(station, 'work-temp', '_修红器-立刻修.md');
    const book = path.join(dir, 'docs', '_机器账本', '册', 'repair-log.jsonl');
    fs.mkdirSync(path.dirname(ticket), { recursive: true });
    const run = why => {
      const args=['--ack','--why='+why];
      const runId='owner-audit-'+require('node:crypto').randomUUID();
      const grant=require(path.join(dir,'scripts/lib/tenonrail-console-gate.cjs')).actionEnv(dir,runId,'tenonrail-red-repair-machine',args,'隔离收单');
      return cp.spawnSync(process.execPath,
      [path.join(dir, 'scripts/tenonrail-red-repair-machine.cjs'), '--ack', '--why=' + why], {
        cwd: dir, encoding: 'utf8', timeout: 10000,
        env: { ...process.env,...grant,TENONRAIL_CONSOLE_RUNID:runId, TENONRAIL_SUMMON_SCOPE: 'release', TENONRAIL_STATION: station, TENONRAIL_CLEAN_GIT_ROOT: dir, TENONRAIL_MAIN_ROOT: dir },
      });
    };
    const why = '产生端按冻结字节登记，重新打包不再误认旧凭据。';
    const missing = run(why);
    pass('⑥a 没有修单时拒绝收单，且无修复账', missing.status === 7 && !fs.existsSync(book));
    fs.writeFileSync(ticket, '夹具红因：产生端将前轮凭据误标为本轮。');
    const short = run('已修好');
    pass('⑥b 理由不够时保留原修单', short.status === 7 && fs.existsSync(ticket) && !fs.existsSync(book));
    const accepted = run(why);
    const rows = fs.existsSync(book)
      ? fs.readFileSync(book, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)) : [];
    pass('⑥c 实际收单移除修单，并把修复原因写入隔离账',
      accepted.status === 0 && !fs.existsSync(ticket) && rows.length === 1
      && rows[0].what === why && rows[0].raw?.by === 'red-repair-machine',
      accepted.status === 0 ? '' : String(accepted.stderr || accepted.error || '').trim());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function checkPublication(pass) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-prevention-report-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(Path|SystemRoot|SystemDrive|WINDIR|ComSpec|PATHEXT|TEMP|TMP|TMPDIR|LANG)$/i.test(key)));
  const audit = 'scripts/tenonrail-prevention-audit.cjs';
  const book = 'scripts/lib/tenonrail-machine-books.cjs';
  const rel = 'regression/manifests/prevention-audit.json';
  const target = path.join(root, rel);
  const run = args => cp.spawnSync(process.execPath, args, {cwd:root, env, encoding:'utf8', timeout:30000});
  function writeFixture(file, content) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), {recursive:true});
    fs.writeFileSync(full, content);
  }
  try {
    for (const file of [audit, book, 'regression/lib/red-prevention-baseline.cjs', 'scripts/lib/tenonrail-console-gate.cjs', 'scripts/lib/tenonrail-release-write-guard.cjs', 'scripts/lib/tenonrail-deploy-state.cjs']) {
      writeFixture(file, fs.readFileSync(path.join(ROOT, file)));
    }
    // 隔离项目只登记两个类。使用真实审计、令牌、账本发布与文件系统。
    const table = 'scripts/tenonrail-red-repair-machine.cjs';
    writeFixture(table, "module.exports={CLASS_FIX:{first:'scripts/one.cjs',second:'scripts/two.cjs'},CLASS_MATCH:{},fixWired:()=>({ok:false})};\n");
    const before = '{"rows":[{"class":"old","verdict":"machine-level"}]}\n';
    writeFixture(rel, before);
    const mtime = fs.statSync(target).mtimeMs;
    const direct = run([audit,'--write']);
    const mixed = run([audit,'--class=first','--json','--write']);
    pass('⑦a 直接写和混入筛选的写请求均被拒，旧报告字节与修改时间保持原值',
      [direct,mixed].every(r=>r.status===7 && r.stderr.includes('BLOCKED'))
      && fs.readFileSync(target,'utf8')===before && fs.statSync(target).mtimeMs===mtime);
    const invoke = [
      "const args=process.argv.slice(1), gate=require('./scripts/lib/tenonrail-console-gate.cjs'), books=require('./scripts/lib/tenonrail-machine-books.cjs');",
      "const id='fixture-'+require('node:crypto').randomUUID();",
      "const env={...gate.actionEnv(process.cwd(),id,'lib/tenonrail-machine-books',args),TENONRAIL_CONSOLE_RUNID:id};",
      "console.log(JSON.stringify(books.maintenance(args,env)));"
    ].join('\n');
    const publish = (...args) => run(['-e',invoke,'--','prevention-audit',...args]);
    const filtered = publish('--write','--class=first');
    const oldKept = fs.readFileSync(target,'utf8')===before;
    const result = publish('--write','--require-eliminated');
    const receipt = result.status===0 ? JSON.parse(result.stdout) : {};
    const actual = fs.readFileSync(target), report = JSON.parse(actual);
    pass('⑦b 账本馆只发布全册，本次运行号、实际两个类与发布摘要均相符',
      filtered.status!==0 && oldKept && result.status===0 && report.runId===receipt.runId && !!report.runId
      && receipt.result?.path===rel && receipt.result?.classes===2
      && require('node:crypto').createHash('sha256').update(actual).digest('hex')===receipt.result?.sha256
      && report.rows.map(row=>row.class).join(',')==='first,second',
      result.status===0?'':String(result.stderr).slice(-200));
    const diagBook = 'regression/manifests/red-prevention-classes.json';
    const guard = 'regression/local/scope-check.cjs';
    writeFixture(guard,"// pass('shadow-proof should stay red', false);\npass('cycle-proof must be checked', false);\n");
    writeFixture(diagBook,JSON.stringify({classes:{
      'cycle-proof':{level:'mitigated',prevent:{entry:guard}},
      'shadow-proof':{level:'mitigated',prevent:{entry:guard}},
    }}));
    writeFixture(table,"module.exports={CLASS_FIX:{first:'scripts/one.cjs',second:'scripts/two.cjs'},CLASS_MATCH:{'cycle-proof':/cycle-proof/,'shadow-proof':/shadow-proof/},fixWired:()=>({ok:false})};\n");
    const view = run([audit,'--verify','--class=cycle-proof','--json']);
    const cycle = JSON.parse(view.stdout || '{}').rows?.[0];
    const missing = run([audit,'--verify','--class=unregistered']);
    const shadow = run([audit,'--verify','--class=shadow-proof']);
    const over = run([audit,'--require=cycle-proof','--fix=scripts/one.cjs']);
    const mixedClass = run([audit,'--require=cycle-proof','--class=first']);
    const second=publish('--write');
    const saved = JSON.parse(fs.readFileSync(target));
    pass('⑦d 只登记判据也可查，注释不能作证，串类与借用其他修法必须拒绝',
      view.status===0 && cycle?.verdict==='gate-only' && !cycle.fix && cycle.guard===guard &&
      missing.status===2 && shadow.status===7 && over.status===7 && mixedClass.status===2);
    pass('⑦e 发布保留原能力分母，诊断类单列且不冒充已防住',
      second.status===0 && saved.rows.length===2 && saved.diagnostics?.length===2 &&
      saved.diagnostics.map(row=>row.verdict).join(',')==='gate-only,unguarded');
    writeFixture(table,'module.exports={CLASS_FIX:{},CLASS_MATCH:{}};\n');
    const prior=fs.readFileSync(target);
    const failed=publish('--write');
    pass('⑦c 登记类取不到时报告保留，旧报告不能替失败的本次写入作证',
      failed.status!==0 && fs.readFileSync(target).equals(prior));
  } finally { fs.rmSync(root, {recursive:true,force:true}); }
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const audit = require(AUDIT);
  const rrm = require(path.join(ROOT, 'scripts', 'tenonrail-red-repair-machine.cjs'));

  /* 夹具：一个「只有判据、不改世界」的假能力（自己引用自己，不可能被链子调用） */
  const fakeFix = 'regression/local/prevention-audit.cjs';
  const base = {
    CLASS_FIX: { probe: fakeFix },
    CLASS_MATCH: { probe: /probe/ },
    fixWired: function () { return { ok: true, hits: 1 }; },
    /* 夹具的判据用**自己**（本文件里有 probe 的会红断言行），否则连②都不过，测不到 gate-only */
    guardFor: function () { return 'regression/local/prevention-audit.cjs'; },
  };
  const gateOnly = audit.auditClass('probe', base);
  pass('① 审计机能逐类裁定（有 verdict 与证据）',
    !!gateOnly.verdict && Array.isArray(gateOnly.evidence) && gateOnly.evidence.length >= 5);

  pass('② 只有闸不算防红（不改世界/没被链子调用 ⇒ gate-only）',
    gateOnly.verdict === 'gate-only', '裁定=' + gateOnly.verdict);

  /* ④ 类没有红文本正则 ⇒ unguarded */
  const noMatch = audit.auditClass('probe', Object.assign({}, base, { CLASS_MATCH: {} }));
  pass('④ 类名对不上红文本 ⇒ unguarded', noMatch.verdict === 'unguarded', '裁定=' + noMatch.verdict);

  /* ⑤ 严格审计（2026-11-29 堵糊弄口子）：
     口子：审计机默认兜底 machine-level，"有判据+有能力引用但产生条件没消除"也过。
     现在强制 --require-eliminated。严格下旧债里 6 类掉成 mitigated——按"认旧债不欠新债"：
     旧债登记在 LEGACY_MITIGATED 白名单（可见、可查、限期治理），**新增类一律不许进白名单**。 */
  const LEGACY_MITIGATED = [
    'chain-red-stop', 'preflight-blockers', 'preflight-old-round',
    'probe-env-gate-false-red', 'stale-index-residue', 'suite-register-gap',
  ];
  const real = (function () {
    const r = cp.spawnSync(process.execPath, [AUDIT, '--json', '--require-eliminated'], { cwd: ROOT, encoding: 'utf8', timeout: 300000 });
    try { return JSON.parse(String(r.stdout || '{}')); } catch (e) { return null; }
  })();
  const rows = (real && real.rows) || [];
  const bad = rows.filter(function (x) {
    return x.verdict !== 'machine-level' && LEGACY_MITIGATED.indexOf(x.class) < 0;
  });
  pass('⑤ 红类严格审计：旧债登记在册，新增类不许糊弄',
    rows.length >= 5 && bad.length === 0,
    bad.length ? '新生糊弄类：' + bad.map(function (x) { return x.class + '=' + x.verdict; }).join(',')
      : rows.length + ' 类（旧债 ' + LEGACY_MITIGATED.length + ' 类登记在册，其余全 machine-level）');

  checkAck(pass);

  checkPublication(pass);
  const {bindGuards}=require('../../scripts/lib/tenonrail-red-class-register.cjs');
  const fixture = {classes:{x:{level:'mitigated', prevent:{verify:'node scripts/lib/tenonrail-prevention-audit.cjs --verify --class=x'}}}};
  const r={CLASS_FIX:{active:'other'},CLASS_MATCH:{x:/声明与现扫一致/,active:/声明/}};
  const valid = {guard:'regression/local/domain-deps-home.cjs',sample:'[FAIL] H6 声明与现扫一致'};
  const initial=JSON.stringify(fixture);
  let rejected=0;
  for(const input of [{x:valid,unknown:valid},{active:valid},{x:{...valid,guard:'../other.cjs'}},
      {x:{...valid,sample:'[FAIL] 无关红'}},{x:{...valid,guard:'regression/local/dep-graph.cjs'}}]){
    try { bindGuards(fixture,input,r,audit.diagnosticGuard); } catch { rejected++; }
  }
  const clean=JSON.stringify(fixture)===initial;
  bindGuards(fixture,{x:valid},r,audit.diagnosticGuard);
  pass('⑧ 登记只接受同类真实断言，错文件、错样本及混入未知类整批不改，搬迁不抬等级',
    rejected===5 && clean && fixture.classes.x.level==='mitigated' && Object.keys(r.CLASS_FIX).join('')==='active' &&
    fixture.classes.x.prevent.verify==='node scripts/tenonrail-prevention-audit.cjs --verify --class=x');


  /* L2 反锁（2026-11-24 还欠账）：审计机两处**绝不允许**的写法——
     ① 把 gate-only 当 machine-level 放行（那审计就成盖章）；
     ② 判据缺失时默认放行（回落必须仍过第②格，不许"读不到判据就绿"）。 */
  const auditSrc = fs.readFileSync(AUDIT, 'utf8');
  pass('L2 不许把 gate-only 当 machine-level', !/verdict = 'machine-level'[\s\S]{0,40}/.test(auditSrc));
  pass('L2 判据读不到不许默认放行', !/if \(!guardRel\) return \{ ok: true[\s\S]{0,40\}/.test(auditSrc));

  return { name: 'local/prevention-audit', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/prevention-audit', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
