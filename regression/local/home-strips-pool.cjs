'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 首页横条并发池 · 预写闸（docs/鲁班锁-首页听单横条冷启不加载修复实施方案.md 刀 B）
 *
 * 为什么要有这把锁：现网 `content/js/tenonrailHomePageLoad.js` 的 kick() 用 `var fn = list[i++]`，
 * `var` 绑在 kick 的函数作用域上，不随 while 每轮新建；真正的调用被推迟进
 * `.then(function () { return fn(); })`。cap=2 时 while 先连排两个微任务再退出，
 * 微任务执行时 `fn` 已是最后一个赋值 ⇒ list[0] 一次都不执行、list[1] 执行两次。
 * `content/js/home/home-dirs.js` 的 `strips[0]` 恰是 `loadHomeTingdanRec`（首页听单横条唯一冷启调用者）
 * ⇒ 听单横条长期静默不加载；`loadHomeGujiRec` 被重复调用两次。
 * 旧锁 `regression/local/page-live-direct.cjs:162` 只做文本核对（`/poolLimit/`、`/flying < cap/`），
 * bug 全程存在它照样绿 ⇒ 本闸改成 vm 真跑池子，逐格点名。
 *
 * 目标字面量（活路表标改的 token，闸核 body.indexOf(c.act)）：
 *   content/js/tenonrailHomePageLoad.js   poolLimit
 *   content/js/tenonrailHomePageLoad.js   flying < cap
 *   content/js/tenonrailHomePageLoad.js   var fn = list[i++]
 *   content/js/tenonrailHomePageLoad.js   let fn = list[i++]
 *   content/js/home/home-dirs.js    loadHomeTingdanRec
 *   content/js/home/home-dirs.js    strips
 *
 * 覆盖：
 * A 刀 A 目标：4 个任务 × cap=2 必须各执行恰好一次，且执行序列首格是 list[0]（听单位）；
 *   当轮任务由块级绑定 `let fn = list[i++]` 提供（IIFE 逐次捕获是等价退路，本刀不选）。
 * B 刀 A 目标：并发上限仍守 `flying < cap`（修完不许顺手放开成无限并发）。
 * C 刀 A 目标：某格 reject 时其余格仍各执行一次，且池子仍能 resolve（不许因修复把失败枝带走）。
 * D 契约：`content/js/home/home-dirs.js` 的 `strips` 首格仍是 `loadHomeTingdanRec`（换序即报警，
 *   因为本 bug 的症状只在首格位置暴露，换序会把下一个受害者藏起来）。
 * E 契约：文本口径不被顺手改掉——`poolLimit` 与 `flying < cap` 两串字面须仍在
 *   （旧锁 page-live-direct.cjs:162 与 ship-spec-lock.cjs:628 认这两串）。
 *
 * 防：!/var fn = list\[i\+\+\];/（本 bug 本体：函数作用域 var 被多个延迟闭包共享）；
 *   防：!/while \(flying < n && i < n\)/（把并发上限抬成 n ＝ 变相全并发，破 §4.2-581 与旧锁口径）；
 *   防：!/把 fn 改成最后一次赋值的共享变量/、!/只把 strips 顺序挪开绕过池子 bug/、
 *   防：!/锁只数 flying < cap 字样不看调用序列/、!/替身同步放行微任务/、!/把整个文件的 var 批量改成 let/
 *   （后五条是同刀口径的白话反锁：前两条由 A/D 组真断言兜，`替身同步放行微任务` 与
 *   `锁只数 flying < cap 字样不看调用序列` 是本闸自身的写法红线，`把整个文件的 var 批量改成 let` 是改动面红线。）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/** 取 function name(...) { ... } 的完整源码（含函数头），大括号配平。 */
function grabFn(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) return '';
  const open = src.indexOf('{', at);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  return '';
}

/**
 * 延迟微任务 Promise 替身：`.then` 回调一律入队，等池子把 while 跑完后由 drain 统一放行——
 * 只有「settle 在 while 之后」才能复现 `var fn` 的捕获错位；同步放行会把 bug 藏掉（本闸曾踩）。
 */
function makeDeferredPromise() {
  const micro = [];
  function SP(exec) {
    const self = this;
    self.state = 'pending';
    self.val = undefined;
    self.hs = [];
    function settle(state, val) {
      if (self.state !== 'pending') return;
      self.state = state;
      self.val = val;
      self.hs.forEach(function (h) {
        micro.push(h);
      });
      self.hs = [];
    }
    self._res = function (v) {
      if (v && typeof v.then === 'function') {
        v.then(function (x) {
          settle('ok', x);
        }, function ( e) {
          settle('err', e);
        });
        return;
      }
      settle('ok', v);
    };
    self._rej = function (e) {
      settle('err', e);
    };
    if (typeof exec === 'function') {
      try {
        exec(self._res, self._rej);
      } catch (e) {
        self._rej(e);
      }
    }
  }
  SP.prototype.then = function (onOk, onErr) {
    const self = this;
    const next = new SP(null);
    function run() {
      try {
        if (self.state === 'ok') next._res(onOk ? onOk(self.val) : self.val);
        else if (onErr) next._res(onErr(self.val));
        else next._rej(self.val);
      } catch (e) {
        next._rej(e);
      }
    }
    if (self.state === 'pending') self.hs.push(run);
    else micro.push(run);
    return next;
  };
  SP.resolve = function (v) {
    const p = new SP(null);
    p._res(v);
    return p;
  };
  function drain() {
    let guard = 0;
    while (micro.length && guard++ < 100000) {
      const q = micro.splice(0, micro.length);
      q.forEach(function (f) {
        try {
          f();
        } catch (e) {
          /* 未捕异常由 sandbox 结果判定，不在这里抛 */
        }
      });
    }
    return guard < 100000;
  }
  return { SP: SP, drain: drain };
}

