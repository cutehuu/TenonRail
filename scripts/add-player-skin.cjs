#!/usr/bin/env node
/**
 * 刀 11 组装：沉浸 GIF 皮肤（抄荷塘：chrome/lyric immersive，bg gif，白钮）。
 * 氛围音入口：extras.hasAudio / audioAsset。现在可空；以后同一命令加 --audio。
 *
 * 热更即可（壳 ≥ 本门 LIVE spec 之后）。不要再给每个 id 加 Java case。
 * 新画法（新 bg/chrome）仍要打 APK。
 *
 *   node scripts/add-player-skin.cjs --id jiangnan --label 江南水乡 --mp4 assets/stage1.mp4
 *   node scripts/add-player-skin.cjs --id jiangnan --audio /sound/jiangnan.mp3
 *   node scripts/add-player-skin.cjs --table scripts/player-skins.scenic.json
 *
 * 缩略图两行必须是符合主题的诗句。表上写 poem1 / poem2，缺则停，不许用名称顶。
 *
 * 写表先落临时文件再覆盖，锁文件重试；仍失败则提示图已在、只补表（--skip-gif）。
 */
'use strict';
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
const { convertMp4ToGif } = require('./lib/mp4-to-gif.cjs');
const { makeStoreThumbs, POEMS } = require('./make-skin-preview.cjs');

const ROOT = repoRoot();
const REG = path.join(ROOT, 'content/player-shell/mode/playerModeRegistry.js');
const MODES = path.join(ROOT, 'content/player-shell/mode/immersivePlayerModes.js');
const SHEET = path.join(ROOT, 'content/player-shell/mode/playerModeSheet.js');
const JAVA = path.join(ROOT, 'mobile/android/app/src/main/java/com/sample-project/app/SdyPlayerMode.java');
const FALLBACK_JS = path.join(ROOT, 'content/js/sample-projectNativePlayer.js');
const FALLBACK_JAVA = path.join(ROOT, 'mobile/android/app/src/main/java/com/sample-project/app/SdyNativePlayerPage.java');
const SPEC_REG = path.join(ROOT, 'regression/local/native-skin-spec.cjs');
const ACCEPT = path.join(ROOT, 'regression/local/crash-log-accept.cjs');
const GIF_DIR = path.join(ROOT, 'content/chazuo-assets/images');

