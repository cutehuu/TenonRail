/* 2026-10-29 退役：契约针对历史当轮，现网已演进；按规范 §4.2-671 只标不删体。 */
'use strict';
/**
 * 生命周期四列账本（8 组共享态：先正名、再落账、再上锁）· 锁件
 * （docs/鲁班锁-生命周期四列账本实施方案.md，纯闸刀 0 产品码）
 *
 * 三态：写稿期（phase='before'）目标锁现红——账件不存在、三组旧界定与三个读写分类反例都真在码里；
 *   2026-10-19 落刀已翻 'after'（L1-L6 全落、账件 8 行、盖章 19g 与 §4.2-675 同笔）；before 枝仍留在文件里当反查证据（翻回 before 即整批该红）。
 *   契约锁任何时候真读现网（转调 tenonrail-probe-lifecycle 的 scanLifecycle/readLedger/rankLifecycleMissing，不自建第二份名单）；
 *   落刀后翻 phase='after'，同一批断言转正锁：账件 8 行四列齐、引文按**内容锚**核（不按行号核）。
 *
 * 活路标改 docs/鲁班锁-实施方案标准规范.md 动作 规范规则至
 * 活路标改 regression/local/lifecycle-ledger.cjs 动作 lifecycle-ledger
 * 活路标改 scripts/tenonrail-probe-lifecycle.cjs 动作 GATE_READS
 * 活路标改 scripts/tenonrail-probe-lifecycle.cjs 动作 scanLifecycle
 * 活路标改 scripts/tenonrail-probe-lifecycle.cjs 动作 lastAuth
 * 活路标改 scripts/tenonrail-probe-lifecycle.cjs 动作 signedUrlStillFresh
 * 活路标改 scripts/tenonrail-probe-lifecycle.cjs 动作 像读取
 * 活路标改 scripts/tenonrail-probe-lifecycle.cjs 动作 谁写
 * 活路标改 scripts/tenonrail-probe-lifecycle.cjs 动作 readLedger
 *
 * 反锁镜像（与方案 §逻辑链／§实现细节／§自测回归 逐字节同）：
 *   !/\{ re: \/localStorage\|sessionStorage\//
 *   !/名: 'lastAuth\.abort', 说: '鉴权取消旗：置位后谁复位'/
 *   !/if \(!fs\.existsSync\(abs\)\) return \{ ok: true/
 *   !/像读取[\s\S]{0,80}谁写/
 *   !/"谁写":\s*"待填"/
 *   !/规范规则至：2026-10-19a。/
 * 防：把 236 处无关特性缓存当成一个「本机缓存」共享态
 * 防：把四个不同对象的同名 abort 字段填进一行账
 * 防：账件缺席时锁件判绿（readLedger 返回 [] 被当"没缺列"）
 * 防：拿读写启发式的输出当账件的「谁写」列
 * 防：账件留「待填」占位当已落账
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const ROOT = repoRoot();
const PLAN_REL = 'docs/鲁班锁-生命周期四列账本实施方案.md';
const LIFE_REL = 'scripts/tenonrail-probe-lifecycle.cjs';
const SPEC_REL = 'docs/鲁班锁-实施方案标准规范.md';
const phase = 'after';

const life = require('../../scripts/tenonrail-probe-lifecycle.cjs');
const LEDGER_ABS = path.join(ROOT, life.LEDGER_REL.replace(/\//g, path.sep));
const COLS = ['谁写', '何时清', '窗口内读到什么', '成功路径会不会清'];

const FORBIDS = [
  "!/\\{ re: \\/localStorage\\|sessionStorage\\//",
  "!/名: 'lastAuth\\.abort', 说: '鉴权取消旗：置位后谁复位'/",
  "!/if \\(!fs\\.existsSync\\(abs\\)\\) return \\{ ok: true/",
  "!/像读取[\\s\\S]{0,80}谁写/",
  "!/\"谁写\":\\s*\"待填\"/",
  "!/规范规则至：2026-10-19a。/",
];
const ACTS = [
  'GATE_READS', 'scanLifecycle', 'readLedger', 'rankLifecycleMissing', 'LEDGER_REL',
  'lastAuth', 'signedUrlStillFresh', '像读取', 'isWriteOf', '谁写', '何时清',
  '窗口内读到什么', '成功路径会不会清', '规范规则至', 'lifecycle-ledger', '本机缓存',
  '内容锚', '待填', 'resolveInflight', '_loadWantId', '_cutPending', 'playback_url',
  '_audioExpiresAt', '同名不同物', '谓词',
];
const FILES = [
  'scripts/tenonrail-probe-lifecycle.cjs', 'scripts/tenonrail-correctness-scan.cjs',
  'scripts/lib/tenonrail-probe-contract.cjs', 'regression/local/lifecycle-ledger.cjs',
  'docs/鲁班锁-实施方案标准规范.md', 'docs/鲁班锁-真正确性检查实施方案.md',
  'content/js/tenonrailAudioAccess.js', 'content/js/tenonrailAudioAccessFresh.js',
  'content/js/tenonrailLoadCut.js', 'content/js/tenonrailCutAlign.js', 'content/js/tenonrailCutTimeStale.js',
  'content/js/tenonrailPlayBindTrack.js', 'content/js/tenonrailPrefetchArm.js', 'content/js/tenonrailAbortFetch.js',
  'content/js/home/home-recommend.js', 'content/player-shell/nativePlaylistSeek.js',
  'content/player-shell/playerCore.js', 'content/js/vipIntroModule.js', PLAN_REL,
];

// 三个读写分类反例（落刀后必须判对；写稿期必须判错＝目标锁该红）
const COUNTER = [
  { file: 'content/js/tenonrailCutAlign.js', line: 102, 组: '_loadWantId', 该: '读' },
  { file: 'content/js/tenonrailCutTimeStale.js', line: 40, 组: '_cutPending', 该: '读' },
  { file: 'content/js/tenonrailAudioAccess.js', line: 99, 组: 'resolveInflight', 该: '不算点位（行尾注释）' },
];

function read(rel) {
  const abs = path.join(baseFor(ROOT, String(rel).replace(/\//g, path.sep)), String(rel).replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function count(src, re) { return (String(src).match(re) || []).length; }
/** 盖章只许 ≥ 判：等值锁会被下一把抬章的刀撞红（⑦/⑧/承袭表闸三次实测），本刀落刀前也不拿它当刻度 */
function stampAtLeast(specText, day, letter) {
  const m = /^规范规则至：(\d{4}-\d{2}-\d{2})([a-z]*)。/m.exec(String(specText || ''));
  if (!m) return false;
  if (m[1] !== day) return m[1] > day;
  return String(m[2] || '') >= letter;
}

