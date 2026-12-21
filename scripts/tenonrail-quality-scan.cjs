#!/usr/bin/env node
'use strict';

/**
 * 分域质量体检。命中只打 stdout，禁止 POST crash-log、禁止写进 crash-log-accept.cjs。
 *
 *   node scripts/tenonrail-quality-scan.cjs --changed
 *   node scripts/tenonrail-quality-scan.cjs --domain=home,player-web
 *   node scripts/tenonrail-quality-scan.cjs --all --strict
 *
 * PHP 语法检查的取数走 scripts/lib/tenonrail-php-runtime.cjs（TENONRAIL_PHP → .tools/php → PATH 三档），
 * 与 scripts/assert-syntax-changed.cjs 共用同一份解析，本件不再自己猜 `php`。
 * 缺运行时：普通模式打 [WARN] no-php（退出码不变，但报告里明写没跑）；
 * `--strict` 或 TENONRAIL_SHIP_STRICT=1 时 exit 2——发版路径上「缺运行时」算没跑，不算过。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
const m = require('./lib/tenonrail-qa-path-map.cjs');
const { formatRoundReport } = require('./lib/tenonrail-qa-round-report.cjs');
const q = require('./lib/tenonrail-quality-metrics.cjs');
const {readTrackedText: readBaselineText, writeTrackedJson} = require('./lib/tenonrail-machine-ledger.cjs');
const phpRuntime = require('./lib/tenonrail-php-runtime.cjs');

/* 2026-12-09 主人令（拆家读盘）：质检扫的是**产品件**，产品件在 projectHome（<PROJECT_HOME>），
   不在机器仓。原来一律 path.join(root, rel) ⇒ content/js/home scandir ENOENT，
   质检直接 uncaught 红、产品提交被判「质量口径红」硬拦。产品面按项目根读，规则/账本仍按机器仓。 */
