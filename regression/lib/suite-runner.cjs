'use strict';

const DEFAULT_TIMEOUT_MS = 30000;

/* 可选：读文件/require 自录（TENONRAIL_RECORD_READS 时才加载），录不到就退回普通跑 */
let recorder = null;
try {
  recorder = require('../../scripts/lib/tenonrail-read-recorder.cjs');
} catch (eRec) { recorder = null; }

function sanitize(value) {
  const codec=require('../../scripts/lib/tenonrail-redact.cjs');
  return (codec.redactEvidence || codec.redact)(value);
}

function onlyKey(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/^regression\//, '')
    .replace(/^(local|locks|domains|remote)\//, '')
    .replace(/\.cjs$/, '');
}

/* 套件名在盘上有没有这件（只查文件存在，不跑、不读）。
   ★ 归一口径必须与 filterOnly 同一份 `onlyKey`：两处各写一遍的话，派生时判「没有」、
     落刀时 `--only` 又能取到，同一件事两个说法，谁都可能是错的。
   ★ 目录面与 run.cjs 的发现面同：regression/local、locks、domains，以及顶层 regression/*.cjs。 */
const SUITE_DIRS = ['local', 'locks', 'domains'];
function suiteExists(name, root) {
  const k = onlyKey(name);
  if (!k) return false;
  const fs = require('fs');
  const p = require('path');
  const base = root || p.join(__dirname, '..', '..');
  const dirs = SUITE_DIRS.map(function (d) { return p.join(base, 'regression', d); });
  dirs.push(p.join(base, 'regression'));
  return dirs.some(function (d) { return fs.existsSync(p.join(d, k + '.cjs')); });
}

function filterOnly(suites, only) {
  const raw = String(only || '').trim();
  if (!raw) return suites;
  const normalized = value => String(value || '').trim().toLowerCase()
    .replace(/^regression\//, '').replace(/\.cjs$/, '');
  const keys = raw.split(',').map(normalized).filter(Boolean);
  return (suites || []).filter(function (suite) {
    const name = normalized(suite && suite.name);
    const actual = normalized(suite && suite.__file).replace(/^\.\//, '');
    const space = (actual.match(/^local\//) || name.match(/^(?:local|locks|domains|remote)\//) || [])[0] || '';
    const qualified = space + onlyKey(name);
    return keys.some(function (value) {
      if (/^(?:local|locks|domains|remote)\//.test(value)) {
        return value === qualified || value === name || value === actual;
      }
      return onlyKey(value) === onlyKey(name);
    });
  });
}

// 一把套件只归一一次。异常、超时、无凭据是执行结果，不是执行过的断言。
function executionError(status, message, original) {
  const clean = require('../../scripts/lib/tenonrail-redact.cjs').redact(sanitize(message).replace(/^\[FAIL\]\s*/, '').replace(/[\r\n]+/g,' '));
  const failure={ok:false, status, lines:['[FAIL] '+clean], asserts:0, passed:0, failures:['[FAIL] '+clean]};
  // 只供同次子进程取证。原文不进入结果对象的展开、序列化或日志。
  return Object.defineProperty(failure,'exceptionText',{value:String(original || message)});
}

function normalizeResult(raw) {
  if (!raw || typeof raw.ok !== 'boolean' || (raw.lines != null && !Array.isArray(raw.lines))) {
    return executionError('missing', 'suite returned empty or invalid result');
  }
  const lines = (raw.lines || []).map(String);
  // 旧形可只交失败标签。同一失败兼交 lines、fails、detail 时以逐条断言为准。
  const label = s => String(s).replace(/^\[FAIL\]\s*/, '').trim();
  const failures = lines.filter(s=>/^\[FAIL\]/.test(s));
  const seen = new Set(failures.map(label));
  function append(text) {
    if (typeof text!=='string' || !label(text) || seen.has(label(text))) return;
    seen.add(label(text));
    const line='[FAIL] '+label(text);
    lines.push(line);
    failures.push(line);
  }
  if (Array.isArray(raw.fails)) raw.fails.forEach(append);
  if (!raw.ok && !failures.length) append(raw.detail);
  const asserts = lines.filter(function (line) {
    return /^\[(OK|PASS|FAIL)\]/.test(line);
  }).length;
  const passed=asserts-failures.length;
  const missing=!asserts || !raw.ok && !failures.length
    || (typeof raw.fails==='number' && raw.fails>failures.length)
    || (Array.isArray(raw.fails) && raw.fails.some(f=>typeof f!=='string' || !label(f)));
  if (missing) {
    const reason='[FAIL] '+(asserts?'缺失败断言明细':'零断言，缺执行凭据');
    lines.push(reason);
    failures.push(reason);
  }
  const ok=raw.ok && !missing && !failures.length;
  const status=missing?'missing':ok?'passed':'failed';
  const result={ok,status,asserts,passed,lines,failures};
  if (!ok) {
    // detail/异常对象可能比标题更完整。只补充错误原文，绝不增加断言或改写 07 的验收标签。
    const extra=[raw.detail,raw.error?.stack || raw.error?.message || raw.error,raw.stderr];
    const more=[...new Set(extra.filter(v=>typeof v==='string' && v && !lines.some(line=>line.includes(v))))];
    if (more.length) Object.defineProperty(result,'extraDetail',{value:more});
  }
  return result;
}

// 保持历史 name/ok 回执字节不变。新明细与它同号、同名、同序，静默运行只省略成功正文。
function suiteDetails(id, results) {
  const scrub=require('../../scripts/lib/tenonrail-redact.cjs').redact;
  return {id,suites:results.map(({name,ok,status,asserts,passed,failures})=>({
    name,ok,status,asserts,passed,
    failures:failures.map(s=>scrub(sanitize(s).replace(/\s*[\r\n]+\s*/g,' ').trim()))
  }))};
}

function withTimeout(p, ms, name) {
  const limit = ms > 0 ? ms : DEFAULT_TIMEOUT_MS;
  return new Promise(function (resolve) {
    var settled = false;
    const t = setTimeout(function () {
      if (settled) return;
      settled = true;
      resolve(executionError('timeout', 'timeout ' + limit + 'ms: ' + name));
    }, limit);
    Promise.resolve(p).then(function (r) {
      if (settled) return;
      const normalized=normalizeResult(r);
      settled = true;
      clearTimeout(t);
      resolve(normalized);
    }).catch(function (e) {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      resolve(executionError('exception', 'uncaught: '+(e?.message || String(e)),e?.stack));
    });
  });
}

/**
 * @param {Array<{ name: string, run: (ctx: object) => Promise<{ ok: boolean, lines?: string[] }> }>} suites
 * @param {object} ctx
 */
async function runSuites(suites, ctx) {
  ctx = ctx || {};
  const ctxMs = ctx.timeoutMs > 0 ? ctx.timeoutMs : DEFAULT_TIMEOUT_MS;
  let failed = 0;
  const allLines = [];
  const failNames = [];
  const list = suites || [];
  // 独立 fd 仅本轮使用。嵌套调用、子孙输出、套件自己的日志均不作取证来源。
  const id=process.env.TENONRAIL_CLEAN_CHUNK_RECEIPT;
  const capture=id && process.env.TENONRAIL_CLEAN_CAPTURE==='3'
    ? require('../../scripts/lib/tenonrail-suite-evidence.cjs').writer(id) : null;
  delete process.env.TENONRAIL_CLEAN_CAPTURE;

  for (const suite of list) {
    const labelled = !!(suite && suite.name);
    const name = labelled ? suite.name : '(unnamed)';
    /* 套件 timeoutMs 是下限：冷 worktree / 真 spawn 反证不能被全局 30s 默认压死。
       CLI --timeout= 仍可抬高；没有声明的套件继续吃 ctx / 默认。 */
    const suiteMs = labelled && suite.timeoutMs > 0 ? Number(suite.timeoutMs) : 0;
    const timeoutMs = Math.max(ctxMs, suiteMs);
    capture?.begin(name,timeoutMs);
    console.log('[regression] suite: ' + name);
    let result;
    if (!labelled) {
      result = executionError('missing', '[FAIL] 套件缺 name 出口');
    } else {
      /* 自录：本套件读了哪些文件（fs 读）＋ require 了哪些模块（模块加载不走 fs 入口）。
         只影响记账，不影响结果；录不到就退化成普通跑。 */
      const rec = (recorder && recorder.isActive()) ? recorder : null;
      const cacheBefore = rec ? Object.keys(require.cache) : null;
      if (rec) rec.setSuite(name);
      /* 2026-11-26 主人令"每把单独记、账记了就要用上"：写口挂在真正逐把跑的这一层，
         一次覆盖所有跑法（clean chunk／日常 run／发版），不用每个调用方各接一次。
         记账失败不挡套件结果——它是观测，不是闸。 */
      const runT0 = Date.now();
      try {
        result = await withTimeout(suite.run(ctx), timeoutMs, name);
      } catch (e) {
        result = executionError('exception', 'uncaught: '+(e?.message || String(e)),e?.stack);
      } finally {
        try {
          const rl = require('../../scripts/lib/tenonrail-suite-runlog.cjs');
          rl.record(name.replace(/\.cjs$/, ''), Date.now() - runT0,
            result && result.ok === true ? 'ok' : 'red',
            { scene: ctx.scene || 'regression' });
        } catch (eLog) { /* 记账失败不挡结果 */ }
        if (rec) {
          const added = [];
          try {
            Object.keys(require.cache).forEach(function (k) {
              if (cacheBefore.indexOf(k) < 0) added.push(k);
            });
          } catch (eCache) { /* 记账失败不挡结果 */ }
          rec.add(name, added);
          rec.setSuite('(outside)');
        }
      }
    }
    const {lines,asserts}=result;
    if (capture) capture.end(name,timeoutMs,result,suiteDetails(id,[{name,...result}]).suites[0]);
    /* 2026-11-29 节流（输入端省 token）：绿折叠、红展开。
       TENONRAIL_QUIET=1 时，绿套件不逐条打 842 行 OK（单次 52KB≈2.6万 token），只留 assert 数；
       红套件照样**全量展开**——红线必须看得见，不为省 token 牺牲排障。
       默认不设该变量时行为完全不变（零风险）。 */
    const quiet = process.env.TENONRAIL_QUIET === '1';
    if (!quiet || !result.ok) {
      if (lines.length) console.log('  '+sanitize(lines.join('\n  ')));
    }
    allLines.push({name, ...result});
    console.log('[regression] suite asserts=' + asserts + ': ' + name);
    console.log('');
    if (result.ok) {
      console.log('[regression] suite OK: ' + name);
    } else {
      failed += 1;
      failNames.push(name);
      console.log('[regression] suite FAIL: ' + name);
      // 记齐：不 break，后面套件继续跑，一次改完再发版。
    }
  }

  if (failNames.length) {
    console.log('[regression] FAIL list (' + failNames.length + '): ' + failNames.join(', '));
  }

  return { failed, allLines, failNames: failNames };
}

module.exports = {
  runSuites,
  normalizeResult,
  suiteDetails,
  filterOnly,
  suiteExists,
  onlyKey,
  DEFAULT_TIMEOUT_MS,
};
