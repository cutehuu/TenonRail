'use strict';

/* scripts/tenonrail-suite-stats.cjs
 *
 * 套件真读数统计器。存在的理由只有一条：
 * **「直接 node 跑套件 + grep 计数」会把纯模块形态套件读成恒假绿。**
 *
 * regression/local/ 下过半套件是 `module.exports = { name, run }` 形态，没写
 * `require.main === module` 守卫。对它们执行 `node regression/local/x.cjs`：
 * stdout 为空、exit 0 ⇒ `grep -c '[FAIL]'` 得 0 ⇒ 被读成「零红」。
 * 2026-11-17 实测：307 把纯模块套件里实际有 40 把红、7 把抛异常，全被这种统计法掩盖。
 * 详见 docs/历史方案/02-在途-鲁班锁-回归统计法漏洞与假绿面清册-2026-11-17.md
 *
 * 本脚本一律调 run() 取 { ok, lines }，读 ok 字段，不数 stdout 行。
 * 没有 run 导出的件分两类：有导出但没 run ⇒ 数据件（夹具，不跑）；
 * 一点导出都没有 ⇒ 可能是 CLI 形态（顶层直接 run()），spawn 一次读退出码。
 *
 * 用法：
 *   node scripts/tenonrail-suite-stats.cjs                       # 全量
 *   node scripts/tenonrail-suite-stats.cjs --slice=0-35          # 按下标切片（避开会 spawn WMIC 的批次）
 *   node scripts/tenonrail-suite-stats.cjs --only=perf-budget    # 名字包含匹配，可逗号分隔
 *   node scripts/tenonrail-suite-stats.cjs --json                # 机器可读
 *   node scripts/tenonrail-suite-stats.cjs --list                # 只列文件，不执行
 *   node scripts/tenonrail-suite-stats.cjs --no-cli              # 不尝试 CLI 形态（无导出件一律报异常）
 *   node scripts/tenonrail-suite-stats.cjs --cli-timeout=5000    # CLI 形态单把超时，默认 20000ms
 *   node scripts/tenonrail-suite-stats.cjs --run-timeout=60000   # run() 单把超时，默认 30000ms
 *   node scripts/tenonrail-suite-stats.cjs --strict              # 非套件也算失败
 *   node scripts/tenonrail-suite-stats.cjs --gate                # 只看「意外红＋异常」定退出码
 *
 * 输出四元组：绿 N / 红 M（意外 A／计划内 B） / 异常 K / 非套件 L。
 * 默认退出码：有红或异常 ⇒ 1（--strict 下非套件也算）——分类只改呈现，不改红的定义，
 * 不把计划内红说成绿。--gate 是给机器用的增量门：只按意外红与异常定码，让「零意外红」
 * 成为可核的事实；登记表读不到/解析失败时全部红算意外红（fail-safe，不放水）。
 *
 * 注意：部分套件会 spawn 外部进程（WMIC 等）。在受限环境里那会杀掉整个进程，
 * 表现是脚本中途消失而没有汇总行。遇到时用 --slice 切到更小的段，逐段跑。
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'regression', 'local');

// 与 regression/run.cjs:21 同口径：docs 根读不到时回落 docs/历史方案/ 同名。
// 少了这一句，套件里的 read('docs/某方案.md') 会静默得空串 ⇒ knifeOpen 恒 false
// ⇒ 走错分支（假红、假绿，或引用只在该分支定义过的变量而抛错）。
// 2026-11-17 实测：code-quality-arch 的「pinN is not defined」、act-feedback-home 与
// catalog-open-hang 的 ENOENT 三个「异常」全部由此而来——经 run.cjs 跑它们都全绿。
const docsRead = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-docs-read.cjs'));
docsRead.installFsFallback();

function arg(name, dflt) {
  const hit = process.argv.slice(2).find(function (a) { return a.indexOf('--' + name + '=') === 0; });
  return hit ? hit.slice(name.length + 3) : dflt;
}
function flag(name) {
  return process.argv.slice(2).indexOf('--' + name) >= 0;
}
/* 剥掉块注释与行注释，只留代码再判形态。行注释的 `//` 前面若是 `:` 就放过（http:// 这类串）。
   注意这是**保守**剥法：字符串里含 `//` 的极端写法可能多剥一点，但只影响形态探测，
   不会改变套件本身的执行；反过来不剥，注释里一句「无 module.exports」就能让一把 CLI 件
   永久不跑（2026-11-17 实测），代价比这大得多。 */
function stripComments(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\r\n]*/g, '$1');
}

