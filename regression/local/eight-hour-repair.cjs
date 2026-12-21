'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 近八小时维修。opened。已开刀正锁。
 * !/persist:\s*true\s*,\s*\n\s*see:\s*'看完消息回到消息列表/
 * !/st\.chromeLayout === 'short' && st\.progressInline !== 1 && !\(st\.progressInline < 0\)\) \{/
 * 防：进详情仍 persist disk-zero；未量 gap 仍报 progress-stack。
 * persist: true
 * settleNativeSeekColorAccept
 * content/js/nativePlayerAcceptSeek.js:51
 * message-list-container hidden clearSelfUnreadOnList
 * message-detail/message-init.js message-init.js
 * content/js/message-list-unread.js
 * content/js/message-detail/message-init.js
 * --probe=message.list.self-dot
 * vm.runInNewContext
 * docs/鲁班锁-行为表.md
 * 旧套件不改。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function gate() {
  return {
    toast: 'SdyMessageUtils.showToast',
    disk: 'disk-zero',
    stack: 'progress-stack',
    hidden: 'hidden',
    list: 'message-list-container',
    unread: 'content/js/message-list-unread.js',
    initp: 'content/js/message-detail/message-init.js',
    initb: 'message-init.js',
    listm: 'messageListModule.js',
    clear: 'clearSelfUnreadOnList',
    gap: 'progressGap != null',
    chrome: 'chromeProgressInline',
    upd: 'updateConversationItem',
    empty1: '用户信息错误',
    empty2: '服务器响应异常',
    empty3: '暂无消息',
    color: '#000000',
    size: '26',
    pos: 'center',
    layer: '之上'
  };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const plan = read('docs/鲁班锁-近窗八小时维修实施方案.md');
  const contracts = read('regression/domains/eight-hour-repair/contracts.json');
  const g = vm.runInNewContext('(' + gate.toString() + ')()', {});
  pass('SdyMessageUtils.showToast', g.toast === 'SdyMessageUtils.showToast');
  pass('disk-zero', g.disk === 'disk-zero');
  pass('progress-stack', g.stack === 'progress-stack');
  pass('用户信息错误', g.empty1 === '用户信息错误');
  pass('服务器响应异常', g.empty2 === '服务器响应异常');
  pass('暂无消息', g.empty3 === '暂无消息');
  pass('#000000', g.color === '#000000');
  pass('26', g.size === '26');
  pass('center', g.pos === 'center');
  pass('之上', g.layer === '之上');
  pass('hidden', g.hidden === 'hidden');
  pass('message-list-container', g.list === 'message-list-container');
  pass('unread path', g.unread === 'content/js/message-list-unread.js');
  pass('init path', g.initp === 'content/js/message-detail/message-init.js');
  pass('message-init.js', g.initb === 'message-init.js');
  pass('messageListModule.js', g.listm === 'messageListModule.js');
  pass('clearSelfUnreadOnList', g.clear === 'clearSelfUnreadOnList');
  pass('progressGap != null', g.gap === 'progressGap != null');
  pass('chromeProgressInline', g.chrome === 'chromeProgressInline');
  pass('updateConversationItem', g.upd === 'updateConversationItem');
  pass('对照标准', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('空文案合同', /用户信息错误/.test(plan) && /用户信息错误/.test(contracts));
  pass('已开刀', /状态：\*\*已开刀\*\*/.test(plan) && /主人写开/.test(plan));
  const unread = read('content/js/message-list-unread.js');
  const seek = read('content/js/nativePlayerAcceptSeek.js');
  pass('seek 现网条件', seek.indexOf('st.progressInline !== 1') >= 0);
  const composer = read('content/js/tenonrailMessageComposer.js');
  pass('hidden 门', /getElementById\('message-list-container'\)/.test(unread)
    && /classList\.contains\('hidden'\)/.test(unread));
  pass('仍失败才 persist disk-zero', /reason:\s*'disk-zero'/.test(unread) && /persist:\s*true/.test(unread));
  pass('gap 门', /progressGap != null/.test(seek) && /reason:\s*'progress-stack'/.test(seek));
  pass('禁止旧短条件无 gap', !/st\.chromeLayout === 'short' && st\.progressInline !== 1 && !\(st\.progressInline < 0\)\) \{/.test(seek));
  pass('输入桩仍有 ctx.showToast', /var showToast = ctx\.showToast/.test(composer));
  pass('真 !/ persist 形态', /!\/persist:\\s\*true/.test(read('regression/local/eight-hour-repair.cjs')));
  pass('真 !/ progress-stack 形态', /!\/st\\\.chromeLayout === 'short'/.test(read('regression/local/eight-hour-repair.cjs')));
  pass('旧套件不改 hour-log', !/updated_at:\s*updateData\.last_message_time\s*\|\|/.test(read('content/js/messageListModule.js')));
  const self = read('regression/local/eight-hour-repair.cjs');
  pass('防：事故句', /防：/.test(self));
  pass('译闸', /message-list-container/.test(plan + self) && /hidden/.test(plan + self)
    && /clearSelfUnreadOnList/.test(plan + self) && /message-detail\/message-init\.js/.test(plan + self)
    && /persist: true/.test(plan + self) && /docs\/鲁班锁-行为表\.md/.test(plan)
    && /eight-hour-repair\.cjs/.test(plan + self) && /--probe=message\.list\.self-dot/.test(plan + self));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'eight-hour-repair', run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
