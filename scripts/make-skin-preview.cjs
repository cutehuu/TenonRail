#!/usr/bin/env node
/**
 * 沉浸 GIF 皮肤 · 短字幕效果图（模式盘缩略图）。
 * 先单独跑已有六个；以后再挂进 add-player-skin。
 *
 *   node scripts/make-skin-preview.cjs
 *   node scripts/make-skin-preview.cjs --id jiangnan
 *
 * 底图：stage 预览静帧优先（比 160 色 GIF 清晰），否则 mp4 抽帧，再退 GIF。
 * 钮：原生短字幕整排，白套 / 墨套各做一张 kit，按 chrome 叠。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
const { findFfmpeg } = require('./lib/mp4-to-gif.cjs');
const { layoutShortChrome } = require('./lib/skin-preview-layout.cjs');

const ROOT = repoRoot();
const OUT_DIR = path.join(ROOT, 'content/chazuo-assets/images/skin-thumbs');
const OUT_PREVIEW_DIR = path.join(ROOT, 'content/chazuo-assets/images/skin-previews');
const THUMB_W = 320;
const THUMB_H = 427;
const PREVIEW_W = 540;
const PREVIEW_H = 720;
const THUMB_MAX = 40 * 1024;
const PREVIEW_MAX = 120 * 1024;
const KIT_DIR = path.join(ROOT, 'scripts/skin-preview');
const DRAW = path.join(ROOT, 'mobile/android/app/src/main/res/drawable');
const ZHUOKAI = path.join(
  ROOT,
  'mobile/android/app/src/main/assets/public/app/your-project/fonts/zhuokai.ttf'
);
const FA = path.join(ROOT, 'mobile/android/app/src/main/assets/fa-solid-900.ttf');
const DIGIT = path.join('C:', 'Windows', 'Fonts', 'arial.ttf');
const TABLE = path.join(ROOT, 'scripts/player-skins.scenic.json');

const OUT_W = 720;
const OUT_H = 960;
const DENSITY = 2;

const ICONS = {
  loop: 'sdy_btn_loop_list.png',
  lyricPrev: 'sdy_btn_lyric_prev.png',
  prev: 'sdy_btn_prev.png',
  play: 'sdy_btn_play.png',
  next: 'sdy_btn_next.png',
  lyricNext: 'sdy_btn_lyric_next.png',
  queue: 'sdy_btn_queue.png',
  fav: 'sdy_btn_fav_off.png',
  tingdan: 'sdy_btn_tingdan.png',
  comment: 'sdy_btn_comment.png',
};

const FA_ICON = {
  share: 0xf064,
  mode: 0xf53f,
};

const POEMS = {
  jiangnan: ['日出江花红胜火', '春来江水绿如蓝'],
  hehua: ['接天莲叶无穷碧', '映日荷花别样红'],
  zhuying: ['独坐幽篁里', '弹琴复长啸'],
  yangliu: ['今宵酒醒何处', '杨柳岸晓风残月'],
  shuzhai: ['万卷古今消永日', '一窗昏晓送流年'],
  fenglin: ['停车坐爱枫林晚', '霜叶红于二月花'],
  shuiche: ['稻花香里说丰年', '听取蛙声一片'],
  jiudian: ['千里莺啼绿映红', '水村山郭酒旗风'],
  yezhu: ['三更灯火五更鸡', '正是男儿读书时'],
  yedu: ['疏影横斜水清浅', '暗香浮动月黄昏'],
  bajiao: ['何当共剪西窗烛', '却话巴山夜雨时'],
};

const KITS = {
  white: {
    icon: 'FFFFFF',
    track: 'white@0.45',
    fill: 'white',
    text: 'white',
    poem: 'FFFFFF',
    border: '99000000',
  },
  ink: {
    icon: '111111',
    track: 'black@0.20',
    fill: '0x111111',
    text: '0x111111',
    poem: '111111',
    border: '99FFFFFF',
  },
};

function readTable() {
  const raw = JSON.parse(fs.readFileSync(TABLE, 'utf8'));
  return (raw.skins || raw).map(function (s) {
    const poems = (s.poem1 && s.poem2) ? [s.poem1, s.poem2] : POEMS[s.id];
    if (!poems || poems.length < 2) {
      throw new Error('表上要写符合主题的诗句 poem1/poem2: ' + (s.id || '?'));
    }
    s.poems = poems;
    return s;
  });
}

function parseArgs(argv) {
  const out = { ids: [], kitOnly: false };
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    const n = argv[i + 1];
    if (a === '--id' && n) {
      out.ids.push(n);
      i += 2;
      continue;
    }
    if (a === '--kit-only') {
      out.kitOnly = true;
      i += 1;
      continue;
    }
    throw new Error('unknown arg ' + a);
  }
  return out;
}

function ffBin() {
  const ff = findFfmpeg();
  if (!ff) throw new Error('ffmpeg not found');
  return ff;
}

function ff(args) {
  const out = args.slice();
  if (out.indexOf('-frames:v') < 0 && out.indexOf('-filter_complex') < 0) {
    out.splice(out.length - 1, 0, '-frames:v', '1');
  } else if (out.indexOf('-frames:v') < 0) {
    out.splice(out.length - 1, 0, '-frames:v', '1');
  }
  const r = spawnSync(ffBin(), out, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (r.status !== 0) {
    throw new Error('ffmpeg failed: ' + String(r.stderr || r.stdout || r.status).slice(-800));
  }
}

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function tmpDir() {
  const d = path.join(KIT_DIR, 'tmp');
  ensureDir(d);
  return d;
}

function ffPath(p) {
  return String(p).replace(/\\/g, '/');
}

function tintIcon(src, dest, hex) {
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  ff([
    '-y',
    '-i',
    src,
    '-vf',
    "format=rgba,geq=r='" + r + "':g='" + g + "':b='" + b + "':a='alpha(X,Y)'",
    dest,
  ]);
}

function faIcon(codePoint, dest, hex, size) {
  const txt = path.join(tmpDir(), 'fa-' + codePoint.toString(16) + '.txt');
  fs.writeFileSync(txt, String.fromCodePoint(codePoint), 'utf8');
  const font = ffPath(FA).replace(/:/g, '\\:');
  const text = ffPath(txt).replace(/:/g, '\\:');
  ff([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x00000000:s=' + size + 'x' + size + ':d=1,format=rgba',
    '-vf',
    "drawtext=fontfile='" + font + "':textfile='" + text
      + "':fontsize=" + Math.round(size * 0.84)
      + ':fontcolor=0x' + hex
      + ':x=(w-text_w)/2:y=(h-text_h)/2:reload=0',
    dest,
  ]);
}

function scaleIcon(src, dest, size, w, h) {
  const tw = w || size;
  const th = h || size;
  ff([
    '-y',
    '-i',
    src,
    '-vf',
    'scale=' + tw + ':' + th + ':flags=lanczos,format=rgba',
    dest,
  ]);
}

function transparentCanvas(dest, w, h) {
  ff([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=0x00000000:s=' + w + 'x' + h + ':d=1,format=rgba',
    dest,
  ]);
}

function pickSource(skin) {
  const m = String(skin.mp4 || '').match(/stage(\d+)\.mp4$/i);
  const stageN = m ? m[1] : '';
  const preview = stageN
    ? path.join(ROOT, 'assets/_stage_preview', 'stage' + stageN + '.png')
    : '';
  const mp4 = skin.mp4 ? path.join(ROOT, skin.mp4) : '';
  const gif = path.join(ROOT, 'content/chazuo-assets/images', skin.id + '.gif');
  if (preview && fs.existsSync(preview)) {
    return { file: preview, kind: 'stage-png' };
  }
  if (mp4 && fs.existsSync(mp4)) {
    return { file: mp4, kind: 'mp4' };
  }
  if (fs.existsSync(gif)) {
    return { file: gif, kind: 'gif' };
  }
  throw new Error('no still source for ' + skin.id);
}

function stillFrame(src, dest) {
  const kind = src.kind;
  const vf = 'scale=' + OUT_W + ':' + OUT_H + ':force_original_aspect_ratio=increase:flags=lanczos,crop=' + OUT_W + ':' + OUT_H;
  if (kind === 'mp4') {
    ff(['-y', '-ss', '1.2', '-i', src.file, '-frames:v', '1', '-vf', vf, dest]);
    return;
  }
  ff(['-y', '-i', src.file, '-frames:v', '1', '-vf', vf, dest]);
}

function prepareGlyphs(kitName, L) {
  const hex = KITS[kitName].icon;
  const dir = path.join(tmpDir(), kitName);
  ensureDir(dir);
  const out = {};
  Object.keys(ICONS).forEach(function (id) {
    const raw = path.join(DRAW, ICONS[id]);
    if (!fs.existsSync(raw)) throw new Error('missing icon ' + ICONS[id]);
    const tinted = path.join(dir, id + '-tint.png');
    tintIcon(raw, tinted, hex);
    out[id] = tinted;
  });
  Object.keys(FA_ICON).forEach(function (id) {
    const raw = path.join(dir, id + '-fa.png');
    faIcon(FA_ICON[id], raw, hex, 128);
    out[id] = raw;
  });
  return out;
}

function overlayList(L, glyphs, kitName) {
  const jobs = [];
  L.jiaohuItems.forEach(function (item) {
    jobs.push({
      file: glyphs[item.id],
      x: item.x,
      y: item.y,
      size: item.box,
    });
  });
  L.transportItems.forEach(function (item) {
    jobs.push({
      file: glyphs[item.id],
      x: item.x + Math.round((item.box - item.glyph) / 2),
      y: item.y + Math.round((item.box - item.glyph) / 2),
      size: item.glyph,
    });
  });
  return jobs;
}

function colorRect(dest, w, h, color) {
  ff([
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=' + color + ':s=' + Math.max(1, w) + 'x' + Math.max(1, h) + ':d=1,format=rgba',
    dest,
  ]);
}

function drawSeek(base, dest, L, kit) {
  const s = L.seek;
  const fillW = Math.max(1, Math.round(s.w * s.fill));
  const thumbX = s.x + fillW - Math.round(s.thumb / 2);
  const thumbY = s.y + Math.round((s.h - s.thumb) / 2);
  const track = path.join(tmpDir(), 'seek-track.png');
  const fill = path.join(tmpDir(), 'seek-fill.png');
  const thumb = path.join(tmpDir(), 'seek-thumb.png');
  colorRect(track, s.w, s.h, kit.track);
  colorRect(fill, fillW, s.h, kit.fill);
  colorRect(thumb, s.thumb, s.thumb, kit.fill);
  composeOverlays(base, dest, [
    { file: track, x: s.x, y: s.y, size: 0, w: s.w, h: s.h },
    { file: fill, x: s.x, y: s.y, size: 0, w: fillW, h: s.h },
    { file: thumb, x: thumbX, y: thumbY, size: 0, w: s.thumb, h: s.thumb },
  ]);
}

function drawTimes(base, dest, L, kit) {
  const font = ffPath(fs.existsSync(DIGIT) ? DIGIT : ZHUOKAI).replace(/:/g, '\\:');
  const t1 = path.join(tmpDir(), 't-cur.txt');
  const t2 = path.join(tmpDir(), 't-end.txt');
  fs.writeFileSync(t1, '0:42', 'utf8');
  fs.writeFileSync(t2, '2:18', 'utf8');
  const vf = [
    "drawtext=fontfile='" + font + "':textfile='" + ffPath(t1).replace(/:/g, '\\:')
      + "':fontsize=" + L.time.size + ':fontcolor=' + kit.text
      + ':x=' + L.time.x + ':y=' + L.time.y + '+(' + L.time.h + '-text_h)/2',
    "drawtext=fontfile='" + font + "':textfile='" + ffPath(t2).replace(/:/g, '\\:')
      + "':fontsize=" + L.duration.size + ':fontcolor=' + kit.text
      + ':x=' + L.duration.x + ':y=' + L.duration.y + '+(' + L.duration.h + '-text_h)/2',
  ].join(',');
  ff(['-y', '-i', base, '-vf', vf, dest]);
}

function composeOverlays(base, dest, jobs) {
  if (!jobs.length) {
    fs.copyFileSync(base, dest);
    return;
  }
  const args = ['-y', '-i', base];
  jobs.forEach(function (job) {
    const scaled = path.join(tmpDir(), 'ov-' + path.basename(job.file));
    scaleIcon(job.file, scaled, job.size, job.w, job.h);
    job.scaled = scaled;
    args.push('-i', scaled);
  });
  let chain = '[0:v]format=rgba[base];';
  let prev = 'base';
  jobs.forEach(function (job, i) {
    const tag = 's' + i;
    chain += '[' + prev + '][' + (i + 1) + ':v]overlay=' + job.x + ':' + job.y + '[' + tag + '];';
    prev = tag;
  });
  args.push('-filter_complex', chain.slice(0, -1));
  args.push('-map', '[' + prev + ']', dest);
  ff(args);
}

function makeKit(kitName) {
  const L = layoutShortChrome(OUT_W, OUT_H, DENSITY);
  const kit = KITS[kitName];
  const glyphs = prepareGlyphs(kitName, L);
  const blank = path.join(tmpDir(), 'blank.png');
  const seeked = path.join(tmpDir(), kitName + '-seek.png');
  const timed = path.join(tmpDir(), kitName + '-time.png');
  const dest = path.join(KIT_DIR, 'kit-' + kitName + '.png');
  ensureDir(KIT_DIR);
  transparentCanvas(blank, OUT_W, OUT_H);
  drawSeek(blank, seeked, L, kit);
  drawTimes(seeked, timed, L, kit);
  composeOverlays(timed, dest, overlayList(L, glyphs, kitName));
  return dest;
}

function drawPoems(base, dest, lines, kit) {
  const L = layoutShortChrome(OUT_W, OUT_H, DENSITY);
  const font = ffPath(ZHUOKAI).replace(/:/g, '\\:');
  const f1 = path.join(tmpDir(), 'p1.txt');
  const f2 = path.join(tmpDir(), 'p2.txt');
  fs.writeFileSync(f1, lines[0], 'utf8');
  fs.writeFileSync(f2, lines[1], 'utf8');
  const common = "drawtext=fontfile='" + font + "':fontsize=" + L.lyric.size
    + ':fontcolor=0x' + kit.poem + ':borderw=2:bordercolor=0x' + kit.border
    + ':x=(w-text_w)/2';
  const vf = [
    common + ":textfile='" + ffPath(f1).replace(/:/g, '\\:') + "':y=" + L.lyric.line1Y,
    common + ":textfile='" + ffPath(f2).replace(/:/g, '\\:') + "':y=" + L.lyric.line2Y,
  ].join(',');
  ff(['-y', '-i', base, '-vf', vf, dest]);
}

function writeLimitedJpeg(src, dest, w, h, maxBytes) {
  const qualities = [8, 10, 12, 16, 20];
  let i;
  ensureDir(path.dirname(dest));
  for (i = 0; i < qualities.length; i++) {
    ff([
      '-y',
      '-i',
      src,
      '-vf',
      'scale=' + w + ':' + h + ':flags=lanczos',
      '-q:v',
      String(qualities[i]),
      dest,
    ]);
    if (fs.statSync(dest).size <= maxBytes) return dest;
  }
  return dest;
}

function pairFromMaster(master, thumbDest, previewDest) {
  writeLimitedJpeg(master, thumbDest, THUMB_W, THUMB_H, THUMB_MAX);
  writeLimitedJpeg(master, previewDest, PREVIEW_W, PREVIEW_H, PREVIEW_MAX);
  return {
    thumb: thumbDest,
    preview: previewDest,
    thumbBytes: fs.statSync(thumbDest).size,
    previewBytes: fs.statSync(previewDest).size,
  };
}

function pairDests(skin) {
  const id = skin.id;
  if (skin.thumbOut) {
    const thumb = /\.jpe?g$/i.test(skin.thumbOut)
      ? skin.thumbOut
      : path.join(path.dirname(skin.thumbOut), id + '.jpg');
    const preview = skin.previewOut || (
      /[\\/]thumbs[\\/]/.test(thumb)
        ? path.join(path.dirname(path.dirname(thumb)), 'previews', id + '.jpg')
        : path.join(OUT_PREVIEW_DIR, id + '.jpg')
    );
    return { thumb: thumb, preview: preview };
  }
  if (skin.out && /[\\/]thumbs[\\/]/.test(skin.out)) {
    return {
      thumb: path.join(path.dirname(skin.out), id + '.jpg'),
      preview: path.join(path.dirname(path.dirname(skin.out)), 'previews', id + '.jpg'),
    };
  }
  return {
    thumb: path.join(OUT_DIR, id + '.jpg'),
    preview: path.join(OUT_PREVIEW_DIR, id + '.jpg'),
  };
}

function makeThumb(skin, kitPath, kitName) {
  const lines = skin.poems || POEMS[skin.id];
  if (!lines || lines.length < 2) throw new Error('no poem for ' + skin.id);
  const src = pickSource(skin);
  const still = path.join(tmpDir(), skin.id + '-still.png');
  const layered = path.join(tmpDir(), skin.id + '-kit.png');
  const master = path.join(tmpDir(), skin.id + '-master.png');
  const dests = pairDests(skin);
  stillFrame(src, still);
  ff([
    '-y',
    '-i',
    still,
    '-i',
    kitPath,
    '-filter_complex',
    '[0:v][1:v]overlay=0:0',
    layered,
  ]);
  drawPoems(layered, master, lines, KITS[kitName]);
  const pair = pairFromMaster(master, dests.thumb, dests.preview);
  return { dest: pair.thumb, preview: pair.preview, source: src, pair: pair };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(ZHUOKAI)) throw new Error('missing 拙楷 ' + ZHUOKAI);
  if (!fs.existsSync(FA)) throw new Error('missing FA ' + FA);
  ensureDir(OUT_DIR);
  ensureDir(OUT_PREVIEW_DIR);
  ensureDir(KIT_DIR);
  const white = makeKit('white');
  const ink = makeKit('ink');
  console.log('[skin-preview] kit-white ' + white);
  console.log('[skin-preview] kit-ink ' + ink);
  if (args.kitOnly) return;
  const skins = readTable().filter(function (s) {
    return !args.ids.length || args.ids.indexOf(s.id) >= 0;
  });
  if (!skins.length) throw new Error('no skins');
  skins.forEach(function (skin) {
    const r = makeThumb(skin, white, 'white');
    const storeThumb = path.join(ROOT, 'skins', 'thumbs', skin.id + '.jpg');
    const storePreview = path.join(ROOT, 'skins', 'previews', skin.id + '.jpg');
    if (fs.existsSync(path.join(ROOT, 'skins'))) {
      ensureDir(path.dirname(storeThumb));
      ensureDir(path.dirname(storePreview));
      fs.copyFileSync(r.dest, storeThumb);
      fs.copyFileSync(r.preview, storePreview);
    }
    console.log('[skin-preview] ' + skin.id + ' ← ' + r.source.kind
      + ' → thumb ' + r.pair.thumbBytes + ' preview ' + r.pair.previewBytes);
  });
  try {
    fs.rmSync(tmpDir(), { recursive: true, force: true });
  } catch (eRm) { /* ignore */ }
}

