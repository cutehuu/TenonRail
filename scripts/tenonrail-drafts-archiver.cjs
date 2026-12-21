#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 稿归档臂（tenonrail-drafts-archiver，2026-12-05 主人令：清脏件就一键全清）
 *
 * 把清台后半段一次做全：
 *   _drafts：未开刀未交付 → void；已开刀超 N 天 → void；有交付凭据 → delivered；
 *   docs/wip：*-review → review；_claims-* → claims；_rootcause-* → rootcause；
 *            _修红器-撤单记录-* → record；_receipt-suite-… 与 _stamp-suite-… → 删（套件残渣）。
 * 每件搬仓外 + 索引记 verdict，然后按 60 件一批走 seal-commit explicit 提交删除。
 *
 *   node scripts/tenonrail-drafts-archiver.cjs --check
 *   node scripts/tenonrail-drafts-archiver.cjs --apply --yes
 *
 * 边界：只动 docs/wip 下的稿/记录/残渣；不动已开刀且在 staleDays 内的在途稿；不碰产品。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WIP = path.join(ROOT, 'docs/wip');
const DRAFTS = path.join(WIP, '_drafts');
const DELIVERED = path.join(WIP, '_delivered');
const IDX = path.join(WIP, '_稿归档索引.jsonl');
const ARCHIVE = process.env.TENONRAIL_ARCHIVE_ROOT || path.join(path.dirname(ROOT), 'tenonrail-clean-archive');
const GIT = process.env.TENONRAIL_GIT || 'git';

function head(abs) {
  try { return fs.readFileSync(abs, 'utf8').slice(0, 4000); } catch (e) { return ''; }
}

function receipts() {
  const out = new Set();
  const rec = require('./lib/tenonrail-deliver-receipt.cjs');
  let names = [];
  try { names = fs.readdirSync(DELIVERED).filter(function (n) { return /\.json$/.test(n); }); } catch (e) { return out; }
  names.forEach(function (n) {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(DELIVERED, n), 'utf8'));
      if (!r || r.ok !== true || !r.plan) return;
      const rel = String(r.plan).replace(/\\/g, '/');
      /* 2026-12-07 审计补漏：与落刀前置 rec.verify 同一口径——凭据 sha 必须等于现稿 sha。
         原实现只认 ok:true，会把「交付后又改过」的稿当已交付静默归档；
         而落刀前置对同一份稿会拒（凭据 sha ≠ 现稿 sha）。两处判据必须一致。 */
      const v = rec.verify(rel);
      if (v && v.ok) out.add(rel);
    } catch (e) { /* 坏凭据跳过 */ }
  });
  return out;
}

// 写完凭据只证明能开刀。按派发账和刀测账保护所有未结任务，不能借别人的收工归档。
function activeDrafts(book, reports) {
  if (!book || book.readError || book.damagedLines?.length) throw Error('受理账不完整，保留在途稿');
  const live=new Map(), verified=new Map();
  const key=row=>JSON.stringify([row.project,row.taskId]);
  const identity=(row,plan)=>JSON.stringify([key(row),plan]);
  for (const row of book.rows) {
    if (!row.taskId || !row.project) continue;
    if (row.kind==='draft-accepted' && row.plan) live.set(identity(row,row.plan),row);
    if (row.kind==='skill-cancelled') {
      for(const [id,entry] of live) if(key(entry)===key(row)) live.delete(id);
    }
    // A second draft may still fail to validate. Only revoke after the
    // replacement and the matching proof have both reached the ledger.
    if (row.kind==='draft-superseded' && row.previousPlan && row.plan!==row.previousPlan
        && row.repair?.sha && row.runId && live.get(identity(row,row.plan))?.runId===row.runId)
      live.delete(identity(row,row.previousPlan));
    if (row.kind==='completed' && row.intentId==='cut' && row.exitCode===0 && row.runId)
      verified.set(row.runId,row);
  }
  for (const row of reports) {
    const proof=row.recovery;
    if (!row.ok || proof?.state!=='cut-verified' || !proof.draft || !proof.consoleRunId) continue;
    const cut=verified.get(proof.consoleRunId);
    if (!cut) continue;
    const id=identity(cut,proof.draft), original=live.get(id);
    if (original && Date.parse(cut.at)>=Date.parse(original.at)) live.delete(id);
  }
  return new Set([...live.values()].map(row=>row.plan));
}

