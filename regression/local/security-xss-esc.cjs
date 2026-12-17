'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 安全批 A · XSS 簇引号安全转义 + 私信气泡渲染剪出（H4/A4）
 * 改：content/js/tenonrailMessagePaint.js `bubble.innerHTML = displayContent + unreadTag;`
 * 改：content/js/tenonrailMessagePaint.js `class="error-report-link" data-track-id=`
 * 改：content/js/tenonrailMessagePaint.js `<a href="${playerLink}" class="error-report-link">`（无 trackId 枝 title 裸拼）
 * 改：content/js/momentDetailModule.js `return div.innerHTML;`
 * 改：content/js/momentDetailModule.js `(moment.username || '用户') + '" class="moment-author-avatar"`
 * 改：content/js/momentDetailModule.js `(comment.username || '用户') + '" class="comment-avatar"`
 * 改：content/js/momentDetailModule.js `window.showReplyInput(' + comment.id`
 * 改：content/js/momentDetailModule.js `window.momentDetailBlockCommenter(' + comment.user_id`
 * 改：content/js/momentDetailModule.js `(like.username || '用户') + '" class="like-avatar"`
 * 改：content/js/tenonrailMomentsFeed.js `return div.innerHTML;`
 * 改：content/js/tenonrailMomentsFeed.js `alt="${comment.username}"`
 * 改：content/js/notificationModule.js `return div.innerHTML;`
 * 改：content/js/personal-home/personal-home-core.js `return div.innerHTML;`
 * 改：content/js/personal-home/personal-home-moments.js `function expandUserMoment(el, fullContent) {`
 * 改：content/js/tenonrailPersonalMoments.js `expandUserMoment(this, \'' + escapeHtml(content) + '\')`
 * 新：content/js/tenonrailMessageBubble.js（气泡渲染剪出，含引号安全 escapeBubbleHtml）
 * 防：!/return div\.innerHTML;/ 转义不得再回浏览器解析（四份同防）。
 * 防：!/expandUserMoment\(this, 整段文不得再进 onclick 串。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const phase = 'after';

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const paint = read('content/js/tenonrailMessagePaint.js');
  const bubble = read('content/js/tenonrailMessageBubble.js');
  const list = read('content/version-lists/js-04-messages.php');
  const detail = read('content/js/momentDetailModule.js');
  const feed = read('content/js/tenonrailMomentsFeed.js');
  const notif = read('content/js/notificationModule.js');
  const core = read('content/js/personal-home/personal-home-core.js');
  const phMoments = read('content/js/personal-home/personal-home-moments.js');
  const tenonrailPM = read('content/js/tenonrailPersonalMoments.js');

  const blind = [
    ['momentDetailModule', detail],
    ['tenonrailMomentsFeed', feed],
    ['notificationModule', notif],
    ['personal-home-core', core]
  ];

  if (phase === 'before') {
    pass('旧：四份 escapeHtml 均不转引号', blind.every(function (p) {
      return p[1].indexOf('return div.innerHTML;') >= 0;
    }));
    pass('旧：私信气泡裸 innerHTML', paint.indexOf('bubble.innerHTML = displayContent + unreadTag;') >= 0
      && paint.indexOf('class="error-report-link" data-track-id=') >= 0
      && paint.indexOf('<a href="${playerLink}" class="error-report-link"><strong>${title}</strong>') >= 0);
    pass('旧：昵称拼 alt 未转义', detail.indexOf("(moment.username || '用户') + '\" class=\"moment-author-avatar\"") >= 0
      && detail.indexOf("(comment.username || '用户') + '\" class=\"comment-avatar\"") >= 0
      && detail.indexOf("(like.username || '用户') + '\" class=\"like-avatar\"") >= 0
      && feed.indexOf('alt="${comment.username}"') >= 0);
    pass('旧：昵称拼 onclick 单引号串', detail.indexOf("window.showReplyInput(' + comment.id") >= 0
      && detail.indexOf("window.momentDetailBlockCommenter(' + comment.user_id") >= 0
      && /expandUserMoment\(this, \\'' \+ escapeHtml\(content\)/.test(tenonrailPM));
    pass('旧：展开回调整段文进 onclick', phMoments.indexOf('function expandUserMoment(el, fullContent) {') >= 0);
    pass('旧：气泡零件未剪出', bubble === '' && list.indexOf('tenonrailMessageBubble') < 0);
  } else {
    pass('新：四份 escapeHtml 引号安全', blind.every(function (p) {
      return p[1].indexOf('return div.innerHTML;') < 0
        && p[1].indexOf('&quot;') >= 0
        && p[1].indexOf('&#39;') >= 0;
    }));
    pass('新：气泡渲染剪出到零件', bubble.indexOf('global.SdyMessageBubble') >= 0
      && bubble.indexOf('escapeBubbleHtml') >= 0
      && paint.indexOf('bubble.innerHTML = displayContent + unreadTag;') < 0
      && paint.indexOf('SdyMessageBubble.renderList(') >= 0
      && list.indexOf("'js/tenonrailMessageBubble.js',") >= 0
      && list.indexOf("'js/tenonrailMessageBubble.js',") < list.indexOf("'js/tenonrailMessagePaint.js',"));
    pass('新：剪出局部变量与两种报错标题转义齐', bubble.indexOf('function renderList(ctx, fragment, lastTime) {') >= 0
      && bubble.indexOf('ctx.messages.forEach(') >= 0
      && bubble.indexOf('const displayContent = bubbleHtml(safeContent, isErrorReport);') >= 0
      && bubble.indexOf('const unreadTag =') >= 0
      && bubble.indexOf("const bubble = document.createElement('div');") >= 0
      && bubble.indexOf('bubble.innerHTML = displayContent + unreadTag;') >= 0
      && bubble.indexOf('fragment.appendChild(messageRow);') >= 0
      && (bubble.match(/\$\{escapeBubbleHtml\(title\)\}/g) || []).length === 2
      && bubble.indexOf('return escapeBubbleHtml(safeContent);') >= 0);
    pass('新：昵称 alt 已转义', detail.indexOf("escapeHtml(moment.username || '用户') + '\" class=\"moment-author-avatar\"") >= 0
      && detail.indexOf("escapeHtml(comment.username || '用户') + '\" class=\"comment-avatar\"") >= 0
      && detail.indexOf("escapeHtml(like.username || '用户') + '\" class=\"like-avatar\"") >= 0
      && feed.indexOf("escapeHtml(comment.username || '用户')") >= 0);
    pass('新：onclick 参数走 escapeJsArg', detail.indexOf('function escapeJsArg(') >= 0
      && detail.indexOf("escapeJsArg(comment.username || '用户')") >= 0
      && detail.indexOf("window.showReplyInput(' + comment.id") >= 0);
    pass('新：展开回调出 onclick（data-full）', phMoments.indexOf('function expandUserMoment(el) {') >= 0
      && phMoments.indexOf('data-full="') >= 0
      && tenonrailPM.indexOf('data-full="') >= 0
      && !/expandUserMoment\(this, \\'' \+ escapeHtml\(content\)/.test(tenonrailPM));
  }

  pass('L2 禁四份回浏览器 innerHTML', !/return div\.innerHTML;/.test(detail) && !/return div\.innerHTML;/.test(feed));
  pass('L2 禁整段文进 onclick', !/expandUserMoment\(this, \\'' \+ escapeHtml\(content\)/.test(tenonrailPM));
  pass('契约：列表零件桩保留', paint.indexOf('列表零件桩（方案未开刀）。') >= 0
    && paint.indexOf('用户信息错误</div>') >= 0
    && paint.indexOf('function renderMessages(ctx) {') >= 0);
  pass('契约：消息页仍走 SdyMessagePaint.renderMessages',
    read('content/js/message-detail/message-render.js').indexOf('SdyMessagePaint.renderMessages') >= 0);
  pass('契约：画列 AvatarHelper 走 ctx', /var AvatarHelper = ctx\.AvatarHelper/.test(paint));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'security-xss-esc', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
