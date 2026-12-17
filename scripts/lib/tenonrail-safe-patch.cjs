#!/usr/bin/env node
/* 安全打补丁（tenonrail-safe-patch）
 *
 * 为什么要有它：2026-12-08 改双仓权限脚本时，我自己踩了三个坑，而且【两个坑语法完全合法】，
 * 靠 node --check / ScriptBlock::Create 一条都抓不到：
 *   ① 锚点用正则、反斜杠写多 ⇒ 关键行没命中，脚本被改成半坏；
 *   ② 整行替换把同一行上的 `$paths+=$rel` 一起删了 ⇒ 语法合法，行为全错（Apply 一项不加）；
 *   ③ `$paths=if(){@('')}else{@()}` 在多根分支产出 $null ⇒ `$null+'a'` 变成字符串拼接，
 *      7 个目录粘成 `scriptsregressionadapters…` ⇒ 路径不存在。
 *
 * 本件把这三点固化成四道机械判据：
 *   A. 锚点必须【字面】匹配（不是正则），且命中数必须精确等于 expect；
 *   B. 锚点必须"足够长以免歧义"（默认 >= 8 字符），且不允许一个锚点是另一个的子串；
 *   C. 打完必须过【语法检查】（.cjs → node --check；.ps1 → ScriptBlock::Create）；
 *   D. 必须带【行为探针】：写完跑一条命令，退出码/输出不符就【回滚】。
 *      —— 这是唯一能抓住上面 ②③ 两道的方式，因为它们的语法是合法的。
 *
 * 用法：
 *   node scripts/lib/tenonrail-safe-patch.cjs --plan=<plan.json> [--apply]
 *   node scripts/lib/tenonrail-safe-patch.cjs --self-check
 *
 * plan.json 形状：
 *   { "file": "C:/…/X.ps1",
 *     "edits": [ { "find": "（字面）", "replace": "（字面）", "expect": 1 } ],
 *     "probe": { "cmd": ["C:/…/pwsh7/pwsh.exe","-NoProfile","-File","C:/…/X.ps1","-Action","Status"],
 *                "okExit": 0, "match": "status\\s*:\\s*applied" } }
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const MIN_ANCHOR = 8;

/** A + B：字面匹配、精确命中、锚点不互含。 */
function applyEdits(source, edits) {
  if (!Array.isArray(edits) || !edits.length) return { ok: false, why: 'edits 为空' };
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i] || {};
    if (typeof e.find !== 'string' || !e.find) return { ok: false, why: 'edits[' + i + '].find 必须是非空字符串' };
    if (typeof e.replace !== 'string') return { ok: false, why: 'edits[' + i + '].replace 必须是字符串' };
    if (e.find.length < MIN_ANCHOR) return { ok: false, why: 'edits[' + i + '].find 太短（<' + MIN_ANCHOR + '），容易误命中：' + e.find };
    if (!Number.isInteger(e.expect) || e.expect < 1) return { ok: false, why: 'edits[' + i + '].expect 必须是 >=1 的整数' };
  }
  for (let i = 0; i < edits.length; i++) {
    for (let j = 0; j < edits.length; j++) {
      if (i === j) continue;
      if (edits[j].find.indexOf(edits[i].find) >= 0) {
        return { ok: false, why: '锚点互含：edits[' + i + '] 是 edits[' + j + '] 的子串（替换顺序会改变结果）' };
      }
    }
  }
  let out = source;
  const hits = [];
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i];
    const parts = out.split(e.find).length - 1;   /* 字面计数，不走正则 */
    if (parts !== e.expect) {
      return { ok: false, code: 'anchor-miss', why: 'edits[' + i + '] 命中 ' + parts + ' 次，要求 ' + e.expect + '：' + e.find.slice(0, 60), hits: hits };
    }
    out = out.split(e.find).join(e.replace);
    hits.push({ i: i, count: parts });
  }
  if (out === source) return { ok: false, code: 'no-change', why: '打完与原文相同' };
  return { ok: true, content: out, hits: hits };
}

/** C：按扩展名做语法检查。 */
function syntaxCheck(file, content) {
  const ext = path.extname(file).toLowerCase();
  const tmp = path.join(os.tmpdir(), 'tenonrail-safe-patch-' + process.pid + '-' + Date.now() + ext);
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    let r;
    if (ext === '.cjs' || ext === '.js' || ext === '.mjs') {
      r = cp.spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8', windowsHide: true });
      return r.status === 0 ? { ok: true } : { ok: false, why: 'node --check 失败：' + String(r.stderr || '').slice(0, 200) };
    }
    if (ext === '.json') {
      /* 2026-12-08：原实现把 .json 当"未知扩展名"跳过——结果一份含裸换行/未转义引号的
         非法 JSON 一路通过预演（实测轮到生成器自己的 JSON.parse 才拦住）。补上。 */
      try { JSON.parse(content); return { ok: true }; } catch (e) { return { ok: false, why: 'JSON 解析失败：' + String(e && e.message).slice(0, 200) }; }
    }
    if (ext === '.ps1') {
      const cmd = "[ScriptBlock]::Create([IO.File]::ReadAllText('" + tmp.replace(/'/g, "''") + "')) | Out-Null; 'ok'";
      r = cp.spawnSync('pwsh', ['-NoProfile', '-Command', cmd], { encoding: 'utf8', windowsHide: true });
      if (r.status !== 0) return { ok: false, why: 'ScriptBlock 解析失败：' + String(r.stderr || r.stdout || '').slice(0, 200) };
      return { ok: true };
    }
    return { ok: true, why: '未知扩展名，跳过语法检查' };
  } finally {
    try { fs.unlinkSync(tmp); } catch (e) { /* 尽力 */ }
  }
}

