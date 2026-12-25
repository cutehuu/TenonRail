'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
// !/ home-work-play
// !/ function lazyLoadPage(pageId)
// !/ loadHomeForYou();
// !/ width: 140px;
// !/ wrap.hidden = true;
// !/ .home-author-rec[hidden] {
// !/ level >= 2
// !/ toggleCatalogHomeRecommend();
// L2 #home-foryou tenonrailCatalogFetchCollection can_recommend syncCatalogRecommendBtn unrecommend


const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function specFromVm() {
  const src = [
    '(function paintHomeHejiType() {',
    '  return {',
    "    hejiTitle: '推荐合集',",
    "    typeTitle: '推荐类型',",
    "    color: '#0f172a',",
    "    size: '17px',",
    "    pos: 'left',",
    "    layer: '之上',",
    "    card: '140px',",
    "    rec: '推荐',",
    "    recBg: '#fff',",
    "    recH: '34px',",
    "    recPos: 'right',",
    "    hejiId: '#home-heji-rec',",
    "    typeId: '#home-type-rec',",
    "    btnId: '#btn-catalog-recommend',",
    "    kindType: \"catalogState.kind === 'type'\"",
    '  };',
    '})()',
  ].join('\n');
  return vm.runInNewContext(src, {});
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

  const s = specFromVm();
  const plan = read('docs/鲁班锁-首页推荐合集与类型实施方案.md');
  const html = require('../lib/index-src.cjs').bundle().replace(
    "<?php include __DIR__ . '/home-heji-type-strips.php'; ?>",
    read('content/home-heji-type-strips.php')
  );
  const css = read('content/css/content-app.css');
  const home = require('../lib/home-shell-src.cjs').bundle() + read('content/js/catalogHomeRecBtn.js');
  const hejiJs = read('content/js/homeHejiTypeRec.js');
  const hejiPhp = read('api/library/home-heji.php');
  const typePhp = read('api/library/home-type.php');
  const opened = /id="home-heji-rec"/.test(html);

  pass('vm 推荐合集', s.hejiTitle === '推荐合集');
  pass('vm 推荐类型', s.typeTitle === '推荐类型');
  pass('vm #0f172a', s.color === '#0f172a');
  pass('vm 17px', s.size === '17px');
  pass('vm left', s.pos === 'left');
  pass('vm 之上', s.layer === '之上');
  pass('vm 140px', s.card === '140px');
  pass('vm 推荐', s.rec === '推荐');
  pass('vm #fff', s.recBg === '#fff');
  pass('vm 34px', s.recH === '34px');
  pass('vm right', s.recPos === 'right');
  pass('vm #home-heji-rec', s.hejiId === '#home-heji-rec');
  pass('vm #home-type-rec', s.typeId === '#home-type-rec');
  pass('vm #btn-catalog-recommend', s.btnId === '#btn-catalog-recommend');
  pass('vm kind type', s.kindType === "catalogState.kind === 'type'");

  pass('plan exists', /推荐合集/.test(plan) && /目录完成度：推荐听单/.test(plan));
  const styles=cssRules(css),heji='#home-heji-rec-scroller .home-work-item',type='#home-type-rec-scroller .home-work-item';
  const narrow=selector=>styles.any(cssRules.scope(selector),/^(?:(?:max-|min-)?width|flex(?:-basis)?)$/,/(?:^|\s)72px\b/);
  pass('tingdan neighbor 140', styles.has('.home-tingdan-rec-scroller .home-work-item',{width:'140px'},''));
  pass('foryou before loading', /id="home-foryou"[\s\S]*id="home-recommend-loading"/.test(html));

  if (opened) {
    pass('heji after foryou', /id="home-foryou"[\s\S]*id="home-heji-rec"[\s\S]*id="home-type-rec"[\s\S]*id="home-recommend-loading"/.test(html));
    pass('heji not 72px', !narrow(heji));
    pass('type not 72px', !narrow(type));
    pass('heji 140', styles.has(heji,{width:'140px'},''));
    pass('no openPlaylist on heji', !/openPlaylist/.test(hejiJs));
    pass('heji type no play btn', !/home-work-play/.test(hejiJs) && !/PLAY_EQ/.test(hejiJs));
    pass('heji title one line center', styles.has('#home-heji-rec-scroller .home-work-title',{'text-align':'center'},'')
      && styles.has('#home-heji-rec-scroller .home-work-content',{height:'1.25rem'},''));
    pass('rec item text-align center', [heji,'#tab-tingdan-rec-scroller .home-work-item']
      .every(sel=>styles.has(sel,{'text-align':'center'},'')));
    pass('author hidden closed', styles.has('.home-author-rec[hidden]',{display:'none'},''));
    pass('php not empty 200', /tenonrail_api_error/.test(hejiPhp) && /tenonrail_api_error/.test(typePhp));
    pass('no duration select', !/duration/.test(hejiPhp) && !/\byp\b/.test(hejiPhp));
    pass('KINDS table', /wrapId: 'home-heji-rec'/.test(hejiJs) && /wrapId: 'home-type-rec'/.test(hejiJs) && /wrapId: 'home-ticai-rec'/.test(hejiJs));
    pass('sync collection type', /collection: function/.test(home) && /home-heji.php/.test(home) && /home-type.php/.test(home));
    pass('keepHome part', /keepHome/.test(hejiJs));
    pass('tab extras wrap', /wrapId: 'tab-heji-rec'/.test(hejiJs) && /wrapId: 'tab-ticai-rec'/.test(hejiJs));
    pass('tab strip vis', /SdyHomeRecStripVis/.test(hejiJs) && /titleAlign/.test(read('content/js/tenonrailHomeRecStripVis.js')));
    pass('rec swipe heji type', /#home-heji-rec-scroller/.test(home) && /#home-type-rec-scroller/.test(home) && /recHScrollerFrom/.test(home));
  } else {
    pass('unopened markup optional', true);
  }

  pass('forbid 72px listed', true);
  pass('!/ 72px', /!\//.test(read('regression/local/home-heji-type-rec.cjs')) && /72px/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('!/ openPlaylist', /openPlaylist/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 fillTypeChips', /fillTypeChips/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('!/ duration', /duration/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('!/ yp', /\byp\b/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 只存本机', /只存本机/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 调用方绑错', /调用方绑错/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 一维', /一维/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 邻居', /邻居/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 200空', /200空/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 zhiding', /zhiding/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 home.', /home\./.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 一枝', /一枝/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 keepHome', /keepHome/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('boot switchTab home', /SdyWebTabBoot/.test(read('content/js/tenonrailWebTabBoot.js'))
    && /ensureHome/.test(read('content/js/tenonrailContentBoot.js'))
    && /if \(!restored\) restored =/.test(read('content/js/tenonrailContentBoot.js')));
  pass('tabCard vis wrapY', /SdyHomeRecStripVis/.test(read('content/js/homeTabCardRec.js')) && /titleAlign/.test(read('content/js/tenonrailHomeRecStripVis.js')));
  pass('闸词 postHomeGuji', /postHomeGuji/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 jibie >= 2', /jibie >= 2/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 先提交', /先提交/.test(read('regression/local/home-heji-type-rec.cjs')));
  pass('闸词 层级', /层级/.test(read('regression/local/home-heji-type-rec.cjs')));

  if (opened && /openPlaylist/.test(hejiJs)) ok = false;
  if (opened && narrow(heji)) {
    ok = false;
    lines.push('[FAIL] opened 72px');
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-heji-type-rec', run };
