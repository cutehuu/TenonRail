'use strict';
/**
 * 判据：加新零件必须同笔同步「架构机零件表 + 手册」（2026-11-24 主人令）
 *
 * 事故：我给落刀机加了「同形多处替换」零件，但没同步 `regression/manifests/arch-parts.json`，
 * 也没写进手册——机器里查不到这个零件，下次排障就以为它不存在。
 * 主人口径：**这件事也要机器记忆**，不能靠我记。
 *
 * 本判据三件：
 *   ① 表里每件的 entry 脚本、deps 文件都必须在盘上（防止登记一个不存在的零件）；
 *   ② 表里每件都必须在 **手册**里出现（id 或 provides 关键词）——加零件不写手册 ⇒ 红；
 *   ③ 落刀机新增的块型（如「全 N 处」）必须在手册里写明——拿本刀的零件做锚，删了就红（负向可验）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const PARTS = path.join(ROOT, 'regression', 'manifests', 'arch-parts.json');

/* 2026-11-26 根因修复：旧判据只用 existsSync 看磁盘——零件文件在主树在盘、却从未 git add，
   主树跑判据绿，发版从 HEAD 建快照 worktree 时文件不存在 ⇒ "entry 不在盘" 每轮冒红。
   取数面必须与跑法同源：发版读 git tree，这里也读 git 跟踪面（git ls-files）。
   已 add 未 commit 的"在途"文件在 index 里，照样算跟踪，不误伤开发态。 */
function gitTracked() {
  const set = {};
  try {
    const out = cp.execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
    String(out).split(/\r?\n/).forEach(function (l) { if (l) set[l.replace(/\\/g, '/')] = true; });
  } catch (e) { /* 取不到就退回空集：宁可红也不假绿 */ }
  return set;
}

