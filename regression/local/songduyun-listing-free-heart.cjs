#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 付费常驻与本轮锚面锁（合并件）。
 *
 * 来历：11-18 写稿机 --fill 焊成「预修改负锁」；刀 A（listingJsFilesForExport 恒返回 $js）已落，
 * 2026-11-19 把这把锁翻正锁。同批还有三个重复变体
 * （tenonrail-listing-free-086e70-heart／tenonrail-pay-channel-heart／tenonrail-pay-channel-086e70-heart），
 * 覆盖的是同一组锚，已删——套件不许同一组锚留多把（孤儿/重复都算红）。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

function pass(name, ok, lines) {
  if (!ok) throw new Error(name);
  lines.push('[OK] ' + name);
  console.log('[OK] ' + name);
}

/** 花括号配对取函数体；取不到给空串。 */
function fnBody(text, name) {
  const i = text.indexOf('function ' + name);
  if (i < 0) return '';
  const s = text.indexOf('{', i);
  if (s < 0) return '';
  let d = 0;
  for (let k = s; k < text.length; k++) {
    if (text[k] === '{') d += 1;
    else if (text[k] === '}') {
      d -= 1;
      if (!d) return text.slice(s, k + 1);
    }
  }
  return '';
}

function run() {
  const lines = [];
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_listing_free.php'), 'includes/tenonrail_listing_free.php'), 'utf8');

  /* 正锁（拍板 1）：函数体严格只剩 return $js; —— 多一行按渠道过滤就红 */
  pass('付费部件常驻：listingJsFilesForExport 严格 return $js',
    /^\{\s*return \$js;\s*\}$/.test(fnBody(s0, 'listingJsFilesForExport').replace(/\n/g, ' ').replace(/\s+/g, ' ')), lines);
  pass('动作 listingJsFilesForExport 仍在', s0.indexOf('listingJsFilesForExport') >= 0, lines);
  /* 防：!/把 listingJsFilesForExport 改回按渠道摘 PAY 脚本/ */
  pass('防：!/改回过滤 PAY 脚本/',
    !/array_filter|preg_grep|in_array\(\s*\$js/.test(fnBody(s0, 'listingJsFilesForExport')), lines);

  /* 锚面在（这些是「接口/探针/注入行还在」，不是负锁） */
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'includes/sdy_accept_probes.json'), 'includes/sdy_accept_probes.json'), 'utf8');
  pass('download/index.html 探针仍在', s1.indexOf('"file": "download/index.html"') >= 0, lines);

  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_pay_channel.php'), 'includes/tenonrail_pay_channel.php'), 'utf8');
  pass('pay_channel 判据仍在',
    s2.indexOf('function tenonrail_pay_channel_config_ready(array $lantuConfig): bool') >= 0, lines);

  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/index.php'), 'content/index.php'), 'utf8');
  pass('content/index.php 免费/付费注入仍在', s3.indexOf('$tenonrailListingFree = listingFree();') >= 0, lines);

  /* 两道 L2 反锁：这两处一旦被改，等于绕过拍板 7（接口没就绪也走付费） */
  /* 2026-11-19 刀 B（拍板 7）翻面：这条原来是负锁「listingFree 还不许接 config_ready」，
     而刀 B 正是来接它的。留着负锁＝挡住正确的改动，改成断言「已接、且接在接口就绪上」。
     这正是待补清单第 6 条（L8 负锁翻面靠人记）的现实案例。 */
  pass('listingFree 已接 config_ready（负锁翻正：拍板 7 要求接口没就绪就继续免费）',
    /function listingFree\(\): bool[\s\S]{0,600}tenonrail_pay_channel_config_ready\(/.test(s0), lines);
  pass('防：!/listingFree 恒 true/',
    !/function listingFree\(\): bool\s*\{\s*return true;/.test(s0), lines);

  return { ok: true, lines: lines };
}

module.exports = { name: 'tenonrail-listing-free-heart', run: run };
if (require.main === module) run();
