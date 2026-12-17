'use strict';
/**
 * 鲁班锁 · 特区总图纸骨架与机械审（2026-11-18）
 *
 * `--plan --zone` 出绞杀块图纸骨架。`--blueprint` 碰到 `体裁：总图纸` 且有 `## 围墙`
 * 走这一套，不套产品刀四十一节。不改全局 `--shell`。
 *
 * 只拦形：缺节、六列表头、零刀格、围墙路径不在盘上、PHP require 漏进围墙、
 * 对外名字只在围墙外有定义。「句子写得对不对」不审。
 */
const path = require('path');

const ZONE_HEADS = [
  '页', '围墙', '对外', '依赖', '骨和老画面', '套件', '分格表',
  '删页', '灯', '失败回旧', '离开全量', '加载', '新功能落点',
  '格边界', '行为表', '不做',
];
const ZONE_CELL_COLS = ['格', '类型', '稿', '套件', '删页', '灯'];
const EXPORT_COLS = ['名字', '入参形状', '返回形状', '失败时返回什么'];
const DEP_COLS = ['调哪一块', '哪个函数', '返回空时画面', '抛错时画面'];
const KEEP_COLS = ['文件名', '为什么必须留', '不留会怎样'];
const BONE_COLS = ['函数名', '当前被谁用', '留到第几张', '那一张的格 id'];

function isZoneDoc(md) {
  const id = require('./tenonrail-plan-deep-root.cjs').parseIdentity(md);
  return id.kind === '总图纸' && id.lane === '特区';
}

