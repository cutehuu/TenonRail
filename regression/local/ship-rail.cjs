#!/usr/bin/env node
'use strict';
/**
 * 发版三轨判据（2026-11-24 主人令：账本/废稿/与产品无关的不该挡发版）——
 * 交付物是 `regression/manifests/ship-rail.json`（派生件）+ `scripts/tenonrail-ship-rail.cjs`（生成/判红）。
 *
 * 钉住四件事：
 *  ① 派生件新鲜、覆盖全部套件、计数自洽；
 *  ② 卫生轨里**不许**有读产品件的套件（否则会漏真红）；
 *  ③ forceShip 每条都能解析到套件（死指针＝红），且关键件确实落在 ship 轨；
 *  ④ 老化在场：老过 agingHours 的软轨红必须升回 ship（垃圾桶上限）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name + (detail ? '　' + detail : '')); }
  }
  const lib = require(path.join(ROOT, 'scripts/tenonrail-ship-rail.cjs'));
  const libSrc0 = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-ship-rail.cjs'), 'utf8');
  const labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/suite-labels.json'), 'utf8'));
  const manifestPath = path.join(ROOT, lib.OUT_REL);
  pass('派生件在盘', fs.existsSync(manifestPath));
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null;
  pass('派生件可解析且带 rail/agingHours', !!(manifest && manifest.rail && Number(manifest.agingHours) > 0));

  // 机器根看不到 content。只改变所选产品，原本只读机器的套件应按真实产品字面读取升轨。
  {
    const file=path.join(ROOT,'scripts','tenonrail-ship-rail.cjs');
    const mod=require('node:module'), local=mod.createRequire(file), vm=require('node:vm');
    const suite=path.join(ROOT,'regression','local','split-probe.cjs');
    const product=path.join(ROOT,'.fixture-selected-product');
    const dirs=['content/site/one.js','content/site/two.js','content/site/three.js'];
    const manifestPath=path.join(ROOT,'regression','suite-labels.json');
    const vfs={...fs,existsSync:p=>p===suite || dirs.some(d=>p===path.join(product,d)),
      readFileSync:p=>{
        if(p===suite) return dirs.map(d=>JSON.stringify(d)).join('\n');
        if(p===manifestPath) return JSON.stringify({'local/split-probe':{reads:['scripts/a.cjs']}});
        throw Error('读取了非预期文件');
      }};
    const probe=selected=>{
      const instance={exports:{}};
      vm.runInThisContext(mod.wrap(libSrc0.replace(/^#!.*$/m,'')),{filename:file})(instance.exports,
        k=>k==='fs'?vfs:k==='./lib/tenonrail-paths.cjs'?{projectHome:()=>selected}:local(k),instance,file,path.dirname(file));
      return instance.exports.derive({})['local/split-probe'];
    };
    let blocked=false;
    try {probe(null);} catch(error){blocked=/缺已接管产品根/.test(error.message);}
    pass('拆仓不依赖机器根的目录联接，查无产品归属不能误降轨',probe(product)==='ship'
      && probe(path.join(ROOT,'.another-product'))==='machine' && blocked);
  }

  const rail = (manifest && manifest.rail) || {};
  const keys = Object.keys(labels);
  const railKeys = Object.keys(rail);
  pass('覆盖全部套件（' + railKeys.length + '/' + keys.length + '）', keys.every(function (k) { return !!rail[k]; }) && railKeys.every(function (k) { return !!labels[k]; }));
  const c = { ship: 0, machine: 0, hygiene: 0 };
  railKeys.forEach(function (k) { c[rail[k]] = (c[rail[k]] || 0) + 1; });
  pass('三轨计数自洽（ship ' + c.ship + ' / machine ' + c.machine + ' / hygiene ' + c.hygiene + '）',
    c.ship + c.machine + c.hygiene === railKeys.length);

  /* 2026-11-25 §2c 第三步（准备态）：读数字段开关与旁听证据口径必须先就位，
     默认仍读旧字段——对比表核完前不许翻默认值，所以这里只钉「两种口径都能 derive」。 */
  pass('§2c：rail 读数字段可切（默认 reads2、TENONRAIL_RAIL_READS=reads 回退；只切字段不关三轨）',
    /TENONRAIL_RAIL_READS/.test(libSrc0) && /'reads2'\) === 'reads' \? 'reads' : 'reads2'/.test(libSrc0)
    && !/TENONRAIL_SHIP_RAIL_OFF|TENONRAIL_RAIL_OFF/.test(libSrc0));
  pass('§2c：新口径下 productProbes／generated 命中产品 ⇒ ship（旁听证据入轨）',
    /probeShip/.test(libSrc0) && /else if \(probeShip\) r = 'ship'/.test(libSrc0));

  /* ② 卫生轨不许混进读产品件的套件 */
  const PRODUCT_RE = /^(content|api|includes|mobile|pay|download|share|legal)\//;
  const hy = railKeys.filter(function (k) { return rail[k] === 'hygiene'; });
  const badHy = hy.filter(function (n) {
    const reads = (labels[n] || {}).reads || [];
    return reads.some(function (x) { return PRODUCT_RE.test(x); });
  });
  pass('卫生轨无读产品件的套件（' + hy.length + ' 条）', badHy.length === 0, badHy.join(','));
  pass('卫生轨有上限（≤40，防垃圾桶）', hy.length <= 40, '现 ' + hy.length);

  /* ③ forceShip 死指针 + 关键件必须 ship（条目既允许字符串也允许 {suite,why}） */
  const force = (manifest && manifest.forceShip) || [];
  const forceName = function (x) { return String((x && x.suite) || x || '').trim(); };
  const unresolved = force.filter(function (x) {
    const fn = forceName(x);
    if (!fn) return true;
    if (labels[fn]) return false;
    return !keys.some(function (k) { return k.length > fn.length && k.slice(-(fn.length + 1)) === '/' + fn; });
  }).map(forceName);
  pass('forceShip 每条都能解析（无死指针）', unresolved.length === 0, unresolved.join(','));
  /* 2026-11-25 残余③：人点名单也必须有理由（why ≥8 字），否则「关键件」三个字就成了万能豁免。 */
  const noWhy = force.filter(function (x) {
    const w = String((x && x.why) || '').trim();
    return w.length < 8;
  });
  pass('forceShip 每条都写了 why（≥8 字，不许无理由升 ship）', noWhy.length === 0,
    noWhy.map(function (x) { return x && x.suite; }).slice(0, 4).join(','));
  /* 2026-11-25 残余①②：读集可疑的套件（源码有产品字面量、reads 里没有）必须全在 ship 轨。 */
  const sus = lib.suspects();
  const susNotShip = sus.filter(function (s) { return rail[s.suite] !== 'ship'; });
  pass('读集可疑的套件全部按 ship 处理（' + sus.length + ' 个）', susNotShip.length === 0,
    susNotShip.map(function (s) { return s.suite; }).slice(0, 4).join(','));
  const critical = ['release-scope-rule', 'ship-ready', 'ship-machine', 'preflight-blockers',
    'quality-scan', 'deploy-hotfiles', 'seal-machine-plan', 'release-red-open', 'ci-subset'];
  const notShip = critical.filter(function (nm) {
    const hit = keys.filter(function (k) { return k === nm || k.slice(-(nm.length + 1)) === '/' + nm; });
    return !hit.length || hit.some(function (k) { return rail[k] !== 'ship'; });
  });
  pass('关键件都在 ship 轨（' + critical.length + ' 个）', notShip.length === 0, notShip.join(','));

  /* ④ 老化在场：软轨红老过 agingHours 必须升回 ship */
  const TEST_NAME = 'local/__ship_rail_aging_test__';
  const fixture = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-rail-debt-'));
  const debtPath = path.join(fixture, 'isolated.json');
  try {
    const memo = { items: { [TEST_NAME]: { firstSeen: new Date(Date.now() - 2 * 3600 * 1000).toISOString(), count: 1 } } };
    fs.writeFileSync(debtPath, JSON.stringify(memo));
    const fake = { agingHours: 1, rail: { [TEST_NAME]: 'hygiene' } };
    const v = lib.judge([TEST_NAME], fake, { debtFile: debtPath });
    pass('真实判函数从隔离债账读出超期并升轨', v.ship.includes(TEST_NAME) && !v.soft.includes(TEST_NAME));
    const current = fs.readFileSync(debtPath, 'utf8');
    lib.judge(['release-scope-rule'], { rail: { 'release-scope-rule': 'ship' } }, { debtFile: debtPath });
    pass('只有 ship 红条时不复写卫生债账', fs.readFileSync(debtPath, 'utf8') === current);
    const corrupted = '{ broken';
    fs.writeFileSync(debtPath, corrupted);
    let rejected = false;
    try { lib.judge([TEST_NAME], fake, { debtFile: debtPath }); } catch (_error) { rejected = true; }
    pass('损坏的债账保留原字节并暴露错误', rejected && fs.readFileSync(debtPath, 'utf8') === corrupted);
  } finally { fs.rmSync(fixture, { recursive: true, force: true }); }

  /* 派生件新鲜（生成器自己的 --check） */
  const chk = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-ship-rail.cjs'), '--check'], { cwd: ROOT, encoding: 'utf8' });
  pass('派生件新鲜（--check 绿）', chk.status === 0, String(chk.stderr || '').trim().slice(0, 120));

  /* 真禁形（两条）：三轨不许被关掉、不许把老化关成 0。 */
  const libSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-ship-rail.cjs'), 'utf8');
  const manifestSrc = fs.readFileSync(manifestPath, 'utf8');
  pass('真禁：不许用环境变量关掉三轨（无 TENONRAIL_SHIP_RAIL_OFF 之类的旁路）', !/TENONRAIL_SHIP_RAIL_OFF|TENONRAIL_RAIL_OFF/.test(libSrc));
  pass('真禁：不许把老化关成 0 小时（垃圾桶上限必须在）',
    !/agingHours\s*[:=]\s*0\b/.test(manifestSrc) && Number(manifest.agingHours) > 0);
  pass('真禁：软轨不许出现读产品件的套件名（名单里不许夹 content/api 路径）',
    !/"(hygiene|machine)"\s*:\s*\[[^\]]*"(content|api|includes|mobile)\//.test(manifestSrc));

  /* ⑤ 卫生债两条硬约束（自查补漏）：
     a. 超期必须能被独立判出来（不靠它再次复发才老化）；
     b. 每条债必须挂防红类（软轨红不许绕过「红必配防红」）。 */
  pass('老化是硬判据（staleDebt 可独立判超期，不依赖复发）', typeof lib.staleDebt === 'function');
  pass('软轨红必须挂防红类（unclassifiedDebt 在场）', typeof lib.unclassifiedDebt === 'function');
  /* 2026-11-26 D1/D2：发版门只判 **ship 轨**债。machine/hygiene 轨的红归日常 clean 治理
     （它们本来就在 clean 里跑、红了记债、绿了自清），不该挡 ship 发版——
     否则每趟 clean 新记的 machine 债让 ship-rail 永红，绿账派生永远卡死。
     这是执行面分离，不是放宽治理：全量债仍由 unclassifiedDebt() 在 single-writer/deploy-log 里管。 */
  const shipDebts = (function () {
    /* 2026-11-28 与 lib.readDebt 同根：债账 gitignored，worktree 里没有；
       旧写法 path.join(ROOT, DEBT_REL) 读 worktree ⇒ shipDebts 与 unclassifiedDebt 取数面分叉假红。 */
    const d = JSON.parse(fs.readFileSync(lib.DEBT_FILE, 'utf8'));
    const railMap = manifest && manifest.rail || {};
    return Object.keys(d.items || {}).filter(function (n) {
      const key = Object.keys(railMap).find(function (k) { return k === n || k.slice(-(n.length + 1)) === '/' + n; });
      return (key ? railMap[key] : 'ship') === 'ship';  /* 不在表里的按保守 ship 算 */
    });
  })();
  pass('当前卫生债无超期、无未挂类（ship 轨）', (function () {
    const mg = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return lib.staleDebt(mg).filter(function (n) { return shipDebts.indexOf(n) >= 0; }).length === 0
      && lib.unclassifiedDebt().filter(function (n) { return shipDebts.indexOf(n) >= 0; }).length === 0;
  })(), 'ship 债：' + shipDebts.join(','));

  /* ⑥ 三账同源校验已挪到 ci-clean-smoke 判据（写账的归写账的核）：
     2026-11-27 自锁根因——ship-rail 在发版时序读账撞写账瞬态、红又使派生不发生。
     本件只管卫生债与轨分类，不再核 clean 的三账划分。 */

  /* ⑦ 发版质检只跑 ship 轨（2026-11-25 主人令：机器件套件不占发版体检时间）。
     钉两处：orchestrator 传 `--only-rail=ship`；clean 支持该参数（过滤 + 报告记 railFilter）。 */
  pass('发版质检只跑 ship 轨（machine/hygiene 归日常 clean 与提交门）',
    /'--only-rail=ship'/.test(fs.readFileSync(path.join(ROOT, 'scripts/deploy-orchestrator.cjs'), 'utf8'))
    && /--only-rail=/.test(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-ci-clean-smoke.cjs'), 'utf8'))
    && /railFilter/.test(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-ci-clean-smoke.cjs'), 'utf8')));

  /* ⑧ 两线分开跑（2026-11-25 主人令）：每条线一本账、不可证两边都跑、机器线不污染产品账。 */
  const cleanSrc2 = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-ci-clean-smoke.cjs'), 'utf8');
  pass('两线分开跑：clean 支持 --line= 与 --lines，账名按线分',
    /--line=/.test(cleanSrc2) && /--lines/.test(cleanSrc2)
    && /ci-clean-smoke\.' \+ LINE \+ '\.json/.test(cleanSrc2));
  pass('两线分开跑：不可证（unknown）两条线都跑（保守，不许漏）',
    /ln === LINE \|\| ln === 'unknown'/.test(cleanSrc2));

  /* 2026-11-25（主人令：发版就是 ship 链，机器和产品分开算；否则就是过度审查）：
     把「链上每个整包判定口都必须过 ship 轨」钉死，防回潮。三处入口 + 一条判据优先级。 */
  (function () {
    const sn = fs.readFileSync(path.join(ROOT, 'scripts/ship-native-app.cjs'), 'utf8');
    const orc = fs.readFileSync(path.join(ROOT, 'scripts/deploy-orchestrator.cjs'), 'utf8');
    const pre = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-deploy-preflight.cjs'), 'utf8');
    const railSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-ship-rail.cjs'), 'utf8');
    pass('链口① apk_build 的回归走 ship 轨入口（与 qa_local 同源，不整跑 742）',
      /tenonrail-ci-clean-smoke\.cjs', '--tree=\.', '--only-rail=ship'/.test(sn)
      && !/'regression\/run\.cjs', 'local'\]/.test(sn));
    pass('链口② qa_local 只跑 ship 轨', /--only-rail=ship/.test(orc));
    pass('链口③ preflight 旧报告复核按 ship 轨判（软轨红 warn 不 blocked）',
      /const railJudge = function/.test(pre) && /softOnlyWarn/.test(pre)
      && /railLib\.judge\(names/.test(pre));
    pass('L2 禁 链口③ 判不动就默认放行（railJudge 异常必须返回 null 并落到 blocked）',
      /catch \(eRail\) \{ return null; \}/.test(pre) && /if \(!rv \|\| rv\.ship\.length\) return null;/.test(pre));
    /* 判据优先级：forceShip（决定发什么/怎么验）> line 申报 > 读集推导。顺序反了就是把
       「账务红」重新放回挡版位（今晚实测：申报 machine 的 unregistered-suite-gate 被读表规则抬回 ship）。 */
    const iExplicit = railSrc.indexOf('const explicit = ');
    const iVerify = railSrc.indexOf('if (!explicit && r === \'machine\' && reads.some');
    const iForce = railSrc.indexOf('if (force[n]) r = \'ship\';');
    pass('判据优先级：申报压过读表升级、forceShip 仍最高',
      iExplicit > 0 && iVerify > iExplicit && iForce > iVerify);
    /* 行为面：这两把现在真的分开了（前者账务、后者是决定发版范围的关键件）。 */
    const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'manifests', 'ship-rail.json'), 'utf8'));
    const v = require(path.join(ROOT, 'scripts/tenonrail-ship-rail.cjs')).classify(['unregistered-suite-gate', 'chain-red-record', 'release-scope-rule'], man);
    pass('行为：账务类两把在 machine 轨、范围判据 release-scope-rule 仍在 ship 轨（forceShip 压过申报）',
      v.machine.length === 2 && v.ship.indexOf('release-scope-rule') >= 0);
  })();

  return { name: 'local/ship-rail', ok: ok, lines: lines };
}

module.exports = { name: 'ship-rail', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
