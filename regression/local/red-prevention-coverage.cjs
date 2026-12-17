'use strict';
/**
 * 判据：每条发版红都必须有「防红类」（2026-11-24 主人问：「新红是我说了你才做的，还是修红器让你做的？没有机器自动拦截吗？」）
 *
 * 实情：qa_local 会**自动**发现红，但「修完必须顺带做防红」原来没人强制——
 * 上一轮 `上传面期待同名` 是我修完就交差，**主人问了才回头做防红**。这就是缺口。
 *
 * 本判据把缺口补成机器拦截：
 *   ① 读最近一次 clean 报告（`regression/manifests/ci-clean-smoke.json`）里的红断言；
 *   ② 每条红都必须能映射到 `red-prevention-classes.json` 的某个类（CLASS_MATCH 正则 + 类名/关键词）；
 *   ③ 映射到的类不许是 `unguarded`；`mitigated` 必须有非空 residual（记欠账），否则红；
 *   ④ 反向：册里每一条 eliminated / eliminated-structural 类，都必须能在 CLASS_MATCH 里找到正则。
 * 这样「修完没做防红」这件事会在提交/发版时被机器抓住，而不是等主人问。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

/* 2026-11-27：账本馆固定账取消 git 跟踪后，worktree 快照里可能没有 ship-hygiene.json。
   这里不许 fail-open 静默空转（债检查形同虚设），但也不能把它当产品红挡版——
   改为：账文件不在时读主树账（ACCOUNT_ROOT 口径），两处都没有才返回默认值并由调用方显式报缺口。 */
function readJson(rel, dflt) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch (e) {
    const mainRoot = process.env.TENONRAIL_CLEAN_GIT_ROOT;
    if (mainRoot) {
      try { return JSON.parse(fs.readFileSync(path.join(mainRoot, rel), 'utf8')); } catch (e2) { /* 主树也没有 */ }
    }
    return dflt;
  }
}
/** 卫生债账必须在盘（本仓或主树），否则显式红——不许静默空转。 */
function debtOrFail() {
  const rel = 'docs/plan-exec/发布记录/ship-hygiene.json';
  const here = path.join(ROOT, rel);
  const main = process.env.TENONRAIL_CLEAN_GIT_ROOT ? path.join(process.env.TENONRAIL_CLEAN_GIT_ROOT, rel) : '';
  if (!fs.existsSync(here) && !(main && fs.existsSync(main))) {
    return { missing: true, items: {} };
  }
  return { missing: false, items: (readJson(rel, { items: {} }) || {}).items || {} };
}

