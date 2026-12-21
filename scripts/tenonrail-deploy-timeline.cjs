#!/usr/bin/env node
'use strict';
/**
 * 发布运行时间线（2026-11-11 EVOLVE-2）
 *
 * 为什么：发版「为什么慢」以前只能靠人数日志行（日志还没有时间戳）。pipeline 其实每步都算了 ms，
 * 现在由 deploy-orchestrator 一轮一行写进 docs/plan-exec/发布记录/deploy-runs.jsonl，这里出读数。
 *
 * 用法：
 *   node scripts/tenonrail-deploy-timeline.cjs              最近 10 轮：总时长 + 最慢三步
 *   node scripts/tenonrail-deploy-timeline.cjs --last=30
 *   node scripts/tenonrail-deploy-timeline.cjs --steps      各步耗时（中位/最慢）
 *   node scripts/tenonrail-deploy-timeline.cjs --json
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'docs', 'plan-exec', '发布记录', 'deploy-runs.jsonl');

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

function load() {
  if (!fs.existsSync(FILE)) return [];
  return fs.readFileSync(FILE, 'utf8').split(/\r?\n/).filter(Boolean).map(function (l) {
    try { return JSON.parse(l); } catch (e) { return null; }
  }).filter(Boolean);
}

function sec(ms) { return (Number(ms) / 1000).toFixed(1) + 's'; }
function median(a) {
  if (!a.length) return 0;
  const s = a.slice().sort(function (x, y) { return x - y; });
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

function main() {
  const argv = process.argv.slice(2);
  const runs = load();
  const last = Number(argVal(argv, 'last') || 10);
  if (!runs.length) {
    console.log('[timeline] 还没有运行记录（' + path.relative(ROOT, FILE).replace(/\\/g, '/') + '）');
    process.exit(0);
  }
  const tail = runs.slice(-last);
  if (argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify({ file: FILE, total: runs.length, runs: tail }, null, 2) + '\n');
    process.exit(0);
  }
  console.log('[timeline] 共 ' + runs.length + ' 轮记录，展示最近 ' + tail.length + ' 轮：');
  tail.forEach(function (r) {
    const slow = (r.steps || []).slice().sort(function (a, b) { return b.ms - a.ms; }).slice(0, 3)
      .map(function (s) { return s.id + ' ' + sec(s.ms); }).join('／');
    console.log('  ' + String(r.at || '').slice(5, 16).replace('T', ' ')
      + '  ' + (r.ok ? 'ok ' : 'FAIL') + '  ' + sec(r.total_ms)
      + '  head=' + (r.head || '?') + '  rev=' + (r.revision || '?')
      + '  最慢：' + slow);
  });
  if (argv.indexOf('--steps') >= 0) {
    const by = {};
    runs.forEach(function (r) {
      (r.steps || []).forEach(function (s) { (by[s.id] = by[s.id] || []).push(Number(s.ms) || 0); });
    });
    console.log('[timeline] 各步（全部 ' + runs.length + ' 轮）：');
    Object.keys(by).sort(function (a, b) { return median(by[b]) - median(by[a]); }).forEach(function (id) {
      console.log('  ' + id.padEnd(16) + ' 中位 ' + sec(median(by[id])) + '  最慢 ' + sec(Math.max.apply(null, by[id])) + '  次数 ' + by[id].length);
    });
  }
  if (argv.indexOf('--steps') >= 0) process.exit(0);
  /* 默认：若最慢一步占比过半，点名它——这就是「一小时」的真身 */
  const lastRun = tail[tail.length - 1];
  const steps = (lastRun.steps || []).slice().sort(function (a, b) { return b.ms - a.ms; });
  if (steps.length && lastRun.total_ms > 0 && steps[0].ms / lastRun.total_ms > 0.5) {
    console.log('[timeline] 最近一轮 ' + Math.round(steps[0].ms / lastRun.total_ms * 100) + '% 花在 `' + steps[0].id + '`（'
      + sec(steps[0].ms) + '／' + sec(lastRun.total_ms) + '）');
  }
}

module.exports = { load: load };

if (require.main === module) main();
