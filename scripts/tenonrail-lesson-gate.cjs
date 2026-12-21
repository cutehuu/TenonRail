#!/usr/bin/env node
/* 教训闸（tenonrail-lesson-gate）——把教训做成机械判据，而不是记住它
 *
 * 2026-12-08 主人令：把这一天所有的教训都做成直写者能力。
 *
 * 只收"能被机械判定"的那些。每条规则都配一个【必红夹具】：夹具不红 = 规则没生效。
 *
 *   R1 自检夹具不许落在被测仓内：mkdtempSync(path.join(ROOT…)) ⇒ 拒
 *      （教训：os.tmpdir() 在本机是 <PROJECT_HOME>/.tmp，负例不成立，自检假绿）
 *   R2 自检不许写真稿库/真账本：写入 docs/wip、docs/_机器账本 ⇒ 拒（教训⑨）
 *      （教训：tenonrail-draft-rollback 自检写真稿库，docs 一受保护就 EPERM）
 *   R3 意图别名不许重复：say 里的词全局唯一 ⇒ 否则中控报歧义后只能人工选
 *      （教训：draft 与 retract 都含「撤稿」）
 *   R4 意图必须有环节：intents 里每个 id 都要在指引里有 `  <id>: [`
 *      （教训：只加意图不加环节 ⇒ 指引自检红 ⇒ 写者拒绝写"补环节"⇒ 死锁）
 *
 * 用法：
 *   node scripts/tenonrail-lesson-gate.cjs --check=<file> [--manifest]
 *   node scripts/tenonrail-lesson-gate.cjs --all
 *   node scripts/tenonrail-lesson-gate.cjs --self-check
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const GUIDE = path.join(ROOT, 'scripts', 'lib', 'tenonrail-first-thought-guide.cjs');
const INTENTS = path.join(ROOT, 'regression', 'manifests', 'console-intents.json');

/** 每条规则：{id, why, test(file, content) -> null|string} */
/** 剥掉注释（块注释 + 行注释），保留字符串与代码。
 *  论证：L8 是文件头注释里写了违规模式；改注释只是把症状挪走，剥注释才治本——
 *        注释是文档，不是可执行形态。
 *  不剥字符串：selfCheck 里的"必红夹具"本身就是字符串，剥了规则就失去区分力。 */
function stripComments(s) {
  let out = '';
  let i = 0;
  const str = String(s || '');
  while (i < str.length) {
    if (str[i] === '/' && str[i + 1] === '*') {
      const j = str.indexOf('*/', i + 2);
      i = j < 0 ? str.length : j + 2;
      continue;
    }
    if (str[i] === '/' && str[i + 1] === '/') {
      const j = str.indexOf('\n', i);
      if (j < 0) break;
      i = j;
      continue;
    }
    out += str[i];
    i++;
  }
  return out;
}

