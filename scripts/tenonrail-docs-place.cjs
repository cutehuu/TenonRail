'use strict';
/**
 * 鲁班锁 · 文档落位
 *
 * docs 根留主人每天要打开的手册、日常参考、脚本按原路径打开的底座，
 * 以及还没落地的在途稿（文首「状态：未开刀」或「状态：已开刀」，或下面的 OPEN）。
 * 已开刀仍在推进。交齐／过期／没有这两行状态的 02-在途- 进 docs/历史方案/。--check 红＝根上又有不该留的文件。
 *
 *   node scripts/tenonrail-docs-place.cjs --check
 *   node scripts/tenonrail-docs-place.cjs --apply
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');

/** 根上允许留下的文件。新增根文件必须先写进这里，并说明主人为什么每天要看。 */
const KEEP = {
  'README.md': 1,
  '01-日常-鲁班锁-文档目录索引-2026-10-30.md': 1,
  '鲁班锁-行为表.md': 1,
  '鲁班锁-实施方案标准规范.md': 1,
  '鲁班锁-改码规范.md': 1,
  '鲁班锁-运维维护手册.md': 1,
  '鲁班锁-发版手册-2026-11-12.md': 1,
  '鲁班锁-部署手册.md': 1,
  '鲁班锁-Vue技术手册-2026-11-15.md': 1,
  '鲁班锁-写稿机技术手册-2026-11-16.md': 1,
  '鲁班锁-落刀机技术手册-2026-11-15.md': 1,
  '鲁班锁-编排层技术手册-2026-11-16.md': 1,
  '鲁班锁-真删机技术手册-2026-11-17.md': 1,
  '鲁班锁-进化机技术手册-2026-11-22.md': 1,
  '鲁班锁-发版机技术手册-2026-11-18.md': 1,
  '鲁班锁-排障机技术手册-2026-11-20.md': 1,
  '鲁班锁-套件机技术手册-2026-11-20.md': 1,
  '鲁班锁-清扫机技术手册-2026-11-20.md': 1,
  '鲁班锁技术手册-2026-12-09.md': 1,
  '01-日常-鲁班锁-现场手册-2026-11-18.md': 1,
  '鲁班锁-全站车道说明.md': 1,
  /* 2026-11-26：这两份是架构机现行分册，AGENTS.md:68 点名入库机手册为分册、:70 点名其为
     "入库召唤唯一真相源"；审查机手册是第十册。原不在 KEEP 被误判去 docs/机器/，
     真按 --apply 搬走会断 AGENTS.md 的路径引用。无同名双份（docs/机器 下没有），留根。 */
  '鲁班锁-入库机技术手册-2026-11-24.md': 1,
  '鲁班锁-审查机技术手册-2026-11-25.md': 1,
  '鲁班锁-方案审核标准.md': 1,
  '鲁班锁-查根因链索引.md': 1,
  '鲁班锁-手测清单.md': 1,
  '鲁班锁-未修复缺陷清单.md': 1,
  '鲁班锁-质检被拦处理实施方案.md': 1,
  '鲁班锁-docs根旧稿处置.md': 1,
  '鲁班锁-播放器长会话退化维修实施方案.md': 1,
  '鲁班锁-免费版与收费版切换介绍-2026-11-08.md': 1,
  '鲁班锁-方案审后开刀固定流程-2026-10-29.md': 1,
  '鲁班锁-全局目录与主人表.md': 1,
  '模拟器套件目录.md': 1,
  '鲁班锁-SLO与可观测-读数与方案-2026-10-30.md': 1,
  '鲁班锁-SLO告警与值班口径-2026-10-30.md': 1,
  '鲁班锁-域名切回与一键切换方案-2026-10-29.md': 1,
  '鲁班锁-完美七件切片与排期-2026-10-30.md': 1
};

const HOMES = ['在途', '参考', '记录', '归档待办', '机器', '历史方案'];

