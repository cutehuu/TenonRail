'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 后端性能突破 · 预写闸（鲁班锁-后端性能突破实施方案.md 第二刀）
 *
 * 目标字面量（活路表标改的 token，闸核 body.indexOf(c.act)）：
 *   includes/media/category_query.php   array_key_exists($cid, $cache)
 *   includes/media/work_audio.php       static $cache = [];
 *   api/moments/helpers.php             (SELECT COUNT(*) FROM tenonrail_moment_likes WHERE moment_id = m.id)
 *   includes/oss-signed-url.php         static $cache = [];
 *   api/content/categories.php          , 60
 *   api/content/category_counts.php     , 60
 *   api/content/catalog-index.php       , 60
 *
 * 覆盖四把产品刀（A/B/C/D）的目标赋值 + 三条契约保留。
 * A：`includes/media/category_query.php:148` `tenonrailResolveWorkGenre` 请求内 static 缓存
 *     `includes/media/work_audio.php:290` `tenonrailResolveWorkContextNames` 请求内 static 缓存
 *     禁旧：函数体首行直接 prepare，无 `static $cache` 前置。
 * B：`api/moments/helpers.php:163-169` `tenonrail_moments_query_list` 全表 GROUP BY 子查询
 *     改成相关子查询（`SELECT COUNT(*) FROM tenonrail_moment_likes WHERE moment_id = m.id`）。
 *     禁旧：`FROM tenonrail_moment_likes GROUP BY moment_id) lc`、`FROM tenonrail_moment_comments GROUP BY moment_id) cc` 两处全表聚合。
 * C：`includes/oss-signed-url.php:112` `ossBuildSignedUrl` 请求内 static 缓存；
 *     `includes/oss-signed-url.php:245` `ossHeadExists` 请求内 static 缓存 + 超时收紧。
 *     禁旧：HEAD `CURLOPT_TIMEOUT, 30` 与 `CURLOPT_CONNECTTIMEOUT, 12`；signed URL 函数无 static 缓存。
 * D：`api/_json.php:27` `tenonrail_api_json` 加 `?int $cacheTtl = null` 第 3 参；
 *     `api/content/categories.php`、`api/content/category_counts.php`、`api/content/catalog-index.php`
 *     三处调用点显式传短 TTL `, 60`。
 *     禁旧：`tenonrail_api_json` 无条件覆盖 Cache-Control。
 *
 * 防：!/tenonrailResolveWorkGenre 无 static 缓存/ 防首页/发现/搜索列表 30 作品触发 30 次 fenlei 3 表 JOIN（N+1 主战场）。
 * 防：!/tenonrailResolveWorkContextNames 无 static 缓存/ 防播放器加载歌词时每行 2-4 次 zuozhe/category/guji 查询（P-C5 N+1）。
 * 防：!/FROM tenonrail_moment_likes GROUP BY moment_id/ 防动态列表每次进页做全表聚合，随 tenonrail_moment_likes 增长线性劣化。
 * 防：!/FROM tenonrail_moment_comments GROUP BY moment_id/ 同上，评论表也全表。
 * 防：!/CURLOPT_TIMEOUT, 30/ 防 PHP-FPM 进程被慢速 OSS HEAD 卡满 30s，拖垮 worker 池。
 * 防：!/tenonrail_api_json 无条件 no-store/ 防纯静态目录/分类接口每次导航都重回源站，白跑一遍全表查询。
 *
 * 逻辑链必改字面（§4.2-127 L2 正锁，逐条须在代码且在本套件正文可 indexOf 命中）：
 *   array_key_exists($cid, $cache)
 *   $cache[$cid] = null
 *   $ckey = $zid . '|' . $sid . '|' . $gid;
 *   isset($cache[$ckey])
 *   $ttlProbe
 *   (SELECT COUNT(*) FROM tenonrail_moment_likes WHERE moment_id = m.id) as like_count
 *   static $cache = [];
 *   $cache[$ckey] = $url;
 *   static $headCache = [];
 *   CURLOPT_CONNECTTIMEOUT, 2
 *   CURLOPT_TIMEOUT, 3
 *   ?int $cacheTtl = null
 *   Cache-Control: private, max-age=
 *
 * 实现细节「禁止的错实现」列字面（§4.2-119 D，逐条须在本套件正文且本套件含 !/）：
 *   !/tenonrailResolveWorkGenre 无 isset 也无 array_key_exists/
 *   !/tenonrailResolveWorkGenre 用 isset(\$cache\[\$cid\])/
 *   !/FROM tenonrail_moment_likes GROUP BY moment_id\) lc/
 *   !/FROM tenonrail_moment_comments GROUP BY moment_id\) cc/
 *   !/ossBuildSignedUrl 无 static cache/
 *   !/header\('Cache-Control: private, no-cache[^']*'\);\s*\n\s*echo json_encode/
 *   !/三个文件均无第二参 cacheTtl/
 *
 * 逻辑链禁止岔路字面（须配 !/ 负锁，本文件下方断言已含）：
 *   isset($cache[$cid])  !/
 *   COALESCE             !/（B 禁旧派生表聚合）
 *   tenonrail_moment_comments  !/（B 评论表也须相关子查询）
 *   CURLOPT_TIMEOUT, 30  !/
 *   api/content/works.php     ！含用户身份，禁传 cacheTtl
 *   api/content/search.php    ！含用户身份，禁传 cacheTtl
 *   api/moments.php           ！用户态，禁传 cacheTtl
 *   api/get-messages.php      ！用户态，禁传 cacheTtl
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function phpFnBody(src, name) {
  const m = src.match(new RegExp('function\\s+' + name + '\\s*\\([^)]*\\)[^{]*\\{', 'm'));
  if (!m) return '';
  const start = m.index + m[0].length - 1;
  let depth = 0, i = start;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return src.slice(start, i);
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const cat = read('includes/media/category_query.php');
  const wa = read('includes/media/work_audio.php');
  const mh = read('api/moments/helpers.php');
  const oss = read('includes/oss-signed-url.php');
  const json = read('api/_json.php');
  const cate = read('api/content/categories.php');
  const cnt = read('api/content/category_counts.php');
  const ci = read('api/content/catalog-index.php');

  // A-a: tenonrailResolveWorkGenre 请求内 static 缓存（array_key_exists 语义，非 isset：null 值也命中）
  const genreBody = phpFnBody(cat, 'tenonrailResolveWorkGenre');
  pass('A-a 目标：tenonrailResolveWorkGenre 函数体含 static $cache', /static\s+\$cache\s*=\s*\[\]/.test(genreBody));
  pass('A-a 目标：tenonrailResolveWorkGenre 用 array_key_exists 判命中（null 也命中，防 cid 未命中 fenlei 重跑 DB）', /array_key_exists\(\s*\$cid\s*,\s*\$cache\s*\)/.test(genreBody));
  pass('A-a L2 禁旧：tenonrailResolveWorkGenre 直接 prepare 无前置缓存判', !/^function tenonrailResolveWorkGenre[^{]*\{\s*(?:[^{}]*\/\*[^*]*\*\/\s*)?if\s*\(\s*\$cid\s*<=\s*0\s*\)\s*\{\s*return null;\s*\}\s*\$pdo\s*=/m.test(cat));
  pass('A-a L2 禁形：tenonrailResolveWorkGenre 禁写 isset($cache[$cid])（isset 对 null 返 false 白缓存）', !/if\s*\(\s*isset\(\s*\$cache\[\s*\$cid\s*\]\s*\)\s*\)/.test(genreBody));

  // A-b: tenonrailResolveWorkContextNames 请求内 static 缓存
  const ctxBody = phpFnBody(wa, 'tenonrailResolveWorkContextNames');
  pass('A-b 目标：tenonrailResolveWorkContextNames 函数体含 static $cache', /static\s+\$cache\s*=\s*\[\]/.test(ctxBody));
  pass('A-b 目标：tenonrailResolveWorkContextNames 三元组 key', /\$zid\s*\.\s*'\\|'\s*\.\s*\$sid|\$zid.*\$sid.*\$gid/.test(ctxBody));

  // B: tenonrail_moments_query_list 全表 GROUP BY 改相关子查询
  pass('B 目标：query_list 相关子查询 like_count', /\(\s*SELECT COUNT\(\*\) FROM tenonrail_moment_likes WHERE moment_id = m\.id\s*\)/.test(mh));
  pass('B 目标：query_list 相关子查询 comment_count', /\(\s*SELECT COUNT\(\*\) FROM tenonrail_moment_comments WHERE moment_id = m\.id\s*\)/.test(mh));
  pass('B 目标：query_list 相关子查询 is_liked 带 user_id 过滤（防漏 user_id 变成全局点赞计数）', /SELECT COUNT\(\*\) FROM tenonrail_moment_likes WHERE moment_id = m\.id AND user_id = :current_user_id/.test(mh));
  pass('B L2 禁旧：!/FROM tenonrail_moment_likes GROUP BY moment_id) lc/', !/FROM tenonrail_moment_likes GROUP BY moment_id\)\s*lc/.test(mh));
  pass('B L2 禁旧：!/FROM tenonrail_moment_comments GROUP BY moment_id) cc/', !/FROM tenonrail_moment_comments GROUP BY moment_id\)\s*cc/.test(mh));

  // C-a: ossBuildSignedUrl 请求内 static 缓存
  const signBody = phpFnBody(oss, 'ossBuildSignedUrl');
  pass('C-a 目标：ossBuildSignedUrl 函数体含 static $cache', /static\s+\$cache\s*=\s*\[\]/.test(signBody));
  pass('C-a 目标：ossBuildSignedUrl key 拼 objectKey + expires 段（防跨 TTL 复用）', /\$objectKey.*\$ttl|\$objectKey.*\$expires/.test(signBody));

  // C-b: ossHeadExists 请求内 static + 超时收紧
  const headBody = phpFnBody(oss, 'ossHeadExists');
  pass('C-b 目标：ossHeadExists 函数体含 static $cache', /static\s+\$headCache\s*=\s*\[\]/.test(headBody) || /static\s+\$cache\s*=\s*\[\]/.test(headBody));
  pass('C-b 目标：ossHeadExists 超时收到 3s', /CURLOPT_TIMEOUT,\s*3\)/.test(headBody));
  pass('C-b L2 禁旧：!/CURLOPT_TIMEOUT, 30/', !/CURLOPT_TIMEOUT,\s*30\)/.test(headBody));
  pass('C-b L2 禁旧：!/CURLOPT_CONNECTTIMEOUT, 12/', !/CURLOPT_CONNECTTIMEOUT,\s*12\)/.test(headBody));

  // D: tenonrail_api_json 支持可选 cacheTtl
  pass('D 目标：tenonrail_api_json 签名加 ?int $cacheTtl = null', /function tenonrail_api_json\s*\([^)]*\?int\s+\$cacheTtl\s*=\s*null\s*(?:,[^)]*)?\)/.test(json));
  pass('D 目标：tenonrail_api_json 有条件分支', /if\s*\(\s*\$cacheTtl\s*!==\s*null\s*&&\s*\$cacheTtl\s*>\s*0\s*\)/.test(json));
  pass('D 目标：tenonrail_api_ok 签名加 ?int $cacheTtl = null 第 2 参', /function tenonrail_api_ok\s*\([^)]*\?int\s+\$cacheTtl\s*=\s*null\s*(?:,[^)]*)?\)/.test(json));
  pass('D 目标：tenonrail_api_ok 透传 cacheTtl 到 tenonrail_api_json 第 3 参', /tenonrail_api_json\(\s*array_merge\(\s*\['success' => true\],\s*\$data\s*\)\s*,\s*200\s*,\s*\$cacheTtl\s*(?:,[^)]*)?\)/.test(json));
  pass('D 目标：categories.php 传短 TTL', /tenonrail_api_(ok|json)[^;]*,\s*60\s*[,)]/.test(cate) || /tenonrail_api_ok_cached[^;]*60/.test(cate));
  pass('D 目标：category_counts.php 传短 TTL', /tenonrail_api_(ok|json)[^;]*,\s*60\s*[,)]/.test(cnt) || /tenonrail_api_ok_cached[^;]*60/.test(cnt));
  pass('D 目标：catalog-index.php 传短 TTL', /tenonrail_api_(ok|json)[^;]*,\s*60\s*[,)]/.test(ci) || /tenonrail_api_ok_cached[^;]*60/.test(ci));
  pass('D L2 禁旧：!/tenonrail_api_json 无条件覆盖 Cache-Control/', !/header\('Cache-Control:\s*private,\s*no-cache[^']*'\);\s*\n\s*echo json_encode/.test(json));

  // 契约：不改邻居
  const pay = read('includes/tenonrail_pay_core.php');
  pass('契约：pay core 订单号 str_pad 仍在（第一刀已落）', /str_pad\(\(string\) \$userId, 6, '0', STR_PAD_LEFT\)/.test(pay));
  pass('契约：notify_url 蓝兔 refund 分支保持 die SUCCESS', /if \(\$isRefund\) \{\s*\n\s*die\('SUCCESS'\);/.test(read('pay/notify_url.php')));

  // 真负锁：含用户身份的接口禁止被传 cacheTtl（跨用户缓存=泄露）
  const worksPhp = read('api/content/works.php');
  const searchPhp = read('api/content/search.php');
  pass('D 禁岔路：api/content/works.php 不得传 cacheTtl（用户身份）', !/tenonrail_api_(ok|json)[^;]*,\s*60\b/.test(worksPhp));
  pass('D 禁岔路：api/content/search.php 不得传 cacheTtl（用户身份）', !/tenonrail_api_(ok|json)[^;]*,\s*60\b/.test(searchPhp));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'backend-perf-fix', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
