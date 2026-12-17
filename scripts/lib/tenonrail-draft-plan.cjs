'use strict';

/**
 * 鲁班锁 · 总图纸生成器（2026-11-16w，L-02「总图纸生成器」）
 *
 * 为什么有这一件：`--roadmap` 只能从**已有**的总图纸里派生格位表，从零造不出总图纸；
 * `tenonrail-draft-roadmap.cjs:roadmapTemplate` 只给出一张四列表，缺文首、路线段与边界段，
 * 凑不成一份可读的总图纸。于是「总图纸机器化生成」这半条链一直是空的——人得先手写一份
 * 合格的总图纸，机器才有东西可读。
 *
 * 本件只做一件事：**出骨架**。节名与四列表头逐字抄 `--roadmap` 认的那一套，
 * 保证生成件能被它直接读走；格与稿留空待人填，机器不猜分刀。
 *
 * 边界：零写入（只返回字符串，写盘归薄壳）、不生成子稿内容、不覆盖已存在的总图纸。
 */

/** `--roadmap` 认的四列表头。改这里必须同步 `tenonrail-draft-roadmap.cjs` 的 `columns()`，否则生成件读不回去。 */
const CELL_COLS = ['格', '类型', '稿', '套件'];

/** 生成件里 `## 分格表` 的表头行（逐字）。 */
function headRow() {
  return '| ' + CELL_COLS.join(' | ') + ' |';
}

function sepRow() {
  return '|' + CELL_COLS.map(function () { return '---'; }).join('|') + '|';
}

