'use strict';

/**
 * suite-registry-cover · 套件注册覆盖闸
 *
 * 存在的理由：regression/local/ 里存在「文件在、但从没被 regression/run.cjs 引用」的套件。
 * 它们看起来是闸，实际一次也没跑过——2026-11-17 核出 13 把，其中 8 把实测红或读不出。
 * 平时没人发现，因为「目录里有文件」被当成了「闸在跑」。
 *
 * 本书不判断那些未注册件「该不该活」（那是主人的治理决策），只强制一件事：
 * **每一把未注册件都必须被登记、且登记说得清理由**。双向核：
 *   正向　目录里每个 .cjs 必须被 run.cjs 引用，或在登记表里 —— 否则 FAIL（孤儿）
 *   反向　登记表每条必须真实存在、必须没被 run.cjs 引用 —— 否则 FAIL（僵尸／过期）
 * 登记内容四道防编造：
 *   理由非空且够长、证据必须在该文件正文逐字命中、status 必须合法、红件必须写明处置。
 *
 * 登记表：regression/manifests/local-suite-registry.json
 * 复核读数：node scripts/tenonrail-suite-stats.cjs --only=<名，逗号分隔>
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const LOCAL_DIR = path.join(ROOT, 'regression', 'local');
const RUN_REL = 'regression/run.cjs';
const REG_REL = 'regression/manifests/local-suite-registry.json';

const STATUS = ['retired', 'prewrite', 'stage-lock', 'fixture'];
const READING = ['green', 'red', 'unreadable', 'n/a'];
const FIXTURE_HINT = /夹具|数据件|结案|不注册/;
/* 有 run 导出就是能跑的套件（两种形态：{ run } 与 module.exports = run） */
const HAS_RUN = /module\.exports\s*=\s*\{[^}]*\brun\b|module\.exports\s*=\s*run\b|exports\.run\s*=/;

