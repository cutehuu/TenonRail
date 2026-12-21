'use strict';

// regression/local/plan-list-line.cjs
// 防：!/checkWriteLeak 不读本刀产品文件清单/

const fs = require('fs');
const path = require('path');

function read(rel) {
  return fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8');
}

function planListLine() {
  const shellSrc = read('scripts/lib/tenonrail-plan-write-shell.cjs');
  const leak = (shellSrc.split('function checkWriteLeak')[1] || '').split('\nfunction ')[0];
  const guard = read('scripts/lib/tenonrail-plan-cut-guard.cjs');
  const shell = require('../../scripts/lib/tenonrail-plan-write-shell.cjs');
  function hit(md) {
    return shell.checkWriteLeak(md).some(function (f) {
      return f.indexOf('本刀产品文件清单：同一行须写裸路径') >= 0;
    });
  }
  return {
    reads: leak.indexOf('本刀产品文件清单') >= 0 && leak.indexOf('无（纯闸刀）') >= 0,
    oneLine: /本刀产品文件清单\[：:\]\\s\*\(\[\^\\n\]\+\)/.test(guard),
    parenRed: hit('文档版本：2026-10-17q\n本刀产品文件清单：（每项裸路径）\n') === true,
    pureOk: hit('文档版本：2026-10-17q\n本刀产品文件清单：无（纯闸刀）\n') === false,
    pathOk: hit('文档版本：2026-10-17q\n本刀产品文件清单：api/content/feed.php\n') === false,
    absentOk: hit('文档版本：2026-10-17q\n没有清单标题\n') === false
  };
}

function run() {
  const fails = [], lines = [];
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ')+name);
    if (!ok) fails.push(name);
  }
  const got = planListLine();
  pass('已读到：checkWriteLeak 读本刀产品文件清单与无（纯闸刀）', got.reads === true);
  pass('括号说明要红', got.parenRed === true);
  pass('纯闸刀不红', got.pureOk === true);
  pass('裸路径不红', got.pathOk === true);
  pass('没有这六个字不红', got.absentOk === true);
  pass('开刀守卫仍只读同一行', got.oneLine === true);
  return { ok: fails.length === 0, fails: fails, lines };
}

module.exports = { name: 'plan-list-line', run: run };
