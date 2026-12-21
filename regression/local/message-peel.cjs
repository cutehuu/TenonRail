'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function missPart(has) {
  return has ? '' : '请更新 App';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const plan = read('docs/鲁班锁-消息剪出实施方案.md');
  const god = require('../lib/message-detail-src.cjs').bundle();
  const list = read('content/version-lists/js-04-messages.php');
  const paint = read('content/js/tenonrailMessagePaint.js');
  const composer = read('content/js/tenonrailMessageComposer.js');
  const block = read('content/js/tenonrailMessageBlock.js');
  const poll = read('content/js/tenonrailMessagePoll.js');
  pass('方案在', /消息并一轮/.test(plan));
  pass('活路标改', paint.indexOf('function renderMessages(ctx) {') >= 0
    && paint.indexOf('列表零件桩（方案未开刀）。') >= 0
    && composer.indexOf('function initMessageInputListeners(ctx) {') >= 0
    && composer.indexOf('输入零件桩（方案未开刀）。') >= 0
    && block.indexOf('function initBlockFeature(ctx) {') >= 0
    && block.indexOf('拉黑零件桩（方案未开刀）。') >= 0
    && poll.indexOf('function startMessagePolling(ctx) {') >= 0
    && poll.indexOf('轮询零件桩（方案未开刀）。') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0 && plan.indexOf('字段空时你看见') >= 0 && plan.indexOf('消息并一轮') >= 0);
  pass('列表', vm.runInNewContext("n === 'renderMessages'", { n: 'renderMessages' }) === true);
  pass('输入', vm.runInNewContext("n === 'initMessageInputListeners'", { n: 'initMessageInputListeners' }) === true);
  pass('拉黑', vm.runInNewContext("n === 'initBlockFeature'", { n: 'initBlockFeature' }) === true);
  pass('轮询', vm.runInNewContext("n === 'startMessagePolling'", { n: 'startMessagePolling' }) === true);
  pass('消息并一轮', vm.runInNewContext("n === '消息并一轮'", { n: '消息并一轮' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('不并首页', plan.indexOf('不并进首页') >= 0);
  pass('热更通道', plan.indexOf('deploy:ota-only') >= 0 && plan.indexOf('只改不发版') >= 0);
  pass('体在零件', /function renderMessages\(ctx\) \{/.test(paint)
    && paint.indexOf('用户信息错误</div>') >= 0
    && god.indexOf('用户信息错误</div>') < 0
    && /function initMessageInputListeners\(ctx\) \{/.test(composer)
    && /messageInputExpanded/.test(composer)
    && /function initBlockFeature\(ctx\) \{/.test(block)
    && /messageDetailBlockMenuItem/.test(block)
    && block.indexOf("headerMenuBtn.addEventListener('click', function(e) {") >= 0
    && /function startMessagePolling\(ctx\) \{/.test(poll)
    && /sseNewMessage/.test(poll)
    && /SdyMessagePaint\.renderMessages/.test(god)
    && /function renderMessages\(messages, myUserId/.test(god)
    && list.indexOf("'js/messageDetailModule.js',") < list.indexOf("'js/tenonrailMessagePoll.js',"));
  pass('L2 禁 bodyStays', !/bodyStays/.test(paint) && !/secondComposer/.test(composer));
  pass('L2 禁 secondBlock', !/secondBlock/.test(block) && !/secondPoll/.test(poll) && !/toastRewrite/.test(poll));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'message-peel', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