function suiteKey(value) {
  return String(value || '').replace(/^local\//, '').replace(/\.cjs$/, '');
}

function activeReportReds(reports, descendsFrom = (newer, older) => newer === older, format = (_name,line) => line) {
  const active = new Map();
  const greens = new Map();
  function provesLater(later, earlier) {
    if (!descendsFrom(later.head, earlier.head)) return false;
    return later.head !== earlier.head
      || Date.parse(later.startedAt || later.at) >= Date.parse(earlier.startedAt || earlier.at);
  }
  const valid = reports.filter(r => Number.isFinite(Date.parse(r?.at)));
  const retained = [];
  for (const report of valid) {
    if (report.executionProof !== 1 || !Array.isArray(report.fail)
        || !Array.isArray(report.incompleteChunks) || report.incompleteChunks.length) continue;
    const failed = new Set(report.fail.map(suiteKey));
    for (const [name, proof] of Object.entries(report.greenReceipts || {})) {
      if (failed.has(suiteKey(name)) || !proof?.head || !descendsFrom(report.head, proof.head)
          || !Number.isFinite(Date.parse(proof.startedAt)) || !(Date.parse(proof.startedAt) <= Date.parse(proof.at))
          || !(Date.parse(proof.at) <= Date.parse(report.at))) continue;
      retained.push({ ...proof, executionProof: 1, executed: [name], fail: [], incompleteChunks: [] });
    }
  }
  const ordered = valid.concat(retained).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const report of ordered) {
    if (!Array.isArray(report.fail)) continue;
    const failures = new Set(report.fail.map(suiteKey));
    const diagnosed = new Map((report.diagnose || []).map(row => [suiteKey(row.name), row]));
    if (report.executionProof === 1 && Array.isArray(report.incompleteChunks) && !report.incompleteChunks.length) {
      const selected = new Set((report.selection?.names || []).map(suiteKey));
      const executed = Array.isArray(report.executed) ? report.executed.map(suiteKey)
        : (report.ranList || []).map(suiteKey).filter(name => selected.has(name));
      for (const name of executed) {
        if (failures.has(name)) continue;
        const prior = active.get(name);
        if (prior && provesLater(report, prior.report)) active.delete(name);
        const green = greens.get(name);
        if (!green || provesLater(report, green)) greens.set(name, report);
      }
    }
    for (const name of failures) {
      const green = greens.get(name);
      if (green && provesLater(green, report)) continue;
      const prior = active.get(name);
      if (prior && provesLater(prior.report, report)) continue;
      const row = diagnosed.get(name);
      const failuresText = [...new Set([...(row?.initialFails || []), ...(row?.fails || [])]
        .map(line => String(line).trim()).filter(line => /^\[FAIL\]/.test(line)))];
      active.set(name, { report, lines: name === 'red-prevention-coverage'
        ? ['red-prevention-coverage selfdebt']
        : failuresText.length ? failuresText.map(line=>format(name,line)) : [name + ' 失败，原轮未记录断言'] });
    }
  }
  return [...active.values()].flatMap(observation => observation.lines);
}

function reportAncestry(main, project) {
  const { gitAt }=require('../../scripts/lib/tenonrail-project-git.cjs');
  const cache=new Map();
  const managed=project && fs.existsSync(project) && fs.realpathSync(project)!==fs.realpathSync(main) ? project : '';
  return (newer,older)=>{
    if (![newer,older].every(sha=>/^[0-9a-f]{7,64}$/.test(sha || ''))) return false;
    if (newer===older) return true;
    const key=newer+':'+older;
    if (!cache.has(key)) {
      const reaches=(cwd,a,b)=>gitAt(cwd,['merge-base','--is-ancestor',a,b]).status===0;
      // 拆仓前的两份报告须同时属于登记项目现有历史。两个仓之间不凭时间拼接。
      cache.set(key,reaches(main,older,newer) || !!(managed && reaches(managed,older,newer) && reaches(managed,newer,'HEAD')));
    }
    return cache.get(key);
  };
}

