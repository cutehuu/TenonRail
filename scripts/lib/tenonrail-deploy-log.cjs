#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 发版富账（2026-11-26，主人令：发版情况/哪次发了什么/什么能力何时有都留痕）
 *
 * 现成 deploy-runs.jsonl 只有 时间/head/步骤耗时/红在哪，缺"更新内容/方案/遗留/情况说明"。
 * 本件在发版落账时自动补一份富账到机器账本馆 deploy-log 册（写时就记，第一方针）：
 *   - 何时发版、成功/红、总耗时、head/revision
 *   - 包含什么更新：自上次成功发版以来的 commit（git log）
 *   - 哪几个方案实施：commit message 里的 03-参考/02-在途 方案名 + 已交付凭据
 *   - 红在哪：每步 fails + 逐条 causes
 *   - 遗留问题：本次红 + 未结机器债
 *   - 能力何时有：发版带来的新零件/新套件（从 commit 改件抽）
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const books = require('./tenonrail-machine-books.cjs');
const ROOT = path.resolve(__dirname, '..', '..');

function git(args, opt) {
  try {
    return String(cp.execFileSync('git', args, Object.assign({ cwd: ROOT, encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024 }, opt || {})) || '');
  } catch (e) { return ''; }
}

/** 自上次成功发版以来的 commit（更新内容）。 */
function commitsSince(lastHead, endHead) {
  /* endHead：回填历史发版时以那次 head 为终点，不能用当前 HEAD（会把后来的更新算进去）。 */
  const end = endHead || 'HEAD';
  const range = lastHead ? (lastHead + '..' + end) : (end + ' -30');
  const raw = git(['log', range, '--format=%h|%aI|%s']);
  return raw.split(/\r?\n/).filter(Boolean).map(function (l) {
    const p = l.split('|');
    return { sha: p[0], at: p[1], msg: p[2] || '' };
  });
}

/** 从 commit messages 抽方案名（03-参考/02-在途/*.md）。 */
function plansOf(commits) {
  const names = {};
  commits.forEach(function (c) {
    const m = (c.msg.match(/(?:03-参考|02-在途)[^\s，,；;]*\.md/g) || []);
    m.forEach(function (x) { names[x] = 1; });
  });
  return Object.keys(names);
}

/** 上次成功发版的 head（从 deploy-runs 富账现读，不存死数）。 */
function lastSuccessfulHead() {
  try {
    const p = path.join(ROOT, 'docs/plan-exec/发布记录/deploy-runs.jsonl');
    const rows = fs.readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean).map(function (x) { return JSON.parse(x); });
    const ok = rows.filter(function (r) { return r.ok === true && r.head; }).pop();
    return ok ? ok.head : '';
  } catch (e) { return ''; }
}

/** 发版时的打包状态对账（2026-11-29 主人令：打包细节进记忆馆，不再现翻 jsonl）。
 *  只读三个事实源：preset（这次打没打 APK）、APK asset-index、OTA asset-index。
 *  读不到就如实记 unknown，不猜——"没数据"和"数据是零"必须分开。 */
function collectBundleState(rec) {
  const preset = String((rec && rec.preset) || '');
  const steps = (rec && rec.steps) || [];
  const apkStep = steps.filter(function (s) { return s && s.id === 'apk_build'; })[0];
  const packed = /apk_build/.test(preset) || !!apkStep;
  function revOf(file) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
      const n = Number(j.revision || j.build_id || j.buildId);
      return Number.isFinite(n) && n > 0 ? n : 0;
    } catch (e) { return 0; }
  }
  const bundledRev = revOf('mobile/android/app/src/main/assets/public/app/your-project/asset-index.json');
  const otaRev = revOf('app/mobile/native/asset-index.json');
  return {
    packed: packed,
    apkBuild: apkStep ? String(apkStep.status || '') : (packed ? 'in-preset' : 'none'),
    bundledRev: bundledRev,
    otaRev: otaRev,
    otaAhead: !!(bundledRev && otaRev && otaRev > bundledRev),
    gap: (bundledRev && otaRev && otaRev > bundledRev) ? otaRev - bundledRev : 0,
  };
}

