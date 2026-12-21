'use strict';
// S6 判据独立反证：每一条都必须能「只让它自己红」。
//
// 规矩（坑 #21/#24 的合订）：
//   ① 判据存在 ≠ 判据能生效；反证要证明该判据本身被触发，而不是被前一条挡住没跑到。
//   ② 「共因」不算遮蔽：改同一个实现，两条判据同时红是数据关系（比如 symbolEdges 被压，
//      B 与 C 必然同时红）。遮蔽指的是「前一条 return／抛错，后一条根本没执行」。
//      本脚本把这两种情况分开标注：期望列写「共因」的，就是承认它们共享同一事实。
//
// 掩码九位：A1 A2 A3 A4 B1 B2 C E1 E2
//
// 用法：
//   node docs/wip/_int/_s6-counterproof.cjs          # 快案例（1–6）
//   node docs/wip/_int/_s6-counterproof.cjs --slow   # 再加 D1/D2（各 267s，串行约 9 分钟）

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const DEP = path.join(ROOT, 'scripts/tenonrail-dep-graph.cjs');
const S6 = path.join(ROOT, 'regression/local/s6-impact.cjs');

const SLOW = process.argv.indexOf('--slow') >= 0;

function read(p) { return fs.readFileSync(p, 'utf8'); }
function restore(p, s) { fs.writeFileSync(p, s); }

