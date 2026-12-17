'use strict';

/**
 * 落刀照抄（普适）。方案 ## 照抄 里每组「文件 / 旧句 / 新句」。
 * 旧句在目标文件恰好 1 处才替换。已经是新句则跳过。多于 1 处或两句都没有则停。
 * 不读全文挑句子，不把 docs 送进 git apply。
 */

const fs = require('fs');
const path = require('path');

function sectionOf(md) {
  const src = String(md || '').replace(/\r\n/g, '\n');
  const m = /^##\s*照抄\s*$/im.exec(src);
  if (!m) return '';
  const rest = src.slice(m.index + m[0].length);
  const next = rest.search(/^##\s+/m);
  return next < 0 ? rest : rest.slice(0, next);
}

function parseCopies(md) {
  const records = [];
  let cur = null;
  sectionOf(md).split('\n').forEach(function (line) {
    if (line.indexOf('文件：') === 0) {
      if (cur && cur.file && cur.oldSent && cur.newSent) records.push(cur);
      cur = { file: line.slice('文件：'.length).trim(), oldSent: '', newSent: '' };
      return;
    }
    if (!cur) return;
    if (line.indexOf('旧句：') === 0) cur.oldSent = line.slice('旧句：'.length);
    if (line.indexOf('新句：') === 0) cur.newSent = line.slice('新句：'.length);
  });
  if (cur && cur.file && cur.oldSent && cur.newSent) records.push(cur);
  return records;
}

function countOcc(text, sent) {
  if (!sent) return 0;
  let n = 0;
  let i = 0;
  const src = String(text || '');
  while ((i = src.indexOf(sent, i)) >= 0) {
    n += 1;
    i += sent.length;
  }
  return n;
}

function checkCopies(md, root, write) {
  const fails = [];
  const notes = [];
  parseCopies(md).forEach(function (rec) {
    const rel = rec.file.replace(/\\/g, '/');
    const abs = path.join(root, rel.split('/').join(path.sep));
    if (!fs.existsSync(abs)) {
      fails.push('照抄文件不存在 ' + rel);
      return;
    }
    const text = fs.readFileSync(abs, 'utf8');
    const oldN = countOcc(text, rec.oldSent);
    const newN = countOcc(text, rec.newSent);
    if (oldN === 1) {
      notes.push('照抄替换 1 处 ' + rel);
      if (write) fs.writeFileSync(abs, text.split(rec.oldSent).join(rec.newSent), 'utf8');
      return;
    }
    if (oldN === 0 && newN >= 1) {
      notes.push('照抄已在 ' + rel);
      return;
    }
    /* 2026-11-24：报错必须带**原文首行**与行号——否则会话只能看到「现为 3」，
       还得回头猜是哪一块（收藏那一刀就卡在这上面）。 */
    const firstLine = String(rec.oldSent || '').split(/\r?\n/)[0].slice(0, 60);
    const lineHits = (function () {
      const lines = text.split(/\r?\n/);
      const hit = [];
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].indexOf(firstLine.trim()) >= 0 && firstLine.trim()) hit.push(i + 1);
        if (hit.length >= 5) break;
      }
      return hit;
    })();
    fails.push('照抄旧句须恰好 1 处，现为 ' + oldN + '：' + rel
      + '　原文首行「' + firstLine.trim() + '」' + (lineHits.length ? '（同形行在第 ' + lineHits.join('、') + ' 行）' : ''));
  });
  return { ok: fails.length === 0, fails: fails, notes: notes };
}

function selfCheck() {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-copy-'));
  const file = path.join(dir, 'a.md');
  fs.writeFileSync(file, '前 车道旧句。 后\n', 'utf8');
  const md = '## 照抄\n文件：a.md\n旧句：车道旧句。\n新句：车道新句。\n## 下一\n';
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const pre = checkCopies(md, dir, false);
  pass('恰好一处可替换', pre.ok && pre.notes.length === 1);
  checkCopies(md, dir, true);
  pass('替换后是新句', fs.readFileSync(file, 'utf8').indexOf('车道新句。') >= 0);
  const again = checkCopies(md, dir, true);
  pass('再跑不重复写', again.ok && fs.readFileSync(file, 'utf8').split('车道新句。').length === 2);
  fs.writeFileSync(file, '车道旧句。\n车道旧句。\n', 'utf8');
  pass('两处则停', checkCopies(md, dir, false).ok === false);
  return { ok: ok, lines: lines };
}

module.exports = {
  parseCopies: parseCopies,
  checkCopies: checkCopies,
  selfCheck: selfCheck
};

if (require.main === module) {
  const r = selfCheck();
  r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
  process.exit(r.ok ? 0 : 1);
}
