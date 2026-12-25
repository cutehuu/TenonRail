#!/usr/bin/env node
/* 2026-11-30 只读哨兵：构建导出写 .build/index.html（从 content 继承锁），写前解锁写后恢复（欠账22） */
require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
/**
 * 鲁班锁 · content/index.php → 静态 index.html（Native WebView 离线首包 / OTA）
 * 必须以「游客未登录」语义导出，且不得残留任何 <?php ?>。
 */
const fs = require('fs');
const path = require('path');

function fileMtime(repoRoot, rel) {
  const p = path.join(repoRoot, 'content', rel.replace(/\//g, path.sep));
  try {
    return Math.floor(fs.statSync(p).mtimeMs / 1000);
  } catch (e) {
    return 0;
  }
}

function fileMtimeFromAbs(absPath) {
  try {
    return Math.floor(fs.statSync(absPath).mtimeMs / 1000);
  } catch (e) {
    return 0;
  }
}

/* 2026-11-23：`listingFreeExport()` 已停用——主人口径改成「只打带开关的付费版」，
   包形态不再由仓库 flag 决定（不剥付费件、boot 恒 paid，真实态运行时由 api/app-state.php 回填）。
   保留这段注释是为了让后来人知道这里**曾经**按 flag 出免费包，以及为什么不能改回去。 */

/** Native：_capacitor_file_ 加 ?query 会加载失败（手册 §7.1 第 9 条）。OTA 换文件即失效，不要 ?v=。 */
function nativeAssetUrl(rel) {
  return String(rel || '').replace(/[?#].*$/, '');
}

function parseQuotedList(content, varName) {
  const re = new RegExp('\\$' + varName + '\\s*=\\s*\\[([\\s\\S]*?)\\];', 'm');
  const m = content.match(re);
  if (!m) return [];
  const out = [];
  const itemRe = /'([^']+)'/g;
  let im;
  while ((im = itemRe.exec(m[1])) !== null) {
    out.push(im[1]);
  }
  return out;
}

function parseImageKeys(content) {
  const re = /\$imageKeys\s*=\s*\[([\s\S]*?)\];/m;
  const m = content.match(re);
  if (!m) return {};
  const out = {};
  const pairRe = /'([^']+)'\s*=>\s*'([^']+)'/g;
  let pm;
  while ((pm = pairRe.exec(m[1])) !== null) {
    out[pm[1]] = pm[2];
  }
  return out;
}

function readContentVersion(repoRoot) {
  const { collectJsFiles } = require('./lib/tenonrail-version-js-files.cjs');
  const versionPhp = fs.readFileSync(path.join(repoRoot, 'content', 'version.php'), 'utf8');
  return {
    cssFiles: parseQuotedList(versionPhp, 'cssFiles'),
    jsFiles: collectJsFiles(repoRoot),
    fontFiles: parseQuotedList(versionPhp, 'fontFiles'),
    imageKeys: parseImageKeys(versionPhp),
  };
}

function renderCssTags(repoRoot, cssFiles) {
  const faHref = 'vendor/fontawesome/css/all.min.css';
  const faWoff = 'vendor/fontawesome/webfonts/fa-solid-900.woff2';
  const faTag =
    '<link rel="stylesheet" href="' + faHref + '">\n    ' +
    '<style>@font-face{font-family:"Font Awesome 6 Free";font-style:normal;font-weight:900;font-display:block;src:url("' +
    faWoff +
    '") format("woff2")}#bottom-nav .fas{font-family:"Font Awesome 6 Free";font-weight:900;-moz-osx-font-smoothing:grayscale;-webkit-font-smoothing:antialiased;font-style:normal;font-variant:normal;line-height:1}</style>';
  return cssFiles
    .map((file) => {
      const href = nativeAssetUrl(file);
      return '<link rel="stylesheet" href="' + href + '">';
    })
    .join('\n    ') + '\n    ' + faTag;
}

/* 2026-11-29 主人令：彻底放弃懒加载策略——全部清单导出时合并为同步 script。
   病根：SdyLazyLists.ensure() 用动态 createElement('script') + onload 判成功，
   但 WebView 里"load 响了函数没跑"（tenonrailLazyLists.js 注释自认），且 34 件并发 append
   顺序不定 ⇒ 依赖错乱 ⇒ 个人中心 --/按钮点不动、音频鉴权链缺席、切后台重挂载闪。
   实测近2h:no-http21/hero.expand.probe 0条/apkMiss普遍。为省开屏 1-2 秒付出反复发版修 bug，不值。
   正路（产出即从源头对）：不做"加载成功"的假判断，让所有模块一开始就到位。
   这 3 包改为同步后，LAZY_BY_TAB / ensureLazyList() 天然兼容（查不到表 ⇒ Promise.resolve，
   tab 钩子照常揭面板），无需改 tenonrailContentNav。 */
const LAZY_LISTS = [];

function lazyListFiles(repoRoot) {
  const dir = path.join(repoRoot, 'content', 'version-lists');
  const table = {};
  LAZY_LISTS.forEach(function (name) {
    try {
      const src = fs.readFileSync(path.join(dir, name + '.php'), 'utf8');
      const files = [];
      const re = /'([^']+\.js)'/g;
      let hit;
      while ((hit = re.exec(src))) files.push(hit[1]);
      table[name] = files;
    } catch (e) {
      table[name] = [];
    }
  });
  return table;
}

