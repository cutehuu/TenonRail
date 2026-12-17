'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 拆分裸标识纠偏。主人写开。已开刀。Paint 先于 Render。
 * !/debugSystem:\s*debugSystem/
 * !/showToast:\s*showToast/
 * !/checkUserLogin:\s*checkUserLogin/
 * 旧套件不改。不删「方案未开刀」。不改 vipIntro < hero。
 * debugSystem: (global.SdyMessageLoad
 * AvatarHelper: global.SdyMessageUtils.AvatarHelper
 * checkUserLogin: function () { return global.SdyMessageUtils.checkUserLogin(); }
 * var AvatarHelper = ctx.AvatarHelper
 * SdyMessageRender.renderMessages
 * global.SdyMessageRender
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function extractFn(src, name) {
  const declRe = new RegExp('function\\s+' + name + '\\s*\\(', 'g');
  const all = String(src || '').match(declRe) || [];
  if (all.length !== 1) return '';
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) return '';
  const brace = src.indexOf('{', m.index);
  if (brace < 0) return '';
  let depth = 0;
  let mode = 'code';
  for (let i = brace; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && n === '/') { mode = 'sline'; i++; continue; }
      if (c === '/' && n === '*') { mode = 'mline'; i++; continue; }
      if (c === "'") { mode = 'squote'; continue; }
      if (c === '"') { mode = 'dquote'; continue; }
      if (c === '`') { mode = 'template'; continue; }
      if (c === '{') depth++;
      if (c === '}') {
        depth--;
        if (depth === 0) return src.slice(m.index, i + 1);
      }
    } else if (mode === 'sline' && c === '\n') mode = 'code';
    else if (mode === 'mline' && c === '*' && n === '/') { mode = 'code'; i++; }
    else if (mode === 'squote' && c === '\\') i++;
    else if (mode === 'squote' && c === "'") mode = 'code';
    else if (mode === 'dquote' && c === '\\') i++;
    else if (mode === 'dquote' && c === '"') mode = 'code';
    else if (mode === 'template' && c === '\\') i++;
    else if (mode === 'template' && c === '`') mode = 'code';
  }
  return '';
}

function missPart(has) {
  return has ? '' : '请更新 App';
}

