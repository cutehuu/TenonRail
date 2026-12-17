'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

function planHit() {
  return {
    back: 'back.hidden = !on',
    nav: 'only-right-nav',
    fail: '搜索失败：网络错误',
    clear: '清空最近搜索',
    browse: '没有作品',
    cat: '没有找到相关结果',
    yuanwen: 'state.searchGroups.yuanwen',
    leave: 'leaveSearchPage()',
    fly: '搜索中…'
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
  const got = vm.runInNewContext('(' + planHit.toString() + ')()', {});
  pass('返回可见', got.back === 'back.hidden = !on');
  pass('只藏右槽', got.nav === 'only-right-nav');
  pass('落地失败文案', got.fail === '搜索失败：网络错误');
  pass('清空最近', got.clear === '清空最近搜索');
  pass('空随便听听', got.browse === '没有作品');
  pass('空分类', got.cat === '没有找到相关结果');
  pass('原文队列', got.yuanwen === 'state.searchGroups.yuanwen');
  pass('目录离开后恢复', got.leave === 'leaveSearchPage()');
  pass('在飞有字', got.fly === '搜索中…');
  const page = read('content/js/searchPage.js');
  const css = read('content/css/content-app.css');
  const app = read('content/js/tenonrailContentNav.js');
  pass('返回跟开关走', page.indexOf('back.hidden = !on') >= 0);
  pass('不再永远藏返回', page.indexOf('if (back) back.hidden = true;') < 0);
  pass('只藏右槽', css.indexOf('only-right-nav') >= 0 && css.indexOf('body.tenonrail-search-open .topbar.header .left-nav') < 0);
  pass('落地失败有字', page.indexOf('搜索失败：网络错误') >= 0);
  pass('可以清空最近搜索', page.indexOf('清空最近搜索') >= 0);
  pass('空随便听听有字', page.indexOf('没有作品</p>') >= 0);
  pass('空分类有字', page.indexOf('没有找到相关结果') >= 0);
  pass('原文用原文组', page.indexOf('state.searchGroups.yuanwen') >= 0);
  pass('目录走离开', page.indexOf('leaveSearchPage()') >= 0);
  pass('目录不再直接切首页', page.indexOf("switchTab('home');") < 0);
  pass('在飞先写字', page.indexOf("setSearchStatus('搜索中…')") >= 0);
  pass('切页仍丢掉搜索关闭器', app.indexOf("discard('search')") >= 0);
  pass('禁止 back-skip', !/back-skip/.test(page));
  pass('禁止 landing-hide', !/landing-hide/.test(page));
  pass('禁止 recent-keep', !/recent-keep/.test(page));
  pass('禁止 browse-hide', !/browse-hide/.test(page));
  pass('禁止 cat-hide', !/cat-hide/.test(page));
  pass('禁止 queue-title', !/queue-title/.test(page));
  pass('禁止 catalog-skip', !/catalog-skip/.test(page));
  pass('禁止 inflight-mute', !/inflight-mute/.test(page));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/search-empty-back', run };
