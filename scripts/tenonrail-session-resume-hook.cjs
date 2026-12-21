#!/usr/bin/env node
/**
 * 机器本体 · SessionStart 读账接续钩（2026-12-20 主人令：随时换窗无缝衔接）。
 *
 * 新窗口开机自动读上一窗的逐字账 + 机器记忆，注入 additional_context。
 * 这才是"换窗接上"的机器强制触发——不靠 agent 记得跑 recall。
 *
 * 逻辑在本体件（scripts/），插件缓存只放薄转发注册——跟其它钩子同源、可维护、走机器账。
 * 自含：只读本地文件，不联网、不写账、不改产品。读不到就诚实留空，不编上下文。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

function readJson(f, fb) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return fb; } }
function out(ctx) { process.stdout.write(JSON.stringify(ctx ? { additional_context: ctx } : {}) + '\n'); }

function machineRoot() {
  /* 本体件：自己就在 <机器根>/scripts/ 下，先用自身位置定位——不依赖 env 或绑定文件。 */
  const self = path.resolve(__dirname, '..');
  if (fs.existsSync(path.join(self, 'config', 'projects', 'registry.json'))) return self;
  const env = process.env.TENONRAIL_ARCHON_HOME;
  if (env && fs.existsSync(path.join(env, 'scripts'))) return env;
  /* 从 cwd 向上找机器根（任何"鲁班锁能开机的地方"＝有 config/projects/registry.json 的目录）。 */
  let dir = process.cwd();
  for (;;) {
    if (fs.existsSync(path.join(dir, 'config', 'projects', 'registry.json')) && fs.existsSync(path.join(dir, 'scripts'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  /* 各宿主 skill 绑定兜底：优先 TENONRAIL_SKILL_ROOT，再遍历常见宿主目录——不写死单一宿主。 */
  const skillRoots = [process.env.TENONRAIL_SKILL_ROOT];
  for (const h of ['.workbuddy', '.codex', '.cursor', '.claude']) skillRoots.push(path.join(os.homedir(), h, 'skills', 'tenonrail'));
  for (const sr of skillRoots) {
    if (!sr) continue;
    const b = readJson(path.join(sr, 'config', 'machine-root.json'), null);
    if (b && b.machineRoot && fs.existsSync(path.join(b.machineRoot, 'scripts'))) return b.machineRoot;
  }
  return '';
}

function dialogueDigest(root, n) {
  const dir = path.join(root, 'docs', '_机器账本', '对话账');
  if (!fs.existsSync(dir)) return [];
  const all = [];
  try {
    for (const day of fs.readdirSync(dir)) {
      const dd = path.join(dir, day);
      if (!fs.statSync(dd).isDirectory()) continue;
      for (const host of fs.readdirSync(dd)) {
        const hd = path.join(dd, host);
        if (!fs.statSync(hd).isDirectory()) continue;
        for (const file of fs.readdirSync(hd).filter(f => /\.jsonl$/.test(f))) {
          const rows = fs.readFileSync(path.join(hd, file), 'utf8').split(/\r?\n/).filter(Boolean);
          for (const line of rows) { try { const r = JSON.parse(line); if (r.ownerText) all.push(r); } catch (e) {} }
        }
      }
    }
  } catch (e) { return []; }
  return all.slice(-n).map(function (r) {
    const who = String(r.ownerText || '').replace(/\s+/g, ' ').slice(0, 120);
    return '- ' + (r.ownerClock || '') + ' 主人：' + who;
  });
}

function memoryDigest(root, n) {
  const f = path.join(root, 'docs', '_机器记忆', '_机器记忆.jsonl');
  if (!fs.existsSync(f)) return [];
  try {
    return fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).slice(-n).map(function (line) {
      const r = JSON.parse(line);
      return '- [' + r.kind + '] ' + String(r.text || '').replace(/\s+/g, ' ').slice(0, 100);
    });
  } catch (e) { return []; }
}

const root = machineRoot();
if (!root) {
  out('【跨窗接续】机器根未定位（设 TENONRAIL_ARCHON_HOME 或从机器仓目录开机）。本窗未自动接上上文，先解决机器根再谈接续。');
} else {
  const recent = dialogueDigest(root, 8);
  const mem = memoryDigest(root, 3);
  const lines = ['【跨窗接续 · 开机自动读账】本窗是新接手的，上文已自动接上（机器根：' + root + '）：'];
  if (mem.length) lines.push('近期机器记忆：\n' + mem.join('\n'));
  if (recent.length) lines.push('最近逐字对话（主人侧）：\n' + recent.join('\n'));
  if (!mem.length && !recent.length) lines.push('（本窗账册暂无可读条目，不编上下文）');
  lines.push('动手前据此回答"现在到哪一步、还差什么"，不要凭空接话。逐字全文：在机器根跑 node scripts/tenonrail-dialogue-autolog.cjs --resume（机器根：' + root + '）');
  out(lines.join('\n'));
}