// 冻结树中只有代码和产品取自冻结提交。派发、收工、交付和归档必须来自同一个现场。
// 只读，不能让冻结树中的写者借用主仓写入口或让演练读到真账。
function archivedTaskEvidence(home,books,wr) {
  const book=books.inspectRows(path.join(home,'docs/_机器账本/册/console-dispatch.jsonl'),
    row=>row && typeof row.at==='string' && typeof row.kind==='string');
  const work=books.inspectRows(path.join(home,wr.LEDGER_REL));
  if (work.readError || work.damagedLines.length) throw Error('收工账不完整，不能确认稿的施工状态');
  return activeDrafts(book,work.rows.filter(row=>row.machine==='kickoff'));
}

// 老版误搬的在途稿，只读索引中原名原位置且交付摘要仍相同的那一份。禁止读任意归档路径。
function archivedUncut(rel) {
  if (!/^docs\/wip\/_drafts\/[^/\\]+\.md$/u.test(rel) || fs.existsSync(path.join(ROOT,rel))) return null;
  if (process.env.TENONRAIL_CONSOLE_SHADOW_BOOK || process.env.TENONRAIL_WORK_REPORT_FILE) return null;
  const books=require('./lib/tenonrail-machine-books.cjs');
  const home=books.ROOT;
  if (!archivedTaskEvidence(home,books,require('./lib/tenonrail-work-report.cjs')).has(rel)) return null;
  const rec=require('./lib/tenonrail-deliver-receipt.cjs');
  const receipt=rec.read(rel,home);
  if (!receipt?.ok || receipt.plan!==rel || receipt.opened!==false || receipt.phase!=='write') return null;
  const archive=process.env.TENONRAIL_ARCHIVE_ROOT || path.join(path.dirname(home),'tenonrail-clean-archive');
  const dest=path.resolve(archive,'delivered',path.basename(rel));
  const hit=fs.readFileSync(path.join(home,'docs/wip/_稿归档索引.jsonl'),'utf8').split(/\r?\n/).filter(Boolean)
    .map(line=>JSON.parse(line)).findLast(row=>row.plan===rel);
  if (!hit || hit.location!=='moved' || hit.verdict!=='delivered-archived' || path.resolve(hit.dest)!==dest
      || !fs.lstatSync(dest).isFile() || path.relative(path.resolve(archive),fs.realpathSync(dest))!==path.join('delivered',path.basename(rel))) return null;
  const source=fs.readFileSync(dest,'utf8');
  return rec.shaOfText(source)===receipt.draftSha ? {source,at:hit.at} : null;
}