const onlyRaw = arg('only', '');
const only = onlyRaw ? onlyRaw.split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [];
const sliceRaw = arg('slice', '');
/* CLI 形态补跑：没有 module.exports.run 的件，如果它不是数据件（没有任何导出），
   就 spawn 一次读退出码。清册 §8.7 记的欠账就这条——先前这类件一律报「无 run 导出」，
   等于把「跑得动但形态不同」和「根本不该跑」混成一栏。 */
const useCli = !flag('no-cli');
const CLI_TIMEOUT = Number(arg('cli-timeout', '20000')) || 20000;
const RUN_TIMEOUT = Number(arg('run-timeout', '30000')) || 30000;
const strict = flag('strict');

/* 单把超时：套件的 run() 可能被 spawn／网络／死循环挂住，await 会永远不返回、整轮白跑。
   超时不判红（判红等于把「跑不动」说成「代码坏了」），判异常。 */
function withTimeout(p, ms, name) {
  return new Promise(function (resolve) {
    let settled = false;
    const t = setTimeout(function () {
      if (settled) return;
      settled = true;
      resolve({ __timeout: true, ms: ms, name: name });
    }, ms);
    Promise.resolve(p).then(function (r) {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      resolve(r);
    }).catch(function (e) {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      resolve({ __err: e });
    });
  });
}

let files = fs.readdirSync(DIR).filter(function (f) { return /\.cjs$/.test(f); }).sort();
if (only.length) {
  files = files.filter(function (f) {
    const n = f.replace(/\.cjs$/, '');
    return only.some(function (o) { return n === o || n.indexOf(o) >= 0; });
  });
}
if (sliceRaw) {
  const parts = sliceRaw.split('-').map(Number);
  files = files.slice(parts[0] || 0, parts.length > 1 ? parts[1] : files.length);
}

if (flag('list')) {
  files.forEach(function (f) { console.log(f); });
  console.log('--- ' + files.length + ' 把 ---');
  process.exit(0);
}

const asJson = flag('json');

/* —— 红面分类（AGENTS.md §27：退役/预写属技术类，主窗自决，不上送）。
   8 条红逐条取证后结论：5 把 retired 红在过期判据（方案已归档、现网已演进），
   3 把 prewrite 红在「刀未开、目标未达成」——全部红得对，且都已由 local-suite-registry.json
   逐条登记（status/redSince/disposition 齐全，suite-registry-cover 已核）。
   治理目标不是把它们涂绿（禁改断言涂绿），而是让「没有未登记的红」变成可核事实：
   红拆「意外／计划内」两栏，计划内必须凑齐三件证据，否则一律当意外红。 */
const REG_REL = path.join(ROOT, 'regression', 'manifests', 'local-suite-registry.json');
function readRegistry() {
  try {
    const reg = JSON.parse(fs.readFileSync(REG_REL, 'utf8'));
    if (!reg || !Array.isArray(reg.entries)) return { ok: false, why: 'entries 不是数组', planned: {} };
    const planned = {};
    reg.entries.forEach(function (e) {
      if (e.reading !== 'red') return;
      if (e.status !== 'retired' && e.status !== 'prewrite') return;
      const since = String(e.redSince || '');
      const disp = String(e.disposition || '');
      /* 门槛与 suite-registry-cover.cjs:136 逐字同口径（日期形 + 处置 ≥20 字 + 无 NA）。
         两处若各写一把尺，会出现「覆盖闸放行、统计器当意外红」的假红，故以覆盖闸为准。 */
      if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || disp.length < 20 || disp.indexOf('NA(') >= 0) return;
      if (e.file) planned[e.file] = { status: e.status, redSince: since, disposition: disp };
    });
    return { ok: true, planned: planned, snapshotAt: String(reg.snapshotAt || '') };
  } catch (e) {
    return { ok: false, why: String((e && e.message) || e).slice(0, 160), planned: {} };
  }
}
const regInfo = readRegistry();
function classify(file) {
  if (regInfo.ok && regInfo.planned[file]) {
    return { kind: 'planned', status: regInfo.planned[file].status, redSince: regInfo.planned[file].redSince };
  }
  return { kind: 'unexpected', status: '', redSince: '' };
}

