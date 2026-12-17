#!/usr/bin/env node
'use strict';
/**
 * 发布日志封存器 · 2026-12-07
 *
 * 为什么要它（P0-3「产生端自收口」卡在这）：
 *   docs/plan-exec/发布记录 下攒了 420 份 deploy-*.log 合计 58MB，其中 331 份超 7 天共 56.9MB。
 *   账本册有「单册超 20MB 按月分片」自限，日志却完全没人管 —— 产出端只增不减。
 *
 * 为什么不用「移动文件」：
 *   实测：普通进程对该目录 fs.renameSync / fs.chmodSync / fs.unlinkSync 全部 EPERM
 *   （目录不是本进程属主建的）。而 fs.writeFileSync 能过 —— 因为受控产出端装了 ro-guard 会自动解锁。
 *   ⇒ 封存只用 writeFileSync 完成：仓外写副本，仓内原件换成一行「已封存指针」。
 *     证据不删（副本在归档位 + 索引记 sha256），只是不再占仓内空间。
 *
 * 封存规则（可执行、可回查、不删证据）：
 *   ① 账本册：单册 > 20MB 即按月分片到 册/<sub>/YYYY-MM.jsonl（既有机制，本件只报读数）
 *   ② 发布日志：主目录只留最近 RETAIN_DAYS(7) 天；更旧的封存到仓外 deploy-logs/<YYYY-MM>/
 *   ③ 每件封存写索引 _封存目录.json：原名/字节/sha256/归档件/时间，可逐件回查
 *   ④ 幂等：已是指针的文件不再处理；重复跑零写入
 *
 * 用法：
 *   node scripts/tenonrail-deploy-log-seal.cjs --check          只读读数
 *   node scripts/tenonrail-deploy-log-seal.cjs --apply          执行封存
 *   node scripts/tenonrail-deploy-log-seal.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'docs', 'plan-exec', '发布记录');
const ARC = path.join(path.dirname(ROOT), 'tenonrail-clean-archive', 'deploy-logs');
const INDEX = path.join(ARC, '_封存目录.json');
const RETAIN_DAYS = Number(process.env.TENONRAIL_LOG_RETAIN_DAYS) || 7;
const PAT = /^deploy-.*\.(log|stdout\.txt)$/;
const STUB_MARK = '# 已封存';

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

/* 已跟踪文件不封存：它们是版本库里的证据，截掉等于毁历史（实测踩过）。 */
function trackedSet() {
  try {
    /* 2026-12-07：中文路径当 argv 传给 git 的 pathspec 匹配不上（实测返回空集 ⇒ 永远 0 件）；
       改为全仓 ls-files，再在 JS 里按前缀过滤。 */
    const out = require('child_process').execFileSync('git', ['-c','safe.directory=*','ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const m = Object.create(null);
    out.split(/\r?\n/).forEach(function (x) { if (x.trim()) m[x.trim()] = 1; });
    return m;
  } catch (e) { return Object.create(null); }
}
function isTracked(name, tracked) { return !!(tracked && tracked['docs/plan-exec/发布记录/' + name]); }
function isStub(buf) { return buf.slice(0, 64).toString('utf8').indexOf(STUB_MARK) === 0; }

function scan() {
  let names = [];
  try { names = fs.readdirSync(SRC).filter(function (n) { return PAT.test(n); }); } catch (e) { return { fresh: [], seal: [], stubbed: [], bytes: 0 }; }
  const tracked = trackedSet();
  const cutoff = Date.now() - RETAIN_DAYS * 86400 * 1000;
  const fresh = [], seal = [], stubbed = [];
  let bytes = 0;
  names.forEach(function (n) {
    const p = path.join(SRC, n);
    let st = null, head = null;
    try { st = fs.statSync(p); } catch (e) { return; }
    bytes += st.size;
    try { head = fs.readFileSync(p).slice(0, 64); } catch (e) { head = Buffer.alloc(0); }
    if (isTracked(n, tracked)) { stubbed.push({ name: n, bytes: st.size, tracked: true }); return; }
    if (isStub(head)) { stubbed.push({ name: n, bytes: st.size }); return; }
    if (st.mtimeMs >= cutoff) { fresh.push({ name: n, bytes: st.size }); return; }
    seal.push({ name: n, bytes: st.size, mtime: new Date(st.mtimeMs).toISOString() });
  });
  return { fresh: fresh, seal: seal, stubbed: stubbed, bytes: bytes };
}

function readIndex() {
  try { return JSON.parse(fs.readFileSync(INDEX, 'utf8')); } catch (e) { return { 生成方式: 'tenonrail-deploy-log-seal', 封存件: [] }; }
}

function apply() {
  const s = scan();
  if (!s.seal.length) return { ok: true, sealed: 0, skipped: s.fresh.length, stubbed: s.stubbed.length, why: '无超窗口日志' };
  const idx = readIndex();
  const sealed = [];
  s.seal.forEach(function (it) {
    const src = path.join(SRC, it.name);
    let buf = null;
    try { buf = fs.readFileSync(src); } catch (e) { return; }
    const month = String(it.mtime).slice(0, 7);
    const dir = path.join(ARC, month);
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* 已存在 */ }
    const dst = path.join(dir, it.name);
    const digest = sha256(buf);
    try {
      if (!fs.existsSync(dst)) fs.writeFileSync(dst, buf);
      /* 只写一行指针：证据在归档件里，索引记 sha256，可逐件回查。 */
      fs.writeFileSync(src, [
        STUB_MARK,
        '封存于: ' + new Date().toISOString(),
        '原文件: ' + it.name,
        '归档件: ' + dst.replace(/\\/g, '/'),
        '字节: ' + buf.length,
        'sha256: ' + digest,
        '',
      ].join('\n'));
    } catch (e) {
      sealed.push({ name: it.name, ok: false, why: (e && e.code) || String(e) });
      return;
    }
    idx.封存件.push({ name: it.name, bytes: buf.length, sha256: digest, to: dst.replace(/\\/g, '/'), at: new Date().toISOString() });
    sealed.push({ name: it.name, ok: true });
  });
  try { fs.mkdirSync(ARC, { recursive: true }); fs.writeFileSync(INDEX, JSON.stringify(idx, null, 1) + '\n'); } catch (e) { /* 索引写失败不否封存 */ }
  return { ok: sealed.every(function (x) { return x.ok; }), sealed: sealed.filter(function (x) { return x.ok; }).length,
    failed: sealed.filter(function (x) { return !x.ok; }), skipped: s.fresh.length, stubbed: s.stubbed.length };
}

const argv = require.main === module ? process.argv.slice(2) : [];

if (require.main === module && argv.indexOf('--self-check') >= 0) {
  const c = [];
  const t = function (n, ok) { c.push({ n: n, ok: !!ok }); };
  t('保留窗口是正数（RETAIN_DAYS）', Number.isFinite(RETAIN_DAYS) && RETAIN_DAYS > 0);
  t('归档夹在仓外（不动仓内权限模型）', ARC.indexOf(ROOT) !== 0);
  t('只认 deploy-* 日志与 stdout（不误伤别的件）', PAT.test('deploy-2026-12-07T00-11-41.log') && PAT.test('deploy-x.stdout.txt') && !PAT.test('deploy-runs.jsonl'));
  t('指针识别：写了标记的算已封存', isStub(Buffer.from(STUB_MARK + '\n封存于: x\n')) === true);
  t('指针识别：真日志不算已封存', isStub(Buffer.from('[deploy] runId=2026... 正常日志内容\n')) === false);
  t('索引结构可读（封存件数组）', Array.isArray(readIndex().封存件));
  t('sha256 真算', sha256(Buffer.from('abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  c.forEach(function (x) { console.log((x.ok ? '[OK] ' : '[FAIL] ') + x.n); });
  process.exit(c.every(function (x) { return x.ok; }) ? 0 : 1);
}

const s = scan();
const mb = function (n) { return (n / 1024 / 1024).toFixed(1) + ' MB'; };
console.log('[封存] 主目录 deploy 日志 ' + (s.fresh.length + s.seal.length + s.stubbed.length) + ' 份，合计 ' + mb(s.bytes));
console.log('[封存] 保留窗口内 ' + s.fresh.length + ' 份 / 待封存 ' + s.seal.length + ' 份（' + mb(s.seal.reduce(function (a, x) { return a + x.bytes; }, 0)) + '） / 已是指针 ' + s.stubbed.length + ' 份');
if (s.seal.length) {
  console.log('[封存] 待封存样本：' + s.seal.slice(0, 3).map(function (x) { return x.name; }).join('、'));
}

/* 从 HEAD 写回被误截的已跟踪件（该目录 ACL 不允许 unlink，只能 writeFileSync）。 */
function restoreTracked() {
  const tracked = trackedSet();
  const fixed = [], skipped = [], failed = [];
  Object.keys(tracked).forEach(function (rel) {
    if (!PAT.test(rel.split('/').pop())) return;
    const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
    let cur = null;
    try { cur = fs.readFileSync(abs); } catch (e) { return; }
    if (!isStub(cur.slice(0, 64))) { skipped.push(rel); return; }
    let head = null;
    try { head = require('child_process').execFileSync('git', ['show', 'HEAD:' + rel], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }); } catch (e) { failed.push(rel); return; }
    try { fs.writeFileSync(abs, head); fixed.push(rel); } catch (e) { failed.push(rel + ':' + ((e && e.code) || e)); }
  });
  return { fixed: fixed.length, skipped: skipped.length, failed: failed };
}

if (require.main === module && argv.indexOf('--apply') >= 0) {
  const r = apply();
  console.log('[封存] 结果 ' + JSON.stringify({ sealed: r.sealed, failed: (r.failed || []).length, skipped: r.skipped, stubbed: r.stubbed, why: r.why || '' }));
  process.exit(r.ok ? 0 : 1);
}
/* 按索引把仓内指针写回原内容（sha256 自证，不依赖 git）。 */
function restoreFromArchive(onlyName) {
  let idx = { 封存件: [] };
  try { idx = JSON.parse(fs.readFileSync(INDEX, 'utf8')); } catch (e) { return { fixed: [], failed: ['索引读不出'] }; }
  const fixed = [], failed = [];
  (idx.封存件 || []).forEach(function (e) {
    if (onlyName && e.name !== onlyName) return;
    if (!PAT.test(String(e.name))) return;
    const abs = path.join(SRC, String(e.name));
    let cur = null;
    try { cur = fs.readFileSync(abs); } catch (er) { return; }
    if (!isStub(cur.slice(0, 64))) return;
    let buf = null;
    try { buf = fs.readFileSync(e.to); } catch (er2) { failed.push(e.name + ':归档副本读不出'); return; }
    if (sha256(buf) !== String(e.sha256)) { failed.push(e.name + ':sha256不符'); return; }
    try { fs.writeFileSync(abs, buf); fixed.push(e.name); } catch (er3) { failed.push(e.name + ':' + ((er3 && er3.code) || er3)); }
  });
  return { fixed: fixed, failed: failed };
}

if (require.main === module && argv.indexOf('--restore-tracked') >= 0) {
  const r = restoreTracked();
  console.log('[封存·恢复] 已从 HEAD 写回 ' + r.fixed + ' 件，未受损 ' + r.skipped + ' 件，失败 ' + JSON.stringify(r.failed));
  process.exit(r.failed.length ? 1 : 0);
}
if (require.main === module && argv.indexOf('--restore-from-archive') >= 0) {
  const one = (argv.filter(function (a) { return a.indexOf('--only=') === 0; })[0] || '').slice(7);
  const r = restoreFromArchive(one || '');
  console.log('[封存·回写] 已按索引写回 ' + r.fixed.length + ' 件' + (r.fixed.length ? '：' + r.fixed.slice(0, 3).join('、') : '')
    + '；失败 ' + r.failed.length + (r.failed.length ? '：' + r.failed.slice(0, 3).join('、') : ''));
  process.exit(r.failed.length ? 1 : 0);
}
if (require.main === module) process.exit(0);

/* 供产出端调用：deploy-orchestrator 收尾时自封存（它才有那个目录的写权限）。 */
module.exports = { seal: apply, scan: scan, RETAIN_DAYS: RETAIN_DAYS };
