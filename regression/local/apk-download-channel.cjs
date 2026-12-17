'use strict';
/**
 * 判据：APK 下载通道（2026-11-24 主人令「确保所有 APK 的下载都是 OSS，确认了就略过，不确认就解决」）
 *
 * 网页按钮在取回频道地址之前保持禁用。这里核对 content/ 和 download/ 的静态字面，
 * 版本接口和浏览器实际选址由 apk-oss-download 行为套件验证。
 *   ① 静态 APK 链接来自准确的 OSS 主机或已有登记的客户端兼容地址；
 *   ② 声明的通道必须带理由与文件清单；
 *   ③ 声明里的 count 必须与现网实际条数一致（多了少了都红——防“悄悄把下载换回来”）；
 *   ④ 新增非 OSS 链接而未声明 ⇒ 当场红。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const MANIFEST = path.join(ROOT, 'regression', 'manifests', 'apk-download-channel.json');

function apkHrefs() {
  const out = [];
  const walk = function (dir) {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    ents.forEach(function (e) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walk(p); return; }
      if (!/\.(php|html|js|json)$/.test(e.name)) return;
      const rel = path.relative(ROOT, p).replace(/\\/g, '/');
      let src = '';
      try { src = fs.readFileSync(p, 'utf8'); } catch (e2) { return; }
      const re = /https?:\/\/[^\s'"<>()]+\.apk[^\s'"<>()]*/g;
      let m;
      while ((m = re.exec(src))) out.push({ file: rel, url: m[0] });
    });
  };
  for (const directory of ['content','download']) walk(path.join(ROOT,directory));
  return out;
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  let man = { allowNonOss: [], ossHostPattern: 'aliyuncs\\.com' };
  try { man = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch (e) { /* 用默认 */ }
  const ossRe = new RegExp(man.ossHostPattern || 'aliyuncs\\.com', 'i');
  const hrefs = apkHrefs();

  pass('① content/ 与 download/ 下能扫到 APK 链接（不是空跑）', hrefs.length > 0, hrefs.length + ' 条');

  const unclassified = [];
  const byDecl = {};
  hrefs.forEach(function (h) {
    let address;
    try { address = new URL(h.url); } catch (error) { unclassified.push(h.file + ' 地址无效'); return; }
    if (address.protocol === 'https:' && ossRe.test(address.hostname) && address.pathname.startsWith('/apk/')) return;
    const decl = (man.allowNonOss || []).find(d => address.protocol === 'https:' && d.host === address.host
      && address.pathname === d.pathPrefix && (d.files || []).includes(h.file));
    if (!decl) unclassified.push(h.file + ' ' + address.host + address.pathname);
    else byDecl[decl.host + (decl.pathPrefix || '')] = (byDecl[decl.host + (decl.pathPrefix || '')] || 0) + 1;
  });

  pass('② 非 OSS 链接必须已声明通道（新增未声明 ⇒ 红）', unclassified.length === 0, unclassified.slice(0, 4).join(' | '));

  const badReason = (man.allowNonOss || []).filter(function (d) {
    return !d.reason || String(d.reason).length < 20 || !(d.files || []).length;
  });
  pass('③ 声明的通道都写了理由与文件清单', badReason.length === 0,
    badReason.map(function (d) { return d.host; }).join(','));

  const countBad = (man.allowNonOss || []).filter(function (d) {
    const k = d.host + (d.pathPrefix || '');
    return d.count != null && (byDecl[k] || 0) !== d.count;
  });
  pass('④ 声明里的条数与现网一致（多了少了都红）', countBad.length === 0,
    countBad.map(function (d) { return d.host + ' 表 ' + d.count + ' 现 ' + (byDecl[d.host + (d.pathPrefix || '')] || 0); }).join(' | '));

  /* 2026-11-24 主人：七包必须全走 OSS。模板里的站点 href 只是兜底 ⇒ 每条声明都要点名
     「运行时由谁覆盖成 OSS」，并且那个文件里确实在读 OSS 字段（否则等于悄悄退回慢链）。 */
  const noOverride = [];
  const weakOverride = [];
  (man.allowNonOss || []).forEach(function (d) {
    if (!d.requiresOverride) { noOverride.push(d.pathPrefix || d.host); return; }
    let src = '';
    try { src = fs.readFileSync(path.join(ROOT, d.requiresOverride), 'utf8'); } catch (e) { src = ''; }
    /* 官方／App 门读 apk_url_oss；六厂商读 apk_vendors_oss（按声明里给的覆盖者文件判断）。 */
    const isVendor = /tenonrail-(tencent|oppo|vivo|honor|huawei|xiaomi)\.apk$/.test(String(d.pathPrefix || ''));
    const need = isVendor ? 'apk_vendors_oss' : 'apk_url_oss';
    if (!src || src.indexOf(need) < 0) weakOverride.push((d.pathPrefix || d.host) + ' 缺 ' + need);
  });
  pass('通道白名单只允许真实 OSS 域名', ossRe.test('oss.example.com')
    && ossRe.test('oss-cn-hangzhou.aliyuncs.com') && !ossRe.test('oss.example.com.example.test')
    && !ossRe.test('example.test/aliyuncs.com') && !ossRe.test('example.test'));
  pass('⑤ 站点兜底必须写明运行时覆盖者', noOverride.length === 0, noOverride.slice(0, 4).join(','));
  pass('⑤b 覆盖者里真的在读 OSS 字段（否则等于没覆盖）', weakOverride.length === 0, weakOverride.slice(0, 4).join(','));

  /* L2 反锁（还 s6-impact 欠账的同类写法）：两处绝不允许——
     ① 声明里出现空理由（空理由等于没声明）；
     ② 把 OSS 判定放宽成"任何主机都算"（那这条判据就废了）。 */
  const manSrc = fs.readFileSync(MANIFEST, 'utf8');
  pass('L2 声明里不许出现空理由', !/"reason": ""[\s\S]{0,40}/.test(manSrc));
  pass('L2 不许把 OSS 判定放宽成任何主机', !/ossRe\.test\(h\.url\) \|\| true[\s\S]{0,40}/.test(fs.readFileSync(__filename, 'utf8')));

  return { name: 'local/apk-download-channel', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/apk-download-channel', run: suite, apkHrefs: apkHrefs };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
