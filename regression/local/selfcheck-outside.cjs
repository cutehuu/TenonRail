'use strict';
/* @forge-generated level=2 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 册外自检件基线（2026-12-09 收尾，目标③「把册外可测件纳入基线」）
 *
 * 病：`arch-parts.json` 只登记「机器/零件」，另有一批能自己跑 `--self-check` 的脚本在册外。
 *     基线从不统计它们 —— 2026-12-08 之前，其中 3 件已经是红的也没人发现（覆盖报告第三版 §五），
 *     因为「册内 176 绿」从来没有把它们算进去。
 *
 * 本件把这一组当场跑绿钉进基线：
 *   ① arch-parts 可解析且登记了脚本（否则减法无意义）；
 *   ② 能扫到「自己处理 --self-check」的件；
 *   ③ 册外件非空（空集＝本件与册内重复，判据失效）；
 *   ④ 每一件册外自检件 exit=0 且没有 [FAIL]。
 *
 * 口径：只认「自己处理」——indexOf / === / includes 三种形态；只把参数透传给子进程的件不算
 *       （那是旧口径虚高 43 件的来源）。
 * 不写死任何数量（加一件自检件不该让本件红）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

const TIMEOUT_MS = 15000;
const SELF_CHECK = /indexOf\('--self-check'\)|=== '--self-check'|includes\('--self-check'\)/;

function registeredScripts(ROOT) {
  const set = new Set();
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8'));
    for (const p of (j.parts || [])) {
      const m = /scripts\/[^\s]+\.cjs/.exec(String(p.entry || ''));
      if (m) set.add(m[0]);
    }
  } catch (e) { /* 由 ① 断言报红 */ }
  return set;
}

function selfCheckScripts(ROOT) {
  const out = [];
  (function walk(dir) {
    for (const n of fs.readdirSync(dir)) {
      const p = path.join(dir, n);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (/\.cjs$/.test(n)) {
        let src = '';
        try { src = fs.readFileSync(p, 'utf8'); } catch (e) { continue; }
        if (SELF_CHECK.test(src)) out.push(path.relative(ROOT, p).replace(/\\/g, '/'));
      }
    }
  })(path.join(ROOT, 'scripts'));
  return out.sort();
}

// 仅保留失败断言，避免相同文件和失败数掩盖不同故障。原始输出不入账。
function describeFailure(rel, result, output) {
  const { redact } = require('../../scripts/lib/tenonrail-redact.cjs');
  const errors = output.split(/\r?\n/).filter(line => /^\s*\[FAIL\]/.test(line))
    .map(line => line.replace(/^\s*\[FAIL\]\s*/, '').trim()).sort();
  const count = (output.match(/\[FAIL\]/g) || []).length;
  const label = rel + '（exit=' + result.status + (result.signal ? ' / ' + result.signal : '') + '，' + count + ' 红）';
  if (!errors.length) return label;
  const id = require('crypto').createHash('sha256').update(JSON.stringify(errors)).digest('hex').slice(0, 20);
  // 输出标签无法新增责任路径或伪造另一条 [FAIL] 记录。
  const detail = redact(errors[0]).replace(/[\x00-\x1f\x7f\u2028\u2029]/g,' ')
    .replace(/（exit=|\[FAIL\]/g, '…').slice(0, 82);
  return label + ' #' + id + ' ' + detail;
}

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  const reg = registeredScripts(ROOT);
  pass('① arch-parts 可解析且登记了脚本', reg.size > 0, '登记脚本 ' + reg.size + ' 件');

  const self = selfCheckScripts(ROOT);
  pass('② 扫到自己处理 --self-check 的件', self.length > 0, '共 ' + self.length + ' 件');

  const outside = self.filter(function (f) { return !reg.has(f); });
  pass('③ 册外件非空（空集＝本件与册内重复）', outside.length > 0, '册外 ' + outside.length + ' 件');

  const red = [];
  for (const rel of outside) {
    const invoke = timeout => {
      const result = cp.spawnSync(process.execPath, [rel, '--self-check'], {
        cwd: ROOT, encoding: 'utf8', timeout, windowsHide: true,
      });
      return { result, output:String(result.stdout || '')+String(result.stderr || '') };
    };
    let {result,output}=invoke(TIMEOUT_MS);
    if (result.status!==0 && !/\[FAIL\]/.test(output) &&
        (result.error?.code==='ETIMEDOUT' || result.signal || (result.status >>> 0) >= 0xc0000000)) {
      const first=result.error?.code || result.signal || result.status;
      ({result,output}=invoke(TIMEOUT_MS*2));
      lines.push('[自检复跑] '+rel+' 初次进程退出 '+first+'，复跑退出 '+result.status);
    }
    if (result.status !== 0 || /\[FAIL\]/.test(output)) {
      red.push(describeFailure(rel, result, output));
    }
  }
  pass('④ 册外 ' + outside.length + ' 件自检全绿', red.length === 0, red.slice(0, 8).join(', '));

  return { name: 'local/selfcheck-outside', ok: ok, lines: lines };
}
module.exports = { name: 'local/selfcheck-outside', run: run, describeFailure };
