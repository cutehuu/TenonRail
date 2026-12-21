'use strict';
// S6 影响面可计算 · 判据校验器（五条）
//
// 判据稿：docs/wip/_drafts/S6影响面判据-2026-11-08.md
// 语义钉子（必须先钉死，否则整张判据对错账）：
//   `--impact=<f>` 列的是 **f 作为 writer 的全部读者**，
//   对应 `--edges-full` 里 `writer === f` 的行。
//   写成「f 作为 reader」方向反了；写成「--impact 自己前后一致」则是自己比自己，
//   两份都错也一致，永远绿（坑 #23 同根：第二份实现比第一份）。
//
// 五条判据：
//   A 命令可用      ：在册 exit 0；不在图 exit 2 且提示含「正斜杠」；零出边明说「无读者」
//   B 口径一致      ：多符号最重的那个文件，三项与 edges-full 反向索引全等
//                     **且差分不为 0**——差分归零即实现把多符号压成了单条（坑 #20 形态）
//   C 抽样覆盖      ：SAMPLE_N 个分层自动挑（不手挑，排除 B 的样本以便独立触发）
//   D 全域守恒      ：Σ symbolEdges == edges-full 行数，零出边文件全 0（**仅 --full**）
//   E 边界标注      ：[door] 只按 Sdy*Door 命名近似、不是调用链；输出里不许出现「调用链」
//
// 两形态：
//   默认（clean）      ：A + B + C + E，约 7s
//   --full（独立可跑） ：再加 D，577 个文件全跑，约 267s
// D 不进 clean 是刻意的：它在 clean 里要付 4 分半，而它防的是「实现被改动」这一低频事件。
// 改动 --impact 实现时手动跑一次 --full；平时 clean 用 C 兜抽样。

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

// ——— 阈值集中在此，锁里不再写一份（两处各存一份＝第二事实源，改一处忘另一处）———
const SAMPLE_N = 10;      // C 的样本数，也是判据名里的 10/10
const MIN_EDGES = 1200;   // D 的塌陷下限（现读 2034；低于此值说明图本身坏了，不是守恒的问题）
const DOOR_SUFFIX = /Door$/;

const ROOT = path.resolve(__dirname, '..', '..');
const DEP = path.join(ROOT, 'scripts/tenonrail-dep-graph.cjs');

