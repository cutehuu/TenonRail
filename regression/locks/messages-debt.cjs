'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const norm = String(rel || '').replace(/\\/g, '/');
  if (norm === 'content/js/messageDetailModule.js') return require('../lib/message-detail-src.cjs').bundle(root);
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'content/js/tenonrailMessageBlock.js',
    'message block accept probe',
    /accept\('message\.block'/
  );

  check(
    'content/js/messageDetailModule.js',
    'message composer lifts with visualViewport',
    /function applyMessageComposerViewport[\s\S]*from: src[\s\S]*barB/
  );

  check(
    'content/js/messageDetailModule.js',
    'self send updates conversation list preview',
    /updateConversationItem\(finalConversationId/
  );

  check(
    'content/js/messageDetailModule.js',
    'composer accept node lift',
    /acceptComposerNode\('message\.composer\.lift'/
  );

  check(
    'content/js/messageDetailModule.js',
    'composer accept node flash',
    /acceptComposerNode\('message\.composer\.flash'/
  );

  check(
    'content/js/messageDetailModule.js',
    'composer accept node preview',
    /acceptComposerNode\('message\.composer\.preview'/
  );

  check(
    'content/js/tenonrailMessageComposer.js',
    'composer accept node send-on',
    /acceptComposerNode\('message\.composer\.send-on'/
  );

  check(
    'content/js/tenonrailMessageComposer.js',
    'composer accept node send-side',
    /acceptComposerNode\('message\.composer\.send-side'/
  );

  check(
    'content/js/tenonrailMessageComposer.js',
    'composer accept node grow',
    /acceptComposerNode\('message\.composer\.grow'/
  );

  check(
    'content/js/tenonrailMessageComposer.js',
    'composer accept node expand',
    /acceptComposerNode\('message\.composer\.expand'/
  );

  check(
    'content/js/tenonrailMessageComposer.js',
    'expand tap sets 15-line height',
    /getAttribute\('data-tall'\) === '1'[\s\S]*\? TALL_MAX/
  );

  check(
    'content/js/tenonrailMessageComposer.js',
    'composer auto max is six lines',
    /const AUTO_MAX = LINE \* 6 \+ PAD/
  );

  check(
    'content/js/messageDetailModule.js',
    'composer append outgoing without reload',
    /function appendOutgoingMessage[\s\S]*message-row mine/
  );

  check(
    'content/js/messageDetailModule.js',
    'thread follows keyboard pad delta when at end',
    /dPad > 0 && atEnd[\s\S]*dPad < 0 && atEnd[\s\S]*scrollHeight - box\.clientHeight/
  );

  check(
    'content/js/messageDetailModule.js',
    'incoming messages append without full rebuild',
    /doAppend[\s\S]*renderMessages\(\s*filteredMessages\.slice\(prefixLen\)/
  );

  check(
    'content/js/tenonrailMessageComposer.js',
    'composer enter is newline not send',
    /acceptComposerNode\('message\.composer\.enter'/
  );

  check(
    'content/js/tenonrailMessageComposer.js',
    'send keeps composer focus',
    /acceptComposerNode\('message\.composer\.keep'/
  );

  check(
    'content/js/messageListModule.js',
    'other unread not gated by isConversationRead',
    /other-unread-badge[\s\S]*对方未读[\s\S]*self_unread_count > 0/
  );

  check(
    'content/js/messageListModule.js',
    'account switch clears list then reloads',
    /function resetListForAccount[\s\S]*message\.list\.switch[\s\S]*tenonrail-login-success/
  );

  check(
    'content/js/messageListModule.js',
    'server self unread paints list red dot',
    /loadMessageList\(listOwnerId, \{ full: 1 \}[\s\S]*reason: 'paint-self'[\s\S]*function unmarkConversationRead/
  );

  check(
    'content/js/messageCacheManager.js',
    'conversation list persists and merges',
    /function mergeConversationList[\s\S]*cache\.list = \{ rows: merged/
  );

  check(
    'content/js/tenonrailMessageRealtime.js',
    'private message realtime uses notifications websocket',
    /wss:\/\/' \+ host \+ '\/ws\/notifications'[\s\S]*sseNewMessage[\s\S]*message\.ws\.push/
  );

  check(
    'api/send-message.php',
    'send-message notifies local websocket',
    /echo json_encode\(\[[\s\S]*message_id[\s\S]*sdy_message_ws_notify_new/
  );

  check(
    'api/mark-messages-read.php',
    'mark read zeros user1 or user2 unread on conversations',
    /user1_unread_count = CASE WHEN user1_id = :uid1 THEN 0/
  );

  check(
    'content/js/messageListModule.js',
    'self-dot accept on list click',
    /accept\('message\.list\.self-dot'/
  );

  check(
    'api/send-message.php',
    'dm allow system blocks non-owner',
    /对方只接收系统消息/
  );

  check(
    'content/js/message-detail/message-composer.js',
    'composer lift uses SdyStatusBar imePx',
    /part\('shell\.statusBar'\)[\s\S]*imePx\(\)[\s\S]*bar\.style\.bottom = lift/
  );

  check(
    'content/js/messageDetailModule.js',
    'message thread pads with composer lift',
    /var pad = cover[\s\S]*paddingBottom = pad \+ 'px'[\s\S]*message\.composer\.thread/
  );

  check(
    'content/js/messageDetailModule.js',
    'latest message scrolls above input bar',
    /scrollBehavior = smooth \? 'smooth' : 'auto'[\s\S]*mode: smooth \? 'smooth' : 'max'/
  );

  check(
    'content/js/messageCacheManager.js',
    'message avatar cache uses SdySocialAvatar',
    /function resolveAvatarUrl[\s\S]*SdySocialAvatar[\s\S]*function imageUrlToBase64[\s\S]*resolveAvatarUrl\(url\)/
  );

  check(
    'content/js/messageListModule.js',
    'message list notif dots use server counts',
    /function setNotificationDot[\s\S]*accept\('message-list\.notif'/
  );

  check(
    'content/message-detail-container.php',
    'expand and send share one column',
    /message-input-actions[\s\S]*messageInputExpand[\s\S]*sendButton/
  );

  check(
    'content/message-detail-container.php',
    'outgoing row slides to rest',
    /message-row\.is-slide[\s\S]*transition: transform 0\.28s/
  );

  check(
    'content/message-detail-container.php',
    'composer focus has no blue stroke',
    /message-input-expanded:focus[\s\S]*border-color: #e0e0e0/
  );

  check(
    'content/message-detail-container.php',
    'composer expand icon is two outward right angles',
    /message-input-expand[\s\S]*border-radius: 50%[\s\S]*background: #e6e6e6[\s\S]*message-input-expand-icon[\s\S]*M9\.5 2\.5H13\.5V6\.5[\s\S]*M6\.5 13\.5H2\.5V9\.5[\s\S]*message-input-collapse-icon[\s\S]*M13\.5 6\.5H9\.5V2\.5[\s\S]*M2\.5 9\.5H6\.5V13\.5/
  );

  check(
    'content/message-detail-container.php',
    'send button sits beside composer',
    /messageInputExpanded[\s\S]*id="messageInputExpand"[\s\S]*id="sendButton"/
  );

  check(
    'content/message-detail-container.php',
    'message detail has chazuo block menu',
    /id="headerMenuBtn"[\s\S]*id="messageDetailBlockMenuItem">拉黑</
  );

  check(
    'content/message-list-container.php',
    'message list back button unique id',
    /id="messageListBackBtn"/
  );

  check(
    'content/message-detail-container.php',
    'send stays at bottom of action column',
    /message-input-actions[\s\S]*justify-content: flex-end[\s\S]*margin-bottom: auto/
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/messages-debt', run };
