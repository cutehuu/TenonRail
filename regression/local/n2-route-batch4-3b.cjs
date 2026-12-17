'use strict';
/* 防：!/success === false/（失败体不得当空会话）；防：!/response.ok/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const LOAD = 'content/js/message-detail/message-load.js';
const POLL = 'content/js/message-detail/message-poll.js';
const READ = 'content/js/message-detail/message-read.js';

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8').replace(/\r\n/g, '\n'); }
function judge(s) {
  const f = [];
  if (s.load.indexOf("const response = await fetchMessageApi(SdyNativeConfig.absApi('api/get-messages.php'), requestData, 8000);\n        \n        if (!response.ok) {") < 0) f.push('详情页未判 response.ok');
  if (s.load.indexOf("if (data && data.success === false) {") < 0) f.push('详情页未判 success=false');
  if (s.poll.indexOf("if (data && data.success === false) {") < 0) f.push('轮询未判 success=false');
  if (s.read.indexOf("if (messageData && messageData.success === false) {") < 0) f.push('已读核对未判 success=false');
  if ((s.load + s.poll + s.read).split('success === false').length - 1 < 3) f.push('success=false 拦截不足 3 处');
  if (!/response\.ok/.test(s.load)) f.push('详情页缺 response.ok 判定');
  if (!/success === false/.test(s.poll)) f.push('轮询缺 success=false 判定');
  return f;
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const s = { load: read(LOAD), poll: read(POLL), read: read(READ) };
  const f = judge(s);
  pass('G1 详情页判 response.ok', f.indexOf('详情页未判 response.ok') < 0);
  pass('G2 详情页判 success=false', f.indexOf('详情页未判 success=false') < 0);
  pass('G3 轮询判 success=false', f.indexOf('轮询未判 success=false') < 0);
  pass('G4 已读核对判 success=false', f.indexOf('已读核对未判 success=false') < 0);
  pass('G5 三处拦截齐', f.indexOf('success=false 拦截不足 3 处') < 0);
  if (f.length) f.forEach(function (x) { lines.push('[FAIL] ' + x); });
  const old = { load: '', poll: '', read: '' };
  pass('G6 负向：旧读法红', judge(old).length >= 4);
  pass('G7 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch4-3b.cjs'),") >= 0);
  pass('L2 禁 详情页丢 response.ok 判定', !/requestData, 8000\);\s*debugSystem\.endStep\(step4,/.test(s.load));
  pass('L2 禁 轮询丢 success=false 判定', !/const data = JSON\.parse\(text\);\s+if \(!data \|\| !data\.messages/.test(s.poll));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch4-3b', run: run, judge: judge };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
