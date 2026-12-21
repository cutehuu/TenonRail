#!/usr/bin/env node
'use strict';
/**
 * 「更新对话框外面不要底色」的反证（2026-11-12 主人定）
 *   node docs/wip/_int/_update-prompt-backdrop-counterproof.cjs
 *
 * 反的是什么：
 *   A. 设置岛 UpdatePrompt 是 showModal() 打开的 <dialog>，浏览器会给 ::backdrop 上色；
 *      旧样式又显式写了 rgba(0,0,0,.45)（构建产物压缩成 #00000073），整页被压暗。
 *      要求：源码与四份产物都写成 transparent，且不许残留旧色值。
 *   B. 这一刀只许动「对话框外面的底色」，其他页面外观维持原样——
 *      个人中心预热层不许被顺手改回发灰/禁点，也不许把规则整段删掉。
 *      口径进化（2026-11-14，规范 §4.2-745）：主人 11-13 拍板「先亮页面、再补脚本」，
 *      66ff04d74d 已把预热层改成 opacity:1 / pointer-events:auto。故 B1 改认新口径，
 *      并补 C5–C7 反向验证，旧 .55/none 与删规则仍必红（§4.2-363）。
 *   C. 负向：换回 45% 黑、残留旧色值、删掉/改回预热层旧样式，判据必须红。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };

const SRC = 'tools/vue-settings-main/src/island.css';
const ARTIFACTS = [
  'tools/vue-settings-main/dist/settings-main-island.js',
  'content/js/vue-islands/settings-main-island.js',
  'mobile/www/app/your-project/js/vue-islands/settings-main-island.js',
  'app/mobile/native/js/vue-islands/settings-main-island.js',
];
const OLD_COLOR = '#00000073';
const OLD_COLOR_SRC = 'rgba(0, 0, 0, 0.45)';

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 240) : '')); }
}

function backdropBody(src) {
  const m = src.match(/\.update-prompt::backdrop\s*\{([^}]*)\}/);
  return m ? m[1] : '';
}
function transparent(src) {
  const decl = backdropBody(src).match(/background(?:-color)?\s*:\s*([^;]+)/i);
  return !!decl && /^\s*transparent\s*$/i.test(decl[1]);
}
function artifactClean(src) {
  return src.indexOf('.update-prompt::backdrop{background:transparent}') >= 0
    && src.indexOf(OLD_COLOR) < 0;
}
/* 预热层样式判据（规范 §4.2-745）：与 _profile-warm-counterproof.cjs 的 warmStyleOk 同口径。
   正反两侧共用：真 CSS 必须过；旧浅灰 / 旧禁点 / 删规则 / 半回退都必须不过。
   规则必须显式写 opacity:1 + pointer-events:auto，脚本没到齐也按正常页面给看。 */
function panelIntact(css) {
  const m = String(css).match(/#app > main > #panel-profile\.tenonrail-panel-warming\s*\{([^}]*)\}/);
  if (!m) return false;                                        // 规则被删 → 红
  const body = m[1];
  if (!/opacity\s*:\s*1\b/.test(body)) return false;            // 没写 1（含回退 .55）→ 红
  if (!/pointer-events\s*:\s*auto\b/.test(body)) return false;  // 没写 auto（含回退 none）→ 红
  if (/opacity\s*:\s*0?\.\d+/.test(body)) return false;         // 残留半透明 → 红
  if (/pointer-events\s*:\s*none/.test(body)) return false;     // 残留禁点 → 红
  return true;
}

/* 反向验证夹具（§4.2-363）：上一版「拦得合理」的旧写法，新闸仍须红。
   退役条件（不写时间）：主人重新拍板恢复「预热期间铺灰/禁点」，并同一笔改
   content-app.css + 两条反证 + §4.2-745 之后，这些样本才不再是错。 */
const OLD_WARM = '#app > main > #panel-profile.tenonrail-panel-warming { opacity: .55; pointer-events: none; }';
const HALF_DIM = '#app > main > #panel-profile.tenonrail-panel-warming { opacity: .55; pointer-events: auto; }';
const HALF_LOCK = '#app > main > #panel-profile.tenonrail-panel-warming { opacity: 1; pointer-events: none; }';
const NO_RULE = '/* 预热规则整段删掉了 */';

console.log('== A. 更新对话框外面的底色 ==');
const src = read(SRC);
ok('A1 源码 ::backdrop 显式写 transparent（盖住 showModal 的 UA 底色）', transparent(src), backdropBody(src).trim());
ok('A2 源码不再残留 45% 黑', src.indexOf(OLD_COLOR_SRC) < 0);
ARTIFACTS.forEach(function (rel, i) {
  let artifactExists = true;
  try { read(rel); } catch (eMissing) { artifactExists = false; }
  /* 2026-11-22：B/C 镜像（mobile/www、app/mobile/native）不入 git；快照发版在 detached worktree
     里跑本反证时它们不存在。只核在 git 里的 A 面，B/C 的同步由 tenonrail-page-build / mirror-check 守。 */
  if (!artifactExists) return;
  ok('A3.' + (i + 1) + ' 产物 ' + rel + ' 也是透明且无旧色值', artifactClean(read(rel)));
});

console.log('== B. 其他页面外观维持原样 ==');
ok('B1 个人中心预热层按新口径：显式不铺灰、不禁点（面板颜色不许跟着改回发灰）',
  panelIntact(read('content/css/content-app.css')));

console.log('== C. 负向验证 ==');
ok('C1 换回 45% 黑必红',
  transparent('.update-prompt::backdrop{background:' + OLD_COLOR_SRC + '}') === false);
ok('C2 产物残留 #00000073 必红',
  artifactClean('.update-prompt::backdrop{background:transparent} ' + OLD_COLOR) === false);
ok('C3 顺手删掉预热层规则必红（旧夹具：只剩禁点、缺 opacity）',
  panelIntact('#app > main > #panel-profile.tenonrail-panel-warming { pointer-events: none; }') === false);
ok('C4 只写透明但不写 ::backdrop 规则必红',
  transparent('body { background: transparent; }') === false);
ok('C5 反向验证：旧浅灰 + 禁点（.55 / none）仍必红', panelIntact(OLD_WARM) === false);
ok('C6 反向验证：半回退只改回浅灰 / 只改回禁点仍必红',
  panelIntact(HALF_DIM) === false && panelIntact(HALF_LOCK) === false);
ok('C7 反向验证：删掉预热规则整段仍必红', panelIntact(NO_RULE) === false);

console.log('\n' + (bad ? '红 ' + bad + ' / ' + total : '全绿 ' + total + ' 项'));
process.exit(bad ? 1 : 0);