/** D：行为探针。这是抓"语法合法但行为错"的唯一手段。 */
function probeRun(probe) {
  if (!probe) return { ok: false, why: '缺少 probe：语法检查抓不到"合法但行为错"，必须给行为探针' };
  if (!Array.isArray(probe.cmd) || !probe.cmd.length) return { ok: false, why: 'probe.cmd 必须是非空数组' };
  const r = cp.spawnSync(probe.cmd[0], probe.cmd.slice(1), {
    encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
    cwd: probe.cwd || undefined,
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const wantExit = Number.isInteger(probe.okExit) ? probe.okExit : 0;
  if (r.status !== wantExit) return { ok: false, why: '探针退出码 ' + r.status + '，要求 ' + wantExit + '；输出：' + out.slice(0, 300) };
  if (probe.match) {
    let re;
    try { re = new RegExp(probe.match); } catch (e) { return { ok: false, why: 'probe.match 不是合法正则：' + e.message }; }
    if (!re.test(out)) return { ok: false, why: '探针输出未匹配 /' + probe.match + '/；输出：' + out.slice(0, 300) };
  }
  return { ok: true, out: out.slice(0, 400) };
}

/** 主流程：读 → 打 → 语法 → 备份 → 写 → 探针 → 失败回滚。 */
function applyPlan(plan, opts) {
  const o = opts || {};
  if (!plan || typeof plan !== 'object') return { ok: false, why: 'plan 不是对象' };
  const file = plan.file;
  if (!file || !fs.existsSync(file)) return { ok: false, why: '目标文件不存在：' + file };

  const before = fs.readFileSync(file, 'utf8');
  const patched = applyEdits(before, plan.edits);
  if (!patched.ok) return patched;

  const syn = syntaxCheck(file, patched.content);
  if (!syn.ok) return { ok: false, code: 'syntax', why: syn.why };

  /* 探针先按"预演"跑一次：用未写入的当前文件，若已经通过说明探针没有区分力。 */
  const pre = probeRun(plan.probe);
  if (pre.ok) {
    return { ok: false, code: 'probe-weak', why: '探针在【未打补丁】时就已通过，无法证明补丁有效：' + String(pre.out || '').slice(0, 160) };
  }

  if (!o.apply) {
    return { ok: true, dryRun: true, hits: patched.hits, why: '预演通过（锚点精确命中、语法 ok、探针在打之前不通过）' };
  }

  const backup = (o.backupDir || path.dirname(file)) + path.sep + path.basename(file) + '.safepatch-' + Date.now() + '.bak';
  fs.copyFileSync(file, backup);
  try {
    fs.writeFileSync(file, patched.content, 'utf8');
    const post = probeRun(plan.probe);
    if (!post.ok) {
      fs.copyFileSync(backup, file);
      return { ok: false, code: 'probe-fail', why: '探针在打之后仍不通过，已回滚：' + post.why, backup: backup };
    }
    return { ok: true, changed: true, hits: patched.hits, backup: backup, probe: post.out };
  } catch (e) {
    try { fs.copyFileSync(backup, file); } catch (e2) { /* 尽力 */ }
    return { ok: false, code: 'write-fail', why: String(e.message).slice(0, 200) };
  }
}

function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push({ name: n, ok: !!ok });
  const S = 'alpha\nbeta_gamma_delta\nomega\n';

  ck('正例：字面锚点精确命中并替换', (function () {
    const r = applyEdits(S, [{ find: 'beta_gamma_delta', replace: 'BETA', expect: 1 }]);
    return r.ok && r.content === 'alpha\nBETA\nomega\n';
  })());
  ck('反例：命中数不符即拒（锚点未命中）', (function () {
    const r = applyEdits(S, [{ find: 'not_there_at_all', replace: 'x', expect: 1 }]);
    return !r.ok && r.code === 'anchor-miss';
  })());
  ck('反例：命中 2 次但 expect=1 即拒', (function () {
    const r = applyEdits('aa_bb_cc aa_bb_cc', [{ find: 'aa_bb_cc', replace: 'x', expect: 1 }]);
    return !r.ok && /命中 2 次/.test(r.why);
  })());
  ck('反例：锚点太短即拒', (function () {
    const r = applyEdits(S, [{ find: 'alpha', replace: 'x', expect: 1 }]);
    return !r.ok && /太短/.test(r.why);
  })());
  ck('反例：锚点互含即拒（替换顺序会改变结果）', (function () {
    const r = applyEdits(S, [
      { find: 'beta_gamma', replace: 'x', expect: 1 },
      { find: 'beta_gamma_delta', replace: 'y', expect: 1 },
    ]);
    return !r.ok && /互含/.test(r.why);
  })());
  ck('反例：打完与原文相同即拒', (function () {
    const r = applyEdits(S, [{ find: 'beta_gamma_delta', replace: 'beta_gamma_delta', expect: 1 }]);
    return !r.ok && r.code === 'no-change';
  })());

  /* 语法检查 */
  ck('语法检查：坏 .cjs 被判红', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-sp-'));
    try {
      const f = path.join(dir, 'bad.cjs');
      return syntaxCheck(f, 'function f( { ').ok === false;
    } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  })());
  ck('语法检查：坏 .json 被判红（不能当未知扩展名跳过）', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-sp-'));
    try { return syntaxCheck(path.join(dir, 'bad.json'), '{"a": }').ok === false; }
    finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  })());
  ck('语法检查：好 .json 放过', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-sp-'));
    try { return syntaxCheck(path.join(dir, 'good.json'), '{"a":1}').ok === true; }
    finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  })());
  ck('语法检查：好 .cjs 放过', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-sp-'));
    try {
      const f = path.join(dir, 'good.cjs');
      return syntaxCheck(f, 'module.exports = 1;\n').ok === true;
    } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  })());

  /* 探针 */
  ck('探针：缺 probe 即拒（语法合法但行为错必须靠探针）', probeRun(null).ok === false && /必须给行为探针/.test(probeRun(null).why));
  ck('探针：退出码不符即拒', (function () {
    const r = probeRun({ cmd: [process.execPath, '-e', 'process.exit(3)'], okExit: 0 });
    return r.ok === false && /退出码 3/.test(r.why);
  })());
  ck('探针：输出不匹配即拒', (function () {
    const r = probeRun({ cmd: [process.execPath, '-e', 'console.log("hello")'], okExit: 0, match: 'world' });
    return r.ok === false && /未匹配/.test(r.why);
  })());
  ck('探针：正例通过', (function () {
    const r = probeRun({ cmd: [process.execPath, '-e', 'console.log("status: applied")'], okExit: 0, match: 'status:\\s*applied' });
    return r.ok === true;
  })());

  /* 端到端：探针"打之前就通过"会被判无效（防止假探针） */
  ck('端到端：探针在未打补丁时就通过 ⇒ 判为无效探针', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-sp-'));
    try {
      const f = path.join(dir, 'x.json');
      fs.writeFileSync(f, '{"v":"old"}', 'utf8');
      const r = applyPlan({
        file: f,
        edits: [{ find: '{"v":"old"}', replace: '{"v":"new"}', expect: 1 }],
        probe: { cmd: [process.execPath, '-e', 'console.log("always")'], okExit: 0 },
      });
      return r.ok === false && r.code === 'probe-weak';
    } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  })());

  /* 端到端：真打 + 真探针 + 真回滚 */
  ck('端到端：dryRun 不改文件', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-sp-'));
    try {
      const f = path.join(dir, 'y.txt');
      fs.writeFileSync(f, 'OLDVALUE_XYZ', 'utf8');
      const r = applyPlan({
        file: f,
        edits: [{ find: 'OLDVALUE_XYZ', replace: 'NEWVALUE_XYZ', expect: 1 }],
        probe: { cmd: [process.execPath, '-e', 'const s=require("fs").readFileSync(process.argv[1],"utf8");process.exit(s.indexOf("NEWVALUE")>=0?0:1)', f], okExit: 0 },
      });
      return r.ok === true && r.dryRun === true && fs.readFileSync(f, 'utf8') === 'OLDVALUE_XYZ';
    } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  })());

  return { ok: t.every((x) => x.ok), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach((c) => console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name));
    process.exit(r.ok ? 0 : 1);
  }
  const argVal = function (n) {
    const p = '--' + n + '=';
    for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length);
    return '';
  };
  const planFile = argVal('plan');
  if (!planFile) { console.error('用法：--plan=<plan.json> [--apply] | --self-check'); process.exit(2); }
  let plan;
  try { plan = JSON.parse(fs.readFileSync(planFile, 'utf8')); } catch (e) { console.error('plan 读不了：' + e.message); process.exit(2); }
  const r = applyPlan(plan, { apply: argv.indexOf('--apply') >= 0, backupDir: argVal('backup-dir') || '' });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}

module.exports = { applyEdits: applyEdits, syntaxCheck: syntaxCheck, probeRun: probeRun, applyPlan: applyPlan, selfCheck: selfCheck, MIN_ANCHOR: MIN_ANCHOR };
