#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-tenonrailStatusBar-js-恢复状态栏页-20261215055801-9bce8a.md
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
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/tenonrailStatusBar.js'), 'utf8');
  pass("content/js/tenonrailStatusBar.js:378 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-tenonrailStatusBar-js-恢复状态栏页-20261215055801-9bce8a.md", s0, "Promise.resolve(p.setLightIcons({ light: light })).catch(function (e) {", ["            var player = false, view = 'layer';\n            try {\n                var top = global.document.elementsFromPoint && global.document.elementsFromPoint(1, 1)[0];\n                player = !!(global.document.body && global.document.body.classList.contains('tenonrail-full-player-open') &&\n                    !(top && top.closest && top.closest('.tenonrail-bar-layer')));\n                view = player ? liveNativeModeId() : (topbarVisible() ? 'topbar' : 'layer');\n            } catch (eContext) { /* 取不到场景也要继续设置图标 */ }\n            function onIconFailure(e) {\n                if (lastLight === light) lastLight = null;\n                try {\n                    var log = global.TenonRailCrashLog;\n                    if (log && typeof log.accept === 'function') {\n                        var info = { reason: 'icon-apply-failed', key: view, wantLight: light ? 1 : 0, via: why };\n                        if (player) log.accept('statusbar.chrome', info);\n                        else log.accept('statusbar.layer', info);\n                    }\n                } catch (eProbe) { /* 诊断失败仍交原错误处理 */ }\n                global.SdyAsyncFail.reject('statusbar.icons', e);\n            }\n            try {\n                Promise.resolve(p.setLightIcons({ light: light })).catch(onIconFailure);\n            } catch (eBridge) {\n                onIconFailure(eBridge);\n            }"]), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 Promise.resolve(p.setLightIcons({ light: light })).catch(function (e) { 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-sdystatusbar-js-bce8a-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