// Clean stores the suite in the parent record, while the live stream prefixes
// the assertion. Keep the original line intact for existing anchored classes.
function faultContext(name,line) {
  if (name==='version-lists-recursion' && /^\[FAIL\] 现网基线闸为绿（/.test(line))
    return line.replace(/^\[FAIL\] /,'[FAIL] [suite version-lists-recursion] ');
  if (name==='dep-graph' && /^\[FAIL\] (?:棘轮：五格读数不超基线（(?:sccNodes|maxScc)=|形① 申报＝实物 ⇒ 预授权放行)/.test(line))
    return line.replace(/^\[FAIL\] /,'[FAIL] [suite dep-graph] ');
  if (!/^\[FAIL\] (?:\[[^\]]+\] )?Cannot find module ['"]/.test(line)
      || /^\[FAIL\] \[suite /.test(line)) return line;
  return line.replace(/^\[FAIL\] /,'[FAIL] [suite '+name+'] ');
}
function redLines() {
  const main = process.env.TENONRAIL_CLEAN_GIT_ROOT || ROOT;
  const reports = ['ci-clean-smoke', 'ci-clean-smoke.machine', 'ci-clean-smoke.product', 'ci-clean-smoke.snapshot']
    .map(name => {
      const rel = 'regression/manifests/' + name + '.json';
      try { return JSON.parse(fs.readFileSync(path.join(main, rel), 'utf8')); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return readJson(rel, null);
      }
    });
  const project=require('../../scripts/lib/tenonrail-project-config.cjs').project()?.projectHome;
  const descendsFrom=reportAncestry(main,project);
  return activeReportReds(reports, descendsFrom, faultContext);
}

/* 2026-11-26 L2 取数口径（纯函数，可变异自证）：权威源是 fail 数组，
   diagnose 文本在发版快照账里不存在，不能拿文本读空去判"读空当通过"。 */
/* 2026-11-28 假红根修：原来无 fail 数组时 fallback 直接调 redLines() 读真 clean 账，
   于是自证夹具 `{}` 的结果随真账时态漂移（账里有 [FAIL] 文本就红、绿了就绿），
   和 11-24 那条「报告绿了下次必红」是同族。按 landed-escape reader 注入正路：
   纯函数只读入参，fallback 的诊断文本由调用方显式注入，不再暗中读真账。 */
function l2SawRedOf(rep, opts) {
  const lines = opts && Array.isArray(opts.redLines) ? opts.redLines : null;
  return !!(rep && (Array.isArray(rep.fail) ? rep.fail.length > 0 : (lines ? lines.length > 0 : redLines().length > 0)));
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  const rm = (function () { try { return require('../../scripts/tenonrail-red-repair-machine.cjs'); } catch (e) { return {}; } })();
  const MATCH = rm.CLASS_MATCH || {};
  const classes = readJson('regression/manifests/red-prevention-classes.json', { classes: {} }).classes || {};
  const reds = redLines();

  /* 2026-11-24 夜（主人令：不许「只修红不防红」漏在发版链上）：
     只在主树 clean 报告里找红，漏掉半边——发版链停下的红写的是 `ship-chain-reds.json`，
     从不进主树 clean 报告（当晚 sweep 宿主表红就是这么漏掉的：修了实例、没登记类）。
     这里把「最近一次发版链停下的红」也纳入映射：只要 run_ok===false，每条 chain 红同样必须
     映射到防红类（CLASS_MATCH）或一次性 knownReds。 */
  const chainReds = (function () {
    try {
      const j = readJson('regression/manifests/ship-chain-reds.json', null);
      if (!j || j.run_ok !== false) return [];
      /* 2026-11-24 夜（自查残余）：`run_ok=false` 会一直压到「有一次成功发版」为止；
         若中间被别的红长期挡住，几十小时前的旧红会一直要求映射。给个 TTL：超过 48h 的 chain 红
         不再压在覆盖率上（它该由修单/债账跟进），避免老红永久占用 knownReds。 */
      const TTL_MS = 48 * 3600 * 1000;
      const now = Date.now();
      return (j.reds || []).filter(function (r) {
        const at = Date.parse(String((r && r.at) || ''));
        return !Number.isFinite(at) || (now - at) <= TTL_MS;
      }).map(function (r) {
        return [r.gate || '', r.step || '', r.message || '', (r.causeSummary || []).join(' ')].join(' ').replace(/\s+/g, ' ').trim();
      }).filter(Boolean);
    } catch (e) { return []; }
  })();
  chainReds.forEach(function (r) { if (reds.indexOf(r) < 0) reds.push(r); });

  pass('① 能读到 red-prevention-classes 与 CLASS_MATCH', Object.keys(classes).length > 0 && Object.keys(MATCH).length > 0,
    '类 ' + Object.keys(classes).length + ' / 正则 ' + Object.keys(MATCH).length);

  /* 红 → 类（只按正则，不猜）；历史报告里的旧红可在册上 knownReds 一次性登记（须写 why）。 */
  const knownReds = (readJson('regression/manifests/red-prevention-classes.json', {}).knownReds || []);
  const isKnown = function (r) {
    return knownReds.some(function (k) { return k && String(k.text || '') && r.indexOf(String(k.text)) >= 0 && String(k.why || '').length >= 8; });
  };
  const unmapped = [];
  reds.forEach(function (r) {
    const hit = Object.keys(MATCH).filter(function (k) {
      const re = MATCH[k];
      try { return re instanceof RegExp && re.test(r); } catch (e) { return false; }
    });
    if (!hit.length) { if (!isKnown(r)) unmapped.push(r.slice(0, 60)); return; }
    if (isKnown(r)) return;
    const unguarded = hit.filter(function (k) {
      const c = classes[k];
      return c && String(c.level || '') === 'unguarded';
    });
    if (unguarded.length) unmapped.push(r.slice(0, 40) + '→unguarded:' + unguarded.join(','));
  });
  /* 2026-11-24 夜（自查补漏）：三轨里的 machine/hygiene 红**不进 chain 账、也不挡发版**，
     它们只落在 `ship-hygiene.json`。若不管，软轨红就成了「红必配防红」的逃生口。
     规则：每条卫生债必须挂一个在册防红类（`tenonrail-ship-rail --set-class=<套件>=<类>`）。 */
  const debtBook = debtOrFail();
  const debt = debtBook.items;
  /* 缺口优先排前：存量报告红有几十条时，detail 只取前 3 条——
     若把账缺失排在后面，人永远看不到「债检查根本没跑」这个最要紧的信号。 */
  if (debtBook.missing) unmapped.unshift('debt-book:ship-hygiene.json 不在盘（本仓与主树都没有 ⇒ 债检查不能静默空转）');
  Object.keys(debt).forEach(function (n) {
    const it = debt[n] || {};
    const cls = String(it.class || '').trim();
    if (!cls) { unmapped.push('debt:' + n + '（软轨红未挂防红类）'); return; }
    if (!classes[cls] && !isKnown('debt:' + n)) unmapped.push('debt:' + n + '（类未在册：' + cls + '）');
  });
  pass('② 报告里每条红都映射到某个防红类或已登记的 knownReds（都没 ⇒ 修完没做防红）',
    unmapped.length === 0, unmapped.slice(0, 3).join(' | '));

  const noResidual = Object.keys(classes).filter(function (k) {
    const c = classes[k];
    return String(c.level || '') === 'mitigated' && String(c.residual || '').trim().length < 10;
  });
  pass('③ mitigated 类必须写明残余原因（不许含糊过关）', noResidual.length === 0, noResidual.join(','));

  const loud = Object.keys(classes).filter(function (k) {
    return /^eliminated/.test(String(classes[k].level || '')) && !MATCH[k];
  });
  pass('④ 已消除的类必须有红文本正则（否则类无从匹配 ⇒ 等于没登记）', loud.length === 0, loud.join(','));

  const oldRed = { at: '2026-01-01T00:00:00Z', head: 'abcdef1', fail: ['retake'], diagnose: [
    { name: 'local/retake', fails: ['[FAIL] 旧轮证据', '[FAIL] 旧轮证据'] },
    { name: 'unrelated', fails: ['[FAIL] 不是本轮失败'] },
  ] };
  const dependency="[FAIL] [接管] Cannot find module './tenonrail-paths.cjs'";
  const missingIn=name=>activeReportReds([{...oldRed,fail:[name],diagnose:[{name,fails:[dependency]}]}],
    undefined,faultContext)[0];
  const startup=MATCH['startup-list-ownership'];
  const startupRed='[FAIL] 现网基线闸为绿（修法：node scripts/tenonrail-island-onboard.cjs --write；或把新件登记进某张 js 清单）';
  const currentRed='[FAIL] 现网基线闸为绿（unregisteredUsed 新文件未登记进任何清单：content/js/a.js）';
  pass('56120 原红和新指路都要有清单套件身份，未知问题不认领',
    startup?.test(faultContext('version-lists-recursion',startupRed))
    && startup.test(faultContext('version-lists-recursion',currentRed))
    && !startup.test(faultContext('other',startupRed)) && !startup.test(faultContext('other',currentRed))
    && !startup.test(faultContext('version-lists-recursion',currentRed.replace('unregisteredUsed','unknown'))));
  const cycle=MATCH['dependency-cycle-growth'], separate=MATCH['dependency-approval-isolation'];
  const loop='[FAIL] 棘轮：五格读数不超基线（sccNodes=226 vs 基线 224：超过基线＋带宽 1）';
  const cross='[FAIL] 形① 申报＝实物 ⇒ 预授权放行（这一格不再撞红）';
  const depLines=name=>activeReportReds([{...oldRed,fail:[name],diagnose:[{name,fails:[loop,cross]}]}],undefined,faultContext);
  const [one,two]=depLines('local/dep-graph');
  pass('58192 真实成环与单项申报样例分开，别的套件、其他读数及错名不能套用',
    cycle?.test(one) && !cycle.test(two) && separate?.test(two) && !separate.test(one)
      && !depLines('other').some(s=>cycle.test(s) || separate.test(s))
      && !cycle.test(one.replace('sccNodes','unmappedFiles')) && !cycle.test(one.replace('dep-graph','other')));
  const packageClass=MATCH['package-install-dependency-gap'];
  pass('同一缺模块断言须有相符的签名包套件名，保留其他红的原始文本',
    packageClass.test(missingIn('local/tenonrail-package')) && !packageClass.test(missingIn('other'))
    && faultContext('other','[FAIL] 旧轮证据')==='[FAIL] 旧轮证据'
    && !packageClass.test(faultContext('tenonrail-package','[FAIL] [suite other] '+dependency.slice(7))));
  const next = { at: '2026-01-02T00:00:00Z', head: oldRed.head, executionProof: 1, fail: [],
    ranList: ['local/retake'], selection: { names: ['retake'] }, incompleteChunks: [] };
  pass('报告归类只取实际失败的诊断，后续确跑同一套件才撤旧红',
    activeReportReds([oldRed]).join() === '[FAIL] 旧轮证据'
    && activeReportReds([oldRed, next]).length === 0
    && activeReportReds([oldRed, { ...next, ranList: [] }]).length === 1
    && activeReportReds([oldRed, { ...next, executionProof: 0 }]).length === 1
    && activeReportReds([oldRed, { ...next, selection: { names: [] } }]).length === 1
    && activeReportReds([{ ...next, startedAt: next.at, executed: ['retake'] },
      { ...oldRed, startedAt: oldRed.at, at: '2026-01-03T00:00:00Z' }]).length === 0);
  pass('缺诊断的真实失败必须仍待归类',
    activeReportReds([{ ...oldRed, diagnose: [] }]).length === 1);

  /* L2 两条真禁形 */
  const carried = { ...next, at: '2026-01-03T00:00:00Z', executed: [], selection: { names: [] },
    greenReceipts: { retake: { head: next.head, at: next.at, startedAt: next.at } } };
  pass('原始通过回执随复用保留，消费时仍认原来的提交与时间',
    activeReportReds([oldRed, carried]).length === 0
    && activeReportReds([oldRed, { ...carried, greenReceipts: { retake: {
      ...carried.greenReceipts.retake, head: 'fedcba2',
    } } }]).length === 1);
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  /* 2026-11-24 晚（实测自锁）：绿报告（fail=[]）本来就没有 [FAIL] 串，旧断言把「读不到红」
     一律判红 ⇒ 报告一绿，下一次 clean 必红（刚被这条卡过一轮发版）。改为先证读器能力：
     读器对合成熟红必须能取到；报告若自称有红（fail 非空），就必须真取出红来。 */
  /* 2026-11-26 取数面修正：L2 只问「红清单是否被读空当通过」，权威源是 fail 数组——
     diagnose 文本在发版快照账里不存在（fail 非空却读不到文本），若继续用 redLines 判
     就会自踩。② 的防红映射仍用 redLines（它核的是文本里的红断言，口径不变）。 */
  const l2SawRed = l2SawRedOf(readJson('regression/manifests/ci-clean-smoke.json', null));
  const readerProbe = (function () {
    const head = 'abcdef123';
    const first = { at: '2026-01-01T00:00:00Z', head, fail: ['sample'], diagnose: [
      { name: 'local/sample', fails: ['[FAIL] probe-red'], initialFails: ['[FAIL] probe-red'] },
    ] };
    const later = { at: '2026-01-01T00:01:00Z', head, executionProof: 1, fail: [],
      incompleteChunks: [], ranList: ['local/sample'], selection: { names: [] } };
    return activeReportReds([first, later]).join() === '[FAIL] probe-red'
      && activeReportReds([first, { ...later, executed: ['sample'], head: 'abcdef124' }]).length === 1
      && activeReportReds([first, { ...later, executed: ['sample'], incompleteChunks: ['timeout'] }]).length === 1
      && activeReportReds([first, { ...later, executed: ['sample'] }]).length === 0;
  })();
  const ancestryFixture = (function () {
    const outer=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'report-history-'));
    const main=path.join(outer,'machine'),project=path.join(outer,'registered');
    const git=(cwd,args)=>require('node:child_process').execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
    function add(cwd,name) {
      fs.writeFileSync(path.join(cwd,'entry'),name);
      git(cwd,['add','--','entry']);
      git(cwd,['-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm',name]);
      return git(cwd,['rev-parse','HEAD']);
    }
    try {
      for(const dir of [main,project]) {fs.mkdirSync(dir);git(dir,['init','-q']);}
      const separate=add(main,'separate'),prior=add(project,'prior red'),later=add(project,'same suite fixed');
      const ancestry=reportAncestry(main,project);
      return !reportAncestry(main,'')(later,prior) && ancestry(later,prior) && !ancestry(prior,later)
        && !ancestry(separate,prior) && !ancestry(later,separate);
    } finally {fs.rmSync(outer,{recursive:true,force:true});}
  })();
  pass('历史报告只承认同一登记仓可核对的前后提交，拒绝跨仓拼绿',ancestryFixture);
  const declaredFails = (function () {
    const rep = readJson('regression/manifests/ci-clean-smoke.json', null);
    return rep && Array.isArray(rep.fail) ? rep.fail.length : 0;
  })();
  pass('L2 不许把红清单读空当通过', readerProbe && (l2SawRed || declaredFails === 0));
  /* 2026-11-26 取数口径的变异自证：合成三种账，钉住 fail 数组为权威源、快照账不再自踩。 */
  pass('L2 取数口径变异自证（fail数组权威/快照无文本也认/绿账不假红）',
    l2SawRedOf({ fail: ['content-player-heart'], diagnose: [] }) === true
    && l2SawRedOf({ fail: [], diagnose: [] }) === false
    && l2SawRedOf({}, { redLines: [] }) === false
    && l2SawRedOf({}, { redLines: ['[FAIL] injected'] }) === true);
  /* 2026-11-24 夜（主人令）：发版链停下的红也必须进映射——否则「修了实例、没登记类」又会漏
     （当晚 sweep 宿主表红就是这么漏的：它只进 snapshot/chain 账，从不进主树 clean 报告）。
     这条钉住两处来源都在，删掉任何一处就红。 */
  pass('L2 发版链红（ship-chain-reds.json）必须进映射（只读 clean 报告＝漏半边）',
    /ship-chain-reds\.json/.test(selfSrc) && /run_ok\s*!==\s*false/.test(selfSrc));
  pass('L2 不许有跳过映射的开关', !/^\s*SKIP-RED-MAP/m.test(selfSrc));
  pass('L2 不许用 knownReds 吞掉新红（只认写了 why 的）',
    knownReds.every(function (k) { return k && String(k.why || '').trim().length >= 8; }));

  pass('L2 不许有跳过 knownReds 校验的开关', !/^\s*SKIP-KNOWN-REDS/m.test(selfSrc));

  return { name: 'local/red-prevention-coverage', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/red-prevention-coverage', run: suite, activeReportReds, redLines: redLines, l2SawRedOf: l2SawRedOf };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
