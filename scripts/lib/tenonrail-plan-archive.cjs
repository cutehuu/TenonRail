'use strict';

/**
 * 完结方案进 docs/历史方案/（规范 §4.2-619）。
 * 日常文档留 docs 根。最后一刀落地且非日常则归档。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { statusIsOpened } = require('./tenonrail-plan-l2.cjs');
const { realFile } = require('./tenonrail-docs-rel.cjs');
const {
  isLastKnifeLanded,
  reviewDirName,
  ensureReviewCopies,
  refreshPlanMd,
  sameFileBytes,
} = require('./tenonrail-plan-review-copy.cjs');

const ROOT = path.join(__dirname, '..', '..');
const ARCHIVE_DIR = 'docs/历史方案';

const KEEP_ROOT = {
  '鲁班锁-行为表.md': 1,
  '鲁班锁-实施方案标准规范.md': 1,
  '鲁班锁-改码规范.md': 1,
  '鲁班锁-运维维护手册.md': 1,
  '鲁班锁-全站车道说明.md': 1,
  '鲁班锁-方案审核标准.md': 1,
  '鲁班锁-查根因链索引.md': 1,
  '鲁班锁-部署手册.md': 1,
  '鲁班锁-手测清单.md': 1,
  '鲁班锁-质检被拦处理实施方案.md': 1,
  '鲁班锁-docs根旧稿处置.md': 1,
  '鲁班锁-播放器长会话退化维修实施方案.md': 1,
  'README.md': 1,
};

/** 主人点名归档：未开刀停稿 / 过期进行中，不留根。 */
const DISPOSE_ARCHIVE = {
  '鲁班锁-可行性实施方案.md': 1,
  '鲁班锁-个人中心对齐乙项目方案.md': 1,
  '鲁班锁-首页视频实施方案.md': 1,
  '鲁班锁-设置播放喜欢池实施方案.md': 1,
  '鲁班锁-请求静默丢参体检实施方案.md': 1,
  '鲁班锁-随机页打开延迟维修实施方案.md': 1,
  '鲁班锁-随机页打开实施方案.md': 1,
  '鲁班锁-随机页秒开切曲评估实施方案.md': 1,
  '鲁班锁-随机页秒开切曲实施方案.md': 1,
  '鲁班锁-随机预拉结果实施方案.md': 1,
  '鲁班锁-首页预热与其余报错探针实施方案.md': 1,
  '鲁班锁-切曲前方缓冲实施方案.md': 1,
  '鲁班锁-热更OSS实施方案.md': 1,
  '鲁班锁-支付与安装插座实施方案.md': 1,
  '鲁班锁-一条链一个主人实施方案.md': 1,
  '鲁班锁-APK680前置单-2026-10-29.md': 1
};

/** 冻结套件仍 read('docs/…')，根上必须留文件（可与历史方案硬链）。 */
const FROZEN_PIN_PLANS = {
  '鲁班锁-开页字幕跟进度实施方案.md': 1,
  '鲁班锁-切曲字幕波形仍上一首维修实施方案.md': 1,
  '鲁班锁-短篇拆句一次实施方案.md': 1,
  '鲁班锁-播放页字幕卡住维修实施方案.md': 1,
  '鲁班锁-当前作品唯一真相源实施方案.md': 1
};

function isDailyKeep(basename) {
  return !!KEEP_ROOT[String(basename || '')];
}

/** 已落地旧形态实施方案（文首「已落地」「刀 X 已开」等）：与 §4.2-619 一致，整理时进历史方案；脚本读 `docs/某.md` 回落同名。 */
function isLandedLegacyPlan(md, basename) {
  if (!isPlanName(basename)) return false;
  if (isDailyKeep(basename) || isLiveRoot(basename)) return false;
  return isSpent(md, basename);
}

function isReportName(basename) {
  const n = String(basename || '');
  return /审核报告|上架前审计|上架前体检报告|审查报告|审查续报|可维护性摸底|修复目录与工期|验收报告/.test(n);
}

/** 过程件：查漏/纠偏/开刀记录/复核/托管单/发版记录——跟着刀走，刀完即归档，根上不留。 */
function isProcessRecord(basename) {
  const n = String(basename || '');
  if (isPlanName(n)) return false;
  if (/发版记录模板/.test(n)) return false;
  return /查漏|纠偏|开刀记录|复核与查漏补缺|托管\d+小时|本单提交单|并行只读审计|更正记录|失败文案|发版记录-20\d\d-\d\d-\d\d/.test(n);
}

