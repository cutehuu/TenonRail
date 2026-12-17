'use strict';
/**
 * tenonrail-probe-contract · 探针合同抽取（判据只住这一件）
 * （docs/鲁班锁-真正确性检查实施方案.md 刀 A）
 *
 * 为什么要有这件：2026-10-15 那份 89 项全量审查查的是「源码单点写错」，
 * 而近半小时排障抓到的全是「代码自洽，但它实现的规定/期望/时机是错的」——
 * 这类毛病的总体只能由机器数出来：全仓 accept 调用点的 reason / persist / key /
 * 写死的期望值。CLI（audit / lifecycle / scan）与本仓预写闸都转调这里，不许出现第二份抽取判据（§4.2-634）。
 *
 * 抽取根只有两把，缺一就不叫全量（§已拍板 第 8 条）：content/js 与 content/player-shell。
 */
const fs = require('fs');
const path = require('path');

const SCAN_ROOTS = ['content/js', 'content/player-shell'];
const NUM_RE = /(?:!==|===|>|<|>=|<=)\s*(-?\d+(?:\.\d+)?)/g;
const REASON_RE = /reason\s*[:=]\s*'([a-z0-9][\w.-]*)'/g;
const PERSIST_RE = /persist\s*:\s*(true|false|1|0)/;
const PROBE_RE = /\.accept\(\s*'([\w.-]+)'/;

function walk(dir, root, out) {
  const abs = path.join(root, dir.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return out;
  fs.readdirSync(abs, { withFileTypes: true }).forEach(function (e) {
    const rel = dir + '/' + e.name;
    if (e.isDirectory()) walk(rel, root, out);
    else if (/\.js$/.test(e.name)) out.push(rel);
  });
  return out;
}

/** 从某个 reason 命中点往上/下找最近的 accept('probe' 与 persist 开关 */
function contextOf(lines, idx) {
  let probe = '';
  let persist = '';
  for (let i = idx; i >= 0 && i > idx - 30; i--) {
    const m = lines[i].match(PROBE_RE);
    if (m) { probe = m[1]; break; }
  }
  for (let i = idx; i < lines.length && i < idx + 12; i++) {
    const m = lines[i].match(PERSIST_RE);
    if (m) { persist = (/^true$|^1$/.test(m[1]) ? 'true' : 'false'); break; }
  }
  return { probe: probe, persist: persist };
}

/** 全量抽取：每条 reason 一个合同条目 */
function extractProbeContracts(root) {
  const rows = [];
  SCAN_ROOTS.forEach(function (dir) {
    walk(dir, root, []).forEach(function (rel) {
      const src = fs.readFileSync(path.join(root, rel.replace(/\//g, path.sep)), 'utf8');
      const lines = src.split(/\r?\n/);
      lines.forEach(function (ln, i) {
        REASON_RE.lastIndex = 0;
        let m;
        const found = [];
        while ((m = REASON_RE.exec(ln))) found.push(m[1]);
        // 三元与条件赋值里的 reason 字面也得抽：`reason: ok ? 'slow' : 'work-fail'`、`reason: x ? 'added' : 'eng-lag'`
        // 漏这一形，tid-mis / work-fail / eng-lag 这类最关键的误报词就根本进不了总体（写方案时以为「全量」其实是「全引号形」）
        const tm = ln.match(/reason\s*[:=][^;\n]*\?[^;\n]*/g) || [];
        tm.forEach(function (chunk) {
          (chunk.match(/'([a-z0-9][\w.-]*)'/g) || []).forEach(function (q) {
            const v = q.replace(/'/g, '');
            if (/^[a-z0-9][\w.-]*$/.test(v)) found.push(v);
          });
        });
        found.forEach(function (reason) {
          const ctx = contextOf(lines, i);
          rows.push({
            reason: reason,
            probe: ctx.probe,
            persist: ctx.persist,
            file: rel,
            line: i + 1,
            key: (function () {
              for (let j = i; j < lines.length && j < i + 12; j++) {
                const km = lines[j].match(/key\s*:\s*([^,\n]+)/);
                if (km) return km[1].trim();
              }
              return '';
            })(),
          });
        });
      });
    });
  });
  return rows;
}

/** 硬期望值：代码里写死的比较右值（合同差集的输入） */
function extractHardExpectations(root) {
  const out = [];
  SCAN_ROOTS.forEach(function (dir) {
    walk(dir, root, []).forEach(function (rel) {
      const src = fs.readFileSync(path.join(root, rel.replace(/\//g, path.sep)), 'utf8');
      src.split(/\r?\n/).forEach(function (ln, i) {
        if (!/st\.|Number\(|Math\.abs\(|state\.|extra\.|info\./.test(ln)) return;
        if (/three|vendor|\.min\.js/.test(rel)) return;
        NUM_RE.lastIndex = 0;
        let m;
        while ((m = NUM_RE.exec(ln))) {
          const v = m[1];
          if (/^-?\d$/.test(v)) continue;             // 0/1 与 -1 这类布尔位、哨兵值不当合同
          if (v === '-1') continue;                  // indexOf 哨兵，不是规格值
          if (/^20\d\d/.test(v)) continue;           // 年份
          out.push({ file: rel, line: i + 1, value: v, expr: ln.trim().slice(0, 160) });
        }
      });
    });
  });
  return out;
}

/** 语义分类：成功/兜底/过渡态的词形（只作候选，最终判定归人） */
function classifyReason(r) {
  const s = String(r || '');
  if (/(fail|missing|denied|reject|empty|short|not-|no-|bad|stuck|leak|timeout|mis|overflow)/.test(s)) return '故障态';
  if (/(^|-)ok($|-)|^ok$|applied|painted|shown|opened|closed|ready|stable|saved|stored|aligned/.test(s)) return '成功态';
  if (/^(added|cache|local|prefetch|same|skip|skip-|hold|keep|hint|queued|latest|once)$|^skip-|^-local$|^prefetch-/.test(s)) return '本机或兜底';
  if (/(stale|lag|pending|transition|cut|inflight|warm)/.test(s)) return '过渡态';
  if (/(fail|missing|denied|reject|empty|short|not-|no-|bad|stuck|leak|timeout|mis)/.test(s)) return '故障态';
  return '未分类';
}

/** 行为表与规范：合同源（本件只读，不改） */
function loadContracts(root) {
  const behavior = fs.readFileSync(require('./tenonrail-paths.cjs').behaviorTablePath(root), 'utf8');
  const specPath = path.join(root, 'docs/鲁班锁-实施方案标准规范.md');
  const spec = fs.existsSync(specPath) ? fs.readFileSync(specPath, 'utf8') : '';
  const nums = {};
  (behavior.match(/\d+(?:\.\d+)?/g) || []).forEach(function (n) { nums[n] = 1; });
  const reasonWords = {};
  (behavior.match(/[a-z][a-z0-9._-]{3,}/g) || []).forEach(function (w) { reasonWords[w] = 1; });
  (spec.match(/[a-z][a-z0-9._-]{3,}/g) || []).forEach(function (w) { reasonWords[w] = 1; });
  return { nums: nums, reasonWords: reasonWords, behaviorLines: behavior.split(/\r?\n/).length };
}

function scanRoots() {
  return SCAN_ROOTS.slice();
}

/* ---- 入库真相：读现网自己声明的名单，不另立第二份名单（§4.2-634） ---- */

const CRASHLOG_REL = 'content/js/tenonrailCrashLog.js';
const NOISE_PHP_REL = 'includes/tenonrail_crash_log_noise.php';

/** 现网 acceptLevel 的噪声串（warn ⇒ 不进维修单） */
function noiseReasons(root) {
  const src = fs.readFileSync(path.join(root, CRASHLOG_REL), 'utf8');
  const m = src.match(/var noise = \{\};\s*\r?\n\s*'([^']+)'\.split\(' '\)/);
  return m ? m[1].split(' ') : null;
}

/** 现网 accept() 的三条早退 reason（不入库） */
function earlyReturnReasons(root) {
  const src = fs.readFileSync(path.join(root, CRASHLOG_REL), 'utf8');
  const line = (src.match(/if \(reason === '[\w-]+'(?: \|\| reason === '[\w-]+')*\) \{/) || [''])[0];
  return (line.match(/'([\w-]+)'/g) || []).map(function (s) { return s.replace(/'/g, ''); });
}

/** PHP 侧同一份噪声串（显示层分流；与 JS 侧各存一份 ⇒ 会漂） */
function noiseReasonsPhp(root) {
  const abs = path.join(root, NOISE_PHP_REL);
  if (!fs.existsSync(abs)) return null;
  const m = fs.readFileSync(abs, 'utf8').match(/return '([^ ](?:[^']*)?)';/);
  return m ? m[1].split(/\s+/) : null;
}

/** 名单层：这条 reason 按现网噪声表与早退表算不算故障日志（通道与调用点声明另由 persistRoute 判） */
function wouldPersist(root, reason) {
  const noise = noiseReasons(root) || [];
  const early = earlyReturnReasons(root) || [];
  const r = String(reason || '').toLowerCase();
  if (!r || r === '空' || r === 'tick') return false;
  if (early.indexOf(r) >= 0) return false;
  if (noise.indexOf(r) >= 0) return false;
  return true;
}

/**
 * 上报走的是哪条通道（判据现网 `accept()` 本体，不在本件另立名单）。
 * `accept()` 在 `probeId` 以 `follow-read.` 开头时走 `postFollowProbe()`（POST `api/follow-read/probe.php`）后直接 return，
 * 只有那条 fetch 失败或在 try 外抛错才兜底回 `persist()` ⇒ 这批 reason 的「崩溃表里有/没有」都不代表故障：
 * 只按噪声名单判会两头错——入库榜把它当「成功也进维修单」，沉默榜把它当「有调用点却 0 行」。
 * 返回：崩溃表 / follow通道 / 不入库
 */
function persistRoute(root, reason, probe, persistField) {
  if (String(probe || '').indexOf('follow-read.') === 0) return 'follow通道';
  // 调用点声明 persist: false ⇒ 门在 content/js/tenonrailCrashLog.js 的 persist(item) 里，本笔起真生效
  if (String(persistField || '') === 'false') return '不入库';
  return wouldPersist(root, reason) ? '崩溃表' : '不入库';
}

/** 孪生表漂移：JS 与 PHP 两份噪声词表的差集（今天相同＝绿；哪天单边改就红） */
function noiseTwinDrift(root) {
  const a = noiseReasons(root);
  const b = noiseReasonsPhp(root);
  if (!a || !b) return { ok: false, why: '判据缺席（读不到噪声串）', onlyJs: [], onlyPhp: [] };
  const sa = {}, sb = {};
  a.forEach(function (x) { sa[x] = 1; });
  b.forEach(function (x) { sb[x] = 1; });
  const onlyJs = a.filter(function (x) { return !sb[x]; });
  const onlyPhp = b.filter(function (x) { return !sa[x]; });
  return { ok: !onlyJs.length && !onlyPhp.length, onlyJs: onlyJs, onlyPhp: onlyPhp, countJs: a.length, countPhp: b.length };
}

module.exports = {
  SCAN_ROOTS: SCAN_ROOTS,
  CRASHLOG_REL: CRASHLOG_REL,
  NOISE_PHP_REL: NOISE_PHP_REL,
  scanRoots: scanRoots,
  walk: walk,
  extractProbeContracts: extractProbeContracts,
  extractHardExpectations: extractHardExpectations,
  classifyReason: classifyReason,
  loadContracts: loadContracts,
  noiseReasons: noiseReasons,
  noiseReasonsPhp: noiseReasonsPhp,
  earlyReturnReasons: earlyReturnReasons,
  wouldPersist: wouldPersist,
  persistRoute: persistRoute,
  noiseTwinDrift: noiseTwinDrift,
};
