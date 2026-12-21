#!/usr/bin/env node
/**
 * 壁炉 / 荷塘商店缩略图、预览图：按原比例 cover 裁切，禁止 stretch。
 * 源图是竖图，直接 scale 到 3:4 会拉扁。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
const { findFfmpeg } = require('./lib/mp4-to-gif.cjs');

const ROOT = repoRoot();
const MASTER_W = 720;
const MASTER_H = 960;
const THUMB_W = 320;
const THUMB_H = 427;
const PREVIEW_W = 540;
const PREVIEW_H = 720;
const COVER = 'scale=' + MASTER_W + ':' + MASTER_H
  + ':force_original_aspect_ratio=increase:flags=lanczos,crop=' + MASTER_W + ':' + MASTER_H;

const ROWS = [
  {
    id: 'fireplace',
    src: path.join(ROOT, 'skins/work/fireplace/chazuo-assets/images/bilu.jpg'),
  },
  {
    id: 'pond',
    src: path.join(ROOT, 'skins/work/pond/chazuo-assets/images/hetang.gif'),
  },
];

function ff(args) {
  const bin = findFfmpeg();
  if (!bin) throw new Error('ffmpeg not found');
  const r = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (r.status !== 0) {
    throw new Error('ffmpeg failed: ' + String(r.stderr || r.stdout || r.status).slice(-800));
  }
}

function main() {
  ROWS.forEach(function (row) {
    if (!fs.existsSync(row.src)) throw new Error('missing source ' + row.src);
    const tmp = path.join(ROOT, 'scripts/skin-preview/tmp', row.id + '-hearth.png');
    fs.mkdirSync(path.dirname(tmp), { recursive: true });
    ff(['-y', '-i', row.src, '-frames:v', '1', '-vf', COVER, tmp]);
    const thumb = path.join(ROOT, 'skins/thumbs', row.id + '.jpg');
    const preview = path.join(ROOT, 'skins/previews', row.id + '.jpg');
    const assetPng = path.join(ROOT, 'content/chazuo-assets/images/skin-thumbs', row.id + '.png');
    ff(['-y', '-i', tmp, '-vf', 'scale=' + THUMB_W + ':' + THUMB_H + ':flags=lanczos', '-q:v', '4', thumb]);
    ff(['-y', '-i', tmp, '-vf', 'scale=' + PREVIEW_W + ':' + PREVIEW_H + ':flags=lanczos', '-q:v', '4', preview]);
    ff(['-y', '-i', tmp, '-vf', 'scale=' + THUMB_W + ':' + THUMB_H + ':flags=lanczos', assetPng]);
    const assetPreview = path.join(ROOT, 'content/chazuo-assets/images/skin-previews', row.id + '.jpg');
    fs.copyFileSync(preview, assetPreview);
    process.stdout.write(row.id + ' cover thumb/preview\n');
  });
}

main();