(async function main() {
  const red = [];
  const err = [];
  const nonsuite = [];
  const cliNames = [];
  let green = 0;
  let cliGreen = 0;

  for (const f of files) {
    const abs = path.join(DIR, f);
    /* 形态先行：一点导出都没有的件**绝不能 require**——它有可能是顶层直接 run() 的
       CLI 形态，require 就等于把它跑一遍，输出会直接喷到控制台、断言也算两遍。
       所以先静态看导出，没导出的一律走 spawn。

       2026-11-17 实测第二坑：形态探测原先对整个文件文本匹配 `module.exports`，
       而 ota-loaded-evidence 的注释里写着「无 module.exports」——整文件正则当场把它
       从 CLI 件骗成「数据件（有导出、无 run）」，统计器跳过不跑。纯粹的「以为在跑其实
       没跑」。故先剥注释再判，且只认**赋值形**（光提到名字不算导出）。 */
    const src = fs.readFileSync(abs, 'utf8');
    const code = stripComments(src);
    const hasExports = /module\.exports\s*=|\bexports\.[A-Za-z_$][\w$]*\s*=/.test(code);
    let mod;
    if (hasExports) {
      try {
        mod = require(abs);
      } catch (e) {
        err.push([f, 'require 失败：' + String((e && e.message) || e).slice(0, 200)]);
        continue;
      }
    }
    const fn = typeof mod === 'function' ? mod : (mod && typeof mod.run === 'function' ? mod.run : null);
    if (!fn) {
      /* 分流：有导出但没 run ⇒ 数据件（夹具），跑它没有意义；
         一点导出都没有 ⇒ 可能是 CLI 形态，spawn 一次看真话。 */
      if (hasExports) {
        nonsuite.push([f, '数据件（有导出、无 run）']);
        continue;
      }
      if (!useCli) {
        err.push([f, '无 run 导出（--no-cli 未尝试 CLI 形态）']);
        continue;
      }
      const r = cp.spawnSync(process.execPath, [abs], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: CLI_TIMEOUT,
        maxBuffer: 32 * 1024 * 1024,
        /* TENONRAIL_EVOLVE_RERUN：套件里若经 run.cjs 派生，不屏蔽就会被「跑过就跳过」吃掉成假绿 */
        env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }),
      });
      /* 2026-11-26：CLI 支的记账已由底层 suite-runner（真正逐把跑的那层）统一写，
         这里不再重复记——避免同一把套件在账里出现两条（假数据）。 */
      if (r.error && r.error.code === 'ETIMEDOUT') {
        err.push([f, 'CLI 超时 ' + CLI_TIMEOUT + 'ms（顶层执行没自己退出）']);
        continue;
      }
      if (r.error) {
        err.push([f, 'CLI 起不来：' + String(r.error.message || r.error).slice(0, 160)]);
        continue;
      }
      const out = String(r.stdout || '') + String(r.stderr || '');
      const fails = out.split(/\r?\n/).filter(function (l) { return /^\[FAIL\]/.test(l); });
      const hasOk = /\n?\[OK\]/.test(out);
      if (r.status !== 0) {
        red.push([f, fails.length ? fails : ['[FAIL] CLI 退出码 ' + r.status + '（stdout 无 [FAIL] 行）']]);
        cliNames.push(f);
      } else if (hasOk) {
        cliGreen += 1;
        cliNames.push(f);
      } else {
        nonsuite.push([f, 'CLI 起得来但零输出（顶层无断言，视作非套件）']);
      }
      continue;
    }
    const __t0 = Date.now();
    try {
      const r = await withTimeout(fn({ quiet: true }), RUN_TIMEOUT, f);
      /* 2026-11-26 套件运行账：每次跑必记精确耗时（写时就记，不靠事后翻日志）。
         账写失败绝不影响判据本身——它是观测，不是闸。 */
      try {
        const rl = require('./lib/tenonrail-suite-runlog.cjs');
        const result = (r && r.ok === false) ? 'red' : ((r && r.__err) || (r && r.__timeout) ? 'err' : 'ok');
        rl.record(f, Date.now() - __t0, result, { scene: process.env.TENONRAIL_RUN_SCENE || 'stats' });
      } catch (eLog) { /* 记账失败不挡套件判定 */ }
      if (r && r.__timeout) {
        err.push([f, 'run() 超时 ' + r.ms + 'ms（挂住了，不是代码红）']);
      } else if (r && r.__err) {
        err.push([f, 'run 抛错：' + String((r.__err && r.__err.message) || r.__err).slice(0, 200)]);
      } else if (r && r.ok === false) {
        red.push([f, (r.lines || []).filter(function (l) { return /^\[FAIL\]/.test(l); })]);
      } else if (r && r.ok === undefined) {
        err.push([f, 'run() 没返回 ok 字段（读数不可判）']);
      } else {
        green += 1;
      }
    } catch (e) {
      err.push([f, 'run 抛错：' + String((e && e.message) || e).slice(0, 200)]);
    }
  }

  /* —— 回落账（清册 §十一）：`docs/某方案.md` 读不到时被静默替换到 历史方案/ 或 -待核文件/。
     只报本轮全局命中量，**不做逐把归属**：CLI 形态的套件在子进程里跑，它触发的回落记不到
     父进程这本账上，逐把归属会给出「这把 0 处」的假精确——那比不报更坏。
     数值取 fallbackStats()（计数与采样分开），不受 500 条采样上限影响：
     2026-11-17 全量一轮实测 500+ 命中，旧版「记满就不记」只能报「不少于」，那等于没有账。 */
  const fbStat = (typeof docsRead.fallbackStats === 'function')
    ? docsRead.fallbackStats()
    : { total: 0, hist: 0, review: 0, names: [], sampled: 0 };
  const fbNames = fbStat.names.map(function (p) { return path.basename(String(p || '')); })
    .filter(Boolean).sort();
  const fbLine = '回落命中 ' + fbStat.total + ' 处（历史方案 ' + fbStat.hist + '／待核文件 ' + fbStat.review
    + '，涉 ' + fbNames.length + ' 个方案名）';

  const cls = red.map(function (x) { return classify(x[0]); });
  const plannedN = cls.filter(function (c) { return c.kind === 'planned'; }).length;
  const unexpectedN = red.length - plannedN;
  const retiredN = cls.filter(function (c) { return c.status === 'retired'; }).length;
  const prewriteN = cls.filter(function (c) { return c.status === 'prewrite'; }).length;
  const total = green + cliGreen + red.length + err.length + nonsuite.length;
  const summary = '绿 ' + (green + cliGreen) + ' / 红 ' + red.length
    + '（意外 ' + unexpectedN + '／计划内 ' + plannedN + '：退役 ' + retiredN + '＋预写 ' + prewriteN + '）'
    + ' / 异常 ' + err.length + ' / 非套件 ' + nonsuite.length
    + '（共 ' + total + '；其中 CLI 形态 ' + cliNames.length + ' 把）'
    + '；' + fbLine
    + (regInfo.ok ? '' : '；【登记表读不到，红面分类全部按意外红：' + regInfo.why + '】');

  if (asJson) {
    console.log(JSON.stringify({
      total: total, green: green + cliGreen, greenModule: green, greenCli: cliGreen,
      red: red.length, unexpectedRed: unexpectedN, plannedRed: plannedN,
      plannedRetired: retiredN, plannedPrewrite: prewriteN,
      registryReadable: regInfo.ok, registryWhy: regInfo.ok ? '' : regInfo.why,
      error: err.length, nonsuite: nonsuite.length, cliSuites: cliNames,
      reds: red.map(function (x, i) { return {
        suite: x[0], kind: cls[i].kind, status: cls[i].status, redSince: cls[i].redSince, fails: x[1]
      }; }),
      errors: err.map(function (x) { return { suite: x[0], message: x[1] }; }),
      nonsuites: nonsuite.map(function (x) { return { suite: x[0], why: x[1] }; }),
      fallback: { hits: fbStat.total, hist: fbStat.hist, review: fbStat.review, names: fbNames, sampled: fbStat.sampled }
    }, null, 2));
  } else {
    console.log(summary);
    if (flag('fallback')) {
      console.log('\n[回落落点]（' + fbNames.length + ' 个方案名，靠 docs/历史方案/ 或 -待核文件/ 才读到；'
        + 'CLI 形态子进程里的回落不在本账上）');
      fbNames.forEach(function (n) { console.log('  ' + n); });
    }
    red.forEach(function (x, i) {
      const c = cls[i];
      const tag = c.kind === 'planned'
        ? '[计划内·' + c.status + '·自 ' + c.redSince + ']'
        : '[意外红·未登记或登记不齐]';
      console.log('\n[RED] ' + tag + ' ' + x[0]);
      x[1].slice(0, 6).forEach(function (l) { console.log('   ' + l.slice(0, 220)); });
      if (x[1].length > 6) console.log('   …另 ' + (x[1].length - 6) + ' 条');
    });
    if (err.length) {
      console.log('\n[异常]');
      err.forEach(function (x) { console.log('  ' + x[0] + ' :: ' + x[1]); });
    }
    if (nonsuite.length) {
      console.log('\n[非套件 · 不判红]（' + nonsuite.length + ' 把，--strict 下算异常）');
      nonsuite.forEach(function (x) { console.log('  ' + x[0] + ' :: ' + x[1]); });
    }
  }
  /* 默认口径不变（有红即 1），--gate 只按意外红＋异常定码：给流水线一个「零意外红」的
     可核门，同时不把退役/预写那 8 条红说成绿。 */
  const failed = flag('gate')
    ? (unexpectedN || err.length || !regInfo.ok || (strict && nonsuite.length))
    : (red.length || err.length || (strict && nonsuite.length));
  process.exit(failed ? 1 : 0);
})();
