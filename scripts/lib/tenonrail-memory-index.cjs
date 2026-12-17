#!/usr/bin/env node
'use strict';
/**
 * 记忆馆总目录（2026-11-29 主人令）：统揽所有记忆，"直接问记忆馆"不现翻现网。
 *
 * 主人原话："记忆馆应该统揽所有记忆，压测脚本应该自动新建一个或几个账本，记录测试情况，
 * 记录脚本目录，以后所有关于架构机的事，都不要现去现网里翻，而都应该在记忆馆里能翻到才对。
 * 哪怕再多100本账，只要管理得当，也是可以接受的。"
 *
 * 设计（高效精准检索）：
 *   - 一本索引账 memory-index.jsonl：每条 {topic, keywords[], where, kind, note}
 *   - topic 是"问什么"，where 是"去哪找"（文件路径/账本/命令），keywords 用于精准匹配
 *   - 查：`--find=<问题>` → 按关键词打分排序，返回最相关的几条指路
 *   - 记：`--add --topic=.. --where=.. --keywords=a,b`  （脚本产出时自动记）
 *
 * 与机器记忆分工：机器记忆存"规矩/事件/摘要"（结论）；本索引存"去哪找"（导航）。
 * 用法：
 *   node scripts/lib/tenonrail-memory-index.cjs --find="压测脚本在哪" [--json]
 *   node scripts/tenonrail-console.cjs 账本馆 memory-index --add --topic=.. --where=.. --keywords=.. --note=.. --exec
 *   node scripts/lib/tenonrail-memory-index.cjs --list | --self-check
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const BOOK = path.join(ROOT, 'docs', '_机器账本', '册', 'memory-index.jsonl');

function rows(file = BOOK) {
  try { return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(function (l) { return JSON.parse(l); }); }
  catch (e) { return []; }
}

function add(o) { return appendIndex(BOOK,o); }
function appendIndex(file,o) {
  const r = {
    at: new Date().toISOString(),
    topic: String(o.topic || '').trim(),
    where: String(o.where || '').trim(),
    keywords: String(o.keywords || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean),
    kind: String(o.kind || 'file').trim(),
    note: String(o.note || '').slice(0, 200),
  };
  if (!r.topic || !r.where) throw new Error('--add 需要 --topic 和 --where');
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch (e) {}
  fs.appendFileSync(file, JSON.stringify(r) + '\n', 'utf8');
  return r;
}

/** 精准查找：关键词打分（命中越多分越高；topic 命中额外加权） */
function projectRows(file) {
  return rows(file).filter(row => !(row.where === '__selftest__' && row.note === '自检夹具' &&
    /^__自检_\d+$/.test(row.topic)));
}
function find(q,file = BOOK) {
  const s = String(q || '').trim();
  const words = s.toLowerCase().split(/[\s,，。？?、]+/).filter(function (w) { return w.length >= 2; });
  if (!words.length) return { query: s, hits: [], hint: '给个关键词（如"压测脚本在上帝类改造任务"）' };
  const scored = projectRows(file).map(function (r) {
    let score = 0;
    const topic = String(r.topic || '').toLowerCase();
    const kws = (r.keywords || []).map(function (k) { return String(k).toLowerCase(); });
    const note = String(r.note || '').toLowerCase();
    words.forEach(function (w) {
      if (topic.indexOf(w) >= 0) score += 3;
      if (kws.some(function (k) { return k.indexOf(w) >= 0 || w.indexOf(k) >= 0; })) score += 2;
      if (note.indexOf(w) >= 0) score += 1;
    });
    return { row: r, score: score };
  }).filter(function (x) { return x.score > 0; })
    .sort(function (a, b) { return b.score - a.score; });
  return { query: s, hits: scored.slice(0, 8).map(function (x) { return x.row; }),
    hint: scored.length ? '命中 ' + scored.length + ' 条，按相关度排' : '记忆馆没有这条，可能需要新增索引' };
}

function main() {
  const argv = process.argv.slice(2);
  const val = function (k) {
    const h = argv.filter(function (a) { return a.indexOf('--' + k + '=') === 0; })[0];
    return h ? h.slice(k.length + 3) : '';
  };
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-memory-index-'));
    const file = path.join(dir,'memory-index.jsonl');
    try {
      ck('空查询不炸', find('',file).hits.length === 0);
      const topic = '隔离索引自检';
      appendIndex(file,{topic,where:'示例位置',keywords:'自检,索引',note:'夹具'});
      ck('新增可查到',find(topic,file).hits.some(r=>r.topic === topic));
      ck('关键词打分命中',find('索引',file).hits.some(r=>r.topic === topic));
      ck('隔离索引账在盘',fs.existsSync(file));
    } finally {
      fs.rmSync(file,{force:true});fs.rmdirSync(dir);
    }
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  if (argv.indexOf('--add') >= 0) {
    console.error('[BLOCKED] 登记由 node scripts/tenonrail-console.cjs 账本馆 memory-index --add --topic=… --where=… --exec 派发');
    process.exit(7);
  }
  if (val('find')) {
    const r = find(val('find'));
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify(r, null, 2));
    else {
      console.log('[记忆馆索引] ' + r.hint);
      r.hits.forEach(function (x) {
        console.log('  · ' + x.topic + ' → ' + x.where + (x.note ? '（' + x.note + '）' : ''));
      });
    }
    process.exit(0);
  }
  if (argv.indexOf('--list') >= 0) {
    projectRows(BOOK).forEach(function (r) { console.log(r.topic + ' → ' + r.where); });
    process.exit(0);
  }
  console.error('用法：node scripts/lib/tenonrail-memory-index.cjs --find=<问题> | --list | --self-check；登记走中控 账本馆 memory-index --add --topic=.. --where=.. --exec');
  process.exit(2);
}

module.exports = { find: find, add: add, rows: rows, BOOK: BOOK };
if (require.main === module) main();
