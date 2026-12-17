#!/usr/bin/env node
'use strict';
/**
 * 一次性迁移器：把 .workbuddy/memory/MEMORY.md 的机器级约定迁入机器记忆。
 * 不删源文件（软件记忆保留历史），只写入 docs/_机器记忆/。
 * 用法：node scripts/lib/tenonrail-machine-memory-migrate.cjs [--dry-run]
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const mm = require('./tenonrail-machine-memory.cjs');
const SRC = path.join(ROOT, '.workbuddy/memory/MEMORY.md');

function sections(md) {
  const out = [];
  let title = '', body = [];
  String(md || '').split(/\r?\n/).forEach(function (line) {
    if (/^##\s+/.test(line)) {
      if (title) out.push({ title: title, body: body.join('\n').trim() });
      title = line.replace(/^##\s+/, '').trim();
      body = [];
    } else if (title) body.push(line);
  });
  if (title) out.push({ title: title, body: body.join('\n').trim() });
  return out;
}

/** 日日志迁移：纠正/自纠/口径变更 → event；其余工作摘要 → note */
function classifyDaily(title, body) {
  const t = title + body;
  if (/(纠正|自纠|追问|口径|拍板|涂绿|误报|漏点|重定义|判定纠偏)/.test(t)) return 'event';
  return 'note';
}

function main() {
  const dry = process.argv.indexOf('--dry-run') >= 0;
  const dailyIdx = process.argv.indexOf('--daily');
  const src = dailyIdx >= 0 && process.argv[dailyIdx + 1]
    ? path.join(ROOT, '.workbuddy/memory', process.argv[dailyIdx + 1]) : SRC;
  let md = '';
  try { md = fs.readFileSync(src, 'utf8'); } catch (e) {
    console.error('读不到软件记忆：' + src); process.exit(1);
  }
  const secs = sections(md);
  const written = [];
  secs.forEach(function (s) {
    if (!s.body) return;
    const text = s.title + '\n' + s.body;
    const kind = dailyIdx >= 0 ? classifyDaily(s.title, s.body) : 'rule';
    if (dry) { written.push('DRY [' + kind + '] ' + s.title + '（' + text.length + ' 字）'); return; }
    const r = mm.write(kind, text, { source: '软件记忆迁移:' + path.basename(src) });
    written.push(r.ok ? (r.updated ? '更新 ' : '新记 ') + '[' + kind + '] ' + s.title + ' → ' + r.id
      : '失败 ' + s.title + '：' + r.why);
  });
  written.forEach(function (l) { console.log(l); });
  if (!dry) {
    const b = mm.boot();
    console.log('[迁移完成] 机器记忆共 ' + b.total + ' 条（规矩 ' + b.rules + '／事件 ' + b.events + '／摘要 ' + b.notes + '）');
  }
  process.exit(0);
}
if (require.main === module) main();
module.exports = { sections: sections, main: main };