function makeStoreThumbs(skin, dests) {
  if (!fs.existsSync(ZHUOKAI)) throw new Error('missing 拙楷 ' + ZHUOKAI);
  if (!fs.existsSync(FA)) throw new Error('missing FA ' + FA);
  ensureDir(KIT_DIR);
  const white = makeKit('white');
  const row = {
    id: skin.id,
    mp4: skin.mp4 || '',
    poems: skin.poems,
    thumbOut: dests && dests.thumb,
    previewOut: dests && dests.preview,
    out: dests && dests.thumb,
  };
  const r = makeThumb(row, white, 'white');
  try {
    fs.rmSync(tmpDir(), { recursive: true, force: true });
  } catch (eRm) { /* ignore */ }
  return r;
}

function makeStoreThumb(skin, destAbs) {
  return makeStoreThumbs(skin, { thumb: destAbs });
}

function shrinkExisting(srcAbs, thumbAbs, previewAbs) {
  if (!srcAbs || !fs.existsSync(srcAbs)) throw new Error('missing master ' + srcAbs);
  return pairFromMaster(srcAbs, thumbAbs, previewAbs);
}

if (require.main === module) {
  main();
}

module.exports = {
  makeStoreThumb,
  makeStoreThumbs,
  shrinkExisting,
  POEMS,
  THUMB_W,
  THUMB_H,
  PREVIEW_W,
  PREVIEW_H,
  THUMB_MAX,
  PREVIEW_MAX,
};