/** 从账件一列里抽 `路径:行号` + 反引号原文；按**内容锚**核：原文此刻仍在该文件里即绿（行号漂移不假红） */
function citeRows(rows) {
  const out = [];
  rows.forEach(function (r) {
    COLS.forEach(function (c) {
      const txt = String(r[c] || '');
      const cites = txt.match(/(?:content|scripts|docs|api|includes|regression)\/[\w./\u4e00-\u9fff-]+\.(?:js|cjs|php|md|jsonl):(\d+)/g) || [];
      const ticks = txt.match(/`([^`]{6,200})`/g) || [];
      cites.forEach(function (ci) {
        const file = ci.replace(/:\d+$/, '');
        out.push({ 名: r.名, 列: c, file: file, cite: ci, tick: ticks.length ? ticks[0].slice(1, -1) : '' });
      });
    });
  });
  return out;
}
function citesOk(rows) {
  const cs = citeRows(rows);
  if (!cs.length) return { ok: false, why: '账件四列里一处 路径:行号 都没有＝没有证据' };
  const bad = cs.filter(function (c) {
    const src = read(c.file);
    if (!src) return true;
    return c.tick ? src.indexOf(c.tick) < 0 : false;
  });
  return { ok: bad.length === 0, why: bad.slice(0, 3).map(function (c) { return c.名 + '/' + c.列 + ' → ' + c.cite; }).join(' , '), n: cs.length };
}
function colsOk(rows) {
  return rows.length > 0 && rows.every(function (r) {
    return COLS.every(function (c) {
      const v = String(r[c] || '').trim();
      return v.length > 0 && !/待填|待核/.test(v);
    });
  });
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const plan = read(PLAN_REL);
  const own = read('regression/local/lifecycle-ledger.cjs');
  const lifeSrc = read(LIFE_REL);
  const spec = read(SPEC_REL);
  const rows = life.readLedger();
  const byName = {};
  rows.forEach(function (r) { byName[r.名] = r; });
  const rank = life.rankLifecycleMissing();

  // ---- 契约：判据面与文件面（任何时候真读，不写死结论）----
  pass('契约：方案在盘、纯闸刀（产品清单写「无」）、闸清单点名 4 件',
    /生命周期四列账本/.test(plan)
      && /本刀产品文件清单：无（纯闸刀）/.test(plan)
      && (plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1].split('、').length === 4);
  pass('契约：账件路径与四列名转调扫描器已钉死的那份（不另立第二份）',
    /const LEDGER_REL = 'docs\/plan-exec\/生命周期账\.jsonl';/.test(lifeSrc)
      && COLS.every(function (c) { return lifeSrc.indexOf("'" + c + "'") >= 0; })
      && own.indexOf('life.readLedger()') >= 0 && own.indexOf('life.rankLifecycleMissing()') >= 0);
  pass('契约：GATE_READS 八组、组名即账件主键',
    life.GATE_READS.length === 8
      && count(lifeSrc, /\{ re: \//g) === 8
      && /byName\[r\.名\]/.test(lifeSrc));
  pass('契约：签从不落本机（组说明与现网不符的实测依据）',
    !/localStorage|sessionStorage/.test(read('content/js/tenonrailPrefetchArm.js'))
      && !/localStorage|sessionStorage/.test(read('content/js/tenonrailAudioAccess.js'))
      && /global\.localStorage\.getItem\(CACHE_KEY\)/.test(read('content/js/vipIntroModule.js')));
  pass('契约：共享态的真写入面在现网可读（账件四列要引的就是这些）',
    /SdyStateWrite\.loadWantId\(core, core\._cutNextId\)/.test(read('content/js/tenonrailLoadCut.js'))
      && /SdyStateWrite\.cutPending\(core, core\._usingNative \? 1 : 0\)/.test(read('content/js/tenonrailLoadCut.js'))
      && /SdyStateWrite\.cutPending\(core, 0\)/.test(read('content/js/tenonrailCutAlign.js'))
      && /SdyStateWrite\.cutPending\(core, 0\)/.test(read('content/player-shell/nativePlaylistSeek.js'))
      && /var bag = resolveInflight\[key\] = \{/.test(read('content/js/tenonrailAudioAccess.js'))
      && /SdyStateWrite\.audioExpiresAt\(track, data\.expires_at\)/.test(read('content/js/tenonrailPlayBindTrack.js')));
  pass('契约：resolveInflight 成功与失败两条回调各自删袋（账件「何时清」列须两处都写）',
    count(read('content/js/tenonrailAudioAccess.js'), /if \(resolveInflight\[key\] === bag\) delete resolveInflight\[key\];/g) === 2);
  pass('契约：本刀不碰产品面与他窗在途件（文件面互斥）',
    !/content\//.test((plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1])
      && !/halfhour-open-faults\.cjs|poetry-lyric-break\.cjs/.test((plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1]));

  // ---- 反锁：任何时候都不许出现这些走法 ----
  pass('反锁字面四处同形（逻辑链／实现细节／自测回归／本套件）逐条核',
    FORBIDS.every(function (t) { return plan.indexOf(t) >= 0 && own.indexOf(t.slice(2, t.length - 1)) >= 0; }));
  pass('反锁：锁件不得在账件缺席时判绿',
    !/if \(!fs\.existsSync\(abs\)\) return \{ ok: true/.test(own));
  pass('反锁：账件的「谁写」列不得由读写启发式自动生成',
    !/像读取[\s\S]{0,80}谁写/.test(lifeSrc));
  pass('反锁：账件不得留「待填」占位当已落账',
    !/"谁写":\s*"待填"/.test(fs.existsSync(LEDGER_ABS) ? fs.readFileSync(LEDGER_ABS, 'utf8') : ''));

  // ---- 目标态：三态位 ----
  if (phase === 'before') {
    pass('目标：账件不存在 ⇒ 8 组四列全缺、级别全高（＝本刀未开工）',
      !fs.existsSync(LEDGER_ABS) && rows.length === 0
        && rank.length === 8 && rank.every(function (g) { return g.缺列.length === 4 && g.级别 === '高'; }));
    pass('目标：读写分类三个反例此刻都判错（两处读判成写、一处行尾注释当点位）',
      (function () {
        const sites = life.scanLifecycle();
        return COUNTER.every(function (c) {
          const hit = sites.filter(function (s) { return s.file === c.file && s.line === c.line && s.名 === c.组; });
          return c.该 === '读' ? (hit.length > 0 && hit[0].像读取 === false) : hit.length > 0;
        });
      })());
    pass('目标：三组旧界定仍在（同名不同物／过宽／谓词当状态＝本刀未落刀的现场）',
      lifeSrc.indexOf('{ re: /\\.abort\\b/, 名: \'lastAuth.abort\'') >= 0
        && lifeSrc.indexOf('{ re: /localStorage|sessionStorage/, 名: \'本机缓存\'') >= 0
        && lifeSrc.indexOf('名: \'signedUrlStillFresh\', 说: \'新鲜度门：读的是哪一份状态\'') >= 0
        && /acc\.abort = 1;/.test(read('content/js/tenonrailAbortFetch.js'))
        && /lastAuth\.abort = 0;/.test(read('content/js/tenonrailAudioAccess.js'))
        && /function signedUrlStillFresh\(track\) \{/.test(read('content/js/tenonrailAudioAccessFresh.js')));
    pass('目标：本刀条文未入库（现网最大号还是 §4.2-674＝⑦⑧ 那两把的，没人替本刀落号）',
      /\| 674 \|/.test(spec) && !/\| 675 \|/.test(spec));
    // 盖章是**共享刻度**：把它写成等值锁（`/规范规则至：2026-10-19a。/`）＝每一把抬章的刀都把本刀这条撞红。
    // ⑦ 的 gate-self-hole、⑧ 的 dead-branch-truth、承袭表的 inherit-recheck 三次实测踩过，本轮把 ⑤ 这条也一并换成 ≥ 比较。
    pass('契约：盖章只按 ≥ 判，不当本刀刻度（退档即红、别人抬档不假红）',
      stampAtLeast(spec, '2026-10-19', 'a')
        && stampAtLeast('规范规则至：2026-10-19a。', '2026-10-19', 'a') === true
        && stampAtLeast('规范规则至：2026-10-19f。', '2026-10-19', 'a') === true
        && stampAtLeast('规范规则至：2026-10-20a。', '2026-10-19', 'a') === true
        && stampAtLeast('规范规则至：2026-10-18z。', '2026-10-19', 'a') === false);
  } else {
    pass('目标：账件在盘、8 行、组名与 GATE_READS 逐字相同',
      fs.existsSync(LEDGER_ABS) && rows.length === life.GATE_READS.length
        && life.GATE_READS.every(function (g) { return !!byName[g.名]; }));
    pass('目标：四列逐行非空且不含待填/待核', colsOk(rows));
    pass('目标：每列引的 路径:行号 此刻真存在且该行含所引原文（内容锚，不按行号核）',
      citesOk(rows).ok);
    pass('目标：GATE_READS 每组都有账行（新加共享态未同笔登记即红）',
      rank.every(function (g) { return g.缺列.length === 0 && g.级别 === '低'; }));
    pass('目标：三组已正名（旧界定字面消失、组名主键未动）',
      !/\{ re: \/localStorage\|sessionStorage\//.test(lifeSrc)
        && lifeSrc.indexOf("说: '鉴权取消旗：置位后谁复位'") < 0
        && /谓词/.test(lifeSrc)
        && life.GATE_READS.map(function (g) { return g.名; }).join(',') ===
           ['lastAuth.abort', '_audioExpiresAt', 'signedUrlStillFresh', 'resolveInflight', '_cutPending', 'playback_url', '本机缓存', '_loadWantId'].join(','));
    pass('目标：读写分类三个反例都判对',
      (function () {
        const sites = life.scanLifecycle();
        return COUNTER.every(function (c) {
          const hit = sites.filter(function (s) { return s.file === c.file && s.line === c.line && s.名 === c.组; });
          return c.该 === '读' ? (hit.length > 0 && hit[0].像读取 === true) : hit.length === 0;
        });
      })());
    pass('目标：盖章已抬离 2026-10-19a 且新条文在盘',
      !/规范规则至：2026-10-19a。/.test(spec) && /共享态/.test(spec));
    pass('反向：把一列改成「待填」须红', !colsOk(rows.map(function (r, i) {
      return i === 0 ? Object.assign({}, r, { 谁写: '待填' }) : r;
    })));
    // 反向断言要换掉**第一个**反引号串（锁件拿它当被引原文），追加一条反而不动 ticks[0]＝假反向
    pass('反向：把引文改成不存在的串须红', !citesOk(rows.map(function (r, i) {
      if (i !== 0) return r;
      const hit = /`[^`]{6,200}`/.exec(String(r.谁写));
      if (!hit) return r;
      return Object.assign({}, r, { 谁写: String(r.谁写).slice(0, hit.index) + '`本串绝不在现网 zzq-not-exist`' });
    })).ok);
    pass('反向：删掉一组账行须红（新加共享态漏登记即红）',
      !(function () {
        const drop = rows.slice(1);
        return drop.length === life.GATE_READS.length
          && life.GATE_READS.every(function (g) { return !!drop.filter(function (r) { return r.名 === g.名; })[0]; });
      })());
  }

  // ---- 动作字面与路径（§4.2-174：套件正文须同时含完整相对路径与朴素动作字面）----
  ACTS.forEach(function (tok) { pass('act ' + tok, own.indexOf(tok) >= 0); });
  FILES.forEach(function (rel) {
    pass('path ' + rel, own.indexOf(rel) >= 0 && fs.existsSync(path.join(ROOT, rel.replace(/\//g, path.sep))));
  });

  if (!ok) return { ok: false, lines: lines.concat(['lifecycle-ledger FAIL']) };
  lines.push('lifecycle-ledger suite OK（8 组共享态；当轮实测 点位 '
    + rank.reduce(function (a, g) { return a + g.sites.length; }, 0) + ' 处、账件 '
    + (fs.existsSync(LEDGER_ABS) ? rows.length + ' 行' : '不存在') + '、缺列组 '
    + rank.filter(function (g) { return g.缺列.length; }).length + ' 个）');
  return { ok: true, lines: lines };
}

module.exports = { name: 'lifecycle-ledger', run: run, phase: phase, FORBIDS: FORBIDS, COLS: COLS, GROUP_COUNT: 8 };

if (require.main === module) {
  Promise.resolve(run()).then(function (r) {
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
  });
}