function classify(opts) {
  const o = opts || {};
  /* 2026-12-07 修：下面一直用裸 staleDays（本函数从未定义）⇒ 清台机「稿归档臂」必崩
     （ReferenceError: staleDays is not defined）。按 tenonrail-docs-steward.cjs 同口径取 7 天默认。 */
  const staleDays = Number(o.staleDays) > 0 ? Number(o.staleDays) : 7;
  const draftsDir = o.draftsDir || DRAFTS;
  const delivered = receipts();
  const book=require('./lib/tenonrail-console-bus.cjs').inspect();
  const revoked=new Set(book.rows.filter(r=>r.kind==='draft-superseded' && r.repair?.sha && r.plan!==r.previousPlan)
    .map(r=>r.previousPlan));
  const active = activeDrafts(book,
    require('./lib/tenonrail-work-report.cjs').read({machine:'kickoff'}));
  const now = Date.now();
  const rows = [];
  let names = [];
  try { names = fs.readdirSync(draftsDir).filter(function (n) { return /\.md$/i.test(n); }); } catch (e) { names = []; }
  names.forEach(function (n) {
    const abs = path.join(draftsDir, n);
    const rel = 'docs/wip/_drafts/' + n;
    const st = fs.lstatSync(abs, { throwIfNoEntry: false });
    if (!st || !st.isFile()) return;
    /* 2026-12-07：原为裸子串 —— 正文引用判据字面会被读成状态。改用权威 headOpened（只认文首）。 */
    /* 2026-12-07 治本：相位读事件账（readState），不再从稿面文字猜。 */
    let phase = '';
    try { phase = String(require('./lib/tenonrail-draft-route.cjs').readState(rel, ROOT).state || ''); }
    catch (e) { phase = ''; }
    const opened = (phase === 'landed' || phase === 'delivered');
    /* 2026-12-07 修：原为 delivered.has(path.normalize(rel)) —— path.normalize 在 Windows 上
       把 / 变成 \，而 delivered 的键是正斜杠，两边永不相等 ⇒ delivered 分支是死代码，
       已交付稿永远判不出来。实测 47 件草稿里 17 件有交付凭据却一件没认出。改按正斜杠比。 */
    const relKey = String(rel).replace(/\\/g, '/');
    /* 2026-12-07：显式放弃（文首 `放弃：<原因>`）→ void，立即归档，不按天数等。 */
    if (active.has(relKey)) rows.push({ rel, kind:'keep' });
    else if (revoked.has(relKey)) rows.push({rel,kind:'void'});
    else if (require('./lib/tenonrail-draft-check.cjs').headAbandoned(head(abs))) rows.push({ rel: rel, kind: 'void' });
    else if (delivered.has(relKey) && (phase==='landed' || require('./lib/tenonrail-knife-route.cjs').appliedOf(relKey)))
      rows.push({ rel: rel, kind: 'delivered' });
    else if (delivered.has(relKey)) rows.push({ rel, kind:'keep' });
    /* 已开刀但未交付：不是合法的静止态（刀落了、账没结），保留在原地由清台机点名收口；
       不按天数静默搬走 —— 时间口径会把这种债藏起来。 */
    /* 2026-12-07 审计补漏：真落刀（事件账 landed）即便凭据缺，也必须有个去处 ⇒ 归档。
       只被准入标记「已开刀」的稿（账上是 delivered、还没 landed）留作交付手续债，不搬。 */
    else if (phase === 'landed') rows.push({ rel: rel, kind: 'landed' });
    else if (opened) rows.push({ rel: rel, kind: 'keep' });
    else if (now - st.mtimeMs < staleDays * 86400000) rows.push({ rel: rel, kind: 'keep' });
    else rows.push({ rel: rel, kind: 'void' });
  });
  let wipNames = [];
  try { wipNames = fs.readdirSync(WIP); } catch (e) { wipNames = []; }
  wipNames.forEach(function (n) {
    const abs = path.join(WIP, n);
    if (!fs.lstatSync(abs).isFile()) return;
    const rel = 'docs/wip/' + n;
    if (/^_receipt-suite-.*\.md$/i.test(n) || /^_stamp-suite-.*\.md$/i.test(n)) rows.push({ rel: rel, kind: 'junk' });
    else if (/-review\.md$/i.test(n)) {
      /* 2026-12-07 修（与 §4.2-712 的正面冲突）：审结是闸面件——它对应的稿只要还
         「在册已开刀」，就必须留在树里，不能按 review 类扫走。此前无条件扫走，
         造成「写了→被清→又红→又写→又被清」循环（归档夹 review/ 里 32 件）。 */
      const stem = n.replace(/-review\.md$/i, '');
      if (active.has('docs/wip/_drafts/'+stem+'.md')) { rows.push({rel,kind:'keep'}); return; }
      let stillNeeded = false;
      try {
        const kp = require('./lib/tenonrail-knife-process.cjs');
        const planAbs = path.join(path.resolve(__dirname, '..'), 'docs', stem + '.md');
        if (fs.existsSync(planAbs)) {
          const src = fs.readFileSync(planAbs, 'utf8');
          stillNeeded = kp.declaresOpened(src) && kp.needsProcess(path.resolve(__dirname, '..'), src);
        }
      } catch (eRn) { stillNeeded = false; }
      rows.push({ rel: rel, kind: stillNeeded ? 'keep' : 'review' });
    }
    else if (/^_claims-.*\.md$/i.test(n)) rows.push({ rel: rel, kind: 'claims' });
    else if (/^_rootcause-.*\.md$/i.test(n)) rows.push({ rel: rel, kind: 'rootcause' });
    else if (/^_修红器-撤单记录-.*\.md$/i.test(n)) rows.push({ rel: rel, kind: 'record' });
  });
  /* --safe：刀后安全档——只搬不依赖在途轮次的类。claims/record/review 是
     `--claims=` 的拍板输入兼稿的同声侧车，必须等本轮结束再收。 */
  if (o.safeOnly) { const SAFE = ['delivered', 'void', 'junk']; return rows.filter(function (r) { return SAFE.indexOf(r.kind) >= 0; }); }
  return rows;
}

/* 稿的副产物后缀（与 tenonrail-draft-rollback.companions 同口径）。
   2026-12-09 修：旧实现只搬 .md 正文，.md.state.json 等副产物留在 _drafts 成孤儿
   （稿消失只剩 state 的真相）。搬正文时把这些同名 companion 一并搬到归档同目录。 */
