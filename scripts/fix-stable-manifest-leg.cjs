#!/usr/bin/env node
/**
 * 鲁班锁 · 把 stable 静态清单的频道腿指针改回 native-stable（一次性回补）
 *
 * 为什么要有这一件（11-02 回滚腿读数）：promote 是整棵树字节拷贝，落盘那份 stable 清单里
 * 留着 latest 目录的 bundle_base 与 zip_url；请求腿每次现算所以看着是对的，静态读法就指着
 * 「latest 目录剪枝必删」的那条路径。PHP 侧新加的 retarget 只作用在下一次晋升，
 * 而「晋升」＝转正式版本＝站长手动，本刀不许碰 ⇒ 现存这份得单独修一次。
 *
 * 只动站点腿两个字段（bundle_base / zip_url）；*_oss 那两条在落盘那份里是已签名的地址，
 * 换路径不改签名＝签名必失配返 403，OSS 前缀的问题另账（OSS-MIRROR-READABLE），本刀不碰签名。
 * revision、min_shell_code、号段、成员清单一字不碰，也不写频道指针。
 * 上传走 deploy-sftp 的 putFiles（唯一官方通道），不新建第二条上传路径、不手搓 scp/curl。
 *
 * 用法：node scripts/fix-stable-manifest-leg.cjs [--dry] [--from=<本地清单文件>]
 */
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const path = require('path');
const https = require('https');
const { repoRoot } = require('./deploy-local-env.cjs');
const { putFiles, remoteForFtpRel, loadSiteDeployEnv } = require('./deploy-sftp.cjs');

const STABLE_REL = 'app/mobile/native-stable/manifest.json';
const LATEST_SEG = '/app/mobile/native/';
const STABLE_SEG = '/app/mobile/native-stable/';
// 只改站点腿那两个字段。*_oss 那两条在落盘那份里是**已签名**的地址（带 OSSAccessKeyId/Expires/Signature），
// 换路径不改签名＝签名必失配返 403；OSS 腿的前缀问题归 OSS-MIRROR-READABLE 那条账，本刀不碰签名。
const URL_KEYS = ['bundle_base', 'zip_url'];

function toStableLeg(value) {
  return String(value).split(LATEST_SEG).join(STABLE_SEG);
}

/** 纯函数：给套件离线核用（与 PHP 那颗 retarget 同两条替换规则） */
function patchStableManifest(raw) {
  let data;
  try {
    data = JSON.parse(String(raw));
  } catch (eParse) {
    return { ok: false, changed: 0, data: null, why: 'stable 清单非 JSON' };
  }
  if (!data || typeof data !== 'object') {
    return { ok: false, changed: 0, data: null, why: 'stable 清单不是对象' };
  }
  const before = JSON.stringify(data);
  let changed = 0;
  URL_KEYS.forEach(function (k) {
    if (typeof data[k] !== 'string') return;
    const next = toStableLeg(data[k]);
    if (next !== data[k]) {
      data[k] = next;
      changed += 1;
    }
  });
  if (!changed) {
    return { ok: true, changed: 0, data: data, why: '已在 stable 腿' };
  }
  return {
    ok: true,
    changed: changed,
    data: data,
    text: JSON.stringify(data, null, 2) + '\n',
    before: before,
    why: 'ok',
  };
}

function fetchStable(url) {
  return new Promise(function (resolve, reject) {
    https.get(url, { timeout: 30000, headers: { 'User-Agent': 'tenonrail-stable-leg-fix/1.0' } }, function (res) {
      let body = '';
      res.on('data', function (c) { body += c; });
      res.on('end', function () { resolve({ status: res.statusCode, body: body }); });
    }).on('error', reject).on('timeout', function () { reject(new Error('读 stable 清单超时')); });
  });
}

async function main() {
  const dry = process.argv.includes('--dry');
  const fromArg = (process.argv.filter(function (a) { return a.startsWith('--from='); })[0] || '').slice(7);
  const base = (process.env.SDY_VERIFY_BASE || require('./lib/tenonrail-project-config.cjs').get(undefined,'server.verifyBase')).replace(/\/+$/, '');
  let raw;
  if (fromArg) {
    raw = fs.readFileSync(path.resolve(fromArg), 'utf8');
    console.log('[sample-project] 从本地文件取清单：' + fromArg);
  } else {
    const r = await fetchStable(base + '/app/mobile/native-stable/manifest.json');
    if (r.status < 200 || r.status >= 300) throw new Error('读线上 stable 清单 HTTP ' + r.status);
    raw = r.body;
    console.log('[sample-project] 从线上取到 stable 清单 ' + Buffer.byteLength(raw) + 'B');
  }
  const patched = patchStableManifest(raw);
  if (!patched.ok) throw new Error(patched.why);
  if (!patched.changed) {
    console.log('[sample-project] stable 清单已在 stable 腿，无需回写');
    return;
  }
  console.log('[sample-project] 待改字段 ' + patched.changed + ' 处：');
  URL_KEYS.forEach(function (k) { console.log('  ' + k + ' → ' + String(patched.data[k]).slice(0, 110)); });
  console.log('  revision 保持 ' + String(patched.data.revision) + '（不切频道、不动号段）');
  if (dry) {
    console.log('[sample-project] --dry：不落盘不上传');
    return;
  }
  const tmp = path.join(repoRoot, 'dist', 'stable-manifest-leg-fix.json');
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  fs.writeFileSync(tmp, patched.text, 'utf8');
  const env = loadSiteDeployEnv();
  await putFiles(env, [{ local: tmp, remote: remoteForFtpRel(env, STABLE_REL) }]);
  console.log('[sample-project] 已走 putFiles 官方通道回写 ' + STABLE_REL);
  fs.unlinkSync(tmp);
  const after = await fetchStable(base + '/' + STABLE_REL + '?t=' + Date.now());
  const check = patchStableManifest(after.body);
  console.log('[sample-project] 回读核账：HTTP=' + after.status + ' 仍待改字段=' + check.changed);
  if (check.changed) process.exit(1);
}

if (require.main === module) {
  main().catch(function (e) {
    console.error('[sample-project] stable 清单频道腿修复失败 — ' + ((e && e.message) || e));
    process.exit(1);
  });
}

module.exports = { patchStableManifest, toStableLeg, STABLE_REL, URL_KEYS, LATEST_SEG, STABLE_SEG };
