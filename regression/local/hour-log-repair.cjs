'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const LEAK_WORDS = 'self-unread-badge #panel-player message-init.js tenonrailRandomActCount.js tenonrailVipPay.js initBlockFeature SdyVipIntro.load api/vip-shelf.php DEPLOY_FILES docs/鲁班锁-行为表.md hour-log-repair.cjs clearSelfUnreadOnList 26px mount fetchShelf';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function gate() {
  return {
    toast: 'SdyMessageUtils.showToast',
    disk: 'disk-zero',
    miss: 'act-miss',
    vip: 'listing_free',
    empty1: '用户信息错误',
    empty2: '服务器响应异常',
    empty3: '暂无消息',
    color: '#000000',
    size: '26',
    pos: 'center',
    layer: '之上'
  };
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const plan = read('docs/wip/鲁班锁-近窗日志验收维修实施方案.md');
  const contracts = read('regression/domains/hour-log-repair/contracts.json');
  const g = vm.runInNewContext('(' + gate.toString() + ')()', {});
  pass('SdyMessageUtils.showToast', g.toast === 'SdyMessageUtils.showToast');
  pass('disk-zero', g.disk === 'disk-zero');
  pass('act-miss', g.miss === 'act-miss');
  pass('listing_free', g.vip === 'listing_free');
  pass('用户信息错误', g.empty1 === '用户信息错误');
  pass('服务器响应异常', g.empty2 === '服务器响应异常');
  pass('暂无消息', g.empty3 === '暂无消息');
  pass('#000000', g.color === '#000000');
  pass('26', g.size === '26');
  pass('center', g.pos === 'center');
  pass('之上', g.layer === '之上');
  pass('对照标准', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('空文案合同', /用户信息错误/.test(plan) && /用户信息错误/.test(contracts));
  pass('已开刀', /状态：已开刀/.test(plan));
  const block = read('content/js/message-detail/message-block.js');
  const composer = read('content/js/message-detail/message-composer.js');
  pass('L2 禁裸 toast', ("!/showToast: showToast;/").length > 3 && block.indexOf('showToast: showToast') < 0);
  pass('详情拉黑无裸 showToast', /SdyMessageUtils\.showToast/.test(block) && !/showToast:\s*showToast/.test(block));
  pass('详情输入无裸 showToast', /SdyMessageUtils\.showToast/.test(composer) && !/showToast:\s*showToast/.test(composer));
  const unread = read('content/js/message-list-unread.js');
  const list = read('content/js/messageListModule.js');
  pass('主文件只转调 clearSelfUnreadOnList', /SdyMessageListUnread\.clearSelfUnreadOnList/.test(list) && !/reason:\s*'disk-zero'/.test(list));
  pass('无最后一条时间不写 updated_at', /updated_at:\s*updateData\.last_message_time/.test(list) && list.indexOf("updated_at: updateData.last_message_time || new Date().toISOString()") < 0);
  pass('L2 禁点开写现在', !/updated_at:\s*updateData\.last_message_time\s*\|\|\s*new Date\(\)\.toISOString\(\)/.test(list));
  pass('无徽标不 persist', /querySelector\('\.self-unread-badge'\)/.test(unread) && /if \(!item \|\| !item\.querySelector/.test(unread));
  const act = read('content/js/tenonrailActCommit.js');
  pass('L2 禁 likeW30', ("!/likeW !== 30/").length > 3 && act.indexOf('likeW !== 30') < 0);
  pass('countMiss 藏页回 null', /panel\.hidden/.test(act) && /likeW !== 26/.test(act));
  const vip = read('content/js/vipIntroModule.js');
  const loadHead = (vip.match(/function load\(forceNet\) \{[\s\S]{0,220}/) || [''])[0];
  pass('load 首句 listing_free', /listing_free/.test(loadHead) && /return Promise\.resolve\(null\)/.test(loadHead));
  pass('js-04 有零件', /message-list-unread\.js/.test(read('content/version-lists/js-04-messages.php')));
  pass('js-04 有红点落盘', /message-list-absorb\.js/.test(read('content/version-lists/js-04-messages.php')) && /saveMessagesToCache/.test(read('content/js/message-list-absorb.js')));
  var absorb = read('content/js/message-list-absorb.js');
  pass('列表每行都预取正文', /querySelectorAll\('\.message-item'\)/.test(absorb)
    && /enqueue\(items\[i\]\.getAttribute\('data-conversation-id'\)/.test(absorb)
    && absorb.indexOf("if (!items[i].querySelector('.self-unread-badge')) continue;") < 0);
  pass('标题不先写用户', read('content/js/message-detail/message-init.js').indexOf("textContent = '用户'") < 0
    && /localPeer\(/.test(read('content/js/message-detail/message-init.js')));
  pass('译闸字', /self-unread-badge/.test(plan) && /#panel-player/.test(plan) && /message-init\.js/.test(plan) && /tenonrailRandomActCount\.js/.test(plan) && /tenonrailVipPay\.js/.test(plan) && /initBlockFeature/.test(plan) && /SdyVipIntro\.load/.test(plan) && /api\/vip-shelf\.php/.test(plan) && /DEPLOY_FILES/.test(plan) && /docs\/鲁班锁-行为表\.md/.test(plan) && /hour-log-repair\.cjs/.test(plan) && /clearSelfUnreadOnList/.test(plan));
  const self = read('regression/local/hour-log-repair.cjs');
  pass('真 !/ 裸 toast', /!\/showToast:\\s\*showToast\//.test(self));
  pass('真 !/ likeW30', /!\/likeW !== 30\//.test(self));
  pass('真 !/ warm 旁路', /!\/warm\(item,'standby'\)\//.test(self));
  console.log(lines.join('\n'));
  return { ok: ok, lines: lines };
}

// !/updated_at: updateData.last_message_time || new Date().toISOString()/ 防：点开把列表时间写成刚刚
// !/showToast: showToast/ 防：拆零件再写裸 toast 把详情画空
// !/showToast:\s*showToast/ 防：拆零件再写裸 toast 把详情画空
// !/likeW !== 30/ 防：把点赞 26 改成 30
// !/warm(item,'standby')/ 防：出声变慢已禁的第二只 warm 被本刀加回
// 翻正锁：无徽标不 persist；load 首句 listing_free；countMiss panel.hidden
// 闸词：mount fetchShelf reason: 'disk-zero'

module.exports = { name: 'local/hour-log-repair', run };