function renderJsTags(repoRoot, jsFiles, bundleRoot) {
  const lazy = lazyListFiles(repoRoot);
  void jsFiles;
  const dir = path.join(repoRoot, 'content', 'version-lists');
  const orderSrc = fs.readFileSync(path.join(dir, 'manifest.php'), 'utf8');
  const order = [];
  const orderRe = /'([^']+\.php)'/g;
  let om;
  while ((om = orderRe.exec(orderSrc))) order.push(om[1]);
  const tags = [];
  const outDir = path.join(bundleRoot || path.join(repoRoot, 'mobile', 'www'), 'js', 'tenonrail-list');
  fs.mkdirSync(outDir, { recursive: true });
  order.forEach(function (name) {
    const listKey = String(name).replace(/\.php$/, '');
    if (LAZY_LISTS.indexOf(listKey) >= 0) return;
    const chunk = fs.readFileSync(path.join(dir, name), 'utf8');
    const files = [];
    const re = /'([^']+\.js)'/g;
    let hit;
    while ((hit = re.exec(chunk))) files.push(hit[1]);
    const body = files.map(function (rel) {
      if (rel === 'js/tenonrailServiceWorkerRegister.js' || rel === 'js/tenonrailCrashLog.js') return '';
      const abs = path.join(repoRoot, 'content', rel.replace(/\//g, path.sep));
      return fs.readFileSync(abs, 'utf8') + '\n;\n';
    }).join('');
    fs.writeFileSync(path.join(outDir, listKey + '.js'), body, 'utf8');
    tags.push('<script src="' + nativeAssetUrl('js/tenonrail-list/' + listKey + '.js') + '"></script>');
  });
  return tags.join('\n    ') + '\n    <script>window.__SDY_LAZY_LISTS__=' + JSON.stringify(lazy) + ';</script>';
}

function renderCrashLogEarlyTag(repoRoot) {
  return '<script src="' + nativeAssetUrl('js/tenonrailCrashLog.js') + '"></script>';
}

function renderImagesConfig(repoRoot, imageKeys) {
  const out = {};
  Object.keys(imageKeys).forEach((key) => {
    out[key] = nativeAssetUrl(imageKeys[key]);
  });
  return JSON.stringify(out);
}

function renderFontsConfig(repoRoot, fontFiles) {
  const out = {};
  fontFiles.forEach((file) => {
    const key = path.basename(file, path.extname(file));
    // Native：字体只在 APK 内，OTA 页也要从 Capacitor 源路径加载
    out[key] = '/app/tenonrail/' + nativeAssetUrl(file);
  });
  return JSON.stringify(out);
}

function renderServiceWorkerBootstrap(repoRoot) {
  const swVer = fileMtime(repoRoot, 'sw.js');
  const config = {
    enabled: false,
    scope: 'content',
    swUrl: 'sw.js?v=' + swVer,
    manifestUrl: '../api/asset-manifest.php?scope=content',
    cacheName: 'tenonrail-static-v1',
    navCacheName: 'tenonrail-nav-v1',
  };
  return (
    '<script>window.__SDY_WEB_BASE=window.__SDY_WEB_BASE||"' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/";</script>\n    ' +
    '<script>window.__SDY_SW__=' +
    JSON.stringify(config) +
    ';</script>'
  );
}

function stripRemainingPhp(html) {
  let out = html;
  out = out.replace(/<\?(?:php|=)?[\s\S]*?\?>/gi, '');
  return out;
}

