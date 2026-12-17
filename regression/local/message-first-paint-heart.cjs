#!/usr/bin/env node
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * message-first-paint-heart.cjs — 消息首屏先读本地（2026-11-20）
 *
 * 主人原话（2026-11-19 20:13）：
 *   「消息列表，消息详情，包括对方的名字和头像。都缓存到本地。」
 *   「我点开APP，第一下就去点消息的时候，居然会显示加载中，然后才出现消息列表，
 *     不是从本地读取的吗？为什么还需要加载？」
 *
 * 现网真相：缓存管理器 2026-11-15 就做了（mergeConversationList 存整行含 username/avatar，
 * 头像另存 base64；saveMessagesToCache 存气泡）。缺的不是「存」，是「读」：
 *   · initMessageListPage 只认内存 listSnap，冷启动必空 ⇒ 必然先画「正在加载消息...」
 *   · 列表行头像走 AvatarHelper 网络，只有详情气泡读 getCachedAvatar
 *
 * 本锁（2026-11-20 落刀后翻正锁）：进页面必须先取盘；列表头像必须优先取 base64。
 *
 * 2026-11-19 二次修（形态）：落刀时这份写成「模块顶层直接跑断言 + process.exit」，
 * 而 run.cjs 是 require 它进 MODES.local —— 一 require 整个进程就退出，TENONRAIL_LIST 永远
 * 打不出来，clean-smoke 的 9 个 chunk 全 LIST-FAIL、521 把全判红（pass=0）。
 * 改成标准模块形态：导出 { name, run }，run 返回 { ok, lines }，只有直接执行才打印。
 * 判据一条未改（六条原文照搬），只改形态。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

function read(rel) { return fs.readFileSync(path.join(baseFor(ROOT, rel || ''), rel), 'utf8'); }

function run() {
  const results = [];
  function pass(name, ok) { results.push({ name: name, ok: !!ok }); }

  const js = read('content/js/messageListModule.js');
  const absorb = read('content/js/message-list-absorb.js');

  /* 正锁 1：读盘逻辑剪进 absorb，并且主文件真的转调（不是只写了个死函数） */
  pass('正锁：absorb 有 readCachedList(uid) 且挂上导出',
    /function readCachedList\(uid\)/.test(absorb)
    && /SdyMessageListAbsorb = \{[^}]*readCachedList: readCachedList/.test(absorb));
  pass('正锁：主文件转调 readCachedList（两处进页面路径都接上）',
    (js.match(/SdyMessageListAbsorb\.readCachedList\(/g) || []).length >= 2);

  /* 正锁 2：列表行头像优先取 base64 */
  pass('正锁：列表头像 getCachedAvatar(msg.avatar) 在 user-avatar 里',
    /user-avatar[\s\S]{0,700}getCachedAvatar\(msg\.avatar\)/.test(js));

  /* 反锁：不许把 paintListLoading 变回无条件首屏调用 */
  pass('防：!/initMessageListPage 无条件 paintListLoading/',
    !/function initMessageListPage\(\)\s*\{\s*[\s\S]{0,200}?paintListLoading\(\);/.test(js));

  /* 反锁：缓存链路不许被拔 */
  pass('防：!/删了 MessageCacheManager 引用/（缓存链路不许被拔）',
    js.indexOf('window.MessageCacheManager') >= 0 || absorb.indexOf('MessageCacheManager') >= 0);

  /* 反锁：读盘不许写成无实参（否则永远 miss，等于没改，§4.2-352） */
  pass('防：!/readCachedList 被无实参调用/',
    !/readCachedList\(\s*\)/.test(js) && !/readCachedList\(\s*\)/.test(absorb));

  const ok = results.every(function (r) { return r.ok; });
  const lines = results.map(function (r) { return (r.ok ? '[OK] ' : '[FAIL] ') + r.name; });
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/message-first-paint-heart', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (x) { console.log(x); });
  console.log('[message-first-paint] ' + r.lines.filter(function (x) { return x.indexOf('[OK] ') === 0; }).length + '/' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
