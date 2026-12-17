'use strict';
/**
 * 判据：心脏锁与现网不漂移（2026-11-24 主人问「四条红没做机器级防红吗」之后补的一条）
 *
 * 今晚四红里有一条是这一类：`tenonrailuserworks-heart` 断言「`…836 仍有现网原文（负锁）`」→
 * `indexOf(旧文案) >= 0`。可我按主人口径把旧文案删了 ⇒ 心脏锁当场红。
 * 也就是说：**生成件（心脏锁）会跟产品漂移**，而漂移只在发版才被发现。
 *
 * 本判据把这类提前：对每个 `regression/local/*-heart.cjs`
 *   ① 取出断言里 `indexOf("字面") >= 0` 的「正向锁」（要求现网必须有）；
 *   ② 从断言名里取出它点名的产品文件（形如 `content/xxx.js:123 …`）；
 *   ③ 字面在该文件里找不到 ⇒ 红（要么产品被改而心脏没重生成，要么心脏写错）。
 * 负向锁（`< 0`）不管——它要求的是「不许再出现」，天然不会因改成红。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(ROOT, 'regression', 'local');
const PROD = /^(content|api|includes|mobile|pay|download)\//;

function hearts() {
  try {
    return fs.readdirSync(DIR).filter(function (f) { return /-heart\.cjs$/.test(f); });
  } catch (e) { return []; }
}

function findAsserts(src) {
  const out = [];
  /* 断言形：pass('<文件>:<行> …（负锁）', sN.indexOf("<字面>") >= 0, lines) */
  /* 2026-12-10（产品根迁移后修）：心锁改为 baseFor(ROOT, 'x') 取读盘根，旧正则只认
     path.join(ROOT, 'x') ⇒ 变量→文件映射丢失，退回按断言名猜文件，报成假漂移。两形都认。 */
  const filesByVariable = new Map();
  for (const mm of src.matchAll(/const (s\d+) = fs\.readFileSync\(path\.join\(ROOT, '([^']+)'\)/g)) filesByVariable.set(mm[1], mm[2]);
  for (const mm of src.matchAll(/const (s\d+) = fs\.readFileSync\((?:path\.join\()?baseFor\(ROOT, '([^']+)'\)/g)) filesByVariable.set(mm[1], mm[2]);
  for (const mm of src.matchAll(/const (s\d+) = fs\.readFileSync\(path\.join\(PROJ, '([^']+)'\)/g)) filesByVariable.set(mm[1],mm[2]);
  // 当前写稿机为原文锁生成 includes，反向锁和运行函数交给各套件自身验证。
  const direct=/pass\(\s*("(?:[^"\\]|\\.)*")\s*,\s*(s\d+)\.includes\(\s*("(?:[^"\\]|\\.)*")\s*\)\s*,\s*lines\)/g;
  for (const hit of src.matchAll(direct)) {
    const name=JSON.parse(hit[1]);
    const file=filesByVariable.get(hit[2]);
    if (file && name.endsWith(' 仍有现网原文（负锁）')) out.push({name,file,lit:hit[3].slice(1,-1)});
  }
  const re = /pass\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*,\s*([A-Za-z_$][\w$]*)\.indexOf\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')\s*\)\s*>=\s*0/g;
  let m;
  while ((m = re.exec(src))) {
    const name = unescape(m[1] ?? m[2] ?? '');
    const lit = (m[4] ?? m[5]) || '';
    const fileHit = /((?:content|api|includes|mobile|pay|download)\/[^\s:']+)/.exec(name);
    const file = filesByVariable.get(m[3]) || (fileHit ? fileHit[1] : '');
    out.push({name,lit,file});
  }
  return out;
}

function unescape(s) {
  return String(s).replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, '\\').replace(/\\n/g, '\n');
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  const list = hearts();
  // 入库机在独立小仓只借用 findAsserts。仅执行套件时才需要接管项目。
  const home = require('../lib/product-root.cjs')(ROOT);
  const drift = [];
  let checked = 0;
  list.forEach(function (f) {
    let src = '';
    try { src = fs.readFileSync(path.join(DIR, f), 'utf8'); } catch (e) { return; }
    findAsserts(src).forEach(function (a) {
      if (!a.file || !a.lit || a.lit.length < 6) return;
      if (!PROD.test(a.file)) return;
      /* 有些锁断言的是「路径本身在文件里出现」（如 listing-free 那份），那不是代码字面漂移。 */
      if (/^(content|api|includes|mobile|pay)\//.test(unescape(a.lit))) return;
      if (unescape(a.lit).indexOf('/') >= 0 && unescape(a.lit).indexOf(' ') < 0) return;
      checked += 1;
      let prod = '';
      try { prod = fs.readFileSync(path.join(home, a.file), 'utf8'); } catch (e) { prod = ''; }
      if (!prod || prod.indexOf(unescape(a.lit)) < 0) {
        drift.push(f + ' → ' + a.file + ' 缺「' + unescape(a.lit).slice(0, 40) + '」');
      }
    });
  });

  const recent=findAsserts("const s0 = fs.readFileSync(path.join(PROJ, 'content/a.css'), 'utf8');\n"
    +'pass("content/b.css:7 仍有现网原文（负锁）", s0.includes("opacity: 1;"), lines);\n'
    +'pass("content/b.css:8 仍有现网原文（负锁）", !s0.includes("gone"), lines);');
  pass('当前生成的 includes 正向锁跟随产品变量，不把反向锁当正向',recent.length===1
    && recent[0].file==='content/a.css' && recent[0].lit==='opacity: 1;');
  const migrated = findAsserts('pass("download/index.html:4 官方下载按钮等待通道提供地址", s0.indexOf("data-tenonrail-apk") >= 0, lines);');
  pass('重新生成的双引号锁仍追踪实际下载页', migrated.length === 1 && migrated[0].file === 'download/index.html');
  const recorded = findAsserts("const s0 = fs.readFileSync(path.join(ROOT, 'includes/probes.json'), 'utf8');\n" +
    'pass("验收表登记 download/index.html", s0.indexOf("download/index.html") >= 0, lines);');
  pass('心脏锁读哪个文件由实际读入变量确定', recorded.length === 1 && recorded[0].file === 'includes/probes.json');
  pass('① 心脏锁能被解析（不是空跑）', checked > 0, '受检正向锁 ' + checked + ' 条 / 心脏 ' + list.length + ' 个');
  pass('② 正向锁点名的字面都还在现网（漂移 ⇒ 红：产品改了心脏没重生成）', drift.length === 0,
    drift.slice(0, 4).join(' | '));

  /* L2 两条真禁形：不许把漂移检查写成恒真，也不许跳过无文件的锁。 */
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  /* 两条 ASCII 真禁形（锚行首，避免自指）。 */
  pass('L2 不许有跳过漂移检查的开关', !/^\s*NO-DRIFT-SKIP/m.test(selfSrc));
  pass('L2 不许把漂移清单硬写空', !/^\s*FORCE-EMPTY-DRIFT/m.test(selfSrc));
  pass('L2 不许把漂移检查写成恒真', selfSrc.indexOf('drift' + 'AlwaysEmpty') < 0);
  pass('L2 不许跳过没点名文件的正向锁计数', checked > 0 && !/if \(!a\.file\) return;[\s\S]{0,40}checked \+= 0/.test(selfSrc));

  return { name: 'local/heart-drift', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/heart-drift', run: suite, findAsserts: findAsserts };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
