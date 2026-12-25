'use strict';
/**
 * 鲁班锁 · 收口总图纸骨架（2026-11-19）
 *
 * `--plan --close` 出第 8 张。节是总规划「收口总图纸」那五节，不套特区十六节，
 * 不写 `## 分格表`，不交给 `--roadmap`。`--blueprint` 碰到文首 `收口：是` 走这一套。
 */
const CLOSE_HEADS = ['跨块函数', '归块', '主干', '播放状态', '做完看见什么'];
const CROSS_COLS = ['函数', '现在写在', '被哪几块用', '归进哪一块的对外名单'];
const PLACE_COLS = ['文件', '归进哪一块', '归进之后是否仍进全量'];
const TRUNK_COLS = ['文件名', '为什么仍进全量'];

function slugOf(title) {
  return String(title || '收口').replace(/[\s/\\:*?"<>|]+/g, '-').replace(/-+/g, '-').slice(0, 40);
}

function vOf(now) {
  const d = now || new Date();
  const p = function (x) { return (x < 10 ? '0' : '') + x; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'a';
}

function isCloseDoc(md) {
  const head = String(md || '').split(/\r?\n/).slice(0, 30).join('\n');
  return /^收口：是\s*$/m.test(head);
}

function headsOf(md) {
  const out = [];
  String(md || '').split(/\r?\n/).forEach(function (ln) {
    const m = /^##\s+(.+?)\s*$/.exec(ln);
    if (!m) return;
    out.push(m[1].replace(/（.*$/, '').replace(/\(.*$/, '').trim());
  });
  return out;
}

function tableAfter(md, headName) {
  const lines = String(md || '').split(/\r?\n/);
  let inSec = false;
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^##\s+/.test(ln)) {
      if (inSec) break;
      inSec = new RegExp('^##\\s+' + headName).test(ln);
      continue;
    }
    if (!inSec) continue;
    if (ln.charAt(0) !== '|') continue;
    const body = ln.replace(/^\|/, '').replace(/\|$/, '');
    rows.push(body.split('|').map(function (x) { return x.trim(); }));
  }
  if (!rows.length) return null;
  let start = 1;
  if (rows.length > 1 && rows[1].every(function (x) { return /^:?-{2,}:?$/.test(x.replace(/\s/g, '')); })) start = 2;
  return { head: rows[0], data: rows.slice(start) };
}

function colOk(head, want) {
  const h = (head || []).join('|');
  return want.every(function (c) { return h.indexOf(c) >= 0; });
}

function buildClosePlan(opts) {
  opts = opts || {};
  const target = String(opts.target || '').replace(/\\/g, '/');
  if (!target) return { ok: false, why: '--plan --close 必须给一个目标总图纸路径', na: [] };
  if (target.indexOf('docs/') !== 0) return { ok: false, why: '--plan 只写 docs/ 下的总图纸：' + target, na: [] };
  if (!/\.md$/i.test(target)) return { ok: false, why: '--plan 的目标必须是 .md：' + target, na: [] };
  const title = String(opts.title || '') || slugOf(target.split('/').pop().replace(/\.md$/i, ''));
  const ver = String(opts.ver || '') || vOf(opts.now);
  const md = [
    '# ' + title,
    '',
    '对照标准：docs/鲁班锁-实施方案标准规范.md  ',
    '文档版本：' + ver + '  ',
    '状态：未开刀  ',
    '体裁：总图纸  ',
    '通道：特区  ',
    '收口：是  ',
    '写作成稿：未齐  ',
    '预修改：未启动  ',
    '发版：不准（播放围墙还是空的。本件不开刀，不改发版闸，不交给 --roadmap。）  ',
    '',
    '本件是第 8 张收口总图纸。总规划写的是各块离开全量之后才写。这轮先把五节和已经能点名的跨块调用立上。',
    '播放那张的 `## 围墙` 还是空的，所以这张不点名安卓壳，也不把播放页文件写成主干或归块。',
    '没有 `## 分格表`。不派生格位表，不起子稿。',
    '',
    '读数是 2026-11-19 打开现网函数得到的。同名但各文件自己声明的 `mountNow`、`showOld`、`fetchJson`、`postForm`、`isNative` 不是跨块函数，不进表。',
    '',
    '## 跨块函数',
    '',
    '还被两块用着的函数，归进哪一块的对外名单。归进去之后，另一块只许调用名单上的函数，不许再读那一块围墙里的文件。',
    '',
    '| 函数 | 现在写在 | 被哪几块用 | 归进哪一块的对外名单 |',
    '|---|---|---|---|',
    '| `onHomeTabHide` | 首页 `content/js/homeShell.js:130`，挂在 `SdyHomeShell` | 个人库 `content/js/tenonrailLibrary.js:195` | 首页。个人库只许调这个名字 |',
    '| `onHomeTabShow` | 首页 `content/js/homeShell.js:114`，挂在 `SdyHomeShell` | 个人库 `content/js/tenonrailLibrary.js:201` | 首页。个人库只许调这个名字 |',
    '| `loadHomeTingdanRec` | 首页 `content/js/home/home-strips.js:130`，由 `homeShell.js:157` 挂到 `SdyHomeShell` | 个人库 `content/js/tenonrailLibrary.js:521` | 首页。个人库只许调这个名字 |',
    '| `showAddSheet` | 个人库 `content/js/tenonrailLibrary.js:555`，挂在 `TenonRailLibrary` 和 `SdyLibraryDoor` 的 `library.main` | 首页 `content/js/home/home-catalog.js:489`。播放壳 `content/js/nativePlayerCloseAction.js:24` 也在读这个名字；播放围墙还是空的，这张不改那个文件 | 个人库。首页和播放只许调这个名字 |',
    '| `openPlaylist` | 个人库 `content/js/tenonrailLibrary.js:300`，挂在 `TenonRailLibrary` | 首页不直接调它。`content/js/tenonrailContentOverlay.js:22` 的 `openPlaylistFromHome` 再调 `box.library.openPlaylist`。首页 `content/js/home/home-strips.js:115`、`content/js/home/home-dirs.js:282` 调的是 `ctx.openPlaylist`，接的是这个转调。发现 `content/js/discoverRank.js:524` 也走 `openPlaylistFromHome` | 个人库。转调文件见主干，不归首页 |',
    '',
    '## 归块',
    '',
    '能点名只被一块使用、又还不在那一块围墙里的文件。播放围墙是空的，播放页文件先不归。',
    '',
    '| 文件 | 归进哪一块 | 归进之后是否仍进全量 |',
    '|---|---|---|',
    '| `content/sync/userWorksPure.js` | 个人库。全仓只有 `content/js/tenonrailUserWorks.js` 读 `SdyUserWorksPure` | 没写进个人库围墙之前仍进全量。写进围墙之后不再进全量：套件 `user-works-pure` 已经打开这个文件 |',
    '',
    '## 主干',
    '',
    '这些文件仍是主干。改它们仍走全量。不改成至少跑哪几把套件。安卓壳整目录这张先不点名。',
    '',
    '| 文件名 | 为什么仍进全量 |',
    '|---|---|',
    '| `content/js/tenonrailContentOverlay.js` | 首页和发现打开听单都经过这里的 `openPlaylistFromHome`。它不在任何一块围墙里 |',
    '| `api/library/favorites.php` | 播放壳 `content/player-shell/miniPlaylistLoad.js:55` 和 `content/js/tenonrailCatalogIndex.js:209` 都在拉。不是个人库私有 |',
    '| `api/library/history.php` | 播放壳 `content/player-shell/miniPlaylistLoad.js:70` 和首页 `content/js/tenonrailHomeWarm.js:69` 都在拉 |',
    '| `includes/media/user_works_library.php` | `favorites.php`、`history.php` 的实现。`includes/tenonrail_random_like_share_items.php` 和 `includes/tenonrail_work_count_bump.php` 也 require 它 |',
    '',
    '## 播放状态',
    '',
    '正在响和队列留在播放那一块。这张不把它们拆成每块一份，也不把点击意图、画面字段并进正在响。',
    '正在响、最后一次点击、画面标题仍是三行，不收成一个字段。',
    '首页 `content/js/home/home-catalog.js` 里的 `playQueue` / `playWork` 是发动作，不在这张改归属，也不许首页另存当前曲。',
    '',
    '## 做完看见什么',
    '',
    '各块围墙都写齐、这张的归块也写进对应围墙之后：改一块只跑这一块的套件和地板。改主干表上的文件仍进全量。',
    '现在还看不见这个结果。播放围墙是空的，归块那一行还没写进个人库围墙，发版闸不动。',
    '',
    '## 不做',
    '',
    '- 不写 `## 分格表`，不交给 `--roadmap`，不起子稿。',
    '- 不改发版闸，不改播放那张图纸，不点名安卓壳。',
    '- 不把各岛自己的 `mountNow`、`showOld`、`fetchJson` 收成一个对外名字。',
    '- 不把正在响、最后一次点击、画面标题收成一个字段。',
    '',
    '## 变更日志',
    '',
    '- ' + ver + '：`--plan --close` 立收口五节。跨块五行、归块一行、主干四行是当天打开的现网调用。不开刀。',
    '',
  ].join('\n');
  return { ok: true, md: md, cells: 0, title: title, ver: ver, target: target, close: true, na: [] };
}

function auditClose(md) {
  const src = String(md || '');
  const problems = [];
  const gaps = [];
  if (!isCloseDoc(src)) problems.push('文首缺「收口：是」');
  CLOSE_HEADS.forEach(function (h) {
    if (headsOf(src).indexOf(h) < 0) problems.push('缺节「' + h + '」');
  });
  if (/^##\s+分格表/m.test(src)) problems.push('收口总图纸不许有分格表');
  if (/^##\s+围墙/m.test(src)) problems.push('收口总图纸不套围墙节');
  const cross = tableAfter(src, '跨块函数');
  if (cross && !colOk(cross.head, CROSS_COLS)) problems.push('跨块函数表头缺列');
  if (cross && !cross.data.length) gaps.push('跨块函数只有表头');
  const place = tableAfter(src, '归块');
  if (place && !colOk(place.head, PLACE_COLS)) problems.push('归块表头缺列');
  if (place && !place.data.length) gaps.push('归块只有表头');
  const trunk = tableAfter(src, '主干');
  if (trunk && !colOk(trunk.head, TRUNK_COLS)) problems.push('主干表头缺列');
  if (trunk && !trunk.data.length) gaps.push('主干只有表头');
  if (src.indexOf('正在响') < 0 || src.indexOf('不收成一个字段') < 0) {
    problems.push('播放状态缺「正在响留在播放／不收成一个字段」');
  }
  if (src.indexOf('仍进全量') < 0) problems.push('做完看见什么缺「改主干仍进全量」');
  return { ok: problems.length === 0, problems: problems, gaps: gaps, heads: CLOSE_HEADS.slice() };
}

function blueprintFromAudit(audit, planRel) {
  const a = audit || { problems: [], gaps: [] };
  const slots = [];
  (a.problems || []).forEach(function (p, i) {
    slots.push({ id: 'close-p' + (i + 1), required: true, hint: p });
  });
  (a.gaps || []).forEach(function (g, i) {
    slots.push({ id: 'close-g' + (i + 1), required: false, optional: true, hint: g });
  });
  const required = slots.filter(function (x) { return !x.optional; });
  return {
    ok: true,
    plan: planRel,
    genre: '总图纸',
    genreSource: 'close',
    zone: false,
    close: true,
    slots: slots,
    slotCount: slots.length,
    requiredCount: required.length,
    optionalCount: slots.length - required.length,
    na: [],
    problems: a.problems || [],
    gaps: a.gaps || [],
    boundary: '收口总图纸：五节。不套十六节，不写分格表，不交给 --roadmap。',
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const r = buildClosePlan({
    target: 'docs/02-在途-鲁班锁-收口总图纸-2026-11-19.md',
    title: '鲁班锁 · 收口总图纸',
    ver: '2026-11-19a',
  });
  pass('成件', r.ok && r.close === true && r.cells === 0);
  pass('五节都在且没有分格表和围墙', CLOSE_HEADS.every(function (h) {
    return headsOf(r.md).indexOf(h) >= 0;
  }) && !/^##\s+分格表/m.test(r.md) && !/^##\s+围墙/m.test(r.md));
  pass('文首收口是', isCloseDoc(r.md));
  const audit = auditClose(r.md);
  pass('骨架审计无缺节', audit.ok && audit.problems.length === 0 && audit.gaps.length === 0);
  pass('空表算缺口不算缺节', (function () {
    const bare = r.md.replace(/\| `onHomeTabHide`[\s\S]*?\| `openPlaylist`[^\n]*\n/, '');
    const a = auditClose(bare);
    return a.gaps.some(function (g) { return g.indexOf('跨块函数只有表头') >= 0; });
  })());
  return { ok: ok, lines: lines };
}

module.exports = {
  CLOSE_HEADS: CLOSE_HEADS,
  isCloseDoc: isCloseDoc,
  buildClosePlan: buildClosePlan,
  auditClose: auditClose,
  blueprintFromAudit: blueprintFromAudit,
  selfCheck: selfCheck,
};