function productBase(rel, root) {
  const p = String(rel || '').replace(/\\/g, '/');
  /* 2026-12-10 主人令（与 product-root.cjs 同口径）：除产品前缀外，docs/ 与项目根 php
     （version_tenonrail.php 等）也在项目仓。旧正则只认产品前缀 ⇒ `docs/鲁班锁-质检被拦处理
     实施方案.md` 按机器根读恒 ENOENT，质量棘轮红把发版挡在 preflight。 */
  if (/^(?:content|api|includes|mobile|pay|download|share|legal|tools)\//.test(p)
    || /^docs\//.test(p)
    || /^[^/]+\.php$/.test(p)) {
    /* 夹具先认根：临时树/夹具根里**有**这个 rel 时就用它（否则夹具会被换到真项目仓、
       坏源反而不判红——实测 baseline intake 两条夹具因此假红）。只有根里没有时才回落到项目仓。 */
    if (root && fs.existsSync(path.join(root, p.replace(/\//g, path.sep)))) return root;
    try {
      const h = require('./lib/tenonrail-paths.cjs').projectHome();
      if (h) return h;
    } catch (eH) { /* 回落机器仓 */ }
  }
  return null;
}
function baseFor(root, rel) {
  return productBase(rel, root) || root;
}

/* 2026-12-10 主人令（质量面必须在两棵树里同口径）：`filesForDomain` 只走 root 下的实体目录，
   活树（机器仓）里没有 content/ 等产品目录 ⇒ 产品件根本不进质量面，基线里也就没有它们；
   而发版快照合并了产品面 ⇒ 同一份 HEAD 在快照里多出一批"基线未登记"的件，被判红挡发版。
   正路：产品面按 `baseFor`（项目仓）枚举，让活树与快照的质量面一致。 */
function productRelsForDomain(root, d, map) {
  const out = [];
  if (!d || !Array.isArray(d.paths)) return out;
  d.paths.forEach(function (p) {
    if (m.skipRel(p, map)) return;
    if (m.normRel(p).indexOf('mobile/www/') === 0) return;
    const base = productBase(p, root);
    if (!base || base === root) return;   /* 根里已有 ⇒ filesForDomain 已枚举过 */
    const abs = path.join(base, p.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return;
    let st = null;
    try { st = fs.statSync(abs); } catch (eStat) { return; }
    if (!st.isDirectory()) { out.push(p); return; }
    const stack = [abs];
    while (stack.length) {
      const cur = stack.pop();
      let entries = [];
      try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch (eRead) { continue; }
      for (const e of entries) {
        const full = path.join(cur, e.name);
        if (e.isDirectory()) { stack.push(full); continue; }
        out.push(path.relative(base, full).replace(/\\/g, '/'));
      }
    }
  });
  return out;
}

const ACCEPT_NODES = [
  'scan.changed.auto',
  'scan.unmap',
  'scan.scaffold.need',
  'scan.no-draft',
  'scan.domain',
  'scan.all-strict',
  'scan.rules',
  'scan.logic-suite',
  'scan.report',
  'scan.no-semgrep',
  'scan.say.empty',
  'scan.say.miss',
];

const COPY = {
  noDomain: '没有这个质检域',
  unmap: '未入质检域：',
  noFilesChanged: '本轮没有须扫描的源文件',
  secEmpty: '本域安全正则空',
  noSrc: '本域没有源文件',
  noSuite: '本域还没有质检套件',
  noProbe: '本轮未新增探针名',
  timeout: '扫描超时',
  grow: '代码质量下降：',
  pack: '为过行数闸并行走位：',
  newGod: '新文件超过质量上限：',
  raise: '基线上调：',
  missing: '质量基线缺少文件：',
  stale: '基线未随质量上升更新：',
  leftover: '基线残留已删文件：',
  mismatch: '基线与实测不一致：',
  noBase: '质量基线文件不存在',
};

function writeBaselineReceipt(root, data, options = {}) {
  return writeTrackedJson(root, q.BASELINE_REL, 'tenonrail-quality-scan', '基线', data, options);
}

// 双仓落刀只给本笔已验证的产品提交跟账。冻结预检仍独立全验，不在冻结树写基线。
function cutBaseline(root, project, product) {
  if (!project || path.resolve(project)===path.resolve(root) || !/^[a-f0-9]{40,64}$/.test(product?.sha || '')
      || !Array.isArray(product.files) || !product.files.length) throw Error('质量跟账缺本刀产品提交');
  const git = args => {
    const r=spawnSync('git',['--literal-pathspecs',...args],{cwd:project,encoding:'utf8',maxBuffer:32*1024*1024,windowsHide:true});
    if (r.status!==0) throw Error('产品提交取证失败 '+args[0]);
    return r.stdout;
  };
  const verify = () => {
    if (git(['rev-parse','HEAD']).trim()!==product.sha) throw Error('质量跟账期间产品提交已变');
    const paths=git(['diff-tree','--root','--name-only','--no-commit-id','--no-renames','-r','-z',product.sha]).split('\0').filter(Boolean);
    if (JSON.stringify(paths.sort())!==JSON.stringify(product.files.slice().sort())) throw Error('质量跟账文件与产品提交不符');
    git(['diff','--quiet',product.sha,'--',...paths]);
  };
  verify();
  const map=m.loadPathMap(root);
  const rels=product.files.filter(rel=>q.isRatchetRel(rel,map));
  if (!rels.length) return null;
  const before=readBaselineText(path.join(root,q.BASELINE_REL)), head=q.headBaseline(root);
  if (!head?.files || !before) throw Error('缺少已入库的质量基线');
  const work=JSON.parse(before), measured={};
  for (const rel of rels) {
    const src=git(['show',product.sha+':'+rel]);
    const disk=fs.readFileSync(path.join(project,rel),'utf8');
    if (src.replace(/\r\n/g,'\n')!==disk.replace(/\r\n/g,'\n')) throw Error('质量跟账实物不符 '+rel);
    measured[rel]=q.measureSource(src,rel);
  }
  const rules=loadRules(root);
  const problems=q.checkRatchet({head,work,measured,rels,retireLimits:rules.retireGodLimits!==false,
    godFile:rules.godFileLines,godFn:rules.godFnLines,doorFn:rules.doorFnLines});
  if (!problems.length) return null;
  if (!q.isSafeToRewrite(problems)) throw Error(problems.join('；'));
  for (const msg of problems) {
    const prefix=[q.COPY.stale,q.COPY.missing].find(value=>msg.startsWith(value));
    const rel=prefix && msg.slice(prefix.length);
    if (!rels.includes(rel) || !measured[rel]) throw Error('拒绝跨刀改动质量基线');
    work.files[rel]=measured[rel];
  }
  verify();
  work.files=Object.fromEntries(Object.keys(work.files).sort().map(rel=>[rel,work.files[rel]]));
  const receipt=writeBaselineReceipt(root,work,{expectedBefore:before});
  if (!receipt || receipt.hash!==require('./lib/tenonrail-machine-ledger.cjs').hashOfFile(root,q.BASELINE_REL))
    throw Error('未取得本刀质量基线回执');
  return receipt.hash;
}

const GREEN_REL = 'regression/manifests/quality-green-receipt.json';
function writeGreenReceipt(root, data, options = {}) {
  return writeTrackedJson(root, GREEN_REL, 'tenonrail-quality-receipt', '质检凭据', data, options);
}

function loadRules(root) {
  const abs = path.join(root, 'regression', 'domains', 'quality-scan', 'scan-rules.json');
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  }
  return '';
}

/* 2026-12-10 主人令（发版不能卡在扫描速度上）：旧实现每件跑一次 `git show HEAD:<rel>`，
   Windows 上每件一个进程（~0.5-1s），几百件就是十几分钟，发版 preflight 单这一拍能拖几十分钟。
   正路：每个仓库**一次** `git ls-tree` + **一次** `git cat-file --batch` 把 HEAD 全文读进内存表，
   之后 O(1) 取；失败或表里没有时回落到原 per-file git show（行为等价，只是快）。 */
const HEAD_TABLE = new Map();          /* repo -> Map(rel -> text|null) */
function headTable(repo) {
  if (HEAD_TABLE.has(repo)) return HEAD_TABLE.get(repo);
  const table = new Map();
  try {
    const ls = spawnSync('git', ['-C', repo, 'ls-tree', '-r', '-z', '--name-only', 'HEAD'], {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
    if (ls.status === 0) {
      const allNames = String(ls.stdout || '').split('\0').filter(Boolean);
      /* 只批量读**文本判据会看的**扩展名：图片/字体等二进制文件不进表（省内存），
         它们真被读到时会自然回落到 per-file git show。 */
      const names = allNames.filter(function (n) {
        return /\.(?:js|cjs|mjs|php|css|json|md|html?|java|kt|gradle|xml|ya?ml|txt|properties|sh|bat|ps1)$/i.test(n);
      });
      if (names.length) {
        const p = spawnSync('git', ['-C', repo, 'cat-file', '--batch'], {
          /* cat-file --batch 的入参是**对象名**，裸路径会被判 missing（实测 2589 件全 null）。
             正路：喂 `HEAD:<path>`；表键仍用裸路径。 */
          input: names.map(function (n) { return 'HEAD:' + n; }).join('\n') + '\n', maxBuffer: 512 * 1024 * 1024,
        });
        if (p.status === 0 && Buffer.isBuffer(p.stdout)) {
          const buf = p.stdout;
          let off = 0;
          let i = 0;
          while (off < buf.length && i < names.length) {
            const nl = buf.indexOf(0x0a, off);
            if (nl < 0) break;
            const header = buf.slice(off, nl).toString('utf8').split(' ');
            off = nl + 1;
            if (header.length < 3 || header[1] === 'missing') { table.set(names[i], null); i += 1; continue; }
            const size = Number(header[2]);
            if (!Number.isFinite(size) || size < 0) break;
            table.set(names[i], buf.slice(off, off + size).toString('utf8'));
            off += size + 1;
            i += 1;
          }
        }
      }
    }
  } catch (eTable) { /* 回落 per-file */ }
  HEAD_TABLE.set(repo, table);
  return table;
}

function headText(root, rel) {
  const relNorm = rel.replace(/\\/g, '/');
  try {
    const repo = baseFor(root, rel);
    const table = headTable(repo);
    if (table.has(relNorm)) return table.get(relNorm);
  } catch (eHead) { /* 回落到 git show */ }
  const r = spawnSync('git', ['show', 'HEAD:' + relNorm], {
    cwd: baseFor(root, rel),
    encoding: 'utf8',
  });
  if (r.status !== 0) return null;
  return String(r.stdout || '');
}

function countLines(src) {
  return String(src || '').split(/\n/).length;
}

function maxFnLines(src) {
  const lines = String(src || '').split(/\n/);
  let max = 0;
  let cur = 0;
  let inFn = false;
  lines.forEach(function (line) {
    if (/^\s*(async\s+)?function\s/.test(line) || /=\s*(async\s+)?function\s*\(/.test(line)) {
      inFn = true;
      cur = 1;
      return;
    }
    if (inFn) {
      cur += 1;
      if (cur > max) max = cur;
      if (/^\}/.test(line) || /^\s{0,2}\}$/.test(line)) inFn = false;
    }
  });
  return max;
}

function syntaxOk(root, rel, ctx, tally) {
  const abs = path.join(baseFor(root, rel), rel.replace(/\//g, path.sep));
  if (/\.(js|cjs|mjs)$/i.test(rel)) {
    /* 2026-12-10 主人令（发版不能卡在语法检查速度上）：旧实现每件 spawn 一次 `node --check`，
       快照两千多件 ⇒ preflight 单这一拍十几分钟。正路：进程内 `vm.Script` 做**早期语法判定**
       （与 --check 同一解析器、判的就是早期错误）；含 ESM 形态（顶层 import/export）的件
       回落到 spawn，保持原语义。 */
    let fastText = '';
    try { fastText = fs.readFileSync(abs, 'utf8'); } catch (eFastRead) { fastText = ''; }
    if (fastText && !/^\s*(?:import|export)\s/m.test(fastText)) {
      try {
        new vm.Script(fastText, { filename: abs });
        return 'ok';
      } catch (eFastSyn) {
        return 'bad';
      }
    }
    /* 2026-11-12：spawn 起不来（status=null）不等于语法错。
       实测过一次误红：机器在跑别的重活时 `node --check` 进程起不来，
       于是报「[FAIL] 语法 <文件>」，而单独跑 `node --check` 是好的 ——
       一条会偶发误报的门，比没有门更糟（人会开始不信它）。
       所以：起不来就重试（3 次），仍起不来报 'unrun' —— 说「没跑成」，不说「语法坏」。 */
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const r = spawnSync(process.execPath, ['--check', abs], { encoding: 'utf8', cwd: root });
      if (r.status === 0) return 'ok';
      if (r.status !== null) return 'bad'; // 真跑完了且非零 = 真语法错
      if (attempt < 3) {
        try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60 * attempt); } catch (eWait) { void eWait; }
      }
    }
    return 'unrun';
  }
  if (/\.php$/i.test(rel)) {
    const one = phpRuntime.lint(root, abs, ctx && ctx.php);
    if (one.missing) {
      if (tally) tally.missing += 1;
      return 'missing';
    }
    if (tally) {
      tally.scanned += 1;
      if (!one.ok) {
        tally.red += 1;
        if (!tally.firstErr) tally.firstErr = rel;
      }
    }
    return one.ok ? 'ok' : 'bad';
  }
  return 'ok';
}

function securityHits(src, rules) {
  const hits = [];
  (rules.security || []).forEach(function (row) {
    const re = new RegExp(row.re);
    if (re.test(src)) hits.push(row.id);
  });
  return hits;
}

function runDomainSuites(root, d, timeoutMs) {
  const rels = m.suiteRelsForDomain(d);
  const lines = [];
  let ok = true;
  rels.forEach(function (rel) {
    const base = path.basename(rel, '.cjs');
    const r = spawnSync(process.execPath, [path.join('regression', 'run.cjs'), 'local', '--only=' + base], {
      encoding: 'utf8',
      cwd: root,
      timeout: timeoutMs,
      env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }),
    });
    if (r.error && r.error.code === 'ETIMEDOUT') {
      ok = false;
      lines.push('[FAIL] ' + COPY.timeout + ' ' + base);
      return;
    }
    if (r.status !== 0) {
      ok = false;
      lines.push('[FAIL] 套件 ' + base);
    } else {
      lines.push('[OK] 套件 ' + base);
    }
  });
  return { ok: ok, lines: lines };
}

function main(root = repoRoot(), argv = process.argv.slice(2)) {
  const writeBaseline = argv.indexOf('--write-baseline') >= 0;
  /* 自动跟账（2026-11-11 根因级）：只允许「缺件 / 上升 / 残留」三类自动重写基线。
     下降、新文件超上限、私自上调、与实测不一致 → 一律拒绝，交由 quality-scan 判红。
     这样「改好了但忘了 --write-baseline」不再是周期性红灯，而棘轮的牙齿也没被拔掉。 */
  const writeBaselineIfBetter = argv.indexOf('--write-baseline-if-better') >= 0;
  const strict = argv.indexOf('--strict') >= 0 || process.env.TENONRAIL_SHIP_STRICT === '1';
  const phpCtx = { php: phpRuntime.resolve(root) };
  const phpTally = { scanned: 0, red: 0, missing: 0, firstErr: '' };
  const all = writeBaseline || argv.includes('--all') || (writeBaselineIfBetter && !argv.includes('--changed') && !argVal(argv, 'domain'));
  const changedOnly = argv.indexOf('--changed') >= 0;
  const domainArg = argVal(argv, 'domain');
  const map = m.loadPathMap(root);
  const rules = loadRules(root);
  const timeoutMs = Number(rules.scanTimeoutMs || 120000);
  const lines = [];
  let ok = true;
  const unmapped = [];
  const security = [];
  const godFiles = [];
  const started = Date.now();

  function fail(msg) {
    ok = false;
    lines.push('[FAIL] ' + msg);
  }
  function pass(msg) {
    lines.push('[OK] ' + msg);
  }

  const baselineFile = path.join(root, q.BASELINE_REL);
  const wantsWrite = writeBaseline || writeBaselineIfBetter;
  const expectedBefore = wantsWrite ? readBaselineText(baselineFile) : undefined;

  if (!changedOnly && !all && !domainArg) {
    fail(COPY.noFilesChanged);
    printAndExit();
    return;
  }

  const domainIds = domainArg
    ? domainArg.split(',').map(function (s) { return s.trim(); }).filter(Boolean)
    : [];

  if (domainIds.length) {
    domainIds.forEach(function (id) {
      if (!m.domainById(map, id)) fail(COPY.noDomain + ' ' + id);
    });
    if (!ok) {
      printAndExit();
      return;
    }
  }

  const ids = all
    ? (map.domains || []).map(function (d) { return d.id; })
    : domainIds;

  const files = [];
  const seenF = {};
  function addFile(rel) {
    const r = m.normRel(rel);
    if (!r || seenF[r] || m.skipRel(r, map)) return;
    if (r.indexOf('mobile/www/') === 0) return;
    seenF[r] = 1;
    files.push(r);
  }

  if (changedOnly) {
    const changed = m.gitChanged(root);
    if (!changed.length) pass(COPY.noFilesChanged);
    changed.forEach(function (rel) {
      if (m.isCssOnly(rel) && !m.mustMapRel(rel, map)) return;
      if (m.mustMapRel(rel, map) && !m.domainsFor(rel, map).length) {
        unmapped.push(rel);
        fail(COPY.unmap + ' ' + rel);
        return;
      }
      if (m.isCssOnly(rel)) return;
      if (m.mustMapRel(rel, map) || m.isProductJs(rel)) addFile(rel);
    });
    if (!files.length && !unmapped.length) pass(COPY.noFilesChanged);
    /* 2026-11-29 主人令：不欠新债靠产出端就对，不靠事后报告——
       报告给人看、让人决定拆不拆是错的（浪费时间）。规范固化在写稿机 guide 里，
       产出端按规范直接造对的东西；这里不做任何 WARN/报告。 */
  }

  ids.forEach(function (id) {
    const d = m.domainById(map, id);
    const rels = (m.filesForDomain(root, id, map) || []).concat(productRelsForDomain(root, d, map));
    if (!rels.length) pass(COPY.noSrc + ' ' + id);
    if (!m.domainHasSuite(d)) {
      if (strict) fail(COPY.noSuite + ' ' + id);
      else pass(COPY.noSuite + ' ' + id);
    }
    if (!(rules.security || []).length) pass(COPY.secEmpty + ' ' + id);
    rels.forEach(addFile);
    if (domainIds.length && !all) {
      const ran = runDomainSuites(root, d, timeoutMs);
      ran.lines.forEach(function (l) { lines.push(l); });
      if (!ran.ok) ok = false;
    }
  });

  if (Date.now() - started > timeoutMs) {
    fail(COPY.timeout);
    printAndExit();
    return;
  }

  const godFile = Number(rules.godFileLines || 1500);
  const godFn = Number(rules.godFnLines || 150);
  const doorFn = Number(rules.doorFnLines || 50);
  const godOpts = { godFile: godFile, godFn: godFn, doorFn: doorFn };
  /* 2026-11-28 主人令：上帝类/行数硬线退役——不再因涨行/超函数卡发版。
     判定函数 isGodClass 仍在（分析器自动拆分/plan-live 要用），只退役棘轮判红。 */
  const retireGodLimits = rules.retireGodLimits !== false;
  const measured = {};
  const ratchetRels = [];

  files.forEach(function (rel) {
    const abs = path.join(baseFor(root, rel), rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return;
    if (/\.(png|jpg|jpeg|gif|webp|mp4|ttf|otf|woff2|ico|json|md|css)$/i.test(rel)) return;
    let src = '';
    try {
      src = fs.readFileSync(abs, 'utf8');
    } catch (e) {
      fail('源文件未能读取 ' + rel);
      return;
    }
    const syn = syntaxOk(root, rel, phpCtx, phpTally);
    if (syn === 'bad') fail('语法 ' + rel);
    /* 「没跑成」和「语法坏」是两件事：前者重跑一次就好，后者要改代码。
       混成一句话，人就会开始怀疑这条门。 */
    if (syn === 'unrun') fail('语法检查没跑成 ' + rel + '（node --check 进程起不来，非语法错；重跑即可）');
    /* 这是豁免现代打包产物：*-island.js 是 Vite 合法的单行 IIFE，不参与单行/行数挤压检查。 */
    if (/\.(js|cjs|mjs|php)$/i.test(rel) && !/\/vendor\//.test(rel.replace(/\\/g, '/')) && !/\.min\.js$/i.test(rel) && !q.isModernPackArtifact(rel)) {
      q.packedHits(src).forEach(function (h) {
        fail(COPY.pack + rel + ' ' + h);
      });
      const headSrc = headText(root, rel);
      if (typeof headSrc === 'string') {
        q.squeezeBlockers(q.squeezeHits(headSrc, src, rel, { root: root })).forEach(function (h) {
          fail(COPY.pack + rel + ' ' + h);
        });
      }
    }
    const hits = securityHits(src, rules);
    hits.forEach(function (id) {
      security.push(rel + ':' + id);
      fail('安全 ' + id + ' ' + rel);
    });
    const met = q.measureSource(src, rel);
    if (q.isGodClass(met, godOpts)) {
      godFiles.push(rel + ':' + met.lines + '/' + met.maxFn);
      pass('上帝类存量 ' + rel + ' 行' + met.lines + ' 函数块' + met.maxFn);
    }
    /* 路径分类归质量度量模块。主树读产品根，双仓冻结树读冻结产品。 */
    if (q.isRatchetRel(rel, map)) {
      measured[rel] = met;
      ratchetRels.push(rel);
    }
  });

  // 全扫逐件核对本轮实测覆盖。
  const live = all ? q.collectRatchetRels(root, map) : null;
  if (live) {
    for (const rel of live) if (!measured[rel]) fail('缺少本轮实测 ' + rel);
  }
  const headB = q.headBaseline(root);
  const workB = q.workBaseline(root);
  const bootstrap = writeBaseline && expectedBefore === null && !headB;
  const empty = { version: 1, files: {} };
  const ratchetFails = q.checkRatchet({
    head: bootstrap ? empty : headB,
    work: bootstrap ? empty : workB,
    measured: measured,
    rels: ratchetRels,
    godFile: godFile,
    godFn: godFn,
    doorFn: doorFn,
    retireLimits: retireGodLimits,
  });
  let removed = [];
  // 删除只认实际归属根上确已不存在的文件。
  if (workB && workB.files) {
    if (all) {
      const current = new Set(live);
      removed = Object.keys(workB.files).filter(rel => !current.has(rel) && !fs.existsSync(path.join(baseFor(root, rel), rel)));
    } else if (changedOnly) {
      removed = m.gitChanged(root).filter(rel => workB.files[rel] && !fs.existsSync(path.join(baseFor(root, rel), rel)));
    }
    for (const rel of removed) ratchetFails.push(q.COPY.leftover + rel);
  }

  if (wantsWrite && (bootstrap || ratchetFails.length) && ok && phpTally.missing === 0
      && (!ratchetFails.length || q.isSafeToRewrite(ratchetFails))) {
    const rows = { ...(workB || empty).files };
    for (const msg of ratchetFails) {
      if (msg.startsWith(q.COPY.leftover)) delete rows[msg.slice(q.COPY.leftover.length)];
      else {
        const prefix = msg.startsWith(q.COPY.missing) ? q.COPY.missing : q.COPY.stale;
        const rel = msg.slice(prefix.length);
        rows[rel] = measured[rel];
      }
    }
    const snap = { version: 1, files: Object.fromEntries(Object.keys(rows).sort().map(rel => [rel, rows[rel]])) };
    const receipt = writeBaselineReceipt(root, snap, { expectedBefore });
    if (receipt) pass('quality-baseline-receipt=' + receipt.hash);
    pass('质量基线已自动跟账（' + ratchetFails.length + ' 处）；共 ' + Object.keys(rows).length + ' 件');
    ratchetFails.length = 0;
  }

  ratchetFails.forEach(function (msg) {
    fail(msg);
  });
  if (!ratchetFails.length && (ratchetRels.length || all)) {
    pass('代码质量棘轮：未下降');
  }

  lines.push((phpTally.red ? '[WARN] ' : '[OK] ') + 'php 语法 ' + phpRuntime.reportLine(phpCtx.php, phpTally.scanned, phpTally.red));
  if (!phpCtx.php.ok && phpTally.missing > 0) {
    if (strict) {
      lines.push('[FAIL] no-php：' + phpTally.missing + ' 件 PHP 一次都没检查（三档全空：' + phpRuntime.ENV_VAR + ' → .tools/php → PATH）——strict/发版按「没跑」判，exit 2');
      lines.forEach(function (l) { console.log(l); });
      process.exit(2);
    }
    lines.push('[WARN] no-php：' + phpTally.missing + ' 件 PHP 没做语法检查（本轮不算检查过；普通模式退出码不变）');
  }

  const report = formatRoundReport(root, {
    hooked: [],
    missHook: [],
    exempt: [],
    probesOk: [],
    probesMiss: [],
    hitIds: ids,
    pendingByDomain: {},
    unmapped: unmapped,
    securityHits: security,
    godFiles: godFiles,
    ratchetHits: ratchetFails,
  });
  report.lines.forEach(function (l) { lines.push('[OK] ' + l); });
  if (!unmapped.length) pass('未入图空');
  printAndExit();

  function printAndExit() {
    if (!ok) {
      lines.push('[FAIL] 质检被拦处理：docs/鲁班锁-质检被拦处理实施方案.md');
    }
    lines.forEach(function (l) { console.log(l); });
    process.exit(ok ? 0 : 1);
  }
}

module.exports = { cutBaseline, writeBaselineReceipt, writeGreenReceipt, GREEN_REL, main };
if (require.main === module) main();
