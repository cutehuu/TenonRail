#!/usr/bin/env node
'use strict';
/**
 * Q2 域内独立判定器（破冰铲 / 验收工具）
 *
 *   node scripts/tenonrail-q2-independence.cjs                  # 静态+图判定（快，约 3s）
 *   node scripts/tenonrail-q2-independence.cjs --with-run       # 再加"--only 单跑"这一关（慢，约 2min）
 *   node scripts/tenonrail-q2-independence.cjs --json           # 机器读
 *   node scripts/tenonrail-q2-independence.cjs --domain=<id>     # 只判一个域
 *
 * ── 判据（两关，都可机器跑）────────────────────────────────────────────
 *
 * 关一「能独立跑」：`run.cjs local --only=<域 id>` 退出 0 且 pass>0。
 *   pass>0 是防"空跑不算绿"——`--only` 匹配不到任何套件时 runner 也给 0 退出，
 *   那会让"没测"冒充"测过了"。
 *
 * 关二「借用是否成立」：套件读的每个**跨域**业务文件 F，必须满足
 *   **F 的读者里存在本域文件**（即本域代码真的依赖 F，套件读它是测依赖边界）；
 *   否则即为"纯粹为了造场景硬读"，要求套件头部有 `test-stand-in:` 声明。
 *
 *   ⚠ 方向别弄反：`--impact=<f>` 列的是 **f 作为 writer 的读者**（谁依赖 f），
 *   不是"f 影响谁"。所以这一关问的是「本域有没有依赖 F」，
 *   而不是「F 的影响面是否只落本域」——后者用这个命令问不出来，
 *   会得到一批无关的读者（2026-11-09 实测踩过）。
 *
 * ── 三档结论 ────────────────────────────────────────────────────
 *   真独立   ：跨域读 0 条；或每条跨域读都"本域依赖它"
 *   半独立   ：有跨域读，且那些跨域读本域并不依赖，但套件头部声明了 test-stand-in:
 *   串种     ：有跨域读、本域不依赖、也没声明
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LIST_CMD = process.argv.join(' ');
const asJson = process.argv.indexOf('--json') >= 0;
const withRun = process.argv.indexOf('--with-run') >= 0;
const onlyDomain = (function () {
  const a = process.argv.filter(function (x) { return x.indexOf('--domain=') === 0; })[0];
  return a ? a.split('=')[1] : null;
})();

const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/domains/path-map.json'), 'utf8'));
const of = {}, pre = {};
(map.domains || []).forEach(function (d) {
  (d.paths || []).forEach(function (p) {
    if (p.slice(-1) === '/') pre[p] = d.id; else of[p] = d.id;
  });
});
const prefixes = Object.keys(pre).sort(function (a, b) { return b.length - a.length || (a < b ? 1 : -1); });
function domainOf(f) {
  if (of[f]) return of[f];
  for (let i = 0; i < prefixes.length; i += 1) if (f.indexOf(prefixes[i]) === 0) return pre[prefixes[i]];
  return null;
}

/* 反索引：writer → Set(readers)，来自 --edges-full（一次构建，避免反复重跑 dep-graph） */
const BUILTIN = new Set((JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/domains/builtin-globals.json'), 'utf8')).globals || [])
  .map(function (g) { return g && g.symbol; }).filter(Boolean));
const edgesOut = cp.execFileSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-dep-graph.cjs'), '--edges-full'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
const readersOf = new Map();
edgesOut.split('\n').forEach(function (l) {
  const c = l.trim().split('\t');
  if (c.length < 3 || BUILTIN.has(c[2])) return;
  if (!readersOf.has(c[0])) readersOf.set(c[0], new Set());
  readersOf.get(c[0]).add(c[1]);
});

/* 公共设施：只收「测试设施」与「文档」，业务文件一条不加。
   2026-11-09 修正：原白名单只写了 `scripts/lib/` 与 `regression/{lib,manifests,emu,data,domains}/`，
   漏了 `regression/run.cjs`（测试运行器本身）与 `scripts/*.cjs`（工具脚本）
   ⇒ lyric-next-warm 因唯一一条 `read(regression/run.cjs)` 被判串种，是**判定器误报**。 */
const COMMON = /^(regression\/(?:run\.cjs|(?:lib|manifests|emu|data|domains)\/)|scripts\/|docs\/|\.cursor\/|node_modules\/)/;

/* 跨域改锁档 —— **人工标注位**（2026-11-10 主人裁决，总账 §13.14.1）。
   这 3 个域的裸读**全部承重**：把任一条 `read(跨域文件)` 换成空串，套件当场红
   （实测 8/8，`_q2-naked-classify` 旧判据「静态件占比 ≥50%」已证伪）。
   它们锁的是「一次改动横跨多文件」的历史形状，与「单域纯血」不是同一维度，
   故不进纯度分母，但**仍进「能独立测」与全量 clean**。

   ★ 口径：机械规则只出**候选**（mech），这里的人工标注才是**结论**。
     两者不一致时，输出会把两个都打出来，禁止只报机械档——机械规则分不出
     「链路」与「改锁」（`bind-catalog-index` 就是被 ≥60% 集中度机械收进组合档的）。
   新增一条必须带 why（为什么不是链路）＋ proof（承重实测出处），否则不算标注。 */
const LOCK_REWRITE = {
  'play-first-global': {
    why: '改播放首帧横跨 player-native/moments 多件，裸读全承重，不是「A→B」单链路',
    proof: '_q2-naked-classify 8/8 承重：业务读 2 ＋ 清单读 1，换空串即红'
  },
  'bind-catalog-index': {
    why: '字声绑定改动横跨 site-speed-supplement/includes，机械档因 3 条裸读 100% 同域误收进组合测试',
    proof: '_q2-naked-classify 8/8 承重：业务读 1 ＋ 清单读 2，换空串即红'
  },
  'lane-play-direct': {
    why: '直连播放车道改动横跨 player-web/messages，裸读全承重',
    proof: '_q2-naked-classify 8/8 承重：业务读 1 ＋ 清单读 1，换空串即红'
  }
};

/* 判「F 属本域」：查本域 paths（精确命中 + 前缀目录），**不用全局 domainOf**。
   全仓 115 个文件被多域同时声明，domainOf 是后赋值覆盖 —— 用它会把
   「本域自己声明的文件」误判成跨域（2026-11-09 实测：tenonrailLoadCut.js 被 6 个域声明）。 */
function isMinePaths(id, f) {
  const d = (map.domains || []).filter(function (x) { return x.id === id; })[0];
  const ps = (d && d.paths) || [];
  if (ps.indexOf(f) >= 0) return true;
  return ps.some(function (p) { return p.slice(-1) === '/' && f.indexOf(p) === 0; });
}
const PATH_IN_SRC = /'((?:content|scripts|regression|includes|assets|api)\/[A-Za-z0-9._\-\/]+\.(?:c?js|mjs|php|json|md|html|css))'/g;

function judgeOne(id) {
  const rel = 'regression/local/' + id + '.cjs';
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');

  /* 收集本套件读到的业务文件 */
  const reads = new Set();
  let m;
  PATH_IN_SRC.lastIndex = 0;
  while ((m = PATH_IN_SRC.exec(src)) !== null) {
    const f = m[1];
    const d = domainOf(f);
    if (isMinePaths(id, f) || COMMON.test(f) || d === null) continue;   // 本域（按本域 paths 判）／公共／未落域都不算跨域
    reads.add(f);
  }

  /* 每条跨域读：本域是否真的依赖它（它的读者里有没有本域文件） */
  const justified = [];
  const bare = [];
  reads.forEach(function (f) {
    const rd = readersOf.get(f) || new Set();
    const mineReaders = Array.from(rd).filter(function (r) { return isMinePaths(id, r); });
    if (mineReaders.length) justified.push({ file: f, by: mineReaders.slice(0, 2) });
    else bare.push(f);
  });

  const head = src.split('\n').slice(0, 60).join('\n');
  const declared = /test-stand-in:/i.test(head);

  /* 组合测试判定（2026-11-10 主人裁决，§13.14）：裸读**集中指向同一个目标域**（≥60%）
     ⇒ 它断言的是「A 域改动 → B 域表现」这一条链路，不是假独立，本就不该按单域纯血要求。
     判据只看集中度，不看文件类型——上一版按「静态件占比」判「可内部切断」，实测 8/8 承重，已证伪。 */
  let topShare = 0;
  let topDomain = '';
  if (bare.length) {
    const by = {};
    bare.forEach(function (f) { const dd = domainOf(f) || '?'; by[dd] = (by[dd] || 0) + 1; });
    Object.keys(by).forEach(function (k) { if (!topDomain || by[k] > by[topDomain]) topDomain = k; });
    topShare = Math.max.apply(null, Object.keys(by).map(function (k) { return by[k] / bare.length; }));
  }

  /* 机械候选：只看「裸读有没有、集中不集中」，**不看任何人工标注**。
     这一档永远是候选，不是结论——它分不出「单链路」与「跨域改锁」。 */
  const mech = bare.length === 0 ? '真独立' : (topShare >= 0.6 ? '组合测试' : '串种');
  const mechWhy = bare.length === 0 ? ''
    : (topShare >= 0.6
      ? '裸读 ' + bare.length + ' 条，' + Math.round(topShare * 100) + '% 指向 ' + topDomain
      : '裸读 ' + bare.length + ' 条，最大目标域仅 ' + Math.round(topShare * 100) + '%');

  /* 结论优先级：真独立（无裸读，标注无意义）→ 人工标注（改锁）→ 源内声明（半独立）→ 机械候选 */
  const ann = LOCK_REWRITE[id] || null;
  let verdict;
  if (bare.length === 0) verdict = '真独立';
  else if (ann) verdict = '跨域改锁';
  else if (declared) verdict = '半独立';
  else verdict = mech;

  return {
    id: id,
    crossReads: reads.size,
    justified: justified,
    bare: bare,
    declared: declared,
    verdict: verdict,
    mech: mech,
    mechWhy: mechWhy,
    annotation: !!ann,
    annWhy: ann ? ann.why : '',
    annProof: ann ? ann.proof : ''
  };
}

function runOne(id) {
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'regression/run.cjs'), 'local', '--only=' + id], {
    cwd: ROOT, encoding: 'utf8', timeout: 300000,
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' })
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const pm = /pass=(\d+)/.exec(out);
  const passN = pm ? Number(pm[1]) : 0;
  return { exit: r.status, passN: passN, ok: r.status === 0 && passN > 0 };
}

