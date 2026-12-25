#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-tenonrailStatusBar-js-统一一下-根-20261215050136-510c4f.md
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
  pass("content/js/tenonrailStatusBar.js:4 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-tenonrailStatusBar-js-统一一下-根-20261215050136-510c4f.md", s0, "* 沉浸白字、水墨黑字、个人中心和动态黑字。首页顶栏随日夜主题切换。", [" * 状态栏透明。取时间和电量下方的实际背景，浅底深字，深底浅字。\n * 页面先按可见层合成亮度，Android 再用窗口像素确定最终颜色。"]), lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(PROJ, 'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java'), 'utf8');
  pass("mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java:51 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-tenonrailStatusBar-js-统一一下-根-20261215050136-510c4f.md", s1, "* Icon color (black / white) is chosen by the page.", ["import android.graphics.Bitmap;\nimport android.graphics.Canvas;\nimport android.graphics.Color;\nimport android.graphics.Rect;\nimport android.net.Uri;\nimport android.os.Build;\nimport android.os.Environment;\nimport android.os.Handler;\nimport android.os.Looper;\nimport android.provider.Settings;\nimport android.util.DisplayMetrics;\nimport android.view.PixelCopy;\nimport android.view.View;\nimport android.view.ViewTreeObserver;\nimport android.view.Window;\nimport android.view.WindowManager;\nimport android.os.ParcelFileDescriptor;\nimport android.widget.Toast;\n\nimport java.io.ByteArrayOutputStream;\nimport java.io.File;\nimport java.io.FileInputStream;\nimport java.io.FileOutputStream;\nimport java.io.InputStream;\nimport java.net.HttpURLConnection;\nimport java.net.URL;\n\nimport android.util.Base64;\n\nimport androidx.core.content.FileProvider;\nimport androidx.core.app.NotificationManagerCompat;\nimport androidx.core.graphics.Insets;\nimport androidx.core.view.ViewCompat;\nimport androidx.core.view.WindowCompat;\nimport androidx.core.view.WindowInsetsCompat;\n\nimport com.getcapacitor.JSObject;\nimport com.getcapacitor.Plugin;\nimport com.getcapacitor.PluginCall;\nimport com.getcapacitor.PluginMethod;\nimport com.getcapacitor.annotation.CapacitorPlugin;\n\n/**\n * Transparent overlay status bar so the WebView paints behind the system clock.\n * Use rendered brightness for icon contrast. The page supplies a fallback."]), lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(PROJ, 'mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java'), 'utf8');
  pass("mobile/android/app/src/main/java/com/your-project/app/SdyPageLayout.java:932 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-tenonrailStatusBar-js-统一一下-根-20261215050136-510c4f.md", s2, "bars.setAppearanceLightStatusBars(creamPage);", ["        // StatusBarPlugin samples the rendered status strip, including player transitions.\n        bars.setAppearanceLightNavigationBars(creamPage);"]), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 * 沉浸白字、水墨黑字、个人中心和动态黑字。首页顶栏随日夜主题切换。 留给邻居/
  // 防：!/不把 return { light: global.document.documentElement.getAttribute('data-theme') === 'dark', why: 'topbar' }; 留给邻居/
  // 防：!/不把 settleLayerAccept(); 留给邻居/
  // 防：!/不把 new MutationObserver(schedule).observe(body, { 留给邻居/
  // 防：!/不把 * Icon color (black / white) is chosen by the page. 留给邻居/
  // 防：!/不把 insetTopPx = status.top; 留给邻居/
  // 防：!/不把 controller.setAppearanceLightStatusBars(!light); 留给邻居/
  // 防：!/不把 bars.setAppearanceLightStatusBars(creamPage); 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-sdystatusbar-js-c4f-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
