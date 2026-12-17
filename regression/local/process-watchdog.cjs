'use strict';
/* 磨刀三件·流程看门狗：三表对账/陈旧锁/交接摘要——判据必须对坏输入报红，不许空转 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { repoRoot } = require('../lib/repo-root.cjs');
const T = require('../../scripts/tenonrail-process-watchdog.cjs');
const W = require('../../scripts/tenonrail-workflow-audit.cjs');

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const root = repoRoot();
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  const checkerSrc = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-process-watchdog.cjs'), 'utf8');
  const reg = fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8');
  const md = fs.readFileSync(path.join(root, 'docs', '参考', '鲁班锁-架构成熟度评估与后续排期-2026-10-27.md'), 'utf8');

  const tables = T.parseThreeTables(md);
  pass('S1 三表都能解析（尺子/优秀/完美）', tables.length === 3 && tables.every(function (t) { return !t.missing && t.rows.length >= 5; }));
  lines.push('[INFO] 表行数：' + tables.map(function (t) { return t.id + '=' + t.rows.length; }).join(' '));

  const real = T.checkTables(tables);
  pass('S2 真实排期表自洽（每行百分比＝k/n、均值＝逐行平均）', real.errors.length === 0);
  real.errors.forEach(function (e) { lines.push('[INFO] ' + e); });

  pass('S3 本套件已注册进 run.cjs', reg.indexOf("require('./local/process-watchdog.cjs')") >= 0);

  /* 锁判死：>60 分钟且交接未更新才 stale；交接更新过＝orphan；未超时＝alive */
  const MIN = 60 * 1000;
  pass('S4 无锁判 none', T.judgeLock(null, 0, Date.now()).status === 'none');
  pass('S5 锁龄 5 分钟判 alive', T.judgeLock(Date.now() - 5 * MIN, Date.now(), Date.now()).status === 'alive');
  pass('S8 锁龄 50 分钟判 alive（60 分钟上限）', T.judgeLock(Date.now() - 50 * MIN, Date.now() - 60 * MIN, Date.now()).status === 'alive');
  pass('S6 锁龄 70 分钟且交接更旧判 stale', T.judgeLock(Date.now() - 70 * MIN, Date.now() - 90 * MIN, Date.now()).status === 'stale');
  pass('S7 锁龄 70 分钟但交接更新过判 orphan', T.judgeLock(Date.now() - 70 * MIN, Date.now() - 10 * MIN, Date.now()).status === 'orphan');

  /* 锁外并发写：锁后写入必红、锁前既存只黄、docs 不算产品件、无锁不空报 */
  const LOCKAT = 1000000;
  const cc = T.classifyConcurrentWrites([
    { path: 'api/a.php', mtimeMs: LOCKAT + 1 },
    { path: 'scripts/b.cjs', mtimeMs: LOCKAT - 1 },
    { path: 'docs/wip/_托管交接.md', mtimeMs: LOCKAT + 1 },
    { path: 'docs/鲁班锁-方案.md', mtimeMs: LOCKAT + 1 }
  ], LOCKAT);
  pass('S9 锁后写入的产品件判并发（during 恰 1 件）', cc.during.length === 1 && cc.during[0] === 'api/a.php');
  pass('S10 锁前既存改动只进黄色清单（before 恰 1 件）', cc.before.length === 1 && cc.before[0] === 'scripts/b.cjs');
  pass('N7 docs/ 下方案与交接不算产品件', T.isProductPath('docs/鲁班锁-方案.md') === false && T.isProductPath('api/a.php') === true);
  pass('N8 无锁时不产生并发判据（不许凭脏工作树空报）', T.classifyConcurrentWrites([{ path: 'api/a.php', mtimeMs: 1 }], null).during.length === 0);

  /* 安全基线周期判据：三个入口都要对坏输入报红，读失败不得静默判绿 */
  const secReal = T.readSecurityScan(root);
  pass('S11 真实仓安全扫描接线可跑且为绿', secReal.status === 'ok');
  lines.push('[INFO] 安全扫描：XSS 汇点 ' + secReal.hits + ' 处 / ' + secReal.files + ' 件');
  const secOk = JSON.stringify({ xss: { files: 1, hits: 3, added: [] }, csrf: { files: 1, writeEndpoints: 0, unguarded: [] } });
  pass('S12 退出 0 且无新增判绿', T.classifySecurityScan(0, secOk).status === 'ok');
  const secAdded = JSON.stringify({ xss: { files: 1, hits: 4, added: [{ key: 'a.js#innerHTML-concat', before: 1, after: 2 }] }, csrf: null });
  pass('S13 退出 1 且新增汇点必红', T.classifySecurityScan(1, secAdded).status === 'added');
  pass('S14 退出 0 但带新增也要红（口径矛盾不放行）', T.classifySecurityScan(0, secAdded).status === 'added');
  pass('N9 退出 2 判读失败（不许当绿）', T.classifySecurityScan(2, '').status === 'error');
  pass('N10 报告截断/非 JSON 判读失败', T.classifySecurityScan(0, '{oops').status === 'error');
  pass('N11 退出 1 但 added 为空判口径矛盾红', T.classifySecurityScan(1, secOk).status === 'added');
  const secDrift = JSON.stringify({
    xss: { files: 1, hits: 3, added: [] },
    csrf: { files: 1, writeEndpoints: 2, unguarded: [] },
    csrfDrift: { hasBaseline: true, writeEndpointsDelta: 1, filesDelta: 0, newUnguarded: ['api/x.php'] }
  });
  pass('S24 CSRF 漂移只带读数不改判绿（status 仍 ok）', (function () {
    const r = T.classifySecurityScan(0, secDrift);
    return r.status === 'ok' && r.csrfDrift && r.csrfDrift.newUnguarded.length === 1 && r.csrfDrift.writeEndpointsDelta === 1;
  })());
  pass('!/ 看门狗不得给扫描器传 --write-baseline（基线只许人工确认后重写）', !/--write-baseline/.test(checkerSrc));

  /* 依赖清单周期判据：漂移即红，读失败不得静默判绿 */
  const depReal = T.readDepScan(root);
  pass('S20 真实仓依赖扫描接线可跑且与基线一致', depReal.status === 'ok');
  lines.push('[INFO] 依赖清单：第三方件 ' + depReal.files + ' 件');
  const depOk = JSON.stringify({ files: 5, dirs: [], deps: [], drift: [] });
  pass('S21 退出 0 且零漂移判绿', T.classifyDepScan(0, depOk).status === 'ok');
  const depDrift = JSON.stringify({ files: 5, drift: [{ path: 'content/js/vendor/a.min.js', reason: 'changed' }] });
  pass('S22 退出 1 且带漂移必红', T.classifyDepScan(1, depDrift).status === 'drift');
  pass('S23 退出 0 但带漂移也要红（口径矛盾不放行）', T.classifyDepScan(0, depDrift).status === 'drift');
  pass('N13 依赖扫描退出 2 判读失败', T.classifyDepScan(2, '').status === 'error');
  pass('N14 依赖报告缺 drift 字段判读失败', T.classifyDepScan(0, JSON.stringify({ files: 5 })).status === 'error');
  pass('N15 退出 1 但漂移为空判口径矛盾红', T.classifyDepScan(1, depOk).status === 'drift');

  /* 负向夹具：三表对账对坏输入必须报红 */
  const bad1 = [{ id: 'X', missing: false, rows: [{ label: 'A', percent: 50, hit: 1, total: 4 }], avg: { stated: 50, declaredRows: 1 } }];
  pass('N1 百分比与 k/n 不符必红', T.checkTables(bad1).errors.length > 0);
  const bad2 = [{ id: 'X', missing: false, rows: [{ label: 'A', percent: 50, hit: 1, total: 2 }, { label: 'B', percent: 0, hit: 0, total: 2 }], avg: { stated: 50, declaredRows: 2 } }];
  pass('N2 均值写错必红', T.checkTables(bad2).errors.length > 0);
  const bad3 = [{ id: 'X', missing: false, rows: [{ label: 'A', percent: 100, hit: 1, total: 1 }], avg: { stated: 100, declaredRows: 2 } }];
  pass('N3 平均行条数与表体行数不符必红', T.checkTables(bad3).errors.length > 0);
  pass('N4 表节缺失必红', T.checkTables([{ id: 'X', missing: true, rows: [], avg: null }]).errors.length > 0);

  /* 交接解析：轮次与下轮开工点；连续两轮首项相同必须报疑似阻塞 */
  const h = T.parseHandover(fs.readFileSync(path.join(root, 'docs', 'wip', '_托管交接.md'), 'utf8'));
  pass('S8 交接解析出 ≥1 轮且最近一轮有开工点', h.rounds.length >= 1 && h.latest && h.latest.nextPoints.length >= 1);
  const synth = [
    '## 本轮产出（2026-10-30 10:00–10:20，甲）',
    '**下轮开工点**：',
    '1. 做同一件事',
    '## 本轮产出（2026-10-30 11:00–11:20，乙）',
    '**下轮开工点**：',
    '1. 做同一件事',
    ''
  ].join('\n');
  pass('N5 连续两轮首项相同报疑似阻塞', T.parseHandover(synth).repeatedFirstPoint !== null);
  const synth2 = synth.replace(/1\. 做同一件事\n$/, '1. 做另一件事\n');
  pass('N6 首项不同不误报', T.parseHandover(synth2).repeatedFirstPoint === null);

  /* 锚点只认节标题形：正文里复述「下轮开工点」（引机器 WARN 原文、digest 快照说明、提示词小节名）不得把锚抢走 */
  const synth3 = [
    '## 本轮产出（2026-10-30 12:00–12:20，甲）',
    '**下轮开工点**：',
    '1. 先做这件',
    '2. 再做那件',
    '**digest 快照（本轮机器输出原文；其编号列表取自上一轮，以下轮开工点以本清单为准）**：',
    '- 判据原文：疑似阻塞：连续两轮下轮开工点首项相同',
    '## 本轮产出（2026-10-30 13:00–13:20，乙）',
    '**下轮开工点**：',
    '1. 接着做这件',
    '- 引用提示词小节名「下轮开工点」只算正文复述',
    ''
  ].join('\n');
  const h3 = T.parseHandover(synth3);
  pass('S32 正文复述不得抢锚：复述处之后没有编号表，仍须解析出本轮开工点',
    !!h3.latest && h3.latest.nextPoints.length >= 1 && h3.latest.nextPoints[0] === '接着做这件');
  pass('S33 锚取本轮第一节标题形：digest 快照的复述不得插进本轮列表',
    !!h3.rounds[0] && h3.rounds[0].nextPoints.length === 2 && h3.rounds[0].nextPoints[0] === '先做这件');
  const synth4 = '## 本轮产出（2026-10-30 14:00–14:20，甲）\n只有一句正文，没有开工点小节\n';
  pass('S34 真缺开工点一节仍解析出 0 条（判据不放宽，也不靠禁词绕）',
    T.parseHandover(synth4).latest.nextPoints.length === 0);
  pass('S35 反锁：把复述形退回 lastIndexOf 取法 ⇒ 本轮解析出 0 条（证明 S32 有牙）',
    (function () {
      const body = h3.latest.body || '';
      const idx = body.lastIndexOf('下轮开工点');
      const tail = idx < 0 ? [] : body.slice(idx).split(/\r?\n/).slice(1);
      let n = 0;
      tail.forEach(function (ln) { if (/^\s*\d+\.\s+(.+)$/.test(ln)) n++; });
      return n === 0 && h3.latest.nextPoints.length >= 1;
    })());

  /* 源码锁 scripts/tenonrail-process-watchdog.cjs：锚必须是结构常量 HEAD_ANCHOR，候选一律先收（heads.push(i)）再取本轮第一个能落出列表的标题形；
     退成正文字面 lastIndexOf 取法＝本刀作废，这一条当场红 */
  pass('S36 源码锁：锚点是结构常量 HEAD_ANCHOR，不得复活成正文字面 lastIndexOf',
    /const HEAD_ANCHOR = /.test(checkerSrc)
      && checkerSrc.indexOf('heads.push(i)') >= 0
      && !/body\.lastIndexOf\('下轮开工点'\)/.test(checkerSrc));

  /* 68 轮活交接现读的两条真实标题形：digest 机器块在前、本轮改写版在后（03:16 轮）；`**下轮『开工点』**（说明）：`（05:25 轮） */
  const synth5 = [
    '## 本轮产出（2026-10-30 15:00–15:20，丙）',
    '**下轮开工点**（`--digest` 原文如下，其后是本轮改写版）：',
    '',
    '\u0060\u0060\u0060text',
    '交接摘要：1 轮',
    '1. 上一轮的第一件（机器块里的编号不算本轮自报）',
    '\u0060\u0060\u0060',
    '',
    '**下轮『开工点』**（编号列表在前、digest 现读在后的排法）：',
    '1. 本轮改写版第一件',
    ''
  ].join('\n');
  pass('S37 机器块（三反引号围栏）里的编号不得当本轮自报；锚顺延到本轮自己的标题形',
    (function () {
      const p = T.parseHandover(synth5).latest.nextPoints;
      return p.length === 1 && p[0] === '本轮改写版第一件';
    })());

  /* 判据不放宽的自证：regression/local/process-watchdog.cjs 里 S8 那句原文必须在锁件正文内原样在位
     （谁把 `nextPoints.length >= 1` 改松或删掉，这条当场红——本刀只加断言，不动判据） */
  pass('S38 判据不放宽：S8 原文（≥1 条）仍逐字在本锁件正文里',
    /S8 交接解析出 ≥1 轮且最近一轮有开工点/.test(selfSrc) && /nextPoints\.length >= 1/.test(selfSrc));
  const s8Zone = (selfSrc.match(/pass\('S8 交接解析[^]*?\);/) || [''])[0];
  pass('S39 判据不许改松：S8 那句仍是 nextPoints.length >= 1（禁止 nextPoints.length >= 0 这类恒真形）',
    /nextPoints\.length >= 1/.test(s8Zone) && !/nextPoints\.length >= 0/.test(s8Zone));

  /* 时间幻觉闸：交接标题的起止必须与落盘/当前时间对得上 */
  const at = function (h, m) { return new Date(2026, 9, 30, h, m, 0, 0).getTime(); };
  const mkH = function (end, body) {
    return { latest: { start: '2026-10-30 10:00', end: end, body: body || 'elapsed=5min' } };
  };
  pass('S15 结束时刻在未来必红', T.checkRoundTime(mkH('2026-10-30 11:00'), at(10, 10), at(10, 10)).errors.length > 0);
  pass('S16 结束晚于交接落盘必红', T.checkRoundTime(mkH('2026-10-30 10:50'), at(10, 10), at(11, 0)).errors.some(function (e) { return e.indexOf('晚于交接落盘') >= 0; }));
  pass('S17 声称时长超实际必红', T.checkRoundTime(mkH('2026-10-30 10:50'), at(10, 10), at(11, 0)).errors.some(function (e) { return e.indexOf('声称') >= 0; }));
  pass('S18 正常时长不误报', T.checkRoundTime(mkH('2026-10-30 10:05'), at(10, 6), at(10, 10), 5).errors.length === 0);
  pass('N12 未写 elapsed= 升红', (function () {
    const r = T.checkRoundTime(mkH('2026-10-30 10:05', 'no clock'), at(10, 6), at(10, 10), 5);
    return r.errors.some(function (e) { return e.indexOf('elapsed=') >= 0; }) && r.warnings.every(function (w) { return w.indexOf('elapsed=') < 0; });
  })());
  pass('N13 声称与实算差超过 2 分钟即红', T.checkRoundTime(mkH('2026-10-30 10:05'), at(10, 6), at(10, 10), 20).errors.some(function (e) { return e.indexOf('差超过 2') >= 0; }));

  /* 表节内允许 ### 小标题（如“及格层现状”），不得把表体截断 */
  const sub = [
    '## 一 尺子与现状',
    '### 及格层现状',
    '| 尺子 | 现状 | 完成度 |',
    '|---|---|---|',
    '| A | x | **50%**（1/2） |',
    '',
    '六条简单平均 **50%**',
    ''
  ].join('\n');
  const subT = T.parseThreeTables(sub).filter(function (t) { return t.id === '尺子'; })[0];
  pass('S19 表节内 ### 小标题不截断表体', subT && !subT.missing && subT.rows.length === 1);

  /* 反锁：看门狗只读；读失败不得静默判绿 */
  pass('!/ 看门狗不得写盘 fs.writeFile', !/fs\.writeFile(?:Sync)?\s*\(/.test(checkerSrc));
  pass('!/ 读失败不得静默退出 0', !/catch\s*\([\s\S]{0,300}process\.exit\(0\)/.test(checkerSrc));
  pass('!/ git 只准 execFileSync 数组参数，不得 execSync 拼串', !/\bexecSync\s*\(/.test(checkerSrc) && /execFileSync\(\s*'git'/.test(checkerSrc));

  /* 判活真源（第 6 项）：三件心跳校龄＋锁/心跳时序；阈值取工具导出常量，断言不写死数字 */
  const HB = T.HEARTBEATS;
  const NOW = Date.now();
  const beatAt = function (ageMin) { return { at: new Date(NOW - ageMin * 60000).toISOString() }; };
  const allFresh = {};
  HB.forEach(function (h) { allFresh[h.name] = beatAt(1); });
  const freshOut = T.judgeHeartbeats(allFresh, NOW - 60000, { managed: [], dispatch: [] }, NOW);
  pass('S25 三件心跳都在龄内判绿＋锁在忙', freshOut.errors.length === 0 && freshOut.rows.length === HB.length && freshOut.lock.status === 'busy');
  const staleManaged = Object.assign({}, allFresh);
  staleManaged.managed = beatAt(HB.filter(function (h) { return h.name === 'managed'; })[0].limitMin + 5);
  const staleOut = T.judgeHeartbeats(staleManaged, null, { managed: ['W-X'], dispatch: [] }, NOW);
  pass('S26 托管心跳超限必红且点名待切件', staleOut.errors.some(function (e) { return e.indexOf('托管停摆') >= 0 && e.indexOf('W-X') >= 0; }));
  const noSync = Object.assign({}, allFresh);
  delete noSync.sync;
  pass('S27 心跳缺件必红（不许静默判绿）', T.judgeHeartbeats(noSync, null, {}, NOW).errors.some(function (e) { return e.indexOf('缺件') >= 0; }));
  const orphanOut = T.judgeHeartbeats(allFresh, NOW + 3 * 60000, {}, NOW);
  pass('S28 锁比托管心跳新超阈值判疑孤儿锁', orphanOut.errors.some(function (e) { return e.indexOf('疑孤儿锁') >= 0; }));
  const staleDispatch = Object.assign({}, allFresh);
  staleDispatch.dispatch = beatAt(HB.filter(function (h) { return h.name === 'dispatch'; })[0].limitMin + 5);
  const dispOut = T.judgeHeartbeats(staleDispatch, null, { managed: [], dispatch: ['D-Y'] }, NOW);
  pass('S29 派单心跳超限且队列有件可派⇒报派单停摆并点名', dispOut.errors.some(function (e) { return e.indexOf('派单停摆') >= 0 && e.indexOf('D-Y') >= 0; }));
  pass('!/ 禁 心跳缺件静默跳过', !/if \(!j \|\| !j\.at\) return;/.test(checkerSrc));
  pass('!/ 禁 判活阈值写成三位数（抬高阈值）', !/limitMin:\s*\d{3,}/.test(checkerSrc));
  const AUDIT_REL = 'scripts/tenonrail-workflow-audit.cjs';
  const SELF_REL = 'regression/local/process-watchdog.cjs';
  const auditSrc = fs.readFileSync(path.join(root, AUDIT_REL), 'utf8');
  const auditMax = {};
  ['managed', 'dispatch', 'sync'].forEach(function (n) {
    const m = new RegExp("name: '" + n + "', max: (\\d+)").exec(auditSrc);
    if (m) auditMax[n] = Number(m[1]);
  });
  pass('S30 两套入口阈值一致或更宽（与 workflow-audit A1 比）',
    HB.every(function (h) { return auditMax[h.name] == null || h.limitMin <= auditMax[h.name]; }));
  const boardSrc = fs.readFileSync(path.join(root, 'docs', '02-在途-鲁班锁-两窗协作看板-2026-10-31.md'), 'utf8');
  const n6Row = (boardSrc.split(/\r?\n/).filter(function (l) { return l.indexOf('| W18 | N6 心跳自愈 |') === 0; })[0] || '');
  pass('S31 看板 N6 行已指向新真源', n6Row.indexOf('_判活-') >= 0 && n6Row.indexOf('process-watchdog.cjs') >= 0);
  /* ESCALATE-GATE·A17 上送口径（scripts/tenonrail-workflow-audit.cjs 的 checkEscalate）：
     判据只朝一边——罚「该主窗自决却上送」，不罚「产品定位去问主人」；存量在册在 regression/manifests/escalation-baseline.json。 */
  const escTmp = [];
  function escFix(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-esc-'));
    escTmp.push(dir);
    Object.keys(files).forEach(function (rel) {
      const abs = path.join(dir, rel.replace(/\//g, path.sep));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, files[rel].join('\n') + '\n', 'utf8');
    });
    return dir;
  }
  const NOBL = { ceiling: 0, entries: {} };

  const fWord = escFix({ 'docs/wip/_派单-ESCALATE-夹具.txt': ['- 这条本属技术类，却写成等主人裁定后再动。'] });
  const rWord = W.checkEscalate(fWord, { baseline: NOBL });
  pass('S40 含上送字样、同行无产品定位/真停点关键字＝红', rWord.stat.new === 1 && rWord.ok === false);
  pass('S41 红条点名到 件:行＋命中的字样＋原文前 60 字（连格式化函数本体一起钉）', (function () {
    const f = rWord.fails[0] || '';
    const shape = W.describeEscalate({ file: 'docs/wip/_派单-ESCALATE-夹具.txt', line: 7, words: ['等主人', '请主人'], text: '  - 这一条归主窗自决，却写成等主人裁定后再动。  ' });
    return /_派单-ESCALATE-夹具\.txt:1〔等主人〕「/.test(f) && f.indexOf('这条本属技术类') >= 0
      && shape === 'docs/wip/_派单-ESCALATE-夹具.txt:7〔等主人｜请主人〕「- 这一条归主窗自决，却写成等主人裁定后再动。」';
  })());

  const fKey = escFix({ 'docs/wip/_派单-ESCALATE-夹具.txt': ['- 定价档位这类产品功能定位，等主人裁。', '- 按钮样式是不是产品本意，请主人定。'] });
  const rKey = W.checkEscalate(fKey, { baseline: NOBL });
  pass('S42 同一行含产品定位/真停点关键字＝不罚（判据方向不许反）', rKey.ok === true && rKey.stat.keyword === 2 && rKey.stat.new === 0);

  const fNeg = escFix({ 'docs/wip/_派单-NATIVE-MARKBAG-夹具.txt': ['- 下一拍等主窗验收，不用等主人。', '- 技术类一律主窗自决，不许再取一句词。'] });
  pass('S43 紧邻否定形不误报（现网 _派单-NATIVE-MARKBAG:38 那句就是这一形）', (function () {
    const r = W.checkEscalate(fNeg, { baseline: NOBL });
    return r.rows.length === 0 && r.ok === true
      && W.escalateHits('- 下一拍等主窗验收，不用等主人。').length === 0
      && W.escalateHits('- 这一条要等主人裁。').length === 1;
  })());

  const fQuote = escFix({ 'docs/wip/_派单-ESCALATE-夹具.txt': [
    '- 把「要主人批」改成已裁字样即可。',
    '- 那条"等主人裁"的过期行要订正。'
  ] });
  const rQuote = W.checkEscalate(fQuote, { baseline: NOBL });
  pass('S54 引号整对包住字样＝引用不是使用（本刀派单件 :18 那一形不误报）', rQuote.stat.new === 1 && rQuote.rows.every(function (r) { return r.line !== 1; }));
  pass('S55 引用豁免不外扩：引号只包住半个词仍红（不许把豁免做成「带引号就免」）', rQuote.fails.some(function (x) { return x.indexOf(':2〔等主人〕') >= 0; }));

  const fRule = escFix({ 'docs/wip/_派单-DEBT-TEETH-夹具.txt': [
    '- 两处不许你自定：6a 的阶梯数字要主人批。',
    '## 主窗裁定（11-02 已裁，覆盖上一条里"等主人批"的两处，主人保留否决）',
    '- 裁定之后这句又写成等主人裁。'
  ] });
  const rRule = W.checkEscalate(fRule, { baseline: NOBL });
  pass('S44 存量处置走「同件更晚的 ## 主窗裁定 覆盖」：更早前句免、裁定行本身免', rRule.stat.ruled === 1 && rRule.stat.ruler === 1);
  pass('S45 覆盖只朝前不朝后：裁定之后新写的那句仍红', rRule.stat.new === 1 && /:3〔等主人〕/.test((rRule.fails[0] || '')));

  const fRat = escFix({ 'docs/wip/_派单-ESCALATE-夹具.txt': ['- 这句写成等主人裁。', '- 这句写成等主人裁。'] });
  const ratSig = W.escalateSig('docs/wip/_派单-ESCALATE-夹具.txt', '- 这句写成等主人裁。');
  const ratBl = { ceiling: 1, due: '2099-12-31', owner: '主窗', entries: (function () { const e = {}; e[ratSig] = { file: 'docs/wip/_派单-ESCALATE-夹具.txt', line: 1 }; return e; })() };
  pass('S46 在册条数超上限＝红（棘轮只降不升，往册里加签名绕不过）', (function () {
    const r = W.checkEscalate(fRat, { baseline: ratBl });
    return r.stat.stock === 2 && r.stat.new === 0 && r.fails.some(function (x) { return x.indexOf('上限 1') >= 0; });
  })());
  pass('S47 在册句已不在场＝红（还完须同笔下钉，不许留僵尸豁免）', (function () {
    const gone = JSON.parse(JSON.stringify(ratBl));
    gone.entries['docs/wip/_派单-ESCALATE-夹具.txt#ffffffffffff'] = { file: 'x', line: 9 };
    gone.ceiling = 2;
    const r = W.checkEscalate(fRat, { baseline: gone });
    return r.fails.some(function (x) { return x.indexOf('已不在场') >= 0; });
  })());
  pass('S48 存量册到期＝红（owner/due 有牙齿，不许默认续期）', (function () {
    const exp = JSON.parse(JSON.stringify(ratBl));
    exp.due = '2000-01-01';
    return W.checkEscalate(fRat, { baseline: exp }).fails.some(function (x) { return x.indexOf('存量册到期') >= 0; });
  })());
  pass('S49 在册不成形＝红（fail-closed：没在册、缺 `ceiling`、有在册却缺 `ceiling`、entries 写成数组，四种都不许判绿）', (function () {
    const a = W.checkEscalate(fRat, { baseline: null });
    const b = W.checkEscalate(fRat, { baseline: { entries: {} } });
    const c = W.checkEscalate(fRat, { baseline: { ceiling: 1, entries: [] } });
    const d = W.checkEscalate(fRat, { baseline: { due: '2099-12-31', owner: '主窗', entries: ratBl.entries } });
    return a.ok === false && (a.fails[0] || '').indexOf('上送存量在册不成形') >= 0
      && b.ok === false && c.ok === false
      && d.ok === false && (d.fails[0] || '').indexOf('上送存量在册不成形') >= 0;
  })());

  const escFiles = W.escalateFiles(root);
  const escReal = W.checkEscalate(root);
  pass('S50 扫面四类齐（控制文件/交接/派单件/看板逐类都在）', ['_托管控制.txt', '_托管交接.md', '_派单-', '两窗协作看板'].every(function (frag) {
    return escFiles.some(function (f) { return f.indexOf(frag) >= 0; });
  }));
  pass('S51 字样表只准加不准减（派单给的 7 条逐字在位）', ['等主人', '取一句词', '要你一句话', '待主人', '请主人', '上送主人', '要主人批'].every(function (w) {
    return W.ESCALATE_WORDS.indexOf(w) >= 0;
  }));
  pass('S52 关键字表＝派单给的 14 条，加一条就红（豁免面只准收紧）', W.ESCALATE_KEYS.length === 14 && ['功能定位', '产品本意', '样式', '视觉', '按钮', '定价', '商店', '上架', 'DNS', '解析', '支付', '删数据', '下线', 'stable'].every(function (k) {
    return W.ESCALATE_KEYS.indexOf(k) >= 0;
  }));
  lines.push('[INFO] 上送口径现读：' + escReal.summaryLine + '（新增 ' + escReal.stat.new + ' 条即红）');
  const blJson = W.ESCALATE_STOCK;
  pass('S53 在册条数＝上限、逐条带出处与"为什么留"，件级 owner/due/undo_when 齐（撤销口径写在册里）', blJson.ceiling === escReal.stat.stock
    && Object.keys(blJson.entries).length > 0
    && Object.keys(blJson.entries).every(function (s) {
      return !!blJson.entries[s].file && !!blJson.entries[s].why && blJson.entries[s].line >= 1 && (blJson.entries[s].words || []).length > 0;
    }) && !!blJson.undo_when && !!blJson.owner && !!blJson.due);
  pass('S56 闸在体检面有名且被调用（`A17 上送` 与 `auditEscalate();` 逐字在位，不是死代码）',
    /A17 上送/.test(auditSrc) && /auditEscalate\(\);/.test(auditSrc));
  /* 判据不放宽的自证：S42 那句原文必须逐字留在本锁件正文里（谁把它改松，这条当场红） */
  const s42Zone = (selfSrc.match(/pass\('S42[^]*?\);/) || [''])[0];
  pass('S57 判据不许改松：S42 仍是 keyword === 2 且 new === 0（禁止 >= 0 这类恒真形）',
    /rKey\.stat\.keyword === 2/.test(s42Zone) && /rKey\.stat\.new === 0/.test(s42Zone) && !/keyword >= 0/.test(s42Zone));

  /* 反锁：判据两头的放宽形，见到就红 */
  pass('!/ 禁 上送闸把关键字表扩到万能（口径/流程/技术/事项/取舍/决定/问题 进表即作废）',
    !/const ESCALATE_KEYS = \[[\s\S]{0,400}(?:'口径'|'流程'|'技术'|'事项'|'取舍'|'决定'|'问题')/.test(auditSrc));
  pass('!/ 禁 上送闸缩成只扫控制文件（扫面收成一件＝派单件与看板永不被查）',
    !/const ESCALATE_PATTERNS = \[\s*'docs\/wip\/_托管控制\.txt'\s*\]/.test(auditSrc));

  /* 自证：判据必须写在正文（可被 indexOf 读到），不许只写在注释里；点名件的路径字面与在册常量都在位 */
  pass('S58 自证在位：本件正文逐字含闸件路径、在册常量名与棘轮判据真代码（不是注释）', (function () {
    const own = fs.readFileSync(path.join(root, SELF_REL), 'utf8');
    return own.indexOf(AUDIT_REL) >= 0 && own.indexOf('W.ESCALATE_STOCK') >= 0
      && /blJson\.ceiling === escReal\.stat\.stock/.test(own)
      && own.indexOf('const AUDIT_REL = ') >= 0 && own.indexOf('const SELF_REL = ') >= 0;
  })());

  /* ── A17-DESC-EXEMPT：豁免只放两形（面一＝机器块内的行；面二＝引号内且与队列题名/note 逐字同源的复述）；
     真上送句仍红，且下面这套夹具同时是「不许把豁免做成整件跳过」的反锁。 ── */
  const qTitle = '把该主窗自决却上送主人的口径变成机器红';
  const fAuto = escFix({ 'docs/wip/_托管交接.md': [
    '- 标记外这句仍须红：这一格要主人批了才做。',
    '<!-- handover-auto:start -->',
    '- 下轮开工点：' + qTitle + '（机器块复述）。',
    '- 标记内这一行也写成等主人裁。',
    '<!-- handover-auto:end -->',
    '- 标记后又写一句：这条要主人批。'
  ] });
  const rAuto = W.checkEscalate(fAuto, { baseline: NOBL });
  pass('S59 面一：成对标记之间的行豁免，标记外的同行形照旧红（只认标记不认行号）',
    rAuto.stat.machine === 2 && rAuto.stat.new === 2 && rAuto.fails.length === 2
      && /_托管交接\.md:1〔要主人批〕/.test(rAuto.fails[0])
      && /_托管交接\.md:6〔要主人批〕/.test(rAuto.fails[1]));
  /* 反夹具（派单 §三第 1 条的「整件跳过」形）：在同一份夹具上手工复算"只要件里有成对标记就整件放过"会得到几条——
     四条（1/3/4/6 行都带字样）。真闸只报两条，差的两条正是标记内那两行；
     谁把豁免扩到整件（或写成恒真），rAuto.stat.new 就掉到 0，S59 与本条同拍红。 */
  pass('S60 反夹具：豁免若做成"整件跳过"＝标记外两行红一起被吞（本件有标记时手工复算得 4 条而真闸只报 2 条，差值必须有牙）', (function () {
    const src = fs.readFileSync(path.join(fAuto, 'docs', 'wip', '_托管交接.md'), 'utf8').split(/\r?\n/);
    if (W.autoBlockRanges(src).length !== 1) return false;
    let ifWholeFileSkip = 0;
    src.forEach(function (ln) { if (W.escalateHits(ln).length) ifWholeFileSkip++; });
    return ifWholeFileSkip === 4 && rAuto.stat.new === 2 && rAuto.stat.machine === 2;
  })());

  const fDesc = escFix({
    'docs/wip/_队列.json': ['{"items":[{"id":"A17-DESC-EXEMPT","title":"' + qTitle + '","note":"这一格要主人批了才动笔"}]}'],
    'docs/wip/_托管交接.md': [
      '- 机器块外的题名复述：「' + qTitle + '」本轮原样在册。',
      '- 自己编的一句：「这一格要主人批是我新造的假题名」不算复述。',
      '- 裸写的动作句要主人批：「等主人」只是词形举例。',
      '- 短引用：「要主人批了才动笔」只有八字，不到门槛。'
    ]
  });
  const rDesc = W.checkEscalate(fDesc, { baseline: NOBL });
  pass('S61 面二：引号整对包住＋与队列题名逐字同源＝复述豁免（:1）', rDesc.stat.desc === 1
    && rDesc.rows.some(function (r) { return r.line === 1 && r.exempt === 'title-quote'; }));
  pass('S62 面二不外扩：编造的引号（:2）、引号外还有裸命中（:3）、同源但去空白不足 12 字（:4）三条都仍红',
    rDesc.stat.new === 3
      && [2, 3, 4].every(function (n) { return rDesc.fails.some(function (x) { return x.indexOf(':' + n + '〔') >= 0; }); }));
  const fNoPool = escFix({ 'docs/wip/_托管交接.md': fs.readFileSync(path.join(fDesc, 'docs', 'wip', '_托管交接.md'), 'utf8').split(/\r?\n/) });
  const rNoPool = W.checkEscalate(fNoPool, { baseline: NOBL });
  pass('S63 池取不到＝面二整形失效、宁可红不给假绿（同一份正文去掉 _队列.json 后 :1 也回落到新增）',
    rNoPool.stat.desc === 0 && rNoPool.stat.new === 4
      && W.escalateTitlePool(fNoPool) === null && W.descExempt(rDesc.rows[0].text, null) === false);
  pass('S64 读数面自证：stat 七格齐（keyword/ruler/ruled/stock/new/machine/desc）且两格新面孔逐字进摘要，不许 NaN',
    ['keyword', 'ruler', 'ruled', 'stock', 'new', 'machine', 'desc'].every(function (k) { return typeof rDesc.stat[k] === 'number'; })
      && Object.keys(rDesc.stat).length === 7
      && /机器块行 0／题名复述 1／存量在册 0（上限 0）／新增 3/.test(rDesc.summaryLine)
      && /机器块行 2／题名复述 0/.test(rAuto.summaryLine)
      && !/NaN|undefined/.test(rAuto.summaryLine + '|' + rDesc.summaryLine));

  const liveLinesCache = {};
  function liveLines(rel) {
    if (!(rel in liveLinesCache)) {
      try { liveLinesCache[rel] = fs.readFileSync(path.join(root, String(rel).replace(/\//g, path.sep)), 'utf8').split(/\r?\n/); }
      catch (e) { liveLinesCache[rel] = []; }
    }
    return liveLinesCache[rel];
  }
  pass('S65 现网守恒：豁免行只可能来自两形，且新增行两形都不成立（现读全仓，不靠夹具）', (function () {
    const poolLive = W.escalateTitlePool(root);
    const seen = {};
    return (escReal.rows || []).every(function (r) {
      if (r.kind !== 'machine' && r.kind !== 'desc' && r.kind !== 'new') return true;
      if (!(r.file in seen)) seen[r.file] = W.autoBlockRanges(liveLines(r.file));
      const inMachine = W.inAutoBlock(seen[r.file], r.line);
      const isDesc = W.descExempt(r.text, poolLive);
      if (r.kind === 'machine') return inMachine && liveLines(r.file).join('\n').indexOf(W.HANDOVER_AUTO_START) >= 0;
      if (r.kind === 'desc') return !inMachine && isDesc;
      return !inMachine && !isDesc;
    });
  })());
  /* 在册条数不许被两形救走（否则 ceiling 形同虚设）＝判据顺序必须把两形排在 stock 之后，现读源码顺序钉死 */
  pass('S66 顺序锁：两形豁免排在「存量在册」之后（救走在册行＝绕开棘轮下钉，见到就红）', (function () {
    const zone = (auditSrc.match(/function escalateRows[\s\S]*?\n}/) || [''])[0];
    const iStock = zone.indexOf('entries[at.sig]');
    const iAuto = zone.indexOf('inAutoBlock(ranges, i + 1)');
    const iDesc = zone.indexOf('descExempt(ln, pool)');
    return iStock >= 0 && iAuto > iStock && iDesc > iStock && zone.indexOf("at.kind = 'new'") > iDesc;
  })());

  /* 派单 §一 04:36 改版补的一格＝「引用触发字面本体＝再写一次触发字面」：把本件那两行改述后的形状当夹具样本。
     形 A＝反引号里原样贴一条机器红语（题名池里有同一条），形 B＝不带引号裸写动作句形。A 认成复述，B 仍红。 */
  const fLive2 = escFix({
    'docs/wip/_队列.json': ['{"items":[{"id":"A17-DESC-EXEMPT","title":"体检 A17 那一枚咬到脚本产物＝假红","note":"02:00 同步窗现读逐字＝[RED] A17 上送：该主窗自决却上送主人：docs/wip/_托管交接.md:10"}]}'],
    'docs/wip/_派单-A17-DESC-EXEMPT-夹具.txt': [
      '- 02:00 同步窗现读逐字＝`[RED] A17 上送：该主窗自决却上送主人：docs/wip/_托管交接.md:10`，命中串＝「- 下轮开工点：把『该主窗自决却上送主人』变成机器红……」——那一行是机器块，不是一次上送动作。',
      '- 真动作句仍须红：动作句形（要人给词／等主人裁／请你一句话这类）不因在台账里就放过。'
    ]
  });
  const rLive2 = W.checkEscalate(fLive2, { baseline: NOBL });
  pass('S67 派单件自己那两行的改述形：贴 RED 原文的引用形＝复述（:1 豁免），裸写动作句形仍红（:2 点名到行）',
    rLive2.stat.desc === 1 && rLive2.stat.new === 1
      && rLive2.rows.some(function (r) { return r.line === 1 && r.exempt === 'title-quote'; })
      && /_派单-A17-DESC-EXEMPT-夹具\.txt:2〔等主人〕/.test(rLive2.fails[0] || '')
      && rLive2.fails.length === 1);
  const fLive2NoPool = escFix({ 'docs/wip/_派单-A17-DESC-EXEMPT-夹具.txt': fs.readFileSync(path.join(fLive2, 'docs', 'wip', '_派单-A17-DESC-EXEMPT-夹具.txt'), 'utf8').split(/\r?\n/) });
  pass('S68 引用形没有题名池兜底就回落到红（:1 与 :2 都红＝"认引用"不是一条无条件的免死牌）', (function () {
    const r = W.checkEscalate(fLive2NoPool, { baseline: NOBL });
    return r.stat.desc === 0 && r.stat.new === 2
      && [1, 2].every(function (n) { return r.fails.some(function (x) { return x.indexOf(':' + n + '〔') >= 0; }); });
  })());

  /* 反锁：豁免面两头的放宽形，见到就红（派单 §三「不许把豁免做成整件跳过／恒真」的源码侧一齿） */
  pass('!/ 禁 面一做成整件跳过（escalateRows 里不许出现"有标记就整件放过"，豁免只能落在 inAutoBlock 的单行判定上；标记行本身也须被跳过＝闭区间外侧）',
    !/if \(ranges\.length\)/.test((auditSrc.match(/function escalateRows[\s\S]*?\n}/) || [''])[0])
      && !/autoBlockRanges\(lines\)\.length/.test((auditSrc.match(/function escalateRows[\s\S]*?\n}/) || [''])[0])
      && /inAutoBlock\(ranges, i \+ 1\)/.test((auditSrc.match(/function escalateRows[\s\S]*?\n}/) || [''])[0])
      && /n > r\[0\] && n < r\[1\]/.test((auditSrc.match(/function inAutoBlock[\s\S]*?\n}/) || [''])[0])
      && W.inAutoBlock([[2, 5]], 2) === false && W.inAutoBlock([[2, 5]], 5) === false);
  pass('!/ 禁 面二写成恒真（descExempt 不许 return true；池判据、逐命中包住、长度门槛三齿一枚都不许摘）', (function () {
    const zone = (auditSrc.match(/function descExempt[\s\S]*?\n}/) || [''])[0];
    return zone.length > 0 && !/return true;/.test(zone)
      && /if \(!pool \|\| !pool\.length\) return false;/.test(zone)
      && /if \(!allWrapped\) return false;/.test(zone)
      && /inner\.length >= DESC_MIN_INNER/.test(zone)
      && /pool\.some\(function \(t\) \{ return t\.indexOf\(inner\) >= 0; \}\)/.test(zone);
  })());
  pass('!/ 禁 池取不到时当"没有题名"继续豁免（escalateTitlePool 读不到/解析失败/非 items 数组都必须 return null）', (function () {
    const zone = (auditSrc.match(/function escalateTitlePool[\s\S]*?\n}/) || [''])[0];
    return /catch \(e\) \{ return null; \}/.test(zone)
      && /if \(!j \|\| !Array\.isArray\(j\.items\)\) return null;/.test(zone)
      && /return out\.length \? out : null;/.test(zone);
  })());
  pass('!/ 禁 把两形豁免接进其它判据（机器块/复述只喂 A17 上送闸；escalateHits 的字样投影不许被豁免面反向吃掉）',
    W.escalateHits('- 标记内这一行也写成等主人裁。').length === 1
      && W.escalateHitList('- 裸写的动作句要主人批：「等主人」只是词形举例。').length === 1
      && !/kind === 'machine'[\s\S]{0,200}ESCALATE_KEYS/.test(auditSrc));

  escTmp.forEach(function (d) { fs.rmSync(d, { recursive: true, force: true }); });

  /* ── MANAGED-CAP-REOPEN：本轮起点不许用「每件都被重写的锁 mtime」── */
  /* 实测退化形（本窗 20:1x 在树里跑过）：把阈值写成 roundMin > 600 或把打印写成 本轮分钟数 ' + 0 都须被下面两格抓到 */
  const clockSrc = fs.readFileSync(path.join(root, 'scripts/tenonrail-round-clock.cjs'), 'utf8');
  pass('S42 本轮起点走「本轮开锁时间」解析口（scripts/tenonrail-round-clock.cjs，本件 regression/local/process-watchdog.cjs 自核）',
    /readLockTime\(LOCK, ROUND_KEY\)/.test(clockSrc) && /const ROUND_KEY = '本轮开锁时间'/.test(clockSrc)
      && /status: 'NO-ROUND-START'/.test(clockSrc) && /return 2/.test(clockSrc)
      && /const NEW_KNIFE_MIN = 150/.test(clockSrc) && /newKnifeAllowed: /.test(clockSrc)
      && /const KNIFE_CAP = 3;/.test(clockSrc)
      && clockSrc.indexOf('[:：]') >= 0 && auditSrc.indexOf('[:：]') >= 0);
  pass('S43 A2 打本轮分钟数与当前件分钟数，兜底阈值 150 不许再放宽（主判据＝把数，workflow-audit）',
    auditSrc.indexOf("readLockTime(lockAbs, '本轮开锁时间')") >= 0
      && /roundMin > 150\)/.test(auditSrc) && !/roundMin > 15[1-9]/.test(auditSrc)
      && !/roundMin > 1[6-9][0-9]/.test(auditSrc) && !/roundMin > [2-9][0-9][0-9]/.test(auditSrc)
      && /本轮分钟数 ' \+ roundMin\.toFixed\(1\)/.test(auditSrc)
      && /当前件分钟数 ' \+ itemMin\.toFixed\(1\)/.test(auditSrc)
      && auditSrc.indexOf("当前项[：:]") >= 0);
  const promptSrc = fs.readFileSync(path.join(root, 'docs/wip/_托管提示词.md'), 'utf8');
  pass('S44 提示词写两时间行并禁止重写本轮行（与闸同笔，补写两格的口径也同笔）',
    /本轮开锁时间/.test(promptSrc) && /当前项开工时间/.test(promptSrc)
      && /每轮只写一次/.test(promptSrc) && /兜底那条 150 分钟也从「本轮开锁时间」起算/.test(promptSrc)
      && /3 把满即收尾，钟只兜底/.test(promptSrc) && /把数=<n>`＝\*\*本轮已入库的刀笔数\*\*/.test(promptSrc)
      && /取件与指针同轴/.test(promptSrc) && /记账面的时间戳与锁同源受闸/.test(promptSrc));
  pass('!/ 禁 本轮起点回潮成锁 mtime（每开一件就续 60 分钟）',
    !/const start = fs\.statSync\(LOCK\)\.mtimeMs;/.test(clockSrc));
  pass('S45 锁内时刻核对在位（A2f：三条时刻行都不许晚于锁落盘或心跳）',
    /function auditLockClock\(\)/.test(auditSrc)
      && /\(开锁时间\|本轮开锁时间\|当前项开工时间\)/.test(auditSrc)
      && /MARK_SLACK_MIN \* 60000/.test(auditSrc));
  pass('S46 记账面时刻核对在位（A2g：控制文件名头＋派单表头＋队列 note；派单件基准＝min(该件第一次入库笔, mtime)，累积件保持落盘／q.updated 单轨；无显式日的标记只计数不判红）',
    /function auditStamps\(\)/.test(auditSrc) && /_托管控制\.txt/.test(auditSrc)
      && /_派单-/.test(auditSrc) && /q\.updated/.test(auditSrc) && /headStamp\(/.test(auditSrc)
      && /noDate \+= 1/.test(auditSrc) && /mk\.yearExplicit/.test(auditSrc)
      && auditSrc.indexOf('headStamp(i.note)') >= 0);
  pass('S47 轴一致核对在位（A2h：锁「当前项」＝next 或该条目 status=cutting，否则红并点名两个值）',
    /function auditLockAxis\(\)/.test(auditSrc) && /q\.next === cur/.test(auditSrc)
      && /it\.status === 'cutting' && String\(it\.id\) === cur/.test(auditSrc));
  pass('S48 反锁四枚在位（A2i：容差单位数、核对函数没被掏空、没把 next 写成当前项、没把 cutting 当任意位）',
    /MARK_SLACK_MIN = \d;/.test(auditSrc) && !/MARK_SLACK_MIN = \d{2,}/.test(auditSrc)
      && !/function auditStamps\(\)\s*\{\s*return/.test(auditSrc)
      && !/q\.next = cur/.test(auditSrc)
      && !/some\(function \(i\) \{ return i\.status === 'cutting'; \}\)/.test(auditSrc));

  const aw = require(path.join(root, 'scripts', 'tenonrail-workflow-audit.cjs'));
  const baseAt = new Date(2026, 10, 3, 10, 0, 0).getTime();
  const addAt = new Date(2026, 10, 2, 21, 25, 0).getTime();
  const lateM = new Date(2026, 10, 3, 4, 26, 0).getTime();
  pass('S49 双轨基准取小值（mtime 被推到次日起不了作用，11-03 那四件就是这么从红变绿的）',
    (function () {
      const b = aw.pickStampBase(addAt, lateM);
      return b.ms === addAt && b.src === 'min(入库笔,mtime)' && b.diverge === true
        && b.gitAddMs === addAt && b.mtimeVal === lateM;
    })());
  pass('S50 未入库新件回退单轨并标出来源（不许静默当"没这笔账"）',
    (function () {
      const b = aw.pickStampBase(null, lateM);
      return b.ms === lateM && b.src === 'mtime(未入库)' && b.diverge === false && b.gitAddMs === null;
    })()
      && aw.pickStampBase(addAt, addAt - 60000).ms === addAt - 60000
      && aw.pickStampBase(addAt, addAt - 60000).diverge === false
      && aw.pickStampBase(null, null) === null);
  pass('S51 同日未来戳照红（收紧的那一维没被跨日规则顺手放掉）',
    aw.stampVerdict(aw.headStamp('# 派单 · DEMO（2026-11-03 18:0x，主窗登记）'), baseAt).kind === 'red'
      && aw.stampVerdict(aw.headStamp('2026-11-03 18:0x'), baseAt, 0).kind === 'red');
  pass('S52 容差内不红（差 4 分钟不算未来戳，5 分钟容差是既有口径）',
    aw.stampVerdict(aw.headStamp('2026-11-03 10:04'), baseAt).kind === 'ok'
      && aw.MARK_SLACK_MIN === 5);
  pass('S53 跨日一律不判红：标记日落进后面一天＝跳过并计数；标记早于基准本来就该 ok（11-03 04:2x 误伤 10 份的机器形）',
    aw.stampVerdict(aw.headStamp('2026-11-04 09:0x'), baseAt).kind === 'skipDay'
      && aw.stampVerdict(aw.headStamp('2026-11-03 09:0x'), addAt).kind === 'skipDay'
      && aw.stampVerdict(aw.headStamp('2026-11-02 13:4x'), baseAt).kind === 'ok'
      && aw.stampVerdict(aw.headStamp('2026-11-02 13:4x'), lateM).kind !== 'red');
  pass('S54 无显式日期的标记＝noDate 只计数；日轴取本地日不取 UTC',
    aw.stampVerdict(aw.headStamp('交稿 13:4x 完成'), baseAt).kind === 'noDate'
      && aw.headStamp('交稿 13:4x 完成').dateAt === null
      && aw.dayStart(baseAt) === new Date(2026, 10, 3).getTime()
      && aw.dayStart(null) === null);
  pass('S55 git 轴真跑一次（现读，不写死日期）：同一件单跑与批量同值，取不到就 null',
    (function () {
      // 拆仓后 AGENTS.md 是安装时生成的项目入口印，取机器仓实际跟踪的当前套件。
      const one = aw.firstAddMs('regression/local/process-watchdog.cjs');
      const map = aw.firstAddMap(['regression/local/process-watchdog.cjs']);
      return typeof one === 'number' && one > 0 && one <= Date.now()
        && map['regression/local/process-watchdog.cjs'] === one && aw.firstAddMap([]) !== null
        && aw.firstAddMap(['docs/wip/_派单-不存在-2099-01-01.txt'])['docs/wip/_派单-不存在-2099-01-01.txt'] === undefined
        && aw.firstAddMs('no/such/file-anywhere.txt') === null
        && aw.firstAddMs('') === null;
    })());
  const a2gZone = auditSrc.slice(auditSrc.indexOf('function auditStamps()'), auditSrc.indexOf('/** A2h'));
  pass('S56 派单件一支接双轨、累积两支接单轨，且一次 git 批量取（逐件 spawn 实测把 --check 拖到 76 秒）',
    a2gZone.indexOf('firstAddMap(dispatchFiles') >= 0
      && /pickStampBase\(addMap\['docs\/wip\/' \+ f\]/.test(a2gZone)
      && a2gZone.indexOf('plainBase(qAt') >= 0 && a2gZone.indexOf('plainBase(ctrlM') >= 0
      && typeof aw.stampBase === 'function' && aw.stampBase(path.join(root, 'AGENTS.md'), 'AGENTS.md') !== null
      && auditSrc.indexOf('function firstAddMap(rels)') >= 0);
  pass('S57 尾注三格计数与两枚显形都在位（核过／跳过（日不同轴，跨日那形单独计数）／无显式日期；分歧印两个时刻）',
    /' 枚（日不同轴，全是标记日到后面一天那一形）/.test(auditSrc) && /' 枚只计数/.test(auditSrc)
      && /' 枚带日标记／跳过 '/.test(auditSrc)
      && /warn\('A2g 入库后改笔'/.test(auditSrc) && /warn\('A2g 跨日跳过'/.test(auditSrc)
      && /fmtStamp\(base\.gitAddMs\)/.test(auditSrc) && /fmtStamp\(base\.mtimeVal\)/.test(auditSrc)
      && a2gZone.indexOf('skipDay += 1') >= 0 && a2gZone.indexOf('checked += 1') >= 0);
  pass('!/ A2g 段内不许直接把 fs.statSync 的 mtime 当基准（只取落盘时刻那一轨＝补一笔就关掉整维）',
    !/fs\.statSync\(/.test(a2gZone));
  pass('!/ A2g 不许降成只警（分歧可以只 WARN，坏标记本身仍须红）',
    !/if \(bad\.length\) warn\('A2g/.test(auditSrc) && /if \(bad\.length\) red\('A2g/.test(auditSrc));
  pass('!/ 旧两格尾注不许回潮（只有"核过／无日期"两数＝跳过的那格被吞掉）',
    !/核过 ' \+ checked \+ ' 枚带日标记、/.test(auditSrc)
      && !/枚无显式日期只计数不判红/.test(auditSrc));
  pass('!/ 跨日只跳不判红，"标记早一天"不许写成独立分支（同日更早本来就走 ok；留着＝11-03 04:2x 那类误伤的入口）',
    !/if \(dm < db\)/.test(auditSrc));
  pass('!/ 日轴只走 dayStart，不许用 dayKey 字符串当日轴（月/日不补零会错序）',
    !/dayKey/.test(a2gZone));
  pass('!/ 入库笔只认 --format=@%at 的 epoch，不许改用 committer 时刻或文本日期（作者时刻才是"第一次入库"）',
    /--format=@%at/.test(auditSrc) && !/format=@%ct/.test(auditSrc) && !/--format=%ad/.test(auditSrc));
  pass('!/ 取数件不许装载即跑 main()；A2g 段也不许 spawn run.cjs 或跑 tenonrail-suite-count.cjs --add（本刀零新建，计数一致由 A9 管）',
    !/^\s*main\(\);/m.test(auditSrc) && !/run\.cjs/.test(a2gZone) && !/tenonrail-suite-count/.test(a2gZone));
  /* ── IDLE-BEAT-THROTTLE ②③：拍长 5→15 之后三处读数必须同源；写窗心跳不进本表（校龄只由 dispatch-core 的 idleWindows／writerBeatState 判）
     锁件对面那把＝regression/local/queue-state.cjs（拍型、附言、缺件红全在那把上），本把只管阈值同源与「不造第二把尺」。
     docs/wip/_托管提示词.md 那句「由 N 分钟派单任务」是唯一写拍长的地方，这里按它算，不许在断言里写死分钟数。
     ★锚点故意放在「动作字面自证」那一段之前：A17-DESC-EXEMPT 那把刀正往 act 名单后面追加行，两处同点必撞（11-04 14:3x 现读主树工作区已见其未入库改动）。 */
  const hbPrompt = fs.readFileSync(path.join(root, 'docs', 'wip', '_托管提示词.md'), 'utf8');
  const ibtCoreSrc = fs.readFileSync(path.join(root, 'scripts', 'lib', 'tenonrail-dispatch-core.cjs'), 'utf8');
  const beatMinM = /由 (\d+) 分钟派单任务/.exec(hbPrompt);
  const beatMin = beatMinM ? Number(beatMinM[1]) : 0;
  const hbDispatch = HB.filter(function (h) { return h.name === 'dispatch'; })[0] || {};
  pass('S58 派单窗阈值两处等值（S30 那句「一致或更宽」在这一族上收严成等值：留一档差＝同一拍两套读数）',
    hbDispatch.limitMin === auditMax.dispatch && hbDispatch.limitMin > 0);
  pass('S59 阈值容得下两拍（提示词那枚拍长 ×2 ≤ 阈值），且旧「5 分钟派单任务」不许留在正文（改了 cron 没改阈值＝下一拍把派单窗判成停摆）',
    beatMin > 0 && hbDispatch.limitMin >= beatMin * 2 && (auditMax.dispatch || 0) >= beatMin * 2
    && hbPrompt.indexOf('由 15 分钟派单任务') >= 0 && hbPrompt.indexOf('由 5 分钟派单任务') < 0
    && hbPrompt.indexOf('读窗=跳过') >= 0 && hbPrompt.indexOf('_判活-writer-<会话 id>.json') >= 0);
  const hbZoneStart = checkerSrc.indexOf('const HEARTBEATS = [');
  const hbZone = hbZoneStart >= 0 ? checkerSrc.slice(hbZoneStart, checkerSrc.indexOf('];', hbZoneStart) + 2) : '';
  pass('S60 写窗心跳不进三件心跳表、也不进体检 A1（校龄只 dispatch-core 的 idleWindows／writerBeatState 一处；两处都数＝第二把尺）',
    hbZone.length > 0 && hbZone.indexOf('writer') < 0
    && HB.every(function (h) { return h.name !== 'writer' && String(h.rel).indexOf('_判活-writer') < 0; })
    && checkerSrc.indexOf('写窗心跳') >= 0 && hbZone.indexOf('_判活-writer') < 0 && auditSrc.indexOf('_判活-writer') < 0
    && ibtCoreSrc.indexOf('function writerBeatState(beat)') >= 0 && ibtCoreSrc.indexOf('function idleWindows(root, q, injected, nowMs)') >= 0);
  pass('S61 派单那一枚仍按 at 校龄（换拍长不换判活形状：缺件红与超龄红两支都在）',
    typeof T.judgeHeartbeats === 'function' && /if \(!b \|\| !b\.at\)/.test(checkerSrc) && /ageMin > h\.limitMin/.test(checkerSrc));
  pass('!/ 禁 阈值只改一处（看门狗表与体检 A1 不同源＝note 里出现跨拍不一致的旧口径）',
    checkerSrc.indexOf('limitMin: 20') < 0 && auditSrc.indexOf("max: 20, label: '派单窗") < 0);
  pass('!/ 禁 把写窗心跳做成本表第四枚（按窗动态的戳件进固定表＝缺件天天红，反而把三件真停摆淹掉）',
    hbZone.length > 0 && hbZone.indexOf("name: 'writer'") < 0 && hbZone.indexOf('_判活-writer') < 0);

  // 动作字面自证（§4.2-174：被点名的锁件正文须同时含完整路径与朴素动作字面；先例 a14 锁件 :6）
  const own = fs.readFileSync(path.join(root, 'regression', 'local', 'process-watchdog.cjs'), 'utf8');
  ['stampVerdict', 'pickStampBase', 'plainBase', 'firstAddMap', 'firstAddMs', 'skipDay',
    'diverge', 'dayStart', 'fmtStamp', 'MARK_SLACK_MIN', 'headStamp', 'markInstant',
    'idleWindows', 'writerBeatState', 'docs/wip/_托管提示词.md', 'regression/local/queue-state.cjs',
    'escalateHitList', 'autoBlockRanges', 'inAutoBlock', 'quoteSpans', 'escalateTitlePool',
    'descExempt', 'normDesc', 'HANDOVER_AUTO_START', 'HANDOVER_AUTO_END', 'DESC_MIN_INNER',
    'QUOTE_PAIRS', 'stat.machine', 'stat.desc', 'title-quote', 'auto-block',
    'ifWholeFileSkip', 'fLive2', 'rLive2', 'fNoPool', 'rNoPool',
    'STALL_DEPTH_MIN', 'stallVerdict', 'stallFaces', '没在取件', 'readyDraftReadout',
    'scripts/tenonrail-workflow-audit.cjs', 'regression/local/process-watchdog.cjs'].forEach(function (tok) {
    pass('act ' + tok, own.indexOf(tok) >= 0);
  });

  const stallStart = auditSrc.indexOf('const STALL_MIN');
  const stallEnd = auditSrc.indexOf('function main()');
  const stallZone = auditSrc.slice(stallStart, stallEnd);
  pass('S69 等裁两枚阈值钉死（稿龄 60 分钟＋可切面深度 5 条），无上限／24 小时／把深度调成 0 或 12 以上都不许',
    aw.STALL_MIN === 60 && /const STALL_MIN = 60;/.test(stallZone)
      && aw.STALL_DEPTH_MIN === 5 && /const STALL_DEPTH_MIN = 5;/.test(stallZone)
      && stallZone.indexOf('Infinity') < 0
      && !/>\s*24\s*\*\s*60/.test(stallZone)
      && !/>\s*1440/.test(stallZone)
      && !/const STALL_DEPTH_MIN = 0;/.test(stallZone)
      && stallZone.indexOf('if (ageMin <= STALL_MIN) return;') >= 0
      && !/const STALL_DEPTH_MIN = (1[0-9]|[2-9][0-9]);/.test(stallZone));
  const a18 = auditSrc.slice(auditSrc.indexOf('function auditDecisionStall'), stallEnd);
  pass('S70 等裁两支都在位：红＝三件同立那一支（红语逐字含「没在取件」）、警＝三件不同立那一支（同拍打深度与把数），[NOTE] 那一形不许出现',
    /red\('A18 等裁'/.test(a18) && /warn\('A18 等裁'/.test(a18) && a18.indexOf('[NOTE]') < 0
      && stallZone.indexOf('没在取件') >= 0
      && a18.indexOf('stallVerdict(hits, stallFaces(q))') >= 0
      && /stallVerdict\(hits, stallFaces\(q\)\)/.test(a18)
      && /v\.readout \+ '（取数面＝' \+ v\.knifeFace/.test(a18));
  pass('S71 夹具：pending-decision 且稿在盘、readyAt 早 90 分钟必须被抓住，稿不在盘与刚 ready 都不许被抓住（hits 换枚形＝id＋ageMin＋text，稿龄自 11-05 起只作读数、不再单独定红）', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-stall-'));
    const rel = 'docs/wip/_drafts/x-FIXTURE-STALL-2026-11-04.md';
    const abs = path.join(dir, rel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, '写作成稿：齐\n', 'utf8');
    const old = new Date(Date.now() - 90 * 60000);
    fs.utimesSync(abs, old, old);
    const freshRel = 'docs/wip/_drafts/x-FIXTURE-FRESH-2026-11-04.md';
    const freshAbs = path.join(dir, freshRel.replace(/\//g, path.sep));
    fs.writeFileSync(freshAbs, '写作成稿：齐\n', 'utf8');
    /* 临时根目录的 mtime 也要压旧：稿不在盘那一条若被摘掉 rel 判断，取到的就是这一层的 stat，
       目录时间新鲜会让混形恰好躲过本枚（反跑现证：不压旧时 mixforms 探针全绿）。 */
    fs.utimesSync(dir, old, old);
    const hits = aw.decisionStall(dir, {
      items: [
        { id: 'FIXTURE-STALL', status: 'pending-decision', readyAt: old.toISOString() },
        { id: 'NO-FILE-READY', status: 'ready', readyAt: old.toISOString() },
        { id: 'FIXTURE-FRESH', status: 'ready', readyAt: new Date().toISOString() }
      ]
    }, Date.now());
    const joined = hits.map(function (h) { return h.text; }).join('\n');
    return hits.length === 1 && hits[0].id === 'FIXTURE-STALL' && hits[0].ageMin >= 89
      && joined.indexOf('主窗验收') >= 0
      && joined.indexOf('NO-FILE-READY') < 0 && joined.indexOf('FIXTURE-FRESH') < 0
      && /[0-9]+B/.test(joined) && joined.indexOf('分钟＞60') >= 0
      && aw.stallVerdict(hits, { depth: 8, knives: 1, stopFile: false }).kind === 'warn';
  })());
  pass('!/STALL_MIN\\s*=\\s*Infinity/ 等裁阈值不许写成无上限', !/STALL_MIN\s*=\s*Infinity/.test(auditSrc));
  /* A18-QUEUE-DEPTH-NOT-AGE（11-05）四形夹具＋同源＋纯度。hits 只喂读数，判轴走纯函数 stallVerdict。 */
  const STALL_AGES = [{ id: 'A', ageMin: 90, text: 'A 稿 1B 末次写字 x，now-max(readyAt,末次写字)=90 分钟＞60' },
    { id: 'B', ageMin: 396, text: 'B 稿 1B 末次写字 y，now-max(readyAt,末次写字)=396 分钟＞60' }];
  pass('S97 形一：深度 8＋本轮把数 0＋停文件不在盘 ⇒ 红，红语逐字含「没在取件」且同时带深度与起刀数两个数', (function () {
    const v = aw.stallVerdict([], { depth: 8, knives: 0, stopFile: false, knifeFace: 'note(起第N把)' });
    return v.kind === 'red' && v.text.indexOf('没在取件') >= 0
      && v.text.indexOf('可切面深度=8＞=' + aw.STALL_DEPTH_MIN) >= 0
      && v.text.indexOf(' 且 本轮起刀数=0 且 停文件不在盘') >= 0;
  })());
  pass('S98 形二（今晚假红本体，正面钉住）：深度 8＋把数 2 ⇒ 不红，豁免逐字＝本轮已起刀＝开刀轮在取件', (function () {
    const v = aw.stallVerdict(STALL_AGES, { depth: 8, knives: 2, stopFile: false });
    return v.kind === 'warn' && v.why === '本轮已起刀＝开刀轮在取件'
      && v.readout.indexOf('深度=8 本轮把数=2') >= 0;
  })());
  pass('S99 形三：深度 2＋把数 0 ⇒ 不红（没货不怪轮；深度阈 5 一字不松）', (function () {
    const v = aw.stallVerdict(STALL_AGES, { depth: 2, knives: 0, stopFile: false });
    return v.kind === 'warn' && v.why.indexOf('深度＜' + aw.STALL_DEPTH_MIN + '＝没货不怪轮') === 0;
  })());
  pass('S100 形四：停文件在盘＋把数 0＋深度 8 ⇒ 不红（合闸不是停摆）', (function () {
    const v = aw.stallVerdict(STALL_AGES, { depth: 8, knives: 0, stopFile: true });
    return v.kind === 'warn' && v.why === '停文件在盘＝合闸不是停摆';
  })());
  pass('S101 稿龄那一维仍逐字打进输出：深度 8＋把数 0＋其中一枚 396 分钟 ⇒ 红语逐字带「最大一枚 396 分钟」，不许折成变量不打印', (function () {
    const v = aw.stallVerdict(STALL_AGES, { depth: 8, knives: 0, stopFile: false });
    return v.kind === 'red' && v.text.indexOf('最大一枚 396 分钟') >= 0 && v.maxId === 'B'
      && v.readout.indexOf('稿龄最大一枚=396 分钟（B）') >= 0;
  })());
  pass('S102 NA 不算 0 也不算红：两面都取不到把数 ⇒ 只警，readout 逐字打 NA(两面都取不到)；深度 NA 同形', (function () {
    const v = aw.stallVerdict(STALL_AGES, { depth: 8, knives: null, stopFile: false, knifeFace: 'NA(两面都取不到)' });
    const d = aw.stallVerdict(STALL_AGES, { depth: null, knives: 0, stopFile: false });
    return v.kind === 'warn' && v.readout.indexOf('本轮把数=NA(两面都取不到)') >= 0
      && d.kind === 'warn' && d.readout.indexOf('深度=NA(队列读不到)') >= 0;
  })());
  pass('S103 同源三处（票 §二.1）：把数只读 FILL_KNIFE_NOTE_RE／FILL_KNIFE_HANDOVER_RE 那一族（交接那枚 .source 与字面把数[=:：]([0-9]+) 逐字等值＝与 tenonrail-round-clock 的把数取数同串）；深度只走 core.readyDraftReadout 的 depth；停文件复用 FILL_STOP_REL——stallFaces 体内不许出现第二处 ready 计数', (function () {
    const faceStart = auditSrc.indexOf('function stallFaces(q)');
    const faceZone = auditSrc.slice(faceStart, auditSrc.indexOf('function auditDecisionStall'));
    const srcm = /const FILL_KNIFE_HANDOVER_RE = \/([^;]+)\/;/.exec(auditSrc);
    return faceZone.length > 100
      && !!srcm && srcm[1] === '把数[=:：]([0-9]+)'
      && faceZone.indexOf('FILL_KNIFE_NOTE_RE.exec(note)') >= 0
      && faceZone.indexOf('FILL_KNIFE_HANDOVER_RE.exec(roundText)') >= 0
      && faceZone.indexOf('core.readyDraftReadout(ROOT, q).depth') >= 0
      && faceZone.indexOf('FILL_STOP_REL') >= 0
      && faceZone.indexOf("'ready'") < 0
      && ibtCoreSrc.indexOf('let depth = 0;') >= 0
      && ibtCoreSrc.indexOf('return { gaps: gaps, notes: notes, depth: depth };') >= 0;
  })());
  pass('S104 纯度（与 A19 的 fillZeroVerdict 同形）：stallVerdict 不吃盘不吃钟，体内零 fs／readJson／existsSync／Date.now，三面读数只从形参进', (function () {
    const vZone = auditSrc.slice(auditSrc.indexOf('function stallVerdict(hits, faces)'), auditSrc.indexOf('function stallFaces(q)'));
    return vZone.length > 200 && !/fs\./.test(vZone) && !/readJson/.test(vZone)
      && !/existsSync/.test(vZone) && !/Date\.now/.test(vZone);
  })());
  pass('!/const STALL_DEPTH_MIN = 0;/ 深度阈写成 0＝永远成立（反锁①：阈值退化成恒真必须红）',
    !/const STALL_DEPTH_MIN = 0;/.test(auditSrc));
  pass("!/if \\(hits\\.length\\) red\\('A18 等裁', hits\\.join/ 命中不许改回只看稿龄那一形（反锁②：删掉把数或停文件任一，旧串就复现）",
    !/if \(hits\.length\) red\('A18 等裁', hits\.join/.test(auditSrc));
  pass('!/const STALL_MIN = (2[4-9][0-9]|[3-9][0-9][0-9]|[0-9]{4,});/ 稿龄阈不许抬到 240／480 那种"让它别响"的数（反锁③）',
    !/const STALL_MIN = (2[4-9][0-9]|[3-9][0-9][0-9]|[0-9]{4,});/.test(auditSrc));
  pass('S105 A18 整枚不许摘：主调度仍调 auditDecisionStall()，且两支出口（red 与 warn）各一处、判据本体 stallVerdict 只此一家（定义一枚＋调用两处＝audit 一支与套件一支）',
    /auditDecisionStall\(\);/.test(auditSrc)
      && (auditSrc.match(/function stallVerdict\(hits, faces\) \{/g) || []).length === 1
      && (auditSrc.match(/stallVerdict\(hits, stallFaces\(q\)\)/g) || []).length === 1);
  const fillStart = auditSrc.indexOf('const FILL_REMAIN_MIN');
  const fillEnd = auditSrc.indexOf('function main()');
  const fillZone = fillStart < 0 ? '' : auditSrc.slice(fillStart, fillEnd);
  pass('S72 一轮吃满阈值钉在 15',
    aw.FILL_REMAIN_MIN === 15 && /const FILL_REMAIN_MIN = 15;/.test(fillZone)
      && fillZone.indexOf('Infinity') < 0
      && !/>\s*60/.test(fillZone)
      && fillZone.indexOf('queue-state') < 0);
  const a19 = auditSrc.slice(auditSrc.indexOf('function auditRoundFill'), fillEnd);
  pass('S73 吃满那一枝走红，不降成注记',
    /red\('A19 一轮吃满'/.test(a19) && a19.indexOf('[NOTE]') < 0
      && /if \(r\.kind === 'red'\)/.test(a19));
  pass('S74 main 真叫了这一格（只定义不调用＝判据永不触发，本窗返修时就这么丢过一次）',
    /auditRoundFill\(\);/.test(auditSrc)
      && auditSrc.indexOf('  auditRoundFill();') > auditSrc.indexOf('function auditRoundFill'));
  /* 返修 1 裁形＝可派面并进 `zero` 那枚对象（形②）：取数口仍是 `fillZeroFaces()` 现成那一枚（`core.waitingForWriter`，与 A4 同一家），
     调用点 `roundFillJudge(note, roundText, fillZeroFaces())` 一字不改＝不留第二本账；夹具因此一律传对象，不再传裸数字。 */
  const ZD = function (d) { return { stopFile: false, dispatchable: d }; };
  pass('S75 夹具（把数制，可派面走 zero 那枚对象）：同一面取同一对＝remaining=20 把数=1 且可派面>0 必红、remaining=5 必绿、把数=2 仍红（未满 3）、把数=3 满而绿、可派面=0 那拍不红、可派面取不到＝NA 只警、note 那面不跨面、两面都不成对只警、旧段不进最近一轮', (function () {
    const hot = aw.roundFillJudge('', 'remaining=20min 把数=1', ZD(1));
    const cool = aw.roundFillJudge('', 'remaining=5min 把数=1', ZD(1));
    const edge = aw.roundFillJudge('', 'remaining=15min 把数：1', ZD(3));
    const two = aw.roundFillJudge('', 'remaining=20min 把数=2', ZD(1));
    const cap = aw.roundFillJudge('', 'remaining=20min 把数=3', ZD(5));
    const noWork = aw.roundFillJudge('', 'remaining=20min 把数=1', ZD(0));
    const noDisp = aw.roundFillJudge('', 'remaining=20min 把数=1', ZD(null));
    const miss = aw.roundFillJudge('开锁:X', '本轮没有那两个字面', ZD(1));
    const cross = aw.roundFillJudge('开工:CUTGUARD-575-INTO-PREFLIGHT remaining=38min 起第2把',
      '## 本轮产出（2026-11-04 15:49，托管 146 轮\nremaining=51min 把数=1', ZD(1));
    const onNote = aw.roundFillJudge('开工:A17-DESC-EXEMPT remaining=51min 起第1把', 'remaining=51min 把数=2', ZD(1));
    const md = [
      '## 本轮产出（2099-01-01 00:00–00:10，托管 1 轮',
      'remaining=9min',
      '## 本轮产出（2099-01-01 01:00–01:10，托管 0 轮',
      'remaining=20min 把数=1'
    ].join('\n');
    const slice = aw.latestRoundText(md);
    const judged = aw.roundFillJudge('', slice, ZD(1));
    return hot.kind === 'red' && hot.remaining === 20 && hot.knives === 1 && hot.face === '交接最近一段' && hot.dispatchable === 1
      && cool.kind === 'ok' && cool.remaining === 5 && cool.knives === 1
      && edge.kind === 'red' && edge.knives === 1
      && two.kind === 'red' && two.knives === 2 && aw.FILL_KNIFE_CAP === 3
      && cap.kind === 'ok' && cap.knives === 3
      && noWork.kind === 'ok' && noWork.dispatchable === 0
      && noDisp.kind === 'warn' && String(noDisp.missing).indexOf('NA(可派面取不到') === 0
      && miss.kind === 'warn' && String(miss.missing).indexOf('NA(') === 0
      && cross.kind === 'red' && cross.remaining === 38 && cross.knives === 2 && cross.face === 'note'
      && onNote.kind === 'red' && onNote.remaining === 51 && onNote.knives === 1 && onNote.face === 'note'
      && judged.kind === 'warn' && judged.missing.indexOf('NA(') === 0
      && slice.indexOf('01:00') < 0;
  })());
  pass('!/FILL_REMAIN_MIN\\s*=\\s*Infinity/ 一轮吃满阈值不许写成无上限', !/FILL_REMAIN_MIN\s*=\s*Infinity/.test(auditSrc));
  pass('!/\\[NOTE\\] 一轮吃满/ 吃满红不许降成注记', a19.indexOf('[NOTE]') < 0);
  pass('!/blob 跨面拼 pair/ 取数不许把 note 与交接拼成一串各取首个命中',
    !/const blob = String\(note/.test(auditSrc) && /FILL_KNIFE_NOTE_RE/.test(fillZone)
      && /FILL_KNIFE_HANDOVER_RE/.test(fillZone));
  pass('!/这一格不许加环境变量或 force 开关、不许写成恒不触发',
    !/process\.env/.test(fillZone) && !/--force/.test(fillZone) && !/if \(false/.test(fillZone));

  /* ROUND-ZERO-KNIFE-CATCH（题面＝docs/wip/_派单-ROUND-ZERO-KNIFE-CATCH-2026-11-04.txt §二／§三／§四）
     必改字面逐字在此一行：fillZeroVerdict／fillZeroRedText／FILL_ZERO_REASON_RE／FILL_ZERO_FAKE_RE／redZero／零起刀原因／本轮零起刀：开锁／pair.knives === 0／fillZeroFaces／roundFillJudge／core.waitingForWriter／readLockTime／NA(开锁时刻)／FILL_STOP_REL／dispatchable
     禁止岔路逐字在此一行：if (!pair.knives)／warn('A19 一轮吃满', fillZeroRedText／NOTE 挨着零起刀／FILL_REMAIN_MIN = 16／A20 一轮吃满／FILL_ZERO_FAKE_RE 少一枚／红语两处各写一份 */
  const ZERO_HOT = { stopFile: false, dispatchable: 3, lockOpenAt: '2026-11-04 20:29:02', currentItem: 'TOKEN-METER', itemStatus: 'waiting-writer' };
  const za = aw.roundFillJudge('', 'remaining=45min 把数=0', ZERO_HOT);
  const zb = aw.roundFillJudge('', 'remaining=8min 把数=0', ZERO_HOT);
  const zc = aw.roundFillJudge('', 'remaining=45min 把数=0', { stopFile: true, dispatchable: 3 });
  const zc2 = aw.roundFillJudge('', 'remaining=45min 把数=0', { stopFile: false, dispatchable: 0 });
  const zd = aw.roundFillJudge('', 'remaining=38min 把数=1', { stopFile: false, dispatchable: 2 });
  const ze = aw.roundFillJudge('', 'remaining=45min 把数=0\n零起刀原因：13 把 ready 全被门2 census 挡回，逐把现跑凭据见下段', ZERO_HOT);
  const zf = aw.roundFillJudge('', 'remaining=45min 把数=0\n零起刀原因：本轮只做 152 轮欠账补签与别窗稿验收', ZERO_HOT);
  pass('S88 夹具 (a)＝把数=0＋remaining=45＋无停文件＋可切面 3 条＋没写零起刀原因格 ⇒ 必须红（kind=redZero，三面读数原样带出）',
    za.kind === 'redZero' && za.knives === 0 && za.remaining === 45
      && za.lockOpenAt === '2026-11-04 20:29:02' && za.currentItem === 'TOKEN-METER' && za.itemStatus === 'waiting-writer');
  pass('S89 红语逐字＝「本轮零起刀：开锁 <时刻>／remaining=<N>min／当前项 <id>／该条目状态 <st>」，且 fillZeroRedText 是这一句唯一出处（auditRoundFill 也走它）',
    aw.fillZeroRedText(za) === '本轮零起刀：开锁 2026-11-04 20:29:02／remaining=45min／当前项 TOKEN-METER／该条目状态 waiting-writer'
      && /red\('A19 一轮吃满', fillZeroRedText\(r\)/.test(a19)
      && auditSrc.indexOf('function fillZeroRedText') >= 0
      && auditSrc.indexOf('function fillZeroRedText') === auditSrc.lastIndexOf('function fillZeroRedText'));
  pass('S90 夹具 (b)＝把数=0＋remaining=8 ⇒ 绿（预算不够老实收那一支不动），且逐字点名豁免来源',
    zb.kind === 'ok' && /预算不够老实收/.test(zb.exempt) && /remaining=8min/.test(zb.exempt) && /＜15min/.test(zb.exempt));
  pass('S91 夹具 (c)＝把数=0＋remaining=45＋停文件在盘 ⇒ 绿且逐字点名「停文件在盘（docs/wip/_托管停.txt）」；可切面 0 条另点名「队列可切面为空」',
    zc.kind === 'ok' && zc.exempt.indexOf('停文件在盘（docs/wip/_托管停.txt）') === 0
      && zc2.kind === 'ok' && zc2.exempt.indexOf('队列可切面为空') === 0);
  pass('S92 夹具 (d)＝把数=1＋remaining=38＋可派面=2 ⇒ 仍红（现网 151 轮那一形不许被这次改动洗掉＝回归反证；ROUND-CAP-3-KNIVES 换轴后这一支多带一枚可派面实参，判红方向一字未改）',
    zd.kind === 'red' && zd.knives === 1 && zd.remaining === 38 && zd.dispatchable === 2);
  pass('S93 原因格两形：真原因 ⇒ 绿并逐字回抄那一行；只写补签／验收／派生重刷 ⇒ 仍红且把假豁免正文带进 fake（题面 §三 反锁③）',
    ze.kind === 'ok' && ze.exempt.indexOf('本轮已写零起刀原因格') === 0 && ze.exempt.indexOf('census') > 0
      && zf.kind === 'redZero' && /补签/.test(zf.fake) && /验收/.test(zf.fake));
  pass('S94 现网 153 轮那段真文本喂进去必须判红（把数=0／remaining=53min、段内没有「零起刀原因：」行＝题面 §一.1 那一形）', (function () {
    const seg = '## 本轮产出（2026-11-04 20:29–20:38，托管 153 轮＝**零起刀**；把数=0／尝试=13（逐把现跑三形）／挡回=13\n'
      + '- **②取件面**＝现读 remaining=53min，13 把 ready 逐把现跑三形全挡回\n';
    const j = aw.roundFillJudge('', seg, ZERO_HOT);
    return j.kind === 'redZero' && j.knives === 0 && j.remaining === 53 && j.round === '153' && j.face === '交接最近一段';
  })());
  pass('S95 原因格只认 FILL_ZERO_REASON_RE 那一枚字面形（行首列表符可有、两种冒号、正文不许空），导出的正则与判据本体同一家',
    aw.FILL_ZERO_REASON_RE.test('零起刀原因：13 把 ready 全被门2 挡回')
      && aw.FILL_ZERO_REASON_RE.test('- 零起刀原因：真原因正文')
      && aw.FILL_ZERO_REASON_RE.test('* 零起刀原因: 半角冒号那一形')
      && !aw.FILL_ZERO_REASON_RE.test('零起刀原因：') && /const FILL_ZERO_REASON_RE = /.test(fillZone));
  pass('S96 三面真接进落笔：auditRoundFill 必须把 fillZeroFaces() 现取的三面喂给 roundFillJudge（只定义不接线＝第三态永不承重，与 S74 同形）',
    /const r = roundFillJudge\(note, roundText, fillZeroFaces\(\)\)/.test(a19) && /function fillZeroFaces\(\) \{/.test(fillZone));
  pass('!/if (!pair.knives)/ 把数=0 不许当「读数缺失」跳过：必须有显式那一枝，且不许出现把 0 折成假值的写法（题面 §三 反锁①）',
    /if \(pair\.knives === 0\) return fillZeroVerdict/.test(fillZone)
      && !/if \(!pair\.knives\)/.test(fillZone) && !/pair\.knives \|\|/.test(fillZone)
      && !/Number\(kn\[1\]\) \|\|/.test(fillZone));
  pass("!/warn\('A19 一轮吃满', fillZeroRedText/ 零起刀那枚红不许降级成只警或注记（与 A18 同形反锁＝题面 §三 反锁②）",
    !/warn\('A19 一轮吃满', fillZeroRedText/.test(auditSrc) && !/NOTE.{0,12}零起刀/.test(a19)
      && /red\('A19 一轮吃满', fillZeroRedText\(r\)/.test(a19));
  pass('!/FILL_ZERO_FAKE_RE 里少一枚/ 补签／验收／派生重刷三枚逐字都在那条假豁免正则里，且判定处真用它',
    /FILL_ZERO_FAKE_RE = \/补签\|验收\|派生重刷\//.test(fillZone) && /FILL_ZERO_FAKE_RE\.test\(rm\[1\]\)/.test(fillZone));
  pass('!/阈值或编号顺手改/ 阈值 15 与编号 A19 一格不动（本刀只补第三态，不许顺手动前两态的松紧）',
    /const FILL_REMAIN_MIN = 15;/.test(fillZone) && auditSrc.indexOf('A19 一轮吃满') >= 0
      && !/A2[0-9] 一轮吃满/.test(auditSrc) && !/A1[0-8] 一轮吃满/.test(auditSrc));
  pass('!/红语两处各写一份/ 「本轮零起刀」只在 fillZeroRedText 里成形，audit 侧只调用不重打',
    (auditSrc.match(/本轮零起刀：开锁/g) || []).length === 1 && /return '本轮零起刀：开锁 /.test(auditSrc));
  /* ── ROUND-CLOCK-EVENT（规范 §4.2-727；题面＝docs/wip/_派单-ROUND-CLOCK-EVENT-2026-11-04.txt §二／§三／§四／§四·补）
     必改字面逐字在此留一行：roundVerdict(elapsed, opts)／currentItem(txt)／HARD_STALE_MIN／wrapUp／hardStaleMin；
     ROUND-CAP-3-KNIVES 追加：const KNIFE_CAP = 3;／const LIMIT_MIN = 150;／const NEW_KNIFE_MIN = 150;／function readKnifeCount／newKnifeAllowed／MANAGED_HB／knives=NA／把数[=:：]([0-9]+)／
     roundMin > 150／阈值 150／FILL_KNIFE_CAP／roundFillJudge(note, roundText, zero) 的 zero.dispatchable／3 把满即收尾，钟只兜底；
     roundMin > 150 那一枝同时禁 `roundMin > 60)`；另登记：knives < KNIFE_CAP／core.waitingForWriter／KNIFE_CAP 被写大或写死成无上限；
     禁止岔路逐字：newKnifeAllowed = !stopFile && elapsed <／pair.knives === 1／45 分钟后不再起新刀 ── */
  const RC = require('../../scripts/tenonrail-round-clock.cjs');
  const STOPPATH = 'docs/wip/_托管停.txt';
  const dueA = RC.roundVerdict(160, { stopFile: false, current: '当前项: TOKEN-METER', stopPath: STOPPATH, knives: 1 });
  const stopB = RC.roundVerdict(30, { stopFile: false, current: '当前项: 无（待认领）', stopPath: STOPPATH });
  const stopB2 = RC.roundVerdict(30, { stopFile: false, current: '托管锁（本轮）\n本轮开锁时间: 2026-11-04 18:27:32', stopPath: STOPPATH });
  const stopC = RC.roundVerdict(5, { stopFile: true, current: '当前项: TOKEN-METER', stopPath: STOPPATH, knives: 1 });
  const verdictZone = clockSrc.slice(clockSrc.indexOf('function roundVerdict'), clockSrc.indexOf('function main'));
  pass('S76 判据本体在册且只此一家：roundVerdict(elapsed, opts) 两形参、currentItem(txt) 一形参、四枚常量按本刀换轴（LIMIT_MIN=150／NEW_KNIFE_MIN=150／KNIFE_CAP=3／HARD_STALE_MIN=90 一格没动）',
    /function roundVerdict\(elapsed, opts\) \{/.test(clockSrc) && RC.roundVerdict.length === 2
      && /function currentItem\(txt\) \{/.test(clockSrc) && RC.currentItem.length === 1
      && RC.LIMIT_MIN === 150 && RC.NEW_KNIFE_MIN === 150 && RC.KNIFE_CAP === 3 && RC.HARD_STALE_MIN === 90
      && clockSrc.indexOf('function roundVerdict') === clockSrc.lastIndexOf('function roundVerdict')
      && verdictZone.indexOf('fs.') < 0);
  pass('S77 夹具 A＝已满 150 分钟兜底线且有在切件 ⇒ decision=CONTINUE 且 wrapUp=DUE，reason 逐字＝「已满 150 分钟（兜底）但当前项在切（当前项: TOKEN-METER）⇒ 切完并签锁再收」',
    dueA.decision === 'CONTINUE' && dueA.wrapUp === 'DUE'
      && dueA.reason === '已满 150 分钟（兜底）但当前项在切（当前项: TOKEN-METER）⇒ 切完并签锁再收');
  pass('S78 夹具 B＝当前项为空（含「无（待认领）」／「无」／整行缺失）⇒ 一律 STOP；有件 id 时判非空',
    stopB.decision === 'STOP' && stopB2.decision === 'STOP' && stopB.wrapUp === 'NONE'
      && RC.currentItem('当前项: 无').idle === true && RC.currentItem('当前项: ').idle === true
      && RC.currentItem('当前项: TOKEN-METER').idle === false && RC.currentItem('当前项：TOKEN-METER').id === 'TOKEN-METER');
  pass('S79 夹具 C＝停文件在＋有在切件＋只跑 5 分钟 ⇒ STOP（停文件是唯一与时间无关的硬停，无条件优先于其余两手）',
    stopC.decision === 'STOP' && stopC.wrapUp === 'NONE' && stopC.reason === '停文件存在（' + STOPPATH + '）');
  pass('S80 remaining 只是软线余额、不是停令：A 案 remaining=-10 而 decision 仍 CONTINUE；C 案 remaining=55 而 decision STOP（余额与停手脱钩）',
    dueA.remaining === -10 && dueA.decision === 'CONTINUE' && stopC.remaining === 145);
  pass('S81 形一＝把数为主、钟不再压线：knives=2 而 elapsed=70min ⇒ newKnifeAllowed=true 且 wrapUp=NONE（旧形这一拍会判 STOP，这条正面钉住换轴）',
    RC.roundVerdict(70, { current: '当前项: X', knives: 2, stopPath: STOPPATH }).newKnifeAllowed === true
      && RC.roundVerdict(70, { current: '当前项: X', knives: 2, stopPath: STOPPATH }).wrapUp === 'NONE'
      && RC.roundVerdict(70, { current: '当前项: X', knives: 2, stopPath: STOPPATH }).knifeCap === 3);
  pass('S81b 形二＝把数满即停：knives=3 而 elapsed=20min ⇒ newKnifeAllowed=false 且 reason 逐字带 knifeCap=3（距今 20min 也照样不起第四把）', (function () {
    const v = RC.roundVerdict(20, { current: '当前项: X', knives: 3, stopPath: STOPPATH });
    return v.newKnifeAllowed === false && v.newKnifeReason.indexOf('knifeCap=3') >= 0
      && v.newKnifeReason.indexOf('把数=3 已满') === 0 && v.decision === 'CONTINUE' && v.wrapUp === 'NONE';
  })());
  pass('S81c 形三＝读不出把数按 NA 放行：knives=NA 且 elapsed=200min ⇒ newKnifeAllowed=true，reason 逐字点名"不许退回按 elapsed 判"，同拍 elapsed 只报数', (function () {
    const v = RC.roundVerdict(200, { current: '当前项: X', knives: null, stopPath: STOPPATH });
    return v.knives === 'NA' && v.newKnifeAllowed === true
      && v.newKnifeReason.indexOf('不许退回按 elapsed 判') >= 0
      && v.newKnifeReason.indexOf('elapsed=200min 只报数') >= 0;
  })());
  pass('S81d 停文件仍第一只手：knives=1＋停文件在 ⇒ newKnifeAllowed=false 且 decision=STOP（刀数制没把停文件那一只手挪位）',
    stopC.newKnifeAllowed === false && stopC.decision === 'STOP');
  pass('S81e 把数取数口只此一家：readKnifeCount 读 docs/wip/_判活-managed.json 的 note，正则与体检 A19 那枚同源（.source 逐字等），读不出＝null', (function () {
    const dir = fs.mkdtempSync(require('os').tmpdir() + '/tenonrail-rcap-');
    const hit = dir + '/hb.json';
    fs.writeFileSync(hit, JSON.stringify({ note: '收尾:X 把数=2未闭合' }), 'utf8');
    const hit2 = dir + '/hb2.json';
    fs.writeFileSync(hit2, JSON.stringify({ note: '收尾:X 把数：2' }), 'utf8');
    const na = dir + '/hb3.json';
    fs.writeFileSync(na, JSON.stringify({ note: '长操作:clean:起' }), 'utf8');
    const gone = dir + '/nosuch.json';
    const out = RC.readKnifeCount(hit) === 2 && RC.readKnifeCount(hit2) === 2
      && RC.readKnifeCount(na) === null && RC.readKnifeCount(gone) === null
      && (function () { const HBREL = 'docs/wip/_判活-managed.json'; const got = RC.MANAGED_HB.replace(/\\/g, '/'); return got.slice(-HBREL.length) === HBREL; })()
      && RC.KNIFE_NOTE_RE.source === aw.FILL_KNIFE_HANDOVER_RE.source
      && clockSrc.indexOf('function readKnifeCount') < clockSrc.indexOf('function roundVerdict')
      && clockSrc.slice(clockSrc.indexOf('function roundVerdict'), clockSrc.indexOf('function main')).indexOf('readKnifeCount') < 0;
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (eCl) {}
    return out;
  })());
  pass('S82 病根那一枝真没了：60—130 每一分钟、带着在切件都判 CONTINUE 且 wrapUp=DUE（一枚 STOP 都不许出现）', (function () {
    for (let e = 150; e <= 220; e++) {
      const v = RC.roundVerdict(e, { current: '当前项: DIFFCHECK-POSTTREE', knives: 1, stopPath: STOPPATH });
      if (v.decision !== 'CONTINUE' || v.wrapUp !== 'DUE') return false;
    }
    return true;
  })());
  pass('S83 hardStaleMin=90 只报数不参与判决：verdict(120) 仍 CONTINUE，且判据本体里既不读 HARD_STALE_MIN 也不碰盘（时间只从形参进）',
    RC.roundVerdict(120, { current: '当前项: X', knives: 1, stopPath: STOPPATH }).decision === 'CONTINUE'
      && verdictZone.indexOf('HARD_STALE_MIN') < 0 && !/elapsed >= HARD_STALE_MIN/.test(clockSrc));
  pass('S84 wrapUp 不是提了不用：json 组装格与文本行都真打印它，hardStaleMin 也随 json 出（读侧拿不到＝等于没改）',
    /wrapUp: v\.wrapUp/.test(clockSrc) && /'decision=' \+ v\.decision \+ ' wrapUp='/.test(clockSrc)
      && /hardStaleMin: HARD_STALE_MIN/.test(clockSrc));
  const pfSrc = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-knife-postflight.cjs'), 'utf8');
  pass('S85 R4 兜底不许退：区间取证不成立且本刀面仍有红 ⇒ 先按红件重跑再判，那一枝逐字仍在（★155 轮 POSTFLIGHT-CLEAN-HEADFACE 把「两枚 head 相等」换成区间取证，这一枚随新形改钉＝字面跟判轴走、牙齿只加不减：分支与 refreshFails 两支都要在）',
    /if \(!rg\.ok && sc\.blocking\.length\)/.test(pfSrc) && /refreshFails\(clean\.fail\)/.test(pfSrc));
  pass('S86 R3 兜底：轮时钟里不许出现「按锁龄判死」（mtime 参与判决＝活轮被当死轮删，两轮并切正是取消硬停新开的口）',
    !/fs\.statSync\(LOCK\)\.mtimeMs/.test(clockSrc) && verdictZone.indexOf('mtimeMs') < 0
      && clockSrc.indexOf('const stop = fs.existsSync(STOP);') >= 0);
  pass('!/LIMIT_MIN\\s*=\\s*(Infinity|999|1e9)/ 兜底线不许写成「永远不到点」（数值随本刀抬到 150，但不许写成无上限）',
    !/LIMIT_MIN\s*=\s*(Infinity|999|1e9)/.test(clockSrc));
  pass('!/旧钟线 45 与 60 回潮/ 把 NEW_KNIFE_MIN／LIMIT_MIN 改回 45 与 60＝形一（knives=2 而 elapsed=70 要 ALLOW）当场红，这一格把那条退路钉死',
    !/const NEW_KNIFE_MIN = 45;/.test(clockSrc) && !/const LIMIT_MIN = 60;/.test(clockSrc)
      && !/newKnifeAllowed = !stopFile && elapsed </.test(clockSrc)
      && RC.roundVerdict(70, { current: '当前项: X', knives: 2, stopPath: STOPPATH }).newKnifeAllowed === true);
  pass('S81f 旧形四枚正文级反锁：A2 阈值回 60／A19 回到只认把数=1／提示词回到 45 分钟那句／轮时钟回到按 elapsed 压线——任一回潮当场红',
    !/roundMin > 60\)/.test(auditSrc) && !/pair\.knives === 1/.test(auditSrc)
      && !/45 分钟后不再起新刀/.test(promptSrc) && !/newKnifeAllowed = !stopFile && elapsed </.test(clockSrc));
  pass('!/KNIFE_CAP 被写大或写死成无上限/ 一轮 3 把是唯一上界（只许 3，改 4／Infinity／0 都红）',
    /const KNIFE_CAP = 3;/.test(clockSrc) && !/const KNIFE_CAP = (0|[4-9]|Infinity)/.test(clockSrc)
      && !/const KNIFE_CAP = 3;[\\s\\S]{0,80}const KNIFE_CAP = /.test(clockSrc)
      && /const FILL_KNIFE_CAP = 3;/.test(auditSrc) && !/FILL_KNIFE_CAP = (0|[4-9]|Infinity)/.test(auditSrc));
  /* ── ROUND-CAP-3-KNIVES 返修 1（票 §二.B／§三 新加）：提示词两枚后语字面必须"真读进套件"，
     而零起刀那一支的位置也必须有牙——这次真的漂过（`1dba316c` 把二参换成三参后，本稿旧块打不上）。
     号段说明：本窗现读最大号 S96，但同盘另有一把已 ready 未落刀的 `WATCHDOG-STOP-FACE-EVIDENCE` 占用 S97—S122
     ⇒ 本刀续编从 S123 起，谁先落都不撞号；若那把最终不落，这里留一个无害的号洞，不为补洞去改别人的稿。 ── */
  pass('S123 提示词那两枚后语逐字在盘且真读进断言（票 §二.B 治红 3／红 4）＝「3 把满即收尾，钟只兜底」与「兜底那条 150 分钟也从「本轮开锁时间」起算」都在「一轮吃满窗口」那一节内', (function () {
    const sec = promptSrc.slice(promptSrc.indexOf('一轮吃满窗口'));
    const a = '3 把满即收尾，钟只兜底';
    const b = '兜底那条 150 分钟也从「本轮开锁时间」起算';
    return sec.length > 40 && sec.indexOf(a) >= 0 && sec.indexOf(b) >= 0
      && promptSrc.indexOf(a) === promptSrc.lastIndexOf(a) && promptSrc.indexOf(b) === promptSrc.lastIndexOf(b);
  })());
  pass('S124 零起刀那一支的位置与内容都还在（票 §三 新加反锁＝这次真的会漂）：`pair.knives === 0` 必须出现在「未满 3 把」那一支之前，且 fillZeroVerdict 在判据本体里只被这一处调用',
    auditSrc.indexOf('pair.knives === 0') >= 0 && auditSrc.indexOf('pair.knives < FILL_KNIFE_CAP') > auditSrc.indexOf('pair.knives === 0')
      && auditSrc.indexOf('return fillZeroVerdict(pair, t, zero);') >= 0
      && (auditSrc.match(/return fillZeroVerdict\(/g) || []).length === 1
      && /if \(pair\.remaining >= FILL_REMAIN_MIN && pair\.knives < FILL_KNIFE_CAP && disp > 0\)/.test(auditSrc));
  pass('S125 可派面只一个取数口（§五 不许留第二本账）：判据本体 roundFillJudge 自己不碰盘、不 require core，取数只住 fillZeroFaces，调用点逐字仍是 roundFillJudge(note, roundText, fillZeroFaces())', (function () {
    const judgeZone = auditSrc.slice(auditSrc.indexOf('function roundFillJudge'), auditSrc.indexOf('function auditRoundFill'));
    const callSite = /const r = roundFillJudge\(note, roundText, fillZeroFaces\(\)\);/.test(auditSrc);
    return judgeZone.length > 300 && !/fs\.|readdirSync|readJson|waitingForWriter|require\(/.test(judgeZone)
      && (auditSrc.match(/waitNow = (q \? )?core\.waitingForWriter/g) || []).length === 2 && callSite;
  })());
  pass('S127 读不到＝null，不许把"读不到"写成既成事实：两枚取数口都不许出现 { status: 0, stdout: \'\' } 那种"退 0 且空输出"的假成功形，也不许把零起刀写成 !pair.knives 这种假判断（0 是假值＝那一支被吞；判语里只认 pair.knives === 0）',
    !/\{ status: 0, stdout: '' \}/.test(clockSrc) && !/\{ status: 0, stdout: '' \}/.test(auditSrc)
      && !/if \(!pair\.knives\)/.test(auditSrc) && !/if \(!knives\)/.test(clockSrc));
  pass('S126 返修 1 的锚自证（读活路那两枚改的件，§4.2-127 的"申报与实物相符"）：本体里三枚字面与提示词里两枚后语都在，且判据本体的现读行号与现网同源（不靠本票抄的旧行号）',
    auditSrc.indexOf('const FILL_KNIFE_HANDOVER_RE = /把数[=:：]([0-9]+)/;') >= 0
      && auditSrc.indexOf('function roundFillJudge(note, roundText, zero)') >= 0
      && auditSrc.indexOf('function fillZeroFaces()') >= 0
      && promptSrc.indexOf('3 把满即收尾，钟只兜底') >= 0
      && fs.readFileSync(path.join(root, 'scripts/tenonrail-round-clock.cjs'), 'utf8').indexOf('const KNIFE_CAP = 3;') >= 0);
  pass('!/旧形「elapsed >= LIMIT_MIN ⇒ decision STOP」回潮/ 到点当场停手＝本刀要治的那枚病',
    !/else if \(elapsed >= LIMIT_MIN\)[\s\S]{0,40}decision = 'STOP'/.test(clockSrc)
      && !/if \(elapsed >= LIMIT_MIN\)\s*\{\s*\n\s*decision = 'STOP'/.test(clockSrc));
  pass('!/空当前项判成 CONTINUE/ 那样永远收不了工（手上没活也不停手）',
    !/cur\.idle\)\s*\{[\s\S]{0,60}decision: 'CONTINUE'/.test(clockSrc));
  pass('!/有在切件判成 STOP/ 半截刀风险原样留着＝本刀等于没落',
    !/elapsed >= LIMIT_MIN[\s\S]{0,120}decision: 'STOP'/.test(clockSrc));
  const nrZone = clockSrc.indexOf("status: 'NO-ROUND-START'") < 0 ? ''
    : clockSrc.slice(clockSrc.indexOf("status: 'NO-ROUND-START'"), clockSrc.indexOf('const elapsed'));
  pass('S87 硬规则不退化：取不到「本轮开锁时间」仍是 NO-ROUND-START＋STOP＋退非零，不许回落锁 mtime 续命',
    clockSrc.indexOf("status: 'NO-ROUND-START'") >= 0 && /readLockTime\(LOCK, ROUND_KEY\)/.test(clockSrc)
      && /decision: 'STOP'/.test(nrZone) && /return 2/.test(nrZone) && /不许回落 mtime/.test(nrZone));

  const runwayZone = auditSrc.indexOf('function runwayMinutes') >= 0
    ? auditSrc.slice(auditSrc.indexOf('function runwayMinutes'), auditSrc.indexOf('function main()')) : '';
  pass('S88 跑道公式＝（可派＋在飞）×45÷名额：13 加 2、名额 4 小于 240，8 加 8、名额 3 正好 240 不红',
    typeof aw.runwayMinutes === 'function'
      && aw.runwayMinutes(13, 2, 4) === (13 + 2) * 45 / 4 && aw.runwayMinutes(13, 2, 4) < 4 * 60
      && aw.runwayMinutes(8, 8, 3) === 240);
  pass('S89 缺读数＝null：名额缺失、非整数、负数（含名额 0）都不许降级成 1 或当成 0 分钟',
    typeof aw.runwayMinutes === 'function'
      && aw.runwayMinutes(1, 1, null) === null && aw.runwayMinutes(-1, 0, 2) === null
      && aw.runwayMinutes(1, 1, 1.5) === null && aw.runwayMinutes(0, 0, 0) === null);
  pass('S90 ready 不计入可派也不计入在飞（夹具四条只认 waiting-writer 可派与 dispatched 在飞各一条）', (function () {
    if (typeof aw.runwayParts !== 'function') return false;
    const q = {
      dispatch_slots: 2,
      items: [
        { id: 'READY', status: 'ready', writer: 'pending', dispatch_prompt_file: 'scripts/tenonrail-workflow-audit.cjs' },
        { id: 'WAIT', status: 'waiting-writer', writer: 'pending', dispatch_prompt_file: 'scripts/tenonrail-workflow-audit.cjs' },
        { id: 'FLY', status: 'waiting-writer', writer: 'dispatched', writer_session: 'win-a' },
        { id: 'CUT', status: 'cutting', writer: 'dispatched', writer_session: 'win-b' }
      ]
    };
    const p = aw.runwayParts(root, q);
    return !!p && p.wait === 1 && p.flight === 1 && p.slots === 2;
  })());
  pass('S91 红语在位且 main 真叫了这一格（auditRunway(); 排在 auditDebt(); 之后、auditEscalate(); 之前）',
    auditSrc.indexOf("red('A16 跑道'") >= 0 && auditSrc.indexOf('请主窗补批') >= 0
      && auditSrc.indexOf('  auditRunway();') > auditSrc.indexOf('  auditDebt();')
      && auditSrc.indexOf('  auditRunway();') < auditSrc.indexOf('  auditEscalate();'));
  pass('S92 缺名额那一枝带「未登记」并把 slots<1 当缺读数（不许静默除以 1）',
    runwayZone.indexOf('未登记') >= 0 && runwayZone.indexOf('slots < 1') >= 0);
  /* S128（编号不按位置排，与 S91 同族）：A0 运行模式的「跳过名单」不许被悄悄加宽。
     声明件那一侧由 _int/_audit-mode-counterproof.cjs 六例行为反证守着（删件→红回来最有说服力）；
     这里守**代码**那一侧：跳过表是字面、只许 A1/A16、且不许被赋值改写。 */
  pass('S128 A0 跳过名单未放宽（main-window-direct 只许 A1/A16；三键口径与三条严判出口在位；跳过表不得被赋值）', (function () {
    const m = W.MODE_SKIP || {};
    const d = m['main-window-direct'] || {};
    return Object.keys(d).sort().join(',') === 'A1,A16'
      && Object.keys(m).sort().join(',') === 'main-window-direct,managed'
      && (W.RUN_MODE_KEYS || []).join(',') === 'mode,reason,since'
      && W.RUN_MODE_DEFAULT === 'managed'
      && auditSrc.indexOf('声明件缺或读不到') >= 0
      && auditSrc.indexOf('键集应恰好') >= 0
      && auditSrc.indexOf('不认识') >= 0
      && auditSrc.indexOf('since/reason 为空') >= 0
      && !/MODE_SKIP\[[^\]]*\]\s*=[^=]/.test(auditSrc);
  })());
  pass('防：!/slotCap(/ 跑道不许改用把未登记名额当成 1 的那一手（正则里那枚反斜杠是转义，朴素字面在这行标题里）', !/slotCap\(/.test(auditSrc));
  pass('防：!/mins <= 4 * 60/ 等于 240 分钟不许算短（写成 <= 就是判据放宽；正则里那枚反斜杠是转义）',
    !/mins <= 4 \* 60/.test(auditSrc) && /mins < 4 \* 60/.test(auditSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/process-watchdog', run: run };
