#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 文档归集器（文档管家第二零件，2026-11-26）
 *
 * 病：一批特区总图纸事实上已完工（套件在盘、岛代码落地、正文自证销账），
 *     文首却停在"状态：未开刀/写作成稿：未齐"——状态错把稿钉在 docs 根上；
 *     另有一批废稿（认领套件被另一条线取代），也是"未开刀"滞留。
 * 治：多源取证判定三态（closure/stale/live），证据驱动纠错状态 + 归位历史方案。
 *
 * 红线：纠错不是"改状态换 apply 放行"——必须至少一项现网/仓库铁证才动状态。
 * 默认只读；无参只出 usage；--apply 才写（先落证据账）。
 *
 *   node scripts/tenonrail-docs-closure.cjs                  # usage
 *   node scripts/tenonrail-docs-closure.cjs --check          # 逐份判态+证据（只读）
 *   node scripts/tenonrail-docs-closure.cjs --apply          # 显式才纠状态+归位
 *   node scripts/tenonrail-docs-closure.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const HIST = path.join(DOCS, '历史方案');
const EVIDENCE = path.join(DOCS, 'wip', '_文档归集证据.jsonl');

function usage() {
  return [
    '文档归集器 tenonrail-docs-closure：多源取证 → 状态纠错 → 历史归集',
    '  --check              逐份判态 closure/stale/live + 证据（默认只读）',
    '  --apply              显式才纠文首状态 + 移入 docs/历史方案/（先落证据账）',
    '  --only=<文件名片段>  只判/动匹配的几份',
    '  --self-check         自检（含变异自证）',
    '无参不执行。证据账 docs/wip/_文档归集证据.jsonl append-only。',
  ].join('\n');
}

/* ---------- 取证三源 ---------- */
/** ① 正文完工自证：只认明确的完工/销账字面，不认"未开刀"的否定句。 */
function bodyClosure(src) {
  const hits = [];
  [
    /销账/g, /四盏全绿/g, /完工判据[^。\n]{0,60}(?:现网|证据|实证)/g,
    /已实证/g, /已离开全量/g, /认领套件已立/g, /已收口/g, /已落地/g,
    /* 2026-11-26 实跑补：图纸真正的完工语言是"X-01 认领已离开／X-05 离开全量已离开／
       X-06 发版闸已离开"（特区图纸正文原句），旧规则漏掉这批最硬的自证。 */
    /(?:认领|离开全量|发版闸)已离开/g, /claim[^\n]{0,30}为?\s*true/g,
  ].forEach(function (re) {
    const m = String(src).match(re);
    if (m) hits.push(m[0]);
  });
  return hits;
}