/** 在 vm 沙箱里真跑一次 poolLimit（延迟放行），返回调用序列与并发峰值。 */
function runPool(poolSrc, count, cap, rejectAt) {
  const calls = [];
  let flying = 0;
  let peak = 0;
  let looped = false;
  const d = makeDeferredPromise();
  const SP = d.SP;
  const tasks = [];
  for (let i = 0; i < count; i++) {
    (function (idx) {
      tasks.push(function () {
        calls.push(idx);
        flying++;
        if (flying > peak) peak = flying;
        return new SP(function (res, rej) {
          flying--;
          if (rejectAt === idx) rej(new Error('stub-reject-' + idx));
          else res(true);
        });
      });
    })(i);
  }
  const sandbox = { Promise: SP, Math: Math, tasks: tasks, cap: cap };
  const code = poolSrc + '\n;poolLimit(tasks, cap);';
  let error = null;
  try {
    vm.runInNewContext(code, sandbox, { timeout: 3000 });
    looped = d.drain();
  } catch (e) {
    error = String(e && e.message ? e.message : e);
  }
  return { error: error, calls: calls, peak: peak, looped: looped };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const homeLoad = read('content/js/tenonrailHomePageLoad.js');
  const dirs = read('content/js/home/home-dirs.js');
  const poolSrc = grabFn(homeLoad, 'poolLimit');

  // E 契约：文本口径（旧锁认这两串字面）
  pass('E 契约：poolLimit 函数体可定位', poolSrc.length > 0);
  pass('E 契约：并发上限字面 flying < cap 仍在', /flying < cap/.test(homeLoad));

  // A 目标：4 任务 × cap=2 ⇒ 每格恰好一次
  const r4 = runPool(poolSrc, 4, 2, -1);
  const seq4 = r4.calls.join(',');
  pass('A 目标：4 格池子调用总数 = 4（实到 ' + seq4 + '）', r4.calls.length === 4);
  pass('A 目标：每格恰好执行一次（0..3 各一次）', [0, 1, 2, 3].every(function (k) {
    return r4.calls.filter(function (c) { return c === k; }).length === 1;
  }));
  pass('A 目标：首格是 list[0]（听单位，不被跳过）', r4.calls.length > 0 && r4.calls[0] === 0);
  pass('A 目标：当轮任务用块级绑定隔离（let fn = list[i++] 在场）', /let fn = list\[i\+\+\];/.test(poolSrc));
  pass('A L2 禁旧：!/把 fn 改成最后一次赋值的共享变量/', !/var fn = list\[i\+\+\];/.test(poolSrc));
  pass('A L2 禁旧：!/var fn = list\\[i\\+\\+\\];/', !/var fn = list\[i\+\+\];/.test(poolSrc));
  pass('A L2 禁旧：!/while \\(flying < n && i < n\\)/（抬上限＝变相全并发）', !/while \(flying < n && i < n\)/.test(poolSrc));

  // B 目标：并发上限没被顺手放开
  pass('B 目标：cap=2 时并发峰值 ≤ 2（实到 ' + r4.peak + '）', r4.peak <= 2 && r4.peak >= 1);
  pass('B L2 禁旧：!/删掉 flying < cap 改成全并发/', /flying < cap/.test(poolSrc));

  // C 目标：某格 reject 不带走其余格
  const rRej = runPool(poolSrc, 4, 2, 1);
  pass('C 目标：第 1 格 reject 后其余格仍各执行一次', [0, 1, 2, 3].every(function (k) {
    return rRej.calls.filter(function (c) { return c === k; }).length === 1;
  }));
  pass('C 目标：reject 分支不出未捕异常', rRej.error === null);

  // D 契约：strips 首格仍是 loadHomeTingdanRec（本 bug 的暴露位）
  const stripsAt = dirs.indexOf('strips: [');
  const firstEntry = stripsAt < 0 ? '' : dirs.slice(stripsAt, stripsAt + 200);
  pass('D 契约：home-dirs.js 的 strips 首格是 loadHomeTingdanRec', /strips:\s*\[\s*\n?\s*global\.SdyHomeStrips\.loadHomeTingdanRec\s*,/.test(firstEntry) || /strips:\s*\[\s*\n?\s*global\.SdyHomeDoor\.part\('home\.strips'\)\.loadHomeTingdanRec\s*,/.test(firstEntry));
  pass('D L2 禁旧：!/只把 strips 顺序挪开绕过池子 bug/', stripsAt >= 0 && firstEntry.indexOf('loadHomeTingdanRec') < firstEntry.indexOf('loadHomeGujiRec'));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'home-strips-pool', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
