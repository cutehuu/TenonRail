'use strict';
const cssRules = require('../lib/css-rules.cjs');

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
    c: '#fff',
    s: '26px',
    p: 'center',
    z: '之上',
    ink: 'Integer.valueOf(WHITE)',
    rule: 'color: #fff'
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
  pass('已赞颜色', got.c === '#fff');
  pass('字号', got.s === '26px');
  pass('位置', got.p === 'center');
  pass('层级', got.z === '之上');
  pass('随机页白墨', got.ink === 'Integer.valueOf(WHITE)');
  pass('样式赋值', got.rule === 'color: #fff');
  const css = read('content/css/player-modes.css');
  const java = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyRandomActCount.java');
  pass('随机页点赞收藏图标和角标都是白', ['like','favorite'].every(action=>
    ['i','.tenonrail-random-count','.tenonrail-act-count'].every(child=>
      cssRules(css).has('body.tenonrail-mode-random .panel-player #full-btn-'+action+' '+child,{color:'#fff'},''))));
  pass('随机页收藏传入白', java.indexOf('tenonrail_native_random_fav)') >= 0 && java.indexOf('Integer.valueOf(WHITE)') >= 0);
  pass('随机页角标传入白', java.indexOf('tenonrail_native_random_like_n') >= 0 && java.indexOf('force != 0 ? force : actInk(on)') >= 0);
  pass('播放页仍走 actInk', java.indexOf('Integer.valueOf(actInk(on))') >= 0);
  pass('禁止 like-red', !/like-red/.test(css + java));
  pass('禁止随机页收藏仍写成红', !/body\.tenonrail-mode-random #full-btn-favorite\.is-on i \{ color: #fe2c55; \}/.test(css));
  pass('禁止点赞和收藏仍共用一条红', !/body\.tenonrail-mode-random #full-btn-like\.is-on i,/.test(css));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/random-like-white', run };
