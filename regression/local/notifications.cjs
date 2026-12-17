'use strict';
/**
 * notifications · 域内独立套件（Q2 第 7 个）
 *
 * 域级被判「深链」（入口 627 行、DOM 11 处），但**链其实很浅**：
 * 本域最能测的是三个纯函数 + 一个「返回 HTML 字符串」的渲染器——
 *   `escapeHtml` / `formatTime` / `socialAvatar` / `socialMedia` / `renderNotificationItem`
 * 它们**一次 DOM 操作都不做**（`renderNotificationItem` 只 return 字符串，
 * 插入由调用方 `container.innerHTML = ...` 完成）。
 * ⇒ 本轮 DOM mock 数 = **0**，按「三段法则」第一段放行，深测。
 *
 * ⚠ 加载手法必须说清：该文件是 IIFE，只导出两个 `init*` 函数，内部纯函数摸不到。
 *   所以本套件**插桩加载**——在源码最后一个 `})();` 前插一行，把已有内部函数
 *   挂到 `window.__probe` 上，再在 `vm` 沙箱里跑。**插桩只加一行导出，不改任何行为**；
 *   若将来文件结构变了导致插桩失败，本套件会明确报红（fail-loud），不静默跳过。
 *
 * 六条真契约：
 *   ① 转义：`escapeHtml` 五字符全转义，null/undefined 不吐出 "null"。
 *   ② 防注入：用户名／评论内容里的标签**不许原样出现在输出 HTML 里**。
 *   ③ 时间：<1 分钟「刚刚」/ <1 小时「N分钟前」/ <1 天「N小时前」/ <7 天「N天前」/ 更早出日期。
 *   ④ 地址归一：头像相对名补域名、绝对 URL 原样、空给 default；媒体空串归空、根路径补域名。
 *   ⑤ 分支不串：回复 vs 评论 文案与跳转页各自正确；LIKE 分支取 `liker_username` 不串 `commenter_username`。
 *   ⑥ 未知 type 返回空串而不抛（上游传错类型不许把整页炸掉）。
 *
 * 已知缺陷 → **已于 SEC-ESCAPE-4 修掉并锁死在下方断言里**（2026-11-09）：
 *   a. `moment_id` / `parent_comment_id` 曾裸拼进 `href` 与 `data-*`
 *      ⇒ 构造 `moment_id: '1" onmouseover="…'` 可在 `<a>` 上注入属性。
 *      现：URL 位走 `encodeURIComponent`、属性位走 `escapeHtml`。
 *   b. `formatTime('not-a-date')` 曾返回 "Invalid Date" 并直接显示给用户。
 *      现：空串／无法解析一律返回空串（整行不占位）。
 *   **这两条现在有断言守着：谁把它改回裸拼／改回不兜底，本套件立刻红。**
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const MOD = 'content/js/notificationModule.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 插桩加载：只在最后一个 `})();` 前加一行导出，不改行为 */
function loadProbe(src) {
  const i = src.lastIndexOf('})();');
  if (i < 0) return null;
  const inject = 'window.__probe={formatTime:formatTime,escapeHtml:escapeHtml,socialAvatar:socialAvatar,'
    + 'socialMedia:socialMedia,renderNotificationItem:renderNotificationItem};\n';
  const instrumented = src.slice(0, i) + inject + src.slice(i);

  const win = {};
  const sandbox = {
    window: win, console: console, Date: Date, Math: Math, String: String, Object: Object,
    JSON: JSON, Number: Number, Array: Array, RegExp: RegExp, parseInt: parseInt, isNaN: isNaN,
    setTimeout: setTimeout, alert: function () {}, location: { href: '' },
    localStorage: { getItem: function () { return null; }, setItem: function () {} },
    fetch: function () { return Promise.resolve({ json: function () { return Promise.resolve({}); } }); },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(instrumented, sandbox, { filename: 'notificationModule.js' });
  return win.__probe || null;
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

  const src = read(MOD);

  /* ── ⓪ 域在册 ───────────────────────────────────────────── */
  const map = JSON.parse(read('regression/domains/path-map.json') || '{}');
  const d = (map.domains || []).filter(function (x) { return x.id === 'notifications'; })[0];
  const paths = (d && d.paths) || [];
  pass('域 notifications 在册', !!d);
  pass('paths 覆盖 notificationModule.js（入口件）', paths.indexOf(MOD) >= 0);

  let p = null;
  try { p = loadProbe(src); } catch (e) { p = null; }
  pass('入口件可在无 DOM 环境插桩加载（本域 0 个 DOM mock 即可测）', !!p);
  pass('导出 5 个可测内部函数', !!p && ['formatTime', 'escapeHtml', 'socialAvatar', 'socialMedia',
    'renderNotificationItem'].every(function (k) { return typeof p[k] === 'function'; }));
  if (!p) return { ok: false, lines: lines, fails: fails };

  /* ── ① 转义 ─────────────────────────────────────────────── */
  pass('escapeHtml 五字符全转义（& < > " \x27）',
    p.escapeHtml('&<>"\'') === '&amp;&lt;&gt;&quot;&#39;');
  pass('escapeHtml 对 null/undefined 返回空串（不吐出 "null"）',
    p.escapeHtml(null) === '' && p.escapeHtml(undefined) === '');

  /* ── ② 防注入：标签不许原样出现在输出里 ─────────────────── */
  const xssNotif = {
    moment_id: 7001, created_at: new Date(Date.now() - 60000).toISOString(),
    commenter_username: '<img src=x onerror=alert(1)>',
    comment_content: '<script>alert(2)</script>',
  };
  const xssHtml = p.renderNotificationItem('COMMENT', xssNotif, {});
  pass('渲染：用户名里的 <img onerror> 不许原样出现', xssHtml.indexOf('<img src=x onerror=alert(1)>') < 0);
  pass('渲染：评论内容里的 <script> 不许原样出现', xssHtml.indexOf('<script>alert(2)</script>') < 0);
  const quoteNotif = Object.assign({}, xssNotif, { commenter_username: 'a" onmouseover="b' });
  const quoteHtml = p.renderNotificationItem('COMMENT', quoteNotif, {});
  pass('渲染：用户名里的引号不许打断 alt 属性（不得出现裸 onmouseover）',
    quoteHtml.indexOf('onmouseover="b"') < 0);

  /* ── ③ 时间分档 ─────────────────────────────────────────── */
  const ago = function (ms) { return new Date(Date.now() - ms).toISOString(); };
  pass('时间：<1 分钟显示「刚刚」', p.formatTime(ago(59000)) === '刚刚');
  pass('时间：59 分钟显示「59分钟前」', p.formatTime(ago(59 * 60000)) === '59分钟前');
  pass('时间：60 分钟进位为「1小时前」', p.formatTime(ago(60 * 60000)) === '1小时前');
  pass('时间：23 小时仍是「23小时前」', p.formatTime(ago(23 * 3600000)) === '23小时前');
  pass('时间：24 小时进位为「1天前」', p.formatTime(ago(24 * 3600000)) === '1天前');
  pass('时间：6 天仍是「6天前」', p.formatTime(ago(6 * 86400000)) === '6天前');
  pass('时间：超过 7 天改为日期串（不再显示「N天前」）',
    (function () {
      const s = p.formatTime(ago(20 * 86400000));
      return s.indexOf('天前') < 0 && /\d/.test(s);
    })());

  /* ── ④ 地址归一 ─────────────────────────────────────────── */
  pass('头像：绝对 URL 原样', p.socialAvatar('https://cdn.x/y.png') === 'https://cdn.x/y.png');
  pass('头像：裸文件名补到 /avatar/ 并加域名',
    p.socialAvatar('a.png') === 'https://example.com/avatar/a.png');
  pass('头像：空值给 default（不许输出空 src）',
    p.socialAvatar('') === 'https://example.com/avatar/default_ava.png');
  pass('媒体：空值归空串（调用方据此不渲染 img）', p.socialMedia('') === '');
  pass('媒体：根路径补域名', p.socialMedia('/m/a.jpg') === 'https://example.com/m/a.jpg');
  pass('媒体：绝对 URL 原样', p.socialMedia('https://cdn.x/m.jpg') === 'https://cdn.x/m.jpg');

  /* ── ⑤ 分支不串 ─────────────────────────────────────────── */
  const base = { moment_id: 7002, created_at: ago(60000) };
  const plain = p.renderNotificationItem('COMMENT',
    Object.assign({ commenter_username: 'A', comment_content: 'c' }, base), {});
  const reply = p.renderNotificationItem('COMMENT',
    Object.assign({ commenter_username: 'A', comment_content: 'c', parent_comment_id: 88 }, base), {});
  pass('分支：评论动态 →「评论了我的动态」+ moment-detail 跳转',
    plain.indexOf('评论了我的动态') >= 0 && plain.indexOf('moment-detail.php?id=7002') >= 0);
  pass('分支：回复评论 →「回复了我的评论」+ comment-detail 跳转',
    reply.indexOf('回复了我的评论') >= 0 && reply.indexOf('comment-detail.php?id=88') >= 0);
  const like = p.renderNotificationItem('LIKE',
    Object.assign({ liker_username: 'B', moment_image: '/m/b.jpg' }, base), {});
  pass('分支：LIKE 取 liker_username（不串 commenter_username）',
    like.indexOf('B 对我的动态点赞') >= 0 && like.indexOf('undefined') < 0);
  pass('分支：LIKE 的动态图片走 socialMedia 归一',
    like.indexOf('https://example.com/m/b.jpg') >= 0);

  /* ── ⑥ 未知类型不抛 ─────────────────────────────────────── */
  let unknown = null;
  let threw = false;
  try { unknown = p.renderNotificationItem('NOT_A_TYPE', {}, {}); } catch (e) { threw = true; }
  pass('未知 type 返回空串而不抛（上游传错类型不许炸整页）', !threw && unknown === '');

  /* ── ⑥b 修好之后的锁：id 走两套处理、时间不吐 Invalid Date（SEC-ESCAPE-4）──
     这三条是**以前不敢写**的（写了就等于把坏行为锁死）。修完必须写死。 */
  const injNotif = {
    moment_id: '1" onmouseover="alert(1)',
    parent_comment_id: '2" onmouseover="alert(2)',
    commenter_username: '正常用户',
    comment_content: '正常评论',
    created_at: new Date(Date.now() - 60000).toISOString(),
  };
  const injHtml = p.renderNotificationItem('COMMENT', injNotif, {});
  pass('属性位：moment_id / comment_id 带引号时，data-* 里不许出现裸引号',
    injHtml.indexOf('onmouseover="alert(1)"') < 0 && injHtml.indexOf('onmouseover="alert(2)"') < 0);
  pass('URL 位：id 必须百分号编码（href 里出现 %22，而不是裸引号）',
    injHtml.indexOf('/comment-detail.php?id=2%22') >= 0);
  pass('时间：脏时间串不吐 Invalid Date（返回空串、整行不占位）',
    p.formatTime('not-a-date') === '' && p.formatTime('') === ''
    && String(p.formatTime('not-a-date')).indexOf('Invalid') < 0);

  /* ── ⑦ 禁形（纯 ASCII，!/…/.test() 形态，且不能是裸标识符 <16 字符）── */
  pass('禁形：本模块不得用 document.write 注入内容',
    !/document\s*\.\s*write\s*\(/.test(src));
  pass('禁形：本模块不得 eval／new Function（通知内容来自服务端）',
    !/\beval\s*\(|new\s+Function\s*\(/.test(src));

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/notifications', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