function read(p) {
  return fs.readFileSync(p, 'utf8');
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function isLockErr(err) {
  const blob = String((err && err.code) || '') + ' ' + String((err && err.message) || '');
  return /UNKNOWN|EBUSY|EPERM|EACCES|EAGAIN/.test(blob);
}

function write(p, s) {
  const tmp = p + '.' + process.pid + '.tmp';
  let last;
  let i;
  for (i = 0; i < 8; i++) {
    try {
      fs.writeFileSync(tmp, s);
      fs.copyFileSync(tmp, p);
      try { fs.unlinkSync(tmp); } catch (eUn) { /* ignore */ }
      return;
    } catch (err) {
      last = err;
      try { fs.unlinkSync(tmp); } catch (eTmp) { /* ignore */ }
      if (!isLockErr(err)) {
        throw err;
      }
      sleepMs(200 * (i + 1));
    }
  }
  throw last;
}

function parseArgs(argv) {
  const out = { skins: [], table: '', skipGif: false, store: false, legacy: false, remove: false };
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    const n = argv[i + 1];
    if (a === '--table' && n) {
      out.table = n;
      i += 2;
      continue;
    }
    if (a === '--skip-gif') {
      out.skipGif = true;
      i += 1;
      continue;
    }
    if (a === '--store') {
      out.store = true;
      i += 1;
      continue;
    }
    if (a === '--legacy-ota') {
      out.legacy = true;
      i += 1;
      continue;
    }
    if (a === '--remove') {
      out.remove = true;
      i += 1;
      continue;
    }
    if (a === '--id' && n) {
      out.skins.push({ id: n, label: '', mp4: '', desc: '', audio: '', gif: '', poem1: '', poem2: '', bg: '', bgAsset: '', cat: '', thumb: '' });
      i += 2;
      continue;
    }
    const cur = out.skins[out.skins.length - 1];
    if (cur && a === '--label' && n) {
      cur.label = n;
      i += 2;
      continue;
    }
    if (cur && a === '--bg' && n) {
      cur.bg = n;
      i += 2;
      continue;
    }
    if (cur && a === '--bg-asset' && n) {
      cur.bgAsset = n;
      i += 2;
      continue;
    }
    if (cur && a === '--cat' && n) {
      cur.cat = n;
      i += 2;
      continue;
    }
    if (cur && a === '--thumb' && n) {
      cur.thumb = n;
      i += 2;
      continue;
    }
    if (cur && a === '--mp4' && n) {
      cur.mp4 = n;
      i += 2;
      continue;
    }
    if (cur && a === '--desc' && n) {
      cur.desc = n;
      i += 2;
      continue;
    }
    if (cur && a === '--audio' && n) {
      cur.audio = n;
      i += 2;
      continue;
    }
    if (cur && a === '--gif' && n) {
      cur.gif = n;
      i += 2;
      continue;
    }
    if (cur && a === '--poem1' && n) {
      cur.poem1 = n;
      i += 2;
      continue;
    }
    if (cur && a === '--poem2' && n) {
      cur.poem2 = n;
      i += 2;
      continue;
    }
    throw new Error('unknown arg ' + a);
  }
  if (out.table) {
    const abs = path.isAbsolute(out.table) ? out.table : path.join(ROOT, out.table);
    const raw = JSON.parse(read(abs));
    const rows = raw.skins || raw;
    rows.forEach(function (row) {
      out.skins.push({
        id: row.id,
        label: row.label || row.id,
        mp4: row.mp4 || '',
        desc: row.desc || '',
        audio: row.audio || '',
        gif: row.gif || '',
        poem1: row.poem1 || '',
        poem2: row.poem2 || '',
        bg: row.bg || '',
        bgAsset: row.bgAsset || '',
        cat: row.cat || '',
        thumb: row.thumb || '',
      });
    });
  }
  if (!out.skins.length) {
    throw new Error('need --id/--label/--mp4 or --table');
  }
  out.skins.forEach(function (s) {
    if (!/^[a-z][a-z0-9_]*$/.test(s.id)) {
      throw new Error('bad id ' + s.id);
    }
    if (!s.label) s.label = s.id;
    const known = POEMS[s.id];
    if (!s.poem1 && known) s.poem1 = known[0];
    if (!s.poem2 && known) s.poem2 = known[1];
    if (!s.poem1 || !s.poem2) {
      throw new Error('表上要写符合主题的诗句 poem1/poem2: ' + s.id);
    }
  });
  return out;
}

function replaceOnce(src, find, repl, label) {
  if (src.indexOf(repl) !== -1 && src.indexOf(find) === -1) {
    return src;
  }
  if (src.indexOf(find) === -1) {
    throw new Error('anchor missing: ' + label);
  }
  return src.replace(find, repl);
}

