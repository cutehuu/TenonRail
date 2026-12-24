#!/usr/bin/env node
'use strict';

/**
 * 三审三核 · 问题链与效果读数（判据稿：docs/wip/_drafts/三审三核问题链与效果读数-2026-11-09.md）
 *
 * 设计目的：把「审→改→再审」的收敛做成可机检的**问题链**，而不是六节自述；
 * 把「有没有用」做成可测读数（事前拦截数／事后逃逸数），而不是数章数。
 *
 * 边界（与 §4.2-725 账单面同形，不许破）：
 *  - 只读。不改文件、不 commit、不写锁；--report 只报数，不新增既有闸的红绿判定。
 *  - 只查增量：--since 指定起点，历史笔不追溯（与 §4.2-712「旧刀不追溯」同口径）。
 *  - 坏读数当场红，不写占位值（提速 2.0 ④）。
 *  - --actual 只在夹具态可用（TENONRAIL_REVIEW_CHAIN_FIXTURE=1 或 --self-test），生产路径一律读 git diff，
 *    不许拿手填清单冒充实物面。
 *
 * 用法：
 *   node scripts/tenonrail-review-chain.cjs --report [--since <sha>]
 *   node scripts/tenonrail-review-chain.cjs --check <审结.md> [--since <sha>]
 *   node scripts/tenonrail-review-chain.cjs --review-scope=<任务.json>  不展示旧意见，给独立查漏者的完整范围
 *   node scripts/tenonrail-review-chain.cjs --review-packet=<复审包.json>  核原复审人、旧意见和同例实物
 *   node scripts/tenonrail-review-chain.cjs --self-test
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CLEAN_REL = 'regression/manifests/ci-clean-smoke.json';
const REVIEW_DIR = path.join(ROOT, 'docs', 'wip');
const CHAIN_HEAD = '## 轮次链';
const DECLARE_HEAD = '## 本笔申报面';
const ROUND_ORDER = ['R1', 'R2', 'R3', 'C1', 'C2', 'C3'];
/* 申报面只对账这些前缀；docs/wip 的锁、交接、总账不进集合，避免每笔都要申报一堆台账件。 */
const FACE_RE = /^(scripts|regression|content|api|includes|mobile)\//;
const FIXTURE = process.env.TENONRAIL_REVIEW_CHAIN_FIXTURE === '1';

function toLf(s) { return String(s == null ? '' : s).replace(/\r\n/g, '\n').replace(/\r/g, '\n'); }

function git(args) {
  const r = cp.spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return { status: r.status, out: String(r.stdout || '').trim() };
}