/** 从这次发版 rec 生成富账并落册。失败不挡发版本身。 */
function writeRich(rec, opts) {
  const o = opts || {};
  const lastHead = lastSuccessfulHead();
  /* 2026-12-08：head 可能不是真提交（夹具、离线、账本里的旧 head 被裁剪）。
     取不到提交范围不算错，但必须在账行里写明降级，不能静默当成"没有更新"。 */
  let commits = [];
  let headNote = '';
  try { commits = commitsSince(lastHead, rec.head || ''); }
  catch (e) { headNote = 'head 不可解析，未取提交范围：' + String(e.message).slice(0, 80); }
  const plans = plansOf(commits);
  const fails = [];
  (rec.steps || []).forEach(function (s) {
    (s.fails || []).forEach(function (f) {
      fails.push({ step: s.id, gate: f.gate || '', message: f.message || '',
        causes: (f.causes || []).map(function (c) { return c.text || c.label || String(c); }) });
    });
  });
  const unresolved = [];
  if (!rec.ok && fails.length) unresolved.push('本次红 ' + fails.length + ' 处未消');
  /* 机器债未结（如果有） */
  try {
    const rail = require('./tenonrail-ship-rail.cjs');
    const un = rail.unclassifiedDebt ? rail.unclassifiedDebt() : [];
    if (un.length) unresolved.push('未挂类机器债 ' + un.length + ' 条');
  } catch (e) { }
  /* 2026-11-29 主人令「发版方式的历史变迁/打包细节以后记忆馆里都要有，不再现翻」：
     发版落账时自动采集 APK/OTA 版本对账——这次打没打 APK、APK 内置代码版本、OTA 版本、
     两者是否错位。写时就记（第一方针），查询直接问账，不必再写临时脚本翻 deploy-runs.jsonl。 */
  const bundle = collectBundleState(rec);
  const row = {
    headNote: headNote || undefined,
    at: rec.at || new Date().toISOString(),
    ok: rec.ok === true,
    head: rec.head || '', revision: rec.revision || '', preset: rec.preset || '',
    total_ms: rec.total_ms || 0,
    bundle: bundle,
    what: rec.ok ? '发版成功' : '发版失败',
    summary: '步骤 ' + (rec.steps || []).map(function (s) { return s.id + '=' + s.status; }).join(' '),
    updates: commits.map(function (c) { return c.sha + ' ' + c.msg; }),
    updateCount: commits.length,
    plans: plans,
    fails: fails,
    unresolved: unresolved,
    newFiles: (function () {
      const all = commits.map(function (c) { return c.sha; }).slice(0, 30);
      if (!all.length) return [];
      return git(['diff', '--name-only', lastHead ? lastHead + '..HEAD' : 'HEAD~30..HEAD', '--diff-filter=A'])
        .split(/\r?\n/).filter(function (x) { return /^(scripts|regression)\//.test(x); }).slice(0, 30);
    })(),
    source: o.source || 'deploy-orchestrator.auto',
  };
  /* 2026-12-08：rec.noAppend 供自检使用 —— 只验分类逻辑，不写真实发版账（教训⑨）。 */
  const r = (o.noAppend || rec.noAppend) ? { ok: true } : books.append('deploy-log', row);
  return { ok: r.ok !== false, row: row, why: r.why || '' };
}

function selfCheck() {
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  add('发版账在册', !!books.SUBS['deploy-log']);
  add('打包状态进账：preset 带 apk_build 才记 packed', (function () {
    const a = collectBundleState({ preset: 'preflight,apk_build,publish_ota', steps: [] });
    const b = collectBundleState({ preset: 'preflight,publish_ota', steps: [] });
    return a.packed === true && b.packed === false;
  })());
  add('打包状态含 APK/OTA 版本对账字段', (function () {
    const s = collectBundleState({ preset: 'apk_build', steps: [{ id: 'apk_build', status: 'ok' }] });
    return 'bundledRev' in s && 'otaRev' in s && 'otaAhead' in s && 'gap' in s && s.apkBuild === 'ok';
  })());
  add('方案抽取真名（非恒空）', plansOf([{ msg: '方案 docs/03-参考-测试方案-2026-11-26.md 落地' }])
    .some(function (p) { return /测试方案/.test(p); }));
  add('失败账标未结', (function () {
    const r = writeRich({ at: new Date().toISOString(), ok: false, head: 'test', noAppend: true, steps: [
      { id: 'qa_local', status: 'error', fails: [{ gate: 'suite:x', causes: [{ text: 'x红' }] }] }] });
    return r.ok && r.row.unresolved.length > 0 && r.row.fails.length === 1;
  })());
  add('成功账红列表空', (function () {
    const r = writeRich({ at: new Date().toISOString(), ok: true, head: 'test', noAppend: true, steps: [{ id: 'qa_local', status: 'ok' }] });
    return r.ok && r.row.fails.length === 0;
  })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { ROOT: ROOT, commitsSince: commitsSince, plansOf: plansOf,
  lastSuccessfulHead: lastSuccessfulHead, writeRich: writeRich, selfCheck: selfCheck };

if (require.main === module) {
  const a = process.argv.slice(2);
  if (a[0] === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  console.log('发版富账：writeRich(rec) / --self-check');
}
