#!/usr/bin/env node
/**
 * 鲁班锁 · 开屏动画 GIF
 *
 * 正门只动 content/chazuo-assets/images/splash/。
 * 不改 SplashScreen show/hide，不涂 html。
 *
 *   node scripts/splash-clips.cjs list
 *   node scripts/splash-clips.cjs add <LOCAL_E>/clip.gif
 *   node scripts/splash-clips.cjs remove video7
 *   node scripts/splash-clips.cjs hold video3 2026-01-28 2026-02-12
 *   node scripts/splash-clips.cjs hold video1,video2 2026-10-01 2026-10-07
 *   node scripts/splash-clips.cjs unhold
 *   node scripts/splash-clips.cjs unhold 2026-01-28
 *
 * remove = 永久删文件，旧包残留靠 skip.txt 不再播。
 * hold = 节日限时只用这几张，其它文件留着，过期自动恢复。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const { readCatalog, writeCatalog, uniqueGifNames: uniqueCatalogNames, SITE_DIR } = require('./splash-pack.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'content', 'chazuo-assets', 'images', 'splash');
const SKIP_PATH = path.join(DIR, 'skip.txt');
const CAL_PATH = path.join(DIR, 'calendar.txt');

function fail(msg) {
  console.error('[splash-clips] ' + msg);
  process.exit(1);
}

function listGifs() {
  if (!fs.existsSync(DIR)) {
    return [];
  }
  return fs.readdirSync(DIR)
    .filter((n) => /\.gif$/i.test(n))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function readSkip() {
  if (!fs.existsSync(SKIP_PATH)) {
    return [];
  }
  return fs.readFileSync(SKIP_PATH, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line && !line.startsWith('#'))
    .map(asGif);
}

function writeSkip(names) {
  const uniq = uniqueGifNames(names);
  fs.writeFileSync(SKIP_PATH, [
    '# 永久不用。删片：node scripts/splash-clips.cjs remove video7',
    '# 文件已删；这里只挡旧 OTA 残留。节日限时用 calendar.txt / hold。',
    ...uniq,
    '',
  ].join('\n'));
}

function readCalendar() {
  if (!fs.existsSync(CAL_PATH)) {
    return [];
  }
  const rows = [];
  fs.readFileSync(CAL_PATH, 'utf8').split(/\r?\n/).forEach((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) {
      return;
    }
    const m = line.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{4}-\d{2}-\d{2})\s+(.+)$/);
    if (!m) {
      return;
    }
    rows.push({
      from: m[1],
      to: m[2],
      names: m[3].split(/[,，\s]+/).map(asGif).filter(Boolean),
    });
  });
  return rows.filter((row) => row.names.length);
}

function writeCalendar(rows) {
  const body = [
    '# 节日限时。其它 GIF 不删，过期自动恢复。',
    '#   node scripts/splash-clips.cjs hold video3 2026-01-28 2026-02-12',
    '#   node scripts/splash-clips.cjs hold video1,video2 2026-10-01 2026-10-07',
    '#   node scripts/splash-clips.cjs unhold',
    '# 格式：from to name,name   日期按上海日历，闭区间。',
  ];
  rows.forEach((row) => {
    if (!row.names.length) {
      return;
    }
    body.push(row.from + ' ' + row.to + ' ' + row.names.join(','));
  });
  body.push('');
  fs.writeFileSync(CAL_PATH, body.join('\n'));
}

function asGif(raw) {
  let n = String(raw || '').trim().toLowerCase();
  n = n.replace(/^.*[\\/]/, '');
  if (!n) {
    return '';
  }
  if (/^\d+$/.test(n)) {
    n = 'video' + n;
  }
  if (!n.endsWith('.gif')) {
    n += '.gif';
  }
  return n;
}

function uniqueGifNames(names) {
  return uniqueCatalogNames(names);
}

function clipName(raw) {
  const n = asGif(raw);
  if (!/^video\d+\.gif$/.test(n)) {
    fail('name must be videoN.gif (got ' + (raw || '') + ')');
  }
  return n;
}

function clipNames(raw) {
  return String(raw || '')
    .split(/[,，]/)
    .map(clipName);
}

function dateOk(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
}

function todayShanghai() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
}

function inWindow(day, from, to) {
  return day >= from && day <= to;
}

function activeHold(day) {
  const names = [];
  readCalendar().forEach((row) => {
    if (inWindow(day, row.from, row.to)) {
      names.push.apply(names, row.names);
    }
  });
  return uniqueGifNames(names);
}

function nextName() {
  const used = new Set(listGifs().map((n) => n.toLowerCase()));
  let i = 1;
  while (used.has('video' + i + '.gif')) {
    i += 1;
  }
  return 'video' + i + '.gif';
}

function cmdList() {
  const skip = new Set(readSkip());
  const day = todayShanghai();
  const hold = new Set(activeHold(day));
  const files = listGifs();
  files.forEach((name) => {
    let mark = 'on';
    if (skip.has(name.toLowerCase())) {
      mark = 'skip';
    } else if (hold.size && hold.has(name.toLowerCase())) {
      mark = 'hold';
    } else if (hold.size) {
      mark = 'wait';
    }
    console.log(mark + '\t' + name);
  });
  skip.forEach((name) => {
    if (!files.some((f) => f.toLowerCase() === name)) {
      console.log('gone\t' + name);
    }
  });
  readCalendar().forEach((row) => {
    const live = inWindow(day, row.from, row.to) ? 'live' : 'soon';
    console.log(live + '\t' + row.from + '..' + row.to + '\t' + row.names.join(','));
  });
  console.log('[splash-clips] today=' + day + ' files=' + files.length
    + ' hold=' + hold.size + ' skip=' + skip.size);
}

function cmdAdd(srcArg) {
  if (!srcArg) {
    fail('usage: node scripts/splash-clips.cjs add <file.gif>');
  }
  const src = path.resolve(srcArg);
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
    fail('not a file: ' + src);
  }
  if (!/\.gif$/i.test(src)) {
    fail('only .gif（开屏播的是 GIF）');
  }
  if (!fs.existsSync(DIR)) {
    fs.mkdirSync(DIR, { recursive: true });
  }
  const destName = nextName();
  fs.copyFileSync(src, path.join(DIR, destName));
  fs.mkdirSync(SITE_DIR, { recursive: true });
  fs.copyFileSync(src, path.join(SITE_DIR, destName));
  writeSkip(readSkip().filter((n) => n !== destName));
  const cat = readCatalog();
  if (cat.gifs.indexOf(destName) < 0) {
    cat.gifs.push(destName);
  }
  writeCatalog(cat);
  console.log('[splash-clips] added ' + destName + '（线上抽取，不进 APK/OTA）');
  console.log('[splash-clips] next: FTP splash/' + destName + ' + splash/catalog.json');
}

function cmdRemove(nameArg) {
  if (!nameArg) {
    fail('usage: node scripts/splash-clips.cjs remove video7');
  }
  const name = clipName(nameArg);
  const dest = path.join(DIR, name);
  if (fs.existsSync(dest)) {
    fs.unlinkSync(dest);
    console.log('[splash-clips] deleted ' + name);
  } else {
    console.log('[splash-clips] already gone ' + name);
  }
  const skip = readSkip();
  if (skip.indexOf(name) < 0) {
    skip.push(name);
  }
  writeSkip(skip);
  writeCalendar(readCalendar().map((row) => ({
    from: row.from,
    to: row.to,
    names: row.names.filter((n) => n !== name),
  })).filter((row) => row.names.length));
  const cat = readCatalog();
  cat.gifs = cat.gifs.filter((n) => n !== name);
  cat.ota = cat.ota.filter((n) => n !== name);
  writeCatalog(cat);
  const siteGif = path.join(SITE_DIR, name);
  if (fs.existsSync(siteGif)) {
    fs.unlinkSync(siteGif);
  }
  console.log('[splash-clips] skip += ' + name + '（文件不留）');
  console.log('[splash-clips] next: ota-only + FTP splash/catalog.json');
}

function cmdHold(namesArg, fromArg, toArg) {
  if (!namesArg || !dateOk(fromArg) || !dateOk(toArg)) {
    fail('usage: node scripts/splash-clips.cjs hold video3 2026-01-28 2026-02-12');
  }
  if (fromArg > toArg) {
    fail('from must be <= to');
  }
  const names = clipNames(namesArg);
  const skip = new Set(readSkip());
  const have = new Set(listGifs().map((n) => n.toLowerCase()));
  names.forEach((name) => {
    if (skip.has(name) || !have.has(name)) {
      fail(name + ' 不在片库（先 add，或已经 remove）');
    }
  });
  const rows = readCalendar().filter((row) => !(row.from === fromArg && row.to === toArg));
  rows.push({ from: fromArg, to: toArg, names: names });
  rows.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  writeCalendar(rows);
  console.log('[splash-clips] hold ' + names.join(',') + ' ' + fromArg + '..' + toArg);
  console.log('[splash-clips] 其它片不删。next: ota-only');
}

function cmdUnhold(fromArg) {
  if (!fromArg || fromArg === 'all') {
    writeCalendar([]);
    console.log('[splash-clips] unhold all');
    console.log('[splash-clips] next: ota-only');
    return;
  }
  if (!dateOk(fromArg)) {
    fail('usage: node scripts/splash-clips.cjs unhold [2026-01-28|all]');
  }
  const next = readCalendar().filter((row) => row.from !== fromArg);
  writeCalendar(next);
  console.log('[splash-clips] unhold from ' + fromArg + ' left=' + next.length);
  console.log('[splash-clips] next: ota-only');
}

function usage() {
  console.log('node scripts/splash-clips.cjs list');
  console.log('node scripts/splash-clips.cjs add <file.gif>');
  console.log('node scripts/splash-clips.cjs remove video7');
  console.log('node scripts/splash-clips.cjs hold video3 2026-01-28 2026-02-12');
  console.log('node scripts/splash-clips.cjs hold video1,video2 2026-10-01 2026-10-07');
  console.log('node scripts/splash-clips.cjs unhold');
}

const cmd = String(process.argv[2] || '').trim();
if (cmd === 'list') {
  cmdList();
} else if (cmd === 'add') {
  cmdAdd(process.argv[3]);
} else if (cmd === 'remove' || cmd === 'rm' || cmd === 'del') {
  cmdRemove(process.argv[3]);
} else if (cmd === 'hold' || cmd === 'use') {
  cmdHold(process.argv[3], process.argv[4], process.argv[5]);
} else if (cmd === 'unhold' || cmd === 'clear-hold') {
  cmdUnhold(process.argv[3]);
} else {
  usage();
  if (cmd) {
    process.exit(1);
  }
}
