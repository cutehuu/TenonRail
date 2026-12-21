#!/usr/bin/env node
'use strict';
/**
 * 写稿机 · 缺格/空稿骨架补全（2026-11-27，补上次"本次未做"的 --seed --repair 欠账）
 *
 * 病：诊断器 tenonrail-draft-repair.cjs 认出 empty/lack-cell 却标 ready:false——
 *     "底层 seed 只新建不覆盖，待补 --seed --repair 能力"。机器能诊断不能治，半套。
 * 治：tenonrail-plan-gate.cjs --shell 本来就会输出完整空骨架（stdout，不碰文件）。
 *     本零件把它补进**现稿缺失的节**：已有节一字不动，只追加缺的 ## 节。
 * 边界：只补空节，不改正文槽（fill 职责）、不开刀、不碰产品件、不猜内容。
 *
 * 用法：node scripts/lib/tenonrail-draft-repair-shell.cjs --check
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

/** 取稿里已有的 ## 节标题（纯函数） */
function headsOf(src) {
  const out = [];
  String(src || '').replace(/\r\n/g, '\n').split('\n').forEach(function (l) {
    const m = l.match(/^##\s+(.+?)\s*$/);
    if (m) out.push(m[1]);
  });
  return out;
}

/** 把骨架里缺的节整段追加；已有节不动（纯函数，可喂夹具测） */
function mergeShell(src, shell) {
  const a = String(src || '').replace(/\r\n/g, '\n');
  const b = String(shell || '').replace(/\r\n/g, '\n');
  const have = headsOf(a);
  const blocks = [];
  const lines = b.split('\n');
  let cur = null;
  lines.forEach(function (l) {
    if (/^##\s+/.test(l)) {
      if (cur) blocks.push(cur);
      cur = { head: (l.match(/^##\s+(.+?)\s*$/) || [])[1] || '', lines: [l] };
    } else if (cur) cur.lines.push(l);
  });
  if (cur) blocks.push(cur);
  const missing = blocks.filter(function (bl) {
    return bl.head && !have.some(function (h) { return h === bl.head || h.indexOf(bl.head) === 0; });
  });
  if (!missing.length) return { src: a, added: [], changed: false };
  const tail = missing.map(function (bl) { return bl.lines.join('\n').replace(/\s+$/, ''); }).join('\n\n');
  return { src: a.replace(/\s+$/, '') + '\n\n' + tail + '\n',
    added: missing.map(function (bl) { return bl.head; }), changed: true };
}

/** 对现稿落盘补全（--apply 才写）；genre 决定骨架体裁 */
function repairShell(planRel, opts) {
  const o = opts || {};
  let grant;
  if(o.apply){
    grant=require('./tenonrail-console-gate.cjs').verifyDraftRepair(ROOT,planRel);
    if(!grant.ok) return {ok:false,why:grant.why,added:[]};
  }
  const abs = grant?.absolute || (path.isAbsolute(planRel) ? planRel : path.join(ROOT,planRel));
  if (!fs.existsSync(abs)) return { ok: false, why: '稿不在盘：' + planRel, added: [] };
  const src = fs.readFileSync(abs, 'utf8');
  const sh = require('child_process').spawnSync(process.execPath,
    [path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs'), '--shell']
      .concat(o.genre ? ['--genre=' + o.genre] : []),
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (sh.status !== 0) return { ok: false, why: 'shell 生成失败：' + String(sh.stderr || '').slice(0, 120), added: [] };
  const m = mergeShell(src, sh.stdout || '');
  if (!m.changed) return { ok: true, added: [], why: '无缺节' };
  if (o.apply) {
    if(fs.readFileSync(abs,'utf8')!==src) return {ok:false,why:'写入前稿件有变化',added:[]};
    const output=src.includes('\r\n') ? m.src.replaceAll('\n','\r\n') : m.src;
    fs.writeFileSync(abs,output,'utf8');
  }
  return { ok: true, added: m.added, applied: !!o.apply };
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const src = '# 标题\n\n体裁：子稿\n\n## 已拍板\n\n1. x\n';
  const shell = '## 已拍板\n\n| # | 决定 |\n|---|---|\n\n## 落刀正文\n\n块 1：`a.js`。原文：\n\n```\nx\n```\n';
  const m = mergeShell(src, shell);
  ck('缺节被补：落刀正文追加', m.changed && m.added.indexOf('落刀正文') >= 0);
  ck('已有节不覆盖：已拍板仍是人写的 1. x', /^1\. x$/m.test(m.src) && !/\| # \| 决定 \|/.test(m.src));
  const m2 = mergeShell(m.src, shell);
  ck('幂等：再补一次无变化', !m2.changed && m2.added.length === 0);
  const m3 = mergeShell(src, '');
  ck('空骨架不改稿', !m3.changed);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { ROOT: ROOT, headsOf: headsOf, mergeShell: mergeShell,
  repairShell: repairShell, selfCheck: selfCheck };
if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  const plan = process.argv.filter(function (a) { return !a.startsWith('-'); })[0] || '';
  if (!plan) { console.error('用法：--self-check 或 <稿路径> [--apply]'); process.exit(2); }
  const r = repairShell(plan, { apply: process.argv.indexOf('--apply') >= 0 });
  console.log(JSON.stringify(r, null, 2));
  if(r.why?.startsWith('[BLOCKED]')) console.error(r.why);
  process.exit(r.ok ? 0 : r.why?.startsWith('[BLOCKED]') ? 7 : 1);
}
