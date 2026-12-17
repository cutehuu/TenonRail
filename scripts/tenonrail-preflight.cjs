#!/usr/bin/env node
/* 提交前预检（tenonrail-preflight）——闸要起手就拦，不要等提交后被回退
 *
 * 2026-12-08 主人令：所有闸和判据必须"起手就拦"，不能错误造成后再拦回重写——
 * 那会白花时间与 token，违背鲁班锁的节流增效。
 *
 * 病：今天的闸都在**落盘之后**才响（seal 时跑自检 → 红 → 回退 → 我重写）。
 *     一次拒绝的代价是：写盘 + 回退 + 我重来一轮。
 *     而我现有的 R1-R5 **本来就是静态判据**——却要跑 --all 才用上。
 *
 * 治：一个**不写盘**的预检命令。我在提交前跑它，就能知道会不会被拒：
 *   ① 语法（node --check / JSON.parse）
 *   ② R1-R5（复用教训闸的判据，不另写一套）
 *   ③ 意图↔环节一致（R4 已含）
 *   ④ 目标路径存在（或显式声明 absent）
 *   秒级返回，零副作用。
 *
 * 用法：
 *   node scripts/tenonrail-preflight.cjs --path=<rel> --file=<候选> [--absent]
 *   node scripts/tenonrail-preflight.cjs --self-check
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const W = 'C:/ProgramData/TenonRail-Writer/work-temp';

function syntaxOk(file, content) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.json') {
    try { JSON.parse(content); return { ok: true }; } catch (e) { return { ok: false, why: 'JSON 解析失败：' + String(e.message).slice(0, 120) }; }
  }
  if (ext === '.cjs' || ext === '.js') {
    const tmp = path.join(W, 'preflight-' + process.pid + '-' + Date.now() + '.cjs');
    try {
      fs.writeFileSync(tmp, content, 'utf8');
      const r = cp.spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8', windowsHide: true });
      return r.status === 0 ? { ok: true } : { ok: false, why: 'node --check 失败：' + String(r.stderr || '').split('\n').slice(0, 2).join(' ') };
    } finally { try { fs.unlinkSync(tmp); } catch (e) { /* 尽力 */ } }
  }
  return { ok: true, why: '未知扩展名，跳过语法' };
}

function preflight(o) {
  const rel = String(o.path || '').replace(/\\/g, '/');
  const checks = [];
  const ck = function (n, ok, reading) { checks.push({ n: n, ok: !!ok, reading: String(reading || '').slice(0, 150) }); };

  if (!rel) return { ok: false, checks: [{ n: '缺 --path', ok: false }] };
  const abs = path.join(ROOT, rel);

  /* ④ 目标存在性 */
  ck('目标路径存在（或声明 absent）', o.absent ? !fs.existsSync(abs) : fs.existsSync(abs), 'absent=' + !!o.absent + ' exists=' + fs.existsSync(abs));

  /* ① 语法 */
  let content;
  try { content = fs.readFileSync(o.file, 'utf8'); } catch (e) { return { ok: false, checks: checks.concat([{ n: '读候选失败', ok: false, reading: e.message }]) }; }
  const syn = syntaxOk(abs, content);
  ck('候选语法', syn.ok, syn.why);

  /* ② R1-R5（复用教训闸，不另写一套） */
  try {
    const gate = require(path.join(ROOT, 'scripts', 'tenonrail-lesson-gate.cjs'));
    const r = gate.check(rel, content);
    ck('教训闸 R1-R5', r.ok, r.ok ? '' : r.fails.map(function (f) { return f.rule + ':' + f.why; }).join(' | '));
  } catch (e) { ck('教训闸 R1-R5', false, '闸不可用：' + e.message); }

  const bad = checks.filter(function (c) { return !c.ok; });
  return { ok: bad.length === 0, path: rel, checks: checks };
}

function selfCheck() {
  const t = [];
  const ck = function (n, ok) { t.push({ n: n, ok: !!ok }); };
  const base = path.join(W, 'pf-self-' + Date.now());
  fs.mkdirSync(base, { recursive: true });
  try {
    /* 坏语法必红 */
    const f1 = path.join(base, 'bad.cjs');
    fs.writeFileSync(f1, 'function f( {', 'utf8');
    const r1 = preflight({ path: 'scripts/tenonrail-lock-boot.cjs', file: f1 });
    ck('坏语法被拦', r1.ok === false && r1.checks.some(function (c) { return c.n === '候选语法' && !c.ok; }));

    /* 好语法可通过（用真文件自身当候选） */
    const good = path.join(ROOT, 'scripts', 'tenonrail-lock-boot.cjs');
    const r2 = preflight({ path: 'scripts/tenonrail-lock-boot.cjs', file: good });
    ck('好候选可通过', r2.ok === true && r2.checks.every(function (c) { return c.ok; }));

    /* absent 声明与实际不符必红 */
    const r3 = preflight({ path: 'scripts/tenonrail-lock-boot.cjs', file: good, absent: true });
    ck('absent 声明与实际不符被拦', r3.ok === false);

    /* 坏 JSON 必红 */
    const f4 = path.join(base, 'bad.json');
    fs.writeFileSync(f4, '{"a": }', 'utf8');
    const r4 = preflight({ path: 'regression/manifests/console-intents.json', file: f4 });
    ck('坏 JSON 被拦', r4.ok === false);
  } finally { try { fs.rmSync(base, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const argOf = function (n) { const p = '--' + n + '='; for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length); return ''; };
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n); });
    process.exit(r.ok ? 0 : 1);
  }
  const r = preflight({ path: argOf('path'), file: argOf('file'), absent: argv.indexOf('--absent') >= 0 });
  console.log('  预检 ' + (r.ok ? '通过 ✓（可以提交）' : '不通过 ✗（提交会被拒，先修）'));
  (r.checks || []).forEach(function (c) { console.log('  ' + (c.ok ? '[OK]   ' : '[FAIL] ') + c.n + (c.reading ? '  ' + c.reading : '')); });
  process.exit(r.ok ? 0 : 1);
}

module.exports = { preflight: preflight, selfCheck: selfCheck };
