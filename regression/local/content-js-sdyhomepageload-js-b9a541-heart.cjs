#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 首页首屏揭示与古籍封面字形 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const root = repoRoot();
function source(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
}

function readProductSources() {
  return {
    lane: source('content/js/tenonrailHomeLaneHold.js'),
    loader: source('content/js/tenonrailHomePageLoad.js'),
    css: source('content/css/content-app.css'),
    panel: source('content/partials/panel-home.php'),
    fonts: source('content/js/tenonrailFonts.js'),
    guji: source('content/js/home/home-guji.js'),
  };
}

function node(attrs = []) {
  const set = new Set(attrs);
  return {
    has: name => set.has(name),
    setAttribute: name => set.add(name),
    removeAttribute: name => set.delete(name),
  };
}

async function groupFixture(src, timedOut) {
  const page = node(['aria-busy', 'data-tenonrail-home-initial']);
  const slot = node();
  const fastSlot = node();
  const nodes = new Map([['home-ptr-shift',page], ['home-tingdan-rec',slot], ['home-foryou',fastSlot]]);
  const frames = [];
  const callbacks = new Map();
  const started = [];
  let seq = 0;
  let finishSlow;
  const slow = new Promise(resolve => { finishSlow = resolve; });
  const g = {
    setTimeout(fn, ms){ callbacks.set(++seq, {fn, ms}); return seq; },
    clearTimeout(id){ callbacks.delete(id); },
    requestAnimationFrame(fn){ frames.push(fn); },
    document:{ getElementById:id=>nodes.get(id) || null },
  };
  vm.runInNewContext(src.lane, g, { filename:'tenonrailHomeLaneHold.js' });
  vm.runInNewContext(src.loader, g, { filename:'tenonrailHomePageLoad.js' });
  const fast = name => () => { started.push(name); return Promise.resolve(); };
  const drain = async () => { for (let i=0; i<12; i++) await Promise.resolve(); };
  g.SdyHomePageLoad.loadRecommendPage({
    loadRecommend:fast('grid'), loadForYou:fast('foryou'),
    strips:[()=>{started.push('tingdan');return slow;},fast('guji'),fast('author'),fast('other')],
  });
  await drain();
  const pending = page.has('data-tenonrail-home-initial') && frames.length===0
    && started.join(',')==='grid,foryou,tingdan,guji,author,other';
  if (timedOut) {
    const deadline = [...callbacks.values()].find(item=>item.ms===2500);
    if (deadline) deadline.fn();
  } else finishSlow();
  await drain();
  const entry = frames.shift();
  if (entry) entry();
  const settled = !page.has('data-tenonrail-home-initial') && !page.has('aria-busy')
    && slot.has('data-tenonrail-home-reserved')===timedOut && !fastSlot.has('data-tenonrail-home-reserved');
  finishSlow();
  await drain();
  return { pending, settled, once:frames.length===0 };
}

async function run() {
  const lines=[];
  const pass=(name,ok)=>lines.push((ok ? '[OK] ' : '[FAIL] ')+name);
  const src=readProductSources();
  const fast=await groupFixture(src,false);
  const slow=await groupFixture(src,true);
  pass('六组请求并发准备，任一组未就绪时已备好的首屏仍不揭示',fast.pending && slow.pending);
  pass('全组就绪同一帧揭示，没有多余占位或第二次揭示',fast.settled && fast.once);
  pass('过首屏预算只为未齐的组留位，晚到后无第二次揭示',slow.settled && slow.once);
  pass('初始标记由主页面产生，慢位的占据尺寸与隐藏状态无关',
    src.panel.includes("slot.setAttribute('data-tenonrail-home-initial', '')")
    && /data-tenonrail-home-reserved\]\s*\{[^}]*block-size/s.test(src.css)
    && /data-tenonrail-home-reserved\]\[hidden\]\s*\{[^}]*visibility: hidden/s.test(src.css));
  pass('古籍等待真实加载后的字体，失败将同卡字体固定为回退字形',
    src.fonts.includes("face.status === 'loaded'") && src.fonts.includes('waitForFaceStyle()')
    && src.guji.includes('return gujiFaceReady(text).then(')
    && src.guji.includes("wrap.classList.toggle('tenonrail-guji-font-fallback', !faceReady)"));
  return {ok:lines.every(line=>line.startsWith('[OK]')),lines};
}

module.exports={name:'local/content-js-sdyhomepageload-js-b9a541-heart',run};
if (require.main===module) {
  run().then(result=>{console.log(result.lines.join('\n'));process.exitCode=result.ok?0:1;},
    error=>{console.error(error.message);process.exitCode=1;});
}