function appendIdList(src, varName, ids) {
  const re = new RegExp(varName + ' = \\[([^\\]]*)\\]');
  const m = src.match(re);
  if (!m) throw new Error('missing ' + varName);
  const cur = m[1].split(',').map(function (s) {
    return s.replace(/['"\s]/g, '');
  }).filter(Boolean);
  ids.forEach(function (id) {
    if (cur.indexOf(id) < 0) cur.push(id);
  });
  const next = varName + ' = [' + cur.map(function (id) { return "'" + id + "'"; }).join(', ') + ']';
  return src.replace(re, next);
}

function jsSpecLine(skin) {
  const audio = skin.audio || '';
  const hasAudio = !!audio;
  return (
    '        ' + skin.id + ': { nativeUi: true, chrome: \'immersive\', bg: \'gif\', lyric: \'immersive\', vinyl: false, extras: { hasAudio: '
    + hasAudio + ', hasEffect: false, audioAsset: \'' + audio + '\', effectId: \'\', bgAsset: \'/images/'
    + skin.id + '.gif\', vinylDisc: \'\', vinylArm: \'\', seekFill: \'FFFFFF\', seekTrack: \'73FFFFFF\', seekText: \'FFFFFFFF\' } }'
  );
}

function patchRegistry(src, skins) {
  let next = src;
  next = appendIdList(next, 'IMMERSIVE_MODE_IDS', skins.map(function (s) { return s.id; }));
  next = appendIdList(next, 'SHEET_ORDER', skins.map(function (s) { return s.id; }));
  skins.forEach(function (skin) {
    const line = jsSpecLine(skin);
    if (next.indexOf(skin.id + ': { nativeUi:') >= 0) {
      next = next.replace(new RegExp('        ' + skin.id + ': \\{ nativeUi:[\\s\\S]*?\\} \\}'), line);
      return;
    }
    if (!/        wave: \{ nativeUi:[\s\S]*?\} \}/.test(next)) {
      throw new Error('NATIVE_MODE_SPEC wave row missing');
    }
    next = next.replace(/(        wave: \{ nativeUi:[\s\S]*?\} \})/, '$1,\n' + line);
  });
  return next;
}

function patchModes(src, skins) {
  let next = src;
  skins.forEach(function (skin) {
    if (next.indexOf("id: '" + skin.id + "'") >= 0) {
      return;
    }
    const block = [
      '            create({',
      "                id: '" + skin.id + "',",
      "                label: '" + skin.label + "',",
      "                desc: '" + (skin.desc || skin.label) + "',",
      "                icon: '〰️',",
      '            }, els),',
    ].join('\n');
    next = replaceOnce(next, '        ];\n    }', block + '\n        ];\n    }', 'immersivePlayerModes end');
  });
  return next;
}

