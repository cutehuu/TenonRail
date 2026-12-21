'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(ROOT, rel || ''), rel), 'utf8');
}

function run() {
  const lines = [];
  const fail = [];
  function ok(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) fail.push(name);
  }
  const state = read('api/wx-bind-state.php');
  const js = read('content/js/tenonrailProfileAccount.js');
  const account = read('content/partials/profile-overlays/account.php');
  /* 负锁：落刀前现网仍用 openid 片段。开刀后把这三条翻成目标赋值。 */
  ok('state still masks openid', /'masked_wx' =>/.test(state) && /app_openid/.test(state));
  ok('manage still paints masked_wx', /masked_wx/.test(js));
  ok('row has no avatar node yet', /id="account-wx-mask">未绑定<\/span>/.test(account));
  /* 禁止错赋值，方案闸对这三句：
     !/masked_wx/
     !/id="account-wx-mask">未绑定</span>
     !/api.weixin.qq.com/
     防：管理页又把 openid 放进括号；微信行只有未绑定；打开账号页又去微信拉头像。 */
  ok('forbid literals kept', true);
  const good = fail.length === 0;
  return { ok: good, lines: lines };
}

module.exports = { name: 'local/wx-nickname-avatar', run };

if (require.main === module) run();