function isPlanName(basename) {
  return /实施方案\.md$/.test(basename) || /方案\.md$/.test(basename);
}

function headBlob(md) {
  return String(md || '').slice(0, 2800);
}

function statusLine(md) {
  const m = headBlob(md).match(/状态[：:][^\n]*/);
  return m ? m[0] : '';
}

function statusCore(md) {
  return statusLine(md).replace(/^状态[：:]\s*/, '').replace(/\*\*/g, '').trim();
}

function isLiveUnopened(md, basename) {
  const h = headBlob(md);
  const st = statusLine(md);
  const core = statusCore(md);
  if (/勿再开刀/.test(core) && !/^未开刀/.test(core)) return false;
  if (/^未开刀/.test(core)) return true;
  if (/禁止未开刀/.test(st)) return true;
  if (/进行中|实施中/.test(st)) return true;
  if (/等新日志/.test(st)) return true;
  if (/刀 F[（(].{0,40}未开/.test(st) || /刀 F[（(].{0,40}未开/.test(h.slice(0, 900))) return true;
  if (/未改码/.test(st)) return true;
  if (/本轮（刀/.test(st)) return true;
  return false;
}

function isSpent(md, basename) {
  const h = headBlob(md);
  const st = statusLine(md);
  if (isReportName(basename)) return true;
  if (/体检\.md$/i.test(basename)) return true;
  if (/作废|已吸收|勿再开刀|已被.{0,80}取代|已收口|收口|已剥完|已实施|未实施|已按此方案执行|已齐|已完成|完成、|已过|已接|已改码/.test(st) ||
      /作废|已吸收|勿再开刀|已被.{0,80}取代|已收口|已剥完/.test(h.slice(0, 900))) {
    return true;
  }
  if (/只理顺逻辑|不改代码/.test(st) && !/未开刀/.test(st)) return true;
  if (/已落地/.test(st) && !/^未开刀/.test(statusCore(md))) return true;
  if (/刀.{0,60}已开/.test(st) && !/^未开刀/.test(statusCore(md)) && !/刀 F[（(].{0,40}未开/.test(st)) return true;
  const src = String(md || '');
  if (isLastKnifeLanded(src) || statusIsOpened(src)) return true;
  if (!/状态[：:]/.test(h) && (isPlanName(basename) || /清单\.md$/.test(basename) || /排障台/.test(basename))) {
    return true;
  }
  return false;
}

const LIVE_ROOT = {
  '鲁班锁-推荐类型合集转圈打不开维修实施方案.md': 1,
  '鲁班锁-docs根旧稿处置.md': 1,
  '鲁班锁-域名切回与一键切换方案-2026-10-29.md': 1
};

function isLiveRoot(basename) {
  return !!LIVE_ROOT[String(basename || '')];
}

/** 发版闭环还没走完（真未发/未上线），与 §4.2-615 口径一致。已发版不算待闭环。 */
function hasPendingShipState(md) {
  const src = String(md || '');
  if (/发版状态：已发版/.test(src)) return false;
  if (/发版状态：源码已落/.test(src)) return true;
  return false;
}

const SHIP_BASE_REL = 'regression/ship-base.txt';

function shipBaseSha(root) {
  const abs = path.join(root || ROOT, SHIP_BASE_REL.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return '';
  const sha = String(fs.readFileSync(abs, 'utf8') || '').trim().split(/\s+/)[0];
  return /^[0-9a-f]{7,40}$/i.test(sha) ? sha : '';
}

/** 方案钉住的开刀 commit；没钉返回空串。 */
function planCutCommit(md) {
  const m = String(md || '').match(/开刀 commit[^\n`]{0,10}`([0-9a-f]{7,40})`/);
  return m ? m[1] : '';
}

/**
 * 事实已发版：开刀 commit 已是 ship-base 的祖先。
 * ship-base 由 verify 成功那笔写入；发版窗口 main 禁提交，所以它是「包内容」的保守下界。
 * 不用文本「发版状态」当唯一判据——那个字段没人回填，旧稿会永远被当成待发。
 */
function shippedByBase(md, root) {
  const cut = planCutCommit(md);
  if (!cut) return false;
  const base = shipBaseSha(root);
  if (!base) return false;
  const r = spawnSync('git', ['merge-base', '--is-ancestor', cut, base], { cwd: root || ROOT, encoding: 'utf8' });
  return !!r && r.status === 0;
}

/** 纯判定：文本说「源码已落」，但事实已发版（或没改过码）的不算待发。 */
function effectivePendingShip(md, shipped) {
  const src = String(md || '');
  if (/发版状态：已发版/.test(src)) return false;
  if (shipped) return false;
  return /发版状态：源码已落/.test(src);
}

/**
 * 纯闸 / 工具 / 零产品码刀：源码已落未发也只表「不用发版包」，整理时直接归档。
 * 产品刀（性质或清单含 content|api|includes|mobile）待闭环则留 docs 根。
 */
function isPureGateOrToolPlan(md) {
  const src = String(md || '');
  const head = headBlob(src);
  const early = src.slice(0, 8000);
  if (/性质[：:]\s*\*\*产品/.test(early)) return false;
  if (/本刀产品文件清单[：:]\s*无/.test(src)) return true;
  if (/本刀产品文件清单[：:][^\n]*\b(content|api|includes|mobile)[/\\]/.test(src)) return false;
  if (/发版状态：[^\n]*\b(content|api|includes|mobile)[/\\]/.test(src)) return false;
  if (/性质[：:]\s*\*\*纯闸/.test(early)) return true;
  if (/非产品码刀|闸\/工具刀|工具刀/.test(early) && /零产品|0 产品/.test(early)) return true;
  if (/纯闸刀/.test(early) && /零产品码|0 产品码|不发版/.test(early)) return true;
  if (/零产品码/.test(head) && /不发版/.test(head.slice(0, 3500))) return true;
  return false;
}

function shouldDeferArchiveForShip(md, root) {
  if (!statusIsOpened(String(md || ''))) return false;
  if (!effectivePendingShip(md, shippedByBase(md, root))) return false;
  return !isPureGateOrToolPlan(md);
}

/** 与 tenonrail-cut-retro 的成本件字段同一套，不 require 它（它会转调 cut-guard，再转回本件）。 */
function costFileReady(basename, root) {
  const abs = path.join(root || ROOT, 'docs', 'plan-exec', '落刀复盘', String(basename || ''));
  if (!fs.existsSync(abs)) return false;
  const src = fs.readFileSync(abs, 'utf8');
  if (['区间：', '会话：', '成本表', '候选'].some(function (k) { return src.indexOf(k) < 0; })) return false;
  if (!['真改码', '编译', '闸与回归', '返工调查'].every(function (n) {
    return new RegExp('\\|\\s*' + n + '\\s*\\|').test(src);
  })) return false;
  if (/结论：\s*$/.test(src)) return false;
  return /结论：/.test(src);
}

/** 纯闸已开刀：开刀 commit 未钉，或落刀成本件未写完，先留在 docs 根。 */
function pureGateClosePending(md, basename, root) {
  if (!isPureGateOrToolPlan(md)) return false;
  if (!/开刀 commit：\s*`[0-9a-f]{7,40}`/.test(String(md || ''))) return true;
  return !costFileReady(basename, root);
}

function shouldArchive(md, basename, root) {
  if (isDailyKeep(basename)) return false;
  try {
    if (require('../tenonrail-docs-place.cjs').OPEN[basename]) return false;
  } catch (e) { /* 落位模块缺失时仍按状态判 */ }
  const src = String(md || '');
  if (statusIsOpened(src)) {
    if (shouldDeferArchiveForShip(src, root)) return false;
    if (pureGateClosePending(src, basename, root)) return false;
    return true;
  }
  if (isLiveRoot(basename)) return false;
  if (DISPOSE_ARCHIVE[basename]) return true;
  if (isProcessRecord(basename)) return true;
  if (isLiveUnopened(md, basename)) return false;
  if (isSpent(md, basename)) return true;
  if (isReportName(basename)) return true;
  return false;
}

function archiveRel(basename) {
  return ARCHIVE_DIR + '/' + basename;
}

function reviewDirRel(basename) {
  return 'docs/' + reviewDirName('docs/' + basename);
}

function reviewDirArchiveRel(basename) {
  return ARCHIVE_DIR + '/' + reviewDirName('docs/' + basename);
}

/** 手写递归删除：本机 Node 对中文路径调 fs.rmSync(recursive) 会无栈直接杀进程（exit 127）。 */
function rmDirTree(dir) {
  if (!fs.existsSync(dir)) return;
  let st;
  try {
    st = fs.lstatSync(dir);
  } catch (e) {
    return;
  }
  if (!st.isDirectory()) {
    fs.unlinkSync(dir);
    return;
  }
  fs.readdirSync(dir).forEach(function (n) {
    rmDirTree(path.join(dir, n));
  });
  fs.rmdirSync(dir);
}

function planMdLivePaths(basename, root) {
  root = root || ROOT;
  const live = path.join(root, 'docs', basename);
  const inReview = path.join(root, 'docs', reviewDirName('docs/' + basename), basename);
  const out = [];
  if (fs.existsSync(live) && fs.statSync(live).isFile()) out.push(live);
  if (fs.existsSync(inReview) && fs.statSync(inReview).isFile()) out.push(inReview);
  return out;
}

function shouldTuckIntoReview(md, basename, root) {
  if (isDailyKeep(basename)) return false;
  const src = String(md || '');
  if (!statusIsOpened(src)) return false;
  if (shouldDeferArchiveForShip(src, root)) return false;
  if (pureGateClosePending(src, basename, root)) return false;
  return true;
}

/** 已开刀：正文只留在 docs/{名}-待核文件/{名}.md，根上删掉副本（闸回落读待核夹）。 */
function tuckPlanMdIntoReview(basename, root) {
  root = root || ROOT;
  const live = path.join(root, 'docs', basename);
  if (!realFile(live)) {
    return { ok: false, skipped: true, reason: 'no-root-md' };
  }
  const md = fs.readFileSync(live, 'utf8');
  if (!shouldTuckIntoReview(md, basename, root)) {
    return { ok: false, skipped: true, reason: 'no-tuck' };
  }
  const planRel = 'docs/' + basename;
  try {
    ensureReviewCopies(md, planRel, root);
  } catch (e) {
    /* 待核夹拷本失败不挡挪正文 */
  }
  refreshPlanMd(planRel, root);
  const destRoot = path.join(root, 'docs', reviewDirName(planRel));
  const dest = path.join(destRoot, basename);
  fs.mkdirSync(destRoot, { recursive: true });
  if (!fs.existsSync(dest) || !sameFileBytes(live, dest)) {
    fs.copyFileSync(live, dest);
  }
  fs.unlinkSync(live);
  return { ok: true, from: 'docs/' + basename, to: reviewDirRel(basename) + '/' + basename };
}

function moveReviewDirToArchive(basename, root) {
  root = root || ROOT;
  const dirName = reviewDirName('docs/' + basename);
  const src = path.join(root, 'docs', dirName);
  const destDir = path.join(root, ARCHIVE_DIR.replace(/\//g, path.sep), dirName);
  if (!fs.existsSync(src)) return { ok: false, skipped: true, reason: 'no-review-dir' };
  fs.mkdirSync(path.dirname(destDir), { recursive: true });
  if (fs.existsSync(destDir)) rmDirTree(destDir);
  fs.renameSync(src, destDir);
  return { ok: true, from: 'docs/' + dirName, to: reviewDirArchiveRel(basename) };
}

function moveToArchive(basename, root) {
  root = root || ROOT;
  const live = path.join(root, 'docs', basename);
  const inReview = path.join(root, 'docs', reviewDirName('docs/' + basename), basename);
  let src = '';
  if (realFile(live)) src = live;
  else if (realFile(inReview)) src = inReview;
  else return { ok: false, reason: 'missing' };
  const destDir = path.join(root, ARCHIVE_DIR.replace(/\//g, path.sep));
  const dest = path.join(destDir, basename);
  fs.mkdirSync(destDir, { recursive: true });
  if (fs.existsSync(dest)) {
    fs.unlinkSync(dest);
  }
  fs.renameSync(src, dest);
  const reviewMove = moveReviewDirToArchive(basename, root);
  return {
    ok: true,
    from: src.indexOf('-待核文件') >= 0 ? reviewDirRel(basename) + '/' + basename : 'docs/' + basename,
    to: archiveRel(basename),
    reviewDir: reviewMove.ok ? reviewMove.to : reviewMove.skipped ? '' : '',
  };
}

function archiveIfLastKnife(md, planRel, root) {
  root = root || ROOT;
  const base = path.basename(String(planRel || ''));
  if (!shouldArchive(md, base, root)) return { ok: true, skipped: true };
  if (/历史方案/.test(String(planRel || ''))) return { ok: true, skipped: true };
  return moveToArchive(base, root);
}

function listDocsRootMd(root) {
  root = root || ROOT;
  const dir = path.join(root, 'docs');
  return fs.readdirSync(dir).filter(function (n) {
    return /\.md$/i.test(n) && fs.statSync(path.join(dir, n)).isFile();
  });
}

function classifyDocsRoot(root) {
  root = root || ROOT;
  const keep = [];
  const move = [];
  listDocsRootMd(root).forEach(function (n) {
    const md = fs.readFileSync(path.join(root, 'docs', n), 'utf8');
    if (shouldArchive(md, n)) move.push(n);
    else keep.push(n);
  });
  return { keep: keep, move: move };
}

function restorePendingShipFromArchive(root) {
  root = root || ROOT;
  const hist = path.join(root, ARCHIVE_DIR.replace(/\//g, path.sep));
  const docs = path.join(root, 'docs');
  const restored = [];
  if (!fs.existsSync(hist)) return restored;
  fs.readdirSync(hist).forEach(function (n) {
    if (!/\.md$/i.test(n) || !isPlanName(n)) return;
    if (isDailyKeep(n)) return;
    const histMd = path.join(hist, n);
    const md = fs.readFileSync(histMd, 'utf8');
    if (!shouldDeferArchiveForShip(md, root)) return;
    let live = path.join(docs, n);
    try {
      const home = require('../tenonrail-docs-place.cjs').placeOf(n, md);
      if (home) {
        const dir = path.join(docs, home);
        fs.mkdirSync(dir, { recursive: true });
        live = path.join(dir, n);
      }
    } catch (e) { /* 落位模块缺失时仍回根，不挡归档 */ }
    if (!fs.existsSync(live)) {
      fs.renameSync(histMd, live);
    }
    const dirName = reviewDirName('docs/' + n);
    const histDir = path.join(hist, dirName);
    const docsDir = path.join(docs, dirName);
    if (fs.existsSync(histDir) && !fs.existsSync(docsDir)) {
      fs.renameSync(histDir, docsDir);
    }
    restored.push(n);
  });
  return restored;
}

function migrateOrphanReviewDirs(root) {
  root = root || ROOT;
  const hist = path.join(root, ARCHIVE_DIR.replace(/\//g, path.sep));
  const docs = path.join(root, 'docs');
  const moved = [];
  if (!fs.existsSync(docs)) return moved;
  fs.readdirSync(docs).forEach(function (name) {
    if (!/待核文件$/.test(name)) return;
    const base = name.replace(/-待核文件$/, '') + '.md';
    const liveMd = path.join(docs, base);
    const histMd = path.join(hist, base);
    if (fs.existsSync(liveMd)) return;
    if (!fs.existsSync(histMd)) return;
    const r = moveReviewDirToArchive(base, root);
    if (r.ok) moved.push(name);
  });
  return moved;
}

function tuckAllOpenedIntoReview(root) {
  root = root || ROOT;
  const tucked = [];
  listDocsRootMd(root).forEach(function (n) {
    const r = tuckPlanMdIntoReview(n, root);
    if (r.ok) tucked.push(n);
  });
  return tucked;
}

function migrateDocsRoot(root) {
  root = root || ROOT;
  const restored = restorePendingShipFromArchive(root);
  const cls = classifyDocsRoot(root);
  const moved = [];
  const tucked = [];
  const reviewDirs = [];
  cls.move.forEach(function (n) {
    const live = path.join(root, 'docs', n);
    if (fs.existsSync(live)) {
      const md = fs.readFileSync(live, 'utf8');
      const tr = tuckPlanMdIntoReview(n, root);
      if (tr.ok) tucked.push(n);
    }
    const r = moveToArchive(n, root);
    if (r.ok) {
      moved.push(n);
      if (r.reviewDir) reviewDirs.push(r.reviewDir);
    }
  });
  canonicalizeFrozenPlans(root).forEach(function (n) {
    if (moved.indexOf(n) < 0) moved.push(n);
  });
  tuckAllOpenedIntoReview(root).forEach(function (n) {
    if (tucked.indexOf(n) < 0) tucked.push(n);
  });
  migrateOrphanReviewDirs(root).forEach(function (d) {
    if (reviewDirs.indexOf(ARCHIVE_DIR + '/' + d) < 0) reviewDirs.push(ARCHIVE_DIR + '/' + d);
  });
  pinFrozenPlans(root);
  return { keep: cls.keep, moved: moved, tucked: tucked, reviewDirs: reviewDirs, restored: restored };
}

function canonicalizeFrozenPlans(root) {
  root = root || ROOT;
  const moved = [];
  Object.keys(FROZEN_PIN_PLANS).forEach(function (n) {
    const live = path.join(root, 'docs', n);
    const archived = path.join(root, ARCHIVE_DIR.replace(/\//g, path.sep), n);
    if (fs.existsSync(live) && !fs.existsSync(archived)) {
      const r = moveToArchive(n, root);
      if (r.ok) moved.push(n);
    }
  });
  return moved;
}

function dropRootDupes(root) {
  root = root || ROOT;
  const hist = path.join(root, ARCHIVE_DIR.replace(/\//g, path.sep));
  const docs = path.join(root, 'docs');
  const dropped = [];
  if (!fs.existsSync(hist) || !fs.existsSync(docs)) return dropped;
  fs.readdirSync(docs).forEach(function (n) {
    if (!/\.md$/i.test(n)) return;
    if (isDailyKeep(n) || isLiveRoot(n)) return;
    const live = path.join(docs, n);
    const archived = path.join(hist, n);
    if (!fs.existsSync(archived)) return;
    if (!fs.existsSync(live)) return;
    fs.unlinkSync(live);
    dropped.push(n);
  });
  return dropped;
}

function pinFrozenPlans(root) {
  dropRootDupes(root);
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  pass('日常留根', shouldArchive('状态：已开刀\n发版：准\n', '鲁班锁-行为表.md') === false);
  pass('质检被拦留根', shouldArchive('状态：已开刀\n发版：准\n', '鲁班锁-质检被拦处理实施方案.md') === false);
  pass('活单未开刀留根', shouldArchive('状态：未开刀\n', '鲁班锁-推荐类型合集转圈打不开维修实施方案.md') === false);
  pass('活单已开刀产品未发留根', shouldArchive('状态：已开刀\n性质：**产品刀**\n发版状态：源码已落未发\n', '鲁班锁-推荐类型合集转圈打不开维修实施方案.md') === false);
  pass('活单已开刀纯闸未收口留根', shouldArchive('状态：已开刀\n性质：**纯闸刀**\n发版状态：源码已落未发\n零产品码\n', '鲁班锁-生命周期四列账本实施方案.md') === false);
  pass('纯闸只钉开刀 commit、成本件未写完留根', shouldArchive('状态：已开刀\n性质：**纯闸刀**\n发版状态：源码已落未发\n零产品码\n开刀 commit：`2508b995`\n', '鲁班锁-不会撞上真成本件的纯闸实施方案.md') === false);
  pass('纯闸 commit 与成本件都齐才归档', (function () {
    const os = require('os');
    const base = '鲁班锁-纯闸收口夹具实施方案.md';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-arch-'));
    const abs = path.join(dir, 'docs', 'plan-exec', '落刀复盘', base);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, '区间：a..b\n会话：x\n成本表\n候选\n| 真改码 | 0 |\n| 编译 | 0 |\n| 闸与回归 | 1 |\n| 返工调查 | 0 |\n结论：本轮无可吸纳\n', 'utf8');
    const md = '状态：已开刀\n性质：**纯闸刀**\n发版状态：源码已落未发\n零产品码\n开刀 commit：`2508b995`\n';
    return shouldArchive(md, base, dir) === true && shouldTuckIntoReview(md, base, dir) === true;
  })());
  pass('最后一刀归档', shouldArchive('状态：已开刀\n发版：准\n', '鲁班锁-不会被套件点名的完结实施方案.md') === true);
  pass('报告归档', shouldArchive('', '鲁班锁-全项目代码审核报告-2026-10-14.md') === true);
  pass('已落地旧稿可归档（跟读录音）', shouldArchive('状态：**A–H 已落地。**\n', '鲁班锁-跟读录音实施方案.md') === true);
  pass('已落地旧稿可归档（发现广场）', shouldArchive('状态：**刀 A–J 已落地（发现浏览\n', '鲁班锁-发现广场实施方案.md') === true);
  pass('作废归档', shouldArchive('状态：**作废。**\n', '鲁班锁-随机开页与光圈层级实施方案.md') === true);
  pass('已吸收归档', shouldArchive('状态：已吸收（勿再开刀）\n', '鲁班锁-出声速度实施方案.md') === true);
  pass('无状态方案归档', shouldArchive('# 波形\n', '鲁班锁-波形模式方案.md') === true);
  pass('冻结完结可归档', shouldArchive('状态：刀 A–D 已开\n', '鲁班锁-开页字幕跟进度实施方案.md') === true);
  pass('套件点名不挡归档', shouldArchive('状态：已开刀\n发版：准\n', '鲁班锁-三类车道收口实施方案.md') === true);
  pass('活单留根', isLiveRoot('鲁班锁-推荐类型合集转圈打不开维修实施方案.md') === true);
  pass('处置清单留根', shouldArchive('状态：未开刀\n', '鲁班锁-docs根旧稿处置.md') === false);
  pass('处置点名未开刀也归档', shouldArchive('状态：未开刀\n', '鲁班锁-热更OSS实施方案.md') === true);
  pass('已开刀可收进待核', shouldTuckIntoReview('状态：已开刀\n发版：准\n', '鲁班锁-不会被套件点名的完结实施方案.md') === true);
  pass('产品未发不收待核', shouldTuckIntoReview('状态：已开刀\n性质：**产品刀**\n发版状态：源码已落未发\n', '鲁班锁-播放进度一次写入实施方案.md') === false);
  pass('纯闸未收口不收待核', shouldTuckIntoReview('状态：已开刀\n纯闸刀\n零产品码\n发版状态：源码已落未发\n', '鲁班锁-生命周期四列账本实施方案.md') === false);
  pass('未开刀不收进待核', shouldTuckIntoReview('状态：未开刀\n', '鲁班锁-诗体字幕分行实施方案.md') === false);
  pass('待发判定：源码已落且未在 ship-base 算待发', effectivePendingShip('状态：已开刀\n发版状态：源码已落未发\n', false) === true);
  pass('待发判定：开刀 commit 已进 ship-base 不再算待发', effectivePendingShip('状态：已开刀\n发版状态：源码已落未发\n', true) === false);
  pass('待发判定：文本已发版不算待发', effectivePendingShip('状态：已开刀\n发版状态：已发版 OTA `1`\n', false) === false);
  pass('待发判定：没写发版状态不算待发', effectivePendingShip('状态：已开刀\n', false) === false);
  pass('开刀 commit 取法', planCutCommit('开刀 commit：`b81c0b46`\n') === 'b81c0b46');
  return { ok: ok, lines: lines };
}

module.exports = {
  ARCHIVE_DIR: ARCHIVE_DIR,
  KEEP_ROOT: KEEP_ROOT,
  DISPOSE_ARCHIVE: DISPOSE_ARCHIVE,
  FROZEN_PIN_PLANS: FROZEN_PIN_PLANS,
  isDailyKeep: isDailyKeep,
  isLandedLegacyPlan: isLandedLegacyPlan,
  shouldArchive: shouldArchive,
  pureGateClosePending: pureGateClosePending,
  archiveRel: archiveRel,
  moveToArchive: moveToArchive,
  archiveIfLastKnife: archiveIfLastKnife,
  classifyDocsRoot: classifyDocsRoot,
  migrateDocsRoot: migrateDocsRoot,
  tuckPlanMdIntoReview: tuckPlanMdIntoReview,
  tuckAllOpenedIntoReview: tuckAllOpenedIntoReview,
  moveReviewDirToArchive: moveReviewDirToArchive,
  migrateOrphanReviewDirs: migrateOrphanReviewDirs,
  shouldTuckIntoReview: shouldTuckIntoReview,
  hasPendingShipState: hasPendingShipState,
  effectivePendingShip: effectivePendingShip,
  planCutCommit: planCutCommit,
  shippedByBase: shippedByBase,
  shipBaseSha: shipBaseSha,
  isPureGateOrToolPlan: isPureGateOrToolPlan,
  shouldDeferArchiveForShip: shouldDeferArchiveForShip,
  restorePendingShipFromArchive: restorePendingShipFromArchive,
  pinFrozenPlans: pinFrozenPlans,
  dropRootDupes: dropRootDupes,
  LIVE_ROOT: LIVE_ROOT,
  selfCheck: selfCheck,
};
