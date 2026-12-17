#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-css-tenonrail-chazuo-social-css-20261215033512-06a62e.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const PROJ = (function () {
  const frozen = process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT;
  if (frozen && !path.relative(ROOT, frozen)) return ROOT;
  const owner=process.env.TENONRAIL_PROJECT || "your-project";
  const home=require('../../scripts/lib/tenonrail-paths.cjs').projectHome(owner);
  if (!home) throw Error('未登记套件所属项目：'+owner);
  return home;
})();
const results = [];
function pass(name, ok) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(PROJ, 'content/css/tenonrail-chazuo-social.css'), 'utf8');
  pass("content/css/tenonrail-chazuo-social.css:44 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-css-tenonrail-chazuo-social-css-20261215034646-23864b.md", s0, "background: linear-gradient(to right, var(--primary-color), var(--secondary-color));", [".topbar.header {\n    --header-brand: var(--primary-color);\n    --header-ink: #000;\n    position: sticky;\n    top: 0;\n    z-index: 100;\n    display: flex;\n    justify-content: space-between;\n    align-items: center;\n    gap: 8px;\n    padding: calc(10px + var(--tenonrail-sat, env(safe-area-inset-top, 0px))) 12px 10px 8px;\n    min-height: var(--tenonrail-header-height);\n    height: auto;\n    background: #fff;\n    color: var(--header-ink);\n    box-shadow: 0 1px 0 rgba(0, 0, 0, 0.06);\n}\n\n[data-theme=\"dark\"] .topbar.header {\n    --header-brand: #fff;\n    --header-ink: #fff;\n    background: #1a1a1a;\n    box-shadow: 0 1px 0 rgba(255, 255, 255, 0.1);\n}\n\n.topbar.header .left-nav {\n    display: flex;\n    align-items: center;\n    flex-shrink: 0;\n}\n\n.topbar.header .logo {\n    font-size: 1.25rem;\n    font-weight: 700;\n    color: var(--header-brand);\n    text-decoration: none;\n    white-space: nowrap;\n    padding: 0 8px;\n}\n\n.topbar.header .search-container {\n    flex-grow: 1;\n    margin: 0 8px;\n    min-width: 0;\n}\n\n.topbar.header .user-search,\n.search-chrome-field .user-search {\n    position: relative;\n    width: 100%;\n    max-width: 600px;\n    margin: 0 auto;\n}\n\n.topbar.header .user-search input,\n.search-chrome-field .user-search input {\n    width: 100%;\n    box-sizing: border-box;\n    height: 34px;\n    line-height: 34px;\n    padding: 0 32px 0 12px;\n    border-radius: 999px;\n    border: 1px solid var(--header-ink, #000);\n    background-color: #fff;\n    color: #222;\n    font-size: 14px;\n}\n\n.topbar.header .user-search input::placeholder,\n.search-chrome-field .user-search input::placeholder {\n    color: #555;\n}\n\n[data-theme=\"dark\"] .topbar.header .user-search input,\n[data-theme=\"dark\"] .search-chrome-field .user-search input {\n    background-color: #1a1a1a;\n    color: #fff;\n    border-color: #fff;\n}\n\n[data-theme=\"dark\"] .topbar.header .user-search input::placeholder,\n[data-theme=\"dark\"] .search-chrome-field .user-search input::placeholder {\n    color: rgba(255, 255, 255, 0.75);\n}\n\n.topbar.header .user-search button,\n.search-chrome-field .user-search button {\n    position: absolute;\n    right: 8px;\n    top: 50%;\n    transform: translateY(-50%);\n    display: grid;\n    place-items: center;\n    font-size: 16px;\n    padding: 4px;\n    min-height: 27px;\n    border: 0;\n    background: transparent;\n    color: inherit;\n    cursor: pointer;\n}\n\n.topbar.header .right-nav {\n    display: flex;\n    align-items: center;\n    flex-shrink: 0;\n    gap: 4px;\n}\n\n.topbar.header .theme-toggle-btn,\n.topbar.header .message-bubble {\n    position: relative;\n    display: grid;\n    place-items: center;\n    width: 36px;\n    height: 36px;\n    padding: 0;\n    border: 0;\n    border-radius: 50%;\n    background: transparent;\n    font: inherit;\n    color: inherit;\n    cursor: pointer;\n}\n\n.topbar.header .message-bubble { width: 32px; }\n.topbar.header .tenonrail-search-back { color: inherit; }\n.topbar.header [hidden] { display: none; }\n\n.topbar.header svg {\n    display: block;\n    width: 22px;\n    height: 22px;\n    fill: none;\n    stroke: currentColor;\n    stroke-width: 1.6;\n    stroke-linecap: round;\n    stroke-linejoin: round;\n    pointer-events: none;\n}\n\n.topbar.header #btn-search svg { width: 16px; height: 16px; stroke-width: 2; }\n.topbar.header #theme-icon::before,\n.topbar.header .theme-sun,\n[data-theme=\"dark\"] .topbar.header .theme-moon { display: none; }\n[data-theme=\"dark\"] .topbar.header .theme-sun { display: block; }\n\n.topbar.header :focus-visible {\n    outline: 2px solid var(--header-brand);\n    outline-offset: 2px;\n}"]), lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(PROJ, 'content/partials/topbar.php'), 'utf8');
  pass("content/partials/topbar.php:17 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-css-tenonrail-chazuo-social-css-20261215034646-23864b.md", s1, "<i class=\"fas fa-envelope\"></i>", ["                    <button type=\"button\" id=\"btn-search\" aria-label=\"搜索\">\n                        <svg viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n                            <circle cx=\"10.5\" cy=\"10.5\" r=\"7.5\"/>\n                            <path d=\"m16 16 5 5\"/>\n                        </svg>\n                    </button>\n                </div>\n            </div>\n            <div class=\"right-nav\">\n                <button type=\"button\" id=\"theme-toggle\" class=\"theme-toggle-btn\" aria-label=\"切换夜间模式\" title=\"切换夜间模式\">\n                    <span id=\"theme-icon\" aria-hidden=\"true\">\n                        <svg class=\"theme-moon\" viewBox=\"0 0 24 24\">\n                            <path d=\"M20.8 14.1A9 9 0 0 1 9.9 3.2a9 9 0 1 0 10.9 10.9Z\"/>\n                        </svg>\n                        <svg class=\"theme-sun\" viewBox=\"0 0 24 24\">\n                            <circle cx=\"12\" cy=\"12\" r=\"4.3\"/>\n                            <path d=\"M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42\"/>\n                        </svg>\n                    </span>\n                </button>\n                <button type=\"button\" id=\"message-bubble\" class=\"message-bubble\" aria-label=\"消息\" title=\"消息\">\n                    <svg viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n                        <rect x=\"2.25\" y=\"4.5\" width=\"19.5\" height=\"15\" rx=\"2.25\"/>\n                        <path d=\"m3 6.5 8 5.8a1.7 1.7 0 0 0 2 0l8-5.8\"/>\n                    </svg>"]), lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(PROJ, 'content/js/tenonrailStatusBar.js'), 'utf8');
  pass("content/js/tenonrailStatusBar.js:4 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-css-tenonrail-chazuo-social-css-20261215034646-23864b.md", s2, "* 已写死的枝（沉浸白字、水墨黑字、个人中心/动态黑字、首页顶栏白字）不许自适应改掉。", [" * 状态栏透明。取时间和电量下方的实际背景，浅底深字，深底浅字。","global.addEventListener('themechange', sync);","var dec = wantLightDecision(true);","return { light: level < threshold, why: 'background', luminance: level };"]), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 background: linear-gradient(to right, var(--primary-color), var(--secondary-color)); 留给邻居/
  // 防：!/不把 <i class="fas fa-envelope"></i> 留给邻居/
  // 防：!/不把 * 已写死的枝（沉浸白字、水墨黑字、个人中心/动态黑字、首页顶栏白字）不许自适应改掉。 留给邻居/
  // 防：!/不把 if (topbarVisible()) return { light: true, why: 'topbar' }; 留给邻居/
  // 防：!/不把 global.addEventListener('resize', schedule); 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-css-tenonrail-chazuo-social-css-a62e-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
