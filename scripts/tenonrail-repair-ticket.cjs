#!/usr/bin/env node
'use strict';
/**
 * 口径不符维修单（2026-11-24 主人令：只要我提「落刀后实现不符合要求」，都走维修单）
 *
 * 与另外两种单的分工（别混）：
 *   - `docs/wip/_修红器-立刻修.md`：机器红（套件/闸红），进红器管；
 *   - 写稿机 `--fill` 槽缺：稿没写完，写稿机管；
 *   - **本单**：产品件已落、机器也绿，但**实现与主人口径不一致**（实测：迷你条展开动画两轮“已修”其实没生效）。
 *
 * 规矩（不满足就拒，机器拦，不靠记性）：
 *   - `--open` 必须写现象（主人怎么描述的问题）与被指产品的文件清单；
 *   - `--fix` 之前必须有 `--root`（写根因），否则拒——防止用样式补丁糊过去；
 *   - `--close` 只认证据（主人手测结论或设备断言回执），不接受“我本地看着好了”；
 *   - 同一根因第二次开单：`--open` 时会记 `recurrence`，并在输出里提示该升级成判据。
 *
 * 用法：
 *   node scripts/tenonrail-repair-ticket.cjs --open --slug=<名> --phenomenon="<主人原话>" --files=content/a.js,content/b.css
 *   node scripts/tenonrail-repair-ticket.cjs --root --slug=<名> --cause="<根因，写清机制>"
 *   node scripts/tenonrail-repair-ticket.cjs --fix  --slug=<名> --commit=<sha>
 *   node scripts/tenonrail-repair-ticket.cjs --close --slug=<名> --evidence="<谁在什么上验的>"
 *   node scripts/tenonrail-repair-ticket.cjs --list [--open-only]
 *   node scripts/tenonrail-repair-ticket.cjs --self-check
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'docs', 'wip', '_维修');

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  if (hit) return hit.slice(name.length + 3);
  const i = argv.indexOf('--' + name);
  if (i >= 0 && argv[i + 1] && argv[i + 1].charAt(0) !== '-') return argv[i + 1];
  return '';
}
function has(argv, name) { return argv.indexOf('--' + name) >= 0; }

function fileOf(slug) {
  const s = String(slug || '').replace(/[\\/:*?"<>|\s]/g, '_');
  return path.join(DIR, s + '.json');
}
function read(slug) {
  try { return JSON.parse(fs.readFileSync(fileOf(slug), 'utf8')); } catch (e) { return null; }
}
function write(t) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(fileOf(t.slug), JSON.stringify(t, null, 2) + '\n', 'utf8');
  return t;
}
function all() {
  let names = [];
  try { names = fs.readdirSync(DIR).filter(function (f) { return /\.json$/.test(f); }); } catch (e) { names = []; }
  return names.map(function (f) {
    try { return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch (e) { return null; }
  }).filter(Boolean);
}

/** 给落刀机用：这些产品文件上有没有未关闭的口径不符单。 */
function openForFiles(files) {
  const want = (files || []).map(function (f) { return String(f).replace(/\\/g, '/'); });
  return all().filter(function (t) {
    if (t.state === 'closed') return false;
    const tf = (t.files || []).map(function (f) { return String(f).replace(/\\/g, '/'); });
    return tf.some(function (f) { return want.indexOf(f) >= 0; });
  });
}

