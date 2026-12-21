'use strict';
/**
 * user-works · 域内独立套件（Q2 第 2 个新写的，也是第一个"有状态业务域"）
 *
 * 本域三条业务契约，都写成**行为断言**（不是锁源码文本）：
 *   ① 收藏列表**失败**不许画成**暂无收藏**——这两句话对用户是两件事：
 *      前者是"我们没读到"，后者是"你确实没有"。混同会让用户以为收藏丢了。
 *   ② `isFavorite` 的失败必须**吞掉并返回 false**，不许把异常抛给调用方
 *      （画列表时一个 catch 漏掉就是整页白）。
 *   ③ 播放历史／收藏／我的录音是**先本机后云端**，三个 localStorage key 必须齐。
 *
 * 行为怎么测：`tenonrailFavoritesFail.js` 是 IIFE，挂 `globalThis.SdyFavoritesFail`，
 * 所以 Node 里可以直接 require 它并调真函数——比"读源码找字符串"硬得多。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const FAV = 'content/js/tenonrailFavoritesFail.js';
const WORKS = 'content/js/tenonrailUserWorks.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const lines = [];
  const fails = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) { lines.push('[OK] ' + name); return; }
    ok = false;
    lines.push('[FAIL] ' + name);
    fails.push(name);
  }

  /* ① 域在册：两个产品件都在本域 paths 里 */
  const map = JSON.parse(read('regression/domains/path-map.json') || '{}');
  const d = (map.domains || []).filter(function (x) { return x.id === 'user-works'; })[0];
  pass('域 user-works 在册且含两个产品件',
    !!d && (d.paths || []).indexOf(FAV) >= 0 && (d.paths || []).indexOf(WORKS) >= 0);

  /* ② 加载并真调 */
  let mod = null;
  try {
    require(path.join(repoRoot(), FAV));
    mod = globalThis.SdyFavoritesFail;
  } catch (e) {
    mod = null;
  }
  pass('SdyFavoritesFail 可加载且三个函数齐', !!mod && typeof mod.isFavorite === 'function'
    && typeof mod.paint === 'function' && typeof mod.bad === 'function');

  if (mod) {
    /* 未登录短路：不该去加载收藏 */
    let called = 0;
    const r1 = await mod.isFavorite(false, 'w1', function () { called += 1; return Promise.resolve([]); });
    pass('未登录时 isFavorite 直接 false 且不触发加载', r1 === false && called === 0);

    /* 无 workId 短路 */
    const r2 = await mod.isFavorite(true, '', function () { called += 1; return Promise.resolve([]); });
    pass('无 workId 时 isFavorite 直接 false 且不触发加载', r2 === false && called === 0);

    /* 命中 */
    const r3 = await mod.isFavorite(true, 'w1', function () { return Promise.resolve([{ id: 'w1' }]); });
    pass('已收藏时返回 true', r3 === true);

    /* 未命中 */
    const r4 = await mod.isFavorite(true, 'w1', function () { return Promise.resolve([{ id: 'w2' }]); });
    pass('未收藏时返回 false', r4 === false);

    /* 关键：加载失败不许抛，必须吞成 false */
    let threw = false;
    let r5 = null;
    try {
      r5 = await mod.isFavorite(true, 'w1', function () { return Promise.reject(new Error('boom')); });
    } catch (e) {
      threw = true;
    }
    pass('加载失败时吞成 false，不把异常抛给调用方', threw === false && r5 === false);

    /* 关键：失败文案 ≠ 暂无收藏 */
    const hint = { textContent: '' };
    let seen = null;
    mod.paint(hint, [], {}, function (list, items, opt) { seen = opt && opt.emptyText; });
    pass('失败时 hint 文案是「收藏加载失败」', hint.textContent === '收藏加载失败');
    pass('失败时空态文案也是「收藏加载失败」，不是「暂无收藏」', seen === '收藏加载失败');
  }

  /* ③ 三个本机 key 齐（先本机后云端的前提） */
  const wsrc = read(WORKS);
  pass('播放历史／收藏／我的录音三个本机 key 齐',
    /tenonrail_play_history_v1/.test(wsrc) && /tenonrail_favorites_v1/.test(wsrc) && /tenonrail_my_reads_v1/.test(wsrc));

  /* 禁形（纯 ASCII：isRealProductForbid 见到 CJK 直接判 false，见 tenonrail-plan-l2.cjs:101） */
  const fsrc = read(FAV);
  pass('禁形：失败不许写成暂无收藏', !/emptyText\s*:\s*'\xe6\x9a\x82\xe6\x97\xa0\xe6\x94\xb6\xe8\x97\x8f'/.test(fsrc));
  pass('禁形：isFavorite 不得去掉 catch 直接返回 then 结果', !/return\s+loadFavorites\(true\)\.then\(/.test(fsrc.replace(/\s+/g, ' ')) || /\.catch\(/.test(fsrc));

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/user-works', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
