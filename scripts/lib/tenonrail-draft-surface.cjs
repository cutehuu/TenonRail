'use strict';
/**
 * 鲁班锁 · 写稿机器第八零件：命令面核（surface）
 *
 * 规格：docs/鲁班锁-写稿机技术手册-2026-11-16.md §3／§4.4。
 *
 * ★ 它守的只有一句话：**手册命令表里写出来的，必须真能跑；跑不了的，必须明说跑不了。**
 *   不管「真实能力有没有全写出来」——那是完备性偏好，可能有内部命令故意不公开；
 *   只管「写出来的有没有撒谎」——那是诚实问题，是硬红。
 *
 * 为什么要这台零件（2026-11-16p 实证）：手册 §3 命令表当时列了 11 行，
 * 其中 `tenonrail-draft-line.cjs` 与 `tenonrail-triad-line.cjs` **两个文件根本不存在**
 * （真跑即 MODULE_NOT_FOUND），而真能跑的 `--next` 反倒没写进表里。
 * 手册靠人肉维护就会这样漂：既漏又虚。漏了没人受害，虚了有人照着敲、敲不动。
 *
 * ★ 不解析 [FAIL]、不读任何判据的输出反推（规范 §4.2-610）：四个输入全是正向读数——
 *   手册正文、各 CLI 源码字面、UNIMPLEMENTED 声明、文件是否存在。
 *
 * 四档读数（前三档红，pending 只记账）：
 *   missing  已落地段声称的脚本不存在              （写了文件，文件没有）
 *   ghost    已落地段声称的命令不在源码字面里        （写了命令，代码没有）
 *   stale    未落地段标注的命令其实早已落地          （说是欠账，其实还完了——标记过期同样是谎）
 *   pending  未落地段标注的命令确实还没落地          （诚实欠账，不红）
 *
 * ★ 分段协议：代码块里出现含 `unlanded:` 的一行注释，其后各行归「未落地段」，出围栏复位。
 *   之所以要协议而不是猜：猜不出来。同一张表里两条命令一个能跑一个不能跑，
 *   文本上没有别的区别，只能靠写的人显式标。把「标记与事实一致」做成可执行判据，
 *   比要求人「记得标」可靠。
 */

const DOC_LINE = /^\s*node\s+(scripts\/[\w.\-\/]+\.cjs)\b(.*)$/;
const BRANCH_FLAG = /--[a-z][a-z0-9-]*/;
/* 2026-11-27：单双引号等价（JS 源码里 `--dry-run` 用双引号写了多年，旧口径只认单引号 ⇒
   明明 process.argv.includes('--dry-run') 有实证却判 ghost）。两种引号都认，不放宽到裸字面。 */
