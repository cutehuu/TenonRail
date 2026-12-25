'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/counts\.ignore ===/（等值常量＝反棘轮，还一条债就当场红）；防：!/ignoreN !==/（工具里同一族等值）；防：!/2026-\d\d-\d\d/（到期比较写死日历＝半夜自锁） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const audit = require('../../scripts/tenonrail-catch-log-audit.cjs');

const BASE = 'regression/domains/api-catch-log-audit.json';
const FAIL_KEYS = [
  'api/get-conversations.php:127',
  'api/get-conversations.php:130',
  'api/get-messages.php:155',
  'api/get-unread-messages.php:59',
  'api/work-extras.php:118'
];

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function rowsOf(base) { return base.rows; }
/* 反跑夹具一律按 file:line 取样（不按数组序）：账目行号重钉后夹具仍指向同一条 */
function rowAt(base, key) {
  const parts = String(key).split(':');
  const line = Number(parts.pop());
  const i = base.rows.findIndex(function (r) { return r.file === parts.join(':') && Number(r.line) === line; });
  if (i < 0) throw new Error('夹具找不到账目行：' + key);
  return i;
}
function dropRow(base, live, key) {
  const b = clone(base);
  b.rows = b.rows.filter(function (r) { return r.file + ':' + r.line !== key; });
  b.counts.ignore = b.rows.filter(function (r) { return r.decision === 'ignore'; }).length;
  b.kindCounts.debt = b.rows.filter(function (r) { return r.kind === 'debt'; }).length;
  b.kindCounts.design = b.rows.filter(function (r) { return r.kind === 'design'; }).length;
  const l = live.filter(function (r) { return r.file + ':' + r.line !== key; });
  return { base: b, live: l };
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const base = JSON.parse(read(BASE));
  const live = audit.scan();
  const drift = audit.judge(base, live);
  pass('N1 基线版本为 2 且行数落在上限内', base.version === 2 && base.rows.length === base.counts.fail + base.counts.ignore && base.counts.ignore <= base.ignoreCeiling);
  pass('N2 现扫与基线一致', drift.length === 0);
  if (drift.length) drift.forEach(function (x) { lines.push('[FAIL] ' + x); });
  pass('阶梯压债不压设计库存', (function () {
    const tier = audit.appliedTier(base.ceilingSchedule, audit.shellCodeNow());
    return !!tier && base.counts.ignore > Number(tier.ceiling)
      && Number(base.kindCounts.debt) <= Number(tier.ceiling)
      && !drift.some(function (x) { return x.indexOf('超档') >= 0; });
  })());
  pass('N3 每处有裁定与理由', base.rows.every(function (r) { return (r.decision === 'fail' || r.decision === 'ignore') && String(r.why || '').length >= 8; }));
  pass('N4 裁定只认棘轮上限（fail=0 且 ignore ≤ ignoreCeiling）', base.counts.fail === 0 && base.counts.ignore <= base.ignoreCeiling && base.rows.filter(function (r) { return r.decision === 'fail'; }).length === 0);
  pass('N5 fail 5 已修（基线无 fail 行）', FAIL_KEYS.every(function (k) { return !base.rows.some(function (r) { return r.file + ':' + r.line === k; }); }));
  pass('N6 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch4.cjs'),") >= 0);
  pass('N7 负向：未裁定红', audit.judge(Object.assign({}, base, { rows: base.rows.map(function (r, i) { return i === 0 ? Object.assign({}, r, { decision: '', why: '' }) : r; }) }), live).length > 0);
  pass('N8 负向：新增吞掉红', audit.judge(base, live.concat([{ file: 'api/x.php', line: 1 }])).length > 0);

  /* 方向性两跑：还掉一条债必须绿，倒涨一条必须红——等值常量一换方向就两头堵死 */
  const paid = dropRow(base, live, 'api/content/search.php:195');
  pass('N9 反跑：摘一行在册 catch（ignore 降到现值以下）仍绿＝棘轮换了方向（债清零后取样改指设计降级行）', paid.base.counts.ignore < base.counts.ignore && audit.judge(paid.base, paid.live).length === 0);
  const grew = clone(base);
  grew.rows = grew.rows.concat([{ file: 'api/x.php', line: 1, decision: 'ignore', why: '新增吞掉未裁定，应红', kind: 'debt', q2: '否', owner: '站长', due: '2099-01-01', undo_when: '撤销条件写在这里' }]);
  grew.counts.ignore = 23;
  grew.kindCounts.debt = grew.rows.filter(function (r) { return r.kind === 'debt'; }).length;
  pass('N10 反跑：ignore=23 红并点名超档', (function () {
    const f = audit.judge(grew, live.concat([{ file: 'api/x.php', line: 1 }]));
    return f.length > 0 && f.join('\n').indexOf('超档') >= 0;
  })());
  const failed = clone(base);
  failed.rows[0].decision = 'fail';
  failed.counts = { fail: 1, ignore: 21 };
  failed.kindCounts.debt = failed.rows.filter(function (r) { return r.kind === 'debt'; }).length;
  failed.kindCounts.design = failed.rows.filter(function (r) { return r.kind === 'design'; }).length;
  pass('N11 反跑：fail=1 红并点名到件', (function () {
    const f = audit.judge(failed, live);
    return f.length > 0 && f.join('\n').indexOf('api/app-users.php:61') >= 0;
  })());

  /* 例外三硬字段：owner／due／undo_when 缺一即红，due 过期即红（比较走现读挂钟，不写日历常量） */
  pass('N12 每条有 owner＋due＋undo_when', base.rows.every(function (r) {
    return !!r.owner && audit.DUE_RE.test(String(r.due || '')) && String(r.undo_when || '').length >= 8;
  }));
  const noOwner = clone(base);
  delete noOwner.rows[rowAt(noOwner, 'api/content/search.php:195')].owner;
  pass('N13 反跑：删掉 owner 红并点名', (function () {
    const f = audit.judge(noOwner, live);
    return f.length > 0 && f.join('\n').indexOf('api/content/search.php:195') >= 0;
  })());
  const overdue = clone(base);
  overdue.rows[rowAt(overdue, 'api/content/search.php:202')].due = '2000-01-01';
  overdue.dueLog = [{ key: 'api/content/search.php:202', from: '2026-11-30', to: '2000-01-01', reason: '反跑夹具：把这条造成为期已到期', granted_by: '写窗' }];
  pass('N14 反跑：due 过期即红并点名件', (function () {
    const f = audit.judge(overdue, live);
    return f.length > 0 && f.join('\n').indexOf('到期未了 api/content/search.php:202') >= 0;
  })());
  const movedDue = clone(base);
  movedDue.rows[rowAt(movedDue, 'api/content/search.php:202')].due = '2027-06-30';
  pass('N15 反跑：due 改过未登记即红', (function () {
    const f = audit.judge(movedDue, live);
    return f.length > 0 && f.join('\n').indexOf('到期日改过却没登记这一笔') >= 0;
  })());

  /* 分型自证：债＋设计＝在册；把设计当债还（改真状态码清数）反向锁红 */
  pass('N16 分型之和＝在册数', base.kindCounts.debt + base.kindCounts.design === base.rows.length);
  const badSum = clone(base);
  badSum.kindCounts.debt = base.kindCounts.debt + 1;
  pass('N17 反跑：两类条数之和对不上在册即红', (function () {
    const f = audit.judge(badSum, live);
    return f.length > 0 && f.join('\n').indexOf('分型读数与行不符') >= 0;
  })());
  pass('N18 反跑：把某条设计降级改成真状态码清数即红', (function () {
    const f = audit.judge(base, live.filter(function (r) { return r.file + ':' + r.line !== 'api/app-users.php:61'; }));
    return f.length > 0 && f.join('\n').indexOf('拿设计当债还') >= 0;
  })());

  /* 披露第二问：会少内容的 design 必须带标记＋discloses_via，缺了就降格回债 */
  const undisclosed = clone(base);
  delete undisclosed.rows[rowAt(undisclosed, 'api/content/feed.php:85')].discloses_via;
  undisclosed.counts.ignore = undisclosed.rows.filter(function (r) { return r.decision === 'ignore'; }).length;
  pass('N19 反跑：会少内容却没有 discloses_via 即红', (function () {
    const f = audit.judge(undisclosed, live);
    return f.length > 0 && f.join('\n').indexOf('设计降级会少内容却不披露') >= 0;
  })());
  const ghostMark = clone(base);
  ghostMark.rows[rowAt(ghostMark, 'api/content/feed.php:85')].discloses_via = 'response.playlists_degraded_absent_probe';
  ghostMark.counts.ignore = ghostMark.rows.filter(function (r) { return r.decision === 'ignore'; }).length;
  pass('N20 反跑：discloses_via 指向的标记不在响应里也红', (function () {
    const f = audit.judge(ghostMark, live);
    return f.length > 0 && f.join('\n').indexOf('披露标记在响应里不存在') >= 0;
  })());

  /* 阶梯两跑：抬高即红；生效档未达即红并显示还差几条 */
  const raised = clone(base);
  raised.ceilingSchedule[2].ceiling = 20;
  pass('N21 反跑：后一档写成大于前一档（抬高）即红', (function () {
    const f = audit.judge(raised, live);
    return f.length > 0 && f.join('\n').indexOf('阶梯抬高') >= 0;
  })());
  pass('N22 反跑：进下一档而债未达即红并点名差几条', (function () {
    const heavy = clone(base);
    const tier = audit.appliedTier(heavy.ceilingSchedule, 687);
    const need = Number(tier.ceiling) + 1;
    heavy.rows.forEach(function (row, i) { if (i < need) row.kind = 'debt'; });
    heavy.kindCounts.debt = heavy.rows.filter(function (row) { return row.kind === 'debt'; }).length;
    heavy.kindCounts.design = heavy.rows.filter(function (row) { return row.kind === 'design'; }).length;
    const f = audit.judge(heavy, live, { shellCode: 687 });
    return f.length > 0 && f.join('\n').indexOf('还差 ' + (need - Number(tier.ceiling)) + ' 条') >= 0;
  })());
  pass('N23 本档（壳号 686）未达 16 也不红——不追溯挡已在飞的 686/2.0.7', audit.judge(base, live, { shellCode: 686 }).length === 0);

  /* DEBT-DISCHARGE-B1：四条到期债的披露位——失败出位、成功不出位，账实绑死
     DEBT-DISCHARGE-B2：最后三条收完（债榜归零），N33–N38 与六条 L2 禁随本笔 */
  /* 同笔四处回指（本刀改动面）：api/content/feed.php、api/content/search.php、api/get-messages.php、
     api/work-extras.php、regression/domains/api-catch-log-audit.json、regression/manifests/debt-register.json（debtRemaining／debtList）、
     docs/鲁班锁-架构成熟度评估与后续排期-2026-10-27.md（剩余债务读数）、regression/local/n2-route-batch4.cjs（本件） */
  const feedPhp = read('api/content/feed.php');
  const searchPhp = read('api/content/search.php');
  const msgPhp = read('api/get-messages.php');
  const extrasPhp = read('api/work-extras.php');
  const targetPhp = read('api/get-target-user-info.php');
  const four = feedPhp + searchPhp + msgPhp + extrasPhp + targetPhp;
  function hits(src, re) { return (src.match(re) || []).length; }
  pass('N24 歌单腿失败出位：catch 里 error_log 之后置 $playlistsDegraded = true',
    /catch \(Throwable \$e\) \{\s*error_log\('\[tenonrail\] feed playlists[\s\S]{0,140}?\$playlistsDegraded = true;/.test(feedPhp));
  pass('N25 歌单腿成功不出位：载荷带 playlists_degraded，true 恰一处、false 恰一处（初始化）',
    /'playlists_degraded' => \$playlistsDegraded,/.test(feedPhp)
      && hits(feedPhp, /\$playlistsDegraded = true;/g) === 1
      && hits(feedPhp, /\$playlistsDegraded = false;/g) === 1);
  pass('N26 落地页 browse 失败出位：catch 里 error_log 之后置 $browseDegraded = true',
    /catch \(Throwable \$e\) \{\s*error_log\('\[tenonrail\] content\/search landing[\s\S]{0,140}?\$browseDegraded = true;/.test(searchPhp));
  pass('N27 落地页成功不出位：browse_degraded 随 tenonrail_api_ok 出，true／false 各恰一处',
    /'browse_degraded' => \$browseDegraded,/.test(searchPhp)
      && hits(searchPhp, /\$browseDegraded = true;/g) === 1
      && hits(searchPhp, /\$browseDegraded = false;/g) === 1);
  pass('N28 已读标记链不再空 catch：补 error_log 且置 $unreadMarkFailed = true，随响应回 unread_mark_failed',
    /catch \(Exception \$e\) \{\s*error_log\('\[tenonrail\] get-messages unread mark[\s\S]{0,140}?\$unreadMarkFailed = true;/.test(msgPhp)
      && /'unread_mark_failed' => \$unreadMarkFailed,/.test(msgPhp));
  pass('N29 已读标记成功不出位：文件内不再有空 catch 体，true／false 各恰一处',
    !/catch \(Exception \$e\) \{\s*\}/.test(msgPhp)
      && hits(msgPhp, /\$unreadMarkFailed = true;/g) === 1
      && hits(msgPhp, /\$unreadMarkFailed = false;/g) === 1);
  pass('N30 诵读客说腿失败出位：$eSdk 的 catch 里置 $sdkshuoDegraded = true，响应带 sdkshuo_degraded',
    /catch \(Throwable \$eSdk\) \{[\s\S]{0,180}?\$sdkshuoDegraded = true;/.test(extrasPhp)
      && /'sdkshuo_degraded' => \$sdkshuoDegraded,/.test(extrasPhp));
  pass('N31 诵读客说成功不出位：true／false 各恰一处，且该位只在真数据载荷里出现一次',
    hits(extrasPhp, /\$sdkshuoDegraded = true;/g) === 1
      && hits(extrasPhp, /\$sdkshuoDegraded = false;/g) === 1
      && hits(extrasPhp, /'sdkshuo_degraded'/g) === 1);
  pass('N32 账实一致：四条已还的账各带 discloses_via，且标记真在那件里',
    ['api/content/feed.php:85|playlists_degraded', 'api/content/search.php:101|browse_degraded',
      'api/get-messages.php:193|unread_mark_failed', 'api/work-extras.php:130|sdkshuo_degraded'].every(function (pair) {
      const at = pair.split('|'), key = at[0], mark = at[1];
      const r = base.rows[rowAt(base, key)];
      const via = String(r.discloses_via || '');
      return r.kind === 'design' && r.q2 === '是' && via.slice(via.lastIndexOf('.') + 1) === mark
        && read(key.split(':')[0]).indexOf(mark) >= 0;
    }));
  pass('L2 禁降级位写死 false（那等于把失败又读成空）',
    !/'(?:playlists_degraded|browse_degraded|unread_mark_failed|sdkshuo_degraded|groups_degraded|yuanwen_degraded)'\s*=>\s*false/.test(four));
  pass('L2 禁同一位既表空又表失败（不许把降级并进 empty 键）',
    !/'empty' => \$(playlistsDegraded|browseDegraded|unreadMarkFailed|sdkshuoDegraded|groupsDegraded|yuanwenDegraded)/.test(four));
  /* DEBT-DISCHARGE-B2：最后三条到期债——两条补披露位、一条把未知出成 null */
  const REG_ROWS = ['api/content/search.php:195|groups_degraded', 'api/content/search.php:202|yuanwen_degraded',
    'api/get-target-user-info.php:59|isBlockedByViewer'];
  pass('N33 分组腿失败出位：catch 里 error_log 之后先回退 emptyGroups 再置 $groupsDegraded = true',
    /catch \(Throwable \$e\) \{\s*error_log\('\[tenonrail\] content\/search groups[\s\S]{0,160}?\$groupsDegraded = true;/.test(searchPhp));
  pass('N34 分组腿成功不出位：groups_degraded 随 tenonrail_api_ok 出，true／false 各恰一处',
    /'groups_degraded' => \$groupsDegraded,/.test(searchPhp)
      && hits(searchPhp, /\$groupsDegraded = true;/g) === 1
      && hits(searchPhp, /\$groupsDegraded = false;/g) === 1);
  pass('N35 原文腿不再走未定义变量出口：$yuanwenHits = [] 在 try 之前初始化，catch 里 error_log 之后置 $yuanwenDegraded = true，且 yuanwen_degraded 随响应出、true／false 各恰一处',
    /\$yuanwenHits = \[\];[\s\S]{0,400}?tenonrailSearchYuanwenHits/.test(searchPhp)
      && /catch \(Throwable \$e\) \{\s*error_log\('\[tenonrail\] content\/search yuanwen[^\n]*\);\s*\$yuanwenDegraded = true;/.test(searchPhp)
      && /'yuanwen_degraded' => \$yuanwenDegraded,/.test(searchPhp)
      && hits(searchPhp, /\$yuanwenDegraded = true;/g) === 1
      && hits(searchPhp, /\$yuanwenDegraded = false;/g) === 1);
  pass('N36 拉黑标记腿空 catch 体已补：error_log 之后把未知出成 null，且 true 侧与初始化侧的 false 各恰一处',
    /catch \(PDOException \$e\) \{\s*error_log\('\[tenonrail\] target-user block-check[^\n]*\);\s*\$isBlockedByViewer = null;/.test(targetPhp)
      && hits(targetPhp, /\$isBlockedByViewer = null;/g) === 1
      && hits(targetPhp, /\$isBlockedByViewer = false;/g) === 1
      && /'isBlockedByViewer' => \$isBlockedByViewer,/.test(targetPhp));
  pass('N37 账实一致：三条新还的账各带 discloses_via、kind 已是 design，且标记真在那件里',
    REG_ROWS.every(function (pair) {
      const at = pair.split('|'), key = at[0], mark = at[1];
      const r = base.rows[rowAt(base, key)];
      const via = String(r.discloses_via || '');
      return r.kind === 'design' && r.q2 === '是' && via.slice(via.lastIndexOf('.') + 1) === mark
        && read(key.split(':')[0]).indexOf(mark) >= 0;
    }));
  pass('N38 债榜归零三处同笔：审计 debt=0／登记册 debtRemaining=0 且 debtList 空／在册行分型之和仍等于行数',
    (function () {
      const reg = JSON.parse(read('regression/manifests/debt-register.json'));
      return base.kindCounts.debt === 0 && base.rows.filter(function (r) { return r.kind === 'debt'; }).length === 0
        && Number(reg.debtRemaining) === 0 && Array.isArray(reg.debtList) && reg.debtList.length === 0
        && base.kindCounts.debt + base.kindCounts.design === base.rows.length;
    }()));
  pass('L2 禁 分组降级位写成常量（键在、值恒 false＝又读成空）',
    !/'groups_degraded'\s*=>\s*false/.test(searchPhp));
  pass('L2 禁 分组腿的 catch 只剩 error_log 而无置位（＝把失败又读成空）',
    !/error_log\('\[tenonrail\] content\/search groups[^\n]*\);\s*\}/.test(searchPhp));
  pass('L2 禁 原文腿的 catch 只剩 error_log 而无赋值（未定义变量出口回来了）',
    !/error_log\('\[tenonrail\] content\/search yuanwen[^\n]*\);\s*\}/.test(searchPhp));
  pass('L2 禁 原文腿把失败写成空态（空数组只许在 try 之前初始化，写进 catch 就又与空同形）',
    !/catch \(Throwable \$e\) \{\s*error_log\('[^\n]*content\/search yuanwen[\s\S]{0,120}?\$yuanwenHits = \[\];/.test(searchPhp));
  pass('L2 禁 拉黑标记的未知写回 false（把未知当否定）',
    !/catch \(PDOException \$e\) \{\s*(?:error_log\([^\n]*\);\s*)?\$isBlockedByViewer = false;/.test(targetPhp));
  pass('L2 禁 拉黑标记的未知写回 0（同上一格的数字形）',
    !/catch \(PDOException \$e\) \{\s*(?:error_log\([^\n]*\);\s*)?\$isBlockedByViewer = 0;/.test(targetPhp));
  const baseSrc = read(BASE);
  pass('L2 禁 基线裁定被清空', !/decision:\s*""/.test(baseSrc));
  pass('L2 禁 基线行被清空', !/rows:\s*\[\s*\]/.test(baseSrc));
  const toolSrc = read('scripts/tenonrail-catch-log-audit.cjs');
  pass('!/ 看门狗式反棘轮：工具里不得再有 ignore 等值常量', !/ignoreN !== \d+/.test(toolSrc) && !/counts\.ignore === \d+/.test(toolSrc));
  pass('!/ 到期比较不得写死日历常量（须走现读挂钟）', !/2026-\d\d-\d\d/.test(toolSrc));
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  pass('!/ 本套件不得退回 counts.ignore 等值断言', !/counts\.ignore === \d+/.test(selfSrc));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch4', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