/** 还没落地、留在 docs 根上的在途稿。未开刀用 OPEN；已开刀靠文首状态留根，不进这里。 */
const OPEN = {
  '02-在途-鲁班锁-绞杀特区总规划-2026-11-17.md': 1,
  '02-在途-鲁班锁-CI方案-2026-10-30.md': 1,
  '02-在途-鲁班锁-原生单份设计稿-2026-10-29.md': 1,
  '02-在途-鲁班锁-B1B2阻塞登记-2026-10-30.md': 1,
  '02-在途-鲁班锁-Web服务器HTTP2-Brotli运维工单.md': 1,
  '02-在途-鲁班锁-队列与三表打勾清单-2026-11-01.md': 1
};

function headLines(text) {
  return String(text || '').split(/\n/).slice(0, 25).join('\n');
}

function headOpen(text) {
  return /状态：\s*未开刀/.test(headLines(text));
}

function headCut(text) {
  return /状态：\s*已开刀/.test(headLines(text));
}

function placeOf(name, text) {
  const n = String(name || '');
  if (!n || KEEP[n] || OPEN[n]) return '';
  if (n === '鲁班锁-全局问题总账.md') return '历史方案';
  if (n === '鲁班锁-全局框架进度与落刀顺序.md') return '历史方案';
  if (n.indexOf('02-在途-') === 0) {
    /* 未开刀、已开刀都还在推进。已开刀 ≠ 交齐；中途搬进历史方案会让格位表找不到稿。 */
    if (headOpen(text) || headCut(text)) return '';
    return '历史方案';
  }
  if (n.indexOf('03-参考-') === 0) return '参考';
  if (n.indexOf('04-记录-') === 0 || n.indexOf('05-记录-') === 0) return '记录';
  if (n.indexOf('05-归档') === 0) return '归档待办';
  if (n.indexOf('Cursor稿-') === 0 || n.indexOf('Cursor交付-') === 0) return '机器';
  if (/发版记录|发版列车|决定记录|记录模板/.test(n)) return '记录';
  if (/评估|读数|复测|调查|裁决/.test(n)) return '参考';
  if (headCut(text)) return '历史方案';
  if (/实施方案\.md$/.test(n) || /方案\.md$/.test(n)) {
    if (headOpen(text)) return '';
    return '历史方案';
  }
  return '机器';
}

function rootMd() {
  return fs.readdirSync(DOCS).filter(function (n) {
    try { return /\.md$/i.test(n) && fs.statSync(path.join(DOCS, n)).isFile(); }
    catch (e) { return false; }
  });
}

function readDoc(n) {
  try { return fs.readFileSync(path.join(DOCS, n), 'utf8'); }
  catch (e) { return ''; }
}

function check() {
  const bad = [];
  rootMd().forEach(function (n) {
    const home = placeOf(n, readDoc(n));
    if (home) bad.push(n + ' → docs/' + home + '/');
  });
  return bad;
}

function apply() {
  const moved = [];
  rootMd().forEach(function (n) {
    const home = placeOf(n, readDoc(n));
    if (!home) return;
    const dir = path.join(DOCS, home);
    fs.mkdirSync(dir, { recursive: true });
    const from = path.join(DOCS, n);
    const to = path.join(dir, n);
    if (fs.existsSync(to)) throw new Error('目标已有同名文件：' + to);
    fs.renameSync(from, to);
    moved.push(home + '/' + n);
  });
  return moved;
}

function main() {
  const applyMode = process.argv.indexOf('--apply') >= 0;
  if (applyMode) {
    const moved = apply();
    process.stdout.write('moved ' + moved.length + '\n');
    moved.forEach(function (n) { process.stdout.write('  ' + n + '\n'); });
  }
  const bad = check();
  if (bad.length) {
    process.stdout.write('docs 根上不该留的文件 ' + bad.length + '：\n');
    bad.forEach(function (n) { process.stdout.write('  ' + n + '\n'); });
    process.exit(1);
  }
  process.stdout.write('docs 根落位：通过（' + rootMd().length + ' 份留在根上）\n');
}

module.exports = { KEEP: KEEP, OPEN: OPEN, HOMES: HOMES, placeOf: placeOf, check: check };

if (require.main === module) main();
