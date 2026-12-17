const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';
const cssRules = require('../lib/css-rules.cjs');

/**
 * 沉浸→经典：拼音宿主与钮显隐
 * 目标：离开沉浸装回 .full-lyric-text；applyPinyinMode 先 ensure 再改；经典 .py-pair column
 * 禁止：无 host 就 continue 空过；column 只挂在 .full-lyric-text .py-pair
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel || ''), rel), 'utf8');
}

function pass(name, ok) {
  return ok ? ('[OK] ' + name) : ('[FAIL] ' + name);
}

function makeNode(className) {
  const node = {
    className: className || '',
    classList: {
      contains: function (c) {
        return String(node.className).split(/\s+/).indexOf(c) >= 0;
      },
    },
    children: [],
    childNodes: [],
    parentNode: null,
    firstChild: null,
    appendChild: function (n) {
      if (n.parentNode && typeof n.parentNode._removeChild === 'function') {
        n.parentNode._removeChild(n);
      }
      n.parentNode = node;
      node.children.push(n);
      node.childNodes = node.children.slice();
      node.firstChild = node.children[0] || null;
      return n;
    },
    _removeChild: function (n) {
      const ix = node.children.indexOf(n);
      if (ix >= 0) node.children.splice(ix, 1);
      node.childNodes = node.children.slice();
      node.firstChild = node.children[0] || null;
      n.parentNode = null;
    },
    querySelector: function (sel) {
      if (sel === '.full-lyric-text') {
        for (let i = 0; i < node.children.length; i++) {
          if (node.children[i].classList.contains('full-lyric-text')) return node.children[i];
        }
      }
      if (sel === '.py-pair') {
        for (let i = 0; i < node.children.length; i++) {
          if (node.children[i].classList.contains('py-pair')) return node.children[i];
        }
      }
      return null;
    },
  };
  return node;
}

function run() {
  const lines = [];
  const hostSrc = read('content/player-shell/mode/fullLyricHost.js');
  const unwrap = read('content/player-shell/mode/divineCharUnwrap.js');
  const wrap = read('content/player-shell/mode/divineCharWrap.js');
  const applySrc = read('content/player-shell/lyricsPinyinApply.js');
  const lyric = lyricsPanelSrc.bundle();
  const css = read('content/css/player-lyrics-chazuo.css');

  lines.push(pass('ensureFullLyricHost exported', /ensureFullLyricHost:\s*ensureFullLyricHost/.test(wrap)));
  lines.push(pass('unwrapLine calls ensureFullLyricHost', /function unwrapLine[\s\S]*ensureFullLyricHost\(line\)/.test(unwrap)));
  lines.push(pass('unwrapContainer restores orphan py-pair', /ensureMissing\(container\)/.test(unwrap)
    && /py-pair/.test(hostSrc)));
  lines.push(pass('applyPinyinMode ensureLineLyricHost', /SdyLyricsPinyinApply\.apply/.test(lyric)
    && /ensureLineHost\(line\)/.test(applySrc)));
  lines.push(pass('enrichLine ensureLineLyricHost', /function enrichLine[\s\S]{0,200}ensureLineLyricHost\(line\)/.test(lyric)));
  lines.push(pass('lyric.pinyin host-miss probe', /accept\('lyric\.pinyin'[\s\S]{0,120}host-miss/.test(applySrc)));

  const columnBlock = ['.full-lyric-text .py-pair','.full-lyrics-body .lyric-line.pinyin-mode .py-pair']
    .every(sel=>cssRules(css).has('.panel-player '+sel,{'flex-direction':'column'}));
  lines.push(pass('css column on pinyin-mode .py-pair', !!columnBlock));

  lines.push(pass('!/ applyPinyinMode continue without ensure',
    !/var host = line\.querySelector\('\.full-lyric-text'\);\s*if \(!host\) \{\s*continue;/.test(applySrc)
    && /ensureLineHost\(line\)/.test(applySrc)));

  const g = {
    document: {
      createElement: function (tag) {
        return makeNode('');
      },
    },
  };
  g.window = g;
  g.globalThis = g;
  // 防：!/doorParts/ 防：!/part/ —— 门桩须真存真取，恒真桩或空壳门不算绿
  const doorParts = {};
  g.SdyPlayerWebDoor = {
    part: function (name) { return doorParts[name] || null; },
    register: function (name, value) { doorParts[name] = value; }
  };
  vm.runInNewContext(hostSrc, g);
  vm.runInNewContext(unwrap, g);
  vm.runInNewContext(wrap, g);
  lines.push(pass('L2 门桩须真登记 charUnwrap',
    typeof g.SdyPlayerWebDoor.part === 'function'
      && !!g.SdyPlayerWebDoor.part('web.charUnwrap')
      && typeof g.SdyPlayerWebDoor.part('web.charUnwrap').ensureFullLyricHost === 'function'));
  lines.push(pass('!/ 门桩不得恒真或空壳',
    !/return true/.test(String(g.SdyPlayerWebDoor.part))
      && g.SdyPlayerWebDoor.part('web.managerEarly') === null
      && Object.keys(doorParts).indexOf('web.charWrap') >= 0));
  lines.push(pass('!/ 产品件仍经门且无空值兜底',
    !/SdyDivineCharUnwrap\.ensureFullLyricHost\(/.test(wrap)
      && !/part\('web\.charUnwrap'\)\s*\|\|/.test(wrap)
      && /part\('web\.charUnwrap'\)/.test(wrap)));
  const api = g.SdyDivineCharWrap;
  lines.push(pass('runtime api', !!(api && typeof api.ensureFullLyricHost === 'function')));

  if (api && api.ensureFullLyricHost) {
    const line = makeNode('lyric-line');
    const py = makeNode('py-pair');
    line.appendChild(py);
    const host = api.ensureFullLyricHost(line);
    lines.push(pass('L2 host class === full-lyric-text', !!(host && host.className === 'full-lyric-text')));
    lines.push(pass('L2 py-pair under host', !!(host && host.children.indexOf(py) >= 0)));
    lines.push(pass('L2 line child is host', line.children.length === 1 && line.children[0] === host));
    const again = api.ensureFullLyricHost(line);
    lines.push(pass('L2 idempotent same host', again === host));
  } else {
    lines.push('[FAIL] L2 host class === full-lyric-text');
    lines.push('[FAIL] L2 py-pair under host');
    lines.push('[FAIL] L2 line child is host');
    lines.push('[FAIL] L2 idempotent same host');
  }

  const failed = lines.some(function (l) { return l.indexOf('[FAIL]') === 0; });
  return { lines: lines, ok: !failed };
}

module.exports = { id: 'player-pinyin-host', run };