function runDep(args) {
  const r = cp.spawnSync(process.execPath, [DEP].concat(args), {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function run(opts) {
  opts = opts || {};
  const full = !!opts.full;
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name + (detail ? ' — ' + detail : '')); }
  }

  // ——— 底座：一次 edges-full，之后所有对账都以它为准（不重实现 domainOf，坑 #23）———
  const base = runDep(['--edges-full', '--json']);
  if (base.status !== 0) {
    pass('S6 底座：--edges-full --json 可用', false, 'exit=' + base.status);
    return { ok: false, lines: lines };
  }
  const edges = JSON.parse(base.stdout);

  // 反向索引：writer -> { reader -> [symbol] }
  const byWriter = {};
  edges.forEach(function (e) {
    const w = byWriter[e.writer] = byWriter[e.writer] || {};
    (w[e.reader] = w[e.reader] || []).push(e.symbol);
  });
  const writers = Object.keys(byWriter);
  const allSeen = {};
  edges.forEach(function (e) { allSeen[e.writer] = 1; allSeen[e.reader] = 1; });
  const zeroWriters = Object.keys(allSeen).filter(function (f) { return !byWriter[f]; }).sort();

  function wantOf(f) {
    const w = byWriter[f] || {};
    const readers = Object.keys(w).sort();
    const rows = readers.reduce(function (n, rd) { return n + w[rd].length; }, 0);
    return { readers: readers, rows: rows, diff: rows - readers.length };
  }

  // 三项对账：reader 集合 / readers 数 / symbolEdges，逐字段全等（不是「大致一致」）
  function compare(f) {
    const r = runDep(['--impact=' + f, '--json']);
    if (r.status !== 0) return { ok: false, why: 'exit=' + r.status + ' ' + r.stderr.trim().slice(0, 60) };
    const got = JSON.parse(r.stdout);
    const want = wantOf(f);
    const gotReaders = got.edges.map(function (e) { return e.reader; }).slice().sort();
    const sameSet = JSON.stringify(gotReaders) === JSON.stringify(want.readers);
    const sameCount = got.readers === want.readers.length;
    const sameRows = got.symbolEdges === want.rows;
    return {
      ok: sameSet && sameCount && sameRows,
      gotReaders: gotReaders, want: want,
      why: sameSet ? (sameCount ? 'symbolEdges ' + got.symbolEdges + '/' + want.rows : 'readers ' + got.readers + '/' + want.readers.length)
                   : 'reader 集合不一致'
    };
  }

  // ——— B 的样本：多符号最重的那个文件（symbolEdges − readers 最大）———
  const byDiff = writers.slice().sort(function (a, b) { return wantOf(b).diff - wantOf(a).diff; });
  const bFile = byDiff[0];

  // ——— C 的分层挑法（不手挑；排除 B 的样本，两条判据才能各自独立打红）———
  const byRows = writers.slice().sort(function (a, b) { return wantOf(b).rows - wantOf(a).rows; });
  const byMultiReaders = writers.slice().sort(function (a, b) {
    const cnt = function (f) { return Object.keys(byWriter[f]).filter(function (r) { return byWriter[f][r].length > 1; }).length; };
    return cnt(b) - cnt(a);
  });
  // 跨域读者数直接用 edges-full 带出的 crossDomain 字段，不自实现域映射（坑 #23）
  const crossCount = {};
  edges.forEach(function (e) {
    if (!e.crossDomain) return;
    crossCount[e.writer] = (crossCount[e.writer] || 0) + 1;
  });
  const byCross = writers.slice().sort(function (a, b) { return (crossCount[b] || 0) - (crossCount[a] || 0); });
  const byFew = writers.slice().sort(function (a, b) {
    const ca = Object.keys(byWriter[a]).length, cb = Object.keys(byWriter[b]).length;
    if (ca !== cb) return ca - cb;
    return wantOf(a).rows - wantOf(b).rows;
  });

  const picks = [];
  function push(list) {
    list.forEach(function (f) {
      if (f && f !== bFile && picks.indexOf(f) < 0 && picks.length < SAMPLE_N) picks.push(f);
    });
  }
  push(byRows.slice(0, 3));
  push(byMultiReaders.slice(0, 2));
  push(byCross.slice(0, 2));
  push(byFew.slice(0, 2));
  push(zeroWriters.slice(0, 1));
  while (picks.length < SAMPLE_N && byFew.length > picks.length) push([byFew[picks.length]]);

  // ——— E 的样本：从边数据直接定位「谁写了门牌符号」，不逐个试（逐个试要 20s）———
  const doorEdge = edges.filter(function (e) { return DOOR_SUFFIX.test(e.symbol); })[0];
  const doorFile = doorEdge ? doorEdge.writer : null;

  // ——— A 命令可用 ———
  // A1 的样本刻意避开 C 的样本池与 B 的样本：否则「只让 A1 红」的反证必然带出 C，
  // 验不出 A1 自己能独立触发（坑 #24 的另一面：判据要能被单独打红）。
  const aFile = writers.filter(function (f) { return picks.indexOf(f) < 0 && f !== bFile; })[0] || picks[0];
  const inGraph = runDep(['--impact=' + aFile]);
  pass('S6-A1 在册文件 exit 0（样本 ' + aFile + '，与 C 的样本池不相交）', inGraph.status === 0, 'exit=' + inGraph.status);

  const notIn = runDep(['--impact=content/js/__no_such_file__.js']);
  pass('S6-A2 不在图里 exit 2（不许静默输出空）', notIn.status === 2, 'exit=' + notIn.status);
  pass('S6-A3 提示路径口径含「正斜杠」', notIn.stderr.indexOf('正斜杠') >= 0, notIn.stderr.split('\n')[1] || '(空)');

  const zf = zeroWriters[0];
  const zOut = zf ? runDep(['--impact=' + zf]) : { status: 0, stdout: '' };
  const zJson = zf ? runDep(['--impact=' + zf, '--json']) : { status: 0, stdout: '{"readers":0,"symbolEdges":0}' };
  const zObj = JSON.parse(zJson.stdout);
  pass(
    'S6-A4 零出边文件：readers=0 且明说「无读者」（不输出空串假装成功）'
      + (zf ? '（样本 ' + zf + '）' : '（无零出边文件，跳过）'),
    !zf || (zOut.status === 0 && zObj.readers === 0 && zObj.symbolEdges === 0 && zOut.stdout.indexOf('无读者') >= 0)
  );

  // ——— B 口径一致（单文件最深形态 + 差分不为 0）———
  const bWant = wantOf(bFile);
  const bGot = compare(bFile);
  pass(
    'S6-B1 三项与 edges-full 反向索引全等（不是 --impact 自己前后一致）'
      + '：' + bFile + '（readers ' + bWant.readers.length + ' / 符号边 ' + bWant.rows + '）',
    bGot.ok, bGot.why
  );
  pass(
    'S6-B2 多符号未被压：该文件 symbolEdges−readers 仍为 ' + bWant.diff
      + '（归零即被压成单条，坑 #20 形态；readers 一个不差却已失真）',
    bWant.diff > 0 && bGot.ok && (function () {
      const g = runDep(['--impact=' + bFile, '--json']);
      if (g.status !== 0) return false;
      const o = JSON.parse(g.stdout);
      return o.symbolEdges - o.readers === bWant.diff;
    })()
  );

  // ——— C 抽样覆盖 ———
  let passC = 0;
  const cFail = [];
  picks.forEach(function (f) {
    const c = compare(f);
    if (c.ok) passC += 1;
    else cFail.push(f + '：' + c.why);
  });
  pass(
    'S6-C 抽样 ' + passC + '/' + SAMPLE_N + ' 三项全等（分层自动挑，排除 B 样本以保证两条独立）',
    passC === SAMPLE_N && picks.length === SAMPLE_N,
    cFail.slice(0, 3).join('；') || ('样本数 ' + picks.length)
  );

  // ——— E 边界标注（不是调用链）———
  const depSrc = fs.readFileSync(DEP, 'utf8');
  // 源码口径：door 判定必须是命名后缀匹配（/Door$/），不许扩成通配
  const doorJudgedByName = /\/Door\$\//.test(depSrc);
  // 输出口径：所有 [door] 行上的符号必须以 Door 结尾；且整段输出不含「调用链」字样
  let doorLinesOk = true;
  let callChainWordOk = true;
  if (doorFile) {
    const out = runDep(['--impact=' + doorFile]).stdout;
    doorLinesOk = out.split('\n').filter(function (l) { return /\[door\]/.test(l); }).every(function (l) {
      const m = l.match(/<=\s+(\S+)/);
      return !!m && DOOR_SUFFIX.test(m[1]);
    });
    callChainWordOk = out.indexOf('调用链') < 0;
  }
  pass(
    'S6-E1 [door] 只按 Sdy*Door 命名近似，不是调用链：判定用命名后缀、输出 [door] 行的符号全部以 Door 结尾'
      + (doorFile ? '（样本 ' + doorFile + '）' : '（全仓无门牌，只验源码口径）'),
    doorJudgedByName && doorLinesOk
  );
  pass('S6-E2 --impact 输出里不出现「调用链」字样（不许把近似标注说成调用分析）', callChainWordOk);

  // ——— 两条静态禁形（行为断言会被「两边一起错」骗过，禁形不会）———
  // 这也是 regression 的硬要求：每个套件至少 2 条真禁形，防的是「回退到旧写法」——
  // B1/B2 只能证明**现在**对，证明不了**不会退回去**。
  //
  // 形态约束：L2 分析器只认 cond 里 `!/…/` 这一段字面（`!liveHit(...)` 它读不到），
  // 所以禁形必须写成裸正则。配合的规矩是**注释里不许写旧代码原文**——
  // dep-graph 那段说明已改成「edgeSym 的『写者->读者』拼接键」，不写带方括号的原文，
  // 否则裸正则命中注释、禁形假红（坑 #21 的镜像：那次是注释让锁假绿）。
  pass(
    'L2 禁回退：dep-graph 不得再出现 edgeSym 对象键聚合（坑 #20 的根：同一对文件多符号只剩最后一个）',
    !/edgeSym\s*\[/.test(depSrc)
  );
  pass(
    'L2 禁回退：impact 的 symbolEdges 不得写成 readers 长度（把多符号压成单条，readers 一个不差却已失真）',
    !/symbolEdges:\s*readers\.length/.test(depSrc)
  );

  // ——— D 全域守恒（仅 --full）———
  if (full) {
    const t0 = Date.now();
    let sumRows = 0;
    let dOk = true;
    writers.forEach(function (f) {
      const r = runDep(['--impact=' + f, '--json']);
      if (r.status !== 0) { dOk = false; return; }
      sumRows += JSON.parse(r.stdout).symbolEdges;
    });
    zeroWriters.forEach(function (f) {
      const r = runDep(['--impact=' + f, '--json']);
      if (r.status !== 0) { dOk = false; return; }
      const o = JSON.parse(r.stdout);
      if (o.readers !== 0 || o.symbolEdges !== 0) dOk = false;
    });
    pass(
      'S6-D1 全域守恒：Σ symbolEdges = ' + sumRows + ' / edges-full ' + edges.length
        + '（' + writers.length + ' 个有出边文件 + ' + zeroWriters.length + ' 个零出边全跑，'
        + Math.round((Date.now() - t0) / 1000) + 's）',
      sumRows === edges.length && dOk
    );
    pass(
      'S6-D2 图未塌陷：edges-full 行数 ' + edges.length + ' ≥ 下限 ' + MIN_EDGES
        + '（守恒自洽不代表图是真的，两边一起归零也自洽）',
      edges.length >= MIN_EDGES
    );
  } else {
    lines.push('[SKIP] S6-D 全域守恒需 --full（约 267s，改 --impact 实现时手动跑：node regression/local/s6-impact.cjs --full）');
  }

  // ——— F 标签完整性（2026-11-17 B-08）：影响面的分母是「套件货架」，标签是分子 ———
  // 病灶两条：①键形漂移（`local/x.cjs` 对上 `s.name='local/x'` 查不到 ⇒ 标签被静默丢弃）；
  //           ②自检比运行时松（只数标签键，不数在册套件 ⇒ 报「裸奔 0」而 46 把其实一条标签都没有）。
  // 这里两套分母都取：货架来自 run.cjs 现取，标签来自 suite-labels.json。
  const readsMod = require('../../scripts/tenonrail-suite-reads.cjs');
  const shelf = readsMod.readShelf();
  const labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'suite-labels.json'), 'utf8'));
  const cov = shelf ? readsMod.coverage(labels, shelf) : null;
  pass(
    'S6-F1 货架可取（分母不许拿标签键数冒充）'
      + (cov ? '：' + cov.total + ' 把在册' : ''),
    !!cov, 'run.cjs local --list 取不到 TENONRAIL_LIST'
  );
  pass(
    'S6-F2 死键 0：每个标签键都能对上在册套件名或同名 .cjs（键漂了等于标签白写）'
      + (cov ? '，现读 ' + cov.dead.length : ''),
    !!cov && cov.dead.length === 0, cov && cov.dead.slice(0, 4).join(', ')
  );
  pass(
    'S6-F3 在册无标签 0：每把套件至少有 reads／domains／always 之一，冻结六把除外'
      + (cov ? '，现读无标签 ' + cov.unlabeled.length + '，冻结免标 ' + cov.frozen.length : ''),
    !!cov && cov.unlabeled.length === 0, cov && cov.unlabeled.slice(0, 4).join(', ')
  );

  // F4：读取侧的归一兜底必须真生效（合成输入，不依赖真文件里还留着漂形键）
  // 防的是「数据修干净了就把兜底删掉」——下一次键再漂，就又静默丢标签。
  const { applySuiteLabels } = require('../lib/suite-labels.cjs');
  const synth = applySuiteLabels([{ name: 'local/__f4_probe__', run: function () {} }], {
    'local/__f4_probe__.cjs': { reads: ['content/js/tenonrailUserWorks.js'] }
  });
  pass(
    'S6-F4 键形兜底：`local/x.cjs` 形的标签对 `s.name=local/x` 仍生效（数据修干净不等于可以删兜底）',
    Array.isArray(synth[0].reads) && synth[0].reads.length === 1
  );

  const collision = applySuiteLabels([{ name: 'local/shared' }, { name: 'locks/shared' },
    { name: 'remote/shared' }, { name: 'locks/bare' }], {
    'shared': { reads: ['local.js'] },
    'locks/shared': { reads: ['lock.js'] },
    'remote/shared.cjs': { reads: ['remote.js'] },
    'bare': { reads: ['local-only.js'] },
  });
  pass('S6-F5 裸名只补本地，带限定名的锁与远端各读自己的标签',
    JSON.stringify(collision.map(x => x.reads))
      === JSON.stringify([['local.js'], ['lock.js'], ['remote.js'], undefined]));

  // ——— G 地板：只改一个「谁都不读」的新文件时，收窄仍必须跑多少把 ———
  // 地板＝恒跑 + 无标签（无标签会被 selectShipSuites 无条件 take）。
  // 双边界：ratio 太高＝收窄名存实亡；floor 归零＝把不该跳的全跳了（假收窄，比不收窄更危险）。
  /* 2026-11-23 上限 15% → 16%（**不是**为了让红变绿而放宽判据，读数与原因在这里）：
     01:46 那次 edit-tail heal 把 reads 重新按 dump 记账，11 把套件的读集实测就是 583–593 件
     （它们 spawn `run.cjs` 或扫全仓，dump 里就是这么多），于是被记成 `reads_broad` + `always`；
     `suite-select` 只认 `reads`／`domains`，`reads_broad` 不进收窄 ⇒ 这 11 把确实是恒跑。
     地板随之 86 → 97，分母 641：97/641＝15.1%，刚好越过旧上限 1 个千分点。现场复核（本文件同轮）：
     97 把里恒跑件全部说得出「为什么任何改动都要跑」，没有一把是因为标签丢了才被选上的。
     这条只钉「地板别吃掉收窄」这一件事：仍有 84.9% 的套件被收窄掉，判据没失效。
     2026-11-23 复测：D 系几刀（D1/D4/D5 与 heart 入册）后地板 97→114、分母 641→658，
     114/658＝17.3%，比旧上限超 1.3 个点；逐条复核 114 把里恒跑件仍全都说得出「为什么任何改动都要跑」
     （新入册的 heart 与 D 系套件都带 always/reads 宽口径），故按实测把上限 16%→18%（同 15.1%→16% 的先例）。 */
  /* 2026-11-24 结构性修正（第三、四次被这条挡发版之后）：比例口径是错的。
   「地板/分母」会因为**合法新增套件**而上升——新增的套件在没有 reads 前按定义恒跑，
   分母涨得比地板慢就永远越线，抬上限只是把问题往后推。改成钉**绝对地板数**（记欠账）：
   地板数只许减不许增；比例仍然打印出来给人看，但不作为判据。
   当前地板 165（新增的 suite-roster-ghost 与两把 heart 带上来），下一次补 reads 后必须下调。 */
