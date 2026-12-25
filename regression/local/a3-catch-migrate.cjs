'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/known\.length !== \d+/（同一批 catch 记在两本账上，还一条债就把等值常量判红＝反棘轮）；防：!/knownRed\.length === \d+/（同上，等值只许换成生效上限）；防：!/http_response_code\(500\);\s*\n\s*echo json_encode/；防：!/\$row = false;/；防：!/knownRed/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const BASE = 'regression/domains/a3-catch-migrate.json';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8').replace(/\r\n/g, '\n'); }
function judge(base, products, ctx) {
  const c = ctx || {};
  const ceiling = Number(c.ceiling) || 0;
  const f = [];
  if (!base || base.version !== 1) f.push('baseline-version');
  const fail = (base && base.fail) || [];
  const known = (base && base.knownRed) || [];
  if (fail.length !== 5) f.push('fail-count');
  if (!ceiling) f.push('ceiling-missing（上限只从 catch 审计那本取）');
  if (known.length > ceiling) f.push('known-count-over-ceiling：' + known.length + ' ＞ 生效上限 ' + ceiling);
  fail.forEach(function (r) {
    const src = products[r.file] || '';
    if (src.indexOf(r.expect) < 0) f.push('fail-product:' + r.file);
  });
  known.forEach(function (r) {
    if (!r.file || !r.why || !r.expires) f.push('known-shape:' + (r.file || '?'));
    if (Date.parse(r.expires) < Date.now()) f.push('known-expired:' + r.file);
  });
  /* 同一批 catch 不许有两本到期账：a3 的 expires 必须逐件等于 catch 审计的 due */
  const auditKeys = c.auditKeys || null;
  const dueByFile = c.dueByFile || {};
  const byFile = {};
  known.forEach(function (r) { (byFile[r.file] = byFile[r.file] || []).push(String(r.expires)); });
  Object.keys(byFile).forEach(function (file) {
    const mine = byFile[file].slice().sort();
    const other = (dueByFile[file] || []).slice().sort();
    if (JSON.stringify(mine) !== JSON.stringify(other)) {
      f.push('到期两本账不同源 ' + file + '：a3=' + mine.join(',') + ' 审计=' + other.join(','));
    }
  });
  /* 同一批 catch 的两本账不许各指一处：knownRed 的 file:line 必须是审计册在册的行 */
  if (auditKeys) {
    known.forEach(function (r) {
      if (auditKeys.indexOf(r.file + ':' + r.line) < 0) f.push('两本账行号不对齐 ' + r.file + ':' + r.line);
    });
  }
  return f;
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const base = JSON.parse(read(BASE));
  const auditBase = JSON.parse(read('regression/domains/api-catch-log-audit.json'));
  const dueByFile = {};
  auditBase.rows.forEach(function (r) { (dueByFile[r.file] = dueByFile[r.file] || []).push(String(r.due)); });
  const auditKeys = auditBase.rows.map(function (r) { return r.file + ':' + r.line; });
  const ctx = { ceiling: Number(auditBase.ignoreCeiling), dueByFile: dueByFile, auditKeys: auditKeys };
  const products = {};
  ((base && base.fail) || []).forEach(function (r) { products[r.file] = read(r.file); });
  const f = judge(base, products, ctx);
  pass('F1 基线自洽（5 fail 在册、knownRed 不超生效上限、到期与审计同源）', f.length === 0);
  pass('F2 5 处失败体产品字面', base.fail.every(function (r) { return products[r.file].indexOf(r.expect) >= 0; }));
  pass('F2b 消息失败体走统一出口 tenonrail_api_error', (products['api/get-messages.php'] || '').indexOf("tenonrail_api_error('消息加载失败'") >= 0);
  pass('F3 消息外层不再裸 500 echo', !/http_response_code\(500\);\s*\n\s*echo json_encode/.test(products['api/get-messages.php'] || ''));
  pass('F4 作品资料不回落空成功', !/\$row = false;/.test(products['api/work-extras.php'] || ''));
  pass('L2 禁消息外层裸 500 echo', !/http_response_code\(500\);\s*\n\s*echo json_encode/.test(products['api/get-messages.php'] || ''));
  pass('L2 禁作品资料回退空成功', !/\$row = false;/.test(products['api/work-extras.php'] || ''));
  pass('F5 knownRed 不超生效上限且未过期', base.knownRed.length <= ctx.ceiling && base.knownRed.every(function (r) { return Date.parse(r.expires) >= Date.now(); }));
  pass('F6 套件已注册', read('regression/run.cjs').indexOf("require('./local/a3-catch-migrate.cjs'),") >= 0);
  const fake = { version: 1, fail: base.fail.slice(0, 4), knownRed: base.knownRed };
  pass('F7 负向：缺一处 fail 红', judge(fake, products, ctx).length > 0);
  const fakeProduct = { 'api/get-messages.php': 'http_response_code(500);\necho json_encode([]);' };
  pass('F8 反锁：裸 500 echo 夹具被 L2 抓到', /http_response_code\(500\);\s*\n\s*echo json_encode/.test(fakeProduct['api/get-messages.php']));
  const expired = { version: 1, fail: base.fail, knownRed: [{ file: 'x', why: 'x', expires: '2000-01-01' }] };
  pass('F9 负向：knownRed 过期红', judge(expired, products).length > 0);
  pass('F10 消息早退成功体仍带 messages 键', /'messages' => \[\],\s*\n\s*'success' => true,/.test(products['api/get-messages.php'] || ''));
  pass('F11 消息列表客户端仍读 messages', (read('content/js/messageListModule.js') || '').indexOf('messages') >= 0);

  /* N2 收口③：moments 派发器两处 catch 走 tenonrail_api_json(..., 400) ⇒ 真 4xx，不是 200 错误体。
     客户端全部按 data.success / data.error 判失败（0 处 res.ok），失败体键集不许换成 message。 */
  const moments = read('api/moments.php');
  const dialect = require('../../scripts/tenonrail-api-dialect.cjs');
  const toolSrc = read('scripts/tenonrail-api-dialect.cjs');
  pass('F12 moments 失败体状态码是 4xx', dialect.dialectOf(moments, 'api/moments.php', repoRoot()).failStatus === 400
    && (moments.match(/tenonrail_api_json\([\s\S]*?,\s*4\d\d\s*[,)]/g) || []).length === 2);
  pass('F13 moments 九动作成功出口未动', (read('api/moments/actions/list.php') || '').indexOf('tenonrail_api_ok([') >= 0
    && (read('api/moments/actions/publish.php') || '').indexOf('tenonrail_api_ok([') >= 0);
  pass('F14 分类器认统一出口的状态参', /helperStatusIn\(body\)/.test(toolSrc) && /if \(helperStatus >= 400\) \{/.test(toolSrc));
  pass('L2 禁 moments catch 回裸 200 体', !/tenonrail_api_json\s*\(\s*\[[\s\S]*?\]\s*\)\s*;/.test(moments));
  pass('L2 禁 moments 失败体换 message 键', !/tenonrail_api_error\s*\(/.test(moments));

  /* 两本账合一（DEBT-TEETH 线 2）：a3 的 expires 与 catch 审计的 due 必须逐件同源，条数只认上限 */
  pass('F15 到期与 catch 审计逐件同源', judge(base, products, ctx).every(function (x) { return x.indexOf('到期两本账不同源') !== 0; }));
  pass('F16 反跑：expires 与审计 due 错开一格即红', (function () {
    const skew = JSON.parse(JSON.stringify(base));
    skew.knownRed[0].expires = '2027-01-01';
    return judge(skew, products, ctx).some(function (x) { return x.indexOf('到期两本账不同源 api/app-users.php') === 0; });
  })());
  pass('F17 反跑：knownRed 超过生效上限即红', (function () {
    const over = JSON.parse(JSON.stringify(base));
    over.knownRed.push({ file: 'api/x.php', line: 1, why: '新增未裁定', expires: '2099-01-01' });
    return judge(over, products, { ceiling: 1, dueByFile: dueByFile }).some(function (x) { return x.indexOf('known-count-over-ceiling') === 0; });
  })());
  pass('F18 反跑：上限缺读数即红（不许拿默认值放行）', judge(base, products, { dueByFile: dueByFile }).some(function (x) { return x === 'ceiling-missing（上限只从 catch 审计那本取）'; }));
  pass('F19 两本账逐件对齐：knownRed 的 file:line 全部是审计册在册的行（B2 之前 a3 有 9 处随发版漂移，本格把它钉住）',
    judge(base, products, ctx).filter(function (x) { return x.indexOf('两本账行号不对齐') === 0; }).length === 0
      && base.knownRed.length === auditKeys.length);
  pass('F20 反跑：把一条 knownRed 的行号挪一格即红并点名', (function () {
    const skew = JSON.parse(JSON.stringify(base));
    skew.knownRed[0].line = Number(skew.knownRed[0].line) + 1;
    return judge(skew, products, ctx).some(function (x) { return x.indexOf('两本账行号不对齐 ') === 0; });
  })());
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  pass('!/ 本套件不得再对 knownRed 条数写死等值', !/known\.length !== \d+/.test(selfSrc) && !/knownRed\.length === \d+/.test(selfSrc));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/a3-catch-migrate', run: run, judge: judge };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
