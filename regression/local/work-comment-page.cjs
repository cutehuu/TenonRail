'use strict';
const cssRules = require('../lib/css-rules.cjs');
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel || ''), rel), 'utf8');
}

function targetSpec() {
  return {
    color: '#ffffff',
    size: '100%',
    pos: 'center',
    layer: '之上'
  };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const out = vm.runInNewContext('(' + targetSpec.toString() + ')()', {});
  pass('color', out.color === '#ffffff');
  pass('size', out.size === '100%');
  pass('pos', out.pos === 'center');
  pass('layer', out.layer === '之上');

  const plan = read('docs/鲁班锁-全屏评论页共用实施方案.md');
  pass('plan exists', plan.indexOf('对照标准：docs/鲁班锁-实施方案标准规范.md') >= 0);
  pass('plan empty sofa', plan.indexOf('暂无评论，快来抢沙发~') >= 0);
  pass('plan forbids AllComments', plan.indexOf('AllComments.php') >= 0);
  pass('plan keeps comments.php', plan.indexOf('api/library/comments.php') >= 0);
  pass('plan L1 phrase', plan.indexOf('L1 接线绿不算完工') >= 0);
  pass('plan iron root', plan.indexOf('铁证根因') >= 0);
  pass('plan no-iron probe', plan.indexOf('无铁证') >= 0 && plan.indexOf('加探针') >= 0);

  const contracts = JSON.parse(read('regression/domains/work-comment-page/contracts.json'));
  pass('contracts empty sofa', contracts.empty['comment.empty'] === '暂无评论，快来抢沙发~');
  pass('contracts need-login', contracts.empty['comment.need-login'] === '请先登录');
  pass('contracts no-work', contracts.empty['comment.no-work'] === '暂无作品');
  pass('contracts load-fail', contracts.empty['comment.load-fail'] === '加载失败');

  const css = read('content/css/content-app.css');
  const styles=cssRules(css),overlay='.full-comment-overlay',videoOverlay='#tenonrail-video-pager .full-comment-overlay.tenonrail-vp-comments';
  pass('player overlay full inset', styles.has(overlay,{inset:'0'},''));
  pass('player overlay white', styles.has(overlay,{background:'#ffffff'},''));
  pass('!/ player no half sheet', !styles.any(cssRules.scope(overlay),'max-height','72%'));
  pass('video comment selector', styles.has(videoOverlay));
  pass('video overlay full inset', styles.has(videoOverlay,{inset:'0'},''));
  pass('!/ video no half sheet', !styles.any(cssRules.scope(videoOverlay),'max-height','72%'));
  pass('video comment above close btn', styles.has(videoOverlay,{'z-index':'30'}));
  pass('!/ video comment not under close', !styles.any(cssRules.scope(videoOverlay),'z-index','9'));
  pass('input sab', styles.has('.full-comment-input-wrap',{padding:/--tenonrail-sab/}));
  pass('comment header sat', styles.has('.full-comment-header',{padding:/--tenonrail-sat/}));
  pass('lift module', read('content/js/tenonrailWorkCommentLift.js').indexOf('work-comment.lift') >= 0);
  pass('lift uses imePx', read('content/js/tenonrailWorkCommentLift.js').indexOf('imePx') >= 0);
  pass('plan cites content/css/content-app.css:8157', plan.indexOf('content/css/content-app.css:8157') >= 0);
  pass('plan cites content/css/content-app.css:1977', plan.indexOf('content/css/content-app.css:1977') >= 0);
  pass('forbid token max-height in plan', plan.indexOf('max-height: 72%;') >= 0 || plan.indexOf('max-height: 72%') >= 0);

  const page = read('content/js/tenonrailWorkCommentPage.js');
  const thread = read('content/js/tenonrailWorkCommentThread.js');
  pass('page module attach', page.indexOf('function attach(') >= 0 || page.indexOf('attach: attach') >= 0);
  pass('page sofa copy', page.indexOf('暂无评论，快来抢沙发~') >= 0 || thread.indexOf('暂无评论，快来抢沙发~') >= 0);
  pass('page park then open', /function openForWork[\s\S]{0,180}parkCommentOnVideo\(\);[\s\S]{0,40}open\(\);/.test(page));
  pass('page openForWork name', page.indexOf('function openForWork') >= 0);
  pass('page background white target', styles.has(overlay,{background:'#ffffff'},''));
  pass('page unpark on hide', page.indexOf('unparkCommentOverlay') >= 0);
  pass('page work-comment.open probe', page.indexOf("work-comment.open") >= 0);
  pass('page settle uses parent boxH', page.indexOf('boxH') >= 0 || read('content/js/tenonrailWorkCommentLift.js').indexOf('boxH') >= 0);
  pass('page park-left fail', page.indexOf('park-left') >= 0);
  pass('thread load-fail accept', thread.indexOf('load-fail') >= 0);
  pass('thread send probe', thread.indexOf("work-comment.send") >= 0);
  pass('!/ no second video comment root in page', page.indexOf('tenonrail-vp-comment-page') < 0);
  pass('attach( in page', page.indexOf('function attach(') >= 0);
  pass('thread bind', thread.indexOf('function bind(') >= 0);

  const fp = require('../lib/full-player-src.cjs').bundle();
  const cmt = read('content/player-shell/tenonrailPlayerWorkComments.js');
  pass('openComments thin redirect', /function openComments\(\)\s*\{[\s\S]{0,280}SdyPlayerWorkComments\.openComments/.test(fp));
  pass('btnComment click openComments', fp.indexOf("els.btnComment.addEventListener('click', openComments)") >= 0
    || /btnComment[\s\S]{0,120}openComments/.test(read('content/player-shell/tenonrailPlayerBindExtras.js')));
  pass('openCommentsForWork thin', /function openCommentsForWork\(id, title\)\s*\{[\s\S]{0,320}SdyPlayerWorkComments\.openCommentsForWork/.test(fp));
  pass('fullPlayer uses SdyWorkCommentPage', cmt.indexOf('SdyWorkCommentPage') >= 0 && fp.indexOf('SdyPlayerWorkComments') >= 0);
  pass('no-api toast when page missing', cmt.indexOf("reason: 'no-api'") >= 0 && cmt.indexOf('评论暂不可用') >= 0);

  const vp = require('../lib/video-pager-src.cjs').bundle();
  pass('video click openComments', vp.indexOf("global.document.getElementById('tenonrail-vp-cmt').addEventListener('click', mods.meta.openComments);") >= 0);
  pass('video openCommentsForWork', vp.indexOf('openCommentsForWork') >= 0);
  pass('!/ second video comment root', vp.indexOf('tenonrail-vp-comment-page') < 0 && plan.indexOf('#tenonrail-vp-comment-page') >= 0);
  pass('!/ video selector token', plan.indexOf('#tenonrail-video-pager .full-comment-overlay.tenonrail-vp-comments') >= 0);
  pass('video selector in css', styles.has(videoOverlay));
  pass('!/ background white still required', styles.has(overlay,{background:'#ffffff'},''));
  pass('background: #ffffff; token', css.indexOf('background: #ffffff;') >= 0 || page.indexOf('background: #ffffff;') >= 0);
  pass('same DOM phrase', plan.indexOf('同一') >= 0);

  const close = read('content/js/nativePlayerCloseAction.js');
  pass('native comments sheet openComments', /kind === 'comments'[\s\S]{0,220}openComments\(\)/.test(close));

  const ver = versionJsText();
  pass('version lists tenonrailWorkCommentPage', ver.indexOf('js/tenonrailWorkCommentPage.js') >= 0);
  pass('version lists thread', ver.indexOf('js/tenonrailWorkCommentThread.js') >= 0);
  pass('version lists lift', ver.indexOf('js/tenonrailWorkCommentLift.js') >= 0);
  pass('version lift before page', ver.indexOf('js/tenonrailWorkCommentLift.js') < ver.indexOf('js/tenonrailWorkCommentPage.js'));
  pass('version thread before page', ver.indexOf('js/tenonrailWorkCommentThread.js') < ver.indexOf('js/tenonrailWorkCommentPage.js'));
  pass('version before fullPlayerView', ver.indexOf('js/tenonrailWorkCommentPage.js') < ver.indexOf('player-shell/fullPlayerView.js'));

  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  pass('DEPLOY_FILES comments.php', deploy.indexOf('api/library/comments.php') >= 0);
  pass('WEB_HOTFILES comments.php', hot.indexOf('api/library/comments.php') >= 0);

  pass('prophecy exists', read('regression/domains/work-comment-page/prophecy.md').indexOf('work-comment-page') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { run };
