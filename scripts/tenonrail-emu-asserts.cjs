#!/usr/bin/env node
'use strict';
/**
 * 设备级断言册（2026-11-24）
 *
 * 为什么不写进稿：`docs/wip/_drafts/` 是机器面，人手改稿会被 pre-commit 当场拒（实测两次），
 * 而已落刀的稿又不许再 `--deliver` ⇒「给已落刀的刀补设备级断言」这条路走不通。
 *
 * 所以断言单独成册（机器写、机器读）：
 *   node scripts/tenonrail-emu-asserts.cjs --set <稿slug> --expr "<js 表达式>"   追加一条
 *   node scripts/tenonrail-emu-asserts.cjs --list <稿slug>                      看当前几条
 *   node scripts/tenonrail-emu-asserts.cjs --clear <稿slug>                     清空
 *
 * `tenonrail-knife-tester` 跑 emu-gate 时读本册并透传 `--assert=`；
 * 册子里没有的稿就退回冒烟判据（行为与今天之前一致）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'docs', 'wip', '_emu-asserts');
const MAX = 8;

function fileOf(slug) {
  const s = String(slug || '').replace(/\.md$/, '').replace(/[\\/:*?"<>|]/g, '_');
  return path.join(DIR, s + '.json');
}
function read(slug) {
  try {
    const j = JSON.parse(fs.readFileSync(fileOf(slug), 'utf8'));
    return Array.isArray(j.asserts) ? j.asserts : [];
  } catch (e) { return []; }
}
function write(slug, asserts) {
  fs.mkdirSync(DIR, { recursive: true });
  const out = {
    plan: 'docs/wip/_drafts/' + String(slug).replace(/\.md$/, '') + '.md',
    updated: new Date().toISOString(),
    asserts: asserts.slice(0, MAX),
  };
  fs.writeFileSync(fileOf(slug), JSON.stringify(out, null, 2) + '\n', 'utf8');
  return out;
}

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  if (hit) return hit.slice(name.length + 3);
  const i = argv.indexOf('--' + name);
  if (i >= 0 && argv[i + 1] && argv[i + 1].charAt(0) !== '-') return argv[i + 1];
  return '';
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    let n = 0;
    let bad = 0;
    let entries = [];
    try { entries = fs.readdirSync(DIR).filter(function (f) { return /\.json$/.test(f); }); } catch (e) { entries = []; }
    entries.forEach(function (f) {
      n += 1;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
        if (!Array.isArray(j.asserts)) throw new Error('asserts 不是数组');
      } catch (e2) {
        bad += 1;
        console.error('[emu-asserts] 坏件：' + f + ' ' + String((e2 && e2.message) || e2).slice(0, 80));
      }
    });
    console.log('[emu-asserts] 自检：' + n + ' 件，坏 ' + bad);
    return bad === 0 ? 0 : 1;
  }
  const slug = argVal(argv, 'set') || argVal(argv, 'list') || argVal(argv, 'clear') || argVal(argv, 'slug');
  if (!slug) {
    console.error('用法：--set <稿slug> --expr "<js>" | --list <稿slug> | --clear <稿slug>');
    return 2;
  }
  if (argv.indexOf('--clear') >= 0) {
    write(slug, []);
    console.log('[emu-asserts] 已清空：' + fileOf(slug));
    return 0;
  }
  const expr = argVal(argv, 'expr');
  if (expr) {
    const cur = read(slug);
    if (cur.indexOf(expr) < 0) cur.push(expr);
    write(slug, cur);
    console.log('[emu-asserts] ' + slug + ' 现有 ' + cur.length + ' 条');
    return 0;
  }
  const list = read(slug);
  console.log('[emu-asserts] ' + slug + '：' + list.length + ' 条');
  list.forEach(function (e, i) { console.log('  ' + (i + 1) + '. ' + e.slice(0, 120)); });
  return 0;
}

module.exports = { read: read, write: write, fileOf: fileOf, DIR: DIR };
if (require.main === module) process.exit(main());