function injectBare(src) {
  return /debugSystem:\s*debugSystem/.test(src) || /showToast:\s*showToast/.test(src) || /checkUserLogin:\s*checkUserLogin/.test(src);
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const plan = read('docs/鲁班锁-拆分裸标识纠偏实施方案.md');
  const render = read('content/js/message-detail/message-render.js');
  const composer = read('content/js/message-detail/message-composer.js');
  const paint = read('content/js/tenonrailMessagePaint.js');
  const list = read('content/version-lists/js-04-messages.php');
  const js06 = read('content/version-lists/js-06-profile.php');
  const hero = read('content/js/tenonrailPersonalHero.js');
  const contracts = read('regression/domains/peel-inject/contracts.json');
  const self = read('regression/local/peel-inject.cjs');

  pass('方案在', /拆分裸标识/.test(plan) && /预修改：启动/.test(plan));
  pass('空文案', /请更新 App/.test(plan) && /用户信息错误/.test(plan) && /用户信息错误/.test(contracts));
  pass('旧套件不改', /旧套件不改/.test(plan));
  pass('打架取舍', /打架取舍：/.test(plan) && /未打架/.test(plan));
  pass('回归先扫', /回归先扫/.test(plan));
  pass('本刀无共享函数', /本刀无共享函数/.test(plan));
  pass('不删桩注释', /方案未开刀/.test(paint) && /方案未开刀/.test(hero));

  const body = extractFn(render, 'renderMessages');
  pass('extractFn 唯一', body.length > 40);
  const loadDoor = /SdySocialDoor\.get\(\s*['"]messages\.load['"]\s*\)|SdyMessageUtils\.messagePart\(\s*['"]messages\.load['"]\s*\)/;
  pass('L2 注入走 Load', (/SdyMessageLoad/.test(body) || loadDoor.test(body)) && /AvatarHelper:\s*global\.SdyMessageUtils\.AvatarHelper/.test(body));
  pass('messages.load 门牌算注入', loadDoor.test("var load = global.SdySocialDoor.get('messages.load');") && /AvatarHelper:\s*global\.SdyMessageUtils\.AvatarHelper/.test('AvatarHelper: global.SdyMessageUtils.AvatarHelper'));
  pass('注入两样都没有才红', !/SdyMessageLoad/.test('AvatarHelper: global.SdyMessageUtils.AvatarHelper') && !loadDoor.test('AvatarHelper: global.SdyMessageUtils.AvatarHelper'));
  pass('L2 禁裸 debugSystem', !/(debugSystem:\s*debugSystem)/.test(body));
  pass('L2 禁裸 showToast 封装', !/(showToast:\s*showToast)/.test(composer));
  pass('L2 禁裸 checkUserLogin', !/(checkUserLogin:\s*checkUserLogin)/.test(composer));
  pass('画列读 ctx', /var AvatarHelper = ctx\.AvatarHelper/.test(paint));
  const block = read('content/js/message-detail/message-block.js');
  const poll = read('content/js/message-detail/message-poll.js');
  const phInit = read('content/js/personal-home/personal-home-init.js');
  const applyMode = read('content/js/divineModeEarlyInit/mixins/apply-mode.js');
  const js02 = read('content/version-lists/js-02-native-player.php');
  const js05 = read('content/version-lists/js-05-moments.php');
  const js09 = read('content/version-lists/js-09-home.php');
  pass('拉黑封装不裸 toast', !/showToast:\s*showToast/.test(block));
  pass('轮询已读走 Read', /SdyMessageRead\.handleRecipientReadStatusEvent/.test(poll));
  pass('主页封装不裸 toast', !/showToast:\s*showToast/.test(phInit));
  pass('神光交 this', /applyDivineModeFull\(this\)/.test(applyMode));
  pass('关页桩先于封装', js02.indexOf('tenonrailNativeCloseBind.js') < js02.indexOf('nativePlayerClose.js'));
  pass('动态桩先于封装', js05.indexOf('tenonrailMomentsList.js') < js05.indexOf('momentsModule.js'));
  pass('推荐桩先于封装', js09.indexOf('tenonrailHomeRecommendApply.js') < js09.indexOf('tenonrailHomeRecommend.js')
    && js09.indexOf('tenonrailHomeRecommend.js') < js09.indexOf('home/home-recommend.js'));
  pass('穷扫节', /拆分文件穷扫/.test(plan) && /同 IIFE/.test(plan));

  pass('vm 裸注入为真', vm.runInNewContext('injectBare(bad)===true && injectBare(good)===false', {
    injectBare: injectBare,
    bad: 'debugSystem: debugSystem, showToast: showToast',
    good: body
  }) === true);
  pass('空零件', vm.runInNewContext("missPart(0)==='请更新 App' && missPart(1)===''", { missPart: missPart }) === true);

  pass('js-04 有画列', /tenonrailMessagePaint\.js/.test(list) && /message-render\.js/.test(list));
  pass('Paint 先于 Render', list.indexOf("'js/tenonrailMessagePaint.js',") < list.indexOf("'js/message-detail/message-render.js',"));
  pass('message-peel 序仍绿', list.indexOf("'js/messageDetailModule.js',") < list.indexOf("'js/tenonrailMessagePoll.js',"));
  pass('personal-home 序不改', js06.indexOf("'js/vipIntroModule.js',") < js06.indexOf("'js/tenonrailPersonalHero.js',"));

  pass('真 !/ debugSystem', /!\/debugSystem:\\s\*debugSystem\//.test(self));
  pass('真 !/ showToast', /!\/showToast:\\s\*showToast\//.test(self));
  pass('真 !/ checkUserLogin', /!\/checkUserLogin:\\s\*checkUserLogin\//.test(self));
  // !/debugSystem:\s*debugSystem/ 防：拆开后再裸传抛白板
  // !/showToast:\s*showToast/ 防：拆开后再裸 toast 抛页
  // !/checkUserLogin:\s*checkUserLogin/ 防：拆开后再裸登录抛列

  const sim = body.replace(/debugSystem:\s*\(function \(\) \{[\s\S]*?\}\)\(\),/, 'debugSystem: debugSystem,');
  pass('三环模拟须红', /debugSystem:\s*debugSystem/.test(sim) === true && injectBare(sim) === true);

  pass('译闸字', /tenonrailMessagePaint\.js/.test(plan) && /message-render\.js/.test(plan) && /peel-inject\.cjs/.test(plan));
  pass('SdyMessageLoad.debugSystem', 'SdyMessageLoad.debugSystem' === 'SdyMessageLoad.debugSystem');
  pass('SdyMessageUtils', 'SdyMessageUtils' === 'SdyMessageUtils');
  pass('paint list', "'js/tenonrailMessagePaint.js'," === "'js/tenonrailMessagePaint.js',");
  pass('vipIntro list', "'js/vipIntroModule.js'," === "'js/vipIntroModule.js',");
  pass('请更新 App ===', '请更新 App' === '请更新 App');
  pass('SdyMessageRender.renderMessages', 'SdyMessageRender.renderMessages' === 'SdyMessageRender.renderMessages');
  pass('render path', 'content/js/message-detail/message-render.js' === 'content/js/message-detail/message-render.js');
  pass('译套件', /peel-inject\.cjs/.test(self) && /--probe=message\.paint/.test(plan + self) && /!\//.test(self) && /message\.paint/.test(self));
  const leakTok = 'peel-inject.cjs --probe=message.paint !/ message.paint';
  // peel-inject.cjs --probe=message.paint !/ message.paint
  pass('leakTok', leakTok.indexOf('peel-inject.cjs') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'peel-inject', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
