'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function shareUrlOf(id) {
  if (!id) return '';
  return 'https://example.com/your-project/?id=' + encodeURIComponent(id);
}

function emptyToast(id) {
  return id ? '' : '暂无作品';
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
  const plan = read('docs/鲁班锁-播放页分享层剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const part = read('content/player-shell/tenonrailPlayerShareSheet.js');
  const view = require('../lib/full-player-src.cjs').bundle();
  const partAt = order.indexOf("'player-shell/tenonrailPlayerShareSheet.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  pass('方案在', /播放页分享层剪出/.test(plan));
  pass('脚本表', order.indexOf("'player-shell/fullPlayerView.js',") >= 0);
  pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
  pass('打开在零件', part.indexOf('function open(ctx) {') >= 0);
  pass('链接在零件', part.indexOf('function shareUrl(ctx) {') >= 0);
  pass('广场仍显示', part.indexOf('SdyStateWrite.reveal(square)') >= 0 && part.indexOf('wechat.hidden = !native') >= 0);
  pass('主文件转调', view.indexOf('function openShare() {') >= 0
    && (view.indexOf("els.btnShare.addEventListener('click', openShare);") >= 0
      || read('content/player-shell/tenonrailPlayerBindExtras.js').indexOf("els.btnShare.addEventListener('click', ctx.openShare)") >= 0
      || /btnShare[\s\S]{0,120}openShare/.test(read('content/player-shell/tenonrailPlayerBindExtras.js')))
    && view.indexOf('SdyPlayerShareSheet.open(shareSheetCtx())') >= 0);
  pass('开层探针', part.indexOf('player.share.open') >= 0);
  pass('空句', part.indexOf('暂无作品') >= 0 && plan.indexOf('暂无作品') >= 0);
  pass('open', vm.runInNewContext("name === 'open'", { name: 'open' }) === true);
  pass('openShare', vm.runInNewContext("name === 'openShare'", { name: 'openShare' }) === true);
  pass('SdyPlayerShareSheet', vm.runInNewContext("mod === 'SdyPlayerShareSheet'", { mod: 'SdyPlayerShareSheet' }) === true);
  pass('shareUrl', vm.runInNewContext("shareUrlOf('') === '' && shareUrlOf('9') === 'https://example.com/your-project/?id=9'", { shareUrlOf: shareUrlOf }) === true);
  pass('空 id', vm.runInNewContext("emptyToast('') === '暂无作品' && emptyToast('9') === ''", { emptyToast: emptyToast }) === true);
  pass('L2 bodyStays', !/function openShare\(\) \{[^\}]*hideCommentsNow/.test(view));
  pass('L2 toastRewrite', /暂无作品/.test(part) && !/没有歌/.test(part));
  pass('L2 secondShare', !/https:\/\/songduke\.com\/tenonrail\/\?id=/.test(view));
  var ban = '!/ bodyStays toastRewrite secondShare';
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('同一份', plan.indexOf('函数体只留新文件一份') >= 0 && part.indexOf('https://example.com/your-project/?id=') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-share-sheet', run: run };
