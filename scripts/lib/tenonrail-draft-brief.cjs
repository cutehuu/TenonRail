'use strict';
/**
 * 鲁班锁 · B1 语义槽零辅助（`--brief`，2026-11-16）
 *
 * 规格：`docs/鲁班锁-写稿机技术手册-2026-11-16.md` §brief。
 *
 * 只做一件事：把**施工素材**摊到人面前——函数清单＋行号、相关套件断言、
 * `git log -S` 历史、锚点原文。四样都是从盘上读来的**事实**，一件都不是生成：
 *   · 函数清单＝扫产品源码里的 function 定义，带真实行号；
 *   · 套件断言＝从点名套件的 `pass(`／`ck(` 里抄一行名字＋条件原文；
 *   · 历史＝`git log -S<词> -- <文件>` 的提交行；
 *   · 锚点原文＝复用 `tenonrail-draft-anchors.cjs` 的 `auditAnchors()`，读它判 ok 的锚原文。
 *
 * ★ 硬边界：本件**不写正文、不生成语义、不改稿、不判绿**。
 *   它是「零辅助」——只把取数做完，槽里的字仍由人写。谁把它输出拼进稿当正文，
 *   谁就绕开了三审三核；输出里带 `not-artifact` 标记，机器不会把它当稿消费。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const anchors = require('./tenonrail-draft-anchors.cjs');

const ROOT = path.join(__dirname, '..', '..');

/* 2026-11-25b（第四轮自查）：原实现绝对路径直接放行、相对 .. 不校验，
   --file=../../.git/config 可把任意盘上文件抄进施工素材。统一折一张 root 边界：
   越界返回 null（两处调用都先 existsSync，null 自然判 unavailable）。 */
function abs(rel) {
  const r = String(rel || '').replace(/\\/g, '/');
  if (!r || path.isAbsolute(r) || /^[A-Za-z]:/.test(r)) return null;
  const norm = path.posix.normalize(r);
  if (norm === '..' || norm === '.' || norm.indexOf('../') === 0) return null;
  const p = path.resolve(ROOT, norm.split('/').join(path.sep));
  const back = path.relative(ROOT, p);
  if (back === '..' || back.indexOf('..' + path.sep) === 0 || path.isAbsolute(back)) return null;
  return p;
}

/* 扫函数定义：认 function 声明、对象方法、箭头赋值三种，行号取定义那一行。
   只读事实，不解释函数干什么（那是语义，归人）。 */
function functionsIn(rel) {
  if (!rel) return { file: rel || '', available: false, functions: [] };
  const p = abs(rel);
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return { file: rel, available: false, functions: [] };
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  const found = [];
  const re = /^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(|^\s*(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>)/;
  lines.forEach(function (ln, i) {
    const m = ln.match(re);
    const name = m && (m[1] || m[2]);
    if (name) found.push({ name: name, line: i + 1, text: ln.trim().slice(0, 140) });
  });
  return { file: rel, available: true, functions: found };
}

/* 套件断言：找 regression/local|locks|domains 下点名的套件，抄 pass/ck 的断言行。
   只抄「名字＋条件原文」，不判它绿不绿（判绿归 suite-runner）。 */
function suiteAssertions(suite) {
  if (!suite) return { suite: suite || '', available: false, asserts: [] };
  const key = String(suite).replace(/\\/g, '/').replace(/\.cjs$/, '');
  const dirs = ['local', 'locks', 'domains'];
  let file = '';
  for (let i = 0; i < dirs.length; i++) {
    const cand = path.join(ROOT, 'regression', dirs[i], key + '.cjs');
    if (fs.existsSync(cand)) { file = cand; break; }
  }
  if (!file) {
    const flat = path.join(ROOT, 'regression', key + '.cjs');
    if (fs.existsSync(flat)) file = flat;
  }
  if (!file) return { suite: suite, available: false, asserts: [] };
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const asserts = [];
  lines.forEach(function (ln, i) {
    const m = ln.match(/^\s*(?:pass|ck)\(\s*(['"])(.*?)\1\s*,/);
    if (m) asserts.push({ line: i + 1, name: m[2], text: ln.trim().slice(0, 180) });
  });
  return { suite: suite, available: true, file: path.relative(ROOT, file).replace(/\\/g, '/'), asserts: asserts };
}

/* 历史：`git log -S<词> -- <文件>`。词取不到就不跑（不拿空串搜出整仓历史骗人）。 */
function history(term, rel) {
  if (!term || !rel) return { term: term || '', file: rel || '', available: false, commits: [] };
  const args = ['log', '-S' + term, '--oneline', '-n', '12', '--', rel.replace(/\\/g, '/')];
  const r = cp.spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  const commits = String(r.stdout || '').split(/\r?\n/).filter(function (x) { return !!x.trim(); });
  return { term: term, file: rel, available: r.status === 0, commits: commits };
}

/* 锚点原文：只收 auditAnchors 判 ok 的锚，拿它的原文当施工参照。
   复用现成件，不在这里另写一套正则（避免两份口径）。 */
function anchorText(planRel) {
  if (!planRel) return { plan: '', available: false, anchors: [] };
  const p = abs(planRel);
  if (!fs.existsSync(p)) return { plan: planRel, available: false, anchors: [] };
  const a = anchors.auditAnchors(fs.readFileSync(p, 'utf8'));
  const rows = (a.anchors || a.rows || []).filter(function (x) {
    return x && (x.verdict === 'ok' || x.status === 'ok') && x.quote;
  }).map(function (x) {
    return { path: x.path || '', line: x.line || '', quote: x.quote };
  });
  return { plan: planRel, available: true, anchors: rows };
}

/**
 * 组装施工素材包。inp：{ file, suite, term, plan }
 * 返回只含事实字段；`isArtifact: false` 让下游不会把它当稿消费。
 */
function briefOf(inp) {
  inp = inp || {};
  return {
    command: '--brief',
    isArtifact: false,
    note: '施工素材，不是稿：函数清单/套件断言/历史/锚点原文均为盘上事实，语义由人填',
    file: inp.file || '',
    functions: functionsIn(inp.file),
    suite: suiteAssertions(inp.suite),
    history: history(inp.term, inp.file),
    anchors: anchorText(inp.plan),
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const b = briefOf({});
  pass('空输入不崩、不伪装有料', b.isArtifact === false && b.functions.available === false
    && b.suite.available === false && b.history.available === false);
  pass('素材包不写稿件正文（无 content 字段）', !Object.prototype.hasOwnProperty.call(b, 'content')
    && !Object.prototype.hasOwnProperty.call(b, 'body'));
  const f = functionsIn('scripts/lib/tenonrail-draft-brief.cjs');
  pass('函数清单扫到真函数且带行号', f.available
    && f.functions.some(function (x) { return x.name === 'briefOf' && x.line > 0; }));
  const s = suiteAssertions('line-orchestrator');
  pass('套件断言抄到真断言', s.available && s.asserts.length > 0
    && s.asserts.some(function (x) { return /\.test\(/.test(x.text) || /===/.test(x.text); }));
  pass('假套件不伪装有断言', suiteAssertions('no-such-suite-xyz').available === false);
  const h = history('suiteExists', 'regression/lib/suite-runner.cjs');
  pass('git log -S 取到真历史', h.available && h.commits.length > 0);
  pass('空词不跑 git log（不拿空串搜整仓）', history('', 'x.js').commits.length === 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  ROOT: ROOT,
  briefOf: briefOf,
  functionsIn: functionsIn,
  suiteAssertions: suiteAssertions,
  history: history,
  anchorText: anchorText,
  selfCheck: selfCheck,
};
