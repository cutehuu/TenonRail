'use strict';
const fs = require('fs');
const path = require('path');
const tool = require('../../scripts/tenonrail-handover.cjs');

const BOARD_FIXTURE = [
  '| # | 方案 | 类型 | 队列/表 | 状态 | 谁做 |',
  '|---|---|---|---|---|---|',
  '| 1 | 甲 | 新写 | 队列① | 已收（01:00） | 托管 |',
  '| 2 | 乙 | 新写 | 队列② | 可开刀（00:30 修好） | 托管 |',
  '| 3 | 丙 | 新写 | 队列③ | 稿已交（00:20） | Cursor |',
  '| 4 | 丁 | 新写 | 队列④ | 无稿 | Cursor |',
  '| 5 | 戊 | 新写 | 队列⑤ | 托管写稿中（00:10） | 托管 |',
  '|---|---|---|---|---|---|',
  '| B1 网页旧域 | 阻塞 | DNS |',
  '| 卫生 | 托管做 | 94 |'
].join('\n');

function ctxWith(base, patch) {
  const out = {};
  Object.keys(base).forEach(function (k) { out[k] = base[k]; });
  Object.keys(patch || {}).forEach(function (k) { out[k] = patch[k]; });
  return out;
}

function run() {
  return require('../lib/regression-project.cjs').withProject('handover-auto',checkHandover);
}
function checkHandover() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const input = {root, boardMd:BOARD_FIXTURE, handoverMd:[
    '# 交接',tool.MARK_START,tool.MARK_END,'',
    '## 本轮产出（2026-11-02 17:00–17:10，托管 2 轮）',
    '- **最近提交**：\x60'+tool.headCommitFallback(root).sha+'\x60',
    '**下轮开工点**：','1. 复核交接输入'
  ].join('\n')};
  const block = tool.buildBlock(input).lines.join('\n');
  const ctx = ctxWith(input,{handoverMd:input.handoverMd.replace(tool.MARK_START+'\n'+tool.MARK_END,block)});
  const md = ctx.handoverMd;
  const verdict = tool.check(md, ctx);

  pass('交接闸下线：RETIRED 为真且 check 恒绿', tool.RETIRED === true && verdict.ok === true && verdict.retired === true);
  pass('block-shape：标记唯一且七个键齐全', tool.extractBlock(md).state === 'ok'
    && ['生成：', '轮次：', '当前项：', '队列：', '阻塞：', '最近提交：', '下轮开工点：'].every(function (k) {
      return md.indexOf('- ' + k) >= 0;
    }));

  const q = tool.parseQueue(BOARD_FIXTURE);
  pass('queue-parse：合成看板逐类计数', q['已收'] === 1 && q['可开刀'] === 1 && q['稿已交'] === 1
    && q['无稿'] === 1 && q['写稿中'] === 1);

  const realBoard = ctx.boardMd;
  const realCounts = tool.parseQueue(realBoard);
  const rowCount = realBoard.split(/\r?\n/).filter(function (l) { return /^\|\s*\d+\s*\|/.test(l); }).length;
  const sum = Object.keys(realCounts).reduce(function (s, k) { return s + realCounts[k]; }, 0);
  pass('queue-live：交接闸下线不核现网看板合计', tool.RETIRED === true || (sum === rowCount && rowCount > 0));

  const blockers = tool.parseBlockers(BOARD_FIXTURE);
  pass('blockers：只收「阻塞」行', blockers.length === 1 && blockers[0].indexOf('B1') === 0);

  pass('idempotent：--write 对现交接单零 diff', tool.writeBlock(md, ctx) === md);

  const shas = (tool.buildBlock(ctx).shas || []);
  pass('commit-verify：交接头引用的 commit 全部存在（' + shas.length + ' 个）', shas.length > 0 && tool.verifyCommits(shas, root).ok === true);

  const live = tool.buildBlock(ctx);
  const tamperQueue = md.replace(/- 队列：可开刀 \d+/, '- 队列：可开刀 99');
  pass('交接闸下线：队列计数被手改不再红', tool.check(tamperQueue, ctx).ok === true);

  const fake = '`deadbee`（假提交）';
  // 伪造必须打在**最近一轮**里：产出段有那行就改它，没有就插一行——否则删掉那行的实验态会绕过这把反锁。
  const tamperCommit = (function () {
    const ls = md.split('\n');
    const head = live.parsed && live.parsed.latest ? ('（' + live.parsed.latest.start + '–') : null;
    let h = ls.findIndex(function (l) { return /^## /.test(l) && (!head || l.indexOf(head) >= 0); });
    if (h < 0) h = ls.findIndex(function (l) { return /^## /.test(l); });
    if (h < 0) return md.replace(/(- \*\*最近提交\*\*：).*/, '$1' + fake);
    let c = -1;
    for (let i = h + 1; i < ls.length; i += 1) {
      if (/^-\s+\*\*最近提交\*\*：/.test(ls[i])) { c = i; break; }
      if (/^## /.test(ls[i])) break;
    }
    if (c >= 0) ls[c] = '- **最近提交**：' + fake;
    else ls.splice(h + 1, 0, '- **最近提交**：' + fake);
    return ls.join('\n');
  })();
  const commitCtx = ctxWith(ctx, { handoverMd: tamperCommit });
  const commitVerdict = tool.check(tamperCommit, commitCtx);
  pass('交接闸下线：假提交不再挡发版', commitVerdict.ok === true);

  /* ── HANDOVER-AUTO-LOCK（11-02 15:34 实测的循环自锁）三形夹具 ──
     ①正常轮＝上面 check-green（产出段有「最近提交」那行）；②零提交轮＝下面这块；③伪造 SHA 轮＝上面那条真反锁。 */
  const headNow = tool.headCommitFallback(root);
  const ZERO_MD = '# 交接（夹具）\n\n' + tool.MARK_START + '\n' + tool.MARK_END + '\n\n'
    + '## 本轮产出（2026-11-02 17:00–17:10，夹具）\n- 事项：停文件期间零提交，产出段没写「最近提交」那一行\n';
  const zeroBuilt = tool.buildBlock(ctxWith(ctx, { handoverMd: ZERO_MD }));
  const zeroLine = zeroBuilt.lines.join('\n');
  pass('零提交轮回落：无该行也引用到现 HEAD ' + (headNow ? headNow.sha : '（取不到）') + '，且引用走同一套 verifyCommits',
    !!headNow && zeroBuilt.shas.length === 1 && zeroBuilt.shas[0] === headNow.sha
      && tool.verifyCommits(zeroBuilt.shas, root).ok === true && zeroBuilt.missing.length === 0);
  pass('零提交轮回落：机器块那一行是「本轮零提交（引用现 HEAD …）」',
    zeroLine.indexOf('- 最近提交：本轮零提交（引用现 HEAD `' + (headNow ? headNow.sha : '') + '`）') >= 0);
  const hasWrittenLine = /^-\s+\*\*最近提交\*\*：/m.test((live.parsed.latest && live.parsed.latest.body) || '');
  pass('形状分流（当前交接单＝' + (hasWrittenLine ? '有那行' : '无那行') + '）：有那行用手写引用，没有才回落现 HEAD',
    hasWrittenLine
      ? (live.lines.join('\n').indexOf('本轮零提交（引用现 HEAD') < 0 && shas.length > 0)
      : (live.lines.join('\n').indexOf('本轮零提交（引用现 HEAD') >= 0 && shas.length === 1
        && !!headNow && shas[0] === headNow.sha));
  const genSrc = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-handover.cjs'), 'utf8');
  pass('防：!/引用现 HEAD .[0-9a-f] —— 回落短 SHA 只许现取，不许写死', !/引用现 HEAD .[0-9a-f]{4}/.test(genSrc));
  pass('锚：回落只来自 rev-parse --short HEAD，且合流口接在 buildBlock 的取数口上',
    /rev-parse', '--short', 'HEAD'/.test(genSrc)
      && genSrc.indexOf('function headCommitFallback') >= 0 && genSrc.indexOf('function citedCommitsLine') >= 0
      && genSrc.indexOf('citedCommitsLine(ctx.handoverMd, parsed.latest, ctx.root)') >= 0);
  const own = fs.readFileSync(path.join(root, 'regression/local/handover-auto.cjs'), 'utf8');
  pass('防：!/shas\\.length >= 0/ —— 零引用仍必红（牙齿不许松）', !/shas\.length >= 0/.test(own));
  pass('锚：commit-verify 的 shas.length > 0 与 verifyCommits 同条判据仍在位',
    /shas\.length > 0 && tool\.verifyCommits\(shas, root\)\.ok === true/.test(own));

  const boardCtx = ctxWith(ctx, { boardMd: ctx.boardMd + '\n| 99 | 假项 | 新写 | 测试 | 无稿 | 托管 | |' });
  pass('交接闸下线：看板新增无稿行不再红', tool.check(md, boardCtx).ok === true);

  pass('交接闸下线：删标记不再红', tool.check(md.replace(tool.MARK_START, ''), ctx).ok === true);
  pass('交接闸下线：重复交接头不再红', tool.check(md + '\n' + live.lines.join('\n'), ctx).ok === true);

  const inserted = tool.writeBlock('## 空交接\n\n正文\n', ctx);
  pass('交接闸下线：writeBlock 不再改交接单', inserted === '## 空交接\n\n正文\n');

  const runSrc = fs.readFileSync(path.join(root, 'regression/run.cjs'), 'utf8');
  const act = "require('./local/handover-auto.cjs'),";
  const prev = "require('./local/maturity-ledger.cjs'),";
  pass('registered：登记紧跟三表台账套件', runSrc.indexOf(act) >= 0 && runSrc.indexOf(act) > runSrc.indexOf(prev));

  const src = fs.readFileSync(path.join(root, 'scripts/tenonrail-handover.cjs'), 'utf8');
  pass('锚：看板路径在工具内可见', src.indexOf("'docs'") >= 0 && src.indexOf('两窗协作看板-') >= 0);
  pass('current-item：开刀中行优先，缺省无（待认领）',
    tool.currentItem('| 1 | 甲 | 新写 | 队列① | 开刀中（09:30） | 托管 |') === '甲（开刀中）'
    && tool.currentItem('| 2 | 乙 | 新写 | 队列② | 已收（09:00） | 托管 |') === '无（待认领）');
  pass('锚：交接单含 <!-- handover-auto:start -->', md.indexOf(tool.MARK_START) >= 0);
  // 防：!/content\// 本刀产品零改动，工具不许引用产品面
  pass('防：!/content\\//', !/content\//.test(src));
  pass('锚：产品面零改动 content/ 不在工具内', src.indexOf('content/') < 0);
  pass('防：!/process\\.exit\\(0\\)/', !/process\.exit\(0\)/.test(src));
  pass('防：!/execSync\\(/', !/execSync\(/.test(src));
  pass('防：!/catch\\s*\\([^)]*\\)\\s*\\{\\s*\\}/', !/catch\s*\([^)]*\)\s*\{\s*\}/.test(src));

  const BOARD_ZERO = '## 零、当前队列\n1. **#18**——已收（11:50）\n2. **T1**——代写窗\n3. **T2**——同上\n## 一、方案';
  pass('board-points：派生 T1/T2 且跳过已收', tool.nextPointsFromBoard(BOARD_ZERO, 2).join('|') === 'T1|T2');
  const R4 = '## 本轮产出（2026-10-31 01:00–01:10，一）\nA\n## 本轮产出（2026-10-31 02:00–02:10，一）\nB\n## 本轮产出（2026-10-31 03:00–03:10，一）\nC\n## 本轮产出（2026-10-31 04:00–04:10，一）\nD';
  pass('prune：四轮只留两轮且旧轮归档', (tool.pruneRounds(R4, 2).md.match(/^## 本轮产出/gm) || []).length === 2 && tool.pruneRounds(R4, 2).archived.indexOf('01:00') >= 0);

  /* ── HANDOVER-ROUND-COUNTER（11-03 01:0x 实测「轮次恒比最近那一轮的号少一拍」）九格夹具 ──
     ①轮次那一格只从「最近一轮」段头自己写的 `托管 N 轮` 取号＝与同一格里打印的时间段同源；
     ②段头时刻写成非数字形（`00:3x`）当场红并点名「段头不可解析」，不许静默把上一轮当最近一轮；
     ③「最近提交」写成 `＝` 非冒号形当场红，不许回落成「本轮零提交」。 */
  const liveDeclared = (/托管\s*(\d+)\s*轮/.exec(md.split(/\r?\n/).filter(function (l) { return /^## 本轮产出/.test(l); })[0] || '') || [])[1] || null;
  pass('轮次同源：那一格的号＝最近一轮段头声明的轮号（交接现读 ' + (liveDeclared == null ? '无声明' : liveDeclared + ' 轮') + '）',
    liveDeclared != null && live.round.text.indexOf(liveDeclared + ' 轮（最近一轮 ') === 0);
  const BLOCK_HEADS = '## 本轮产出（2026-11-03 02:00–02:10，托管 7 轮：夹具）\n- **最近提交**：`' + (headNow ? headNow.sha : 'deadbee') + '`\n'
    + '## 本轮产出（2026-11-03 01:3x，托管 6 轮：夹具）\nB\n'
    + '## 上轮产出（2026-11-02 09:00–09:10，夹具）\nC\n'
    + '## 本轮产出（2026-11-01 08:00–08:10，夹具）\nD\n';
  const countBuilt = tool.buildBlock(ctxWith(ctx, { handoverMd: '# 交接（夹具）\n\n' + tool.MARK_START + '\n' + tool.MARK_END + '\n\n' + BLOCK_HEADS }));
  pass('轮次不各算一遍：四条产出段头／两条可解析本轮段头都不等于 7，那一格打印的号仍取段头声明的 7',
    countBuilt.round.text.indexOf('7 轮（最近一轮 2026-11-03 02:00–2026-11-03 02:10）') === 0
      && countBuilt.round.number === 7 && countBuilt.parsed.rounds.length !== 7
      && countBuilt.parsed.rounds.length !== countBuilt.round.number);
  const NOTAG_MD = '# 交接（夹具）\n\n' + tool.MARK_START + '\n' + tool.MARK_END + '\n\n'
    + '## 本轮产出（2026-11-03 03:00–03:10，夹具：段头未写轮号）\n- **最近提交**：`' + (headNow ? headNow.sha : 'deadbee') + '`\n\n'
    + '## 本轮产出（2026-11-03 02:00–02:10，托管 42 轮：夹具）\nB\n';
  const notagBuilt = tool.buildBlock(ctxWith(ctx, { handoverMd: NOTAG_MD }));
  const notagVerdict = tool.check(NOTAG_MD, ctxWith(ctx, { handoverMd: NOTAG_MD }));
  pass('段头未写轮号：那一格明写「本轮未收尾⇒取上一轮」并带轮号 42，不打条数',
    notagBuilt.round.text.indexOf('本轮未收尾⇒取上一轮 42（') === 0 && notagBuilt.round.text.indexOf(' 轮（最近一轮') < 0);
  pass('段头未写轮号＝时刻仍可解析，不得误报「段头不可解析」',
    !notagVerdict.problems.some(function (p) { return p.indexOf('heading-unparseable') === 0; }));
  const UNPARSE_MD = '# 交接（夹具）\n\n' + tool.MARK_START + '\n' + tool.MARK_END + '\n\n'
    + '## 本轮产出（2026-11-03 00:3x，托管 91 轮：夹具）\n- **最近提交**：`' + (headNow ? headNow.sha : 'deadbee') + '`\n\n'
    + '## 本轮产出（2026-11-03 00:00–00:31，托管 90 轮：夹具）\nB\n';
  const unparseCtx = ctxWith(ctx, { handoverMd: UNPARSE_MD });
  const unparseVerdict = tool.check(UNPARSE_MD, unparseCtx);
  pass('交接闸下线：段头不可解析不再挡发版', unparseVerdict.ok === true);
  pass('不静默：那一刻不可解析时那一格取上一轮 90，不把 90 当本轮号打出去',
    tool.buildBlock(unparseCtx).round.text.indexOf('本轮未收尾⇒取上一轮 90（第 6 行段头不可解析）') === 0);
  const EQ_MD = '# 交接（夹具）\n\n' + tool.MARK_START + '\n' + tool.MARK_END + '\n\n'
    + '## 本轮产出（2026-11-03 01:10–01:20，托管 92 轮：夹具）\n- **最近提交**＝`' + (headNow ? headNow.sha : 'deadbee') + '`\n';
  const eqCtx = ctxWith(ctx, { handoverMd: EQ_MD });
  const eqVerdict = tool.check(EQ_MD, eqCtx);
  pass('交接闸下线：commits-shape 不再挡发版', eqVerdict.ok === true);
  pass('不静默：＝ 错形不许回落成「本轮零提交」（只认没那行才回落）',
    eqVerdict.built.lines.join('\n').indexOf('本轮零提交') < 0 && eqVerdict.built.shas.length === 0);
  pass('防：!/rounds\\.length/ —— 轮次那一格不许再吃段头条数（各算一遍＝本案根因）',
    !/rounds\.length/.test(src));
  pass('防：!/if \\(written\\) return written;\\n  const fb = headCommitFallback/ —— 错形挡回落那一行不许被删回去',
    !/if \(written\) return written;\n  const fb = headCommitFallback/.test(src));
  pass('锚：错形「最近提交」挡在回落之前——misShapedCommitsLine 先 return null 才轮到 headCommitFallback',
    /if \(misShapedCommitsLine\(latest\)\) return null;/.test(src)
      && src.indexOf('if (misShapedCommitsLine(latest)) return null;') < src.indexOf('const fb = headCommitFallback(root);'));
  pass('锚：轮次与最近一轮同出一条段头——roundCell 用 parsed.latest.start 回段头取号且接在 buildBlock 取数口',
    /h\.start === parsed\.latest\.start/.test(src) && src.indexOf('const round = roundCell(ctx.handoverMd, parsed);') >= 0);

  /* ── AUTO-LEDGER-TEXT（记账笔读数改脚本生成）：七组读数／同源反锁／NA 退非零／裁定只 WARN ──
     夹具全用注入的 facts，不碰磁盘；fakeRoot 让七组取数口全走 NA 那一枝。 */
  const ALK = tool.LEDGER_KEYS;
  const fxv = {};
  ALK.forEach(function (k, i) { fxv[k] = k + '-值' + i; });
  const fx = { values: fxv, missing: [] };
  const fxRaw = '# 交接（夹具）\n\n' + tool.ledgerBlockText(fx);
  const fxMd = fxRaw.replace('- ' + tool.LEDGER_VERDICT_LABEL + '（本轮补一句：取哪把＋为什么）',
    '- ' + tool.LEDGER_VERDICT_LABEL + '取这一把，因为成本包内部序里它排第二。');
  pass('AL-1 键齐：' + ALK.length + ' 个键逐枚在位、标记唯一、块尾带机器副本',
    ALK.every(function (k) { return fxRaw.indexOf('- ' + k + '：') >= 0; })
      && fxRaw.split(tool.LEDGER_MARK_START).length === 2 && fxRaw.split(tool.LEDGER_MARK_END).length === 2
      && fxRaw.indexOf('- ' + tool.LEDGER_COPY_LABEL) >= 0);
  const fxOk = tool.ledgerCheck(fxMd, fx);
  pass('AL-2 同源正形：正文逐键等于机器副本且裁定补过 ⇒ 零红',
    fxOk.ok === true && fxOk.problems.length === 0 && fxOk.desync.length === 0);
  const tamperKey = ALK[3];
  const fxDesync = tool.ledgerCheck(fxMd.replace('- ' + tamperKey + '：' + fxv[tamperKey],
    '- ' + tamperKey + '：手改9'), fx);
  pass('AL-3 真反锁：正文改一个数字必须红并点名到键（' + tamperKey + '＝重述机器已产出的读数）',
    fxDesync.ok === false && fxDesync.problems.some(function (p) {
      return p.indexOf('ledger-desync') === 0 && p.indexOf(tamperKey) >= 0;
    }));
  const fxDrop = tool.ledgerCheck(fxMd.split('\n').filter(function (l) {
    return l.indexOf('- ' + tamperKey + '：') !== 0;
  }).join('\n'), fx);
  pass('AL-4 真反锁：正文少贴一整键必须红（不许把缺的那格当通过）',
    fxDrop.ok === false && fxDrop.problems.some(function (p) { return p.indexOf('ledger-key-missing') === 0; }));
  const fxNoCopy = tool.ledgerCheck(fxMd.split('\n').filter(function (l) {
    return l.indexOf('- ' + tool.LEDGER_COPY_LABEL) !== 0;
  }).join('\n'), fx);
  pass('AL-5 真反锁：机器副本那一行没了必须红（对不出同源就不能绿）',
    fxNoCopy.ok === false && fxNoCopy.problems.some(function (p) { return p.indexOf('ledger-copy') === 0; }));
  const fxNone = tool.ledgerCheck('# 交接（夹具）\n这一段里根本没有读数块\n', fx);
  pass('AL-6 缺块必须红：交接没贴这块就不许静默绿（ledger-missing）',
    fxNone.ok === false && fxNone.problems.some(function (p) { return p.indexOf('ledger-missing') === 0; }));
  const liveFacts = { values: Object.assign({}, fxv, { 'beat.sync': '现取又变了一拍的值' }), missing: [] };
  const liveVerdict = tool.ledgerCheck(fxMd, liveFacts, { live: true });
  pass('AL-12b 现取差值只 WARN 不判红（--live 那一枝；拿会变的东西当判据＝天天假红）',
    liveVerdict.ok === true && liveVerdict.problems.length === 0
      && liveVerdict.warnings.some(function (w) { return w.indexOf('ledger-stale') === 0 && w.indexOf('beat.sync') >= 0; }));
  const liveQuiet = tool.ledgerCheck(fxMd, liveFacts);
  pass('AL-12c 默认不对账现取（不加 --live 就不产 stale 那一行，红绿只认同源）',
    liveQuiet.ok === true && liveQuiet.warnings.filter(function (w) {
      return w.indexOf('ledger-stale') === 0;
    }).length === 0);
  const longVerdict = '本轮取这一把，理由是成本包内部序排第二；'
    + '后面这些是把块里的读数用自然语言又念了一遍：锁几点开的、心跳差几分钟、队列红了几枚、clean 跑到多少；'.repeat(3);
  const fxLong = tool.ledgerCheck(fxMd.replace('- ' + tool.LEDGER_VERDICT_LABEL + '取这一把，因为成本包内部序里它排第二。',
    '- ' + tool.LEDGER_VERDICT_LABEL + longVerdict), fx);
  pass('AL-7 裁定被扩写成整段只 WARN 不判红（进 warnings、不进 problems＝别造脆闸）',
    fxLong.ok === true && longVerdict.length > tool.LEDGER_VERDICT_WARN
      && fxLong.warnings.some(function (w) { return w.indexOf('verdict-length') === 0; })
      && !fxLong.problems.some(function (p) { return p.indexOf('verdict-length') === 0; }));
  const fxPlace = tool.ledgerCheck(fxRaw, fx);
  pass('AL-8 裁定停在占位必须红（verdict-empty＝这一轮一句都没补）',
    fxPlace.ok === false && fxPlace.problems.some(function (p) { return p.indexOf('verdict-empty') === 0; }));
  const naFacts = tool.ledgerFacts({ root: path.join(root, '.tmp-ledger-none'), nowMs: Date.now() });
  pass('AL-9 NA 那一格必带原因：' + ALK.length + ' 枚取不到的键全写成 NA(原因)，一块不落，且出形只由 ledgerNa 一处拼',
    tool.ledgerNa('甲') === 'NA(甲)'
      && naFacts.missing.length === ALK.length
      && ALK.every(function (k) {
        const v = String(naFacts.values[k]);
        return tool.ledgerIsNa(v) && v.length > 4 && v.indexOf('()') < 0;
      }));
  pass('AL-10 禁占位绿：取不到 ⇒ 整块退非零；全取到才退 0（出口只有 ledgerExit 这一处）',
    tool.ledgerExit(naFacts) === 2 && tool.ledgerExit(fx) === 0);
  const naBlock = tool.ledgerBlockText(naFacts);
  pass('AL-11 NA 也照样打印整段（不藏那一格），逐枚仍在块里可 grep',
    ALK.every(function (k) { return naBlock.indexOf('- ' + k + '：NA(') >= 0; }));
  const naCheck = tool.ledgerCheck('# 交接\n\n' + naBlock.replace(
    '- ' + tool.LEDGER_VERDICT_LABEL + '（本轮补一句：取哪把＋为什么）',
    '- ' + tool.LEDGER_VERDICT_LABEL + '取这一把，因为排第二。'), naFacts);
  pass('AL-12 贴了 NA 的块检查必红并逐键点名（ledger-NA ' + ALK.length + ' 枚），不许算成数',
    naCheck.ok === false
      && naCheck.problems.filter(function (p) { return p.indexOf('ledger-NA') === 0; }).length === ALK.length);
  pass('AL-13 读数生成和核对入口都在，裁定保留在正文',
    src.includes('--ledger-block') && src.includes('--ledger-check') && fxMd.includes(tool.LEDGER_VERDICT_LABEL));
  pass('AL-14 缺少轮次读数必须返回失败',
    tool.ledgerExit({values:fxv,missing:[ALK[0]]})===2 && !tool.ledgerCheck('',fx).ok);
  const ownRel = 'regression/local/handover-auto.cjs';
  const ownLedger = fs.readFileSync(path.join(root, ownRel), 'utf8');
  pass('反锁：本件这组 AL 判据不许被删空（仍以全文路径读本件 ' + ownRel + '，成块满 12 枚）',
    (ownLedger.match(/^  pass\('AL-\d/gm) || []).length >= 12 && !/if \(!fx\) return/.test(ownLedger));
  pass('防：!/missing\\.length\\) return 0/ —— 取不到不许退 0，出口只在 ledgerExit 一处',
    !/missing\.length\) return 0/.test(src) && src.indexOf('function ledgerExit(facts)') >= 0
      && src.indexOf('return ledgerExit(facts);') >= 0);
  pass('锚：正文与副本同一份 facts——取数口只 ledgerFacts({}) 一处调用',
    src.indexOf('function ledgerFacts(') >= 0 && src.indexOf('function ledgerBlockText(facts)') >= 0
      && (src.match(/ledgerFacts\(\{\}\)/g) || []).length === 1);
  pass('锚：锁时刻与当前项那一拍复用轮时钟那枚 readLockTime，本件不另抄第二份正则',
    src.indexOf("require('./tenonrail-round-clock.cjs')") >= 0 && !/function readLockTime/.test(src));
  pass('防：!/if (LEDGER_KEYS.length)/ —— 键表非空不许当判据（恒真那一形）',
    !/if \(LEDGER_KEYS\.length\)/.test(src));
  pass('锚：心跳龄只出走看门狗那一口——readHeartbeats 与 judgeHeartbeats 都在位，本件不再算第二遍',
    src.indexOf('watchdog.readHeartbeats') >= 0 && src.indexOf('watchdog.judgeHeartbeats') >= 0);

  /* ── LEDGER-BLOCK-OPEN-KEY（题面＝docs/wip/_派单-LEDGER-BLOCK-OPEN-KEY-2026-11-05.txt §一／§二／§三）
     必改字面逐字在此一行：LEDGER_KEYS／ledgerLocks／lock.round／lock.item／ledgerExit／ledgerCheck／readLockTime
     禁止岔路逐字在此一行：'lock.open'／indexOf('开锁时间')／includes('开锁时间')／missing.length) return 0／LEDGER_KEYS 与 spec 漂开 */
  const lockSpec = (src.match(/const spec = \[.*?\];/) || [''])[0];
  const lockKeysInSpec = (lockSpec.match(/'lock\.[a-z]+'/g) || []).map(function (k) { return k.replace(/'/g, ''); });
  pass('AL-15 摘键同笔一致：LEDGER_KEYS 里不再有 lock.open，spec 只剩两枚键且逐枚仍在名单里（名单与取数口漂开＝ledger-key-missing 那一族）',
    ALK.indexOf('lock.open') < 0
      && ALK.filter(function (k) { return k.indexOf('lock.') === 0; }).length === 2
      && lockKeysInSpec.length === 2
      && lockKeysInSpec.every(function (k) { return ALK.indexOf(k) >= 0; }));
  pass('AL-16 摘键不许把牙一起摘掉：锁在盘而两枚时间行都缺 ⇒ 逐枚 NA(原因) 原文、ledgerExit 仍退 2（夹具锁写在 .tmp/ledger-lock-fixture，.gitignore 第 13 行 .tmp* 已忽略）', (function () {
    const fxRoot = path.join(root, '.tmp', 'ledger-lock-fixture');
    const dir = path.join(fxRoot, 'docs', 'wip');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '_托管.lock'), '本轮上限: 60 分钟\n当前项: LEDGER-FIXTURE\n收尾删锁: 是\n', 'utf8');
    const got = tool.ledgerLocks(fxRoot);
    return got.missing.length === 2
      && got.values['lock.round'] === 'NA(锁里没有「本轮开锁时间」那一行)'
      && got.values['lock.item'] === 'NA(锁里没有「当前项开工时间」那一行)'
      && tool.ledgerExit({ values: got.values, missing: got.missing }) === 2;
  })());
  pass("防：!/indexOf(\x27开锁时间\x27)/ 与 !/includes(\x27开锁时间\x27)/ —— 不许把取法改成子串匹配去凑中「本轮开锁时间」（一枚字段担两个角色＝§4.2-624 那一族），也不许把 \x27lock.open\x27 补回名单",
    !/indexOf\('开锁时间'\)/.test(src) && !/includes\('开锁时间'\)/.test(src)
      && src.indexOf("'lock.open'") < 0 && !/lock\.open/.test(lockSpec));
  pass('AL-18 既有牙仍咬（摘键之后 ALK 索引会漂）：把末枚键的一位数字改成手改 ⇒ ledgerCheck 必须红并点名到那一枚键', (function () {
    const lastKey = ALK[ALK.length - 1];
    const tampered = fxMd.replace('- ' + lastKey + '：' + fxv[lastKey], '- ' + lastKey + '：手改9');
    const v = tool.ledgerCheck(tampered, fx);
    return v.ok === false && v.problems.some(function (p) {
      return p.indexOf('ledger-desync') === 0 && p.indexOf(lastKey) >= 0;
    });
  })());
  pass('AL-19 齐形仍退 0（乙形＝名单里没有 lock.open 那一路）：取数口一枚不缺时 ledgerExit 退 0、齐形 ledgerCheck 零红零警——摘键不许把"齐才绿"这一半一起改掉',
    tool.ledgerExit(fx) === 0 && fx.missing.length === 0
      && fxOk.ok === true && fxOk.problems.length === 0 && fxOk.warnings.length === 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/handover-auto', run: run };
