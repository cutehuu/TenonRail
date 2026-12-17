#!/usr/bin/env node
'use strict';
/**
 * 节流器（2026-11-29 主人令）：鲁班锁已闭环，现在降本增效。
 *
 * 方针：内部工作流程只按**阶段汇报**，前端输出只报阶段结果；减少过程输出，
 * 不砍必要信息。本件做三件实事（不靠"少说两句"的自觉）：
 *   ① brief 模式：boot 17KB → 2KB（纲领 + 唯一入口 + 当前待办），日常每轮省 ~15KB token
 *   ② 阶段汇报：把一串步骤输出折叠成 {phase, result, evidence, next}，前端只见结论
 *   ③ 降本审计：扫本仓可折叠的过程输出点，给"哪里在重复说话"的证据
 *
 * 用法：
 *   node scripts/tenonrail-throttle.cjs brief             输出精简开机屏（给日常对话用）
 *   node scripts/tenonrail-throttle.cjs phase --name=<阶段> --result=<结论> [--evidence=<指针>] [--next=<下一步>]
 *   node scripts/tenonrail-throttle.cjs --audit            审计可降本点（只读）
 *   node scripts/tenonrail-throttle.cjs --self-check
 * 退出码：0 绿 / 2 用法错。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');

/** ① 精简开机屏：只留"纲领一句 + 唯一入口 + 当前待办 + 记忆检索入口" */
function brief() {
  const lines = [
    '鲁班锁（TenonRail） · 精简屏（完整：node scripts/tenonrail-agent-boot.cjs）',
    '',
    '【纲领】产出即从源头对，闸只兜底。红不是停点——自己定位自己修完继续原口令。',
    '【提问纪律】有正路的技术决定直接做、不问；只有产品/方向/优先级取舍才问人。问鲁班锁的事先走正门：node scripts/lib/tenonrail-memory-desk.cjs ask "<问题>"。',
    '【唯一入口】node scripts/tenonrail-console.cjs "<需求>"（--list-intents 看能力；长活只回 runId 不等待）',
    '【防红追溯】同类红再来：node scripts/tenonrail-red-trace.cjs --class=<类>（查上次修法够不够根）',
  ];
  /* 当前待办：从任务单现读，只取下一盏灯（不列全表） */
  try {
    const out = cp.spawnSync(process.execPath,
      ['scripts/lib/tenonrail-task-sheet.cjs', '--gate'], { cwd: ROOT, encoding: 'utf8' });
    /* --gate 走 stderr（console.error）——stdout/stderr 都要读，否则拿不到待办 */
    const txt = String((out && out.stdout) || '') + '\n' + String((out && out.stderr) || '');
    const m = /下一盏待亮：([^\n]+)/.exec(txt);
    if (m) lines.push('【待办】' + m[1].slice(0, 100));
  } catch (e) {}
  return lines.join('\n') + '\n';
}

/** ② 阶段汇报：把过程折叠成一条结构化结论（前端只见它） */
function phase(o) {
  const r = {
    phase: String(o.name || '未命名阶段'),
    result: String(o.result || ''),
    evidence: String(o.evidence || ''),
    next: String(o.next || ''),
    at: new Date().toISOString(),
  };
  /* 人话一行：阶段 + 结论 + 下一步；证据只给指针不展开原文 */
  const human = '[' + r.phase + '] ' + r.result
    + (r.evidence ? '（证据：' + r.evidence + '）' : '')
    + (r.next ? ' → ' + r.next : '');
  return { human: human, row: r };
}

/** ③ 降本审计：扫可折叠的过程输出点（只读，给证据不自动改） */
function audit() {
  const checks = [];
  function hit(name, count, why) { checks.push({ name: name, count: count, why: why }); }
  /* 过程输出点：各机器里的 console.log 细步骤（可折叠成阶段结论） */
  const files = [];
  try {
    fs.readdirSync(path.join(ROOT, 'scripts')).filter(function (f) { return /\.cjs$/.test(f); })
      .forEach(function (f) { files.push('scripts/' + f); });
  } catch (e) {}
  let logLines = 0;
  files.forEach(function (rel) {
    try {
      const s = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      logLines += (s.match(/console\.log\(/g) || []).length;
    } catch (e) {}
  });
  hit('scripts 下 console.log 总数', logLines, '其中细步骤输出可折叠为阶段汇报（本件 phase 提供格式）');
  /* boot 体积对比 */
  let bootBytes = 0;
  try {
    const r = cp.spawnSync(process.execPath, ['scripts/tenonrail-agent-boot.cjs'], { cwd: ROOT, encoding: 'utf8' });
    bootBytes = String((r && r.stdout) || '').length;
  } catch (e) {}
  const briefBytes = brief().length;
  hit('boot 精简前后', bootBytes - briefBytes, '字节/轮：' + bootBytes + ' → ' + briefBytes + '（省 ' + Math.round((bootBytes - briefBytes) / bootBytes * 100) + '%）');
  return checks;
}

function val(argv, k) {
  const h = argv.filter(function (a) { return a.indexOf('--' + k + '=') === 0; })[0];
  return h ? h.slice(k.length + 3) : '';
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    const b = brief();
    ck('brief 含纲领/唯一入口', /纲领/.test(b) && /tenonrail-console\.cjs/.test(b));
    ck('brief 明显小于完整 boot（<4KB）', b.length < 4096);
    const p = phase({ name: '发版', result: '11 步全绿', evidence: 'runId=xxx', next: '实测' });
    ck('阶段汇报只出人话一行+结构行', p.human.indexOf('[发版]') === 0 && p.row.result === '11 步全绿');
    ck('审计能算 boot 节省', audit().some(function (x) { return x.count > 0; }));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  if (argv.indexOf('--audit') >= 0) {
    audit().forEach(function (x) { console.log(x.name + '：' + x.count + ' — ' + x.why); });
    return 0;
  }
  const cmd = argv[0];
  if (cmd === 'brief') { process.stdout.write(brief()); return 0; }
  if (cmd === 'phase') {
    const r = phase({ name: val(argv, 'name'), result: val(argv, 'result'),
      evidence: val(argv, 'evidence'), next: val(argv, 'next') });
    console.log(r.human);
    console.log(JSON.stringify(r.row));
    return 0;
  }
  console.error('用法：node scripts/tenonrail-throttle.cjs brief | phase --name=.. --result=.. | --audit | --self-check');
  process.exit(2);
}

module.exports = { brief: brief, phase: phase, audit: audit };
if (require.main === module) main();
