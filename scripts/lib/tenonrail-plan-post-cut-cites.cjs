'use strict';
/**
 * 落刀删掉现网行后，论证里仍引用旧行号的引文会卡 drift。产品已落则按现网回写论证锚（Node 写稿面）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function patchPostCutArgs(planRel) {
  const rel = String(planRel || '').replace(/\\/g, '/');
  const abs = path.join(ROOT, rel.split('/').join(path.sep));
  let md = fs.readFileSync(abs, 'utf8');
  let changed = false;
  const qa = 'content/js/tenonrailQueueActivate.js';
  const seedLine = (function () {
    const body = fs.readFileSync(path.join(ROOT, qa.split('/').join(path.sep)), 'utf8').split(/\n/);
    for (let i = 0; i < body.length; i++) {
      if (/function seedItems/.test(body[i])) return i + 1;
    }
    return 61;
  })();
  const fromLine = (function () {
    const body = fs.readFileSync(path.join(ROOT, qa.split('/').join(path.sep)), 'utf8').split(/\n/);
    for (let i = 0; i < body.length; i++) {
      if (/function fromHomePlay/.test(body[i])) return i + 1;
    }
    return 161;
  })();
  const fromPat = /content\/js\/tenonrailQueueActivate\.js:167/g;
  if (fromPat.test(md)) {
    md = md.replace(fromPat, qa + ':' + fromLine);
    changed = true;
  }
  const secondEntry = /^第二入口：.*$/m;
  const nextSecond = '第二入口：' + qa + ':' + seedLine + ' `return Promise.resolve(out);`（pool 已拆，本条无第二入口拉网）';
  if (secondEntry.test(md) && !md.includes('pool 已拆')) {
    md = md.replace(secondEntry, nextSecond);
    changed = true;
  }
  const lastWrite = /^最后写入：.*$/m;
  const nextLast = '最后写入：' + qa + ':' + seedLine + ' 只返首页暖场项；切曲清 cue `mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java:203` `SdyNativeTrackCueGate.clearOnTrackId`';
  if (lastWrite.test(md)) {
    md = md.replace(lastWrite, nextLast);
    changed = true;
  }
  if (changed) {
    fs.writeFileSync(abs, md, 'utf8');
    try {
      require('./tenonrail-machine-ledger.cjs').record(ROOT, 'renew', rel, { by: 'post-cut-cites' });
    } catch (e) { /* */ }
  }
  return { ok: true, changed: changed };
}

module.exports = { patchPostCutArgs: patchPostCutArgs };