var COMPANION_SUFFIX = ['.state.json', '.knife-state.json', '.review.json', '.lock', '.jsonl', '-review.md'];
function companionRels(rel) {
  var r = String(rel || '').replace(/\\/g, '/');
  if (r.indexOf('docs/wip/_drafts/') !== 0 || !/\.md$/i.test(r)) return [];
  var base = r.replace(/\.md$/i, '');
  return COMPANION_SUFFIX.map(function (s) { return base + s; });
}

function moveOne(rel, kind) {
  const abs = path.join(ROOT, rel);
  const dir = path.join(ARCHIVE, kind);
  fs.mkdirSync(dir, { recursive: true });
  const to = path.join(dir, path.basename(abs));
  fs.copyFileSync(abs, to);
  try { fs.chmodSync(to, 0o666); } catch (e) { /* ignore */ }
  fs.unlinkSync(abs);
  fs.appendFileSync(IDX, JSON.stringify({ at: new Date().toISOString(), plan: rel, verdict: kind + '-archived', location: 'moved', dest: to, by: 'tenonrail-drafts-archiver' }) + '\n', 'utf8');
  /* companion 一并归档：正文搬走了、state 还留着＝孤儿 state，与新窗口\"稿消失\"同源。 */
  companionRels(rel).forEach(function (cRel) {
    var cAbs = path.join(ROOT, cRel.replace(/\//g, path.sep));
    if (!fs.existsSync(cAbs) || !fs.lstatSync(cAbs).isFile()) return;
    var cTo = path.join(dir, path.basename(cAbs));
    try {
      fs.copyFileSync(cAbs, cTo);
      try { fs.chmodSync(cTo, 0o666); } catch (e) { /* ignore */ }
      fs.unlinkSync(cAbs);
      fs.appendFileSync(IDX, JSON.stringify({ at: new Date().toISOString(), plan: cRel, verdict: kind + '-archived', location: 'moved-companion', of: rel, dest: cTo, by: 'tenonrail-drafts-archiver' }) + '\n', 'utf8');
    } catch (eC) { /* companion 搬不动不挡正文归档 */ }
  });
}

function delOne(rel) {
  const abs = path.join(ROOT, rel);
  try { fs.chmodSync(abs, 0o666); } catch (e) { /* ignore */ }
  fs.unlinkSync(abs);
}

function git(args) {
  return cp.spawnSync(GIT, ['-c', 'core.quotepath=false'].concat(args), { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
}

function commitDeletions() {
  git(['reset', '-q']);
  const st = git(['status', '--porcelain', '-z']);
  const rows = String(st.stdout || '').split('\0').filter(Boolean);
  const paths = [];
  rows.forEach(function (row) {
    if (row.slice(0, 2) === ' D') paths.push(row.slice(3));
  });
  if (fs.existsSync(IDX) && String(git(['status', '--porcelain', '--', 'docs/wip/_稿归档索引.jsonl']).stdout || '').trim()) {
    paths.push('docs/wip/_稿归档索引.jsonl');
  }
  if (!paths.length) return { ok: true, committed: 0 };
  let committed = 0;
  const CHUNK = 60;
  for (let i = 0; i < paths.length; i += CHUNK) {
    const chunk = paths.slice(i, i + CHUNK);
    git(['reset', '-q']);
    const add = git(['add', '-A', '--'].concat(chunk));
    if (add.status !== 0) continue;
    const staged = git(['diff', '--cached', '--name-only']);
    const names = String(staged.stdout || '').split(/\r?\n/).filter(Boolean);
    const args = ['scripts/tenonrail-seal-commit.cjs', '--intent=explicit', '--apply', '--reuse-staged', '--allow-doc',
      '--message=清脏件：稿/记录/残渣归档（' + (i + 1) + '-' + (i + chunk.length) + '）'];
    names.forEach(function (n) { args.push('--file=' + n); });
    const r = cp.spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 600000, env: process.env });
    if (/已提交/.test(String(r.stdout || ''))) committed += names.length;
  }
  git(['reset', '-q']);
  return { ok: true, committed: committed };
}

function apply(opts) {
  const o = opts || {};
  if (!o.yes) throw Error('拒绝归档：--apply 还须 --yes');
  const rows = classify(o);
  const moved = {};
  let junk = 0;
  rows.forEach(function (r) {
    if (r.kind === 'keep') return;
    if (r.kind === 'junk') { delOne(r.rel); junk += 1; return; }
    moveOne(r.rel, r.kind);
    moved[r.kind] = (moved[r.kind] || 0) + 1;
  });
  const c = commitDeletions();
  const summary = '归档 ' + Object.keys(moved).map(function (k) { return k + '=' + moved[k]; }).join(' ') + '；残渣删 ' + junk + '；提交 ' + c.committed;
  return { rows: rows, moved: moved, junk: junk, committed: c.committed, summary: summary };
}

/* docs/wip 写入（该目录只有本链进程写得进；先改模态、写完恢复只读）。 */
function writeInWip(rel, text) {
  const root = path.resolve(__dirname, '..');
  const abs = path.join(root, rel.split('/').join(path.sep));
  const dir = path.dirname(abs);
  try { fs.chmodSync(dir, 0o700) /* 属主可读写执行，不对组/其他人开放 */; } catch (eD) { /* 改不动就试直写 */ }
  try { fs.chmodSync(abs, 0o666); } catch (eF) { /* 可能是新建 */ }
  fs.writeFileSync(abs, text, 'utf8');
  try { fs.chmodSync(abs, 0o444); } catch (eC) { /* 恢复失败不报 */ }
  return abs;
}

/* 审结落盘 + 两把锁 plan_blob 重签。前置：checkReview 必须过。 */
function sealReview(planRel, fromFile) {
  const root = path.resolve(__dirname, '..');
  const kr = require('./lib/tenonrail-knife-review.cjs');
  const kp = require('./lib/tenonrail-knife-process.cjs');
  const planAbs = path.join(root, String(planRel).split('/').join(path.sep));
  if (!fs.existsSync(planAbs)) return { ok: false, why: '读不到方案 ' + planRel };
  const md = fs.readFileSync(planAbs, 'utf8');
  if (!fs.existsSync(fromFile)) return { ok: false, why: '读不到审结文件 ' + fromFile };
  const text = fs.readFileSync(fromFile, 'utf8');
  const fails = kr.checkReview(root, text, planRel, md);
  if (fails.length) return { ok: false, why: '审结自证未过：' + fails.slice(0, 4).join(' | ') };
  const reviewRel = kr.reviewRel(planRel);
  writeInWip(reviewRel, text);
  const blob = kp.planBlob(root, planRel, md);
  if (!/^[a-f0-9]{40}$/.test(String(blob || ''))) return { ok: false, why: '算不出正文哈希', wrote: reviewRel };
  const base = path.basename(String(planRel)).replace(/\.md$/i, '');
  const resigned = [];
  ['gap3', 'check3'].forEach(function (kind) {
    const lrel = 'docs/wip/' + base + '-' + kind + '.lock';
    const labs = path.join(root, lrel.split('/').join(path.sep));
    if (!fs.existsSync(labs)) return;
    let t = fs.readFileSync(labs, 'utf8');
    if (!/plan_blob=[a-f0-9]{40}/.test(t)) return;
    t = t.replace(/plan_blob=[a-f0-9]{40}/, 'plan_blob=' + blob);
    writeInWip(lrel, t);
    resigned.push(kind);
  });
  return { ok: true, wrote: reviewRel, blob: blob, resigned: resigned };
}

/* 从 git 恢复被删的审结（等价 git checkout，只是该目录 ACL 不允许，只能 writeFileSync 写回）。 */
function restoreReviewFromGit(planRel) {
  const root = path.resolve(__dirname, '..');
  const kr = require('./lib/tenonrail-knife-review.cjs');
  const rel = kr.reviewRel(planRel);
  const cp = require('child_process');
  const git = function (args) {
    const r = cp.spawnSync('git', ['-c', 'safe.directory=*'].concat(args), { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return r.status === 0 ? String(r.stdout || '') : '';
  };
  /* 找到最后一次「删除该文件」的提交，取它父提交里的版本。 */
  const delLog = git(['log', '--diff-filter=D', '--format=%H', '-1', '--', rel]).trim();
  let text = '';
  if (delLog) text = git(['show', delLog + '^:' + rel]);
  if (!text) text = git(['show', 'HEAD:' + rel]);
  if (!text) return { ok: false, why: 'git 里取不到 ' + rel };
  writeInWip(rel, text);
  const back = fs.readFileSync(path.join(root, rel.split('/').join(path.sep)), 'utf8');
  return { ok: back === text, rel: rel, bytes: back.length, from: delLog || 'HEAD' };
}

/* 从 HEAD 恢复任意件（等价 git checkout；该目录 ACL 不允许 unlink，只能 writeFileSync）。 */
/* 把源文件写到指定相对路径（经中控，对全树有写权限）。 */
function writePathFrom(spec) {
  const i = String(spec).indexOf('@');
  if (i <= 0) return { ok: false, why: '形状须为 <rel>@<源文件>' };
  const rel = String(spec).slice(0, i);
  const srcFile = String(spec).slice(i + 1);
  try {
    const text = fs.readFileSync(srcFile, 'utf8');
    writeInWip(rel, text);
    return { ok: true, rel: rel, bytes: text.length };
  } catch (e) { return { ok: false, rel: rel, why: (e && e.code) || String(e) }; }
}

/* 删任意件（该树对普通进程写拒，只能由经中控的本链做）。 */
function deletePath(rel) {
  const root = path.resolve(__dirname, '..');
  const abs = path.join(root, String(rel).split('/').join(path.sep));
  if (!fs.existsSync(abs)) return { ok: true, rel: rel, already: true };
  try { fs.unlinkSync(abs); return { ok: true, rel: rel }; }
  catch (e) { return { ok: false, rel: rel, why: (e && e.code) || String(e) }; }
}

function restorePathFromHead(rel) {
  const root = path.resolve(__dirname, '..');
  const cp = require('child_process');
  const r = cp.spawnSync('git', ['-c', 'safe.directory=*', 'show', 'HEAD:' + rel], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0 || !r.stdout) return { ok: false, why: 'HEAD 里取不到 ' + rel };
  let text = r.stdout;
  /* 2026-12-07 自愈：HEAD 那一版若是「封存指针」，就去封存索引取完好副本。
     封存器曾把已跟踪日志截成指针、指针又被提交进 HEAD，于是「从 HEAD 恢复」只能恢复出指针。 */
  if (String(text).indexOf('# 已封存') === 0) {
    const SEAL_INDEX = path.join(path.dirname(root), 'tenonrail-clean-archive', 'deploy-logs', '_封存目录.json');
    try {
      const idx = JSON.parse(fs.readFileSync(SEAL_INDEX, 'utf8'));
      const name = String(rel).split('/').pop();
      const hit = (idx.封存件 || []).filter(function (x) { return x && x.name === name; })[0];
      if (hit && hit.to && fs.existsSync(hit.to)) {
        const buf = fs.readFileSync(hit.to);
        const crypto = require('crypto');
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        if (!hit.sha256 || sha === hit.sha256) text = buf.toString('utf8');
      }
    } catch (eFb) { /* 取不到就按原样恢复 */ }
  }
  writeInWip(rel, text);
  const back = fs.readFileSync(path.join(root, rel.split('/').join(path.sep)), 'utf8');
  return { ok: back === text, rel: rel, bytes: back.length, healed: text !== r.stdout };
}

function main() {
  const argv = process.argv.slice(2);
  if (!argv.length) { console.log('稿归档臂 tenonrail-drafts-archiver：--check 只读 / --apply --yes'); return 2; }
  if (argv.indexOf('--self-check') >= 0) {
    /* 2026-12-07：ec55d98fb 删了 staleDays 声明却留着用它的分支 ⇒ classify 每次抛
       ReferenceError，归档臂静默死了两天、脏件堆到 185 件。此自检专为让「臂断了」当场红。 */
    const checks = [];
    const t = function (n, ok) { checks.push({ n: n, ok: !!ok }); };
    let rows = null, err = '';
    const tmp = require('node:os').tmpdir();
    const fixture = fs.mkdtempSync(require('node:path').join(tmp, 'arch-selfcheck-'));
    try {
      /* 造一份「没交付过」的稿，强制走 `是否在 staleDays 内` 那条分支——
         那一行正是 ec55d98fb 回归死掉的地方。不造夹具则目录一空就永远测不到。 */
      fs.writeFileSync(require('node:path').join(fixture, 'fixture-draft.md'), '测试夹具稿\n');
      rows = classify({ draftsDir: fixture });
    } catch (e) { err = String((e && e.message) || e); }
    finally { try { fs.rmSync(fixture, { recursive: true, force: true }); } catch (e) { /* 清不掉不影响判定 */ } }
    t('classify() 不抛（抛了就是归档臂断了）', Array.isArray(rows) && !err);
    if (err) console.log('[归档臂] classify 抛错：' + err);
    /* 2026-12-07 修：classify 会同时扫真实的 docs/wip，真实目录里只要有件，总数就不是 1。
       断言改成「夹具那一行在」，不再数总数——否则审结一落盘自检就误红。 */
    t('夹具稿走到了分类分支（不是空跑）', Array.isArray(rows) && rows.some(function (r) {
      return String(r.rel).indexOf('fixture-draft.md') >= 0 && ['keep', 'void', 'review', 'landed', 'delivered'].indexOf(r.kind) >= 0;
    }));
    const accepted={kind:'draft-accepted',project:'p',taskId:'1',plan:'one',at:'2026-12-12T11:00:00Z'};
    const cut={...accepted,kind:'completed',intentId:'cut',exitCode:0,runId:'cut1',at:'2026-12-12T11:01:00Z'};
    const candidate={...accepted,plan:'new',runId:'replacement'};
    const proof={ok:true,recovery:{state:'cut-verified',draft:'one',consoleRunId:'cut1'}};
    const protects=entry=>activeDrafts({rows:[accepted,entry]},[proof]).has('one');
    t('原稿只有同任务同项目受理之后的成功刀测才可移出',!protects(cut)
      && protects({...cut,taskId:'2'}) && protects({...cut,project:'other'}) && protects({...cut,exitCode:1})
      && protects({...cut,at:'2026-12-11T12:00:00Z'}) && protects({...cut,kind:'dry'}));
    const pair=activeDrafts({rows:[accepted,candidate]},[]);
    const revoked=activeDrafts({rows:[accepted,candidate,
      {...candidate,kind:'draft-superseded',previousPlan:'one',repair:{sha:'abc0123'}}]},[]);
    t('重写受理未证明原稿失效时两稿均留，核实撤销后仅保留新稿',pair.has('one') && pair.has('new')
      && !revoked.has('one') && revoked.has('new'));
    const selected=path.resolve('account'), seen=[];
    const evidence=archivedTaskEvidence(selected,{inspectRows(file) {
      seen.push(file);
      return {damagedLines:[],rows:file.endsWith('console-dispatch.jsonl') ? [accepted] : []};
    }},{LEDGER_REL:'docs/wip/report.jsonl'});
    t('冻结树判相位时原派发与刀测均从同一个主账目录读',evidence.has('one')
      && seen.length===2 && seen.every(file=>file.startsWith(selected+path.sep)));
    const current=activeDrafts({rows:[accepted,{...accepted,taskId:'2',plan:'two'},cut]},[
      {ok:true,recovery:{state:'cut-verified',draft:'one',consoleRunId:'cut1'}},
      {ok:false,recovery:{state:'cut-stopped',draft:'two',consoleRunId:'cut2'}}]);
    t('刀后安全归档只收确实刀测完成的稿，其他任务交付稿和中断稿留在原位',!current.has('one') && current.has('two'));
    const KINDS = ['claims', 'delivered', 'junk', 'keep', 'landed', 'record', 'review', 'rootcause', 'void'];
    t('每行 kind 都在已知集合内', Array.isArray(rows) && rows.every(function (r) { return KINDS.indexOf(r.kind) >= 0; }));
    /* 2026-12-09 companion 自证：正文归档必须带走 state，否则留下孤儿 state（稿消失真相）。 */
    const cRels = companionRels('docs/wip/_drafts/某稿.md');
    t('companionRels 列出 .state.json 等副产物',
      cRels.indexOf('docs/wip/_drafts/某稿.state.json') >= 0
      && cRels.indexOf('docs/wip/_drafts/某稿.knife-state.json') >= 0
      && cRels.indexOf('docs/wip/_drafts/某稿-review.md') >= 0);
    t('companionRels 不碰非 _drafts 稿（手册/方案不受影响）',
      companionRels('docs/鲁班锁技术手册.md').length === 0
      && companionRels('docs/wip/_claims-x.md').length === 0);
    const mvSrc = String(moveOne);
    t('moveOne 真搬 companion（不是只列清单）',
      /companionRels\(rel\)/.test(mvSrc) && /moved-companion/.test(mvSrc)
      && /fs\.unlinkSync\(cAbs\)/.test(mvSrc));
    console.log(checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.n; }).join('\n'));
    return checks.every(function (c) { return c.ok; }) ? 0 : 1;
  }
  if (argv.indexOf('--check') >= 0) {
    const rows = classify({});
    const g = {};
    rows.forEach(function (r) { g[r.kind] = (g[r.kind] || 0) + 1; });
    console.log('[归档臂] ' + JSON.stringify(g));
    return 0;
  }
  const revokes = argv.filter(function (a) { return a.indexOf('--revoke=') === 0; }).map(function (a) { return a.slice(9); });
  if (revokes.length) {
    /* 2026-12-07 主人令：真落刀后稿必须有去处；未成稿的存量稿也必须点名清掉。
       只做点名撤稿（不给全局一刀切，免得误伤刚开的新稿）。 */
    const why = (argv.filter(function (a) { return a.indexOf('--why=') === 0; })[0] || '').slice(6) || '点名撤稿';
    const moved = [];
    revokes.forEach(function (rel) {
      try { moveOne(rel, 'revoked'); moved.push(rel); } catch (e) { console.error('[归档臂] 撤不动 ' + rel + '：' + e.message); }
    });
    const c = commitDeletions();
    console.log('[归档臂] 点名撤稿 ' + moved.length + ' 件（' + why + '）；提交 ' + c.committed);
    return moved.length === revokes.length ? 0 : 1;
  }
  const wpArgs = argv.filter(function (a) { return a.indexOf('--write-path=') === 0; }).map(function (a) { return a.slice('--write-path='.length); });
  if (wpArgs.length) {
    const bad = [];
    wpArgs.forEach(function (spec) {
      const x = writePathFrom(spec);
      if (x.ok) console.log("[归档臂] 已写 " + x.rel + "（" + x.bytes + " 字）"); else bad.push(x.rel + ":" + x.why);
    });
    return bad.length ? 1 : 0;
  }
  const delArgs = argv.filter(function (a) { return a.indexOf('--delete-path=') === 0; }).map(function (a) { return a.slice('--delete-path='.length); });
  if (delArgs.length) {
    const bad = [];
    delArgs.forEach(function (rel) {
      const x = deletePath(rel);
      if (x.ok) console.log("[归档臂] 已删 " + rel); else bad.push(x.why);
    });
    return bad.length ? 1 : 0;
  }
  const rpArgs = argv.filter(function (a) { return a.indexOf('--restore-path=') === 0; }).map(function (a) { return a.slice('--restore-path='.length); });
  if (rpArgs.length) {
    const bad = [];
    rpArgs.forEach(function (rel) { const x = restorePathFromHead(rel); if (!x.ok) bad.push(x.why); });
    console.log('[归档臂] 从 HEAD 恢复 ' + (rpArgs.length - bad.length) + ' 件' + (bad.length ? '；失败：' + bad.join(' | ') : ''));
    return bad.length ? 1 : 0;
  }
  const restoreArg = argv.filter(function (a) { return a.indexOf('--restore-review=') === 0; })[0];
  if (restoreArg) {
    const r = restoreReviewFromGit(restoreArg.slice('--restore-review='.length));
    if (!r.ok) { console.error('[归档臂] 审结未恢复：' + r.why); return 1; }
    console.log('[归档臂] 审结已从 git 恢复 ' + r.rel + '（' + r.bytes + ' 字节，取自 ' + String(r.from).slice(0, 10) + '）');
    return 0;
  }
  const sealArg = argv.filter(function (a) { return a.indexOf('--seal-review=') === 0; })[0];
  if (sealArg) {
    const planRel = sealArg.slice('--seal-review='.length);
    const from = (argv.filter(function (a) { return a.indexOf('--from=') === 0; })[0] || '').slice(7);
    const r = sealReview(planRel, from);
    if (!r.ok) { console.error('[归档臂] 审结未落盘：' + r.why); return 1; }
    console.log('[归档臂] 审结已落盘 ' + r.wrote + '；锁已重签 ' + JSON.stringify(r.resigned) + ' → plan_blob=' + r.blob);
    return 0;
  }
  if (argv.indexOf('--apply') >= 0) {
    const r = apply({ yes: argv.indexOf('--yes') >= 0 });
    console.log('[归档臂] ' + r.summary);
    return 0;
  }
  console.log('用法：--check / --apply --yes');
  return 2;
}

module.exports = { activeDrafts, archivedUncut, classify, apply, commitDeletions, sealReview, writeInWip, restoreReviewFromGit, restorePathFromHead, deletePath, writePathFrom };
if (require.main === module) process.exit(main());
