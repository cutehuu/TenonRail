'use strict';
/**
 * 落刀机 → 发版机 preflight 的「字条」（2026-11-27 主人令）。
 *
 * 分工：落刀机**不再升号**，只在本轮落刀后留一张字条，说清落刀情况；
 * preflight 才是唯一升号手，起跑先读字条：
 *   - 口令「发版」          ⇒ 按字条判定（needShellBump=true 才升）
 *   - 口令「打壳/升号发版」  ⇒ 无视字条，无条件升号打壳
 *
 * 字条不是放行条：它只是「落刀侧看到的事实」，最终升不升由 preflight 按口令决定。
 * 幂等：同一 head 重复写字条不刷屏；preflight 升完号会消费字条（clear）。
 */
const fs = require('fs');
const path = require('path');

const NOTE_REL = 'docs/plan-exec/发布记录/.knife-shell-note.json';

/** needsShellBump 的同一口径（从 knife-machine 抽出来共用，避免两处判定漂移）。 */
function needsShellBump(rels) {
  return (rels || []).some(function (rel) {
    const p = String(rel || '').replace(/\\/g, '/');
    if (/^content\/version-lists\/[^/]+\.php$/.test(p)) return true;   // 首包清单＝结构变更
    if (p.indexOf('mobile/android/') !== 0) return false;
    if (/\.java$/.test(p)) return true;
    if (/AndroidManifest\.xml$/.test(p)) return true;
    if (/\/res\/layout(-[^/]+)?\//.test(p)) return true;
    if (/\/res\/values/.test(p) && /\.xml$/.test(p)) return true;
    return false;
  });
}

function notePath(root) { return path.join(root || process.cwd(), NOTE_REL.split('/').join(path.sep)); }

function read(root) {
  try {
    const d = JSON.parse(fs.readFileSync(notePath(root), 'utf8'));
    return d && typeof d === 'object' ? d : null;
  } catch (e) { return null; }
}

/** 落刀机留字条。dirtyRels=本轮落刀改的文件；head=落刀后 HEAD。 */
function write(root, dirtyRels, head) {
  const rels = (dirtyRels || []).map(function (s) { return String(s || '').replace(/\\/g, '/'); });
  const triggers = rels.filter(function (r) { return needsShellBump([r]); });
  const prev = read(root);
  const note = {
    version: 1,
    at: new Date().toISOString(),
    head: String(head || ''),
    needShellBump: triggers.length > 0,
    triggers: triggers,
    files: rels,
    why: triggers.length
      ? '落刀改了必须重装壳的文件（' + triggers.slice(0, 3).join('、') + '）'
      : '本轮落刀未触及必须重装壳的文件，热更可覆盖',
  };
  /* 同一 head + 同一判定，不重写（幂等，避免刷屏、避免污染工作树） */
  if (prev && prev.head === note.head && prev.needShellBump === note.needShellBump
    && JSON.stringify(prev.triggers) === JSON.stringify(note.triggers)) return { changed: false, note: prev };
  const p = notePath(root);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(note, null, 2) + '\n', 'utf8');
  return { changed: true, note: note };
}

/** preflight 升完号后消费字条（否则下一轮还会读到旧字条）。 */
function clear(root) {
  try { fs.unlinkSync(notePath(root)); return true; } catch (e) { return false; }
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('version-lists 触发字条', needsShellBump(['content/version-lists/js-07-x.php']) === true);
  ck('Java 触发字条', needsShellBump(['mobile/android/app/src/main/java/X.java']) === true);
  ck('普通 content JS 不触发', needsShellBump(['content/js/a.js']) === false);
  ck('网站页不触发', needsShellBump(['download/a.html']) === false);
  const d = require('os').tmpdir();
  const tmp = path.join(d, 'tenonrail-shell-note-selftest-' + process.pid);
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const w = write(tmp, ['content/version-lists/js-08-player-shell.php'], 'abc123');
    ck('写字条 needShellBump=true', w.changed && w.note.needShellBump === true);
    ck('触发文件记进字条', w.note.triggers.indexOf('content/version-lists/js-08-player-shell.php') >= 0);
    const w2 = write(tmp, ['content/version-lists/js-08-player-shell.php'], 'abc123');
    ck('同 head 幂等不重写', w2.changed === false);
    const r = read(tmp);
    ck('读回一致', r && r.head === 'abc123' && r.needShellBump === true);
    ck('消费后读不到', clear(tmp) === true && read(tmp) === null);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 临时目录 */ }
  }
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[壳号字条] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

module.exports = { NOTE_REL: NOTE_REL, notePath: notePath, read: read, write: write, clear: clear,
  needsShellBump: needsShellBump, selfCheck: selfCheck };
if (require.main === module) {
  const a = process.argv.slice(2);
  if (a[0] === '--self-check') process.exit(selfCheck().ok ? 0 : 1);
  if (a[0] === '--read') { console.log(JSON.stringify(read(process.cwd()), null, 2)); process.exit(0); }
  console.log('用法：--self-check | --read');
}
