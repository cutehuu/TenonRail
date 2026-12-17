'use strict';
const fs = require('fs');
const path = require('path');
const {gitAt,historyRoot}=require('../../scripts/lib/tenonrail-project-git.cjs');

function minutesOf(a, b) {
  return (Date.parse(b) - Date.parse(a)) / 60000;
}

function decide(budget, readings, now) {
  const problems = [];
  const b = budget || {};
  if (b.schema !== 1) problems.push('budget-shape：schema 须为 1');
  if (!(typeof b.budgetMin === 'number' && b.budgetMin > 0 && b.budgetMin <= 30)) problems.push('budget-limit：刀均预算须在 1–30 分钟');
  if (!(typeof b.consecutive === 'number' && b.consecutive >= 3)) problems.push('budget-consecutive：连续刀数不得少于 3');
  if (!(typeof b.hardCapMin === 'number' && b.hardCapMin > 0 && b.hardCapMin <= 60)) problems.push('budget-hardcap：单刀硬顶须在 1–60 分钟');
  if (!(typeof b.staleDays === 'number' && b.staleDays > 0 && b.staleDays <= 30)) problems.push('budget-stale：过期天数须在 1–30 天');
  const list = Array.isArray(readings) ? readings : [];
  if (list.length < b.consecutive) problems.push('readings-count：读数条数不足连续刀数');
  list.forEach(function (r, i) {
    const n = i + 1;
    if (!r || typeof r.plan !== 'string' || r.plan.length === 0) problems.push('readings-plan：第 ' + n + ' 条缺方案名');
    if (!/^[0-9a-f]{7,40}$/.test(String(r && r.commit))) problems.push('readings-commit：第 ' + n + ' 条 commit 不是哈希');
    if (!(r && typeof r.from === 'string' && Date.parse(r.from) > 0 && typeof r.to === 'string' && Date.parse(r.to) > 0)) {
      problems.push('readings-window：第 ' + n + ' 条时间窗不合法');
    } else if (Math.abs(minutesOf(r.from, r.to) - Number(r.activeMin)) > 1.5) {
      problems.push('readings-minutes：第 ' + n + ' 条 activeMin 与时间窗差超 1.5 分钟');
    }
    if (!(r && typeof r.source === 'string' && r.source.indexOf('docs/') === 0)) problems.push('readings-source：第 ' + n + ' 条缺 docs 来源');
  });
  for (let i = 1; i < list.length; i += 1) {
    if (!(Date.parse(list[i - 1].to) > Date.parse(list[i].to))) problems.push('readings-order：读数须按结束时间倒序');
  }
  const latest = list.slice(0, b.consecutive);
  const avg = latest.length
    ? latest.reduce(function (s, r) { return s + (Number(r && r.activeMin) || 0); }, 0) / latest.length
    : NaN;
  if (latest.length === b.consecutive && !(avg <= b.budgetMin)) problems.push('knife-average：最近 ' + b.consecutive + ' 刀均值 ' + avg.toFixed(1) + ' 分钟超预算 ' + b.budgetMin);
  if (latest.some(function (r) { return !(Number(r && r.activeMin) <= b.hardCapMin); })) problems.push('knife-hardcap：单刀超硬顶 ' + b.hardCapMin + ' 分钟');
  const newest = list.length ? Date.parse(list[0].to) : NaN;
  if (!(typeof now === 'number' && newest > 0 && (now - newest) / 86400000 <= b.staleDays)) problems.push('readings-stale：最新读数超 ' + b.staleDays + ' 天');
  return { ok: problems.length === 0, problems: problems, average: Math.round(avg * 10) / 10 };
}

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
  const original=historyRoot(root,[],'product');

  const budgetText = read('regression/manifests/knife-cost-budget.json');
  const budget = JSON.parse(budgetText);
  const { readKnifeCostReadings } = require('../../scripts/tenonrail-ci-clean-smoke.cjs');
  const readings = readKnifeCostReadings(root).readings.readings;
  const verdict = decide(budget, readings, Date.now());
  pass('budget-shape：schema=1 且预算/连续/硬顶/过期四键合法', verdict.problems.every(function (p) {
    return p.indexOf('budget-') !== 0;
  }));
  pass('readings-shape：条数、来源、时间窗、activeMin、倒序全合法', verdict.problems.every(function (p) {
    return p.indexOf('readings-') !== 0;
  }));
  pass('knife-average：最近三刀均值不超预算', verdict.problems.every(function (p) {
    return p.indexOf('knife-average') !== 0;
  }) && verdict.average <= budget.budgetMin);
  pass('knife-hardcap：单独任何一刀不超硬顶', verdict.problems.every(function (p) {
    return p.indexOf('knife-hardcap') !== 0;
  }));
  pass('防：!/"budgetMin"\\s*:\\s*(?:3[1-9]|[4-9]\\d|\\d{3,})/ 预算不许放水超 30', !/"budgetMin"\s*:\s*(?:3[1-9]|[4-9]\d|\d{3,})/.test(budgetText));
  pass('防：!/"hardCapMin"\\s*:\\s*(?:6[1-9]|[7-9]\\d|\\d{3,})/ 硬顶不许放水超 60', !/"hardCapMin"\s*:\s*(?:6[1-9]|[7-9]\d|\d{3,})/.test(budgetText));
  pass('防：!/"staleDays"\\s*:\\s*(?:0|3[1-9]|[4-9]\\d|\\d{3,})/ 过期天数不许放水', !/"staleDays"\s*:\s*(?:0|3[1-9]|[4-9]\d|\d{3,})/.test(budgetText));
  pass('防：!/"readings"\\s*:/ 预算文件不许夹读数数组', !/"readings"\s*:/.test(budgetText));

  const commitOk = readings.length > 0 && readings.every(function (r) {
    try {
      const owner=r.source==='docs/_机器账本/册/console-dispatch.jsonl'?root:original;
      const raw=gitAt(owner,['show','-s','--format=%H %cI',r.commit+'^{commit}']);
      if (raw.status!==0 || !raw.stdout.startsWith(r.commit)) return false;
      const at=Date.parse(raw.stdout.trim().split(' ')[1]);
      return at >= Date.parse(r.from) && at <= Date.parse(r.to) + 10 * 60000;
    } catch (e) {
      return false;
    }
  });
  pass('readings-commit：每条读数 commit 真在且落盘时刻在时间窗内', commitOk);

  const sources=[...new Set(JSON.parse(read('regression/manifests/knife-cost-readings.json')).readings.map(x=>x.source))];
  pass('历史工时读数的来源在原项目有对应 Git 文档',sources.length>0 && sources.every(rel=>
    /^docs\/.+\.md$/.test(rel) && gitAt(original,['cat-file','-t','HEAD:'+rel]).stdout?.trim()==='blob'));
  const runSrc = read('regression/run.cjs');
  const act = "require('./local/knife-cost.cjs'),";
  const prev = "require('./local/wip-file-cap.cjs'),";
  pass('registered：登记紧跟临时件上限套件', runSrc.indexOf(act) >= 0
    && runSrc.indexOf(act) > runSrc.indexOf(prev));

  /* 2026-11-14：夹具时间窗改为相对 now 生成（§4.2-745 同轮附带修）。
     原写法把 f1/longOnes 钉死在 10 月末的某个固定 ISO 时刻，却又用 Date.now() 判
     staleDays=14；到 11-14 凌晨合法基线自己先过期，一条真反锁变成永久误红。
     计数/时间类夹具一律用相对量（§4.2-737/739），不许钉死绝对时刻。
     退役条件：无 —— 相对生成是永久修法，任何时刻跑都成立。 */
  const now = Date.now();
  const base = { schema: 1, budgetMin: 30, consecutive: 3, hardCapMin: 60, staleDays: 14 };
  const iso = function (ms) { return new Date(ms).toISOString(); };
  const T0 = now - 5 * 60000; // 最新一条读数结束于 5 分钟前，距 14 天过期线很远
  const win = function (backMin, activeMin, tag, hash) {
    const to = T0 - backMin * 60000;
    return {
      plan: '夹具' + tag, commit: hash,
      from: iso(to - activeMin * 60000), to: iso(to),
      activeMin: activeMin, source: 'docs/wip/'
    };
  };
  const f1 = [win(0, 5, 'A', 'abcdef1'), win(10, 5, 'B', 'abcdef2'), win(20, 5, 'C', 'abcdef3')];
  const longOnes = [win(0, 40, 'A', 'abcdef1'), win(10, 40, 'B', 'abcdef2'), win(20, 40, 'C', 'abcdef3')];
  const ABS_STAMP = ['2026', '10', '31T'].join('-'); // 拼出来，避免断言读到自己的字面
  pass('防：!/夹具不许再写死绝对时刻/（14 天后基线会自己过期）',
    read('regression/local/knife-cost.cjs').indexOf(ABS_STAMP) < 0);
  pass('真反锁：三刀均值超预算必须红', decide(base, longOnes, now).ok === false);
  pass('真反锁：单刀超硬顶必须红', decide(base, [win(0, 61, 'A', 'abcdef1'), f1[1], f1[2]], now).ok === false);
  pass('真反锁：activeMin 与时间窗不一致必须红', decide(base, f1, now).ok === true
    && decide(base, f1.map(function (r) { return Object.assign({}, r, { activeMin: 30 }); }), now).ok === false);
  pass('真反锁：读数过期必须红', decide(base, f1, now + 60 * 86400000).ok === false);
  pass('真反锁：读数不足三刀必须红', decide(base, f1.slice(0, 2), now).ok === false);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/knife-cost', run: run, decide: decide };
