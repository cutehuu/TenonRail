'use strict';
/* 起托管轮前的硬检查：锁/停文件/后台 Bash（node/java）＋死轮接管三判（LOCK-TAKEOVER-10MIN，规范 §4.2-728）。
   用法：node scripts/tenonrail-managed-guard.cjs --check
        node scripts/tenonrail-managed-guard.cjs --takeover   （三判齐才动手：锁正文留痕→_int 留底→心跳留痕→删锁）
   退出码：0=可起轮（无锁，或锁已三判齐＝可接管）；2=不可起轮（停文件/锁未达三判/后台任务在跑）。
   接管规则自 13:5x 起只写在提示词与条目里、没进工具 ⇒ 规则永远执行不到（轮根本起不来）。
   阈值取 30 分（主人 11-04 19:0x 新口径覆盖 13:5x 那版「60 分＝停手令」）：一次全量 clean 就要 7—10 分钟，
   用 10 分会把活轮判死；**60 分钟轮上限本身不在本件**（那是 `scripts/tenonrail-round-clock.cjs` 的 LIMIT_MIN）。 */
const fs = require('fs');
const path = require('path');
const { execSync, execFileSync } = require('child_process');
const audit = require('./tenonrail-workflow-audit.cjs');

const ROOT = path.resolve(__dirname, '..');
const LOCK = path.join(ROOT, 'docs/wip', '_托管.lock');
const STOP = path.join(ROOT, 'docs/wip', '_托管停.txt');
const BEAT = path.join(ROOT, 'docs/wip', '_判活-managed.json');
const HANDOVER = path.join(ROOT, 'docs/wip', '_托管交接.md');
const INT_DIR = path.join(ROOT, 'docs/wip', '_int');
const LEAVE_PREFIX = '托管锁留底-';
const TAKEOVER_FREEZE_MIN = 30;
const TAKEOVER_KNIFE_WINDOW_MIN = 30;
const ROUND_LIMIT_HINT = 60;
const KNIFE_SUBJECT_RE = /^(feat|fix|test)\(/;
const LONG_OP_PATS = ['tenonrail-ci-clean-smoke', 'tenonrail-impact-subset', 'regression/run.cjs', 'regression\\run.cjs'];

function ageMin(file) {
  try { return (Date.now() - fs.statSync(file).mtimeMs) / 60000; } catch (e) { return null; }
}

function ageMinFrom(mtimeMs, nowMs) {
  if (mtimeMs == null || !Number.isFinite(mtimeMs)) return null;
  return ((nowMs == null ? Date.now() : nowMs) - mtimeMs) / 60000;
}

function fmtAge(x) {
  if (x == null || !Number.isFinite(Number(x))) return 'NA';
  return Number(x).toFixed(1) + ' 分';
}

/** 心跳龄：只认件里的 at（ISO）。读不到＝NA 并显形，不猜、不回落 mtime。 */
function beatAge(file, nowMs) {
  let txt = '';
  try { txt = String(fs.readFileSync(file, 'utf8')); } catch (e) {
    return { ok: false, age: null, at: null, note: '', why: 'NA(读不到 ' + path.basename(String(file)) + ')' };
  }
  let obj = null;
  try { obj = JSON.parse(txt); } catch (e2) { return { ok: false, age: null, at: null, note: '', why: 'NA(心跳 JSON 解析失败)' }; }
  const at = obj && obj.at ? Date.parse(String(obj.at)) : NaN;
  if (!Number.isFinite(at)) return { ok: false, age: null, at: null, note: String((obj && obj.note) || ''), why: 'NA(心跳缺 at)' };
  const age = ((nowMs == null ? Date.now() : nowMs) - at) / 60000;
  return { ok: true, age: age, at: at, note: String(obj.note || ''), why: '' };
}

/** 托管轮自己的刀笔数（subject 以 feat(/fix(/test( 开头）。取不到＝null，判据按"不成立"走，不静默放行。 */
function knifeCommitCount(root, minutes) {
  let out = '';
  try {
    out = execFileSync('git', ['-c', 'core.quotepath=false', 'log', '--since=' + minutes + ' minutes ago', '--format=%s'],
      { cwd: root, encoding: 'utf8' });
  } catch (e) { return null; }
  return String(out).split('\n').filter(function (s) { return KNIFE_SUBJECT_RE.test(s.trim()); }).length;
}

function handoverVsBeat(handoverFile, beatMs) {
  let hm = null;
  try { hm = fs.statSync(handoverFile).mtimeMs; } catch (e) { return { ok: false, older: null, diffMin: null, why: 'NA(读不到交接)' }; }
  if (beatMs == null || !Number.isFinite(beatMs)) return { ok: false, older: null, diffMin: null, why: 'NA(心跳无 at 可比)' };
  return { ok: true, older: hm < beatMs, diffMin: (beatMs - hm) / 60000, why: '' };
}

function cleanRunningFrom(lines) {
  const list = Array.isArray(lines) ? lines : [];
  return list.filter(function (line) {
    const s = String(line);
    if (s.indexOf('tenonrail-managed-guard') >= 0) return false;
    return LONG_OP_PATS.some(function (p) { return s.indexOf(p) >= 0; });
  });
}

/** 三判同判＋例外一票否决。纯函数：只吃数值，不吃盘不吃钟。 */
function takeoverVerdict(v) {
  const o = v || {};
  const lockAge = o.lockAgeMin, beatAgeMin = o.beatAgeMin, knives = o.knifeCount, older = o.handoverOlder;
  if (o.stopFile === true) return { decision: 'BLOCK', missing: ['stop-file: 停文件存在＝一律 BLOCK（停文件优先，与接管无关）'], reason: '停文件存在＝一律 BLOCK' };
  if (o.cleanRunning === true) return { decision: 'BLOCK', missing: ['exception-long-op: 有 clean/subset/run.cjs 进程在跑＝长操作不是死轮'], reason: '例外一票否决：长操作在跑，一律不判死' };
  const missing = [];
  if (!(Number(lockAge) >= TAKEOVER_FREEZE_MIN)) missing.push('(a) 锁 mtime 冻结 ≥ ' + TAKEOVER_FREEZE_MIN + ' 分钟：现读 ' + fmtAge(lockAge));
  if (!(Number(beatAgeMin) >= TAKEOVER_FREEZE_MIN)) missing.push('(b) 心跳 at 同样 ≥ ' + TAKEOVER_FREEZE_MIN + ' 分钟未前跳：现读 ' + fmtAge(beatAgeMin));
  if (!(knives === 0 && older === true)) {
    missing.push('(c) 近 ' + TAKEOVER_KNIFE_WINDOW_MIN + ' 分钟无托管轮刀笔且交接比心跳更旧：现读 刀笔 '
      + (knives == null ? 'NA' : knives) + ' 笔／交接更旧 ' + (older == null ? 'NA' : (older ? '是' : '否')));
  }
  if (missing.length) return { decision: 'BLOCK', missing: missing, reason: '三判不齐＝维持 BLOCK（缺 ' + missing.length + ' 条）' };
  return {
    decision: 'TAKEOVER', missing: [],
    reason: '三条同判齐（a=锁 ' + fmtAge(lockAge) + '／b=心跳 ' + fmtAge(beatAgeMin) + '／c=近 ' + TAKEOVER_KNIFE_WINDOW_MIN + ' 分钟刀笔 ' + knives + ' 笔且交接比心跳旧）⇒ 死轮可接管',
    values: { lockAgeMin: lockAge, beatAgeMin: beatAgeMin, knifeCount: knives }
  };
}

function currentItem(lockText) {
  const m = /^[ \t>]*当前项[ \t]*[:：][ \t]*(.*)$/m.exec(String(lockText || ''));
  return m ? String(m[1]).trim() : '未知项';
}

function leaveName(nowMs) {
  const d = new Date(nowMs == null ? Date.now() : nowMs);
  const p = function (n) { return String(n).padStart(2, '0'); };
  return LEAVE_PREFIX + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.txt';
}

function takeoverMarker(v, nowMs) {
  const vals = v && v.values ? v.values : {};
  return '接管留痕: ' + new Date(nowMs == null ? Date.now() : nowMs).toISOString()
    + '（三判齐 a=锁 ' + fmtAge(vals.lockAgeMin) + '／b=心跳 ' + fmtAge(vals.beatAgeMin)
    + '／c=刀笔 ' + (vals.knifeCount == null ? 'NA' : vals.knifeCount) + ' 笔）＝本轮由接管者删锁';
}

/** 执行形：留痕两处＋留底落地，全成才删锁；任一步不成 ⇒ 不删锁并回 fails。fs/beat 可注入＝夹具用。 */
function takeoverApply(o) {
  const opts = o || {};
  const fss = opts.fsImpl || fs;
  const nowMs = opts.nowMs == null ? Date.now() : opts.nowMs;
  const lockPath = opts.lockPath || LOCK;
  const intDir = opts.intDir || INT_DIR;
  const stopPath = opts.stopPath || STOP;
  const verdict = opts.verdict || { decision: 'BLOCK', missing: [], reason: '未给判据＝不接管' };
  if (fss.existsSync(stopPath)) return { deleted: false, fails: ['stop-file 存在＝不许接管删锁'], backupPath: '' };
  if (verdict.decision !== 'TAKEOVER') return { deleted: false, fails: (verdict.missing || []).map(function (m) { return '三判不齐：' + m; }), backupPath: '' };
  let cur = '';
  try { cur = String(fss.readFileSync(lockPath, 'utf8')); } catch (e) { return { deleted: false, fails: ['读不到锁正文＝不接管'], backupPath: '' }; }
  const marker = takeoverMarker(verdict, nowMs);
  const withMark = cur.replace(/\s*$/, '') + '\n' + marker + '\n';
  try { fss.writeFileSync(lockPath, withMark, 'utf8'); } catch (e) {
    return { deleted: false, fails: ['锁正文留痕写不进＝不接管：' + String((e && e.code) || e)], backupPath: '' };
  }
  let back = '';
  try { back = String(fss.readFileSync(lockPath, 'utf8')); } catch (e) { return { deleted: false, fails: ['锁正文留痕读不回＝不接管'], backupPath: '' }; }
  if (back.indexOf(marker) < 0) return { deleted: false, fails: ['锁正文留痕与所写不同＝不接管'], backupPath: '' };
  const name = leaveName(nowMs);
  const backupPath = path.join(intDir, name);
  try { fss.mkdirSync(intDir, { recursive: true }); } catch (e) { /* 目录已在 */ }
  try { fss.writeFileSync(backupPath, withMark, 'utf8'); } catch (e) {
    return { deleted: false, fails: ['没留底就不许删：留底写入失败（' + name + '）' + String((e && e.code) || e)], backupPath: '' };
  }
  let bk = '';
  try { bk = String(fss.readFileSync(backupPath, 'utf8')); } catch (e) {
    return { deleted: false, fails: ['没留底就不许删：留底读不回（' + name + '）'], backupPath: '' };
  }
  if (!bk.length || bk.indexOf(marker) < 0) return { deleted: false, fails: ['没留底就不许删：留底缺接管那一行（' + name + '）'], backupPath: '' };
  const note = 'takeover:' + currentItem(cur);
  let beat = null;
  try { beat = (opts.beatRunner || defaultBeatRunner)(note); } catch (e) {
    return { deleted: false, fails: ['心跳那一处留痕没落地＝不删锁：' + String((e && e.message) || e).slice(0, 90)], backupPath: backupPath };
  }
  if (!beat || beat.ok !== true) return { deleted: false, fails: ['心跳那一处留痕没落地＝不删锁（' + String((beat && beat.why) || 'NA') + '）'], backupPath: backupPath };
  try { fss.unlinkSync(lockPath); } catch (e) {
    return { deleted: false, fails: ['删锁失败＝留底与留痕已在，别重复接管：' + String((e && e.code) || e)], backupPath: backupPath };
  }
  return { deleted: true, fails: [], backupPath: backupPath, marker: marker, beatNote: note };
}

function defaultBeatRunner(note) {
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-heartbeat.cjs'), '--name=managed', '--note=' + note],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) { return { ok: false, why: '心跳命令退非零：' + String((e && e.message) || e).slice(0, 80) }; }
  const back = beatAge(BEAT, null);
  if (!back.ok) return { ok: false, why: back.why };
  return { ok: back.note.indexOf('takeover:') === 0, why: back.note.indexOf('takeover:') === 0 ? '' : '心跳 note 没换成 takeover: 前缀' };
}

function procs() {
  try {
    const out = execSync('wmic process where "name=\'node.exe\' or name=\'java.exe\'" get ProcessId,CommandLine /format:list', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return String(out).split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  } catch (e) {
    return null;
  }
}

function collect(nowMs, ps) {
  let lockExists = false, lockAgeMin = null;
  try { lockExists = fs.existsSync(LOCK); if (lockExists) lockAgeMin = ageMinFrom(fs.statSync(LOCK).mtimeMs, nowMs); } catch (e) { lockExists = false; }
  const beat = beatAge(BEAT, nowMs);
  const knives = lockExists ? knifeCommitCount(ROOT, TAKEOVER_KNIFE_WINDOW_MIN) : null;
  const hv = lockExists ? handoverVsBeat(HANDOVER, beat.at) : { ok: false, older: null, diffMin: null, why: 'NA(无锁可比)' };
  return {
    stopFile: fs.existsSync(STOP), lockExists: lockExists, lockAgeMin: lockAgeMin,
    beatAgeMin: beat.ok ? beat.age : null, beatWhy: beat.why,
    knifeCount: knives, handoverOlder: hv.ok ? hv.older : null, handoverWhy: hv.why,
    cleanLines: ps
  };
}

function report(c, ps) {
  const longOp = ps === null ? false : cleanRunningFrom(ps).length > 0;
  const v = takeoverVerdict({
    stopFile: c.stopFile, cleanRunning: longOp, lockAgeMin: c.lockAgeMin,
    beatAgeMin: c.beatAgeMin, knifeCount: c.knifeCount, handoverOlder: c.handoverOlder
  });
  return { v: v, longOp: longOp };
}

/** 轮内不开工（ROUND-IDLE-PICK）。把数只读 A19 那枚 roundFillJudge 的返回，本刀不另数 git subject。
    停文件与接管三判都在它之外：这一枚只多说话，不替换任何既有句子、不改退出码的既有分支。 */
function roundIdleCollect(opt) {
  const o = opt || {};
  const fails = [];
  if (o.stopFile) fails.push('stop-file: docs/wip/_托管停.txt 存在');
  if (!o.lockText) return fails;
  if (o.openMs == null) {
    fails.push('round-idle: 锁缺「本轮开锁时间」行，不许回落 mtime');
    return fails;
  }
  const elapsed = (o.nowMs - o.openMs) / 60000;
  const bare = audit.roundIdleBare(o.lockText, elapsed, o.ids);
  if (bare) fails.push('round-idle: ' + bare);
  const judged = audit.roundIdleJudge(o.pair, elapsed, {
    txt: o.lockText, openText: o.openText, cur: o.cur, status: o.status, lastKnife: o.lastKnife
  });
  if (judged.kind === 'red' || judged.kind === 'warn') fails.push('round-idle: ' + judged.text);
  return fails;
}

function main(opts) {
  const o = opts || {};
  const takeoverMode = (o.argv || process.argv).indexOf('--takeover') >= 0;
  const nowMs = o.nowMs == null ? Date.now() : o.nowMs;
  const ps = (o.procsFn || procs)();
  const c = o.reading || collect(nowMs, ps);
  const r = report(c, ps);
  if (ps !== null) cleanRunningFrom(ps).slice(0, 3).forEach(function (h) { console.log('[hit] ' + String(h).slice(0, 220)); });
  if (ps === null) console.log('[WARN] 无法读取进程命令行（wmic 不可用），只做了锁/停文件/心跳检查；长操作那一支按"取不到＝不判死"走');
  if (takeoverMode) {
    if (!c.lockExists) { console.log('[BLOCK] takeover: 无锁可接管（不写留底、不碰心跳）'); return 2; }
    const res = takeoverApply({ verdict: r.v, nowMs: nowMs });
    (res.fails || []).forEach(function (f) { console.log('[BLOCK] ' + f); });
    if (!res.deleted) { console.log('[BLOCK] 未删锁（留痕两处与 _int 留底未齐＝不删）'); return 2; }
    console.log('[OK] 已接管：留底 ' + path.basename(res.backupPath) + '／锁正文与心跳两处留痕齐／锁已删');
    return 0;
  }
  if (!c.lockExists) {
    const fails = [];
    if (c.stopFile) fails.push('stop-file: docs/wip/_托管停.txt 存在');
    if (r.longOp) fails.push('background-running: ' + cleanRunningFrom(ps).length + ' 个 node/java 后台命令（clean/subset/gradle）');
    if (fails.length) { fails.forEach(function (f) { console.log('[BLOCK] ' + f); }); return 2; }
    console.log('[OK] 可起托管轮：无锁、无停文件、无 clean/subset/gradle 后台命令');
    return 0;
  }
  if (r.v.decision === 'TAKEOVER') {
    console.log('[OK] 可接管（三判齐）：' + r.v.reason);
    console.log('[值] a=锁 mtime 冻结 ' + fmtAge(c.lockAgeMin) + '／b=心跳 at 未前跳 ' + fmtAge(c.beatAgeMin)
      + '／c=近 ' + TAKEOVER_KNIFE_WINDOW_MIN + ' 分钟刀笔 ' + (c.knifeCount == null ? 'NA' : c.knifeCount)
      + ' 笔、交接比心跳旧 ' + (c.handoverOlder == null ? 'NA(' + c.handoverWhy + ')' : (c.handoverOlder ? '是' : '否')));
    console.log('[next] 跑 node scripts/tenonrail-managed-guard.cjs --takeover（先留痕两处＋_int 留底，才删锁）');
    return 0;
  }
  console.log('[BLOCK] lock-held: _托管.lock 在盘 ' + fmtAge(c.lockAgeMin) + '（本轮上限 ' + ROUND_LIMIT_HINT + ' 分钟＝软线，与接管判据无关）');
  if (c.beatWhy) console.log('[BLOCK] 心跳那一判取不到：' + c.beatWhy);
  if (r.longOp) console.log('[BLOCK] background-running: ' + cleanRunningFrom(ps).length + ' 个 node/java 后台命令（clean/subset/gradle）');
  (r.v.missing || []).forEach(function (m) { console.log('[BLOCK] 缺 ' + m); });
  console.log('[BLOCK] ' + r.v.reason);
  const idle = audit.roundIdleInputs(nowMs);
  roundIdleCollect({
    stopFile: c.stopFile, lockText: idle.txt, openMs: idle.openMs, nowMs: nowMs,
    ids: idle.ids, pair: idle.pair, openText: idle.openText, cur: idle.cur, status: idle.status
  }).forEach(function (f) { console.log('[BLOCK] ' + f); });
  return 2;
}

if (require.main === module) process.exit(main());
module.exports = {
  main: main, procs: procs, ageMin: ageMin, ageMinFrom: ageMinFrom, beatAge: beatAge, fmtAge: fmtAge,
  knifeCommitCount: knifeCommitCount, handoverVsBeat: handoverVsBeat, cleanRunningFrom: cleanRunningFrom,
  takeoverVerdict: takeoverVerdict, leaveName: leaveName, takeoverMarker: takeoverMarker,
  takeoverApply: takeoverApply, currentItem: currentItem, collect: collect, report: report,
  roundIdleCollect: roundIdleCollect,
  LOCK: LOCK, STOP: STOP, BEAT: BEAT, HANDOVER: HANDOVER, INT_DIR: INT_DIR,
  LEAVE_PREFIX: LEAVE_PREFIX, TAKEOVER_FREEZE_MIN: TAKEOVER_FREEZE_MIN,
  TAKEOVER_KNIFE_WINDOW_MIN: TAKEOVER_KNIFE_WINDOW_MIN, KNIFE_SUBJECT_RE: KNIFE_SUBJECT_RE,
  ROUND_LIMIT_HINT: ROUND_LIMIT_HINT, LONG_OP_PATS: LONG_OP_PATS
};