const LITERAL = /['"]--([a-z][a-z0-9-]*)['"]/g;
const UNIMPL_DECL = /const\s+UNIMPLEMENTED\s*=\s*\[([\s\S]*?)\]/;
const UNLANDED_MARK = 'unlanded:';

/** 从一段源码抽所有 '--x' 字面（顶层命令与子选项一视同仁，宁可多抽）。 */
function cliLiterals(src) {
  const set = new Set();
  String(src == null ? '' : src).replace(LITERAL, function (all, f) { set.add('--' + f); return all; });
  dynamicFlagLiterals(src).forEach(function (f) { set.add(f); });
  return set;
}

/* 动态旗标字面（2026-11-26）：tenonrail-reads-clear.cjs 用 `['fills','lines','stale'].filter(m =>
   argv.indexOf('--' + m))` 拼子命令，源码里没有 '--fills' 单引号字面，旧的字面扫描误判成 ghost。
   只认「字符串数组 + '--' + 变量 + argv.indexOf 匹配」这种确有实现的模式，不放宽成任意字符串。 */
const FLAG_ARRAY = /\[((?:'[\w-]+'\s*,\s*)*'[\w-]+')\](?=[\s\S]{0,400}?['"]--['"]\s*\+)/g;
/* 2026-11-27 第二动态形态：argVal('since') 风格的取值器内部用 `['--' + name]` 拼旗标
   （query-crash-logs.cjs 等）。只认**同时**有 `function argVal(name)` 定义与 `'--' + name`
   拼装实证的源码——与 FLAG_ARRAY 同样苛刻，不放宽成任意字符串字面。 */
const ARGVAL_FN = /function\s+argVal\s*\(\s*(\w+)\s*\)[\s\S]{0,400}?['"]--['"]\s*\+\s*\1/;
function dynamicFlagLiterals(src) {
  const set = new Set();
  const s = String(src == null ? '' : src);
  // 双参取值器要有从 argv 中匹配 --name= 前缀的真实分支，帮助文字和未传 argv 的调用不计。
  const pair=/^function\s+argVal\(argv,\s*name\)\s*\{\s*const\s+(\w+)\s*=\s*['"]--['"]\s*\+\s*name\s*\+\s*['"]=['"];\s*const\s+\w+\s*=\s*\(argv\s*\|\|\s*\[\]\)\.filter\(function\s*\((\w+)\)\s*\{\s*return\s+\2\.indexOf\(\1\)\s*===\s*0/m;
  if (pair.test(s)) {
    for (const match of s.matchAll(/^\s*(?:else\s+)?(?:if\s*\(\s*|(?:const|let|var)\s+\w+\s*=\s*)argVal\(argv,\s*['"]([a-z][a-z0-9-]*)['"]\)/gm))
      set.add('--'+match[1]);
  }
  /* argVal 形态：从所有 argVal('x') 调用点取 x，前提是有 argVal 拼装实证 */
  const av = ARGVAL_FN.exec(s);
  if (av) {
    const re = new RegExp('\\bargVal\\(\\s*[\'"]([a-z][a-z0-9-]*)[\'"]\\s*\\)', 'g');
    let mm;
    while ((mm = re.exec(s))) set.add('--' + mm[1]);
  }
  if (!/['"]--['"]\s*\+\s*\w+/.test(s)) return set;           // 没有 '--'+变量 拼装
  if (!/argv\.indexOf\(\s*['"]--['"]\s*\+/.test(s)) return set; // 没用 argv 匹配 ⇒ 不算命令面
  let m;
  FLAG_ARRAY.lastIndex = 0;
  const ITEM = /'([a-z][a-z0-9-]*)'/g;
  while ((m = FLAG_ARRAY.exec(s))) {
    const items = m[1].match(ITEM) || [];
    items.forEach(function (q) { set.add('--' + q.slice(1, -1)); });
  }
  return set;
}

/** 从源码的 UNIMPLEMENTED 声明抽「明说未实现」的命令字面。 */
function unimplLiterals(src) {
  const set = new Set();
  const m = UNIMPL_DECL.exec(String(src == null ? '' : src));
  if (m) m[1].replace(LITERAL, function (all, f) { set.add('--' + f); return all; });
  return set;
}

/**
 * 解析手册里的命令行。只看 ``` 围栏内的 `node scripts/xxx.cjs ...`。
 * 一行可以有多枝（`--next | --once`）：按 | 切，每枝取第一个 --flag 当顶层命令。
 * 返回 [{ file, cmd, unlanded, line }]，line 是手册内物理行号（1 起）。
 */
function parseDocCommands(docText) {
  const rows = [];
  const lines = String(docText == null ? '' : docText).split('\n');
  let inFence = false;
  let unlanded = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, '');
    if (/^\s*```/.test(line)) { inFence = !inFence; unlanded = false; continue; }
    if (!inFence) continue;
    if (line.indexOf(UNLANDED_MARK) >= 0) { unlanded = true; continue; }
    const m = DOC_LINE.exec(line);
    if (!m) continue;
    const file = m[1];
    const tail = m[2] || '';
    const branches = tail.split('|');
    for (let b = 0; b < branches.length; b++) {
      const fm = BRANCH_FLAG.exec(branches[b]);
      if (!fm) continue;
      rows.push({ file: file, cmd: fm[0], unlanded: unlanded, line: i + 1 });
    }
  }
  return rows;
}

/**
 * 命令面核（纯函数）。
 * inp.docText  手册全文
 * inp.sources  { 'scripts/x.cjs': '源码…' | null }（null／undefined ＝ 该文件不存在）
 */
function surfaceDiff(inp) {
  const docText = (inp && inp.docText) || '';
  const sources = (inp && inp.sources) || {};
  const rows = parseDocCommands(docText);

  const missing = [];
  const ghost = [];
  const stale = [];
  const pending = [];
  const files = [];
  const seenFile = {};

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!seenFile[r.file]) { seenFile[r.file] = true; files.push(r.file); }
    const src = sources[r.file];

    if (r.unlanded) {
      // 标注「未落地」：允许文件不存在、命令不存在。
      // 但若文件在、命令在、且不在 UNIMPLEMENTED 里 ⇒ 早就落地了，标记过期。
      if (src != null) {
        const lit = cliLiterals(src);
        const un = unimplLiterals(src);
        if (lit.has(r.cmd) && !un.has(r.cmd)) {
          stale.push({ file: r.file, cmd: r.cmd, line: r.line, why: '标了未落地，但源码里有这条命令且不在 UNIMPLEMENTED' });
          continue;
        }
      }
      pending.push({ file: r.file, cmd: r.cmd, line: r.line, fileExists: src != null });
      continue;
    }

    // 已落地段：文件必须存在、命令必须在源码里
    if (src == null) {
      missing.push({ file: r.file, cmd: r.cmd, line: r.line });
      continue;
    }
    const lit = cliLiterals(src);
    if (!lit.has(r.cmd)) {
      ghost.push({ file: r.file, cmd: r.cmd, line: r.line, why: '源码里没有这条命令的字面' });
      continue;
    }
    // 文件在、命令也在，但它自己声明未实现 ⇒ 混在「能跑」的表里，同样是谎
    const un = unimplLiterals(src);
    if (un.has(r.cmd)) {
      ghost.push({ file: r.file, cmd: r.cmd, line: r.line, why: '源码把它登记在 UNIMPLEMENTED 里，调用退 2' });
    }
  }

  const reds = missing.length + ghost.length + stale.length;
  return {
    ok: reds === 0,
    exitCode: reds ? 1 : 0,
    verdict: reds ? 'surface-red' : 'surface-green',
    files: files,
    rows: rows.length,
    missing: missing,
    ghost: ghost,
    stale: stale,
    pending: pending,
    counts: {
      rows: rows.length, files: files.length,
      missing: missing.length, ghost: ghost.length,
      stale: stale.length, pending: pending.length,
    },
    gaps: missing.map(function (x) { return 'missing ' + x.file + ':' + x.line + ' ' + x.cmd; })
      .concat(ghost.map(function (x) { return 'ghost ' + x.file + ':' + x.line + ' ' + x.cmd; }))
      .concat(stale.map(function (x) { return 'stale ' + x.file + ':' + x.line + ' ' + x.cmd; })),
  };
}

/** 自检（2026-11-26 动态旗标识别）：正反用例 + 变异自证，防放宽成假绿。 */
function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  const dyn = "const M=['fills','lines','stale']; const modes=M.filter(m=>argv.indexOf('--'+m)>=0);";
  const lit = cliLiterals(dyn);
  ck('动态旗标认得出（字符串数组+argv 匹配）', lit.has('--fills') && lit.has('--lines') && lit.has('--stale'));
  ck('静态字面仍认', cliLiterals("argv.indexOf('--apply')").has('--apply'));
  /* 变异自证 1：只有数组、没有 argv 匹配 ⇒ 不算旗标（不放宽成任意字符串） */
  const noArgv = cliLiterals("const M=['fills','lines','stale']; console.log(M);");
  ck('变异自证：无 argv 匹配的数组不算旗标', !noArgv.has('--fills') && !noArgv.has('--lines'));
  /* 变异自证 2：有 argv 匹配但不是 '--'+变量 拼装 ⇒ 不算 */
  const noConcat = cliLiterals("const M=['fills']; argv.indexOf('--fills');");
  ck('变异自证：静态写法不依赖动态识别', noConcat.has('--fills'));
  const reader="function argVal(argv, name) { const p = '--' + name + '='; const hit=(argv || []).filter(function (a) { return a.indexOf(p) === 0; })[0]; return hit; }\n";
  const use="else if (argVal(argv, 'verify-report')) work();\nconst fp=argVal(argv, 'settle');";
  const opts=cliLiterals(reader+use);
  ck('双参读取器须有前缀匹配及可执行调用',opts.has('--verify-report') && opts.has('--settle')
    && !cliLiterals(use).size && !cliLiterals(reader.replace('indexOf(p)','indexOf(other)')+use).size
    && !cliLiterals(reader+"// argVal(argv, 'manual')\nconst k = argVal(test, 'fake');").size);
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

module.exports = {
  parseDocCommands: parseDocCommands,
  cliLiterals: cliLiterals,
  unimplLiterals: unimplLiterals,
  surfaceDiff: surfaceDiff,
  selfCheck: selfCheck,
  UNLANDED_MARK: UNLANDED_MARK,
};

if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[draft-surface] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  console.error('用法：node scripts/lib/tenonrail-draft-surface.cjs --self-check');
  process.exit(2);
}