function sectionOf(md, head) {
  const src = toLf(md);
  const at = src.indexOf('\n' + head);
  const start = at < 0 ? (src.indexOf(head) === 0 ? 0 : -1) : at + 1;
  if (start < 0) return '';
  const rest = src.slice(start + head.length);
  const n = rest.search(/\n##\s/);
  return n < 0 ? rest : rest.slice(0, n);
}

function fenceJson(section) {
  const m = /```(?:json)?\s*\n([\s\S]*?)\n```/.exec(toLf(section));
  if (!m) return { ok: false, why: '轮次链节内没有 JSON 围栏' };
  try {
    const j = JSON.parse(m[1]);
    if (!j || !Array.isArray(j.rounds)) return { ok: false, why: '轮次链缺 rounds 数组' };
    return { ok: true, data: j };
  } catch (e) {
    return { ok: false, why: '轮次链 JSON 解析不动：' + e.message };
  }
}

function declaredOf(md) {
  const sec = sectionOf(md, DECLARE_HEAD);
  if (!sec) return null;
  const out = [];
  sec.split('\n').forEach(function (line) {
    const m = /^\s*-\s+`?([^\s`]+)`?\s*$/.exec(line);
    if (m && FACE_RE.test(m[1])) out.push(m[1]);
  });
  return out;
}

/** 实物面：默认读 git diff（只查增量）；夹具态才认 --actual。 */
function actualOf(argv, allowFixture) {
  const at = argv.indexOf('--actual');
  if (at >= 0) {
    if (!allowFixture) return { ok: false, why: '--actual 只在夹具态可用，生产路径必须读 git diff' };
    return { ok: true, files: String(argv[at + 1] || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean) };
  }
  const si = argv.indexOf('--since');
  const since = si >= 0 ? String(argv[si + 1] || '') : 'HEAD~1';
  if (!since || !/^[0-9a-fA-F]{7,40}$|^HEAD~\d+$/.test(since)) {
    return { ok: false, why: '--since 取不到合法的起点提交（不许含糊起点当增量）' };
  }
  /* 三审三核第四刀：右端可有界。不给 --until 时保持第一/二刀的 ..HEAD 语义（CLI --check 不变）。 */
  const ui = argv.indexOf('--until');
  const until = ui >= 0 ? String(argv[ui + 1] || '') : 'HEAD';
  if (ui >= 0 && !/^[0-9a-fA-F]{7,40}$/.test(until)) {
    return { ok: false, why: '--until 取不到合法的右端提交（增量门右端不许无界）' };
  }
  const r = git(['diff', '--name-only', since + '..' + until]);
  if (r.status !== 0) return { ok: false, why: 'git diff 取数失败（exit ' + r.status + '）' };
  return {
    ok: true,
    files: r.out.split('\n').map(function (x) { return x.trim(); }).filter(Boolean),
    since: since,
    until: until
  };
}

/** 判形态：动到 scripts/regression/基线/计数链/产品件＝这笔要进轻量版三审。 */
function faceOf(files) {
  return files.filter(function (f) { return FACE_RE.test(f); });
}

/** 两向差集：实物有而申报没有＝硬红；申报有而实物没有＝WARN（允许申报「落刀才自消」那形）。 */
function faceFails(declared, files) {
  const fails = [];
  const warns = [];
  if (!declared) return { fails: ['缺节：' + DECLARE_HEAD + '（没有申报面无从对账）'], warns: warns };
  const real = files.filter(function (f) { return FACE_RE.test(f); });
  const dset = {};
  declared.forEach(function (d) { dset[d] = 1; });
  const rset = {};
  real.forEach(function (r) { rset[r] = 1; });
  real.forEach(function (r) { if (!dset[r]) fails.push('实物改动未申报：' + r); });
  declared.forEach(function (d) { if (!rset[d]) warns.push('申报面无实物：' + d); });
  return { fails: fails, warns: warns };
}

/** 问题链收敛：上一轮每条 finding 必须由**下一轮** closed 或 escalated；链尾不许留未关闭。 */
function chainFails(chain) {
  const fails = [];
  const rounds = chain.rounds || [];
  if (!rounds.length) return ['轮次链 rounds 为空（零发现也要写轮次与复验命令）'];
  const ids = rounds.map(function (r) { return String(r && r.id || ''); });
  ROUND_ORDER.forEach(function (want, i) {
    if (ids[i] !== want) fails.push('轮次顺序错位：第 ' + (i + 1) + ' 轮应为 ' + want + '，实为 ' + (ids[i] || '缺'));
  });
  let open = [];
  rounds.forEach(function (r, i) {
    const rid = String(r && r.id || '#' + i);
    const findings = Array.isArray(r.findings) ? r.findings : null;
    const closed = Array.isArray(r.closed) ? r.closed.map(String) : [];
    const escalated = Array.isArray(r.escalated) ? r.escalated.map(String) : [];
    const handled = {};
    closed.concat(escalated).forEach(function (x) { handled[x] = 1; });
    const isHandled = function (x) {
      const short = x.slice(x.indexOf('/') + 1);
      return handled[x] === 1 || handled[short] === 1 || handled[rid + '/' + short] === 1;
    };
    const remain = [];
    open.forEach(function (x) {
      if (isHandled(x)) return;
      remain.push(x);
      fails.push(rid + ' 未关闭上一轮的 ' + x);
    });
    open = remain;
    if (!String(r.verify || '').trim()) fails.push(rid + ' 缺 verify 复验命令（零发现也必须写跑了什么）');
    if (r.exit !== 0) fails.push(rid + ' exit=' + String(r.exit) + '（复验没过不许链下去）');
    if (!findings) { fails.push(rid + ' 缺 findings 数组（不许用「已看过」代替记录）'); return; }
    findings.forEach(function (f) {
      const id = String(f && f.id || '');
      if (!id) fails.push(rid + ' 有 finding 缺 id');
      if (!String(f && f.anchor || '').trim()) fails.push(rid + '/' + id + ' 缺 anchor（路径:行号）');
      if (!String(f && f.fix || '').trim()) fails.push(rid + '/' + id + ' 缺 fix');
      if (!String(f && f.verify || '').trim()) fails.push(rid + '/' + id + ' 缺 verify');
      if (f && f.exit !== 0) fails.push(rid + '/' + id + ' exit≠0');
      open.push(rid + '/' + id);
    });
  });
  if (open.length) fails.push('链尾仍有未关闭 ' + open.length + ' 条：' + open.slice(0, 6).join('、'));
  return fails;
}

function checkFile(rel, argv, allowFixture) {
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, String(rel).replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return ['审结取不到：' + rel + '（不写占位绿）'];
  const md = fs.readFileSync(abs, 'utf8');
  const got = fenceJson(sectionOf(md, CHAIN_HEAD));
  const fails = [];
  if (!got.ok) fails.push(got.why);
  else chainFails(got.data).forEach(function (f) { fails.push(f); });
  const real = actualOf(argv, allowFixture);
  if (!real.ok) { fails.push(real.why); return fails; }
  /* 只查增量、只判形态：这笔没动到判据/产品面就不进申报对账，历史笔不追溯。 */
  if (faceOf(real.files).length || FIXTURE || argv.indexOf('--actual') >= 0) {
    faceFails(declaredOf(md), real.files).fails.forEach(function (f) { fails.push(f); });
  }
  return fails;
}

/** 效果读数：事前拦截＝轮次链里 findings 总数；事后逃逸＝最近一份 clean 报告的 fail 数。 */
function effectReadings(cleanOverride, dirOverride) {
  let clean = cleanOverride;
  if (!clean) {
    try { clean = JSON.parse(fs.readFileSync(path.join(ROOT, CLEAN_REL), 'utf8')); }
    catch (e) { return { ok: false, why: 'clean 报告取不到或解析不动（' + CLEAN_REL + '）：' + e.message }; }
  }
  if (!Array.isArray(clean.fail)) return { ok: false, why: 'clean 报告缺 fail 数组（坏读数不许写 0）' };
  if (!/^[0-9a-f]{7,40}$/.test(String(clean.head || ''))) return { ok: false, why: 'clean 报告 head 取不到（报告来源不明）' };
  const dir = dirOverride || REVIEW_DIR;
  let pre = 0;
  let chains = 0;
  let files = [];
  try {
    files = fs.readdirSync(dir).filter(function (f) { return /-review\.md$/.test(f); });
  } catch (e) { return { ok: false, why: '审结目录读不到：' + e.message }; }
  files.forEach(function (f) {
    const md = fs.readFileSync(path.join(dir, f), 'utf8');
    const got = fenceJson(sectionOf(md, CHAIN_HEAD));
    if (!got.ok) return;
    chains += 1;
    (got.data.rounds || []).forEach(function (r) {
      if (Array.isArray(r.findings)) pre += r.findings.length;
    });
  });
  return {
    ok: true,
    pre: pre,
    post: clean.fail.length,
    head: clean.head,
    at: clean.at || '',
    chains: chains,
    reviews: files.length
  };
}

/* 刀数读数（KNIFE-COUNT-READING）：§六 的「下 N 把刀」现读第几把。
   三条口径全部关系化，不钉快照：
     ① 起算点从第一刀稿的「开刀父提交 = HEAD：<sha>」解析，不硬编码 sha（坑 #32）；
     ② 只数 `--diff-filter=A` 首次入库、且落在 `<起算点>..HEAD` 内的 `docs/wip/*-gap3.lock`
        （`--diff-filter=A` 保证「改了已有锁」不计为新刀；区间保证起算点之前的历史锁一个不进）；
     ③ 目标从同一份稿的「下 N 把刀」解析，不写常量 10（§六 改数时读数跟着变）。
   坏读数一律 ok=false + why，绝不返回 n=0 冒充（A22 既有纪律：坏读数不写占位值）。 */
const KNIFE_START_PLAN = 'docs/wip/_drafts/三审三核问题链与效果读数-判据稿-2026-11-09.md';

function knifeCount() {
  let md;
  /* 绝对路径直接用、相对才拼 ROOT：反证夹具会把稿指到仓外临时件（与 planRelOf／planOutside 同口径）。 */
  const planAbs = path.isAbsolute(KNIFE_START_PLAN) ? KNIFE_START_PLAN : path.join(ROOT, KNIFE_START_PLAN);
  try {
    md = fs.readFileSync(planAbs, 'utf8');
  } catch (e) {
    return { ok: false, why: '第一刀判据稿取不到（' + KNIFE_START_PLAN + '）：' + e.message };
  }
  const start = parentSha(md);
  if (!/^[0-9a-fA-F]{7,40}$/.test(start)) {
    return { ok: false, why: '起算点解析不出（第一刀稿缺「开刀父提交 = HEAD：<sha>」）' };
  }
  const tm = /下\s*(\d+)\s*把刀/.exec(md);
  if (!tm) return { ok: false, why: '目标解析不出（第一刀稿 §六 缺「下 N 把刀」）' };
  const target = Number(tm[1]);
  /* core.quotepath=false：git 默认给非 ASCII 路径加引号（中文锁名会被包成 "...\346..."），
     不关掉这一项，前缀过滤会把全部锁甩掉、读成 n=0（实测踩过）。 */
  const r = git(['-c', 'core.quotepath=false', 'log', '--diff-filter=A', '--name-only', '--format=', start + '..HEAD', '--', 'docs/wip/*-gap3.lock']);
  if (r.status !== 0) {
    return { ok: false, why: 'git log 取不到（起算点 ' + String(start).slice(0, 8) + ' 可能不存在）：status=' + r.status };
  }
  const seen = Object.create(null);
  let n = 0;
  String(r.out).split('\n').forEach(function (line) {
    const f = line.trim().replace(/^"/, '').replace(/"$/, '');
    if (!f || f.indexOf('docs/wip/') !== 0) return;
    if (seen[f]) return;
    seen[f] = 1;
    n += 1;
  });
  return { ok: true, start: start, n: n, target: target, why: '' };
}

/** 开刀父提交（稿内「开刀父提交 = HEAD：<sha>」收尾元数据，不是判据条款）。 */
function parentSha(md) {
  const m = /开刀父提交\s*=\s*HEAD[：:]\s*([0-9a-fA-F]{7,40})/.exec(String(md == null ? '' : md));
  return m ? m[1] : '';
}

/** 稿路径归一：绝对/相对都收，统一成仓内 / 分隔路径；仓外一律不给锚。 */
function planRelOf(p) {
  const raw = String(p == null ? '' : p).replace(/\\/g, '/').trim();
  if (!raw) return '';
  const abs = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(ROOT, raw);
  const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
  if (!rel || planOutside(p)) return '';
  return rel;
}

/** 稿路径解析后是否在仓外：os.tmpdir() 里的反证夹具；仓内正式稿恒为 false。 */
function planOutside(p) {
  const raw = String(p == null ? '' : p).replace(/\\/g, '/').trim();
  if (!raw) return false;
  const abs = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(ROOT, raw);
  const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
  return !!rel && (rel === '..' || rel.indexOf('../') === 0 || path.isAbsolute(rel));
}

/**
 * 三审三核第四刀 · 增量门右端锚（判据本体只此一家）。
 * 右端 = 该稿 gap3.lock 入库那一笔（git log --diff-filter=A -1 --format=%H -- <lock>）。
 * 锁按正文 plan=<归一后的稿路径> 匹配，与 tenonrail-knife-postflight.cjs 的 locksFor 同规则，
 * 不从文件名反推，避免第二份命名约定；命中多份/零份都不许含糊当绿。
 */
function planEndSha(planRel) {
  const rel = planRelOf(planRel);
  if (!rel) return { ok: false, why: 'planRel 取不到或不在仓内：增量门右端无锚，不许退回 HEAD' };
  const dir = path.join(ROOT, 'docs', 'wip');
  let hits = [];
  try {
    hits = fs.readdirSync(dir)
      .filter(function (f) { return /-gap3\.lock$/.test(f); })
      .map(function (f) { return 'docs/wip/' + f; })
      .filter(function (f) {
        return fs.readFileSync(path.join(ROOT, f), 'utf8').indexOf('plan=' + rel) >= 0;
      });
  } catch (e) {
    return { ok: false, why: 'gap3 锁目录读不到：' + e.message + '（右端无锚，不许退回 HEAD）' };
  }
  if (!hits.length) return { ok: false, unsigned: true, why: '本刀 gap3 锁尚未入库' };
  if (hits.length !== 1) {
    return { ok: false, why: 'plan=' + rel + ' 命中 ' + hits.length + ' 份 gap3 锁：右端锚不唯一，不许含糊取数' };
  }
  const r = git(['log', '--diff-filter=A', '-1', '--format=%H', '--', hits[0]]);
  const sha = r.status === 0 ? r.out.trim() : '';
  if (!/^[0-9a-f]{40}$/.test(sha)) {
    /* 签锁那一拍：锁已落盘、尚未入库。归「未入库」而非硬错，但 chainSink 的预签态
       仍强制「开刀父提交 == HEAD」；HEAD 一旦越过父提交，照样硬红，窗口不会蒙绿。 */
    return { ok: false, unsigned: true, why: '本刀 gap3 锁已落盘但尚未入库（预签态）' };
  }
  return { ok: true, sha: sha, lockFile: hits[0] };
}

/**
 * 三审三核第二刀 · 判据 sink（判据本体只此一家；tenonrail-plan-gate.cjs 与 tenonrail-knife-postflight.cjs 只转发）。
 * 增量门按节分门，不追溯历史笔（第一刀判据稿 §七）：
 *  - 有独立节「## 轮次链」 ⇒ 核问题链收敛（chainFails）
 *  - 有独立节「## 本笔申报面」 ⇒ 核申报面 ↔ 实物（faceFails）
 *  - 两节都没有 ⇒ enabled:false，零新增红
 * 第四刀：申报面的实物窗口右端**有界**——本刀 gap3.lock 入库笔；后续刀不再污染前刀窗口。
 * fail-closed：钉不到起点／取不到锁入库笔／右端不是父提交后代／右端等于父提交／git diff 退非零
 *   ⇒ 一律硬红，不许退回无界 ..HEAD。唯「预签态」（锁未入库且父提交恰等于 HEAD）允许空窗口。
 * 显式夹具右端只认 opts.until + opts.fixture===true；生产态不 spawn CLI、不认 --actual、不设夹具 env。
 */
function chainSink(md, planRel, opts) {
  const src = String(md == null ? '' : md);
  const chainSec = sectionOf(src, CHAIN_HEAD);
  const declSec = sectionOf(src, DECLARE_HEAD);
  const hasChain = !!chainSec;
  const hasDecl = !!declSec;
  if (!hasChain && !hasDecl) return { enabled: false, fails: [], warns: [] };
  const fails = [];
  const warns = [];
  if (hasChain) {
    const got = fenceJson(chainSec);
    if (!got.ok) fails.push(got.why);
    else chainFails(got.data).forEach(function (f) { fails.push(f); });
  }
  if (hasDecl) {
    const df = [];
    const sha = parentSha(src);
    if (!sha) {
      df.push('申报面缺「开刀父提交 = HEAD：<sha>」：增量起点不明，不许含糊起点当实物面');
    } else {
      const opt = opts || {};
      let until = '';
      let presign = false;
      if (opt.until) {
        if (opt.fixture !== true) df.push('显式右端须带 fixture=true（不许生产态绕过锁锚）');
        else until = String(opt.until);
      } else if (planOutside(planRel)) {
        /* 仓外临时夹具稿没有「本刀 gap3 锁」这一概念：按夹具声明的 <parent>..HEAD 核增量。
           起点必须是 HEAD 的严格祖先，不许含糊起点当增量；仓内正式稿绝不走这条。 */
        const now = git(['rev-parse', 'HEAD']);
        const p = git(['rev-parse', sha]);
        const anc = git(['merge-base', '--is-ancestor', sha, 'HEAD']);
        if (now.status !== 0 || p.status !== 0 || !/^[0-9a-f]{40}$/.test(now.out)
            || anc.status !== 0 || p.out === now.out) {
          df.push('仓外夹具稿：开刀父提交须是 HEAD 的严格祖先（不许含糊起点当增量）');
        } else {
          until = now.out;
        }
      } else {
        const anchor = planEndSha(planRel);
        if (anchor.ok) {
          until = anchor.sha;
        } else if (anchor.unsigned) {
          /* 预签态：本刀尚未落笔。只有父提交恰等于 HEAD 才许空窗口；越过父提交仍无锁 ⇒ 硬红。 */
          const now = git(['rev-parse', 'HEAD']);
          const p = git(['rev-parse', sha]);
          if (now.status !== 0 || p.status !== 0 || !/^[0-9a-f]{40}$/.test(now.out) || now.out !== p.out) {
            df.push('本刀 gap3 锁未入库且 HEAD 已越过开刀父提交：右端无锚，不许退回 ..HEAD 蒙绿');
          } else {
            until = now.out;
            presign = true;
          }
        } else {
          df.push(anchor.why);
        }
      }
      if (until && !/^[0-9a-fA-F]{7,40}$/.test(until)) {
        df.push('增量门右端不是合法提交：' + String(until));
        until = '';
      }
      if (until) {
        const anc = git(['merge-base', '--is-ancestor', sha, until]);
        if (anc.status !== 0) {
          df.push('右端不是开刀父提交的后代（' + sha + '..' + until + '）：不许倒置或无界窗口');
        }
        const pv = git(['rev-parse', sha]);
        if (pv.status === 0 && pv.out === until && !presign) {
          df.push('右端等于开刀父提交：窗口为空不许当绿');
        }
        if (!df.length) {
          const real = actualOf(['--since', sha, '--until', until], false);
          if (!real.ok) df.push(real.why);
          else if (faceOf(real.files).length) {
            faceFails(declaredOf(src), real.files).fails.forEach(function (f) { df.push(f); });
          }
        }
      } else if (!df.length) {
        df.push('增量门右端取不到：申报面对账不许无界');
      }
    }
    df.forEach(function (f) { fails.push(f); });
  }
  return { enabled: true, fails: fails, warns: warns };
}

/** 读数 head 与当前 HEAD 不一致时的 WARN（判据只此一家：--report 与 --check 都从这里取）。 */
function headWarn(cleanHead, nowHead) {
  const a = String(cleanHead || '');
  const b = String(nowHead || '');
  if (!/^[0-9a-f]{7,40}$/.test(a) || !/^[0-9a-f]{7,40}$/.test(b) || a === b) return '';
  return '[WARN] clean 报告 head=' + a.slice(0, 8) + ' ≠ 当前 HEAD=' + b.slice(0, 8)
    + '：该读数只代表那棵树，不是当前 HEAD 的绿灯';
}

/* ——— 纯函数夹具：每例只打中自己，逐例打印，任一失败 exit 2 ——— */
function selfTest() {
  const okChain = {
    rounds: ROUND_ORDER.map(function (id, i) {
      return {
        id: id,
        findings: i === 0 ? [{ id: 'F1', anchor: 'scripts/a.cjs:12', fix: '改成对账式', verify: 'node scripts/x.cjs --check', exit: 0 }] : [],
        closed: i > 0 ? ['F1'] : [],
        escalated: [],
        verify: 'node scripts/tenonrail-impact-subset.cjs --base HEAD~1',
        exit: 0
      };
    })
  };
  const clone = function () { return JSON.parse(JSON.stringify(okChain)); };
  const cases = [
    ['正例：六轮问题链全绿', clone(), []],
    ['删掉 closed 即红', (function () { const c = clone(); c.rounds[1].closed = []; return c; })(), ['未关闭']],
    ['finding 缺 verify 即红', (function () { const c = clone(); delete c.rounds[0].findings[0].verify; return c; })(), ['缺 verify']],
    ['轮次 exit≠0 即红', (function () { const c = clone(); c.rounds[2].exit = 1; return c; })(), ['exit=1']],
    ['轮次顺序错位即红', (function () { const c = clone(); c.rounds[1].id = 'C1'; c.rounds[3].id = 'R2'; return c; })(), ['轮次顺序错位']],
    ['零轮次即红', { rounds: [] }, ['为空']],
    ['零发现但缺复验命令即红', (function () { const c = clone(); c.rounds[5].verify = ''; return c; })(), ['缺 verify']]
  ];
  const faceCases = [
    ['申报面两向对账：实物未申报即红', ['scripts/a.cjs'], ['scripts/a.cjs', 'scripts/b.cjs'], ['实物改动未申报']],
    ['申报面一致即绿', ['scripts/a.cjs', 'scripts/b.cjs'], ['scripts/a.cjs', 'scripts/b.cjs'], []],
    ['申报面缺节即红', null, ['scripts/a.cjs'], ['缺节']],
    ['申报多一件只 WARN 不红', ['scripts/a.cjs', 'scripts/c.cjs'], ['scripts/a.cjs'], []]
  ];
  let bad = 0;
  cases.forEach(function (c) {
    const fails = chainFails(c[1]);
    const hit = c[2].every(function (w) { return fails.some(function (f) { return f.indexOf(w) >= 0; }); });
    const clean = c[2].length === 0 ? fails.length === 0 : hit;
    if (!clean) bad += 1;
    console.log((clean ? '[OK] ' : '[FAIL] ') + c[0] + (clean ? '' : ' ⇒ ' + fails.slice(0, 3).join('；')));
  });
  faceCases.forEach(function (c) {
    const r = faceFails(c[1], c[2]);
    const hit = c[3].every(function (w) { return r.fails.some(function (f) { return f.indexOf(w) >= 0; }); });
    const clean = c[3].length === 0 ? r.fails.length === 0 : hit;
    if (!clean) bad += 1;
    console.log((clean ? '[OK] ' : '[FAIL] ') + c[0] + (clean ? '' : ' ⇒ ' + r.fails.slice(0, 3).join('；')));
  });
  const emptyDir = os.tmpdir();
  const badClean = [
    ['坏读数：clean 缺 fail 数组即红', { head: 'a'.repeat(40) }, 'fail 数组'],
    ['坏读数：clean head 取不到即红', { fail: [] }, 'head 取不到'],
    ['正例：clean 有 fail/head 即能取数', { fail: [], head: 'a'.repeat(40), at: 'fixture' }, '']
  ];
  badClean.forEach(function (c) {
    const r = effectReadings(c[1], emptyDir);
    const hit = c[2] ? (!r.ok && String(r.why).indexOf(c[2]) >= 0) : r.ok;
    if (!hit) bad += 1;
    console.log((hit ? '[OK] ' : '[FAIL] ') + c[0] + (hit ? '' : ' ⇒ ' + JSON.stringify(r)));
  });
  const warnCases = [
    ['clean head 落后 ⇒ 必打 WARN', 'a'.repeat(40), 'b'.repeat(40), true],
    ['clean head 与 HEAD 一致 ⇒ 不打', 'a'.repeat(40), 'a'.repeat(40), false],
    ['head 取不到 ⇒ 不写占位 WARN', '', 'b'.repeat(40), false]
  ];
  warnCases.forEach(function (c) {
    const w = headWarn(c[1], c[2]);
    const hit = c[3] ? (w.indexOf('[WARN]') === 0 && w.indexOf('clean 报告 head') >= 0) : (w === '');
    if (!hit) bad += 1;
    console.log((hit ? '[OK] ' : '[FAIL] ') + c[0] + (hit ? '' : ' ⇒ ' + w));
  });
  const map=require('./tenonrail-intent-map.cjs');
  const basis={project:'p',taskId:'t',version:map.digest('u'),effective:'点击迷你条，整页从距顶部30%同步淡入上升到顶部'};
  const css='.panel-player.open {animation: rise 300ms ease both} @keyframes rise {from {transform:translateY(30vh);opacity:0} to {transform:translateY(0);opacity:1}}';
  const product=after=>({file:'content/player.css',before:'.panel-player.open {opacity:1}',after});
  const check=after=>reviewIntent(basis,[product(after)]);
  const count={...basis,effective:'首页每页显示12条'};
  const badCount=reviewIntent(count,[{file:'content/feed.js',before:'const pageSize = 8;',after:'const pageSize = 21;'}]);
  const frames=[0,.3,.7,1].map((alpha,i)=>({t:i*100,top:300*(1-alpha),alpha,layoutHeight:1000,
    pixels:{frameHash:map.digest(i),title:400-alpha*300,control:990-alpha*300}}));
  const measure=frames=>reviewFrames(basis,{version:basis.version,height:1000,frames});
  const intentCases=[
    ...require('./lib/tenonrail-review-findings.cjs').selfCheck(),
    ...require('./lib/tenonrail-intent-policy.cjs').selfCheck().checks.map(c=>[c.name,c.ok]),
    ['启动兼容性只核确切接线，否定、跨件、高风险和附加操作保留人工复审',(()=>{
      const api=require('../regression/lib/android-launch-review.cjs');
      const b={...basis,project:'tenonrail',effective:'修复安卓11开屏超时'};
      const before='super.onCreate(savedInstanceState);';
      const c={file:'mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java',before,after:before+' SdyLaunchFrame.arm(this);'};
      return api.scope(b,[c])==='entry' && !api.scope({...b,risk:'high'},[c]) && !api.scope(b,[c,c]) &&
        !api.scope({...b,effective:'不要修复安卓11开屏'},[c]) && !api.scope(b,[{...c,after:c.after+' finish();'}]) &&
        !api.scope({...b,project:'other'},[c]) && !api.restricted('class Arbitrary {}');
    })()],
    ['保护判断来自实际块，不能被声明或其他同名行抵消',(()=>{
      const policy=require('./lib/tenonrail-intent-policy.cjs');
      const rules=policy.literalRequirements('保留原文 \x60a();\x60。禁止新增 \x60c();\x60。');
      const read=()=> 'a();\nb();\n// a();';
      const review=(before,after)=>reviewLiteralBlock(policy,rules,
        {file:'content/app.js',before,after,assessment:{state:'satisfied'}},read);
      return review('a();\nb();','d();\nb();').state==='conflict' &&
        review('b();','c();').state==='conflict' && review('b();','d();').state==='satisfied' &&
        review('z();','d();').state==='unknown';
    })()],
    ['原话只读或要求保护的文件不得转待审',[
      ['只读核对，不要修改','content/page.js'],['只改网页端','mobile/android/app/src/A.java'],
      ['只改 content/page.js','content/other.js'],['调整页面，文案不动','content/copy.js']
    ].every(([effective,file])=>{
      const review=reviewIntent({...basis,effective},[{file,before:'old',after:'new'}]);
      return !review.ok && !review.needsReview && !review.rewrite && review.findings[0].includes('原话');
    })],
    ['未取得复杂复审时只标待审，明确违反原话的候选不可转待审',
      reviewIntent({...basis,effective:'修改顶栏与夜间图标'},[product(css)]).needsReview===true &&
      !check(css.replace('30vh','80vh')).needsReview],
    ['整页共用位移与透明度',check(css).ok],
    ['回查位置、分段和控件固定',!check(css.replace('30vh','80vh')).ok &&
      !check(css.replace('opacity:0','opacity:1')).ok && !check(css.replace('from','50%')).ok &&
      !check(css+' .controls{position:fixed}').ok && !check(css+' .shell{height:70%}').ok],
    ['反向、延时、首尾互换或额外挂载不按首尾数值放行',
      ['reverse','paused','infinite','1s'].every(mode=>!check(css.replace('ease',mode)).ok) &&
      !check(css.replace('from {','to {')).ok && !check(css.replace('.open','.closed')).ok &&
      !check(css+' .controls{transform:translateX(10px)}').ok],
    ['否定和附带任务不截句签收或自动改写', ['不要每页显示12条','每页显示12条，另改颜色','每页显示12条？'].every(effective=>
      ['12','21'].every(n=>{const r=reviewIntent({...count,effective},[{file:'content/feed.js',before:'const pageSize = 8;',after:'const pageSize = '+n+';'}]);
        return !r.ok && !r.rewrite;}))],
    ['新建必须带完整后像、空缺前像并取得复审，不能走文本快捷签收', (()=>{
      const task={...basis,effective:'新增产品入口'};
      const added={op:'write-new',file:'content/first.js',before:null,after:'run();\n'};
      const valid=reviewIntent(task,[added]);
      return !valid.ok && valid.needsReview && valid.identity!==reviewIntent(task,[{...added,after:'other();\n'}]).identity &&
        [[added,added],[{...added,before:'old'}],[{...added,after:' '}],[{...added,op:'replace'}]].every(items=>{
          const result=reviewIntent(task,items);
          return !result.ok && !result.needsReview;
        }) && !reviewIntent(basis,[{...added,file:'content/player.css',after:css}]).ok;
    })()],
    ['错误测试不能替自己签字',!reviewIntent(basis,[product(css),{file:'regression/local/player.cjs',before:'assert(rise)',after:'assert(按钮固定)'}]).ok],
    ['分页数值唯一时撤回候选并复核重写结果',!badCount.ok && !!badCount.rewrite && reviewIntent(count,badCount.rewrite).ok],
    ['同一画面读取两个区域且同步',measure(frames).ok && !measure(frames.map(f=>({...f,pixels:null}))).ok &&
      !measure(frames.map((f,i)=>i===1?{...f,pixels:{...f.pixels,control:680}}:f)).ok &&
      !measure(frames.map((f,i)=>i===1?{...f,alpha:0}:f)).ok]
  ];
  for (const [label,pass] of intentCases) { if (!pass) bad++;console.log((pass?'[OK] ':'[FAIL] ')+label); }
  const total = cases.length + faceCases.length + badClean.length + warnCases.length + intentCases.length;
  console.log('[self-test] ' + total + ' 例／失败 ' + bad);
  return bad ? 2 : 0;
}

// 评审和审计读取同一份产品图。登记允许指定机器祖先，以便在当前提交复演旧登记。
const digest=value=>require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
function revision(root,args,input) {
  const r=require('./lib/tenonrail-project-git.cjs').gitAt(root,args,input);
  if (r.status!==0) throw Error('未取得完整版本证据 '+args[0]);
  return r.stdout;
}

function ancestor(root,ref,head) {
  if (!/^[\da-f]{7,40}$/.test(ref)) throw Error('须指定 Git 提交号');
  const sha=revision(root,['rev-parse','--verify',ref+'^{commit}']).trim();
  revision(root,['merge-base','--is-ancestor',sha,head]);
  return sha;
}

// 一次批读在册域，缺域、截断或损坏绝不折算为空表。
function registryAt(root,sha) {
  const ids=JSON.parse(revision(root,['show',sha+':regression/domains/path-map.json'])).domains.map(d=>d.id);
  if (!ids.length || ids.some(id=>!/^[\w-]+$/.test(id)) || new Set(ids).size!==ids.length) throw Error('在册域不唯一');
  const data=Buffer.from(revision(root,['cat-file','--batch'],ids.map(id=>sha+':regression/domains/'+id+'/contracts.json\n').join('')));
  let pos=0;
  const rows=ids.flatMap(domain=>{
    const stop=data.indexOf(10,pos), match=/^[0-9a-f]{40} blob (\d+)$/.exec(data.subarray(pos,stop).toString());
    if (!match) throw Error('未读到 '+domain+' 的登记');
    pos=stop+1+Number(match[1]);
    if (data[pos++]!==10) throw Error('读取登记不完整 '+domain);
    const book=JSON.parse(data.subarray(stop+1,pos-1).toString());
    if (book.domain!==domain || !Array.isArray(book.inbound)) throw Error('域登记错误 '+domain);
    return book.inbound.map(r=>{
      if (!r || Object.keys(r).sort().join()!=='reader,symbol,writer'
          || ![r.writer,r.reader,r.symbol].every(v=>typeof v==='string' && v)) throw Error('登记残缺 '+domain);
      return {...r,readerDomain:domain};
    });
  });
  return {rows,domains:ids.length};
}

function reviewInput({since,until,contractsAt}={}) {
  const paths=require('./lib/tenonrail-paths.cjs');
  const root=paths.projectHome(), project=paths.currentProject()?.project;
  if (!root || !project) throw Error('缺唯一登记产品');
  const ref=(dir,name='HEAD')=>revision(dir,['rev-parse','--verify',name]).trim();
  const live=ref(root), machine=ref(ROOT);
  const head=until?ancestor(root,until,live):live;
  // 允许只升壳号、更新项目开机令之后复核前一笔。其他产品差异会让工作树依赖图与受测版本错配。
  if(head!==live) {
    const changed=revision(root,['diff','--name-only','-z',head,live]).split('\0').filter(Boolean);
    if(changed.some(f=>!['AGENTS.md','includes/tenonrail_app_version.php','mobile/android/app/build.gradle'].includes(f)))
      throw Error('历史终点与当前产品输入不一致，须使用对应冻结树');
  }
  const base=since?ancestor(root,since,head):ref(root,head+'^');
  const contracts=contractsAt?ancestor(ROOT,contractsAt,machine):machine;
  const inputs=['scripts/tenonrail-dep-graph.cjs','regression/domains/path-map.json','regression/domains/builtin-globals.json'];
  const stable=()=>{
    if (ref(root)!==live || ref(ROOT)!==machine || revision(root,['status','--porcelain','--','content'])
        || revision(ROOT,['status','--porcelain','--',...inputs,'regression/domains/*/contracts.json']))
      throw Error('依赖图输入已变，不能混用工作树和提交');
  };
  stable();
  revision(ROOT,['diff','--quiet',contracts,machine,'--',...inputs]);
  const changes=revision(root,['diff','--numstat','-z','--no-renames',base,head]).split('\0').filter(Boolean).map(line=>{
    const m=/^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(line);
    if (!m) throw Error('版本变更量不完整');
    return {file:m[3],added:m[1]==='-'?null:Number(m[1]),removed:m[2]==='-'?null:Number(m[2])};
  });
  const entries=new Map(), sources=new Map();
  const source=file=>{
    if (!/^content\/[\w./-]+\.(js|php)$/.test(file) || path.posix.normalize(file)!==file) return '';
    if (!sources.has(file)) {
      const abs=path.resolve(root,file);
      if (!fs.existsSync(abs)) return '';
      if (fs.realpathSync(abs)!==abs || !fs.lstatSync(abs).isFile()) throw Error('入口路径异常 '+file);
      sources.set(file,fs.readFileSync(abs,'utf8'));
    }
    return sources.get(file);
  };
  for (const file of revision(root,['ls-tree','-rz','--name-only',head,'--','content/version-lists']).split('\0')) {
    if (!/^content\/version-lists\/js-[^/]+\.php$/.test(file)) continue;
    source(file).split(/\r?\n/).forEach((line,i)=>{
      for (const m of line.matchAll(/['"](js\/[^'"]+\.js)['"]/g)) entries.set('content/'+m[1],file+':'+(i+1));
    });
  }
  const graph=require('./lib/tenonrail-domain-book-output.cjs').contractEdges(ROOT,root);
  if (!graph.length || !entries.size) throw Error('未取得实际入口或调用图');
  const registry=registryAt(ROOT,contracts);
  const identity={project,head,base,machine,contracts};
  return {identity,changes,entries,graph,registry,source,stable,
    fingerprint:digest([identity,changes,[...entries],graph,registry])};
}

// 只审查能完整枚举键名的对象字面量。动态扩展、别名、模板字符串均不作运行时断言。
function missingMembers(def,call,symbol) {
  if (!/^[A-Za-z_]\w*$/.test(symbol)) return [];
  const ref='\\b(?:global|window)\\.'+symbol+'\\s*';
  const shapes=[...def.matchAll(new RegExp(ref+'=\\s*\\{([^{}]*)\\}\\s*;','g'))];
  if (shapes.length!==1) return [];
  const fields=shapes[0][1].split(',').map(s=>s.trim()).filter(Boolean);
  if (!fields.length || fields.some(s=>!/^[$\w]+(?:\s*:\s*[$\w.]+)?$/.test(s))) return [];
  const names=new Set(fields.map(s=>s.split(/\s*:/)[0]));
  return [...call.matchAll(new RegExp(ref+'\\.\\s*(\\w+)\\s*\\(','g'))]
    .filter(m=>!names.has(m[1])).map(m=>({member:m[1],line:call.slice(0,m.index).split('\n').length}));
}

// 场景清单仅给出登记变更范围内可复核的静态线索，运行证据另核。
function reviewScenarios(input,codeOnly) {
  const cases=[
    ['等待',/\b(?:await|pending|loading|spinner|setTimeout|fetch)\b/i,'延迟返回再连续点击，核对反馈、取消和重复提交'],
    ['失败',/\b(?:catch|throw|error|failed|retry|reject|onerror)\b/i,'让同一操作失败再重试，核对原因说明、已填内容和恢复结果'],
    ['空状态',/\b(?:empty|noData|noResults)\b|!\s*\w+\.length|\.length\s*===?\s*0/i,'清空数据后从原入口进入，核对提示和下一步'],
    ['默认值',/\b(?:default\w*|initial\w*|checked|selected)\b|\?\?|\|\|/i,'用新账号与已有偏好分别打开，核对初值及显式零值']
  ];
  const rows=cases.map(([scene,,verify])=>({scene,verify,anchors:[]}));
  for (const {file} of input.changes) {
    if (!/^content\/[\w./-]+\.(js|php)$/.test(file)) continue;
    const source=codeOnly(input.source(file));
    for (const [i,line] of source.split(/\r?\n/).entries()) cases.forEach(([,probe],n)=>{
      if (rows[n].anchors.length<8 && probe.test(line)) rows[n].anchors.push(file+':'+(i+1));
    });
  }
  return rows.map(row=>({...row,verdict:row.anchors.length?'STATIC':'unverified',
    conclusion:row.anchors.length?'找到候选处理位置，待从用户入口重放':'变更范围内没有定位到处理位置，需补充入口证据'}));
}

const auditScenes={
  '首次使用':['比较首次操作到可用结果的步骤和等待反馈','检查新装或清空后能否理解初值和空状态'],
  '日常高频':['检查连续操作时最差响应和失败后的恢复成本','复验常用入口能否保持当前选择，避免重复执行'],
  '长期半年':['核对长时间累积数据后的查找和恢复成本','检查旧偏好、历史内容和升级后的入口是否保留']
};
function suggestedScenes(request='') {
  const names=[];
  if (/首次|初次|新装|安装|默认|空状态/.test(request)) names.push('首次使用');
  if (/连续|反复|高频|切换|重复|点击/.test(request)) names.push('日常高频');
  if (/历史|长期|半年|升级|老用户|旧版/.test(request)) names.push('长期半年');
  return names.length?names:Object.keys(auditScenes);
}

// 原话须能回指原派发。外部事件只提供原件索引，不能用 passed 或 suitesGreen 代签。
function experienceReview(event,book,trace,io) {
  const {project,taskId,scene,experience}=event;
  const versions=require('./tenonrail-intent-map.cjs').revisions({project,taskId},book);
  const source=versions.at(-1), findings=[], evidence=[], seen=new Set();
  const fail=(kind,detail,source)=>{
    const fingerprint=digest([project,taskId,kind,detail,source]);
    if (seen.has(fingerprint)) return;
    seen.add(fingerprint);
    findings.push({kind,stage:'experience',fingerprint,evidence:{detail,source},
      recover:'回到原项目、原任务和同版入口，保留失败样本后逐端复验'});
  };
  const fromSkill=source && source.messageId==='skill:'+trace.requestDigest &&
    trace.skillSource?.messageId===source.messageId && trace.skillSource.version===source.version &&
    trace.runs.length===1 && trace.skillSource.runId===trace.runs[0];
  const msg=source && source.original===event.request && (fromSkill ||
    (typeof source.messageId==='string' && !source.messageId.startsWith('skill:') && trace.runs.includes(source.messageId)));
  if (!msg) fail('unverified','缺同轮原话与消息来源',trace.requestDigest);
  const quote=experience?.feedback?.quote;
  const user=msg && source.original;
  const feedback=experience?.feedback;
  const quoted=feedback && msg && typeof quote==='string' && quote.trim() && source.original.includes(quote)
    && source.version===feedback.version && source.messageId===feedback.messageId;
  if (feedback && !quoted) {
    fail('unverified','用户反馈不匹配原件',trace.requestDigest);
  }
  // 提供不全的摘录不能覆盖原话。只把明确、肯定的实际异常标为实测错。
  const complaint=String(user||'').replace(/没有(?:出错|异常|问题)|没错|未出现(?:异常|错误|故障)|不错|不再(?:报错|出错|闪退|卡住|失败)/g,'');
  if (user && (quoted || /实测|亲测|真机|实际点击|我试了|我点/.test(user))
      && /错|异常|不符|没反应|无响应|不对|不生效|没显示|不显示|未显示|没实现|未实现|没变|失效|闪退|失败|卡住/.test(complaint)) {
    const raw={kind:'intent-source',version:source.version,messageId:source.messageId,quote:user};
    evidence.push(raw);
    fail('experience-failed','原话记录用户实测错误',raw);
  }
  const refs=experience?.samples || [];
  if (!Array.isArray(refs) || refs.length>32) throw Error('实测原件清单格式有误');
  // 交付版本从该任务的已归档发版轮读取，派发账本身不保存产品提交号。
  const bus=require('./lib/tenonrail-console-bus.cjs');
  const release=refs.length && bus.taskReleaseStatus(project,taskId,
    input=>bus.releaseLaunch({kind:'planned',intentId:'release',input}),io);
  const shipped=release?.outcome?.state==='completed' && release.receipt;
  const unique=new Set();
  for (const ref of refs) {
    if (unique.has(ref?.sha256)) continue;
    unique.add(ref?.sha256);
    let sample;
    try { sample=require('./lib/tenonrail-review-findings.cjs').reference(ROOT,ref); }
    catch { fail('unverified','缺复审原件或内容已变',ref?.sha256); continue; }
    if (sample.project!==project || sample.taskId!==taskId) throw Error('体验证据跨项目或任务');
    // 直接兼容走链机 --verify-intent 的原件。它保留本版网页点击合成帧，不能替代手机实测。
    if (sample.opening) {
      const after=sample.opening.after;
      if (!msg || !shipped || sample.messageId!==source.messageId || sample.version!==source.version ||
          sample.opening.version!==source.version || !sample.identity || sample.opening.identity!==sample.identity ||
          sample.release?.runId!==release.consoleRunId || !release.consoleRunId ||
          sample.release?.revision!==shipped.onlineRevision || !shipped.onlineRevision ||
          sample.productHead!==shipped.productHead || sample.release?.product!==shipped.productHead ||
          !after || after.head!==sample.productHead || !/^[a-f0-9]{64}$/.test(after.cssSha256)) {
        fail('unverified','原交付回放不能对应本轮实物',ref);continue;
      }
      sample={head:sample.productHead,runId:shipped.runId,intentVersion:sample.version,input:trace.requestDigest,
        observed:{action:'click',entry:'native-page-feel.captureOpening',platform:'web',
          actualHead:after.head,height:after.height,frames:after.frames}};
    }
    let capture=sample.observed;
    if (typeof capture==='string') {
      try {capture=JSON.parse(capture);} catch {capture=null;}
    }
    const loaded=shipped && shipped.productHead===sample.head && shipped.runId===sample.runId;
    if (!msg || !loaded || !/^[a-f0-9]{40}$/.test(sample.head) || !sample.runId ||
        sample.intentVersion!==source.version || sample.input!==trace.requestDigest ||
        !capture || !/^(?:web|app|android|ios)$/.test(capture.platform) || !/^[a-f0-9]{40}$/.test(capture.actualHead) ||
        capture.action!=='click' || typeof capture.entry!=='string' || !capture.entry.trim()) {
      fail('unverified','缺同任务实测版本、端或点击回执',ref);continue;
    }
    const proof={file:ref.file,sha256:ref.sha256,runId:sample.runId,platform:capture.platform,
      entry:capture.entry,head:sample.head,actualHead:capture.actualHead};
    if (capture.actualHead!==sample.head) {
      evidence.push(proof);
      fail('experience-failed','实际加载版本与交付版本不一致',proof);continue;
    }
    if (!Array.isArray(capture.frames) || !capture.frames.every(f=>f && typeof f==='object')) {
      fail('unverified','缺可复算的实测帧',proof);continue;
    }
    const checked=reviewFrames(source,{...capture,version:sample.intentVersion});
    evidence.push({...proof,...checked});
    if (!checked.ok) fail(checked.measured>=2?'experience-failed':'unverified',checked.errors.join('、'),proof);
  }
  if ((scene || experience) && !refs.length && !findings.length) fail('unverified','未提供同版点击原件',trace.requestDigest);
  const viewpoints=[];
  if (scene) {
    if (!Object.hasOwn(auditScenes,scene)) throw Error('未知使用场景');
    const failed=findings.some(f=>f.kind==='experience-failed');
    const entries=evidence.filter(r=>r.entry).map(r=>r.platform+' '+r.entry);
    const facts=entries.length?[...new Set(entries)].join('、'):'缺少可重放的入口';
    const result=failed?'未通过':findings.length?'未验证':'仅已观测操作有证据';
    const roles=['竞品评审','失望的老用户'];
    for (const [i,role] of roles.entries()) {
      viewpoints.push({role,scene,source:'review-chain',opinion:auditScenes[scene][i]+'。'+
        (i?(failed?'已有失败记录，恢复后再核对保持项':'长期保持需另核，单次轨迹不能证明') : facts+'，'+result),
        references:findings.map(f=>f.fingerprint)});
    }
  }
  return {evidence,findings,viewpoints};
}

function reviewFlow(input,scope,codeOnly) {
  const {entries,source,changes,graph,registry}=input;
  const key=e=>JSON.stringify([e.writer,e.reader,e.symbol]);
  const active=new Map(),registered=new Map(),issues=[],files=new Set(changes.map(r=>r.file));
  const links=new Map(),clean=new Map(),writers=new Map();
  const code=file=>{if (!clean.has(file)) clean.set(file,codeOnly(source(file)));return clean.get(file);};
  for (const e of graph) {
    if (e.counted) {
      if (!writers.has(e.symbol)) writers.set(e.symbol,new Set());
      writers.get(e.symbol).add(e.writer);
    }
    if (!links.has(e.writer)) links.set(e.writer,new Set());
    links.get(e.writer).add(e.reader);
    if (e.crossDomain && e.counted) active.set(key(e),e);
  }
  const route=e=>{
    const seen=new Set(),queue=[[e.reader]];
    for (const chain of queue) {
      const f=chain[0];
      if (seen.has(f)) continue;
      seen.add(f);
      if (entries.has(f)) return [entries.get(f),...chain,e.writer];
      for (const parent of links.get(f)||[]) if (!seen.has(parent)) queue.push([parent,...chain]);
    }
    return [null,e.reader,e.writer];
  };
  const relevant=e=>scope==='audit'||files.has(e.writer)||files.has(e.reader);
  const issue=(type,e,priority,extra={})=>{
    if (!relevant(e)) return;
    issues.push({type,priority,symbol:e.symbol,path:route(e),writer:e.writer,reader:e.reader,
      consumers:links.get(e.writer)?.size||0, ...extra});
  };
  for (const row of registry.rows) {
    const k=key(row),edge=active.get(k);
    if (registered.has(k)) issue('重复登记',row,2);
    registered.set(k,row);
    if (!edge) issue('登记无对应跨域引用',row,2);
    else if (row.readerDomain!==edge.readerDomain) issue('登记域不符',row,1);
  }
  const impact=[];
  for (const edge of graph) {
    if (!relevant(edge)) continue;
    if (edge.counted && edge.crossDomain && !registered.has(key(edge))) issue('跨域调用未登记',edge,1);
    if (scope==='review') impact.push({path:route(edge),symbol:edge.symbol,kind:edge.kind});
    if (edge.counted && writers.get(edge.symbol)?.size===1) for (const miss of missingMembers(code(edge.writer),code(edge.reader),edge.symbol))
    {
      // 部分插件在挂载时追加方法。要扫同一符号的全部调用方，不只看初始导出。
      const access='\\b(?:global|window)\\.'+edge.symbol+'\\s*\\.\\s*'+miss.member+'\\b';
      const extension=new RegExp(access+'\\s*=(?!=)');
      const provided=graph.some(e=>e.symbol===edge.symbol && (extension.test(code(e.writer)) || extension.test(code(e.reader))));
      if (!provided) issue('调用方法未见于直接导出',edge,1,{...miss,verdict:'STATIC'});
    }
  }
  issues.sort((a,b)=>a.priority-b.priority || b.consumers-a.consumers || key(a).localeCompare(key(b)));
  const top=[...links].sort((a,b)=>b[1].size-a[1].size || a[0].localeCompare(b[0])).slice(0,10)
    .map(([writer,readers])=>({writer,consumers:readers.size,path:route({writer,reader:[...readers][0]})}));
  return {scope,load:{entries:entries.size,domains:registry.domains,edges:graph.length,cross:active.size,registered:registry.rows.length},
    ...(scope==='audit'?{top}:{impact,scenarios:reviewScenarios(input,codeOnly)}),findings:issues,order:'优先级升序，同级按直接调用方数量降序',
    limits:'仅静态 JS 和登记调用面。路径首项为空表示未解析入口。调用方数不是用户访问量，多写者、动态导出和运行时行为未验。'};
}

function compareReview(cold,hot) {
  if (!cold.fingerprint || cold.fingerprint!==hot.fingerprint || !cold.outputHash || cold.outputHash!==hot.outputHash
      || ![cold,hot].every(r=>Number.isSafeInteger(r.elapsedNs)&&r.elapsedNs>=0)) throw Error('两次输入、输出或耗时证据不一致');
  return {cold,hot,savedNs:cold.elapsedNs-hot.elapsedNs,unit:'ns',formula:'cold.elapsedNs - hot.elapsedNs'};
}
function measureReview(read,run) {
  let cache;
  const timed=()=>{
    const start=process.hrtime.bigint(), reused=!!cache;
    if (!cache) cache=read();
    const result=run(cache),outputHash=digest(result);
    return {fingerprint:cache.fingerprint,outputHash,reusedEdges:reused?cache.graph.length:0,
      graphBuilds:reused?0:1,elapsedNs:Number(process.hrtime.bigint()-start)};
  };
  const pair=compareReview(timed(),timed());
  cache.stable();
  const text=cache.changes.filter(x=>x.added!=null && x.removed!=null);
  return {...pair,identity:cache.identity,changes:cache.changes,files:cache.changes.length,binary:cache.changes.length-text.length,
    added:text.reduce((n,r)=>n+r.added,0),removed:text.reduce((n,r)=>n+r.removed,0),
    limits:'同进程复用本次冻结图和版本读数，两次重新评审。仅比较本机命令耗时，不推算用量节省。'};
}

// 跨窗复审只核对既有的本地提交、独立结论和同例证据。此处不创建分支，也不推送。
// 一般语义沿用双人实物复审。同一版需求、同一组字节差异、同例先红后绿缺一不可。
function reviewedChange(basis,items,identity) {
  const receipt=path.join(ROOT,'docs','wip','_reviews',identity+'.json');
  if (!fs.existsSync(receipt)) return null;
  const packet=JSON.parse(fs.readFileSync(receipt,'utf8'));
  if (packet.exercise || packet.intentVersion!==basis.version || packet.taskId!==basis.taskId || packet.project!==basis.project ||
      packet.changeIdentity!==identity || packet.replay?.green?.case!==identity) return null;
  const root=require('./lib/tenonrail-paths.cjs').projectHome();
  for (const phase of ['red','green']) {
    const proof=packet.replay?.[phase], expected='docs/wip/_reviews/'+identity+'-'+phase+'.json';
    if (proof?.file!==expected || !fs.lstatSync(path.join(ROOT,expected)).isFile()) return null;
  }
  if (!packet.rounds?.find(r=>r.head===packet.replay.red.head)?.reviews?.some(r=>r.result==='changes')) return null;
  const high=items.length>1||items.some(x=>x.file.startsWith('regression/'))||basis.risk==='high'
    ||require('../regression/lib/probe-behavior.cjs').subjects(basis.project,items.map(x=>x.file)).length>0;
  const result=reviewPacket(packet,root,high);
  if (!result.ready||result.historical||result.exercise) return null;
  const files=[...new Set(items.map(x=>x.file))].sort();
  if (JSON.stringify(files)!==JSON.stringify(result.files)) return null;
  const read=(hash,f)=>cp.execFileSync('git',['--no-replace-objects','show',hash+':'+f],
    {cwd:root,env:require('./lib/tenonrail-project-git.cjs').gitTargetEnv(),encoding:'utf8',stdio:'pipe'}).replace(/\r\n/g,'\n');
  for (const f of files) {
    const changes=items.filter(x=>x.file===f);
    if(changes.some(x=>x.op==='write-new')) {
      if(changes.length!==1 || changes[0].before!==null) return null;
      const entry=head=>revision(root,['--no-replace-objects','ls-tree','-z',head,'--',f]);
      const row=entry(result.head);
      if(entry(result.base)!=='' || !/^100644 blob [a-f0-9]{40}\t/.test(row) ||
          row.slice(row.indexOf('\t')+1)!==f+'\0' || read(result.head,f)!==changes[0].after) return null;
      continue;
    }
    let source=read(result.base,f);
    for(const c of changes){
      if (!c.before || source.split(c.before).length!==2) return null;
      source=source.replace(c.before,()=>c.after);
    }
    if (source!==read(result.head,f)) return null;
  }
  return {identity,base:result.base,head:result.head,red:packet.replay.red.head,participants:result.participants,
    receipt:digest(packet)};
}

function reconcileIntent(basis,changes) {
  const rejected=reviewIntent(basis,changes);
  if (!rejected.rewrite) return {review:rejected,changes};
  const verified=reviewIntent(basis,rejected.rewrite);
  if (!verified.ok && !(rejected.restoreCalls && verified.needsReview)) return {review:rejected,changes};
  return {review:verified,changes:rejected.rewrite,rejected:{identity:rejected.identity,findings:rejected.findings}};
}

// 只接受有独立行为判据、修改范围可枚举的单件。复审包存在时仍由原复审链裁决。
function checkedBehavior(basis,items,identity,draft) {
  if (basis.risk==='high' || !basis.messageId ||
      fs.existsSync(path.join(ROOT,'docs','wip','_reviews',identity+'.json'))) return null;
  const root=require('./lib/tenonrail-paths.cjs');
  if (root.currentProject()?.project!==basis.project) return null;
  if(items.length!==1){
    if(!process.env.TENONRAIL_CONSOLE_RUNID || !items.some(c=>c.file.endsWith('/styles.xml')) ||
       !items.some(c=>c.file.endsWith('.java')))return null;
    try{
      const map=require('./tenonrail-intent-map.cjs');
      const current=map.revisions({project:basis.project,taskId:basis.taskId}).at(-1);
      if(!current || current.version!==basis.version || current.messageId!==basis.messageId ||
         current.original!==basis.effective || current.effective!==basis.effective)return null;
      const proof=require('../regression/lib/android-status-review.cjs').verify(current,items,root.projectHome());
      return proof ? {...proof,method:'behavior',version:current.version,identity} : null;
    }catch{return null;}
  }
  if(/^legal\/(?:paid\/)?privacy\.html$/.test(items[0].file)){
    try{
      // 本轮实际派发仍走原路。宿主仅可同步复读已经完成且逐项相符的原交付。
      if(!process.env.TENONRAIL_CONSOLE_RUNID &&
         !require('./lib/tenonrail-kickoff-cut.cjs').hostDeliveryMatches(basis,identity))return null;
      const latest=require('./tenonrail-intent-map.cjs').revisions({project:basis.project,taskId:basis.taskId}).at(-1);
      if(!latest || latest.version!==basis.version || latest.messageId!==basis.messageId ||
         latest.original!==basis.original || latest.effective!==basis.effective)return null;
      const proof=require('../regression/lib/privacy-contact-review.cjs').verify(latest,items[0],root.projectHome());
      return proof ? {...proof,version:latest.version,identity} : null;
    }catch{return null;}
  }
  if(items[0].file.endsWith('.js') && draft?.plan) {
    // 收工只能重读原稿的正式交付，不能将旧派发号用作本次填槽身份。
    try{
      const saved=require('./lib/tenonrail-kickoff-cut.cjs').deliveredStep(basis,draft,items[0]);
      if(saved)return {method:'first-replay',version:basis.version,identity,...saved};
    }catch{return null;}
  }
  if(items[0].file.endsWith('.js') && process.env.TENONRAIL_CONSOLE_RUNID){
    // 只为当前受理的单块配置步骤认领本机回放，不能凭稿面声明、旧任务或相似字面过审。
    try{
      const map=require('./tenonrail-intent-map.cjs');
      const original=map.revisions({project:basis.project,taskId:basis.taskId}).at(-1);
      if(original?.version!==basis.version || original.effective!==basis.effective)return null;
      if(original.messageId===basis.messageId && /导出/.test(original.effective)){
        const proof=require('../regression/lib/module-export-review.cjs').verify(original,items[0],root.projectHome());
        if(proof)return {...proof,version:original.version,identity};
      }
      const bus=require('./lib/tenonrail-console-bus.cjs');
      const {d,first,orchestration}=require('./lib/tenonrail-first-evidence.cjs').activeSteps(bus,original,require('./lib/tenonrail-change-decision.cjs').review);
      const step=orchestration.steps[0],change=items[0];
      if(step.file!==change.file || step.oldText!==change.before || step.newText!==change.after)return null;
      return {method:'first-replay',version:basis.version,identity,decisionDigest:d.decisionDigest,
        runId:first.runId,archive:first.archive,replay:first.replay.sha256};
    }catch{return null;}
  }
  if(!items[0].file.endsWith('.java'))return null;
  const launch=require('../regression/lib/android-launch-review.cjs');
  if (!launch.scope(basis,items)) return null;
  let result;
  try { result=launch.verify(basis,items,root.projectHome()); }
  catch { return null; } // 依赖、编译或回放缺证时保持待审。
  return result ? {...result,identity,version:basis.version,method:'behavior'} : null;
}

// 只从受理原话和这次解析出的实物块重算。文字保护通过不能代替行为复验。
function reviewLiteralBlock(policy,requirements,change,read) {
  const {file,before,after,op}=change;
  const action=op==='write-new'?{op,file,body:after}:{op:'replace',file,oldText:before,newText:after};
  return policy.assessLiterals(requirements,action,read);
}

function reviewProtection(basis,change,verified) {
  const policy=require('./lib/tenonrail-intent-policy.cjs');
  const requirements=policy.literalRequirements(basis.effective);
  if(!requirements)return;
  const root=require('./lib/tenonrail-paths.cjs');
  const missing=reason=>({file:change.file,state:'unknown',reason});
  if(root.currentProject()?.project!==basis.project)return missing('保护要求缺少当前项目依据');
  const map=require('./tenonrail-intent-map.cjs');
  const original=map.revisions({project:basis.project,taskId:basis.taskId}).at(-1);
  if(!original || original.version!==basis.version || original.messageId!==basis.messageId ||
     original.effective!==basis.effective)return missing('原话保护要求与当前受理版本不符');
  const home=root.projectHome();
  const read=verified?.base && verified?.head
    ? file=>revision(home,['--no-replace-objects','show',verified.base+':'+file])
    : require('./lib/tenonrail-draft-anchor-scope.cjs').projectReader(home);
  return reviewLiteralBlock(policy,requirements,change,read);
}

// 此处只读中控原句和实际块。稿面译文、技术理由和新测试都不能给自己签字。
function reviewIntent(basis,changes,draft) {
  const map=require('./tenonrail-intent-map.cjs');
  const text=basis.effective, a=map.constraints(text);
  const items=changes.map(({file,before,after,op})=>op==='write-new'
    ?{file,before,after,op}:{file,before,after});
  const identity=map.digest([basis.project,basis.taskId,basis.version,items]);
  const findings=[], facts=[];
  const fail=why=>findings.push(why);
  const instruction=map.simpleInstruction(a);
  if (!basis.version || !basis.project || !basis.taskId) fail('缺原话版本归属');
  const products=items.filter(c=>!/^regression\//.test(c.file));
  const tests=items.filter(c=>/^regression\//.test(c.file));
  let limits;
  try {
    limits=require('./lib/tenonrail-intent-policy.cjs').evaluate(basis,items.map(x=>x.file));
  } catch (error) {
    // 明确禁止的目标不进入自动重写或待签字流程。
    fail(error.message);
    return {ok:false,version:basis.version,identity,facts,findings,needsReview:false};
  }
  let rewrite, needsReview=false;
  for (const c of tests) {
    // 即使原断言被删，也必须从同版要求重新推导。单独的测试改动不能证明产品已落地。
    if (!c.before || !c.after || !c.after.includes(basis.version) ||
        /(?:\.skip\b|assert\(\s*true|保持原位|(?:按钮|控件)固定|不淡入)/.test(c.after) ||
        !/(?:assert|expect|check)\s*[.(]/.test(c.after)) fail(c.file+' 断言改变，缺同版独立反例或与原话冲突');
    else if (!reviewedChange(basis,items,identity)) fail(c.file+' 断言变更须独立复审并重放修前反例');
  }
  const creating=products.some(c=>c.op==='write-new');
  if (!products.length || products.some(c=>typeof c.after!=='string' || !c.after.trim() || c.before===c.after || /【待填】/.test(c.after) ||
      (c.op==='write-new' ? c.before!==null || products.filter(x=>x.file===c.file).length!==1 : !c.before)))
    fail('缺可比较的修改前后实物');
  if (!creating && instruction?.kind==='count' && products.length===1) {
    const n=instruction.value, c=products[0];
    const pattern=/^(\s*(?:(?:let|const|var)\s+)?(?:pageSize|page_size|perPage|per_page|PAGE_SIZE)\s*[:=]\s*)(\d+)(\s*[,;]?\s*)$/;
    const prev=pattern.exec(c.before), now=pattern.exec(c.after);
    if (!prev || !now || prev[1]!==now[1] || prev[3]!==now[3] || !/^[1-9]\d{0,5}$/.test(n))
      fail('分页数量之外的变动或多义表达须独立复审');
    else {
      facts.push({file:c.file,from:prev[2],to:now[2],expected:n,unit:'条/页'});
      if (now[2]!==n) {
        fail('每页应为'+n+'条，候选为'+now[2]+'条');
        // 唯一整数字面，保留原行其余字节。拒绝改写多目标、大段代码和未明确的单位。
        if (prev[2]!==n && !tests.length && !/不要|禁止|不改|不能|或者|建议|[?？]|[，,；;]/.test(a.text))
          rewrite=[{...c,after:prev[1]+n+prev[3]}];
      }
    }
  } else if (!creating && instruction?.kind==='rise') {
    const fraction=a.distances[0].value;
    const css=products.map(x=>x.after).join('\n').replace(/\/\*[\s\S]*?\*\//g,'');
    if (products.some(x=>!x.file.endsWith('.css'))) fail('跨语言展开效果须独立复审');
    const y=css.matchAll(/translateY\(\s*([+-]?[\d.]+)\s*(%|d?vh|px)?\s*\)/ig);
    const shifts=[...y].map(x=>[Number(x[1]),x[2]]);
    const opacity=[...css.matchAll(/(?:^|[;{\s])opacity\s*:\s*([\d.]+)\s*(%)?/gi)].map(x=>Number(x[1])/(x[2]?100:1));
    facts.push({expectedOffset:fraction,shifts,opacity});
    if (shifts.length!==2 || !/^d?vh$/i.test(shifts[0][1]) || Math.abs(shifts[0][0]/100-fraction)>1e-6 ||
        shifts[1][0]!==0) fail('未证明整页从距顶'+Math.round(100*fraction)+'%屏高升至顶部');
    if (opacity.length!==2 || opacity[0]!==0 || opacity[1]!==1) fail('透明度必须随位移从0到1');
    const pairs=[...css.matchAll(/(?:from|to|0%|100%)\s*\{([^{}]+)\}/g)].map(m=>m[1]);
    if (pairs.length!==2 || pairs.some(x=>!x.includes('translateY(')|| !/\bopacity\s*:/.test(x)) ||
        /(?:\d+%[\s,]*(?!100%)\{|animation-delay|steps\()/i.test(css.replace(/(?:^|\s)(?:100|0)%\s*\{/g,' ')))
      fail('位移和透明度必须共用连续进度，禁止分段或瞬显');
    if (/(?:^|[;{\s])(?:min-|max-)?height\s*:\s*(?!\s*100(?:d?vh|%)\s*[;}])[^;}]+|position\s*:\s*(?:fixed|sticky)|(?:bottom|margin-top|padding-top)\s*:|scale[XY]?\(/i.test(css))
      fail('不能以改变内层尺寸或固定控件代替整页位移');
    // 单独检出正值和时长不足以证明播放方向、顺序或挂载对象。只认一个原有整页选择器与一套首尾关键帧。
    const rule=/^\s*(\.(?:panel-player|full-player|player-page)(?:[.#:][\w-]+)*)\s*\{\s*animation\s*:\s*([\w-]+)\s+((?:\d+\.?\d*|\.\d+))(?:ms|s)(?:\s+(?:ease(?:-in-out|-in|-out)?|linear))?(?:\s+(?:both|forwards))?\s*;?\s*\}\s*@keyframes\s+\2\s*\{\s*(?:from|0%)\s*\{([^{}]+)\}\s*(?:to|100%)\s*\{([^{}]+)\}\s*\}\s*$/u.exec(css);
    const coherent=part=>{
      const declarations=part.split(';').map(d=>d.trim()).filter(Boolean);
      return declarations.length===2 && declarations.some(d=>/^transform\s*:\s*translateY\(\s*(?:\d+\.?\d*|\.\d+)(?:d?vh|px|%)?\s*\)$/.test(d)) &&
        declarations.some(d=>/^opacity\s*:\s*(?:\d+\.?\d*|\.\d+)%?$/.test(d));
    };
    if (!rule || Number(rule[3])<=0 || !coherent(rule[4]) || !coherent(rule[5]) ||
        products[0]?.before.split('{')[0]?.trim()!==rule[1] ||
        /^(?:none|initial|unset|inherit|revert|ease|linear|reverse|alternate|forwards|backwards|both|infinite|paused)$/i.test(rule[2]))
      fail('只能自动核实原整页选择器上的正向单次动画，其他写法须独立复审');
  } else if (!findings.length) {
    const copy = (function () {
      const m = /内容原样取自\s*([A-Za-z0-9_.\/-]+)\s*下同名文件/.exec(String(a.text || ''));
      if (!m || !products.length || products.some(x => x.op !== 'write-new')) return null;
      const dir = path.resolve(ROOT, m[1]);
      const rel = path.relative(ROOT, dir);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
      const files = [];
      for (const x of products) {
        const fp = path.join(dir, path.basename(x.file));
        let bytes;
        try { bytes = fs.readFileSync(fp, 'utf8'); } catch (_) { return null; }
        if (bytes.replace(/\r\n/g, '\n').replace(/\n$/, '') !== String(x.after).replace(/\r\n/g, '\n').replace(/\n$/, '')) return null;
        files.push(x.file);
      }
      return { method: 'verbatim-source-copy', source: m[1], files: files.sort() };
    })();
    const fullCopy = (function () {
      const fm = /内容(?:原样)?按\s*([A-Za-z0-9_.\/-]+)\s*下同名文件全文(?:替换|覆盖)/.exec(String(a.text || ''));
      if (!fm || !products.length || products.some(x => typeof x.before !== 'string' || typeof x.after !== 'string' || !x.before || !x.after)) return null;
      const dir = path.resolve(ROOT, fm[1]);
      const rel = path.relative(ROOT, dir);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
      const files = [];
      for (const x of products) {
        const fp = path.join(dir, x.file);
        let bytes;
        try { bytes = fs.readFileSync(fp, 'utf8'); } catch (_) { return null; }
        if (bytes.replace(/\r\n/g, '\n').replace(/\n$/, '') !== String(x.after).replace(/\r\n/g, '\n').replace(/\n$/, '')) return null;
        files.push(x.file);
      }
      return { method: 'verbatim-source-full-replace', source: fm[1], files: files.sort() };
    })();
    if (fullCopy) {
      facts.push(fullCopy);
      return { ok: true, version: basis.version, identity, limits, facts, findings, needsReview: false };
    }
    if (copy) {
      facts.push(copy);
      return { ok: true, version: basis.version, identity, limits, facts, findings, needsReview: false };
    }
    const reviewed=reviewedChange(basis,items,identity);
    if(products.length===1){
      const assessment=reviewProtection(basis,products[0],reviewed);
      if(assessment){
        facts.push({method:'literal-protection',version:basis.version,assessment});
        if(assessment.state!=='satisfied'){
          fail(assessment.reason);
          return {ok:false,version:basis.version,identity,limits,facts,findings,needsReview:false};
        }
      }
    }
    const verified=reviewed || checkedBehavior(basis,items,identity,draft);
    if (verified) facts.push(verified);
    else {
      needsReview=true;
      fail('当前语义需独立复审原话和实际变动，差异 '+identity);
    }
    // 没有把握的语义不按关键词放行，交给同任务、同版本和同差异的独立复审。

  }
  // 旧断言即使只检名称，也要用登记场景核查真实调用。待审没有签字时先对当前提交验候选。
  const behavior=require('../regression/lib/probe-behavior.cjs');
  if (behavior.subjects(basis.project,products.map(x=>x.file)).length) {
    let signed=facts.find(f=>f.identity===identity);
    if (!signed && !findings.length) {
      signed=reviewedChange(basis,items,identity);
      if (signed) facts.push(signed);
      else {
        needsReview=true;
        fail('涉及登记行为，须核对本轮受审实物 '+identity);
      }
    }
    const root=require('./lib/tenonrail-paths.cjs').projectHome();
    const base=signed?.base || revision(root,['--no-replace-objects','rev-parse','HEAD']).trim();
    const source=head=>file=>revision(root,['--no-replace-objects','show',head+':'+file]);
    const measured=behavior.compare(basis.project,products,source(base),signed && source(signed.head));
    facts.push(...measured.facts);
    if (!measured.ok) {
      // 已证实的缺失先撤回，不把错误候选挂成等待人工签字。
      findings.unshift(...measured.findings.map(x=>'行为复验未通过 '+x));
      const failed=measured.facts.some(f=>f.after.cases.some(c=>!c.ok));
      needsReview=!!measured.needsReview && !failed && !signed && findings.every(x=>
        /行为证据不足|须核对本轮受审实物|当前语义需独立复审/.test(x));
      rewrite=failed?behavior.keepCalls(text,items,measured):undefined;
    }
  }
  return {ok:!findings.length,version:basis.version,identity,limits,facts,findings,rewrite,needsReview,
    ...(rewrite && facts.some(f=>f.behavior)?{restoreCalls:true}:{})};
}

// 复用已登记的播放器用例。JS、模板和样式都取同一版本，不能拿当前目录替历史交付作证。
function openingEvidence(basis,blocks,review,landed) {
  const change=review.facts.find(f=>f.identity===review.identity);
  const css='content/css/content-app.css';
  if (!change || !blocks.some(b=>b.file===css && /tenonrail-player-(?:sheet-rise|shell-grow)/.test(b.before+'\n'+b.after))) return;
  const root=require('./lib/tenonrail-paths.cjs').projectHome();
  const git=(head,file)=>revision(root,['--no-replace-objects','show',head+':'+file]);
  const map=require('./tenonrail-intent-map.cjs'), a=map.constraints(basis.effective);
  // 原句只说修展开时，以原版明确的整页淡入起点作保持项，不能冒充新增拍板。
  const previous=git(change.base,css);
  const origin=/@keyframes\s+tenonrail-player-sheet-rise\s*\{\s*from\s*\{\s*transform:\s*translate3d\(0,\s*(\d+(?:\.\d+)?)%,\s*0\);\s*opacity:\s*0;/.exec(previous);
  const requested=a.distances.length===1 && a.distances[0].base==='top' && a.distances[0].unit==='H';
  const fraction=requested?a.distances[0].value:(!a.distances.length && origin?Number(origin[1])/100:null);
  if (!(fraction>0 && fraction<1) || a.down || a.instant) throw Error('展开形式已变，需独立核定起点、方向和过程');
  const executable=[process.env.TENONRAIL_TEST_PLAYER_BROWSER,
    path.join(process.env.ProgramFiles||'C:/Program Files','Google/Chrome/Application/chrome.exe'),
    path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
    .find(f=>f && path.isAbsolute(f) && fs.existsSync(f));
  if (!executable) throw Error('缺浏览器，无法取得同版合成画面');
  const suite=require('../regression/local/native-page-feel.cjs');
  const capture=head=>{
    const source=git(head,css);
    const sample=suite.captureOpening(executable,source,basis.version,file=>git(head,file));
    if (sample.version!==basis.version || !Array.isArray(sample.frames) || sample.frames.length<4 ||
        !(sample.height>0)) throw Error('缺本版实物帧');
    const result=checkOpeningFrames(sample.height,sample.frames,fraction);
    return {head,cssSha256:require('node:crypto').createHash('sha256').update(source).digest('hex'),
      ...result,frames:sample.frames,height:sample.height};
  };
  const after=capture(landed||change.head);
  if (!after.ok) throw Error('展开实物不符 '+after.errors.join('、'));
  return {version:basis.version,identity:review.identity,offset:fraction,source:requested?'request':'baseline',
    before:capture(change.red),after};
}

// 输入来自相同录制的外层进度和合成画面。在视口外的控件不能当作停留原位。
function reviewFrames(basis,sample) {
  const a=require('./tenonrail-intent-map.cjs').constraints(basis.effective);
  const {height,frames}=sample;
  if (basis.version!==sample.version || !a.fade || !a.sync || !a.up || !a.subject ||
      a.distances.length!==1 || a.distances[0].base!=='top' || a.distances[0].unit!=='H' ||
      !Number.isFinite(height) || height<=0 || !Array.isArray(frames) || frames.length<4)
    return {ok:false,errors:['缺本版整页帧序列']};
  return checkOpeningFrames(height,frames,a.distances[0].value);
}

function checkOpeningFrames(height,frames,fraction) {
  const errors=[];
  const start=fraction*height, eps=Math.max(2,height*.004);
  const first=frames[0], end=frames.at(-1), seen=new Set();
  if (start<=0 || start>=height || Math.abs(first.top-start)>eps || first.alpha>.01 ||
      Math.abs(end.top)>eps || end.alpha<.99) errors.push('起止位置或透明度不符');
  let mid=0, measured=0;
  for (const [i,f] of frames.entries()) {
    const last=frames[i-1];
    if (![f.t,f.top,f.alpha,f.layoutHeight].every(Number.isFinite) || f.alpha<0 || f.alpha>1 ||
        last && (f.t<=last.t || f.alpha<last.alpha-.005 || f.top>last.top+eps)) errors.push('非连续上升淡入 '+i);
    if (Math.abs(f.layoutHeight-height)>eps || Math.abs(f.top/start+f.alpha-1)>.05) errors.push('尺寸改变或不同步 '+i);
    if (f.alpha>.03 && f.alpha<.97) mid++;
    if (!f.pixels) continue;
    const p=f.pixels, lastP=end.pixels;
    if (!/^[0-9a-f]{64}$/.test(p.frameHash||'') || seen.has(p.frameHash) ||
        ![p.title,p.control,lastP?.title,lastP?.control].every(n=>Number.isFinite(n)&&n>=0&&n<height)) {
      errors.push('缺合成帧中上下区域的实际位置 '+i);continue;
    }
    seen.add(p.frameHash);
    if (Math.abs(p.title-lastP.title-p.control+lastP.control)>eps || Math.abs(p.title-lastP.title-f.top)>eps)
      errors.push('同帧上、下区域相对位置发生变化 '+i);
    if (f.alpha>.03 && f.alpha<.97) measured++;
  }
  if (mid<2 || measured<2) errors.push('中间帧须有至少两次合成画面比对');
  return {ok:!errors.length,errors,measured};
}

function packetGit(root){
  const opts={cwd:root,env:require('./lib/tenonrail-project-git.cjs').gitTargetEnv(),encoding:'utf8',
    windowsHide:true,stdio:'pipe',maxBuffer:48*1024*1024};
  const git=(...args)=>cp.execFileSync('git',['--no-replace-objects',...args],opts).trim();
  git.blobs=ids=>cp.execFileSync('git',['--no-replace-objects','cat-file','--batch'],
    {...opts,input:ids.join('\n')+'\n',encoding:null});
  return git;
}
// CLI 没有调用方传来的产品根，受管产品须按当前接管项目取 Git，回执始终由机器仓读取。
function reviewRoot(packet){
  if(packet.exercise||!packet.project||!packet.files?.some(f=>/^(content|mobile|api|includes|pay)\//.test(f)))return ROOT;
  const paths=require('./lib/tenonrail-paths.cjs'),root=paths.projectHome();
  if(!root || paths.currentProject()?.project!==packet.project)throw Error('复审项目与当前接管不符');
  return root;
}
function reviewScope(packet,root=reviewRoot(packet)){
  return require('./lib/tenonrail-review-findings.cjs').scopeOf(packet,packet.head,packetGit(root));
}
function reviewPacket(packet,root=reviewRoot(packet),requireIndependent=false){
  const assert=require('node:assert/strict'), crypto=require('node:crypto');
  const digest=v=>crypto.createHash('sha256').update(v).digest('hex');
  const readGit=packetGit(root);
  const valid=s=>typeof s==='string' && /^[a-f0-9]{40}$/.test(s) && readGit('rev-parse','--verify',s+'^{commit}')===s;
  const {id,base,files,rounds}=packet;
  assert(/^[a-z0-9][a-z0-9-]{1,63}$/.test(id) && valid(base) && Array.isArray(files) && files.length && rounds.length);
  const bound=!!(packet.project&&packet.taskId&&packet.intentVersion&&packet.changeIdentity);
  const strict=!!(packet.exercise||rounds.some(round=>round.reviews?.some(r=>r.role==='independent'||r.receipt)));
  const high=!!(strict || requireIndependent || packet.risk==='high' || bound&&(files.length>1||files.some(f=>/^regression\//.test(f))));
  const api=require('./lib/tenonrail-review-findings.cjs');
  const review=strict?api.createReview(packet,ROOT,readGit):null;
  let head=base, identity='', pending=[], participants={}, verified=false;
  for(const round of rounds){
    assert(valid(round.head) && head!==round.head,'必须点名新的实改提交');
    readGit('merge-base','--is-ancestor',head,round.head);
    head=round.head;
    const actual=readGit('diff','--no-renames','--name-only','-z',base,head,'--').split('\0').filter(Boolean).sort();
    assert.deepEqual(actual,files,'复审范围与实物不符');
    identity=digest(JSON.stringify([id,base,head,files]));
    if(review) {
      ({participants,pending}=review.step(round));
      continue;
    }
    assert.equal(round.reviews?.length,2);
    const open=[];
    for(const role of ['spec','quality']){
      const r=round.reviews.find(x=>x.role===role);
      assert(r && r.identity===identity && r.reviewer?.trim() && r.evidence?.trim(),'缺少同一变更的独立复审');
      assert(!participants[role]||participants[role]===r.reviewer,'原复审人未回验');
      participants[role]=r.reviewer;
      assert(Array.isArray(r.findings) && Array.isArray(r.cleared),'缺复验结论');
      const old=pending.filter(f=>f.role===role).map(f=>f.id);
      for(const key of old)assert(r.cleared.includes(key)||r.findings.some(f=>f.id===key),'旧发现未复验');
      assert(r.cleared.every(key=>old.includes(key)),'核销无来源');
      for(const f of r.findings){
        assert(f.id && f.why && !r.cleared.includes(f.id) && !open.some(x=>x.id===f.id),'发现编号或说明有误');
        open.push({...f,role});
      }
      assert.equal(r.result,r.findings.length?'changes':'approved');
    }
    assert.notEqual(participants.spec.trim().toLowerCase(),participants.quality.trim().toLowerCase(),'两项复审必须独立');
    pending=open;
  }
  if(packet.replay){
    const {red,green}=packet.replay;
    const refs=rounds.map(r=>r.head);
    if(review)assert(rounds.find(r=>r.head===red.head)?.reviews.some(x=>x.result==='changes'),'修前轮没有失败结论');
    assert(refs.includes(red.head) && red.head!==head && green.head===head && red.case===green.case && red.case,'必须是同一用例的前后两版');
    for(const [proof,passed] of [[red,false],[green,true]]){
      let report;
      if (review) {
        report=api.reference(ROOT,proof);
        assert(report.project===packet.project && report.taskId===packet.taskId && report.intentVersion===packet.intentVersion
          && /^[a-f0-9]{64}$/.test(report.input),'复验凭据属于别的任务或版本');
        if (passed) assert.equal(report.input,api.reference(ROOT,red).input,'前后复验输入不一致');
      } else {
        const bytes=fs.readFileSync(path.resolve(ROOT,proof.file));
        assert.equal(digest(bytes),proof.sha256,'复验证据已变更');
        report=JSON.parse(bytes.toString('utf8'));
      }
      assert(report.head===proof.head && report.case===proof.case && report.passed===passed && report.observed,'修前红、修后绿凭据不全');
    }
    verified=true;
  }
  // 没有任务和身份凭据的旧格式仅回读已存在的交付，不给新任务签收。
  const branch='codex/accepted-'+id;
  const delivery=cp.spawnSync('git',['rev-parse','--verify','refs/heads/'+branch],{cwd:root,encoding:'utf8',
    env:require('./lib/tenonrail-project-git.cjs').gitTargetEnv(),windowsHide:true});
  const same=delivery.status===0 && delivery.stdout.trim()===head;
  const detail=review?.result();
  const historical=!review && (!bound||high) && same;
  const missing=review?detail.missing.length>0:high&&!historical;
  const ok=!pending.length && verified;
  const ready=!!(ok && !packet.exercise && !missing && (review||bound||historical));
  const delivered=ready && same;
  return {id,base,head,files,identity,participants,pending,verified,ready,branch,
    ...detail,...(historical?{historical:true}:{}),...(packet.exercise?{exercise:true,exerciseReady:ok}:{}),
    state:delivered?'delivered':ready?'ready':pending.length?'changes':missing?'needs-originals':
      packet.exercise&&ok?'exercise-ready':'needs-replay'};
}

function main() {
  const argv = process.argv.slice(2);
  if(argv.length===1 && argv[0].startsWith('--review-scope=')){
    try {console.log(JSON.stringify(reviewScope(JSON.parse(fs.readFileSync(argv[0].slice(15),'utf8')))));}
    catch(e){console.error('[复审] '+e.message);process.exitCode=2;}
    return;
  }
  if(argv.length===1 && argv[0].startsWith('--review-packet=')){
    try{
      const answer=reviewPacket(JSON.parse(fs.readFileSync(argv[0].slice(16),'utf8')));
      console.log(JSON.stringify(answer));
      process.exitCode=answer.ready||answer.exerciseReady?0:3;
    } catch(e){console.error('[复审] '+e.message);process.exitCode=2;}
    return;
  }
  if (argv.indexOf('--self-test') >= 0) process.exit(selfTest());
  if (argv.indexOf('--report') >= 0) {
    const r = effectReadings();
    if (!r.ok) { console.error('[FAIL] ' + r.why); process.exit(2); }
    console.log('[读数] 事前拦截 ' + r.pre + ' ／事后逃逸 ' + r.post
      + ' ／有链审结 ' + r.chains + '/' + r.reviews + ' ／clean head=' + r.head.slice(0, 8) + ' at=' + r.at);
    const now = git(['rev-parse', 'HEAD']);
    const w = headWarn(r.head, now.status === 0 ? now.out : '');
    if (w) console.log(w);
    process.exit(0);
  }
  const VALUE_FLAGS = { '--since': 1, '--actual': 1, '--until': 1 };
  let rel = '';
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i]);
    if (VALUE_FLAGS[a]) { i += 1; continue; }
    if (a.charAt(0) === '-' || /^[0-9a-fA-F]{7,40}$|^HEAD~\d+$/.test(a)) continue;
    rel = a;
    break;
  }
  if (!rel) { console.error('用法：--review-scope=<任务.json> | --review-packet=<复审包.json> | --report | --check <审结.md> [--since <sha>] | --self-test'); process.exit(2); }
  const fails = checkFile(rel, argv, FIXTURE || argv.indexOf('--self-test') >= 0);
  /* WARN 跟着判据走：--check 将来挂进 gate/postflight 时，也必须说清 clean 报告是哪棵树的读数。
     坏读数不许当绿（提速 2.0 ④）；head 落后只打 WARN、不改红绿判定（账单面边界）。 */
  const eff = effectReadings();
  if (!eff.ok) fails.push('效果读数取不到（坏读数不许当绿）：' + eff.why);
  const now = git(['rev-parse', 'HEAD']);
  const w = headWarn(eff.ok ? eff.head : '', now.status === 0 ? now.out : '');
  if (w) console.log(w);
  if (fails.length) { fails.forEach(function (f) { console.error('[FAIL] ' + f); }); process.exit(2); }
  console.log('[OK] 问题链收敛且申报面与实物对得上：' + rel);
  process.exit(0);
}

module.exports = {
  reviewScenarios, experienceReview, suggestedScenes,
  openingEvidence, reconcileIntent, reviewIntent, reviewFrames, reviewScope, reviewPacket, reviewInput, reviewFlow, compareReview, measureReview,
  CHAIN_HEAD: CHAIN_HEAD, DECLARE_HEAD: DECLARE_HEAD, ROUND_ORDER: ROUND_ORDER, FACE_RE: FACE_RE,
  toLf: toLf, sectionOf: sectionOf, fenceJson: fenceJson, declaredOf: declaredOf,
  actualOf: actualOf, faceOf: faceOf, faceFails: faceFails, chainFails: chainFails,
  checkFile: checkFile, effectReadings: effectReadings, headWarn: headWarn, selfTest: selfTest,
  parentSha: parentSha, planRelOf: planRelOf, planOutside: planOutside,
  planEndSha: planEndSha, chainSink: chainSink, knifeCount: knifeCount
};

if (require.main === module) main();