/** ② 分格表点名的套件：knife 行的套件列。 */
function namedSuites(src) {
  const out = [];
  const lines = String(src).split(/\r?\n/);
  let inTable = false;
  lines.forEach(function (l) {
    if (/^##\s+分格表/.test(l)) { inTable = true; return; }
    if (inTable && /^##\s+/.test(l)) { inTable = false; return; }
    if (!inTable || !/^\|/.test(l)) return;
    const cells = l.split('|').map(function (x) { return x.trim(); });
    if (cells.length < 5) return;
    if (!/^knife$/.test(cells[2] || '')) return;   /* 第 3 格=类型；hold 停点格不算落地 */
    const suite = cells[4] || '';                  /* 第 5 格=套件 */
    if (/^[a-z][a-z0-9-]+$/.test(suite)) out.push(suite);
  });
  return out.filter(function (x, i, a) { return a.indexOf(x) === i; });
}

/** ③ 套件在盘 + 产品实现在盘（现网代码源）。 */
function suiteOnDisk(suite) {
  return !!suite && fs.existsSync(path.join(ROOT, 'regression', 'local', suite + '.cjs'));
}

/** 正文点名的 zone 套件（收口图纸没有分格表，只靠正文"playback-zone 四盏全绿"这类自证）。 */
function referencedZones(src) {
  const out = [];
  const re = /`?([a-z][a-z0-9-]+-zone)`?/g;
  let m;
  while ((m = re.exec(String(src || ''))) !== null) {
    if (suiteOnDisk(m[1])) out.push(m[1]);
  }
  return out.filter(function (x, i, a) { return a.indexOf(x) === i; });
}
function islandOnDisk(suite) {
  /* zone 套件对应 vue-islands 同名岛（home/message/discover/library/settings/playback…）。 */
  if (!/^(home|message|discover|library|settings|playback|player)-zone$/.test(suite)) return false;
  const name = suite.replace(/-zone$/, '') + '-island.js';
  return fs.existsSync(path.join(ROOT, 'content', 'js', 'vue-islands', name));
}

function headStatus(src) {
  const m = String(src).slice(0, 900).match(/^状态[：:]\s*([^\n]*)/m);
  return m ? m[1].trim() : '';
}
function isStaleHead(src) { return /未开刀/.test(headStatus(src)); }

/** 正文自认废弃："认领套件还没有/未立/不许当它已经绿/本张不建套件" —— stale 的自证。 */
function bodyAbandoned(src) {
  return /认领套件还没有|套件[^。\n]{0,30}未立|不许当它已经绿|本张不建套件/.test(String(src || ''));
}

/** 跨文档承接：本图纸点名的套件未立，但另一份图纸正文点名某 zone 且套件在盘 + 完工自证。
 *  播放图纸的 player-zone 未立，收口图纸的 playback-zone 四盏全绿——真实取代关系。 */
function crossDocSuccessor(src, missing) {
  if (!missing.length) return '';
  let found = '';
  /* 2026-11-26 归位后扩面：收口图纸也搬进了 docs/历史方案/，
     跨文档承接证据不能只扫 docs 根（否则刚归位的件被自己洗成 closure）。 */
  [DOCS, HIST].forEach(function (dir) {
    let names = [];
    try { names = fs.readdirSync(dir).filter(function (n) { return /^02-在途-.*\.md$/.test(n); }); }
    catch (e) { return; }
    names.forEach(function (n) {
      if (found) return;
      const other = fs.readFileSync(path.join(dir, n), 'utf8');
      // 只接受明确点名原套件的承接记录，其他工作的完工记录无法证明本稿已被取代。
      const cited = new Set(other.match(/[a-z][a-z0-9-]+-zone\b/g) || []);
      if (!missing.some(name => cited.has(name))) return;
      referencedZones(other).forEach(function (z) {
        if (missing.indexOf(z) < 0 && bodyClosure(other).length && /全绿|销账|已实证/.test(other)) found = z;
      });
    });
  });
  return found;
}

/** 取代关系：图纸点名的套件未立，但正文点名了实际承接的套件 → stale。 */
function supersededBy(src, suites) {
  const missing = suites.filter(function (s) { return !suiteOnDisk(s); });
  if (!missing.length) return '';
  const m = String(src).match(/(?:由|改用|承接)[^。\n]{0,40}?`?([a-z][a-z0-9-]+-zone)`?/);
  if (m && suiteOnDisk(m[1]) && missing.indexOf(m[1]) < 0) return m[1];
  /* 收口图纸正文写"playback-zone 四盏全绿"，而播放图纸点名 player-zone 未立。
     反向锁：承接套件必须真的在盘，且不能就是那个缺失的套件（防把 player-zone 自己当承接）。 */
  const fallback = String(src).match(/`?([a-z][a-z0-9-]+-zone)`?[^。\n]{0,40}(?:全绿|已立|认领|已满足)/);
  if (fallback && suiteOnDisk(fallback[1]) && missing.indexOf(fallback[1]) < 0) return fallback[1];
  /* 正文自认套件未立 ⇒ 查跨文档承接；两者都必须成立才判 stale，防单证误伤。 */
  if (bodyAbandoned(src)) return crossDocSuccessor(src, missing);
  return '';
}

/** 判态：返回 {verdict, evidence:[], reason, target}。 */
function judge(name, src) {
  const ev = [];
  const body = bodyClosure(src);
  const suites = namedSuites(src);
  const liveSuites = suites.filter(suiteOnDisk);
  /* 正文点名的 zone 也算现网证据：收口图纸明写"没有分格表"，只靠正文自证。 */
  const refZones = referencedZones(src).filter(function (z) { return liveSuites.indexOf(z) < 0; });
  /* 岛代码单独不算落地证据：套件没立时同名岛可能是产品遗留（player-zone 未立，
     但 player-island.js 在盘）——只把"套件在盘的那几张"的岛计入，防假证据。 */
  const islands = liveSuites.filter(islandOnDisk);
  if (body.length) ev.push('正文完工自证：' + body.slice(0, 4).join('/'));
  if (liveSuites.length) ev.push('套件在盘：' + liveSuites.join('/'));
  if (refZones.length) ev.push('正文点名套件在盘：' + refZones.join('/'));
  if (islands.length) ev.push('岛代码在盘：' + islands.join('/'));
  /* stale 优先：正文自认"套件未立"+ 点名套件确实不在盘 ⇒ 先查取代关系，
     不能被状态行里"取代者"的名字反洗成 closure（playback-zone 归位后的实战坑）。 */
  const abandoned = bodyAbandoned(src) && suites.some(function (s) { return !suiteOnDisk(s); });
  const replaced = abandoned ? supersededBy(src, suites) : '';
  if (replaced) ev.push('原套件被取代：' + replaced);

  if (replaced) {
    return { verdict: 'stale', evidence: ev, reason: '认领套件未立、已被 ' + replaced + ' 承接', target: '历史方案' };
  }
  /* closure 必须双证：正文完工自证 + (套件在盘 或 岛代码在盘)。单证不定罪。 */
  if (body.length && (liveSuites.length || refZones.length || islands.length)) {
    return { verdict: 'closure', evidence: ev, reason: '完工自证+现网证据双证', target: '历史方案' };
  }
  return { verdict: 'live', evidence: ev, reason: '证据不足，保持现状', target: '' };
}

function listTargets() {
  let names = [];
  try { names = fs.readdirSync(DOCS).filter(function (n) { return /^02-在途-.*\.md$/.test(n); }); }
  catch (e) { return []; }
  return names.sort();
}

function check(only) {
  const rows = [];
  listTargets().forEach(function (n) {
    if (only && n.indexOf(only) < 0) return;
    const src = fs.readFileSync(path.join(DOCS, n), 'utf8');
    const j = judge(n, src);
    j.name = n;
    j.status = headStatus(src);
    j.staleHead = isStaleHead(src);
    rows.push(j);
  });
  return rows;
}

/** 纠错状态：只改文首状态行，且只在有铁证时调用。 */
function correctStatus(src, verdict, replacement, force) {
  /* force：已归位件补同步遗留字段（状态已从"未开刀"纠成"已收口"，
     但首版机器没连带改写作成稿/收口声明）——正路重跑同一函数，不手改文档。 */
  if (verdict === 'live' || (!isStaleHead(src) && !force)) return src;
  const next = verdict === 'stale'
    ? ('状态：已废止（' + replacement + ' 取代）')
    : '状态：已收口';
  let out = String(src).replace(/^状态[：:][^\n]*/m, next);
  /* 2026-11-26 半套病教训：只改"状态"一行会留下"写作成稿：未齐"的自相矛盾，
     且产品文档自声明的"收口：是"会触发需求落地闸（它没注册需求id、也没实物证据）。
     归档认定 ≠ 需求落地声明：连带把这两行同步成归档语义，不伪造"齐"的绿凭据。 */
  if (/^写作成稿[：:]\s*未齐\s*$/m.test(out)) {
    out = out.replace(/^写作成稿[：:]\s*未齐[ \t]*$/m, '写作成稿：归档认定（原稿未齐，非写稿绿凭据）');
  }
  if (/^收口[：:]\s*是\s*$/m.test(out)) {
    out = out.replace(/^收口[：:]\s*是[ \t]*$/m, '收口：归档认定（非需求落地声明）');
  }
  return out;
}

function readEvidenceRows(file) {
  try {
    return fs.readFileSync(file || EVIDENCE, 'utf8').split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(Boolean);
  } catch (e) { return []; }
}

function apply(only) {
  const rows = check(only);
  const done = [];
  const at = new Date().toISOString();
  rows.forEach(function (r) {
    if (r.verdict === 'live') return;
    const src = fs.readFileSync(path.join(DOCS, r.name), 'utf8');
    const replacement = r.verdict === 'stale' ? (r.evidence.join(' ').match(/[a-z-]+-zone/) || [''])[0] : '';
    const fixed = correctStatus(src, r.verdict, replacement);
    if (fixed === src) return;
    /* 先落证据账，再动文档——账是纠错凭据，不是装饰。 */
    fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });
    fs.appendFileSync(EVIDENCE, JSON.stringify({
      at: at, name: r.name, verdict: r.verdict, reason: r.reason,
      evidence: r.evidence, fromStatus: r.status, by: 'tenonrail-docs-closure',
    }) + '\n', 'utf8');
    const dst = path.join(HIST, r.name);
    if (fs.existsSync(dst)) throw new Error('历史方案已有同名：' + dst);
    fs.writeFileSync(path.join(DOCS, r.name), fixed, 'utf8');
    fs.renameSync(path.join(DOCS, r.name), dst);
    done.push(r.name + ' → 历史方案（' + r.verdict + '）');
  });
  return { rows: rows, done: done };
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  t('无参 usage 含三命令与安全线', /--check/.test(usage()) && /--apply/.test(usage()) && /无参不执行/.test(usage()));
  t('正文完工自证只认肯定句', bodyClosure('已销账，四盏全绿，完工判据有现网证据').length >= 2
    && bodyClosure('未开刀，未齐，发版不准').length === 0);
  t('分格表只认 knife 行的套件（hold 不算落地）', (function () {
    const md = '## 分格表\n\n| 格 | 类型 | 稿 | 套件 | 删页 |\n|---|---|---|---|---|\n'
      + '| P-01 | knife | x.md | home-zone | | |\n| P-02 | hold | y.md | fake-zone | | |\n';
    const s = namedSuites(md);
    return s.length === 1 && s[0] === 'home-zone';
  })());
  t('判 closure 要双证（正文自证+套件在盘）', (function () {
    const tbl = '## 分格表\n\n| 格 | 类型 | 稿 | 套件 | 删页 | 灯 |\n'
      + '|---|---|---|---|---|---|\n| A | knife | d | home-zone | | |';
    const yes = judge('x', '状态：未开刀\n已销账，home-zone 四盏全绿\n' + tbl);
    const no = judge('x', '状态：未开刀\n已销账，但没有套件也没有岛代码');
    return yes.verdict === 'closure' && no.verdict === 'live';
  })());
  t('状态纠错只改状态行、不动正文', (function () {
    const src = '状态：未开刀\n体裁：总图纸\n正文一字不动';
    const out = correctStatus(src, 'closure', '');
    return /^状态：已收口/m.test(out) && /正文一字不动/.test(out) && /体裁：总图纸/.test(out);
  })());
  /* 变异自证：套件不在盘时不得判 closure——防止喂假证据恒绿 */
  t('变异自证：套件名换成不存在的则降级 live', (function () {
    const md = '状态：未开刀\n已销账，四盏全绿\n| A | knife | d | no-such-zone-xyz | |';
    return judge('x', md).verdict === 'live';
  })());
  return { ok: checks.every(function (x) { return x.ok; }), checks: checks };
}

