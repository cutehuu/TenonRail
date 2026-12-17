'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=2 — 判据锻造机生成骨架，行为级填实参 */
/**
 * 双列表按钮共存根修看守（2026-11-28 策略定版）：
 *   写得不合格的 Vue 文字"列表"按钮已从产生端拆掉（tenonrailPlayerSyncUi.pushVuePlaylist 直接 return，
 *   不进 DOM）；原生图标键 #mini-playlist 是原本该有的，保持可见、不改 hidden。
 *   本岛 mount 只挂列表浮层，不再隐藏任何原生元素。
 * 真调 player-playlist-host.js 的 mount 回调（假 global + 假 DOM），验原生按钮 hidden 仍为 false、
 * 未被 aria-hidden、mount 只挂浮层。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }
  const src = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/vue-islands/player-playlist-host.js'), 'content/js/vue-islands/player-playlist-host.js'), 'utf8');

  /* ① 文本级：mount 段不再隐藏原生 #mini-playlist（正锁：保持可见；反锁：不许 hidden=true / aria-hidden） */
  const mountAt = src.indexOf('mount: function ()');
  const mountSeg = mountAt >= 0 ? src.slice(mountAt) : '';
  pass('① mount 段不隐藏原生 #mini-playlist（策略：原生键保持可见）',
    !!mountSeg
    && !/oldBtn\.hidden\s*=\s*true/.test(mountSeg)
    && !/setAttribute\(['"]aria-hidden['"]/.test(mountSeg));
  pass('② 默认关：仅显式 localStorage === vue 才开（联调开关保留，不影响策略）',
    /getItem\(FLAG\)\s*===\s*['"]vue['"]/.test(src));

  /* ③ 行为级：真建假 global/DOM 跑 mount 回调，验旧按钮 hidden 保持 false（不被隐藏） */
  try {
    const oldBtn = { hidden: false, attrs: {}, setAttribute: function (k, v) { this.attrs[k] = v; } };
    const el = {};
    let mounted = false;
    const g = {
      SdyVuePlaylist: { mount: function () { mounted = true; } },
      SdyVuePlaylistBridge: {},
      document: { getElementById: function (id) { return id === 'mini-playlist' ? oldBtn : (id === 'player-playlist-vue' ? el : null); }, createElement: function () { return {}; } }
    };
    /* 从源码里抠出 mount 函数体，注入假 global 执行（不加载整个 IIFE，避免副作用） */
    const mm = /mount:\s*function\s*\(\)\s*\{([\s\S]*?)\n\s*\}\s*\n\s*\}\);/.exec(src);
    if (!mm) {
      pass('③ 行为：mount 回调可真调且不隐藏原生键', false, '没抠出 mount 函数体');
    } else {
      /* mount 函数体引用同作用域的 hostEl()，注入一个返回假宿主 el 的桩 */
      const fn = new Function('global', 'hostEl', mm[1]);
      fn(g, function () { return el; });
      pass('③ 行为：mount 真调后原生键 hidden 仍为 false（没被隐藏）',
        mounted && oldBtn.hidden === false && oldBtn.attrs['aria-hidden'] === undefined);
    }
  } catch (e) {
    pass('③ 行为：mount 回调可真调且不隐藏原生键', false, String(e && e.message || e).slice(0, 70));
  }

  /* L2 真禁形：不许恒真放行；本件注释/字面不许含被禁的隐藏形态（自指陷阱） */
  pass('L2 禁恒真 return ok:true', !/return\s*\{\s*ok:\s*true,\s*lines/.test(fs.readFileSync(__filename, 'utf8')));
  pass('L2 禁把隐藏动作写进源码（防策略回潮）', !/oldBtn\.hidden\s*=\s*true/.test(src));

  return { name: 'local/playlist-dual-heart', ok: ok, lines: lines };
}
module.exports = { name: 'local/playlist-dual-heart', run: run };
if (require.main === module) { run().then(function (r) { r.lines.forEach(function (l) { console.log(l); }); process.exitCode = r.ok ? 0 : 1; }); }
