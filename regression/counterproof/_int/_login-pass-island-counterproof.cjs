#!/usr/bin/env node
'use strict';
/**
 * 登录过场岛反证
 *   node docs/wip/_int/_login-pass-island-counterproof.cjs
 *
 * 反的是：过场进启动包；默认关；登录成功不卸；岛自己去取资料；缺宿主还硬挂。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..', '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
let bad = 0;
function ok(name, cond, detail) {
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + detail : '')); }
}
const host = read('content/js/vue-islands/login-pass-host.js');
const island = read('content/js/vue-islands/login-pass-island.js');
const modal = read('content/js/tenonrailLoginModal.js');
const lists = fs.readdirSync(path.join(ROOT, 'content', 'version-lists'))
  .filter(function (f) { return /^js-\d+/.test(f); })
  .map(function (f) { return read('content/version-lists/' + f); })
  .join('\n');
ok('默认开且走调度器', /defaultOn:\s*true/.test(host) && /SdyIslandHost\.run\(/.test(host));
ok('宿主和岛不进 12 张清单', lists.indexOf('login-pass-host.js') < 0 && lists.indexOf('login-pass-island.js') < 0);
ok('登录成功才淡出', host.indexOf("addEventListener('tenonrail-login-success'") >= 0
  && /function hide\(/.test(host) && /api\.fade/.test(host));
ok('登录窗走 SdyLoginPass.show', modal.indexOf('SdyLoginPass') >= 0 && modal.indexOf('.show(') >= 0);
ok('岛只画云标，不取资料', island.indexOf('SdyVueLoginPass') >= 0
  && island.indexOf('fetch(') < 0
  && island.indexOf('get-profile') < 0
  && island.indexOf('yun-i.png') >= 0);
ok('过场挂在 login-pass-vue-host', host.indexOf("getElementById('login-pass-vue-host')") >= 0
  && island.indexOf("getElementById('login-pass-vue-host')") >= 0);
process.exit(bad ? 1 : 0);