function main() {
  const argv = process.argv.slice(2);
  if (!argv.length) { process.stdout.write(usage() + '\n'); return 0; }
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  const onlyArg = argv.filter(function (a) { return a.indexOf('--only=') === 0; })[0];
  const only = onlyArg ? onlyArg.slice(7) : '';
  if (argv.indexOf('--apply') >= 0) {
    const r = apply(only);
    console.log('归集完成 ' + r.done.length + ' 件');
    r.done.forEach(function (d) { console.log('  ' + d); });
    return 0;
  }
  const rows = check(only);
  const tally = { closure: 0, stale: 0, live: 0 };
  rows.forEach(function (r) { tally[r.verdict]++; });
  console.log('文档归集 --check：' + rows.length + ' 份（收口 ' + tally.closure
    + '／废稿 ' + tally.stale + '／在途 ' + tally.live + '）');
  rows.forEach(function (r) {
    console.log('  [' + r.verdict + '] ' + r.name + '｜现状态=' + (r.status || '(无状态行)')
      + '｜' + r.reason + (r.evidence.length ? '｜证据：' + r.evidence.join('；') : ''));
  });
  return 0;
}

module.exports = { ROOT, usage, bodyClosure, bodyAbandoned, namedSuites, suiteOnDisk, referencedZones, crossDocSuccessor, islandOnDisk,
  supersededBy, judge, check, correctStatus, apply, selfCheck, EVIDENCE };
if (require.main === module) process.exit(main());
