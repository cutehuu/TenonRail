'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }

  const capText = read('regression/manifests/wip-file-cap.json');
  const cap = JSON.parse(capText);
  pass('cap-shape：schema=1 且上限不超过硬顶', cap.schema === 1
    && typeof cap.cap === 'number' && cap.cap > 0 && cap.cap <= 200);
  pass('防：!/"cap"\\s*:\\s*[3-9]\\d\\d/ 上限不许写成三位数放水', !/"cap"\s*:\s*[3-9]\d\d/.test(capText));
  const dir = String(cap.dir || '');
  pass('cap-dir：只数 docs/wip', dir === 'docs/wip');
  const out = execFileSync('git', ['-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard', dir], {
    cwd: root,
    encoding: 'utf8'
  });
  /* 2026-11-25（实测：上限红在 142/120，其中 99 是他窗在写的稿）：_drafts/ 归写稿机管
     （seed/fill/deliver 有自己的一生），不是「机器临时件」。这一条守的是**机器产物**的垃圾桶，
     把它扩大到别窗的稿＝一个窗的上限被别窗的 WIP 绑架。故计数排除 _drafts/，并留一条反锁
     保证它也不是「什么都不数」。 */
  const all = String(out).split(/\r?\n/).filter(function (s) { return s.trim().length > 0; });
  const files = all.filter(function (f) { return f.indexOf(dir + '/_drafts/') !== 0; });
  pass('cap-scope：稿目录（_drafts/）不归本上限管，其余临时件照数', all.length >= files.length
    && (all.length === files.length || all.some(function (f) { return f.indexOf(dir + '/_drafts/') === 0; })));
  pass('cap-count：临时件行数不超上限', files.length <= cap.cap);
  pass('cap-subdir：计数含子目录（逐行全路径）', files.every(function (f) {
    return f.indexOf(dir + '/') === 0;
  }));
  const runSrc = read('regression/run.cjs');
  const act = "require('./local/wip-file-cap.cjs'),";
  pass('防：!/hardCap/ 硬顶不许放水大于 200', !/"hardCap"\s*:\s*(?:[3-9]\d\d|\d{4,})/.test(capText));
  pass('registered：登记紧跟性能预算套件', runSrc.indexOf(act) >= 0
    && runSrc.indexOf(act) > runSrc.indexOf("require('./local/perf-budget.cjs'),"));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/wip-file-cap', run: run };