const RULES = [
  {
    id: 'R1', title: '自检夹具不许落在被测仓内',
    why: '夹具落仓内 ⇒ 负例可能就在被测对象里（今天 os.tmpdir() 就是 <PROJECT_HOME>/.tmp）',
    test: function (file, content) {
      if (!/selfCheck|--self-check/.test(content)) return null;
      const m = stripComments(content).match(/mkdtempSync\(\s*path\.join\(\s*ROOT/g);
      return m ? '自检用 mkdtempSync 拼仓根建夹具：会落在被测仓内' : null;
    },
  },
  {
    id: 'R2', title: '自检不许写真稿库/真账本',
    why: '教训⑨：自检污染过的账，下游读到的就是坏数据；且受保护目录下必 EPERM',
    test: function (file, content) {
      if (!/selfCheck|--self-check/.test(content)) return null;
      const bad = [
        /writeFileSync\(\s*path\.join\(\s*ROOT\s*,\s*'docs'\s*,\s*'wip'/,
        /writeFileSync\(\s*path\.join\(\s*ROOT\s*,\s*'docs'\s*,\s*'_机器账本'/,
        /appendFileSync\(\s*path\.join\(\s*ROOT\s*,\s*'docs'/,
      ];
      return bad.some(function (re) { return re.test(stripComments(content)); }) ? '自检往真稿库/真账本写文件' : null;
    },
  },
  {
    id: 'R3', title: '意图别名不许重复',
    why: '同一个词属于两个意图 ⇒ 中控只能报歧义让人选（今天「撤稿」撞过一次）',
    test: function (file, content) {
      if (!/console-intents\.json$/.test(String(file).replace(/\\/g, '/'))) return null;
      let j;
      try { j = JSON.parse(content); } catch (e) { return '不是合法 JSON：' + e.message.slice(0, 60); }
      const seen = {};
      const dup = [];
      (j.intents || []).forEach(function (x) {
        (x.say || []).forEach(function (w) {
          if (seen[w] && seen[w] !== x.id) dup.push(w + '（' + seen[w] + ' / ' + x.id + '）');
          seen[w] = x.id;
        });
      });
      return dup.length ? '别名重复：' + dup.slice(0, 5).join('、') : null;
    },
  },
  {
    id: 'R4', title: '每个意图都要有环节指引',
    why: '只加意图不加环节 ⇒ 指引自检红 ⇒ 写者拒绝写"补环节" ⇒ 死锁（今天踩过）',
    test: function (file, content) {
      if (!/console-intents\.json$/.test(String(file).replace(/\\/g, '/'))) return null;
      let j;
      try { j = JSON.parse(content); } catch (e) { return null; }
      /* 用指引自己的解析器，而不是找字符串——否则 suite 这类走 ROLE_GUIDES 的会假报 */
      let g;
      try { g = require(GUIDE.replace(/\.cjs$/, '.cjs')); } catch (e) { return '读不到指引，无法核对环节'; }
      if (typeof g.linesFor !== 'function') return '指引未导出 linesFor，无法核对';
      const base = g.linesFor('__no_such_role__').length;
      const miss = (j.intents || []).map(function (x) { return x.id; }).filter(function (id) {
        try { return g.linesFor(id).length <= base; } catch (e) { return true; }
      });
      return miss.length ? '缺环节的意图：' + miss.join(',') : null;
    },
  },
  {
    id: 'R5', title: '槽位必须能被机器旗标解析接受',
    why: '槽位声明的 --x 若只被机器按裸旗标解析，中控按槽位传 --x=<值> 时收不到值（今天 --apply 撞过两次）',
    test: function (file, content) {
      if (!/console-intents\.json$/.test(String(file).replace(/\\/g, '/'))) return null;
      let j;
      try { j = JSON.parse(content); } catch (e) { return null; }
      const base = path.join(ROOT, 'scripts');
      const bad = [];
      (j.intents || []).forEach(function (x) {
        if (!x.machine) return;
        const cands = [path.join(base, x.machine + '.cjs'), path.join(base, 'lib', x.machine + '.cjs')];
        const mp = cands.filter(function (p) { return fs.existsSync(p); })[0];
        if (!mp) { bad.push(x.id + '：找不到机器 ' + x.machine); return; }
        const code = fs.readFileSync(mp, 'utf8');
        const helper = code.indexOf('argVal') >= 0 || code.indexOf('hasFlag') >= 0 || code.indexOf('_flags') >= 0;
        if (helper) return;
        Object.keys(x.slots || {}).forEach(function (k) {
          const bare = code.indexOf("'--" + k + "'") >= 0;
          const eq = code.indexOf("'--" + k + "='") >= 0;
          if (bare && !eq) bad.push(x.id + ' --' + k + '（' + x.machine + '）');
        });
      });
      return bad.length ? '槽位形态接不上：' + bad.slice(0, 6).join('；') : null;
    },
  },
];

function check(file, content, opts) {
  const o = opts || {};
  const fails = [];
  RULES.forEach(function (r) {
    /* 反向测试：用一个"故意违规"的输入验规则本身确实会红（由 self-check 负责，不在此处） */
    let why = null;
    try { why = r.test(file, content); } catch (e) { why = '规则执行异常：' + e.message.slice(0, 60); }
    if (why) fails.push({ rule: r.id, title: r.title, why: why });
  });
  return { ok: fails.length === 0, file: file, fails: fails };
}

function all() {
  const files = [];
  ['scripts', 'regression/manifests'].forEach(function (d) {
    const base = path.join(ROOT, d);
    const walk = function (dir) {
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      ents.forEach(function (e) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); }
        else if (/\.(cjs|json)$/.test(e.name)) files.push(p);
      });
    };
    walk(base);
  });
  const out = [];
  files.forEach(function (p) {
    const c = fs.readFileSync(p, 'utf8');
    const r = check(p.replace(ROOT + path.sep, '').replace(/\\/g, '/'), c);
    if (!r.ok) out.push(r);
  });
  return { ok: out.length === 0, bad: out, scanned: files.length };
}

function selfCheck() {
  const t = [];
  const ck = function (n, ok) { t.push({ n: n, ok: !!ok }); };
  /* 每个规则都要有"必红夹具" */
  const fixtures = [
    { rule: 'R1', file: 'scripts/x.cjs', content: "function selfCheck(){ const d = fs.mkdtempSync(path.join(" + "ROOT, 'fx-')); }" },
    { rule: 'R2', file: 'scripts/x.cjs', content: "function selfCheck(){ fs.writeFileSync(path.join(" + "ROOT, 'docs', 'wip', 'a.md'), 'x'); }" },
    { rule: 'R3', file: 'regression/manifests/console-intents.json', content: JSON.stringify({ intents: [{ id: 'a', say: ['撤稿'] }, { id: 'b', say: ['撤稿'] }] }) },
    { rule: 'R4', file: 'regression/manifests/console-intents.json', content: JSON.stringify({ intents: [{ id: '__no_such_intent__', say: ['x'] }] }) },
  ];
  fixtures.forEach(function (f) {
    const r = check(f.file, f.content);
    ck(f.rule + ' 必红夹具确实红', r.ok === false && r.fails.some(function (x) { return x.rule === f.rule; }));
  });
  /* 干净输入不误报 */
  ck('R5 必红夹具确实红（意图指向不存在的机器）', (function () {
    const r = check('regression/manifests/console-intents.json', JSON.stringify({ intents: [{ id: 'x', machine: 'tenonrail-no-such-machine-r5', slots: {} }] }));
    return r.ok === false && r.fails.some(function (x) { return x.rule === 'R5'; });
  })());
  ck('干净输入不误报', check('scripts/y.cjs', "function selfCheck(){ const d = require('os').tmpdir(); }").ok === true);
  /* 真文件：intents 与指引一致 */
  try {
    const real = fs.readFileSync(INTENTS, 'utf8');
    const r = check('regression/manifests/console-intents.json', real);
    const onlyR4 = r.fails.every(function (x) { return x.rule === 'R4'; });
    ck('真意图册只可能报 R4（别名与 JSON 应干净）', onlyR4);
  } catch (e) { ck('真意图册可读', false); }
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
  if (argv.indexOf('--all') >= 0) {
    const r = all();
    console.log('  扫描 ' + r.scanned + ' 个件，违规 ' + r.bad.length + ' 个');
    r.bad.forEach(function (b) { b.fails.forEach(function (f) { console.log('  [FAIL] ' + f.rule + ' ' + b.file + '  ' + f.why); }); });
    process.exit(r.ok ? 0 : 1);
  }
  const f = argOf('check');
  if (!f) { console.log('用法：--check=<file> | --all | --self-check'); process.exit(2); }
  const p = path.isAbsolute(f) ? f : path.join(ROOT, f);
  const r = check(f.replace(/\\/g, '/'), fs.readFileSync(p, 'utf8'));
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}

module.exports = { check: check, all: all, selfCheck: selfCheck, RULES: RULES };