function read(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* run.cjs 的注册面：只认 require('./local/x.cjs') 这个精确形态。
   不做子串匹配——注释里提到套件名不算注册，那正是「以为在跑其实没跑」的成因之一。
   2026-11-25 懒加载用模块级 require 遮蔽实现，源码字面量仍是 require('./local/x.cjs')，
   故本判据口径不变（注册面=源码字面量，与装载时机无关）。 */
function registeredNames(runSrc) {
  const out = {};
  const re = /require\(\s*'\.\/local\/([A-Za-z0-9._-]+?)\.cjs'\s*\)/g;
  let m;
  while ((m = re.exec(runSrc))) out[m[1]] = true;
  return out;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name + (detail ? ' :: ' + detail : ''));
    }
  }

  const runSrc = read(RUN_REL);
  pass('run.cjs 可读且注册面非空', runSrc.length > 0 && Object.keys(registeredNames(runSrc)).length > 100);
  /* 2026-11-25：懒加载把顶层 require 换成 spec('--only' 时按名只 require 命中的)。
     判据钉住惰性装载链在盘，防回退成 678 个顶层 require（单套件启动 2s→0.7s 的收益）。 */
  /* 2026-11-25 懒加载：模块级 require 遮蔽让顶层 require 返回惰性 spec，
     源码字面量不变（判据注册面口径不变），--only 时按文件名预筛只加载命中的。
     钉住装载链在盘，防回退成全量 require（单套件启动 2s→0.7s 的收益）。 */
  pass('run.cjs 按名懒加载：require 遮蔽 + only 预筛 + 注册面口径不变',
    /var require = function/.test(runSrc)
    && /preselectByOnly\(MODES\.local, only\)/.test(runSrc)
    && Object.keys(registeredNames("require('./local/probe-lazy.cjs'),")).indexOf('probe-lazy') >= 0);
  const regSrc = read(REG_REL);
  pass('登记表存在', regSrc.length > 0, REG_REL);

  let reg = null;
  try {
    reg = JSON.parse(regSrc);
  } catch (e) {
    pass('登记表是合法 JSON', false, String((e && e.message) || e).slice(0, 120));
    return { ok: false, lines: lines };
  }
  const entries = Array.isArray(reg.entries) ? reg.entries : [];
  pass('登记表有 entries 数组', Array.isArray(reg.entries));
  pass('登记表有 statusRule 四态说明',
    !!(reg.statusRule && STATUS.every(function (s) { return String(reg.statusRule[s] || '').length >= 10; })));

  const regd = registeredNames(runSrc);
  const disk = fs.readdirSync(LOCAL_DIR).filter(function (f) { return /\.cjs$/.test(f); }).sort();
  const diskNames = disk.map(function (f) { return f.replace(/\.cjs$/, ''); });

  /* ---- 正向：目录里每把要么已注册，要么已登记 ---- */
  const registryFiles = {};
  entries.forEach(function (e) { if (e && e.file) registryFiles[String(e.file)] = e; });
  const orphans = diskNames.filter(function (n) {
    return !regd[n] && !registryFiles[n + '.cjs'];
  });
  pass('目录里每把套件都已注册或已登记（无孤儿）',
    orphans.length === 0, orphans.length ? orphans.join(',') : '');
  if (orphans.length) lines.push('[FAIL] 孤儿套件（在 regression/local/ 里但从没被 run.cjs 跑过、也不在登记表）: ' + orphans.join(','));

  /* ---- 登记表条目数上限：防止把难跑的一律登记成 prewrite 绕过执行 ---- */
  const MAX = Number(reg.maxEntries || 0);
  pass('登记表有 maxEntries 且条目数未超', MAX > 0 && entries.length <= MAX,
    'entries=' + entries.length + ' maxEntries=' + MAX);

  /* ---- 反向：每条登记必须真实、未注册、内容站得住 ---- */
  const stale = [];
  const ghost = [];
  const thin = [];
  const unanchored = [];
  const badStatus = [];
  const badReading = [];
  const silentRed = [];

  entries.forEach(function (e) {
    const file = String((e && e.file) || '');
    const name = file.replace(/\.cjs$/, '');
    const abs = path.join(LOCAL_DIR, file);
    if (!file || !fs.existsSync(abs)) { ghost.push(file || '(空 file)'); return; }
    if (regd[name]) { stale.push(file); return; }

    if (STATUS.indexOf(e.status) < 0) badStatus.push(file + '(' + e.status + ')');
    if (READING.indexOf(e.reading) < 0) badReading.push(file + '(' + e.reading + ')');

    const why = String(e.why || '');
    if (why.length < 20 || /^NA\(/.test(why) || why.indexOf('NA(') >= 0) thin.push(file);

    /* 证据锚：必须在该文件正文里逐字命中。防「理由编好了但文件早改了」——存在性检查抓不住这个。 */
    const src = fs.readFileSync(abs, 'utf8');
    const ev = String(e.evidence || '');
    if (ev.length < 6 || src.indexOf(ev) < 0) unanchored.push(file);

    /* fixture 是「非套件」的唯一出口，必须真是夹具/数据件，不许拿它当逃生门。
       两道：①证据/理由里得认得出夹具身份；②文件本身不能有 run 导出——
       有 run 就是能跑的套件，标 fixture 等于给自己开免跑口子。 */
    if (e.status === 'fixture') {
      if (!FIXTURE_HINT.test(ev + ' ' + why)) unanchored.push(file + '(fixture 无夹具证据)');
      if (HAS_RUN.test(src)) unanchored.push(file + '(fixture 但有 run 导出)');
    }

    /* 红与读不出不得静默：必须有 redSince + disposition，且处置不能是空话 */
    if (e.reading === 'red' || e.reading === 'unreadable') {
      const since = String(e.redSince || '');
      const disp = String(e.disposition || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || disp.length < 20 || disp.indexOf('NA(') >= 0) silentRed.push(file);
    }
    /* n/a 只许给非套件；有 run 导出的件标 n/a 就是逃 */
    if (e.reading === 'n/a' && e.status !== 'fixture') badReading.push(file + '(n/a 但 status≠fixture)');
  });

  pass('登记表无僵尸条目（文件都真在）', ghost.length === 0, ghost.join(','));
  pass('登记表无过期条目（已注册的该删）', stale.length === 0, stale.join(','));
  pass('登记表 status 全合法', badStatus.length === 0, badStatus.join(','));
  pass('登记表 reading 全合法且 n/a 仅限 fixture', badReading.length === 0, badReading.join(','));
  pass('登记表理由非空且非占位', thin.length === 0, thin.join(','));
  pass('登记表证据能在该文件正文逐字命中', unanchored.length === 0, unanchored.join(','));
  pass('红／读不出的登记件都写明了 redSince 与处置', silentRed.length === 0, silentRed.join(','));

  /* ---- 反锁：两条「坏形态不许出现」，与上面的正向判据互为独立线 ----
     ① NA(…) 在本仓是「第三态」标记（见 §4.2-676 一族），绝不许当留白用——
        真出现就说明有人拿它填了「还没查」的洞，那正是本表最该拒绝的东西。
     ② 空 file 字段会让僵尸条目检查把一条无效登记当有效过掉。 */
  pass('反锁：登记表不得用 NA(…) 留白', !/NA\([^)]*\)/.test(regSrc));
  pass('反锁：登记表不得出现空的 file 字段', !/"file":\s*""/.test(regSrc));

  /* ---- 红面分类口径必须与本闸同源（AGENTS.md §27：退役/预写红不上送、自决分类）----
     统计器把红拆成「意外／计划内」，计划内的凭据就是本表 status+redSince+disposition。
     两把尺若漂移，会出现「本闸放行、统计器报意外红」的假红。锁三件：
     ① 统计器只认 retired/prewrite 两态；② 证据门槛与本闸 :136 同形（日期 + ≥20 字 + 无 NA）；
     ③ 登记表读不到/坏 JSON 时 fail-safe（把红全算意外、--gate 挡门），不许静默放行。 */
  const statsRel = path.join(ROOT, 'scripts', 'tenonrail-suite-stats.cjs');
  const statsSrc = fs.readFileSync(statsRel, 'utf8');
  const gateOk = /e\.status\s*!==\s*'retired'\s*&&\s*e\.status\s*!==\s*'prewrite'/.test(statsSrc)
    && /disp\.length\s*<\s*20/.test(statsSrc)
    && /disp\.indexOf\('NA\('\)/.test(statsSrc)
    && /regInfo\.ok\s*\?\s*''\s*:\s*'/.test(statsSrc)
    && /unexpectedN\s*\|\|\s*err\.length\s*\|\|\s*!regInfo\.ok/.test(statsSrc);
  pass('红面分类：统计器只认 retired/prewrite，门槛同本闸，读不到表 fail-safe', gateOk);

  /* ---- 意图锁的历史取回豁免必须是「字节相同才认」 ----
     2026-11-17 热更方案档从 f31dde57a^ 原样取回，git 记为 A，整份被当本笔撰稿逼补意图出处。
     stroke-discipline 按既有 R100 原则加了 restoredFromHistory()。这里锁两条：逐字比对历史 blob、
     只作用于 A 态；摘掉任一都该红（变异已证）。 */
  const strokeRel = path.join(LOCAL_DIR, 'stroke-discipline.cjs');
  const strokeSrc = fs.readFileSync(strokeRel, 'utf8');
  const restoreOk = /blob\s*===\s*now/.test(strokeSrc)
    && /restoredFromHistory\(root, rel\)/.test(strokeSrc)
    && /\^A\/\.test\(String\(parts\[0\]\)\.trim\(\)\).*restoredFromHistory/.test(strokeSrc);
  pass('意图锁：历史取回豁免逐字比对且只认 A 态', restoreOk);

  /* ---- 反锁：头注不许声明与常量相反的相位 ----
     2026-11-17 实证：follow-read-source-chain 的头注写着「本件断言的是缺陷现场仍在（phase=before）」，
     件内代码是 `const PHASE = 'after'`，于是清册按头注把它登记成「方案已开刀而锁件仍报现场」
     的矛盾件，白挂一拍待核——产品、套件都没问题，坏的只有头注那一行字。
     让人「读头注判断相位」这个习惯本身就是病灶，所以从根上掐掉：要讲相位就指向常量。

     三条口径都是踩过坑才收窄的（2026-11-17 第二版实测）：
       ① 常量大小写两种拼写都认——ota-loaded-evidence 写的是小写 `const phase = 'after';`，
          第一版只认大写 PHASE，同一颗雷从底下溜过去了；
       ② 先把头注里的 `const PHASE = 'x';` 指路话剥掉再判——不剥的话「相位见后面
          `const PHASE = 'after';`」这种正确写法反而被打红（第一版就误伤了 follow-read 自己）；
       ③ 只判**相反档**，且必须锚到「本件／本锁件／本套件／当前相位」。放宽到「头注里出现
          phase=xxx 就红」会一次误伤 13 把——它们写的是「三态：写稿期（phase='before'）…
          落刀后翻 after」这类**批次约定说明**，不是在声明本件相位。重复声明档也砍掉：
          它自己会退化——今天写对、明天翻面，就变成相反档被本档抓住。 */
  const phaseClaim = [];
  diskNames.forEach(function (n) {
    const src = fs.readFileSync(path.join(LOCAL_DIR, n + '.cjs'), 'utf8');
    const m = /const\s+(PHASE|phase)\s*=\s*'(before|after)'\s*;/.exec(src);
    if (!m) return;
    const val = m[2];
    const head = src.split(/\r?\n/).slice(0, 40).join('\n')
      .replace(/const\s+(?:PHASE|phase)\s*=\s*'[^']*'\s*;?/gi, '');
    const claim = /(?:本件|本锁件|本套件|当前相位)[^。\n]{0,30}?phase\s*=\s*['"]?(before|after)/i.exec(head)
      || /相位：\s*['"]?(before|after)/i.exec(head);
    if (!claim) return;
    if (claim[1].toLowerCase() !== val) phaseClaim.push(n + '(头注写 ' + claim[1] + '，' + m[1] + ' 是 ' + val + ')');
  });
  pass('反锁：头注不许声明与常量相反的相位（大小写拼写都认，要讲相位就指向常量）',
    phaseClaim.length === 0, phaseClaim.join(','));

  /* ---- 读数快照说明（不进 ok）：让人知道 reading 是快照、怎么复核 ---- */
  const snap = entries.filter(function (e) { return e.reading === 'red' || e.reading === 'unreadable'; })
    .map(function (e) { return e.file.replace(/\.cjs$/, ''); });
  if (snap.length) {
    lines.push('[OK] 登记在案的红／读不出 ' + snap.length + ' 把：' + snap.join(',')
      + '（reading 是 ' + String(reg.snapshotAt || '登记当日') + ' 快照，复核：node scripts/tenonrail-suite-stats.cjs --only=' + snap.join(',') + '）');
  }

  /* 主干文件覆盖闸（2026-11-25 发版缩包实证第一步）：
     收口图纸 §主干 的文件是跨块/底座，发版若按改动面缩包，必须有套件 reads 认领它，
     否则它成"孤儿"走域兜底——域兜底选中的套件并不核它（实测 tenonrailContentOverlay：
     ship-spec-lock 真读它却没登记 reads，缩包恰好不选那把）。
     钉住：主干表每个文件至少一把套件 reads 命中。零命中即红，不许靠"某判据其实读了"辩解。 */
  (function () {
    const closeSrc = read('docs/02-在途-鲁班锁-收口总图纸-2026-11-19.md');
    if (!closeSrc) return;
    const sec = (closeSrc.match(/## 主干([\s\S]*?)(?=\n## )/) || [])[1] || '';
    const files = [];
    sec.split(/\r?\n/).forEach(function (line) {
      if (!/^\|/.test(line)) return;
      (line.match(/`((?:content|api|includes|mobile)\/[^`:]+)`/g) || []).forEach(function (x) {
        const f = x.slice(1, -1);
        if (files.indexOf(f) < 0) files.push(f);
      });
    });
    let labels = {};
    try {
      labels = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/suite-labels.json'), 'utf8'));
    } catch (e) { /* 读不到就当零覆盖，如实红 */ }
    const gaps = files.filter(function (f) {
      return !Object.keys(labels).some(function (k) {
        return ((labels[k] && labels[k].reads) || []).some(function (r) { return r.indexOf(f) >= 0; });
      });
    });
    pass('主干文件都有套件 reads 认领（发版缩包不漏挡的前提）',
      files.length > 0 && gaps.length === 0,
      gaps.length ? '零覆盖：' + gaps.join(', ') : 'n=' + files.length);
  })();

  /* 2026-11-26 套件管理器连带核：ci-subset 的 incloud/localOnly 与 suite-labels 的 always 必须一致。
     病灶：预写套件迁 localOnly 后 labels 还留 always:true ⇒ clean 照样跑它、发版红。
     registerLabel 已改成写时就双向校正；这条判据兜底防回退（闸只兜底，不靠它纠正）。 */
  (function () {
    let sub = {}, lbl = {};
    try { sub = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/ci-subset.json'), 'utf8')); } catch (e) { return; }
    try { lbl = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/suite-labels.json'), 'utf8')); } catch (e) { return; }
    const bad = [];
    (sub.localOnly || []).forEach(function (x) {
      const n = typeof x === 'string' ? x : (x.file || x.path || '');
      const base = path.basename(n, '.cjs');
      ['local/' + base, base].forEach(function (k) {
        if (lbl[k] && lbl[k].always === true) bad.push(k);
      });
    });
    (sub.incloud || []).forEach(function (n) {
      const base = path.basename(String(n), '.cjs');
      ['local/' + base, base].forEach(function (k) {
        if (lbl[k] && lbl[k].always === false) bad.push(k);
      });
    });
    pass('登记迁移连带：localOnly 的 always=false、incloud 的 always=true（套件管理器口径）',
      bad.length === 0, bad.length ? '不一致：' + bad.slice(0, 5).join(', ') : '');
  })();

  return { ok: ok, lines: lines };
}

module.exports = { name: 'suite-registry-cover', run };