function runSuite(extra) {
  const r = cp.spawnSync(process.execPath, [S6].concat(extra || []), {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const mask = { A1: 0, A2: 0, A3: 0, A4: 0, B1: 0, B2: 0, C: 0, E1: 0, E2: 0, D1: 0, D2: 0, N1: 0, N2: 0 };
  out.split('\n').forEach(function (l) {
    // 编号可为空：S6-C 是单条判据没有尾号（S6-A1/B1/E1 有），正则必须容忍无尾号
    const m = l.match(/^\[(OK|FAIL|SKIP)\] S6-([A-E]\d?)/);
    if (m) { if (m[1] === 'FAIL') mask[m[2]] = 1; return; }
    // 两条静态禁形不是 S6-x 编号，按判据名里的关键词认
    if (l.indexOf('L2 禁回退：dep-graph') >= 0) mask.N1 = l.indexOf('[FAIL]') === 0 ? 1 : 0;
    if (l.indexOf('L2 禁回退：impact') >= 0) mask.N2 = l.indexOf('[FAIL]') === 0 ? 1 : 0;
  });
  return { mask: mask, out: out };
}

function show(mask) {
  return ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'C', 'E1', 'E2', 'N1', 'N2'].map(function (k) {
    return k + (mask[k] ? '✗' : '·');
  }).join(' ');
}

// 基线：全绿
const base = runSuite();
console.log('基线                 ' + show(base.mask) + '   ' + (Object.keys(base.mask).every(function (k) { return !base.mask[k]; }) ? '[全绿]' : '[基线就红]'));

function caseRun(title, file, patch, unpatch, expectRed, extra) {
  const orig = read(file);
  try {
    const patched = patch(orig);
    if (patched === orig) { console.log('[SKIP] ' + title + '  补丁没命中（正则过时了，不是判据坏了）'); return; }
    restore(file, patched);
    const r = runSuite(extra);
    const got = Object.keys(r.mask).filter(function (k) { return r.mask[k]; }).sort();
    const want = expectRed.slice().sort();
    const hit = JSON.stringify(got) === JSON.stringify(want);
    console.log((hit ? '[OK]  ' : '[MISS]') + ' ' + title);
    console.log('        ' + show(r.mask) + '   期望红 {' + want.join(',') + '} 实际红 {' + (got.join(',') || '无') + '}');
  } finally {
    restore(file, orig);
  }
}

// ——— 1 A1 在册文件 exit 0：只让 A1 的样本失败（该样本与 C 的池不相交，故不牵连 C）———
caseRun(
  '1 A1：只让 A1 的样本（avatar-helper.js）exit 1，其余文件正常',
  DEP,
  function (s) {
    return s.replace(
      "const rows = edgeList.filter(function (e) { return e.w === target; });",
      "const rows = edgeList.filter(function (e) { return e.w === target; });\n        if (target.indexOf('avatar-helper.js') >= 0) { process.exitCode = 1; return; }"
    );
  },
  null, ['A1']
);

// ——— 2 命令退出码坏掉：A2 单独红（A3 的提示文字还在，不受影响）———
caseRun(
  '2 A2：把 exit 2 改成 0（不在图里也装成功）',
  DEP,
  function (s) { return s.replace('process.exitCode = 2;', 'process.exitCode = 0;'); },
  null, ['A2']
);

// ——— 3 提示文字被改：A3 单独红（退出码仍 2）———
caseRun(
  '3 A3：提示里「正斜杠」改成「斜线」（退出码仍 2，但不再教人写对路径）',
  DEP,
  function (s) { return s.replace('路径须相对仓库根、正斜杠', '路径须相对仓库根、斜线'); },
  null, ['A3']
);

// ——— 4 多符号被压成单条：B1/B2、C、N2 共因，A/E 不受影响 ———
// 这是坑 #20 的形态复刻：symbolEdges 用 rows.length 改成 readers.length。
// B1 与 B2 是同一变形的两个检查点（同生同死，不存在「只红 B2」的变形），
// 与「僵尸闸＝V3 的计数」同类：不是遗漏，是结构上分不开。
// N2（静态禁形）也红是**对的**：同一处改动被行为断言和静态禁形同时抓到，
// 说明两条都在工作——禁形的好处是它在跑测试之前就能拦，不用等到样本撞上。
caseRun(
  '4 B1/B2/N2：把 symbolEdges 改回 readers.length（多符号压成单条，坑 #20 形态）',
  DEP,
  function (s) {
    return s.replace(
      "symbolEdges: rows.length,",
      "symbolEdges: readers.length,"
    );
  },
  null, ['B1', 'B2', 'C', 'N2']
);

// ——— 5 抽样退化：C 单独红，B 不受影响 ———
// 故障形态是「有人嫌慢偷偷缩小抽样」：分层挑法被改成只手挑前 3 个。
// 判别点不是 SAMPLE_N 的大小（池子够大时调到 11 也能凑满 11 个，那是合法配置），
// 而是「实得样本数是否等于判据名承诺的 10」。
caseRun(
  '5 C：分层挑法退化成只手挑前 3 个（实得 3 个，达不到判据名承诺的 10）',
  S6,
  function (s) {
    return s.replace(
      /  push\(byRows\.slice\(0, 3\)\);\n  push\(byMultiReaders\.slice\(0, 2\)\);\n  push\(byCross\.slice\(0, 2\)\);\n  push\(byFew\.slice\(0, 2\)\);\n  push\(zeroWriters\.slice\(0, 1\)\);\n  while \(picks\.length < SAMPLE_N && byFew\.length > picks\.length\) push\(\[byFew\[picks\.length\]\]\);/,
      '  push(byRows.slice(0, 3));'
    );
  },
  null, ['C']
);

// ——— 6 [door] 判定扩成通配：E1 单独红，A/B/C 不受影响 ———
caseRun(
  '6 E1：dep-graph 里 /Door$/ 扩成 /Door|Helper/（[door] 行出现非 Door 结尾的符号）',
  DEP,
  function (s) { return s.replace('(/Door$/.test(s)', '(/Door|Helper/.test(s)'); },
  null, ['E1']
);

// ——— 7 零出边假装成功：A4 单独红 ———
caseRun(
  '7 A4：删掉「无读者」提示（零出边输出空计数，不说明改它不牵别人）',
  DEP,
  function (s) { return s.replace("'  (无读者：改这个文件不牵其它文件)'", "''"); },
  null, ['A4']
);

// ——— 8 把近似标注说成调用链：E2 单独红 ———
caseRun(
  '8 E2：impact 输出里加「调用链」字样（把 Sdy*Door 命名近似说成调用分析）',
  DEP,
  function (s) { return s.replace("console.log('[impact] ' + target + '  domain='", "console.log('[impact] 调用链 ' + target + '  domain='"); },
  null, ['E2']
);

// ——— 9 静态禁形：写进死代码分支，行为断言全绿而禁形红 ———
// 这一例专门证明「禁形能抓行为断言抓不到的形态」：把旧写法塞进一个永不执行的分支，
// B/C 跑出来一个数都不差（因为没走到），只有静态禁形看得见它。
caseRun(
  '9 N1：把 edgeSym 对象键聚合写进 if (false) 死分支（行为全绿，禁形必须红）',
  DEP,
  function (s) {
    return s.replace(
      'function main() {',
      'function main() {\n    if (false) { edgeSym[target] = 1; }'
    );
  },
  null, ['N1']
);

// ——— 10 静态禁形之二：同理塞 readers.length ———
caseRun(
  '10 N2：把 symbolEdges: readers.length 写进 if (false) 死分支（行为全绿，禁形必须红）',
  DEP,
  function (s) {
    return s.replace(
      'function main() {',
      'function main() {\n    if (false) { var _x = { symbolEdges: readers.length }; }'
    );
  },
  null, ['N2']
);

// ——— D：慢案例，只在 --slow 下跑 ———
if (SLOW) {
  // 7 塌陷下限：D2 单独红（守恒仍自洽，但图本身小到不可信）
  caseRun(
    '7 D2：MIN_EDGES 改 99999（守恒自洽但图塌陷，说明下限不是摆设）',
    S6,
    function (s) { return s.replace('const MIN_EDGES = 1200;', 'const MIN_EDGES = 99999;'); },
    null, ['D2'], ['--full']
  );
  // 8 单文件少算一条：D1 单独红（精确注入，只影响一个文件，抽样碰不到的形态）
  caseRun(
    '8 D1：某一个文件的 symbolEdges 少算 1（Σ 对不上 edges-full，但样本里可能都绿）',
    DEP,
    function (s) {
      return s.replace(
        "symbolEdges: rows.length,",
        "symbolEdges: rows.length - (target.indexOf('avatar-helper.js') >= 0 ? 1 : 0),"
      );
    },
    null, ['D1'], ['--full']
  );
} else {
  console.log('\n[慢] D1/D2 未跑（各需 267s）：node docs/wip/_int/_s6-counterproof.cjs --slow');
}
