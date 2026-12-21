'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const scan = require('../../scripts/tenonrail-free-id.cjs');

const BARE = 'function prefetchTrackUrl(track) {\n  return lane && lane.cardLane;\n}\n';
const BOUND = 'function prefetchTrackUrl(track, lane) {\n  return lane && lane.cardLane;\n}\n';
const CALL = 'function prefetchTrackUrl(track) {}\nprefetchTrackUrl(item, { cardLane: 1 });\n';

function linesOf(src) {
  const set = {};
  src.split(/\n/).forEach(function (_, i) { set[i + 1] = 1; });
  return set;
}

/* 换锁：详情渲染认现在的直接调用，也认门牌 messages.load。输入认 SdyMessageSend.sendMessage，也认门牌 messages.send。两样都没有才红。这一笔不改页面。 */
function messageDoorOpened(src, directRe, key) {
  const s = String(src || '');
  if (directRe.test(s)) return true;
  if (new RegExp('SdySocialDoor\\.get\\(\\s*[\'"]' + key + '[\'"]\\s*\\)').test(s)) return true;
  return new RegExp('SdyMessageUtils\\.messagePart\\(\\s*[\'"]' + key + '[\'"]\\s*\\)').test(s);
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
  const bare = scan.scanSource(BARE, linesOf(BARE));
  pass('未声明 lane 红', bare.frees.some(function (f) { return f.name === 'lane'; }));
  const bound = scan.scanSource(BOUND, linesOf(BOUND));
  pass('形参 lane 不红', !bound.frees.some(function (f) { return f.name === 'lane'; }));
  const call = scan.scanSource(CALL, linesOf(CALL));
  pass('实参多于形参红', call.arity.some(function (a) { return a.name === 'prefetchTrackUrl' && a.args > a.params; }));
  const other = 'function go(){ prefetchTrackUrl(a, b, c); }\n';
  const cross = scan.crossArity(repoRoot(), 'content/js/fixture.js', other, linesOf(other));
  pass('别的文件实参多于形参红', cross.some(function (a) { return a.name === 'prefetchTrackUrl' && a.args === 3 && a.params === 2; }));
  const hits = scan.scanRepo(repoRoot());
  pass('本仓 diff 无未声明', hits.length === 0);
  if (hits.length) hits.slice(0, 8).forEach(function (h) { lines.push('[FAIL] ' + h); });
  const blockJs = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/message-detail/message-block.js'), 'content/js/message-detail/message-block.js'), 'utf8');
  const composerJs = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/message-detail/message-composer.js'), 'content/js/message-detail/message-composer.js'), 'utf8');
  const renderJs = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/message-detail/message-render.js'), 'content/js/message-detail/message-render.js'), 'utf8');
  const loadJs = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/message-detail/message-load.js'), 'content/js/message-detail/message-load.js'), 'utf8');
  pass('详情拉黑无裸 showToast', /SdyMessageUtils\.showToast/.test(blockJs) && !/showToast:\s*showToast/.test(blockJs));
  pass('详情输入无裸 showToast', /SdyMessageUtils\.showToast/.test(composerJs) && !/showToast:\s*showToast/.test(composerJs));
  const paintJs = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/tenonrailMessagePaint.js'), 'content/js/tenonrailMessagePaint.js'), 'utf8');
  pass('详情渲染无裸 debugSystem 标识', messageDoorOpened(renderJs, /SdyMessageLoad && global\.SdyMessageLoad\.debugSystem/, 'messages.load') && !/debugSystem:\s*debugSystem/.test(renderJs));
  pass('messages.load 门牌算打开', messageDoorOpened("var load = global.SdySocialDoor.get('messages.load');", /SdyMessageLoad && global\.SdyMessageLoad\.debugSystem/, 'messages.load'));
  pass('渲染两样都没有才红', !messageDoorOpened('debugSystem: debugSystem', /SdyMessageLoad && global\.SdyMessageLoad\.debugSystem/, 'messages.load'));
  pass('画列 AvatarHelper 走 ctx 或 Utils', /var AvatarHelper = ctx\.AvatarHelper/.test(paintJs) && /SdyMessageUtils\.AvatarHelper/.test(renderJs));
  pass('详情输入无裸 checkUserLogin 标识', /SdyMessageUtils\.checkUserLogin/.test(composerJs) && !/checkUserLogin:\s*checkUserLogin/.test(composerJs));
  pass('详情输入无裸 sendMessage 标识', messageDoorOpened(composerJs, /SdyMessageSend\.sendMessage/, 'messages.send') && !/sendMessage:\s*sendMessage/.test(composerJs));
  pass('messages.send 门牌算打开', messageDoorOpened("var send = global.SdySocialDoor.get('messages.send');", /SdyMessageSend\.sendMessage/, 'messages.send'));
  pass('发送两样都没有才红', !messageDoorOpened('sendMessage: sendMessage', /SdyMessageSend\.sendMessage/, 'messages.send'));
  pass('详情 load 声明 loadStartTime', /const loadStartTime = performance\.now\(\)/.test(loadJs));
  const pollJs = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/message-detail/message-poll.js'), 'content/js/message-detail/message-poll.js'), 'utf8');
  pass('详情轮询已读走 Read 零件', /SdyMessageRead\.handleRecipientReadStatusEvent/.test(pollJs) && /SdyMessageRead\.checkRecipientReadStatus/.test(pollJs));
  pass('脚本在', path.basename(require.resolve('../../scripts/tenonrail-free-id.cjs')) === 'tenonrail-free-id.cjs');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/free-id', run };
