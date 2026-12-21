'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

/* 2026-12-09 主人令（拆家读盘）：产品件在 projectHome（<PROJECT_HOME>），套件在机器仓。
   原来 read/exists 一律 repoRoot() ⇒ 读 content/… 全 ENOENT（实测 content/js/home scandir 失败，
   产品提交被判「质量口径红」硬拦）。产品面走项目根，其余仍走机器仓。 */
function projHome() {
  try {
    const h = require('../../scripts/lib/tenonrail-paths.cjs').projectHome();
    if (h) return h;
  } catch (eH) { /* 回落机器仓 */ }
  return '';
}

/* 返回按优先级尝试的根：产品面先项目仓；docs/.gitignore 机器仓没有时回落项目仓。 */
function basesFor(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  const list = [];
  const prod = /^(?:content|api|includes|mobile|pay|download|share|legal|tools)\//.test(p) ? projHome() : '';
  if (prod) list.push(prod);
  list.push(repoRoot());
  if (!prod && (/^docs\//.test(p) || p === '.gitignore')) {
    const h = projHome();
    if (h && list.indexOf(h) < 0) list.push(h);
  }
  return list;
}

function read(rel) {
  const r = String(rel || '');
  for (const base of basesFor(r)) {
    const abs = path.join(base, r.replace(/\//g, path.sep));
    if (fs.existsSync(abs)) return fs.readFileSync(abs, 'utf8');
  }
  return '';
}

function exists(rel) {
  const r = String(rel || '');
  return basesFor(r).some(function (base) {
    return fs.existsSync(path.join(base, r.replace(/\//g, path.sep)));
  });
}

function baselineScanEvidence(root) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-ratchet-proof-'));
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(GIT_|TENONRAIL_)/.test(key)) delete env[key];
  const put = (rel, data) => {
    const file = path.join(temp, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  };
  const run = (cmd, args) => spawnSync(cmd, args, { cwd:temp, env, encoding:'utf8', timeout:30000 });
  const git = args => {
    const result = run('git', args);
    if (result.status !== 0) throw new Error(result.stderr || result.stdout);
    return result.stdout.trim();
  };
  try {
    const q = require(path.join(root, 'scripts/lib/tenonrail-quality-metrics.cjs'));
    const shared = 'content/js/quality-proof/';
    const prior = shared + 'prior.js', added = shared + 'added.js';
    const map = { domains: [{ id:'fixture', paths:[shared, 'regression/domains/quality-scan/scan-rules.json'] }] };
    put('regression/domains/path-map.json', JSON.stringify(map));
    put('regression/domains/quality-scan/scan-rules.json', JSON.stringify({ retireGodLimits:false, godFnLines:4, security:[] }));
    const priorText = 'function prior() {\n  return 1;\n}\n';
    put(prior, priorText);
    put(q.BASELINE_REL, JSON.stringify(q.buildBaseline(temp, map), null, 2) + '\n');
    // 针对扫描器的夹具接收端只接受一份点名基线和非空标题，成功时真写 Git 提交。
    put('scripts/tenonrail-seal-commit.cjs', [
      "const cp = require('node:child_process');",
      "const args = process.argv.slice(2);",
      "const files = args.filter(arg => arg.startsWith('--file=')).map(arg => arg.slice(7));",
      "const msg = args.find(arg => arg.startsWith('--message='));",
      "if (!args.includes('--intent=explicit') || !args.includes('--apply') || !msg?.slice(10)",
      "  || files.length !== 1 || files[0] !== " + JSON.stringify(q.BASELINE_REL) + ") process.exit(3);",
      "cp.execFileSync('git', ['commit','--only','-qm',msg.slice(10),'--',files[0]]);",
    ].join('\n'));
    git(['init','-q']); git(['config','user.name','Quality proof']); git(['config','user.email','quality@example.invalid']);
    git(['add','--','regression','content','scripts']); git(['commit','-qm','fixture baseline']);
    const initial = git(['rev-parse','HEAD']);
    const scan = () => run(process.execPath, ['-e',
      'require(process.argv[1]).main(process.argv[2],process.argv.slice(3))',
      path.join(root,'scripts/tenonrail-quality-scan.cjs'),temp,'--all','--strict','--write-baseline-if-better']);
    put(added, 'function added() { return 2; }\n');
    put(prior, 'function prior() {\n' + ['let a = 1;', 'a += 2;', 'a *= 2;', 'a -= 1;', 'return a;'].map(s=>'  '+s).join('\n') + '\n}\n');
    const bad = scan();
    const rejected = bad.status === 1 && bad.stdout.includes(q.COPY.grow + prior) && bad.stdout.includes(q.COPY.missing + added)
      && git(['rev-parse','HEAD']) === initial && !git(['diff','HEAD','--',q.BASELINE_REL]);
    put(prior, priorText);
    const good = scan();
    const row = JSON.parse(git(['show','HEAD:' + q.BASELINE_REL])).files[added];
    const accepted = good.status === 0 && !!row && row.lines === q.measureFile(temp,added).lines &&
      git(['rev-parse','HEAD']) !== initial && git(['diff-tree','--no-commit-id','--name-only','-r','HEAD']) === q.BASELINE_REL;
    return { rejected, accepted, detail:[bad.stderr,good.stderr].filter(Boolean).join(' ').slice(-400) };
  } finally {
    fs.rmSync(temp,{ recursive:true, force:true });
  }
}

// 调用真实点播。打开新项与等待期间被后一次点选替代，都要经过同一个播放入口。
async function checkWorkSelection(source) {
  const calls=[],settled=[];
  const ctx={SdyPlayWorkSettle:{settlePlayWorkAccept(t,w,ok){settled.push([w.id,ok]);}},
    SdyLyricRetry:{seekProgress(){}}};
  require('node:vm').runInNewContext(source,ctx,{timeout:1500});
  let release;
  const p={_homeActivateTok:1,submitQueue(){},playAt(index){calls.push(index);return Promise.resolve(true);},
    setPlaybackSource(){return new Promise(resolve=>{release=resolve;});}};
  const api=ctx.SdyPlayWork.attach({player:p});
  const first=await api.playWork({id:42},3);
  p._queueFromMyRead=true;
  const delayed=api.playWork({id:55},4);
  p._homeActivateTok++;
  release(true);
  return first===true && await delayed===false && calls.join(',')==='3'
    && JSON.stringify(settled)==='[[42,true],[55,false]]';
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const metrics = require('../../scripts/lib/tenonrail-quality-metrics.cjs');
  const lf = 'function first() {\n  return 1;\n  }\n\nconst unrelated = 2;\n';
  const crlf = lf.replace(/\n/g, '\r\n');
  pass('Windows 检出和 Git 冻结归档得出同一个函数长度',
    metrics.measureSource(lf, 'content/js/fixture.js').maxFn === 3 &&
    JSON.stringify(metrics.measureSource(lf, 'content/js/fixture.js')) ===
      JSON.stringify(metrics.measureSource(crlf, 'content/js/fixture.js')));

  pass(
    'quality scan plan exists',
    exists('docs/历史方案/鲁班锁-分域质量体检实施方案.md')
      && /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(read('docs/历史方案/鲁班锁-分域质量体检实施方案.md'))
  );
  pass(
    'path-map still has home',
    /"id": "home"/.test(read('regression/domains/path-map.json'))
  );
  pass(
    'monolith freeze still forbids growth',
    /停增|DO NOT ADD/.test(read('regression/local/crash-log-accept.cjs').slice(0, 800))
      && /MAX_CHECK/.test(read('regression/local/crash-log-accept-freeze.cjs'))
  );
  pass(
    'qa-change-gate still prints round report',
    /formatRoundReport/.test(read('regression/local/qa-change-gate.cjs'))
      && /本轮质检报告/.test(read('scripts/lib/tenonrail-qa-round-report.cjs'))
  );
  pass(
    'quality-scan contracts empty copy',
    /没有这个质检域/.test(read('regression/domains/quality-scan/contracts.json'))
      && /未入质检域：/.test(read('regression/domains/quality-scan/contracts.json'))
      && /域脚手架缺少 id 或 paths/.test(read('regression/domains/quality-scan/contracts.json'))
  );
  pass('scan script exists', exists('scripts/tenonrail-quality-scan.cjs'));
  pass('scaffold script exists', exists('scripts/tenonrail-domain-scaffold.cjs'));
  pass('scan-rules exists', exists('regression/domains/quality-scan/scan-rules.json'));
  pass('quality ratchet lib exists', exists('scripts/lib/tenonrail-quality-metrics.cjs'));
  pass('quality baseline exists', exists('regression/domains/quality-scan/quality-baseline.json'));
  const qualityBaseOwner = require(path.join(baseFor(repoRoot(), 'scripts/lib/tenonrail-edit-guard.cjs'), 'scripts/lib/tenonrail-edit-guard.cjs'))
    .whoOwns('regression/domains/quality-scan/quality-baseline.json');
  pass('quality baseline is a pointable ledger for the intake machine',
    qualityBaseOwner.ok === true && qualityBaseOwner.owner === 'ledger');
  const scanSrc = read('scripts/tenonrail-quality-scan.cjs');
  pass('scan ratchet copy', /代码质量下降：/.test(scanSrc) && /--write-baseline/.test(scanSrc));
  pass('scan packedHits', /packedHits\(/.test(scanSrc) && /为过行数闸并行走位/.test(scanSrc));
  pass('scan no longer fails存量上帝类 on --changed --strict', !/strict && changedOnly\) fail\('上帝类'/.test(scanSrc));
  const rulesTxt = read('regression/domains/quality-scan/scan-rules.json');
  pass('scan-rules ratchet on', /"ratchet": true/.test(rulesTxt));
  /* 2026-11-28 主人令：上帝类/行数硬线退役——不再卡发版。判据函数保留（分析器自动拆分要用），
     只由 scan-rules.retireGodLimits 激活退役。双向断言：配置真退役 + 扫描器真传参。 */
  pass('上帝类/行数硬线已退役（scan-rules）', /"retireGodLimits":\s*true/.test(rulesTxt));
  pass('扫描器把退役开关传进棘轮', /retireGodLimits/.test(scanSrc) && /retireLimits:\s*retireGodLimits/.test(scanSrc));
  const q = require('../../scripts/lib/tenonrail-quality-metrics.cjs');
  const smallGrow = q.checkRatchet({
    head: { files: { 'a.java': { lines: 383, maxFn: 91 } } },
    work: { files: { 'a.java': { lines: 383, maxFn: 91 } } },
    measured: { 'a.java': { lines: 385, maxFn: 91 } },
    rels: ['a.java'],
    godFile: 1500,
    godFn: 150,
    doorFn: 50,
  });
  pass('small file line grow is green', smallGrow.length === 0);
  /* 防：Align 72→137 行且 maxFn 32→30 被 better 误判 stale，逼人剪职责 */
  const growFnDip = q.checkRatchet({
    head: { files: { 'c.js': { lines: 72, maxFn: 32 } } },
    work: { files: { 'c.js': { lines: 137, maxFn: 30 } } },
    measured: { 'c.js': { lines: 137, maxFn: 30 } },
    rels: ['c.js'],
    godFile: 1500,
    godFn: 150,
    doorFn: 50,
  });
  pass('line grow + maxFn dip is not stale', growFnDip.length === 0);
  const growFails = q.checkRatchet({
    head: { files: { 'a.java': { lines: 400, maxFn: 160 } } },
    work: { files: { 'a.java': { lines: 400, maxFn: 160 } } },
    measured: { 'a.java': { lines: 402, maxFn: 160 } },
    rels: ['a.java'],
    godFile: 1500,
    godFn: 150,
    doorFn: 50,
  });
  pass('ratchet grow is red', growFails.some(function (s) { return s.indexOf('代码质量下降：') === 0; }));
  pass('ratchet grow note 最大函数块未涨', growFails.some(function (s) { return s.indexOf('最大函数块未涨') !== -1; }));
  const cross1500 = q.checkRatchet({
    head: { files: { 'e.js': { lines: 1490, maxFn: 40 } } },
    work: { files: { 'e.js': { lines: 1490, maxFn: 40 } } },
    measured: { 'e.js': { lines: 1500, maxFn: 40 } },
    rels: ['e.js'],
    godFile: 1500,
    godFn: 150,
    doorFn: 50,
  });
  pass('cross 1500 lines is red（未退役判据仍在）', cross1500.some(function (s) { return s.indexOf('代码质量下降：') === 0; }));
  pass('cross 1500 lines is green（退役后不卡发版）', q.checkRatchet({
    head: { files: { 'e.js': { lines: 1490, maxFn: 40 } } },
    work: { files: { 'e.js': { lines: 1490, maxFn: 40 } } },
    measured: { 'e.js': { lines: 1500, maxFn: 40 } }, rels: ['e.js'],
    retireLimits: true,
  }).length === 0);
  const fnGrow = q.checkRatchet({
    head: { files: { 'f.js': { lines: 300, maxFn: 40 } } },
    work: { files: { 'f.js': { lines: 300, maxFn: 40 } } },
    measured: { 'f.js': { lines: 300, maxFn: 41 } },
    rels: ['f.js'],
    godFile: 1500,
    godFn: 150,
    doorFn: 50,
  });
  pass('maxFn under 150 grow is green', fnGrow.length === 0);
  const fnOver = q.checkRatchet({
    head: { files: { 'g.js': { lines: 400, maxFn: 160 } } },
    work: { files: { 'g.js': { lines: 400, maxFn: 160 } } },
    measured: { 'g.js': { lines: 400, maxFn: 161 } },
    rels: ['g.js'],
    godFile: 1500,
    godFn: 150,
    doorFn: 50,
  });
  pass('maxFn over 150 grow is red', fnOver.some(function (s) { return s.indexOf('最大函数块变长') !== -1; }));
  const fnCross = q.checkRatchet({
    head: { files: { 'h.js': { lines: 400, maxFn: 149 } } },
    work: { files: { 'h.js': { lines: 400, maxFn: 149 } } },
    measured: { 'h.js': { lines: 402, maxFn: 151 } },
    rels: ['h.js'],
    godFile: 1500,
    godFn: 150,
    doorFn: 50,
  });
  pass('maxFn cross 150 is red（未退役判据仍在）', fnCross.some(function (s) { return s.indexOf('最大函数块变长') !== -1; }));
  pass('maxFn cross 150 is green（退役后不卡发版）', q.checkRatchet({
    head: { files: { 'h.js': { lines: 400, maxFn: 149 } } },
    work: { files: { 'h.js': { lines: 400, maxFn: 149 } } },
    measured: { 'h.js': { lines: 402, maxFn: 151 } }, rels: ['h.js'],
    retireLimits: true,
  }).length === 0);
  const raiseFails = q.checkRatchet({
    head: { files: { 'a.java': { lines: 400, maxFn: 160 } } },
    work: { files: { 'a.java': { lines: 400, maxFn: 170 } } },
    measured: { 'a.java': { lines: 400, maxFn: 160 } },
    rels: ['a.java'],
    godFile: 1500,
    godFn: 150,
    doorFn: 50,
  });
  pass('ratchet raise baseline is red', raiseFails.some(function (s) { return s.indexOf('基线上调：') === 0; }));
  const newGod = q.checkRatchet({
    head: { files: {} },
    work: { files: { 'b.js': { lines: 1600, maxFn: 60 } } },
    measured: { 'b.js': { lines: 1600, maxFn: 60 } },
    rels: ['b.js'],
    godFile: 1500,
    godFn: 150,
    doorFn: 50,
  });
  pass('new file over cap is red（未退役判据仍在）', newGod.some(function (s) { return s.indexOf('新文件超过质量上限：') === 0; }));
  pass('new file over cap is green（退役后不卡发版）', q.checkRatchet({
    head: { files: {} }, work: { files: { 'b.js': { lines: 1600, maxFn: 60 } } },
    measured: { 'b.js': { lines: 1600, maxFn: 60 } }, rels: ['b.js'], retireLimits: true,
  }).length === 0);
  const doorOnly = q.checkRatchet({
    head: { files: {} },
    work: { files: { 'c.js': { lines: 1600, maxFn: 10 } } },
    measured: { 'c.js': { lines: 1600, maxFn: 10 } },
    rels: ['c.js'],
  });
  pass('new door-only file over 1500 is not god', !doorOnly.some(function (s) { return s.indexOf('新文件超过质量上限：') === 0; }));
  const fatFn = q.checkRatchet({
    head: { files: {} },
    work: { files: { 'd.js': { lines: 80, maxFn: 151 } } },
    measured: { 'd.js': { lines: 80, maxFn: 151 } },
    rels: ['d.js'],
  });
  pass('new file maxFn 151 is red', fatFn.some(function (s) { return s.indexOf('新文件超过质量上限：') === 0; }));
  pass('isGodClass door exempt', q.isGodClass({ lines: 1662, maxFn: 45 }) === false);
  pass('isGodClass block 164', q.isGodClass({ lines: 3561, maxFn: 164 }) === true);
  pass('scan-rules godFn 150', /"godFnLines": 150/.test(rulesTxt) && /"doorFnLines": 50/.test(rulesTxt));
  pass('check-release runs --all --strict', /tenonrail-quality-scan\.cjs['", ][\s\S]*--all/.test(read('scripts/check-release.cjs')) && /--strict/.test(read('scripts/check-release.cjs')));
  /* 2026-11-23（O-2 口径改）：质量棘轮改成**源码侧红线**——preflight 判、红了不许起发版；
     qa_local 不再重复判（快照可能钉在比基线更老的 head，拿主树基线比会读出"函数块变长"的假红）。 */
  pass('质量棘轮在 preflight 源码侧判（qa_local 不再判）',
    /healQualityRedline/.test(read('scripts/tenonrail-deploy-preflight.cjs'))
    && !/gate\(\s*'quality-scan'/.test(read('scripts/deploy-orchestrator.cjs')));
  // 防：质量闸红了就停，virus 过了却看不到门1/回归其它红，又卡一处重打
  pass('qa_local 记齐子闸', /qa_local 记齐/.test(read('scripts/deploy-orchestrator.cjs'))
    && /gate FAIL:/.test(read('scripts/deploy-orchestrator.cjs')));
  pass('qa-change-gate maps unmapped', /未入质检域：/.test(read('regression/local/qa-change-gate.cjs')));
  pass('no draft auto id', !/draft-/.test(read('scripts/tenonrail-domain-scaffold.cjs')));
  pass('scan does not POST crash-log', !/crash-log\.php/.test(read('scripts/tenonrail-quality-scan.cjs')));
  pass('scan does not grow monolith', !/crash-log-accept\.cjs/.test(read('scripts/tenonrail-quality-scan.cjs').replace(/禁止写进 crash-log-accept\.cjs/, '')));

  const root = repoRoot();
  const miss = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-quality-scan.cjs'), '--domain=not-a-domain-id'], { encoding: 'utf8', cwd: root });
  pass('unknown domain copy', /没有这个质检域/.test(String(miss.stdout || '')) && miss.status !== 0);
  const scaf = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-domain-scaffold.cjs')], { encoding: 'utf8', cwd: root });
  pass('scaffold missing args copy', /域脚手架缺少 id 或 paths/.test(String(scaf.stdout || '')) && scaf.status !== 0);

  pass('say script exists', exists('scripts/tenonrail-qa-say.cjs'));
  const sayEmpty = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-qa-say.cjs'), '--print-only', '--text='], { encoding: 'utf8', cwd: root });
  pass('say empty copy', /口令是空的/.test(String(sayEmpty.stdout || '')) && sayEmpty.status !== 0);
  const sayMiss = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-qa-say.cjs'), '--print-only', '--text', '对火星质检'], { encoding: 'utf8', cwd: root });
  pass('say miss copy', /口令对不上质检域/.test(String(sayMiss.stdout || '')) && sayMiss.status !== 0);
  const sayHome = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-qa-say.cjs'), '--print-only', '--text', '对个人主页质检'], { encoding: 'utf8', cwd: root });
  pass('say personal-home', /--domain=personal-home/.test(String(sayHome.stdout || '')) && sayHome.status === 0);
  const sayAll = spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-qa-say.cjs'), '--print-only', '--text', '发版前全量质检'], { encoding: 'utf8', cwd: root });
  pass('say all strict', /--all --strict/.test(String(sayAll.stdout || '')) && sayAll.status === 0);

  const mapObj = JSON.parse(read('regression/domains/path-map.json') || '{}');
  const allHaveSuite = (mapObj.domains || []).every(function (d) {
    return require('../../scripts/lib/tenonrail-qa-path-map.cjs').domainHasSuite(d);
  });
  pass('every path-map domain has a suite lock', allHaveSuite);

  const missProp = [];
  const missCon = [];
  const thinCon = [];
  (mapObj.domains || []).forEach(function (d) {
    const id = d && d.id ? String(d.id) : '';
    if (!id) return;
    if (!exists('regression/domains/' + id + '/prophecy.md')) missProp.push(id);
    const conRel = 'regression/domains/' + id + '/contracts.json';
    if (!exists(conRel)) {
      missCon.push(id);
      return;
    }
    try {
      const obj = JSON.parse(read(conRel) || '{}');
      if (!obj.empty || Object.keys(obj.empty).length < 3) thinCon.push(id);
    } catch (eCon) {
      thinCon.push(id);
    }
  });
  pass('every path-map domain has prophecy.md', missProp.length === 0);
  pass('every path-map domain has contracts.json', missCon.length === 0);
  pass('every domain contracts empty >= 3', thinCon.length === 0);
  if (missProp.length) lines.push('[FAIL] missing prophecy: ' + missProp.join(','));
  if (missCon.length) lines.push('[FAIL] missing contracts: ' + missCon.join(','));
  if (thinCon.length) lines.push('[FAIL] thin contracts: ' + thinCon.join(','));
  pass('fill shelves script exists', exists('scripts/tenonrail-fill-domain-shelves.cjs'));
  pass(
    'passport is not fill',
    /护照不算填满/.test(read('docs/历史方案/鲁班锁-二十八域填满实施方案.md'))
      && /本域还没有结算探针/.test(read('regression/domains/user-works/contracts.json'))
  );

  const extractPlan = read('docs/历史方案/鲁班锁-上帝类按域整理实施方案.md');
  pass(
    'god extract plan exists',
    extractPlan.indexOf('对照标准：docs/鲁班锁-实施方案标准规范.md') >= 0
      && /不把发现塞进 homeShell/.test(extractPlan)
      && /先做上架体检/.test(extractPlan)
  );
  pass('ship-spec-lock exists', exists('regression/local/ship-spec-lock.cjs'));
  pass('run.cjs loads ship-spec-lock', /local\/ship-spec-lock\.cjs/.test(read('regression/run.cjs')));
  pass('gitignore AccessKey.csv', /AccessKey\.csv/.test(read('.gitignore')));
  pass('settle mutex hostHidden', /hostHidden with painted is not iron/.test(read('scripts/tenonrail-debug-settle.cjs')));
  pass(
    'homeShell is not discover ranks host',
    !/function loadDiscoverRanks/.test(require('../lib/home-shell-src.cjs').bundle())
  );
  pass(
    'content-app no longer hosts function loadDiscoverRanks after knife A',
    !/function loadDiscoverRanks/.test(read('content/js/content-app.js'))
      && /function loadDiscoverRanks/.test(read('content/js/discoverRank.js'))
  );
  pass(
    'content-app no longer hosts function runSearch after knife B',
    !/function runSearch/.test(read('content/js/content-app.js'))
      && /function runSearch/.test(read('content/js/searchPage.js'))
  );
  pass(
    'content-app playRandom is thin after knife C',
    /SdyRandomPage\.play/.test(read('content/js/tenonrailContentPlay.js'))
      && /function play\(ctx\)/.test(read('content/js/tenonrailRandomStart.js'))
      && /还没有可播的随机作品/.test(read('content/js/tenonrailRandomOpen.js'))
      && !/n=100&exclude=/.test(read('content/js/content-app.js'))
      && !exists('content/js/tenonrailRandomPlay.js')
  );
  pass(
    'fullPlayerView study extras peeled after E+',
    !/function initStudyExtras/.test(require('../lib/full-player-src.cjs').bundle())
      && /SdyFullPlayerStudyExtras\.attach/.test(require('../lib/full-player-src.cjs').bundle())
      && /function attach/.test(read('content/player-shell/fullPlayerStudyExtras.js'))
      && /'study\.extras'/.test(read('content/player-shell/fullPlayerStudyExtras.js'))
  );
  pass(
    'nativeApp apk gate peeled after E+',
    /SdyApkGate\.attach/.test(read('content/js/native/native-apk.js'))
      && /apkGate\.waiting = Promise\.all/.test(read('content/js/tenonrailApkGate.js'))
      && !/apkGate\.waiting = Promise\.all/.test(read('content/js/tenonrailNativeApp.js'))
      && /attachApkGate\(\)/.test(read('content/js/tenonrailNativeApp.js'))
  );
  pass(
    'divineModeManager orient styles peeled after E+',
    /SdyDivineOrientProto/.test(read('content/js/divineModeEarlyInit/mixins/orientation.js'))
      && /computeIsLandscape/.test(read('content/js/divineModeEarlyInit/divineModeOrient.js'))
      && !/computeIsLandscape/.test(read('content/js/divineModeEarlyInit/divineModeManager.js'))
      && /divineModeOrient\.js/.test(read('content/js/divineModeEarlyInit.js'))
  );
  pass(
    'homeShell video feed peeled after E+',
    /SdyHomeVideo\.attach/.test(require('../lib/home-shell-src.cjs').bundle())
      && /get-videos\.php/.test(read('content/js/tenonrailHomeVideo.js'))
      && /视频加载失败/.test(read('content/js/tenonrailHomeVideo.js'))
      && !/get-videos\.php/.test(require('../lib/home-shell-src.cjs').bundle())
  );
  pass(
    'content-app discover work list peeled after F',
    /SdyDiscoverWorkList\.attach/.test(read('content/js/content-app.js'))
      && /function loadList/.test(read('content/js/tenonrailDiscoverWorkList.js'))
      && /暂无作品/.test(read('content/js/tenonrailDiscoverWorkList.js'))
      && /加载失败：/.test(read('content/js/tenonrailDiscoverWorkList.js'))
      && /recorded=1/.test(read('content/js/tenonrailDiscoverWorkList.js'))
      && !/function loadList/.test(read('content/js/content-app.js'))
      && !/暂无作品/.test(read('content/js/content-app.js'))
  );
  pass(
    'content-app profile view peeled after G',
    /SdyProfileView\.attach/.test(read('content/js/content-app.js'))
      && /function applyProfileView/.test(read('content/js/tenonrailProfileView.js'))
      && /function refreshProfile/.test(read('content/js/tenonrailProfileView.js'))
      && /listingFreePromo/.test(read('content/js/tenonrailProfileView.js'))
      && /游客/.test(read('content/js/tenonrailProfileView.js'))
      && !/function applyProfileView/.test(read('content/js/content-app.js'))
      && /tenonrailProfileView\.js/.test(read('content/version-lists/js-12-app-tail.php'))
  );
  pass(
    'content-app playWork peeled after H',
    /SdyPlayWork\.attach/.test(read('content/js/content-app.js'))
      && /fillTrackLyrics\(w, index\);/.test(read('content/js/tenonrailPlayWork.js'))
      && /SdyPlayWorkSettle\.settlePlayWorkAccept/.test(read('content/js/tenonrailPlayWork.js'))
      && /player-start\.work/.test(read('content/js/tenonrailPlayWorkSettle.js'))
      && await checkWorkSelection(read('content/js/tenonrailPlayWork.js'))
      && !/fillTrackLyrics\(w, index\)/.test(read('content/js/content-app.js'))
      && /tenonrailPlayWorkSettle\.js/.test(read('content/version-lists/js-12-app-tail.php'))
      && /tenonrailPlayWork\.js/.test(read('content/version-lists/js-12-app-tail.php'))
  );
  pass(
    'content-app catalog open peeled after I',
    /SdyDiscoverCatalogOpen\.attach/.test(read('content/js/content-app.js'))
      && /function openAuthorList/.test(read('content/js/tenonrailDiscoverCatalogOpen.js'))
      && /function openCategoryList/.test(read('content/js/tenonrailDiscoverCatalogOpen.js'))
      && /kind=author&id=/.test(read('content/js/tenonrailDiscoverCatalogOpen.js'))
      && /function isPlaceholderAva/.test(read('content/js/tenonrailDiscoverCatalogOpen.js'))
      && !/kind=author&id=/.test(read('content/js/content-app.js'))
      && !/function isPlaceholderAva/.test(read('content/js/content-app.js'))
      && /tenonrailDiscoverCatalogOpen\.js/.test(read('content/version-lists/js-12-app-tail.php'))
  );
  pass(
    'content-app favorite peeled after J',
    /SdyWorkFavBtn\.attach/.test(read('content/js/content-app.js'))
      && /function toggleCurrentFavorite/.test(read('content/js/tenonrailWorkFavBtn.js'))
      && /queueFav/.test(read('content/js/tenonrailWorkFavBtn.js'))
      && /nativeFavorite/.test(read('content/js/tenonrailWorkFavBtn.js'))
      && /已收藏/.test(read('content/js/tenonrailWorkFavBtn.js'))
      && !/queueFav/.test(read('content/js/content-app.js'))
      && /tenonrailWorkFavBtn\.js/.test(read('content/version-lists/js-12-app-tail.php'))
  );
  pass(
    'content-app vip pay peeled after E+',
    /SdyVipPay\.attach/.test(read('content/js/content-app.js'))
      && /function openVipPurchase/.test(read('content/js/tenonrailVipPay.js'))
      && /SdyVipIntro\.mount/.test(read('content/js/tenonrailVipPay.js'))
      && /请先登录后再购买会员/.test(read('content/js/tenonrailVipPay.js'))
      && !/SdyVipIntro\.mount/.test(read('content/js/content-app.js'))
  );
  pass(
    'profileCenter user stats peeled after E+',
    /SdyProfileUserStats\.attach/.test(read('content/js/profileCenterModule.js'))
      && /function loadWorkStatistics/.test(read('content/js/profileUserStats.js'))
      && /STATS_CACHE_KEY/.test(read('content/js/profileUserStats.js'))
      && /accept\('user-rank\.open'/.test(read('content/js/profileUserStats.js'))
      && !/STATS_CACHE_KEY/.test(read('content/js/profileCenterModule.js'))
  );

  pass('PHPGATE 质量闸的 PHP 取数改走共用解析件', /phpRuntime\.lint\(/.test(scanSrc) && !/spawnSync\('php'/.test(scanSrc));
  pass('PHPGATE 语法闸套件的锁成对（同一条判据不许只写一边）', /tenonrail-php-runtime/.test(read('regression/local/syntax-changed.cjs')));
  pass('PHPGATE 缺运行时在 strict 下 exit 2（不再静默算过）', /process\.exit\(2\)/.test(scanSrc)
    && /no-php/.test(scanSrc) && /TENONRAIL_SHIP_STRICT/.test(scanSrc));
  pass('PHPGATE 质量闸报告行取真扫数', /reportLine\(phpCtx\.php, phpTally\.scanned, phpTally\.red\)/.test(scanSrc)
    && /tally\.missing \+= 1/.test(scanSrc));

  const intakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-quality-intake-'));
  try {
    const qualityRel = 'regression/domains/quality-scan/quality-baseline.json';
    const qualityFile = path.join(intakeRoot, qualityRel);
    fs.mkdirSync(path.dirname(qualityFile), { recursive: true });
    const before = '{"version":1,"files":{"old.js":{"lines":10,"maxFn":2}}}\n';
    fs.writeFileSync(qualityFile, before, 'utf8');
    const shared = require('../../scripts/tenonrail-island-onboard.cjs');
    function git(args) {
      const result = shared.gitAt(intakeRoot, args);
      if (result.status !== 0) throw new Error(result.stderr || result.stdout);
      return result.stdout.trim();
    }
    git(['init', '-q']);
    git(['config', 'user.name', 'quality fixture']);
    git(['config', 'user.email', 'quality@example.invalid']);
    git(['add', '--', qualityRel]);
    git(['commit', '-qm', 'fixture initial baseline']);
    const initial = git(['rev-parse', 'HEAD']);
    const writeBaseline = require('../../scripts/tenonrail-quality-scan.cjs').writeBaselineReceipt;
    const baseline = { version: 1, files: { 'new.js': { lines: 12, maxFn: 3 } } };
    for (const exit of [0, 3]) {
      let rejected = false;
      try {
        writeBaseline(intakeRoot, baseline, { runIntake: () => ({ status: exit }) });
      } catch (error) {
        rejected = /入库机未收口/.test(error.message) && /已恢复原基线，可重试/.test(error.message);
      }
      pass('uncommitted baseline is restored after intake exit ' + exit, rejected
        && fs.readFileSync(qualityFile, 'utf8') === before && git(['rev-parse', 'HEAD']) === initial);
    }
    let intakeCall;
    const receipt = writeBaseline(intakeRoot, baseline, { runIntake(bin, args, opts) {
      intakeCall = { bin, args, opts };
      git(['commit', '--only', '-qm', 'fixture baseline produced', '--', qualityRel]);
      return { status: 0 };
    } });
    pass('quality output names its only file and supplies a title to explicit intake', !!receipt && !!intakeCall
      && intakeCall.bin === process.execPath && intakeCall.opts.cwd === intakeRoot
      && intakeCall.args[0] === 'scripts/tenonrail-seal-commit.cjs' && intakeCall.args.includes('--intent=explicit')
      && intakeCall.args.includes('--apply') && intakeCall.args.some(arg => /^--message=.+/.test(arg))
      && JSON.stringify(intakeCall.args.filter(arg => arg.startsWith('--file='))) === JSON.stringify(['--file=' + qualityRel])
      && JSON.stringify(JSON.parse(git(['show', 'HEAD:' + qualityRel]))) === JSON.stringify(baseline));
    const landed = git(['rev-parse', 'HEAD']);
    writeBaseline(intakeRoot, baseline, { runIntake() { throw new Error('duplicate intake'); } });
    pass('committed baseline repeat is idempotent', git(['rev-parse', 'HEAD']) === landed);
    fs.writeFileSync(qualityFile, before, 'utf8');
    let kept = false;
    try { writeBaseline(intakeRoot, baseline); }
    catch (error) { kept = /保留现场/.test(error.message); }
    pass('another writer keeps their baseline bytes and commit', kept && git(['rev-parse', 'HEAD']) === landed
      && fs.readFileSync(qualityFile, 'utf8') === before);
    const srcDir = path.join(intakeRoot, 'content/js/quality-fixture');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'bad.js'), 'function broken( {\n');
    const map = JSON.parse(read('regression/domains/path-map.json'));
    const domain = map.domains.find(row => row.id === 'home');
    domain.paths = ['content/js/quality-fixture/', 'regression/local/home-tingdan-rec.cjs'];
    map.domains = [domain];
    fs.writeFileSync(path.join(intakeRoot, 'regression/domains/path-map.json'), JSON.stringify(map));
    fs.writeFileSync(path.join(intakeRoot, 'regression/domains/quality-scan/scan-rules.json'), rulesTxt);
    fs.writeFileSync(qualityFile, git(['show', 'HEAD:' + qualityRel]) + '\n');
    for (const flag of ['--write-baseline', '--write-baseline-if-better']) {
      const cli = require.resolve('../../scripts/tenonrail-quality-scan.cjs');
      const run = spawnSync(process.execPath, ['-e', 'require(process.argv[1]).main(process.argv[2],process.argv.slice(3))',
        cli, intakeRoot, flag, '--all', '--strict'], { cwd: intakeRoot, encoding: 'utf8' });
      pass('invalid source prevents baseline intake ' + flag, run.status === 1 &&
        run.stdout.includes('[FAIL] 语法 content/js/quality-fixture/bad.js') && !run.stderr.includes('入库机未收口')
        && git(['rev-parse', 'HEAD']) === landed && git(['diff', 'HEAD', '--', qualityRel]) === '');
    }
  } catch (error) {
    pass('quality output intake behavior fixture', false);
    lines.push('[FAIL] quality output intake fixture detail: ' + error.message);
  } finally {
    fs.rmSync(intakeRoot, { recursive: true, force: true });
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/quality-scan', run, baselineScanEvidence };
