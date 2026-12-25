'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/echo json_encode/（十件收口后不得回裸写）；防：!/http_response_code/（路由状态不得回裸写）；防：!/require_once[^;]*_boot\.php/（动作只经派发器，不得另加直引导）；防：!/require_once[^;]*tenonrail_chazuo_api_boot\.php/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
const successKeys = require('../../scripts/tenonrail-api-success-keys.cjs');
const FILES = [
  'api/moments.php',
  'api/moments/actions/comment.php',
  'api/moments/actions/delete.php',
  'api/moments/actions/delete_comment.php',
  'api/moments/actions/get_comments.php',
  'api/moments/actions/get_users.php',
  'api/moments/actions/like.php',
  'api/moments/actions/list.php',
  'api/moments/actions/publish.php',
  'api/moments/actions/user_list.php'
];
const ACTIONS = FILES.slice(1);
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const srcs = FILES.map(read);
  const dialects = srcs.map(function (s, i) { return dialect.dialectOf(s, FILES[i], repoRoot()); });
  FILES.forEach(function (rel, i) {
    pass('D1-' + (i + 1) + ' ' + rel + ' 仅经派发器（boot=dispatched）', dialects[i].boot === 'dispatched');
  });
  pass('D2 十件方言收 tenonrail_api', dialects.every(function (d) { return d.family === 'tenonrail_api'; }));
  pass('D3 十件裸 echo 清零', srcs.every(function (s) { return s.indexOf('echo json_encode') < 0 && !/echo\s+json_encode\s*\(/.test(s); }));
  pass('D4 九动作成功体 tenonrail_api_ok 且键在', ACTIONS.every(function (f) { return read(f).indexOf('tenonrail_api_ok([') >= 0; })
    && srcs[1].indexOf("'comment'") >= 0 && srcs[2].indexOf("'message'") >= 0 && srcs[4].indexOf("'comments'") >= 0
    && srcs[5].indexOf("'users'") >= 0 && srcs[6].indexOf("'is_liked'") >= 0 && srcs[6].indexOf("'like_count'") >= 0
    && srcs[7].indexOf("'moments'") >= 0 && srcs[7].indexOf("'page'") >= 0 && srcs[7].indexOf("'limit'") >= 0
    && srcs[8].indexOf("'moment'") >= 0 && srcs[9].indexOf("'moments'") >= 0);
  pass('D5 路由 400 键/状态不变', srcs[0].indexOf("'code' => $e->getCode()") >= 0 && srcs[0].indexOf("], 400)") >= 0 && srcs[0].indexOf("'success' => false") >= 0);
  pass('L2 禁 路由回 http_response_code', !/http_response_code\s*\(/.test(srcs[0]));
  pass('D6 派发器链仍在', srcs[0].indexOf("require_once __DIR__ . '/moments/bootstrap.php';") >= 0
    && read('api/moments/bootstrap.php').indexOf('tenonrail_chazuo_api_boot.php') >= 0
    && ACTIONS.every(function (f) { const s = read(f); return s.indexOf('_boot.php') < 0 && s.indexOf('tenonrail_chazuo_api_boot.php') < 0; }));
  pass('D7 成功键 25/32/58 且九动作在册', (function () {
    const j = JSON.parse(read('regression/domains/api-success-keys.json'));
    const live = successKeys.build(successKeys.scan(), successKeys.clientFiles());
    return j.counts.endpoints === 25 && j.counts.bodies === 32 && j.counts.keys === 58
      && ACTIONS.every(function (f) { return j.endpoints.some(function (e) { return e.file === f; }); })
      && live.counts.endpoints === 25 && live.counts.bodies === 32 && live.counts.keys === 58;
  })());
  pass('D8 注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch10a.cjs'),") >= 0);
  pass('D9 计数自洽（现读）', (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return countLib.verify(path.join(__dirname, '..', '..')).ok && j.incloud.indexOf('regression/local/n2-route-batch10a.cjs') >= 0;
  })());
  pass('D10 九动作直接访问不另引导', ACTIONS.every(function (f) { return !/require_once[^;]*_boot\.php/.test(read(f)); }));
  pass('L2 禁 十件回裸 echo', !/echo\s+json_encode\s*\(/.test(srcs.join('\n')));
  pass('L2 禁 动作另加直引导', ACTIONS.every(function (f) { return !/require_once[^;]*tenonrail_chazuo_api_boot\.php/.test(read(f)); }));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch10a', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