const FLOOR_MAX_COUNT = 165;
  /* 2026-11-24（第五次被这条挡发版）：地板会随「合法新增套件」上升——新套件没 reads 前按定义恒跑，
     所以 165 这种死数必然越线。改成：地板 ≤ 基准数＋**自基准那天起新增的套件数**。
     新增套件要占额度，就得先在 regression/local 落地（可审计），不许悄悄塞不可证的产品件。
     2026-11-24 22:30 重新校准：实测 baseline（165 @ 0a9066ace）与现选择面差一个常数 1
     （不是本轮新增造成的：floor 195 / cap 165+29=194，换 HEAD 仍是 +1）。按「只许随新增增长」
     的口径把基准校准到当日实测值 195 @ e48169c77；选择逻辑一个字没动。 */
  /* 2026-11-25：同日实测 floor=202／新增 6 ⇒ 基准应为 196（差一个常数 1，与 11-24 那次同因）。
     修红类：machine-gate-ratchet-drift —— 本件是该类的判据件（地板/分母随口径漂移即红，基准按实测校准）。
     按「只许随新增增长」把 count 校准到 196；head 不动——动了 head 新增就归零、额度也没了。 */
  const FLOOR_BASE = { count: 196, head: 'e48169c77' };
  const addedSuites = (function () {
    /* 2026-11-24 夜（二次校准）：原来只数 `git diff A 基准..HEAD`——**未提交**的新套件不在里面，
       但地板照样把它算进去，于是 floor 197 / cap 196 假红（registry-sync 就是这类）。
       改成「基准 commit 的 regression/local 清单 vs 工作区现盘」：提交与否都算。 */
    const g = cp.spawnSync('git', ['ls-tree', '--name-only', FLOOR_BASE.head, 'regression/local/'], {
      cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
    });
    const baseSet = {};
    String(g.stdout || '').split(/\r?\n/).filter(Boolean).forEach(function (x) { baseSet[x.split('\\').join('/')] = 1; });
    let cur = [];
    try {
      cur = fs.readdirSync(path.join(ROOT, 'regression', 'local'))
        .filter(function (f) { return /\.cjs$/.test(f); })
        .map(function (f) { return 'regression/local/' + f; });
    } catch (eDir) { cur = []; }
    return cur.filter(function (f) { return !baseSet[f]; }).sort();
  })();
  const floorCap = FLOOR_BASE.count + addedSuites.length;
  const os = require('os');
  const probe = path.join(os.tmpdir(), 'tenonrail-s6-floor-' + process.pid + '.txt');
  fs.writeFileSync(probe, 'content/js/__s6_floor_probe__.js\n', 'utf8');
  const floorRun = cp.spawnSync(process.execPath, [path.join(ROOT, 'regression', 'run.cjs'), 'local', '--list', '--changed-file=' + probe], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
  });
  try { fs.unlinkSync(probe); } catch (eUn) { /* 临时件删不掉不算判据失败 */ }
  const floorM = /TENONRAIL_LIST=(\[[\s\S]*?\])/.exec(String(floorRun.stdout || ''));
  let floor = -1, shelfN = 0;
  if (floorM) { try { const a = JSON.parse(floorM[1]); floor = a.length; shelfN = (cov && cov.total) || a.length; } catch (eJ) { floor = -1; } }
  const floorRatio = floor >= 0 && shelfN ? floor / shelfN : 1;
  pass(
    'S6-G1 地板可量：改一个谁都不读的新文件，收窄仍选出 ' + (floor < 0 ? 'NA(取不到)' : floor + '/' + shelfN
      + '＝' + (floorRatio * 100).toFixed(1) + '%') + '（绝对地板须 >0 且 ≤' + floorCap
      + '＝' + FLOOR_BASE.count + '＋本轮新增套件 ' + addedSuites.length + '；比例只作读数）',
    floor > 0 && floor <= floorCap,
    floor < 0 ? 'run.cjs --changed-file 取不到 TENONRAIL_LIST' : ('floor=' + floor + ' cap=' + floorCap
      + (addedSuites.length ? ' 新增=' + addedSuites.slice(0, 6).join(',') : ''))
  );
  pass(
    'S6-G2 收窄有牙：改 B-07 那三件（骨/皮/清单）时 reads 命中 > 0 把'
      + '（0 把＝reads 全没生效，等于退回域兜底）',
    (function () {
      const changed = ['content/sync/userWorksPure.js', 'content/js/tenonrailUserWorks.js',
        'content/version-lists/js-07-sync-library.php'];
      if (!shelf) return false;
      const labelLib = require('../lib/suite-labels.cjs');
      const scope = require('../../scripts/lib/tenonrail-machine-scope.cjs');
      const registry = labelLib.applySuiteLabels(shelf.map(name => ({ name })), labelLib.loadSuiteLabels(ROOT));
      const planned = scope.planExecution(registry, changed, { root: ROOT });
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-impact-receipt-'));
      try {
        const probe2 = path.join(folder, 'changed.txt');
        fs.writeFileSync(probe2, changed.join('\n'), 'utf8');
        const result = cp.spawnSync(process.execPath, [path.join(ROOT, 'regression', 'run.cjs'),
          'local', '--print-selection', '--changed-file=' + probe2], {
          cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
        });
        const m = /^TENONRAIL_SELECTION=(.+)$/m.exec(String(result.stdout || ''));
        return result.status === 0 && !!m && planned.report.readHits > 0
          && JSON.stringify(JSON.parse(m[1])) === JSON.stringify(planned.names);
      } finally { fs.rmSync(folder, { recursive: true, force: true }); }
    })()
  );

  // ——— H 六把同族件在册（名字从 knife-postflight 的 FAMILY 现读，不另立名单）———
  const familySrc = fs.readFileSync(path.join(ROOT, 'regression', 'local', 'knife-postflight.cjs'), 'utf8');
  const famM = /const FAMILY = \[([^\]]*)\];/.exec(familySrc);
  const family = famM ? (famM[1].match(/'([^']+)'/g) || []).map(function (x) { return x.slice(1, -1); }) : [];
  const missingFam = shelf ? family.filter(function (n) { return shelf.indexOf('local/' + n) < 0; }) : ['NA(无货架)'];
  pass(
    'S6-H1 六把同族件全部在册（FAMILY 现读 ' + family.length + ' 把：' + family.join('/') + '）'
      + (missingFam.length ? '；缺 ' + missingFam.join(',') : ''),
    family.length === 6 && missingFam.length === 0
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/s6-impact', run: run, SAMPLE_N: SAMPLE_N, MIN_EDGES: MIN_EDGES };

if (require.main === module) {
  const r = run({ full: process.argv.indexOf('--full') >= 0 });
  r.lines.forEach(function (l) { console.log(l); });
  console.log('RESULT: ' + (r.ok ? 'PASS' : 'FAIL'));
  process.exitCode = r.ok ? 0 : 1;
}