function patchSheet(src, skins) {
  let next = src;
  const ids = skins.map(function (s) { return s.id; });
  const catRe = /ids: \['cloud', 'wave'([^\]]*)\]/;
  const cat = next.match(catRe);
  if (!cat) throw new Error('sheet immersive cat missing');
  const have = ('cloud,wave' + cat[1]).split(',').map(function (s) {
    return s.replace(/['"\s]/g, '');
  }).filter(Boolean);
  ids.forEach(function (id) {
    if (have.indexOf(id) < 0) have.push(id);
  });
  next = next.replace(catRe, 'ids: [' + have.map(function (id) { return "'" + id + "'"; }).join(', ') + ']');
  skins.forEach(function (skin) {
    if (next.indexOf(skin.id + ': \'/images/' + skin.id + '.gif\'') >= 0) {
      return;
    }
    next = replaceOnce(
      next,
      "        wave: '/images/skin-thumbs/shuimo.png',",
      "        wave: '/images/skin-thumbs/shuimo.png',\n        " + skin.id + ": '/images/" + skin.id + ".gif',",
      'THUMBS wave'
    );
    const audio = !!skin.audio;
    if (next.indexOf(skin.id + ': { effect:') < 0) {
      next = replaceOnce(
        next,
        '        wave: { effect: false, audio: false },',
        '        wave: { effect: false, audio: false },\n        ' + skin.id + ': { effect: false, audio: ' + audio + ' },',
        'FEATURES wave'
      );
    }
  });
  const expectRe = /\?: \['color', 'image', 'cloud', 'starfield', 'fireplace', 'pond', 'wave'([^\]]*)\]/g;
  next = next.replace(expectRe, function (all, extra) {
    const haveExpect = ('color,image,cloud,starfield,fireplace,pond,wave' + extra).split(',').map(function (s) {
      return s.replace(/['"\s]/g, '');
    }).filter(Boolean);
    ids.forEach(function (id) {
      if (haveExpect.indexOf(id) < 0) haveExpect.push(id);
    });
    return "?: ['" + haveExpect.join("', '") + "']";
  });
  const expect2 = /\['color', 'minimal', 'image', 'cloud', 'starfield', 'fireplace', 'pond', 'wave'([^\]]*)\]/g;
  next = next.replace(expect2, function (all, extra) {
    const haveExpect = ('color,minimal,image,cloud,starfield,fireplace,pond,wave' + extra).split(',').map(function (s) {
      return s.replace(/['"\s]/g, '');
    }).filter(Boolean);
    ids.forEach(function (id) {
      if (haveExpect.indexOf(id) < 0) haveExpect.push(id);
    });
    return "['" + haveExpect.join("', '") + "']";
  });
  return next;
}

function javaCase(skin) {
  const audio = skin.audio || '';
  const hasAudio = audio ? 'true' : 'false';
  return [
    '            case "' + skin.id + '":',
    '                return new Spec(',
    '                        "' + skin.id + '",',
    '                        true,',
    '                        CHROME_IMMERSIVE,',
    '                        BG_GIF,',
    '                        ' + hasAudio + ',',
    '                        false,',
    '                        "' + audio + '",',
    '                        "",',
    '                        "/images/' + skin.id + '.gif",',
    '                        SEEK_FILL_WHITE,',
    '                        SEEK_TRACK_WHITE,',
    '                        SEEK_TEXT_WHITE',
    '                );',
  ].join('\n');
}

function patchJava(src, skins) {
  let next = src;
  skins.forEach(function (skin) {
    if (next.indexOf('case "' + skin.id + '":') >= 0) {
      return;
    }
    next = replaceOnce(
      next,
      '            case "image":',
      javaCase(skin) + '\n            case "image":',
      'Java of() before image'
    );
  });
  return next;
}

function patchFallbackJs(src, skins) {
  let next = src;
  skins.forEach(function (skin) {
    if (next.indexOf("id: '" + skin.id + "'") >= 0) {
      return;
    }
    next = replaceOnce(
      next,
      "                { id: 'wave', label: '水墨丹青', immersive: true },",
      "                { id: 'wave', label: '水墨丹青', immersive: true },\n"
        + "                { id: '" + skin.id + "', label: '" + skin.label + "', immersive: true },",
      'JS fallback wave'
    );
  });
  return next;
}

function patchFallbackJava(src, skins) {
  let next = src;
  skins.forEach(function (skin) {
    if (next.indexOf('addFallbackMode("' + skin.id + '"') >= 0) {
      return;
    }
    next = replaceOnce(
      next,
      '        addFallbackMode("wave", "水墨丹青", true);',
      '        addFallbackMode("wave", "水墨丹青", true);\n        addFallbackMode("'
        + skin.id + '", "' + skin.label + '", true);',
      'Java fallback wave'
    );
  });
  return next;
}

function patchSpecReg(src, skins) {
  let next = src;
  const m = next.match(/const IDS = \[([^\]]*)\]/);
  if (!m) throw new Error('native-skin-spec IDS missing');
  const cur = m[1].split(',').map(function (s) { return s.replace(/['"\s]/g, ''); }).filter(Boolean);
  skins.forEach(function (s) {
    if (cur.indexOf(s.id) < 0) cur.push(s.id);
  });
  next = next.replace(/const IDS = \[[^\]]*\]/, 'const IDS = [' + cur.map(function (id) { return "'" + id + "'"; }).join(', ') + ']');
  skins.forEach(function (skin) {
    if (next.indexOf('  ' + skin.id + ':') >= 0) return;
    next = replaceOnce(
      next,
      "  wave: 'immersive',",
      "  wave: 'immersive',\n  " + skin.id + ": 'immersive',",
      'LYRIC_BY_ID wave'
    );
  });
  return next;
}

function patchAccept(src, skins) {
  const ids = skins.map(function (s) { return s.id; });
  const catRe = /ids: \['cloud', 'wave'([^\]]*)\]/;
  const m = src.match(catRe);
  if (!m) return src;
  const have = ('cloud,wave' + m[1]).split(',').map(function (s) { return s.replace(/['"\s]/g, ''); }).filter(Boolean);
  ids.forEach(function (id) {
    if (have.indexOf(id) < 0) have.push(id);
  });
  return src.replace(catRe, 'ids: [' + have.map(function (id) { return "'" + id + "'"; }).join(', ') + ']');
}

function applySkinFiles(skins) {
  const jobs = [
    [REG, patchRegistry(read(REG), skins)],
    [MODES, patchModes(read(MODES), skins)],
    [SHEET, patchSheet(read(SHEET), skins)],
    [FALLBACK_JS, patchFallbackJs(read(FALLBACK_JS), skins)],
    [SPEC_REG, patchSpecReg(read(SPEC_REG), skins)],
    [ACCEPT, patchAccept(read(ACCEPT), skins)],
  ];
  const failed = [];
  jobs.forEach(function (job) {
    try {
      write(job[0], job[1]);
    } catch (err) {
      failed.push(path.relative(ROOT, job[0]) + ': ' + (err.code || err.message));
    }
  });
  if (failed.length) {
    throw new Error(
      'gifs already on disk; table write locked. Retry tables only:\n'
        + '  node scripts/add-player-skin.cjs --table scripts/player-skins.scenic.json --skip-gif\n'
        + failed.join('\n')
    );
  }
}

const BUILTIN_IDS = [
  'color', 'minimal', 'image', 'cloud', 'starfield', 'wave',
];
const SKINS_DIR = path.join(ROOT, 'skins');
const SITE = 'https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/skins';

function crcTable() {
  const t = new Uint32Array(256);
  let n;
  let k;
  for (n = 0; n < 256; n++) {
    let c = n;
    for (k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
}

const CRC_TABLE = crcTable();

function crc32(buf) {
  let c = 0xffffffff;
  let i;
  for (i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function writeStoreZip(entries, dest) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  entries.forEach(function (ent) {
    const name = Buffer.from(ent.name, 'utf8');
    const data = ent.data;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(Buffer.concat([local, name, data]));
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    offset += 30 + name.length + data.length;
  });
  const centralBlob = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBlob.length, 12);
  end.writeUInt32LE(offset, 16);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.concat(locals.concat([centralBlob, end])));
}

function teaRel(teaPath) {
  const p = String(teaPath || '').trim();
  if (p.indexOf('/images/') === 0) return 'chazuo-assets/images/' + p.slice('/images/'.length);
  if (p.indexOf('/sound/') === 0) return 'chazuo-assets/sound/' + p.slice('/sound/'.length);
  if (p.indexOf('chazuo-assets/') === 0) return p.replace(/\\/g, '/');
  return '';
}

function copyTeaIntoWork(work, teaPath, fallbackAbs) {
  const rel = teaRel(teaPath);
  if (!rel) throw new Error('bad tea path ' + teaPath);
  const dest = path.join(work, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let src = '';
  if (fallbackAbs && fs.existsSync(fallbackAbs)) src = fallbackAbs;
  if (!src) {
    const fromContent = path.join(ROOT, 'content', rel);
    if (fs.existsSync(fromContent)) src = fromContent;
  }
  if (!src || !fs.existsSync(src)) {
    throw new Error('missing asset for ' + teaPath);
  }
  fs.copyFileSync(src, dest);
  return { rel: rel.replace(/\\/g, '/'), abs: dest };
}

function writeStorePacks(skins, opts) {
  const crypto = require('crypto');
  fs.mkdirSync(path.join(SKINS_DIR, 'packs'), { recursive: true });
  fs.mkdirSync(path.join(SKINS_DIR, 'thumbs'), { recursive: true });
  fs.mkdirSync(path.join(SKINS_DIR, 'previews'), { recursive: true });
  const catalogPath = path.join(SKINS_DIR, 'catalog.json');
  let catalog = { version: 1, engine: 1, banners: [], cats: [{ id: 'immersive', label: '沉浸' }], items: [] };
  if (fs.existsSync(catalogPath)) {
    try { catalog = JSON.parse(read(catalogPath)); } catch (eCat) { /* keep default */ }
  }
  if (!Array.isArray(catalog.items)) catalog.items = [];
  if (!Array.isArray(catalog.cats)) catalog.cats = [];
  skins.forEach(function (skin) {
    if (BUILTIN_IDS.indexOf(skin.id) >= 0) {
      throw new Error('store id collides with builtin: ' + skin.id);
    }
    const work = path.join(SKINS_DIR, 'work', skin.id);
    const bg = skin.bg || 'gif';
    const bgAsset = skin.bgAsset || ('/images/' + skin.id + '.gif');
    const cat = skin.cat || 'immersive';
    const gifFallback = skin.gif
      ? (path.isAbsolute(skin.gif) ? skin.gif : path.join(ROOT, skin.gif))
      : '';
    let bgCopied;
    if (skin.gif || fs.existsSync(path.join(ROOT, 'content', teaRel(bgAsset)))) {
      bgCopied = copyTeaIntoWork(work, bgAsset, gifFallback);
    } else {
      const gifRel = teaRel(bgAsset) || ('chazuo-assets/images/' + skin.id + '.gif');
      const gifAbs = path.join(work, gifRel);
      fs.mkdirSync(path.dirname(gifAbs), { recursive: true });
      if (!opts.skipGif && skin.mp4) {
        const mp4Abs = path.isAbsolute(skin.mp4) ? skin.mp4 : path.join(ROOT, skin.mp4);
        convertMp4ToGif(mp4Abs, gifAbs);
      } else if (!fs.existsSync(gifAbs)) {
        throw new Error('store pack missing gif: ' + gifAbs);
      }
      bgCopied = { rel: gifRel.replace(/\\/g, '/'), abs: gifAbs };
    }
    const zipEntries = [];
    zipEntries.push({ name: bgCopied.rel, data: fs.readFileSync(bgCopied.abs) });
    if (skin.audio) {
      const audioCopied = copyTeaIntoWork(work, skin.audio, '');
      zipEntries.push({ name: audioCopied.rel, data: fs.readFileSync(audioCopied.abs) });
    }
    const theme = {
      id: skin.id,
      engine: 1,
      nativeUi: true,
      chrome: 'immersive',
      bg: bg,
      lyric: 'immersive',
      vinyl: false,
      extras: {
        hasAudio: !!skin.audio,
        hasEffect: false,
        audioAsset: skin.audio || '',
        effectId: '',
        bgAsset: bgAsset,
        vinylDisc: '',
        vinylArm: '',
        seekFill: 'FFFFFF',
        seekTrack: '73FFFFFF',
        seekText: 'FFFFFFFF',
      },
    };
    const themeBuf = Buffer.from(JSON.stringify(theme, null, 2), 'utf8');
    fs.writeFileSync(path.join(work, 'theme.json'), themeBuf);
    zipEntries.unshift({ name: 'theme.json', data: themeBuf });
    const zipAbs = path.join(SKINS_DIR, 'packs', skin.id + '.zip');
    writeStoreZip(zipEntries, zipAbs);
    const sha = crypto.createHash('sha256').update(fs.readFileSync(zipAbs)).digest('hex');
    const thumbAbs = path.join(SKINS_DIR, 'thumbs', skin.id + '.jpg');
    const previewAbs = path.join(SKINS_DIR, 'previews', skin.id + '.jpg');
    const thumbSrc = skin.thumb
      ? (path.isAbsolute(skin.thumb) ? skin.thumb : path.join(ROOT, skin.thumb))
      : path.join(ROOT, 'content/chazuo-assets/images/skin-thumbs', skin.id + '.jpg');
    const previewSrc = path.join(ROOT, 'content/chazuo-assets/images/skin-previews', skin.id + '.jpg');
    if (fs.existsSync(thumbSrc) && fs.existsSync(previewSrc)) {
      fs.copyFileSync(thumbSrc, thumbAbs);
      fs.copyFileSync(previewSrc, previewAbs);
    } else {
      if (!skin.poem1 || !skin.poem2) {
        throw new Error('表上要写符合主题的诗句 poem1/poem2: ' + skin.id);
      }
      const poems = [skin.poem1, skin.poem2];
      makeStoreThumbs({
        id: skin.id,
        mp4: skin.mp4 || '',
        poems: poems,
      }, { thumb: thumbAbs, preview: previewAbs });
    }
    if (cat === 'sleep' && !catalog.cats.some(function (c) { return c && c.id === 'sleep'; })) {
      catalog.cats.push({ id: 'sleep', label: '助眠' });
    }
    const row = {
      id: skin.id,
      name: skin.label,
      cat: cat,
      desc: skin.desc || skin.label,
      thumb: SITE + '/thumbs/' + skin.id + '.jpg',
      preview: SITE + '/previews/' + skin.id + '.jpg',
      pack: SITE + '/packs/' + skin.id + '.zip',
      size: fs.statSync(zipAbs).size,
      sha256: sha,
      minEngine: 1,
      spec: { chrome: 'immersive', bg: bg, lyric: 'immersive' },
      theme: theme,
      gif: (bg === 'gif' || bg === 'image') && bgCopied && bgCopied.rel
        ? (SITE + '/work/' + skin.id + '/' + String(bgCopied.rel).replace(/\\/g, '/'))
        : '',
    };
    if (!row.gif) delete row.gif;
    catalog.items = catalog.items.filter(function (it) { return !it || it.id !== skin.id; });
    catalog.items.push(row);
    process.stdout.write(skin.id + ' store zip ' + row.size + ' sha256 ' + sha + '\n');
  });
  catalog.version = Number(catalog.version || 0) + 1;
  write(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
}

function rmIfExist(p) {
  if (!fs.existsSync(p)) return;
  fs.rmSync(p, { recursive: true, force: true });
}

function removeStorePacks(skins) {
  const catalogPath = path.join(SKINS_DIR, 'catalog.json');
  if (!fs.existsSync(catalogPath)) {
    throw new Error('missing skins/catalog.json');
  }
  const catalog = JSON.parse(read(catalogPath));
  const ids = skins.map(function (s) { return s.id; });
  ids.forEach(function (id) {
    if (BUILTIN_IDS.indexOf(id) >= 0) {
      throw new Error('cannot remove builtin: ' + id);
    }
    rmIfExist(path.join(SKINS_DIR, 'packs', id + '.zip'));
    rmIfExist(path.join(SKINS_DIR, 'thumbs', id + '.png'));
    rmIfExist(path.join(SKINS_DIR, 'thumbs', id + '.jpg'));
    rmIfExist(path.join(SKINS_DIR, 'previews', id + '.jpg'));
    rmIfExist(path.join(SKINS_DIR, 'work', id));
    process.stdout.write(id + ' store removed\n');
  });
  catalog.items = (catalog.items || []).filter(function (it) {
    return it && ids.indexOf(it.id) < 0;
  });
  catalog.banners = (catalog.banners || []).filter(function (b) {
    return b && ids.indexOf(b.id) < 0;
  });
  catalog.version = Number(catalog.version || 0) + 1;
  write(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.remove) {
    if (!opts.store) throw new Error('--remove needs --store');
    if (!opts.skins.length) throw new Error('need --id to --remove');
    removeStorePacks(opts.skins);
    return;
  }
  if (opts.store && !opts.legacy) {
    writeStorePacks(opts.skins, opts);
    process.stdout.write('store packs ' + opts.skins.map(function (s) { return s.id; }).join(',') + '\n');
    return;
  }
  opts.skins.forEach(function (skin) {
    const gifAbs = path.join(GIF_DIR, skin.id + '.gif');
    if (!opts.skipGif && skin.mp4) {
      const mp4Abs = path.isAbsolute(skin.mp4) ? skin.mp4 : path.join(ROOT, skin.mp4);
      const info = convertMp4ToGif(mp4Abs, gifAbs);
      process.stdout.write(skin.id + ' gif ' + info.bytes + ' bytes\n');
    } else if (!fs.existsSync(gifAbs) && skin.mp4) {
      throw new Error('missing gif and --skip-gif: ' + gifAbs);
    }
  });
  applySkinFiles(opts.skins);
  process.stdout.write('patched ' + opts.skins.map(function (s) { return s.id; }).join(',') + '\n');
  process.stdout.write('later audio: node scripts/add-player-skin.cjs --id <id> --audio /sound/<file>.mp3 --skip-gif\n');
}

main();