function slugOf(title) {
  return String(title || '总图纸').replace(/[\s/\\:*?"<>|]+/g, '-').replace(/-+/g, '-').slice(0, 60);
}

/**
 * 出一行格位。id 与稿路径都由题与前缀决定，人再改。
 * @returns {string} 表行
 */
function cellRow(opts, i) {
  const prefix = String(opts.prefix || 'G');
  const id = prefix + '-' + (i < 10 ? '0' + i : String(i));
  const draft = 'docs/wip/_drafts/' + slugOf(opts.title) + '-' + id + '-' + String(opts.ver || '').slice(0, 10) + '.md';
  return '| ' + id + ' | knife | ' + draft + ' | |';
}

/**
 * 出整份总图纸骨架。
 * @param {{target,title,ver,cells,prefix,now}} opts
 * @returns {{ok, md, cells, why, na}}
 */
function buildPlan(opts) {
  opts = opts || {};
  if (opts.close && opts.zone) return { ok: false, why: '--zone 与 --close 一次只准一个', na: [] };
  if (opts.close) return require('./tenonrail-draft-closeout.cjs').buildClosePlan(opts);
  if (opts.zone && String(opts.target || '').indexOf('播放特区') >= 0) {
    return require('./tenonrail-draft-playback.cjs').buildPlaybackPlan(opts);
  }
  if (opts.zone) return require('./tenonrail-draft-zone.cjs').buildZonePlan(opts);
  const na = [];
  const target = String(opts.target || '').replace(/\\/g, '/');
  if (!target) return { ok: false, why: '--plan 必须给一个目标总图纸路径', na: na };
  if (target.indexOf('docs/') !== 0) return { ok: false, why: '--plan 只写 docs/ 下的总图纸：' + target, na: na };
  if (!/\.md$/i.test(target)) return { ok: false, why: '--plan 的目标必须是 .md：' + target, na: na };

  const n = opts.cells == null ? 1 : Number(opts.cells);
  if (!isFinite(n) || n < 0 || n > 60) return { ok: false, why: '--cells 只收 0–60 的整数：' + opts.cells, na: na };

  const title = String(opts.title || '') || slugOf(target.split('/').pop().replace(/\.md$/i, ''));
  const ver = String(opts.ver || '') || vOf(opts.now);
  const rows = [];
  for (let i = 1; i <= n; i++) rows.push(cellRow({ prefix: opts.prefix, title: title, ver: ver }, i));

  const md = [
    '# ' + title,
    '',
    '对照标准：docs/鲁班锁-实施方案标准规范.md  ',
    '文档版本：' + ver + '  ',
    '状态：未开刀  ',
    '体裁：总图纸  ',
    '通道：日常  ',
    '写作成稿：未齐  ',
    '预修改：未启动  ',
    '发版：不准（本件是总账；子刀各自标通道）  ',
    '',
    '本件是**总图纸**：一张分格表把「' + title + '」拆成可逐格落刀的子件。'
      + '每一格须另写子稿、单独过闸、单独入库；禁止把多格打成一个 diff。',
    '',
    '## 为什么是这几格',
    '',
    '（待人填：每一格为什么存在，一条一句。机器不猜分刀，这一节留空不算缺。）',
    '',
    '## 分格表（机器可读，`--roadmap` 只读这一节）',
    '',
    headRow(),
    sepRow(),
  ].concat(rows.length ? rows : ['| <格id> | knife | docs/wip/_drafts/<子稿>.md | <套件名，可留空> |']).concat([
    '',
    '> 类型：`knife` 刀／`evidence` 取证件／`device`·`hold`·`stamp`·`out` 停点格（永不被自动选）。',
    '> 稿：必须是 `docs/` 下的 `.md`；缺稿格由 `--seed` 起骨架。',
    '> 套件：刀必填（落刀后要点名跑）；取证件与停点格可留空。',
    '',
    '## 格边界',
    '',
    '| 格 | 只做什么 | 明确不做 |',
    '|---|---|---|',
    '',
    '## 新功能落点',
    '',
    '新功能、新页面、新的过场画在 Vue 岛上。岛不进启动包。旧文件只在已有的提交点上调用岛的显隐。修旧赋值仍改旧文件里那一次赋值，不为此新开岛，也不把新画面写进旧主文件。',
    '',
    '## 排期与队列',
    '',
    '（待人填。机器侧两条命令：）',
    '',
    '```',
    'node scripts/tenonrail-draft-machine.cjs --roadmap ' + target + ' --write=scripts/knife-params/<线名>.json --seed-missing',
    'node scripts/tenonrail-line-orchestrator.cjs --next --line=scripts/knife-params/<线名>.json',
    '```',
    '',
    '## 变更日志',
    '',
    '- ' + ver + '：立稿（`--plan` 生成骨架；格与稿待人填）。',
    '',
  ]).join('\n');

  return { ok: true, md: md, cells: rows.length, title: title, ver: ver, target: target, na: na };
}

/** 版本号＝当天日期档（与 `tenonrail-draft-seed.cjs` 的 `defaultVer` 同口径，不另立一份）。 */
function vOf(now) {
  const d = now || new Date();
  const p = function (x) { return (x < 10 ? '0' : '') + x; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'a';
}

/** 退码：0 成／1 目标已存在／2 用法红。 */
function planExitCode(r) {
  r = r || {};
  if (r.ok) return 0;
  if (r.exists) return 1;
  return 2;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const r = buildPlan({ target: 'docs/wip/_drafts/某专项总图纸-2026-11-16.md', cells: 3, ver: '2026-11-16a' });
  pass('成件且格子数对', r.ok && r.cells === 3);
  pass('新功能落在 Vue 岛', r.ok && r.md.indexOf('新功能、新页面、新的过场画在 Vue 岛上。') >= 0);
  pass('文首带体裁与状态', r.ok && /^体裁：总图纸\s*$/m.test(r.md) && /^通道：日常\s*$/m.test(r.md) && /^状态：未开刀\s*$/m.test(r.md));
  pass('分格表头逐字是四列', r.ok && r.md.indexOf('| ' + CELL_COLS.join(' | ') + ' |') >= 0);
  pass('格 id 带零填充', r.ok && /\| G-01 \| knife \|/.test(r.md) && /\| G-03 \| knife \|/.test(r.md));
  pass('稿路径落在 docs/wip/_drafts/', r.ok && /docs\/wip\/_drafts\/[^\s|]+-G-01-2026-11-16\.md/.test(r.md));
  pass('不许写 scripts/', !buildPlan({ target: 'scripts/x.md' }).ok);
  pass('只收 .md', !buildPlan({ target: 'docs/x.txt' }).ok);
  pass('--cells 越界即拒', !buildPlan({ target: 'docs/x.md', cells: 99 }).ok && !buildPlan({ target: 'docs/x.md', cells: -1 }).ok);
  pass('零格给示例行而不是空表', (function () {
    const z = buildPlan({ target: 'docs/x.md', cells: 0 });
    return z.ok && /<格id>/.test(z.md);
  })());
  pass('缺版本＝当天日期档', (function () {
    const d = buildPlan({ target: 'docs/x.md', now: new Date(2026, 10, 16) });
    return d.ok && d.ver === '2026-11-16a';
  })());
  pass('生成件能被 --roadmap 读回（表头与四列同名）', (function () {
    const road = require('./tenonrail-draft-roadmap.cjs');
    const one = buildPlan({ target: 'docs/wip/_drafts/往返-2026-11-16.md', cells: 2, ver: '2026-11-16a' });
    const p = road.parseRoadmap(one.md, { plan: 'docs/wip/_drafts/往返-2026-11-16.md' });
    /* 读回要的是「格数与 id 都在」。剩下的 problems 只会是「刀没点名套件」——
       那是待人填的提示，不是生成器的错：机器不替人决定要点名哪个套件。 */
    const rest = (p.problems || []).filter(function (x) { return !/没有点名套件/.test(x); });
    return (p.cells || []).length === 2 && rest.length === 0
      && (p.cells || []).every(function (c) { return /^G-0[12]$/.test(c.id); });
  })());
  const zoneSc = require('./tenonrail-draft-zone.cjs').selfCheck();
  pass('特区骨架自检绿', zoneSc.ok);
  const closeSc = require('./tenonrail-draft-closeout.cjs').selfCheck();
  pass('收口骨架自检绿', closeSc.ok);
  const playSc = require('./tenonrail-draft-playback.cjs').selfCheck();
  pass('播放骨架自检绿', playSc.ok);
  const play = buildPlan({
    target: 'docs/02-在途-鲁班锁-播放特区总图纸-2026-11-19.md',
    zone: true,
    ver: '2026-11-19b',
    title: '播放特区总图纸',
  });
  pass('--plan --zone 播放路径出 P-01 不出 S-01', play.ok && play.playback === true
    && /\| P-01 \| knife \|/.test(play.md) && play.md.indexOf('| S-01 |') < 0);
  const z = buildPlan({
    target: 'docs/wip/_drafts/zone-plan.md', zone: true, cells: 2, ver: '2026-11-18a', title: '设置特区总图纸',
  });
  pass('--plan --zone 出六列且第一格 knife', z.ok && /\| 格 \| 类型 \| 稿 \| 套件 \| 删页 \| 灯 \|/.test(z.md)
    && /\| S-01 \| knife \|/.test(z.md));
  const zp = require('./tenonrail-draft-roadmap.cjs').parseRoadmap(z.md, { plan: 'docs/wip/_drafts/zone-plan.md' });
  pass('--plan --zone 能被 --roadmap 读回且 knife≥1', zp.ok && zp.counts.knife >= 1 && zp.counts.stop >= 1);

  return { ok: ok, lines: lines };
}

module.exports = {
  CELL_COLS: CELL_COLS,
  headRow: headRow,
  buildPlan: buildPlan,
  planExitCode: planExitCode,
  selfCheck: selfCheck,
};
