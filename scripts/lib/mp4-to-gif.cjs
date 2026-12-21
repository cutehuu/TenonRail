'use strict';

/**
 * 上次开屏转 GIF 的同一条 ffmpeg（2026-09-10）：
 * fps=12, scale=540, palette 160, bayer dither
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const FF_FILTER =
  'fps=12,scale=540:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=160:stats_mode=full[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5';

function findFfmpeg() {
  const pinned = path.join(
    'E:',
    'other-project',
    '.cache',
    'tmp',
    'ffmpeg-essentials',
    'ffmpeg-9.0.1-essentials_build',
    'bin',
    'ffmpeg.exe'
  );
  if (fs.existsSync(pinned)) return pinned;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], {
    encoding: 'utf8',
  });
  const line = String(which.stdout || '')
    .split(/\r?\n/)
    .map(function (s) { return s.trim(); })
    .find(Boolean);
  if (line && fs.existsSync(line)) return line;
  return '';
}

function convertMp4ToGif(mp4Abs, gifAbs) {
  const ff = findFfmpeg();
  if (!ff) {
    throw new Error('ffmpeg not found (need the same binary used for video1.gif)');
  }
  if (!fs.existsSync(mp4Abs)) {
    throw new Error('missing mp4 ' + mp4Abs);
  }
  fs.mkdirSync(path.dirname(gifAbs), { recursive: true });
  const r = spawnSync(ff, ['-y', '-i', mp4Abs, '-vf', FF_FILTER, gifAbs], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (r.status !== 0 || !fs.existsSync(gifAbs)) {
    throw new Error('ffmpeg gif failed: ' + String(r.stderr || r.stdout || r.status));
  }
  return { ffmpeg: ff, gif: gifAbs, bytes: fs.statSync(gifAbs).size };
}

module.exports = { findFfmpeg, convertMp4ToGif, FF_FILTER };