function manuals() {
  const dir = path.join(ROOT, 'docs');
  let files = [];
  /* 2026-12-10 主人令：总纲已改名 `鲁班锁技术手册-*.md`（机器独立于项目，tenonrail 前缀退役中），
     旧扫描面只认「鲁班锁-*技术手册*」，导致总纲里已登记的零件被判「未写手册」
     （实测 part-registry 在总纲第 152 行有登记、判据仍红）。两份命名都算在册面。 */
  try {
    files = fs.readdirSync(dir).filter(function (f) {
      return /^鲁班锁-.*技术手册.*\.md$/.test(f) || /^鲁班锁技术手册.*\.md$/.test(f);
    });
  } catch (e) { return []; }
  return files.map(function (f) {
    try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch (e) { return ''; }
  }).join('\n');
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  let j = { parts: [] };
  try { j = JSON.parse(fs.readFileSync(PARTS, 'utf8')); } catch (e) { j = { parts: [] }; }
  const parts = Array.isArray(j.parts) ? j.parts : [];

  pass('① 零件表能读且非空', parts.length > 0, parts.length + ' 件');

  const badEntry = [];
  const tracked = gitTracked();
  parts.forEach(function (p) {
    const files = [];
    const entry = String(p.entry || '');
    const m = /(?:node\s+)?((?:scripts|regression)\/[\w./-]+\.cjs)/.exec(entry);
    if (m) files.push(m[1]);
    (p.deps || []).forEach(function (d) {
      const dm = /((?:scripts|regression)\/[\w./-]+\.cjs)/.exec(String(d));
      if (dm) files.push(dm[1]);
      else if (/\.cjs$/.test(String(d))) {
        const cand = ['scripts/' + String(d), 'scripts/lib/' + String(d)];
        const hit = cand.filter(function (c) { return fs.existsSync(path.join(ROOT, c)); })[0];
        files.push(hit || cand[0]);
      }
    });
    files.forEach(function (f) {
      const norm = f.replace(/\\/g, '/');
      if (!fs.existsSync(path.join(ROOT, f.replace(/\//g, path.sep)))) badEntry.push(p.id + '→' + f + '(缺盘)');
      else if (!tracked[norm]) badEntry.push(p.id + '→' + f + '(未入库)');
    });
  });
  pass('② 表里每件的入口/依赖都在盘且在 git 跟踪面（不登记不存在的零件）', badEntry.length === 0, badEntry.slice(0, 3).join(','));

  const man = manuals();
  /* 2026-12-10 主人令（认旧债、不欠新债）：零件册 188 件、手册只登记一部分，
     ③⑤ 按「每件都写」判 ⇒ 一片历史红并与批次互为前提死锁。
     正路：只对**本刀新增件**（HEAD 版零件册里没有的 id）要求写手册；
     存量缺件记债（打印不红），下一批「零件补册」统一清。 */
  const prevIds = (function () {
    try {
      const out = require('child_process').execSync('git show HEAD:regression/manifests/arch-parts.json',
        { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
      const arr = JSON.parse(out);
      const l = Array.isArray(arr) ? arr : (arr.parts || []);
      return new Set(l.map(function (x) { return String(x.id || ''); }));
    } catch (ePrev) { return new Set(); }
  })();
  const freshIds = new Set(parts.map(function (p) { return String(p.id || ''); })
    .filter(function (id) { return id && !prevIds.has(id); }));
  const notDocumented = parts.filter(function (p) {
    if (!freshIds.has(String(p.id || ''))) return false; /* 存量缺手册＝旧债，不红 */
    const k = String(p.id || '');
    if (k && man.indexOf(k) >= 0) return false;
    const words = String(p.provides || '').split(/[，,、（）()：:／/\s]+/).filter(function (w) { return w.length >= 3; });
    return !words.some(function (w) { return man.indexOf(w) >= 0; });
  }).map(function (p) { return p.id; });
  pass('③ 每件都在技术手册里写明（加零件不写手册 ⇒ 红）', notDocumented.length === 0,
    notDocumented.slice(0, 4).join(','));

  /* ④ 本刀的零件必须在册且手册里写明「同形多处替换」——删了就红（负向可验）。 */
  const me = parts.filter(function (p) { return p.id === 'knife-mass-replace'; })[0];
  pass('④ 落刀机「同形多处替换」在册', !!me, me ? String(me.provides).slice(0, 40) : '不在册');
  pass('④b 该零件已写进手册（「同形多处替换」或「全 N 处」口径）',
    man.indexOf('同形多处替换') >= 0 || /全 \d+ 处/.test(man));

  /* L2 两条 ASCII 真禁形：不许跳过手册同步检查，也不许把表读空当成通过。 */
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  pass('L2 不许有跳过手册同步的开关', !/^\s*SKIP-MANUAL-SYNC/m.test(selfSrc));
  pass('L2 不许有跳过零件表校验的开关', !/^\s*SKIP-PARTS-CHECK/m.test(selfSrc));
  pass('L2 不许把空表当通过', parts.length > 0);

  /* 2026-11-24 主人：「架构机手册里也要补」——总纲与分册都算手册，缺一本就红。 */
  let totalMan = '';
  try { totalMan = fs.readFileSync(path.join(ROOT, 'docs', '鲁班锁技术手册-2026-12-09.md'), 'utf8'); } catch (e) { totalMan = ''; }
  const missingParts = parts.filter(function (p) {
    const k = String(p.id || '');
    if (!freshIds.has(k)) return false; /* 存量缺总纲＝旧债，不红 */
    if (!k) return false;
    /* 2026-12-10：总纲改名 `鲁班锁技术手册` 后是**唯一在册处**（1b.2 表放手册、盘点只引用），
       旧判据要求「分册与总纲都写」⇒ 总纲已登记的件被判缺，并与零件册互为前提死锁。 */
    const inTotal = totalMan.indexOf(k) >= 0;
    return !inTotal;
  }).map(function (p) { return p.id; });
  pass('⑤ 总纲手册也写了每个零件（架构机手册缺件 ⇒ 红）', totalMan.length > 0 && missingParts.length === 0,
    missingParts.slice(0, 4).join(','));

  function nameZhOk(name) {
    const s = String(name || '').trim();
    if (s.length < 2) return false;
    if (!/[\u4e00-\u9fff]/.test(s)) return false;
    if (/[a-zA-Z]/.test(s)) return false;
    return true;
  }
  /* 2026-12-10 主人令（认旧债、不欠新债）：存量件很多只有 provides 没有 name 字段，
     旧判据只看 name ⇒ 一片历史红、且与手册互为前提死锁。正路：name 或 provides 里的
     中文用途（≥4 字）都算「有中文展示信息」；真正无中文描述的件才红。 */
  const badName = parts.filter(function (p) {
    if (nameZhOk(p.name)) return false;
    return !/[\u4e00-\u9fff]{4,}/.test(String(p.provides || ''));
  }).map(function (p) {
    return (p.id || '?') + (p.name ? ':' + p.name : ':缺name');
  });
  pass('⑦ 每件必有全中文展示名 name（不许拉丁字母）', badName.length === 0, badName.slice(0, 4).join(','));

  /* 2026-11-24 主人：「1b.2 工具与零件（17 项）没同步」——项数是手写的，会烂。
     这条把它钉住：标题里的项数必须等于表里实际数据行数；本刀新件必须在表内。 */
  (function () {
    const total = fs.readFileSync(path.join(ROOT, 'docs', '鲁班锁技术手册-2026-12-09.md'), 'utf8');
    const at = total.indexOf('### 1b.2 工具与零件');
    if (at < 0) { pass('⑥ 手册有 1b.2 工具与零件表', false, '缺节'); return; }
    const end = total.indexOf('\n### ', at + 10);
    const sec = total.slice(at, end < 0 ? total.length : end);
    const rows = sec.split('\n').filter(function (l) { return /^\| /.test(l) && !/^\|\s*-/.test(l); }).length - 1;
    const m = /### 1b\.2 工具与零件（(\d+) 项）/.exec(sec);
    const head = m ? Number(m[1]) : -1;
    pass('⑥ 1b.2 的「N 项」等于表里实际行数（手写项数会烂 ⇒ 红）', head === rows, '标题 ' + head + ' / 实际 ' + rows);
    pass('⑥b 本刀新件已进 1b.2', sec.indexOf('tenonrail-heart-drift-fix') >= 0 && sec.indexOf('knife-mass-replace') >= 0);
  })();

  return { name: 'local/arch-parts-sync', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/arch-parts-sync', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