const targets = (map.domains || [])
  .map(function (d) { return d.id; })
  .filter(function (id) { return fs.existsSync(path.join(ROOT, 'regression/local/' + id + '.cjs')); })
  .filter(function (id) { return !onlyDomain || id === onlyDomain; });

const rows = targets.map(function (id) {
  const j = judgeOne(id);
  if (withRun) j.run = runOne(id);
  return j;
});

if (asJson) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  console.log('[口径] 关一=单跑 pass>0；关二=每条跨域读都须「本域依赖它」，否则要 test-stand-in: 声明');
  console.log('[同名套件] ' + targets.length + ' 个' + (withRun ? '（含单跑，较慢）' : '（未跑单跑，加 --with-run）'));
  console.log('[分档] 机械档只出候选（⚪组合／❌串种）；🔒跨域改锁 只认人工标注（LOCK_REWRITE），两者不一致时双写');
  console.log('');
  rows.forEach(function (r) {
    const mark = r.verdict === '真独立' ? '✅' : (r.verdict === '跨域改锁' ? '🔒' : (r.verdict === '半独立' ? '🟡' : (r.verdict === '组合测试' ? '⚪' : '❌')));
    /* 人工标注与机械候选不一致时，**两个都打**：禁止只报机械档（那是把改锁误判成链路） */
    let tag = '';
    if (r.annotation) {
      tag = '  [人工：跨域改锁｜机械候选：' + r.mech + (r.mechWhy ? '（' + r.mechWhy + '）' : '') + ']';
    } else if (r.verdict === '组合测试' || r.verdict === '串种') {
      tag = '  [机械候选：' + r.mech + (r.mechWhy ? '（' + r.mechWhy + '）' : '') + ']';
    }
    if (r.declared) tag += ' [test-stand-in]';
    console.log(mark + ' ' + r.id + '  跨域读=' + r.crossReads
      + '（有据 ' + r.justified.length + '／裸读 ' + r.bare.length + '）'
      + tag
      + (r.run ? '  单跑=' + (r.run.ok ? 'OK pass=' + r.run.passN : 'FAIL exit=' + r.run.exit) : ''));
    r.bare.slice(0, 3).forEach(function (f) { console.log('      ↳ 裸读 ' + f); });
  });
  const pure = rows.filter(function (r) { return r.verdict === '真独立'; }).length;
  const half = rows.filter(function (r) { return r.verdict === '半独立'; }).length;
  const mixed = rows.filter(function (r) { return r.verdict === '串种'; }).length;
  const combo = rows.filter(function (r) { return r.verdict === '组合测试'; }).length;
  const lock = rows.filter(function (r) { return r.verdict === '跨域改锁'; }).length;
  const overridden = rows.filter(function (r) { return r.annotation && r.mech !== r.verdict; });
  /* 标注表自检：点名的域必须真有同名套件；否则 typo 会静默失效（标注永不生效＝白标） */
  const missedAnn = Object.keys(LOCK_REWRITE).filter(function (k) { return !rows.some(function (r) { return r.id === k; }); });
  console.log('');
  console.log('[汇总] 真独立 ' + pure + '／组合测试 ' + combo + '／跨域改锁 ' + lock + '／半独立 ' + half + '／串种 ' + mixed + '（同名 ' + targets.length + '）');
  console.log('[纯度] ' + pure + '/' + (targets.length - combo - lock)
    + '（分母已扣 ' + combo + ' 个组合测试域 ＋ ' + lock + ' 个跨域改锁域；原始口径 ' + pure + '/' + targets.length + '）');
  console.log('[人工标注] 生效 ' + lock + ' 条，其中覆盖机械候选 ' + overridden.length + ' 条'
    + (overridden.length ? '：' + overridden.map(function (r) { return r.id + '(' + r.mech + '→跨域改锁)'; }).join('、') : ''));
  if (missedAnn.length) {
    console.log('[warn] 标注表点名但没有同名套件（typo 即静默失效）：' + missedAnn.join('、'));
  }
  if (withRun) {
    const failRun = rows.filter(function (r) { return r.run && !r.run.ok; });
    console.log('[关一] 单跑失败 ' + failRun.length + ' 个' + (failRun.length ? '：' + failRun.map(function (r) { return r.id; }).join('、') : ''));
  }
}