function phpRequireAbs(expr, baseDir) {
  let dir = baseDir;
  const up = String(expr).match(/dirname\(__DIR__,\s*(\d+)\)/);
  if (up) {
    for (let i = 0; i < Number(up[1]); i += 1) dir = path.dirname(dir);
  } else if (/dirname\(__DIR__\)/.test(expr)) {
    dir = path.dirname(baseDir);
  }
  const rel = String(expr).match(/'\/([^']+)'/);
  if (!rel) return '';
  return path.join(dir, rel[1].replace(/\//g, path.sep));
}

/** Native 没有 PHP：把 content 片段按所在目录内联，再剥 PHP。 */
function expandPhpFile(abs) {
  const html = fs.readFileSync(abs, 'utf8');
  const base = path.dirname(abs);
  const re = /<\?php\s+(?:include|require)(?:_once)?\s+((?:dirname\(__DIR__(?:,\s*\d+)?\)|__DIR__)\s*\.\s*'\/[^']+')\s*;\s*\?>/g;
  return html.replace(re, function (_m, expr) {
    const child = phpRequireAbs(expr, base);
    if (!child || !fs.existsSync(child)) {
      throw new Error('[tenonrail] missing include ' + expr);
    }
    return expandPhpFile(child);
  });
}

function assertNoPhp(html, label) {
  if (/<\?(?:php|=)/i.test(html)) {
    const idx = html.search(/<\?(?:php|=)/i);
    const snippet = html.slice(Math.max(0, idx - 40), idx + 80).replace(/\s+/g, ' ');
    throw new Error('[tenonrail] ' + label + ' still contains PHP near: ' + snippet);
  }
}

function exportContentIndexHtml(repoRoot, bundleRoot) {
  const vm = readContentVersion(repoRoot);
  const phpPath = path.join(repoRoot, 'content', 'index.php');
  let html = expandPhpFile(phpPath);

  const imageUrls = {};
  Object.keys(vm.imageKeys).forEach((key) => {
    imageUrls[key] = nativeAssetUrl(vm.imageKeys[key]);
  });

  // Drop file-leading PHP bootstrap
  html = html.replace(/^<\?php[\s\S]*?\?>\s*/m, '');

  // Guest shell: never emit logged-in class
  html = html.replace(
    /<\?php if \(\$isLoggedIn\): \?>\s*<script>document\.documentElement\.classList\.add\('tenonrail-logged-in'\);<\/script>\s*<\?php endif; \?>\s*/m,
    ''
  );

  html = html.replace(
    /<\?php echo TenonRailContentVersionManager::renderCrashLogEarlyTag\(\); \?>/,
    renderCrashLogEarlyTag(repoRoot)
  );
  html = html.replace(
    /<\?php echo TenonRailContentVersionManager::renderCssTags\(\); \?>/,
    renderCssTags(repoRoot, vm.cssFiles)
  );

  html = html.replace(/<\?php \$tenonrailImgs = TenonRailContentVersionManager::getImagesConfig\(\); \?>\s*/m, '');

  html = html.replace(
    /<\?php echo htmlspecialchars\(\$tenonrailImgs\['([^']+)'\] \?\? '', ENT_QUOTES, 'UTF-8'\); \?>/g,
    function (_m, key) {
      return imageUrls[key] || '';
    }
  );

  // Guest visible / user hidden for static first paint
  html = html.replace(
    /id="profile-guest" class="profile-guest"<\?php echo \$isLoggedIn \? ' hidden' : ''; \?>/,
    'id="profile-guest" class="profile-guest"'
  );
  html = html.replace(
    /id="profile-user" class="profile-user"<\?php echo \$isLoggedIn \? '' : ' hidden'; \?>/,
    'id="profile-user" class="profile-user" hidden'
  );
  html = html.replace(
    /id="invite-code-link"<\?php echo \$canInviteRedeem \? '' : ' hidden'; \?>/,
    'id="invite-code-link" hidden'
  );

  html = html.replace(
    /<div class="profile-avatar profile-avatar--large" id="profile-avatar-user"><\?php[\s\S]*?\?><\/div>/,
    '<div class="profile-avatar profile-avatar--large" id="profile-avatar-user">我</div>'
  );
  html = html.replace(
    /<div class="profile-name profile-name--center" id="profile-name"><\?php[\s\S]*?\?><\/div>/,
    '<div class="profile-name profile-name--center" id="profile-name">用户</div>'
  );
  html = html.replace(
    /<div class="profile-level profile-level--center" id="profile-level"><\?php[\s\S]*?\?><\/div>/,
    '<div class="profile-level profile-level--center" id="profile-level">会员</div>'
  );

  /* 2026-11-23 主人口径：「以后只打带开关的付费版，由站长控制开关」——打包侧不再按 flag 出免费形态。
     包内烧的 `listing_free` 只作**离线兜底初值**（恒 paid）；真实态由 `api/app-state.php` 运行时回填
     （`content/js/native/native-bootstrap.js` 把服务端值写回 `TENONRAIL_SERVER_BOOT.listing_free`）。
     旧写法按仓库 flag 决定 html class 与 boot 值，flag 一旦与服务端走散就打出免费包（本次事故根因）。 */
  html = html.replace(
    /<html lang="zh-CN"<\?php echo \$tenonrailListingFree \? ' class="tenonrail-listing-free"' : ''; \?>>/,
    '<html lang="zh-CN">'
  );

  html = html.replace(
    /<script>window\.TENONRAIL_SERVER_BOOT=<\?php echo json_encode\([\s\S]*?\); \?>;<\/script>/,
    '<script>window.TENONRAIL_SERVER_BOOT={"isLoggedIn":false,"userId":0,"username":"","nickname":"","level":"","listing_free":false};</script>'
  );
  html = html.replace(
    /<script>window\.TENONRAIL_RECOMMEND_BOOTSTRAP=<\?php echo json_encode\(\$tenonrailRecBoot, JSON_UNESCAPED_UNICODE \| JSON_UNESCAPED_SLASHES\); \?>;<\/script>/,
    '<script>window.TENONRAIL_RECOMMEND_BOOTSTRAP={"seed":"","mode":"recent","items":[],"slideshow":[],"pageSize":18};</script>'
  );
  html = html.replace(
    /<div class="home-slideshow-wrapper" id="home-slideshow"<\?php echo \$tenonrailRecSlideHtml === '' \? ' hidden' : ''; \?>>/,
    '<div class="home-slideshow-wrapper" id="home-slideshow" hidden>'
  );
  html = html.replace(
    /<div class="home-slideshow-container" id="home-slideshow-slides"><\?php echo \$tenonrailRecSlideHtml; \?><\/div>/,
    '<div class="home-slideshow-container" id="home-slideshow-slides"></div>'
  );
  html = html.replace(
    /<div class="home-page-loading" id="home-recommend-loading"<\?php echo \$tenonrailRecUseSsr && \$tenonrailRecGridHtml !== '' \? ' hidden' : ''; \?>>/,
    '<div class="home-page-loading" id="home-recommend-loading">'
  );
  html = html.replace(
    /<div class="home-work-grid" id="home-work-grid"><\?php echo \$tenonrailRecGridHtml; \?><\/div>/,
    '<div class="home-work-grid" id="home-work-grid"></div>'
  );
  html = html.replace(
    /<script>window\.TENONRAIL_CONTENT_IMAGES=<\?php echo json_encode\(TenonRailContentVersionManager::getImagesConfig\(\), JSON_UNESCAPED_UNICODE \| JSON_UNESCAPED_SLASHES\); \?>;<\/script>/,
    '<script>window.TENONRAIL_CONTENT_IMAGES=' + renderImagesConfig(repoRoot, vm.imageKeys) + ';</script>'
  );
  html = html.replace(
    /<script>window\.TENONRAIL_CONTENT_FONTS=<\?php echo json_encode\(TenonRailContentVersionManager::getFontsConfig\(\), JSON_UNESCAPED_UNICODE \| JSON_UNESCAPED_SLASHES\); \?>;<\/script>/,
    '<script>window.TENONRAIL_CONTENT_FONTS=' + renderFontsConfig(repoRoot, vm.fontFiles) + ';</script>'
  );
  html = html.replace(
    /<\?php echo TenonRailContentVersionManager::renderJsTags\(\); \?>/,
    renderJsTags(repoRoot, vm.jsFiles, bundleRoot)
  );
  html = html.replace(
    /<\?php tenonrail_render_service_worker_bootstrap\('content', '\.\.\/api\/asset-manifest\.php\?scope=content', 'sw\.js'\); \?>/,
    renderServiceWorkerBootstrap(repoRoot)
  );

  html = html.replace(/#059669/g, '#8EE0CF');

  const cfgJs = path.join(repoRoot, 'mobile', 'www', 'tenonrail-app-config.js');
  if (fs.existsSync(cfgJs)) {
    html = html.replace(
      '<script src="js/config.js',
      '<script src="js/tenonrail-app-config.js"></script>\n    <script src="js/config.js'
    );
  }

  html = stripRemainingPhp(html);
  assertNoPhp(html, 'content index.html export');

  const outPath = path.join(bundleRoot, 'index.html');
  fs.mkdirSync(bundleRoot, { recursive: true });
  fs.writeFileSync(outPath, html, 'utf8');
  const bytes = Buffer.byteLength(html, 'utf8');
  console.log('[tenonrail] exported content index.html (' + bytes + ' bytes)');
  return { ok: true, bytes: bytes };
}

/** 与发版导出同一条：内联 require，再剥掉剩余 PHP。不写文件。 */
function shellIndexAfterStrip(repoRoot) {
  const phpPath = path.join(repoRoot, 'content', 'index.php');
  let html = expandPhpFile(phpPath);
  html = html.replace(/^<\?php[\s\S]*?\?>\s*/m, '');
  return stripRemainingPhp(html);
}

module.exports = { exportContentIndexHtml, shellIndexAfterStrip, stripRemainingPhp };

if (require.main === module) {
  const repoRoot = path.resolve(__dirname, '..');
  const bundleRoot = path.join(repoRoot, 'mobile', 'www', 'app', 'tenonrail');
  exportContentIndexHtml(repoRoot, bundleRoot);
}