function headsOf(md) {
  const out = [];
  String(md || '').split(/\r?\n/).forEach(function (ln) {
    const m = /^##\s+(.+?)\s*$/.exec(ln);
    if (!m) return;
    const name = m[1].replace(/（.*$/, '').replace(/\(.*$/, '').trim();
    out.push(name);
  });
  return out;
}

function hasHead(md, name) {
  return headsOf(md).some(function (h) { return h === name || h.indexOf(name) === 0; });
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
    if (/^\s*```/.test(ln)) { rows.length = 0; continue; }
    if (ln.charAt(0) !== '|') continue;
    const body = ln.replace(/^\|/, '').replace(/\|$/, '');
    rows.push(body.split('|').map(function (x) { return x.trim(); }));
  }
  if (!rows.length) return null;
  let start = 1;
  if (rows.length > 1 && rows[1].every(function (x) { return /^:?-{2,}:?$/.test(x.replace(/\s/g, '')); })) start = 2;
  return { head: rows[0], data: rows.slice(start) };
}

function wallFiles(md) {
  const lines = String(md || '').split(/\r?\n/);
  let inSec = false;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^##\s+/.test(ln)) {
      if (inSec) break;
      inSec = /^##\s+围墙(?:\s|$|[（(])/.test(ln);
      continue;
    }
    if (!inSec) continue;
    /* 只收列表行。段里点名「不进围墙」的反引号不是围墙件。 */
    if (!/^\s*-\s+/.test(ln)) continue;
    const m = /`([^`]+)`/g;
    let hit;
    while ((hit = m.exec(ln))) {
      const p = hit[1].replace(/\\/g, '/');
      if (/\.(js|php|cjs)$/.test(p) || p.indexOf('content/') === 0) out.push(p);
    }
  }
  const seen = {};
  return out.filter(function (p) { if (seen[p]) return false; seen[p] = 1; return true; });
}

function exportNames(md) {
  const t = tableAfter(md, '对外');
  if (!t) return [];
  return t.data.map(function (r) {
    return String(r[0] || '').replace(/`/g, '').trim();
  }).filter(Boolean);
}

function slugOf(title) {
  return String(title || '特区').replace(/[\s/\\:*?"<>|]+/g, '-').replace(/-+/g, '-').slice(0, 40);
}

function vOf(now) {
  const d = now || new Date();
  const p = function (x) { return (x < 10 ? '0' : '') + x; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'a';
}

function buildZonePlan(opts) {
  opts = opts || {};
  const na = [];
  const target = String(opts.target || '').replace(/\\/g, '/');
  if (!target) return { ok: false, why: '--plan --zone 必须给一个目标总图纸路径', na: na };
  if (target.indexOf('docs/') !== 0) return { ok: false, why: '--plan 只写 docs/ 下的总图纸：' + target, na: na };
  if (!/\.md$/i.test(target)) return { ok: false, why: '--plan 的目标必须是 .md：' + target, na: na };
  const n = opts.cells == null ? 2 : Number(opts.cells);
  if (!isFinite(n) || n < 1 || n > 60) return { ok: false, why: '--zone 的 --cells 只收 1–60：' + opts.cells, na: na };
  const title = String(opts.title || '') || slugOf(target.split('/').pop().replace(/\.md$/i, ''));
  const ver = String(opts.ver || '') || vOf(opts.now);
  const prefix = String(opts.prefix || 'S');
  const slug = slugOf(title);
  const claimDraft = 'docs/wip/_drafts/' + slug + '-认领-' + ver.slice(0, 10) + '.md';
  const rows = [];
  rows.push('| ' + prefix + '-01 | knife | ' + claimDraft + ' | | | |');
  for (let i = 2; i <= n; i++) {
    const id = prefix + '-' + (i < 10 ? '0' + i : String(i));
    const holdDraft = 'docs/wip/_drafts/' + slug + '-' + id + '-' + ver.slice(0, 10) + '.md';
    rows.push('| ' + id + ' | hold | ' + holdDraft + ' | | | |');
  }
  const md = [
    '# ' + title,
    '',
    '对照标准：docs/鲁班锁-实施方案标准规范.md  ',
    '文档版本：' + ver + '  ',
    '状态：未开刀  ',
    '体裁：总图纸  ',
    '通道：特区  ',
    '写作成稿：未齐  ',
    '预修改：未启动  ',
    '发版：不准（本件是总账；子刀各自标通道）  ',
    '',
    '本件是**总图纸**：绞杀一块。节表抄 `docs/02-在途-鲁班锁-绞杀特区总规划-2026-11-17.md`。',
    '第一格是认领刀，其余格默认 hold（删老画面）。子稿不写进这张。不改全局 `--shell`。',
    '',
    '## 为什么是这几格',
    '',
    '- ' + prefix + '-01：围墙认领。本块套件 `reads` 盖住围墙每一个文件，并挂名单断言。',
    '- 其余格：删老画面停点。主人点名那一页、那一次才删。',
    '',
    '## 页',
    '',
    '（待填：这一块有哪些页，哪些还留着老画面。主人能点的每一面都要写上。）',
    '',
    '## 围墙',
    '',
    '（待填：文件名单，一行一个路径。名单外的改动不算这一块。）',
    '',
    '## 对外',
    '',
    '| 名字 | 入参形状 | 返回形状 | 失败时返回什么 |',
    '|---|---|---|---|',
    '',
    '## 依赖',
    '',
    '| 调哪一块 | 哪个函数 | 返回空时画面 | 抛错时画面 |',
    '|---|---|---|---|',
    '',
    '## 骨和老画面',
    '',
    '| 函数名 | 当前被谁用 | 留到第几张 | 那一张的格 id |',
    '|---|---|---|---|',
    '',
    '## 套件',
    '',
    '（待填：哪几把套件打开围墙里的每一个文件。有文件没人打开过，这块还没出全量。）',
    '',
    '## 分格表（机器可读，`--roadmap` 只读这一节）',
    '',
    '| ' + ZONE_CELL_COLS.join(' | ') + ' |',
    '|' + ZONE_CELL_COLS.map(function () { return '---'; }).join('|') + '|',
  ].concat(rows).concat([
    '',
    '> 类型：`knife` 刀／`hold` 删页停点。认领格稿名带「认领」，`--seed-missing` 走闸面刀。',
    '> 稿：必须是 `docs/` 下的 `.md`。停点格不起稿。',
    '> 套件：刀必填。删页写灯账键，灯只许 base／code／link／impact。',
    '',
    '## 删页',
    '',
    '哪一页要主人点名才删。删老画面的格类型写 `hold`，不写成 `knife`。不写自动删。',
    '',
    '## 灯',
    '',
    '「灯」列只写 `base`、`code`、`link`、`impact` 之一，并且同一行写了删页。不把 `--supplement` 的全仓绿抄进这一列。',
    '',
    '## 失败回旧',
    '',
    '删之前：脚本失败、`mount` 抛错、宿主空，回到老画面。删之后只剩退回删之前的版本。',
    '',
    '## 离开全量',
    '',
    '围墙认领齐之后，这一块的改动不再进全量 clean。地板、质量扫描、病毒钟、反证、回滚演练仍跑。发版闸等认领齐了再改一次。',
    '',
    '## 加载',
    '',
    '| 文件名 | 为什么必须留 | 不留会怎样 |',
    '|---|---|---|',
    '',
    '新画面按需加载，不进启动包。现网还在首包里的，是债，不是「本张故意不移」。',
    '',
    '## 新功能落点',
    '',
    '新功能、新页面、新的过场画在 Vue 岛上。岛不进启动包。旧文件只在已有的提交点上调用岛的显隐。修旧赋值仍改旧文件里那一次赋值，不为此新开岛，也不把新画面写进旧主文件。',
    '',
    '## 格边界',
    '',
    '| 格 | 只做什么 | 明确不做 |',
    '|---|---|---|',
    '| ' + prefix + '-01 | 围墙认领与名单断言 | 不改产品画面，不删老卡，不改发版闸 |',
    '',
    '## 行为表',
    '',
    '只改这张图纸、不改画面，不改行为表。以后改到某一行，再在那一刀里把网页枝和 App 枝两个函数名写进本块套件。',
    '',
    '## 不做',
    '',
    '- 不顺手改下一块。不在围墙没齐时改发版闸。',
    '- 不把当前曲和队列复制进这一块。不把正在响、最后一次点击、画面标题收成一个字段。',
    '- 不把叠层关层函数（定义在围墙外的文件里）写成这一块的对外名单。',
    '- 子稿的四十一节写在子稿里，不写进这张节表。不改全局 `--shell`。',
    '',
    '## 排期与队列',
    '',
    '```',
    'node scripts/tenonrail-draft-machine.cjs --blueprint ' + target,
    'node scripts/tenonrail-draft-machine.cjs --roadmap ' + target + ' --write=scripts/knife-params/<线名>.json --seed-missing',
    'node scripts/tenonrail-draft-machine.cjs --once --line=scripts/knife-params/<线名>.json',
    'node scripts/tenonrail-knife-line.cjs --once --line=scripts/knife-params/<线名>.json --cell=<格id>',
    '```',
    '',
    '## 变更日志',
    '',
    '- ' + ver + '：`--plan --zone` 立特区骨架。',
    '',
  ]).join('\n');
  return {
    ok: true, md: md, cells: n, title: title, ver: ver, target: target, zone: true,
    claimDraft: claimDraft, na: na,
  };
}

function colOk(head, want) {
  const h = (head || []).join('|');
  return want.every(function (c) { return h.indexOf(c) >= 0; });
}

function auditZone(md, opts) {
  opts = opts || {};
  const src = String(md || '');
  const problems = [];
  const gaps = [];
  ZONE_HEADS.forEach(function (h) {
    if (!hasHead(src, h)) problems.push('缺节「' + h + '」');
  });
  const grid = tableAfter(src, '分格表');
  if (grid) {
    if (!colOk(grid.head, ZONE_CELL_COLS)) {
      problems.push('分格表头不是六列（格、类型、稿、套件、删页、灯）');
    }
    const knives = grid.data.filter(function (r) {
      return String(r[1] || '').trim() === 'knife';
    });
    if (!knives.length) problems.push('特区图纸没有刀格：删页 hold 不能当施工线');
  } else if (hasHead(src, '分格表')) {
    problems.push('分格表节在，但没有表');
  }
  const exp = tableAfter(src, '对外');
  if (exp && !colOk(exp.head, EXPORT_COLS)) problems.push('对外表头缺列（名字、入参形状、返回形状、失败时返回什么）');
  if (exp && !exp.data.length) gaps.push('对外只有表头、没有一行函数');
  const dep = tableAfter(src, '依赖');
  if (dep && !colOk(dep.head, DEP_COLS)) problems.push('依赖表头缺列');
  const load = tableAfter(src, '加载');
  if (load && !colOk(load.head, KEEP_COLS)) problems.push('加载表头缺列（文件名、为什么必须留、不留会怎样）');
  const bone = tableAfter(src, '骨和老画面');
  if (bone && !colOk(bone.head, BONE_COLS)) problems.push('骨和老画面表头缺列');
  if (!/不把当前曲/.test(src) || !/不把正在响/.test(src)) {
    problems.push('「不做」缺总规划必写句（不复制当前曲／不合成三行身份）');
  }
  const files = wallFiles(src);
  const exists = opts.exists || function () { return true; };
  const read = opts.read || function () { return ''; };
  files.forEach(function (rel) {
    let onDisk = true;
    try { onDisk = !!exists(rel); } catch (e) { onDisk = false; }
    if (!onDisk) problems.push('围墙路径不在盘上：' + rel);
  });
  const wallSet = {};
  files.forEach(function (p) { wallSet[p] = 1; });
  files.forEach(function (rel) {
    if (!/\.php$/.test(rel)) return;
    let text = '';
    try { text = String(read(rel) || ''); } catch (e) { text = ''; }
    const re = /require(?:_once)?\s+__DIR__\s*\.\s*'\/([^']+\.php)'/g;
    let m;
    while ((m = re.exec(text))) {
      const sib = path.posix.join(path.posix.dirname(rel), m[1]);
      if (!wallSet[sib]) gaps.push('围墙内 ' + rel + ' require 了 ' + sib + '，该文件不在围墙');
    }
  });
  const names = exportNames(src);
  names.forEach(function (name) {
    if (!/^[A-Za-z_$][\w$]*$/.test(name)) return;
    let inWall = false;
    let outside = false;
    files.forEach(function (rel) {
      let text = '';
      try { text = String(read(rel) || ''); } catch (e) { text = ''; }
      if (text.indexOf('function ' + name) >= 0) inWall = true;
    });
    const extra = opts.outsideFiles || [];
    extra.forEach(function (rel) {
      let text = '';
      try { text = String(read(rel) || ''); } catch (e) { text = ''; }
      if (text.indexOf('function ' + name) >= 0) outside = true;
    });
    if (!inWall && outside) gaps.push('对外「' + name + '」定义在围墙外，不是本块出口');
  });
  return {
    ok: problems.length === 0,
    zone: true,
    problems: problems,
    gaps: gaps,
    heads: ZONE_HEADS.slice(),
    wall: files,
    exports: names,
  };
}

function blueprintFromAudit(audit, planRel) {
  const a = audit || { problems: [], gaps: [] };
  const slots = [];
  a.problems.forEach(function (p, i) {
    slots.push({ id: 'zone-p' + (i + 1), required: true, hint: p });
  });
  a.gaps.forEach(function (g, i) {
    slots.push({ id: 'zone-g' + (i + 1), required: false, optional: true, hint: g });
  });
  const required = slots.filter(function (x) { return !x.optional; });
  return {
    ok: true,
    plan: planRel,
    genre: '总图纸',
    genreSource: 'zone',
    zone: true,
    slots: slots,
    slotCount: slots.length,
    requiredCount: required.length,
    optionalCount: slots.length - required.length,
    na: [],
    problems: a.problems,
    gaps: a.gaps,
    boundary: '特区总图纸：不套产品刀四十一节。缺节／零刀格／围墙路径不在盘上是必填槽；对外空表、require 漏件、关层写错出口是缺口。',
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const r = buildZonePlan({
    target: 'docs/wip/_drafts/某特区总图纸-2026-11-18.md',
    title: '设置特区总图纸', cells: 3, ver: '2026-11-18a', prefix: 'S',
  });
  pass('成件且格子数对', r.ok && r.cells === 3);
  pass('十六节都在骨架里', ZONE_HEADS.every(function (h) { return hasHead(r.md, h); }));
  pass('分格表六列', r.md.indexOf('| ' + ZONE_CELL_COLS.join(' | ') + ' |') >= 0);
  pass('第一格是认领刀', /\| S-01 \| knife \|/.test(r.md) && /认领/.test(r.claimDraft));
  pass('其余格是 hold', /\| S-02 \| hold \|/.test(r.md) && /\| S-03 \| hold \|/.test(r.md));
  pass('不做含三行身份', /不把当前曲/.test(r.md) && /不把正在响/.test(r.md));
  pass('isZoneDoc 认骨架', isZoneDoc(r.md));
  pass('骨架带特区通道', /^通道：特区\s*$/m.test(r.md));
  pass('日常总图纸不是特区', isZoneDoc('体裁：总图纸\n通道：日常\n\n## 分格表\n') === false);
  const a0 = auditZone(r.md, { exists: function () { return true; } });
  pass('空对外是缺口不是缺节', a0.ok && a0.gaps.some(function (g) { return /对外只有表头/.test(g); }));
  pass('骨架零刀不红（有 S-01 knife）', !a0.problems.some(function (p) { return /没有刀格/.test(p); }));
  const missing = auditZone('# x\n体裁：总图纸\n\n## 围墙\n\n## 分格表\n\n| 格 | 类型 | 稿 |\n|---|---|---|\n| A | hold | docs/a.md |\n', { exists: function () { return true; } });
  pass('缺节＋零刀格＝红', !missing.ok && missing.problems.some(function (p) { return /缺节/.test(p); })
    && missing.problems.some(function (p) { return /没有刀格/.test(p); }));
  const leak = auditZone([
    '体裁：总图纸', '', '## 页', '', '## 围墙', '',
    '- `content/a.php`', '',
    '## 对外', '', '| 名字 | 入参形状 | 返回形状 | 失败时返回什么 |', '|---|---|---|---|', '| `foo` | 无 | 无 | 无 |',
    '', '## 依赖', '', '| 调哪一块 | 哪个函数 | 返回空时画面 | 抛错时画面 |', '|---|---|---|---|',
    '', '## 骨和老画面', '', '| 函数名 | 当前被谁用 | 留到第几张 | 那一张的格 id |', '|---|---|---|---|',
    '', '## 套件', '', '## 分格表', '',
    '| 格 | 类型 | 稿 | 套件 | 删页 | 灯 |', '|---|---|---|---|---|---|',
    '| S-01 | knife | docs/a.md | | | |',
    '', '## 删页', '', '## 灯', '', '## 失败回旧', '', '## 离开全量', '',
    '## 加载', '', '| 文件名 | 为什么必须留 | 不留会怎样 |', '|---|---|---|',
    '', '## 新功能落点', '', '## 格边界', '', '## 行为表', '',
    '## 不做', '', '- 不把当前曲和队列复制进这一块。不把正在响、最后一次点击、画面标题收成一个字段。',
  ].join('\n'), {
    exists: function () { return true; },
    read: function (rel) {
      if (rel === 'content/a.php') return "require __DIR__ . '/b.php';\n";
      return '';
    },
    outsideFiles: ['content/js/tenonrailProfileOverlay.js'],
  });
  pass('PHP require 漏件进缺口', leak.gaps.some(function (g) { return /b\.php/.test(g); }));
  const closeMd = [
    '体裁：总图纸', '', '## 页', '', '## 围墙', '', '- `content/in.js`', '',
    '## 对外', '', '| 名字 | 入参形状 | 返回形状 | 失败时返回什么 |', '|---|---|---|---|',
    '| `closeSettingsOverlay` | 无 | 无 | 无 |',
    '', '## 依赖', '', '| 调哪一块 | 哪个函数 | 返回空时画面 | 抛错时画面 |', '|---|---|---|---|',
    '', '## 骨和老画面', '', '| 函数名 | 当前被谁用 | 留到第几张 | 那一张的格 id |', '|---|---|---|---|',
    '', '## 套件', '', '## 分格表', '',
    '| 格 | 类型 | 稿 | 套件 | 删页 | 灯 |', '|---|---|---|---|---|---|',
    '| S-01 | knife | docs/a.md | | | |',
    '', '## 删页', '', '## 灯', '', '## 失败回旧', '', '## 离开全量', '',
    '## 加载', '', '| 文件名 | 为什么必须留 | 不留会怎样 |', '|---|---|---|',
    '', '## 新功能落点', '', '## 格边界', '', '## 行为表', '',
    '## 不做', '', '- 不把当前曲和队列复制进这一块。不把正在响、最后一次点击、画面标题收成一个字段。',
  ].join('\n');
  const closeWrong = auditZone(closeMd, {
    exists: function () { return true; },
    read: function (rel) {
      if (rel === 'content/js/tenonrailProfileOverlay.js') return 'function closeSettingsOverlay() {}\n';
      return '';
    },
    outsideFiles: ['content/js/tenonrailProfileOverlay.js'],
  });
  pass('对外名字只在围墙外定义＝缺口', closeWrong.gaps.some(function (g) { return /closeSettingsOverlay/.test(g); }));
  const skipMd = [
    '体裁：总图纸', '', '## 围墙', '',
    '- `content/in.js`',
    '`content/out.js` 不进这张围墙。',
    '', '## 页'
  ].join('\n');
  const skipWall = wallFiles(skipMd);
  pass('围墙只收列表行，段里点名的反引号不算', skipWall.length === 1 && skipWall[0] === 'content/in.js');
  const bp = blueprintFromAudit({ problems: ['缺节「页」'], gaps: ['对外只有表头'] }, 'docs/z.md');
  pass('blueprint 必填槽＝问题数', bp.requiredCount === 1 && bp.optionalCount === 1 && bp.zone === true);
  return { ok: ok, lines: lines };
}

module.exports = {
  ZONE_HEADS: ZONE_HEADS,
  ZONE_CELL_COLS: ZONE_CELL_COLS,
  isZoneDoc: isZoneDoc,
  headsOf: headsOf,
  hasHead: hasHead,
  tableAfter: tableAfter,
  wallFiles: wallFiles,
  exportNames: exportNames,
  buildZonePlan: buildZonePlan,
  auditZone: auditZone,
  blueprintFromAudit: blueprintFromAudit,
  selfCheck: selfCheck,
};