function main() {
  const argv = process.argv.slice(2);
  if (has(argv, 'self-check')) {
    let bad = 0;
    const list = all();
    list.forEach(function (t) {
      if (!t.slug || !t.state) { bad += 1; return; }
      if (t.state !== 'open' && t.state !== 'root' && t.state !== 'fix' && t.state !== 'closed') bad += 1;
      if ((t.state === 'fix' || t.state === 'closed') && !t.root) bad += 1;
      if (t.state === 'closed' && !t.evidence) bad += 1;
    });
    console.log('[维修单] 自检：' + list.length + ' 张，坏 ' + bad);
    return bad === 0 ? 0 : 1;
  }

  if (has(argv, 'list')) {
    const openOnly = has(argv, 'open-only');
    const list = all().filter(function (t) { return !openOnly || t.state !== 'closed'; });
    console.log('[维修单] ' + list.length + ' 张' + (openOnly ? '（未关闭）' : ''));
    list.forEach(function (t) {
      console.log('  ' + (t.state === 'closed' ? '[已关] ' : '[' + t.state + '] ') + t.slug
        + '　' + String(t.phenomenon || '').slice(0, 50)
        + (t.recurrence > 1 ? '　⚠复发×' + t.recurrence : ''));
    });
    return 0;
  }

  const slug = argVal(argv, 'slug');
  if (!slug) {
    console.error('用法：--open/--root/--fix/--close --slug=<名> …（见文件头）');
    return 2;
  }

  if (has(argv, 'open')) {
    const phenomenon = argVal(argv, 'phenomenon');
    const files = argVal(argv, 'files').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!phenomenon) { console.error('[维修单] 拒：--phenomenon 必填（写主人怎么描述的问题）'); return 3; }
    if (!files.length) { console.error('[维修单] 拒：--files 必填（写被指产品件）'); return 3; }
    const old = read(slug);
    const t = {
      slug: slug,
      state: 'open',
      phenomenon: phenomenon,
      files: files,
      root: (old && old.root) || '',
      evidence: '',
      commits: (old && old.commits) || [],
      recurrence: old ? (Number(old.recurrence) || 1) + 1 : 1,
      openedAt: (old && old.openedAt) || new Date().toISOString(),
      updated: new Date().toISOString(),
    };
    write(t);
    console.log('[维修单] 已开：' + slug + '（复发×' + t.recurrence + '）');
    if (t.recurrence > 1) {
      console.log('[维修单] ! 同一张单被重复开＝同一个坑又踩：落完必须把判据补进套件，别只改代码。');
    }
    return 0;
  }

  const t = read(slug);
  if (!t) { console.error('[维修单] 没有这张单：' + slug + '（先 --open）'); return 3; }

  if (has(argv, 'root')) {
    const cause = argVal(argv, 'cause');
    if (!cause || cause.length < 10) {
      console.error('[维修单] 拒：--cause 必填且写清机制（≥10 字）。"改了个样式"不算根因。');
      return 3;
    }
    t.root = cause;
    t.state = 'root';
    t.updated = new Date().toISOString();
    write(t);
    console.log('[维修单] 根因已记：' + slug);
    return 0;
  }

  if (has(argv, 'fix')) {
    if (!t.root) { console.error('[维修单] 拒：还没写根因（先 --root），不许直接报修好'); return 3; }
    const commit = argVal(argv, 'commit');
    if (commit) t.commits = (t.commits || []).concat([commit]);
    t.state = 'fix';
    t.updated = new Date().toISOString();
    write(t);
    console.log('[维修单] 已记为已修（待证据关闭）：' + slug);
    return 0;
  }

  if (has(argv, 'close')) {
    const evidence = argVal(argv, 'evidence');
    if (!evidence) { console.error('[维修单] 拒：--evidence 必填（主人手测结论／设备断言回执）'); return 3; }
    if (!t.root) { console.error('[维修单] 拒：没有根因就关单＝没搞清为什么'); return 3; }
    t.evidence = evidence;
    t.state = 'closed';
    t.closedAt = new Date().toISOString();
    t.updated = t.closedAt;
    write(t);
    console.log('[维修单] 已关闭：' + slug);
    return 0;
  }

  console.error('用法：--open/--root/--fix/--close/--list/--self-check');
  return 2;
}

module.exports = { openForFiles: openForFiles, all: all, read: read, DIR: DIR };
if (require.main === module) process.exit(main());
