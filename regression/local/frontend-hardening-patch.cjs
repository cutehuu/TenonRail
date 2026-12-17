'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 前端健壮性硬化补丁 · 预写闸（鲁班锁-前端健壮性硬化补丁实施方案.md）
 *
 * 目标字面量（活路表标改 token，闸核 body.indexOf(c.act)）：
 *   content/js/content-app.js   Promise.resolve   bootstrap   logout
 *   content/js/searchPage.js    state.generation   myGen   loadSearchLanding
 *
 * A'：content-app.js box.app 兜底 Object.assign 补 bootstrap/logout 各返 Promise.resolve()。
 * C'：searchPage.js loadSearchLanding 复用 state.generation epoch + .then/.catch 首行 myGen 守卫。
 *
 * 防：!/box.app 兜底缺 bootstrap 或 logout/ 防 rawApp 缺失时 if(box.app) box.app.bootstrap() 同步抛 TypeError。
 * 防：!/bootstrap 兜底返 undefined 让 .then 抛/ 防把兜底方法 stub 成 undefined/null（须返 Promise 才有 .then）。
 * 防：!/loadSearchLanding 不 bump generation/ 防 landing 不参与 epoch，runSearch 后到被 landing 覆盖 state.items。
 * 防：!/landing then 仍无守卫写 state.items/ 防 .then 首行不判 myGen 直接 state.items = browse_any 覆盖搜索结果。
 * 防：!/box.app = window.TenonRailNativeApp 一行不变/ 契约：15y A 兜底三段式起手不回退。
 * 防：!/仅靠 state.loading 阻塞不丢弃/ 契约：15y C runSearch 仍走 generation 丢弃，不退 loading 阻塞。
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
  const search = read('content/js/searchPage.js');

  // 刀 A'：box.app 兜底对象补 bootstrap/logout（返已 resolve 的 Promise）
  pass("A' 目标：兜底对象含 bootstrap 方法", /bootstrap\s*:\s*function/.test(app));
  pass("A' 目标：兜底对象含 logout 方法", /logout\s*:\s*function/.test(app));
  pass("A' 目标：bootstrap 兜底返 Promise.resolve", /bootstrap[\s\S]{0,80}?Promise\.resolve\(\)/.test(app));
  pass("A' 目标：logout 兜底返 Promise.resolve", /logout[\s\S]{0,80}?Promise\.resolve\(\)/.test(app));
  pass("A' L2 禁旧：!/box.app 兜底缺 bootstrap 或 logout/",
    /bootstrap\s*:\s*function/.test(app) && /logout\s*:\s*function/.test(app));
  pass("A' L2 禁旧：!/bootstrap 兜底返 undefined 让 .then 抛/",
    !/(bootstrap|logout)\s*:\s*(undefined|null|void\s*0)/.test(app));

  // 刀 C'：loadSearchLanding 复用 state.generation epoch + .then/.catch myGen 守卫
  pass("C' 目标：loadSearchLanding 内 bump state.generation",
    /function\s+loadSearchLanding[\s\S]{0,600}?var\s+myGen\s*=\s*state\.generation\s*=\s*\(state\.generation\s*\|\|\s*0\)\s*\+\s*1/.test(search));
  pass("C' L2 禁旧：!/loadSearchLanding 不 bump generation/",
    /function\s+loadSearchLanding[\s\S]{0,600}?state\.generation\s*=\s*\(state\.generation\s*\|\|\s*0\)\s*\+\s*1/.test(search));
  pass("C' L2 禁旧：!/landing then 仍无守卫写 state.items/ (.then 首行判 myGen，不得直落 if(!data)",
    !/\.then\(\s*function\s*\(\s*data\s*\)\s*\{\s*if\s*\(\s*!data/.test(search));

  // 契约 · 15y A 兜底三段式起手不回退 + currentUser 字面保留
  pass('契约：15y Object.assign({}, rawApp || {} 起手保留', /Object\.assign\(\{\},\s*rawApp\s*\|\|\s*\{\}/.test(app));
  pass('契约：15y currentUser 兜底返 { logged_in: false } 保留',
    /currentUser:\s*function\s*\(\s*\)\s*\{\s*return\s*\{\s*logged_in:\s*false\s*\}/.test(app));
  pass('契约：!/box.app = window.TenonRailNativeApp 一行不变/',
    !/^\s*box\.app\s*=\s*window\.TenonRailNativeApp\s*;\s*$/m.test(app));

  // 契约 · 15y C runSearch generation 起手 + .then return null 保留（未回归到 loading 阻塞）
  pass('契约：runSearch 仍 generation 起手', /state\.generation\s*=\s*\(state\.generation\s*\|\|\s*0\)\s*\+\s*1/.test(search));
  pass('契约：runSearch .then 首行 return null 保留', /if\s*\(\s*myGen\s*!==\s*state\.generation\s*\)\s*return\s+null/.test(search));
  pass('契约：!/仅靠 state.loading 阻塞不丢弃/ (runSearch 无 state.loading return 阻塞块)',
    !/function\s+runSearch[\s\S]{0,400}?if\s*\(\s*state\.loading\s*\)\s*\{[^}]{0,120}?\breturn\b/.test(search));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'frontend-hardening-patch', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
