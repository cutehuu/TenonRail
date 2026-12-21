#!/usr/bin/env node
'use strict';
/**
 * 把「主树的本地 OSS 配置」注入当前进程 env（2026-11-23）
 *
 * 病（发版实红）：`assert_oss_apk` 在**快照树**里跑，而 `includes/oss-config.local.php` 被
 * `.gitignore` 忽略 ⇒ `git worktree` 不带它 ⇒ 快照里 `loadOssCfg()` 拿不到 key，
 * 报「OSS apk HEAD failed — OSS credentials missing」。凭证其实在，只是不在那棵树里。
 *
 * 为什么不把 local.php 复制进快照（SEED_FILES 那条路）：快照是临时目录、会被 prune，
 * 但「密钥多落一份盘」没有收益——这一步只需要**能鉴权**，不需要树里有那把 key 的副本。
 * 所以在编排器启动时从主树解析一次，注入 env，子进程（含快照树里的脚本）经继承拿到。
 *
 * 安全边界：
 *   - 只写 process.env，不打印、不落盘任何 key 值；
 *   - 已有 env 优先，不覆盖（宁可让调用方显式指定）；
 *   - 解析不到就如实返回失败原因，不假装成功。
 */
const fs = require('fs');
const path = require('path');

function phpAssoc(src, key) {
  const m = String(src || '').match(new RegExp("'" + key + "'\\s*=>\\s*'([^']*)'"));
  return m ? m[1] : '';
}

function readLocalOss(mainRoot) {
  const php = path.join(mainRoot, 'includes', 'oss-config.local.php');
  if (!fs.existsSync(php)) return null;
  const src = fs.readFileSync(php, 'utf8');
  return {
    access_key_id: phpAssoc(src, 'access_key_id'),
    access_key_secret: phpAssoc(src, 'access_key_secret'),
    bucket: phpAssoc(src, 'bucket'),
    endpoint: phpAssoc(src, 'endpoint'),
    public_endpoint: phpAssoc(src, 'public_endpoint'),
  };
}

/** 返回 {applied, why, vars}；vars 只报变量名，不报值。 */
function applyMainTreeOssEnv(mainRoot) {
  if (process.env.OSS_ACCESS_KEY_ID && process.env.OSS_ACCESS_KEY_SECRET) {
    return { applied: false, why: 'env 已有 OSS key（不覆盖）', vars: [] };
  }
  const cfg = readLocalOss(mainRoot);
  if (!cfg) return { applied: false, why: '主树没有 includes/oss-config.local.php', vars: [] };
  if (!cfg.access_key_id || !cfg.access_key_secret) {
    return { applied: false, why: '本地配置里解析不到 access_key_id／access_key_secret', vars: [] };
  }
  const vars = [];
  function put(k, v) {
    if (!v) return;
    process.env[k] = v;
    vars.push(k);
  }
  put('OSS_ACCESS_KEY_ID', cfg.access_key_id);
  put('OSS_ACCESS_KEY_SECRET', cfg.access_key_secret);
  put('OSS_BUCKET', cfg.bucket);
  put('OSS_ENDPOINT', cfg.endpoint);
  put('OSS_PUBLIC_ENDPOINT', cfg.public_endpoint);
  return { applied: true, why: '已从主树本地配置注入', vars: vars };
}

/**
 * 给一份「子进程 env 对象」补 OSS 变量（2026-11-23 第三次修，前两次都栽在锚点上）。
 * 为什么放在这里：`patchChildEnv()` 是**所有**子进程 env 的唯一出口——不依赖编排器启动路径、
 * 不依赖 `repoRoot()`（它会被 TENONRAIL_SHIP_READ_ROOT 指到快照树）。
 * 候选根按「最可能是主树」排：TENONRAIL_LIVE_ROOT → 当前工作目录 → 本文件上两级 → repoRoot()。
 * 只写进传入的 env 对象，不打印值、不落盘。
 */
function fillEnv(env) {
  const e = env || {};
  if (e.OSS_ACCESS_KEY_ID && e.OSS_ACCESS_KEY_SECRET) return { applied: false, why: 'env 已有 OSS key' };
  const cands = [process.env.TENONRAIL_LIVE_ROOT, process.cwd(), path.resolve(__dirname, '..', '..')].filter(Boolean);
  for (let i = 0; i < cands.length; i += 1) {
    const cfg = readLocalOss(cands[i]);
    if (!cfg || !cfg.access_key_id || !cfg.access_key_secret) continue;
    e.OSS_ACCESS_KEY_ID = cfg.access_key_id;
    e.OSS_ACCESS_KEY_SECRET = cfg.access_key_secret;
    if (cfg.bucket) e.OSS_BUCKET = cfg.bucket;
    if (cfg.endpoint) e.OSS_ENDPOINT = cfg.endpoint;
    if (cfg.public_endpoint) e.OSS_PUBLIC_ENDPOINT = cfg.public_endpoint;
    return { applied: true, why: '从 ' + cands[i] + ' 注入' };
  }
  return { applied: false, why: '候选根都没有 includes/oss-config.local.php' };
}

module.exports = { applyMainTreeOssEnv: applyMainTreeOssEnv, readLocalOss: readLocalOss, fillEnv: fillEnv };

if (require.main === module) {
  const r = applyMainTreeOssEnv(path.resolve(__dirname, '..', '..'));
  console.log('[oss-env] ' + (r.applied ? '注入成功' : '未注入') + '：' + r.why
    + (r.vars.length ? '（' + r.vars.join(',') + '）' : ''));
  process.exit(r.applied || /env 已有/.test(r.why) ? 0 : 1);
}
