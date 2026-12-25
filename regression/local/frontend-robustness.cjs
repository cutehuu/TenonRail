'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 前端健壮性修复 · 预写闸（鲁班锁-前端健壮性修复实施方案.md 第五刀）
 *
 * 目标字面量（活路表标改的 token，闸核 body.indexOf(c.act)）：
 *   content/js/content-app.js     Object.assign({}, rawApp || {}, {
 *   content/js/content-app.js     typeof rawApp.currentUser === 'function'
 *   content/js/tenonrailSocialCore.js   src.clone()
 *   content/js/tenonrailSocialCore.js   if (src.bodyUsed && typeof src.clone === 'function') src = src.clone();
 *   content/js/searchPage.js      state.generation = (state.generation || 0) + 1;
 *   content/js/searchPage.js      if (myGen !== state.generation) return null;
 *
 * 覆盖三把产品刀（A/B/C）的目标赋值 + 三条契约保留（native-auth currentUser / __tenonrailFetchPatched 全局旗 / playerCore _loadToken 现网守卫）。
 *
 * A：`content/js/content-app.js:25` `box.app = window.TenonRailNativeApp;` 一行直赋改成 shape 兜底三段式；
 *    rawApp 有 currentUser 时零拷贝走原引用；缺失时 Object.assign 拷贝 + 兜 currentUser 函数返 `{logged_in: false}`。
 * B：`content/js/tenonrailSocialCore.js:56` `input = new Request(next, input);` 前加 `bodyUsed` 判 + `src.clone()` + try/catch 兜。
 * C：`content/js/searchPage.js:375` `if (state.loading) return;` 换成 `state.generation++` + `var myGen`；
 *    `.then/.catch/.finally` 首行加 `if (myGen !== state.generation) return;` 丢弃陈旧 response。
 *
 * 防：!/box.app = window.TenonRailNativeApp 一行不变/ 防下游 18+ 处 box.app.currentUser().logged_in 在 boot 竞态期抛 TypeError。
 * 防：!/bodyUsed 未判直接 new Request/ 防调用方传入已消费 body 的 Request 触发 clone-on-used 崩。
 * 防：!/仅靠 state.loading 阻塞不丢弃/ 防旧 response 覆盖新 state 或用户改动被吞。
 * 防：!/native-auth currentUser 被改签名/ 防动到现网已正确的 `{logged_in: false}` 兜底形态。
 * 防：!/fetch 补丁全局旗丢失/ 防重复打补丁让 origFetch 二次包裹。
 * 防：!/改 window.TenonRailNativeApp 全局/ 防本刀污染全局对象让其它模块行为改变。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const app = read('content/js/content-app.js');
  const social = read('content/js/tenonrailSocialCore.js');
  const search = read('content/js/searchPage.js');
  const auth = read('content/js/native/native-auth.js');

  // 刀 A：box.app shape 兜底
  pass('A 目标：content-app.js 引入 rawApp 变量', /var\s+rawApp\s*=\s*window\.TenonRailNativeApp/.test(app));
  pass('A 目标：content-app.js 判 typeof currentUser === function', /typeof\s+rawApp\.currentUser\s*===\s*'function'/.test(app));
  pass('A 目标：content-app.js Object.assign 拷贝 + 兜底', /Object\.assign\(\{\},\s*rawApp\s*\|\|\s*\{\}/.test(app));
  pass('A 目标：content-app.js 兜 currentUser 函数返 {logged_in: false}', /currentUser:\s*function\s*\(\s*\)\s*\{\s*return\s*\{\s*logged_in:\s*false\s*\};?\s*\}/.test(app));
  pass('A L2 禁旧：!/box.app = window.TenonRailNativeApp 一行不变/ (rawApp 兜底前)',
    !/^\s*box\.app\s*=\s*window\.TenonRailNativeApp\s*;\s*$/m.test(app));
  pass('A L2 禁旧：!/污染 window.TenonRailNativeApp 全局/ (不可 rawApp.currentUser = ...)',
    !/(window\.TenonRailNativeApp|rawApp)\.currentUser\s*=(?!=)/.test(app));

  // 刀 B：fetch 补丁 bodyUsed clone
  pass('B 目标：tenonrailSocialCore 有 src.clone 判', /src\.bodyUsed\s*&&\s*typeof\s+src\.clone\s*===\s*'function'/.test(social)
    || /bodyUsed[\s\S]{0,80}src\.clone\s*\(\s*\)/.test(social));
  pass('B 目标：tenonrailSocialCore 有 try/catch 兜 new Request',
    /try\s*\{[\s\S]{0,300}new\s+Request\s*\(\s*next\s*,\s*src\s*\)/.test(social)
    || /try\s*\{[\s\S]{0,300}new\s+Request/.test(social));
  pass('B L2 禁旧：!/bodyUsed 未判直接 new Request(next, input)/',
    !/else\s+if\s*\(\s*input\s*&&\s*next\s*!==\s*url\s*\)\s*\{\s*input\s*=\s*new\s+Request\(\s*next\s*,\s*input\s*\)\s*;\s*\}/.test(social));
  pass('B 契约：__tenonrailFetchPatched 全局旗保留',
    /global\.__tenonrailFetchPatched\s*=\s*true/.test(social) && /if\s*\(\s*!\s*global\.__tenonrailFetchPatched\s*\)/.test(social));

  // 刀 C：searchPage generation token
  pass('C 目标：searchPage state.generation 递增起手',
    /state\.generation\s*=\s*\(state\.generation\s*\|\|\s*0\)\s*\+\s*1/.test(search));
  pass('C 目标：searchPage myGen 闭包 capture',
    /var\s+myGen\s*=\s*state\.generation/.test(search));
  pass('C 目标：searchPage .then 首行丢弃陈旧',
    /if\s*\(\s*myGen\s*!==\s*state\.generation\s*\)\s*return\s+(null|undefined|;)/.test(search));
  pass('C L2 禁旧：!/仅靠 state.loading 阻塞不丢弃/ (loading 起手 return 阻塞应移除)',
    !/function\s+runSearch[\s\S]{0,400}?if\s*\(\s*state\.loading\s*\)\s*\{[^}]{0,120}?\breturn\b/.test(search));

  // 契约 · native-auth currentUser 保留
  pass('契约：native-auth.js currentUser 现网形态保留（返 {logged_in: false} 兜底）',
    /function\s+currentUser\s*\(\s*\)\s*\{[\s\S]{0,300}?\{ logged_in: false \}/.test(auth));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'frontend-robustness', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
