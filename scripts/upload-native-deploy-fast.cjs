#!/usr/bin/env node
/**
 * 鲁班锁 · Zip 极速部署：私有 SFTP 暂存 + 服务端解压
 *
 * 比逐文件上传（400+ 次连接）快一个数量级。
 */
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const { createHash, randomBytes } = require('crypto');
const path = require('path');
const os = require('os');
const https = require('https');
const { applyToProcessEnv, ensureUnpackToken, repoRoot } = require('./deploy-local-env.cjs');
const { getDeployRoot } = require('./deploy-paths.cjs');
const { zipPath, main: packZip, commitPendingDeployHashes } = require('./deploy-pack-zip.cjs');
const { assertManifestMatchesDisk } = require('./mobile-native-ota-index.cjs');
const { putFiles, remoteForFtpRel, sshExec, loadSiteDeployEnv, loadSiteReadbackEnv } = require('./deploy-sftp.cjs');
const net = require('./lib/tenonrail-net-retry.cjs');

const {
  writeUnpackConfigPhp,
  privateStagingBase,
  withUnpackIpAutoHeal,
  ensureCurrentEgressIp,
} = require('./deploy-unpack-ip.cjs');

/* SFTP handshake 超时是 11-12 那次的第一处失败。putFiles 每次新建连接（照域名重新解析），
   所以「重试」天然带一次新解析；若判定为出口 IP 变化，netRetry 会给出 pinned 地址，
   这里把它顶到 TENONRAIL_DEPLOY_HOST 上，走真实地址直连。 */
async function uploadViaSftp(localFile, relPath, env, netCtx, options = {}) {
  const remote = options.absolute ? relPath : remoteForFtpRel(env, relPath);
  const put = options.put || putFiles;
  const host = env.TENONRAIL_DEPLOY_HOST || env.XIMU_SSH_HOST || env.TENONRAIL_SSH_HOST || '';
  await net.netRetry(
    async function (ctx) {
      const e = ctx.pinned
        ? Object.assign({}, env, { TENONRAIL_DEPLOY_HOST: ctx.pinned, TENONRAIL_SSH_HOST: ctx.pinned })
        : env;
      await put(e, [{ local: localFile, remote }]);
    },
    {
      label: 'sftp put ' + relPath,
      host: host,
      attempts: 3,
      baseDelayMs: 2000,
      maxDelayMs: 20000,
      baselineIp: (netCtx && netCtx.baselineIp) || '',
    }
  );
}

function writeUnpackConfig(env, destPath) {
  return writeUnpackConfigPhp(env, destPath);
}

async function withUnpackConfig(env, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-unpack-config-'));
  try {
    const file = path.join(dir, 'tenonrail_deploy_unpack_config.php');
    writeUnpackConfig(env, file);
    return await run(file);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function quoteRemote(arg) { return "'" + String(arg).replace(/'/g, "'\\''") + "'"; }

async function installBootstrapFile(local, rel, env, netCtx) {
  const privateDir = path.posix.dirname(privateStagingBase(env));
  await ensurePrivateStaging(env, privateDir);
  const target = remoteForFtpRel(env, rel);
  const salt = randomBytes(12).toString('hex');
  const spool = path.posix.join(privateDir, 'php-' + salt);
  const staged = target + '.' + salt + '.php';
  const [qSpool, qStaged, qTarget] = [spool, staged, target].map(quoteRemote);
  const sha256 = createHash('sha256').update(fs.readFileSync(local)).digest('hex');
  await uploadViaSftp(local, spool, env, netCtx, { absolute: true });
  const cleanup = 'rm -f -- ' + qSpool + ' ' + qStaged;
  const mode = rel.endsWith('_config.php') ? '640' : '644';
  await sshExec(env, 'set -eu; umask 077; trap ' + quoteRemote(cleanup) + ' EXIT; test ! -L ' + qTarget
    + '; test ! -L ' + qSpool + '; cp -- ' + qSpool + ' ' + qStaged
    + '; test "$(sha256sum -- ' + qStaged + " | cut -d' ' -f1)" + '" = ' + sha256
    + '; chgrp www -- ' + qStaged + '; chmod ' + mode + ' -- ' + qStaged + '; mv -fT -- ' + qStaged + ' ' + qTarget);
}

async function uploadUnpackConfigOnly(env, netCtx) {
  return withUnpackConfig(env, file => installBootstrapFile(file, 'includes/tenonrail_deploy_unpack_config.php', env, netCtx));
}

async function bootstrapUnpackEndpoint(env, root, netCtx) {
  const files = ['includes/tenonrail_private_storage.php', 'includes/tenonrail_release_channel.php',
    'includes/tenonrail_native_ota_core.php', 'includes/tenonrail_native_deploy_unpack_core.php',
    'api/native-ota-manifest.php'];
  for (const rel of files) {
    if (!fs.existsSync(path.join(root, rel))) throw new Error('冻结站点解包零件缺失：' + rel);
  }
  for (const rel of files.slice(0, -1)) await installBootstrapFile(path.join(root, rel), rel, env, netCtx);
  await uploadUnpackConfigOnly(env, netCtx);
  await installBootstrapFile(path.join(root, files.at(-1)), files.at(-1), env, netCtx);
}

async function ensurePrivateStaging(env, dir, run = sshExec) {
  await run(env, 'set -eu; if [ ! -e ' + dir + ' ] && [ ! -L ' + dir + ' ]; then mkdir -m 770 -- ' + dir
    + '; chgrp www -- ' + dir + '; fi; test ! -L ' + dir + '; test "$(realpath -- ' + dir + ')" = ' + dir
    + '; test "$(stat -c %G:%a -- ' + dir + ')" = www:770');
}

async function uploadPrivatePackage(localZip, identity, env, options = {}) {
  const base = privateStagingBase(env);
  const dir = path.posix.dirname(base);
  const remote = base + '.' + identity.sha256 + '.zip';
  const io = options.io || { sshExec, putFiles };
  if (!/^[a-f0-9]{64}$/.test(identity.sha256)) throw new Error('暂存身份摘要非法');
  await ensurePrivateStaging(env, dir, io.sshExec);
  const pending = options.skipZip ? remote : remote + '.' + randomBytes(8).toString('hex') + '.partial';
  if (!options.skipZip) await uploadViaSftp(localZip, pending, env, options.netCtx, { absolute: true, put: io.putFiles });
  // 暂存及已经收口的包在同一私有目录。只有完整字节才能进入 PHP 约定的文件名。
  await io.sshExec(env, 'set -eu; test -f ' + pending + '; test ! -L ' + pending + '; chmod 640 -- ' + pending);
  const actual = await io.sshExec(env, 'sha256sum -- ' + pending);
  if (String(actual).trim().split(/\s+/)[0] !== identity.sha256) throw new Error('私有暂存实物摘要与本轮不符');
  if (!options.skipZip) await io.sshExec(env, 'set -eu; test ! -L ' + remote + '; mv -fT -- ' + pending + ' ' + remote);
}

function printUnpackReceipt(j) {
  console.log('[tenonrail] unpack ok files=' + String(j.files) + ' revision=' + j.revision
    + ' package_sha256=' + j.package_sha256);
}

async function ensureSiteTransfer(identity, io) {
  let current;
  let legacy = false;
  try { current = await io.inspect(identity); }
  catch (error) {
    if (error.code !== 'UNPACK_PROTOCOL_LEGACY') throw error;
    legacy = true;
  }
  if (current?.phase === 'active') {
    if (current.success !== true || current.package_sha256 !== identity.sha256
        || String(current.revision) !== identity.revision) throw new Error('已有站点回执与本轮包不符');
    return { receipt: current, reused: true };
  }
  const originalPending = current?.phase === 'pending' && current.package_sha256 === identity.sha256
    && String(current.revision) === identity.revision;
  if (!legacy && current?.phase !== 'unconfirmed' && !originalPending) {
    throw new Error('站点有未核对状态，保留原版本：' + (current?.phase || '缺证'));
  }
  await io.stage(identity);
  if (legacy) await io.bootstrap();
  return { receipt: await io.apply(identity), reused: false };
}

async function sendIdentifiedPackage(localZip, identity, env, options = {}) {
  const fixIp = callback => withUnpackIpAutoHeal(env, callback, e => uploadUnpackConfigOnly(e, options.netCtx));
  const done = await ensureSiteTransfer(identity, {
    inspect: request => fixIp(e => triggerUnpack(e, options.netCtx, request, 'inspect_deploy')),
    stage: request => uploadPrivatePackage(localZip, request, env, options),
    bootstrap: () => bootstrapUnpackEndpoint(env, options.sourceRoot || repoRoot, options.netCtx),
    apply: request => fixIp(e => triggerUnpack(e, options.netCtx, request)),
  });
  if (done.reused) printUnpackReceipt(done.receipt);
  return done.receipt;
}

async function identifyPackage(localZip, revision) {
  if (!/^\d{1,16}$/.test(String(revision || ''))) {
    throw new Error('服务端发布包缺少预期 OTA 修订号');
  }
  const hash = createHash('sha256');
  for await (const part of fs.createReadStream(localZip)) hash.update(part);
  return { sha256: hash.digest('hex'), revision: String(revision) };
}

function triggerUnpack(env, netCtx, identity, operation = 'unpack_deploy') {
  const token = ensureUnpackToken(env);
  const base = (env.TENONRAIL_VERIFY_BASE || require('./lib/tenonrail-project-config.cjs').get(undefined,'server.verifyBase')).replace(/\/+$/, '');
  const url = new URL(base + '/api/native-ota-manifest.php');
  const body = new URLSearchParams({ action: operation, package_sha256: identity.sha256,
    revision: identity.revision }).toString();
  console.log('[tenonrail] remote unpack -> ' + url.href);

  return net
    .httpsRetry({
      url: url.href,
      method: 'POST',
      timeoutMs: netCtx?.timeoutMs || 300000,
      label: 'unpack ' + url.hostname,
      attempts: netCtx?.attempts || 3,
      baseDelayMs: 3000,
      maxDelayMs: 30000,
      baselineIp: (netCtx && netCtx.baselineIp) || '',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body),
        'X-TenonRail-Deploy-Token': token,
        'User-Agent': 'TenonRailDeployFast/1.0',
      },
      body: body,
      /* 200 之外也要读 body：服务端把「IP 未授权」写在 JSON 里，HTTP 码可能是 200/403/401 任一 */
      acceptStatus: function () { return true; },
    })
    .then(function (res) {
      const raw = res.body;
      let j = null;
      try {
        j = JSON.parse(raw);
      } catch (eJson) {
        const err = new Error('解压 API 返回非 JSON HTTP ' + res.statusCode + ': ' + raw.slice(0, 200));
        err.httpStatus = res.statusCode >= 400 ? res.statusCode : 502;
        throw err;
      }
      if (operation === 'inspect_deploy' && j && ['pending', 'unconfirmed', 'superseded', 'divergent'].includes(j.phase)) {
        return j;
      }
      if (operation === 'inspect_deploy' && ((res.statusCode === 400 && /action=unpack_deploy/.test(String(j?.message || '')))
          || (res.statusCode === 200 && Array.isArray(j?.files) && /^\d+$/.test(String(j.revision || ''))))) {
        const legacy = new Error('旧站点尚未支持同轮读回协议');
        legacy.code = 'UNPACK_PROTOCOL_LEGACY';
        throw legacy;
      }
      if (res.statusCode !== 200 || !j.success) {
        const err = new Error((j && j.message) || ('解压失败 HTTP ' + res.statusCode));
        if (j && j.client_ip) {
          err.clientIp = String(j.client_ip);
        }
        if (j && j.message && /IP\s*未授权/.test(String(j.message))) {
          err.code = 'UNPACK_IP_DENIED';
        } else if (res.statusCode >= 400) {
          err.httpStatus = res.statusCode;
        }
        throw err;
      }
      if (Array.isArray(j.files)) {
        throw new Error('解压 API 未生效（返回了 manifest 而非解压结果），请确认站点根目录与 FTP 登录目录一致');
      }
      if (j.package_sha256 !== identity.sha256 || String(j.revision) !== identity.revision) {
        throw new Error('解包回执的发布包摘要或修订号与本轮不一致');
      }
      if (operation === 'inspect_deploy') return j;
      printUnpackReceipt(j);
      return j;
    });
}

function readExpectedOtaRevision() {
  const manifestPath = path.join(getDeployRoot(), 'deploy-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return null;
  }
  try {
    const j = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return j.ota_revision != null ? String(j.ota_revision) : null;
  } catch (e) {
    return null;
  }
}

/**
 * 上传前读 zip 内 native manifest.revision，避免 FTP 了旧包还去解压。
 *
 * 2026-11-12：原来借外部进程的 ZipFile 读条目，那台机器上它会**静默返回 null**
 * （进程被系统终止 → status≠0 → 这里返回 null → 上面的「期望号 vs 包内号」直接跳过）。
 * 一道防旧包上传的闸，失效方式居然是「不校验」，这比红更危险。
 * 改成纯 Node 解析（scripts/lib/tenonrail-zip.cjs），读不到就是真读不到。
 */
function readZipNativeRevision(localZip) {
  if (!localZip || !fs.existsSync(localZip)) return null;
  try {
    const buf = require('./lib/tenonrail-zip.cjs').readZipEntry(localZip, 'app/mobile/native/manifest.json');
    if (!buf) return null;
    const j = JSON.parse(buf.toString('utf8'));
    return j && j.revision != null ? String(j.revision) : null;
  } catch (eRead) {
    return null;
  }
}

async function uploadDeployFast(opts) {
  require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact('scripts/upload-native-deploy-fast.cjs', path.resolve(__dirname, '..'));
  opts = opts || {};
  const env = applyToProcessEnv(loadSiteDeployEnv());
  /* 发版前先对齐出口 IP。
     顺序很要紧：这一步必须在 bootstrap 上传配置**之前**，让那份 allowed_ips 直接带当前出口；
     否则就是「传了十几分钟 zip，被一句 IP 未授权退回来，补白名单再传一遍」。
     探测不到不阻塞——真断网时重试层会分型处置，这里只少一次预防。 */
  const netCtx = { baselineIp: '' };
  try {
    const egress = await net.detectEgressIp({ timeoutMs: 5000, force: true });
    netCtx.baselineIp = egress.ip || '';
    const pre = await ensureCurrentEgressIp(env, { ip: egress.ip, persist: true });
    if (pre.added) {
      console.log(
        '[tenonrail] 出口 IP ' + pre.ip + ' 不在解压白名单，已提前补录（免去传完包才被拒）' +
          (pre.evicted && pre.evicted.length ? '；腾出 ' + pre.evicted.length + ' 个旧 IP' : '')
      );
    } else if (pre.ip) {
      console.log('[tenonrail] 出口 IP ' + pre.ip + ' 已在解压白名单');
    } else {
      console.log('[tenonrail] 出口 IP 探测失败（' + (pre.error || '未知') + '）：不做白名单预检，交给重试层处置');
    }
  } catch (eIp) {
    console.log('[tenonrail] 出口 IP 预检异常（不挡发版）：' + ((eIp && eIp.message) || eIp));
  }
  const expectedRev = readExpectedOtaRevision();
  let packed = null;
  if (!opts.skipPack) {
    const deployRoot = getDeployRoot();
    const otaManifestPath = path.join(deployRoot, 'app', 'mobile', 'native', 'manifest.json');
    if (fs.existsSync(otaManifestPath)) {
      const otaManifest = JSON.parse(fs.readFileSync(otaManifestPath, 'utf8'));
      assertManifestMatchesDisk(path.join(deployRoot, 'app', 'mobile', 'native'), otaManifest, 'pre-upload');
    }
    packed = packZip();
  }
  if (packed && packed.skipped) {
    commitPendingDeployHashes();
    console.log('[tenonrail] skip ftp/unpack (delta 0 files)');
    return { skipped: true, revision: expectedRev };
  }
  const localZip = typeof zipPath === 'function' ? zipPath() : zipPath;
  if (!fs.existsSync(localZip)) {
    throw new Error('缺少 zip：' + localZip);
  }
  const zipRev = readZipNativeRevision(localZip);
  if (expectedRev && zipRev && String(zipRev) !== String(expectedRev)) {
    throw new Error(
      '上传前 zip revision 不一致：期望 ' + expectedRev + '，zip 内 ' + zipRev + '（禁止上传旧包）'
    );
  }
  if (expectedRev && !zipRev) {
    /* 网页增量包可能只含 content/*.js，不含 app/mobile/native/manifest.json。
       只要本地部署包自己的清单号与期望一致，就说明这次增量没动原生树，可以按网页增量上传。 */
    var treeManifest = path.join(getDeployRoot(), 'app', 'mobile', 'native', 'manifest.json');
    var treeRev = '';
    try {
      treeRev = String(JSON.parse(fs.readFileSync(treeManifest, 'utf8')).revision || '');
    } catch (eTree) { treeRev = ''; }
    if (!treeRev || String(treeRev) !== String(expectedRev)) {
      throw new Error('上传前读不到 zip 内 app/mobile/native/manifest.json revision');
    }
    console.log('[tenonrail] delta zip without native manifest; local pack revision=' + treeRev + ' matches expected, uploading as web delta');
  }
  if (zipRev) {
    console.log('[tenonrail] zip native revision=' + zipRev);
  }
  const identity = await identifyPackage(localZip, expectedRev);
  const stateFile = process.env.TENONRAIL_RELEASE_UPLOAD_STATE_FILE;
  const runId = process.env.TENONRAIL_RELEASE_UPLOAD_RUN_ID;
  if (stateFile || runId) {
    if (!stateFile || !runId) throw new Error('发布步骤缺状态账归属');
    require('./lib/tenonrail-deploy-state.cjs').recordUploadIdentity(identity, { file: stateFile, runId, strict: true });
  }
  const result = await sendIdentifiedPackage(localZip, identity, env, { netCtx, skipZip: opts.skipZip });
  if (!opts.skipPack) commitPendingDeployHashes();
  return result;
}

async function main() {
  try {
    await uploadDeployFast();
    console.log('[tenonrail] fast deploy upload done');
  } catch (e) {
    console.error('[tenonrail] fast deploy failed — ' + (e.message || e));
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

async function sendRetainedPackage(frozen, identity, grant) {
  require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact('scripts/upload-native-deploy-fast.cjs',frozen,
    {...process.env,...grant},[identity.revision,identity.sha256]);
  const localZip = require('./deploy-paths.cjs').getDeployZipPath(frozen);
  const manifestRev = readZipNativeRevision(localZip);
  if (manifestRev !== identity.revision) throw new Error('保留 ZIP 修订号与原轮不符');
  const actual = await identifyPackage(localZip, identity.revision);
  if (actual.sha256 !== identity.sha256) throw new Error('保留 ZIP 摘要与原轮不符');
  const env = applyToProcessEnv(loadSiteDeployEnv());
  const netCtx = { baselineIp: '' };
  try {
    const egress = await net.detectEgressIp({ timeoutMs: 5000, force: true });
    netCtx.baselineIp = egress.ip || '';
    if (netCtx.baselineIp) await ensureCurrentEgressIp(env, { ip: netCtx.baselineIp, persist: false });
  } catch (error) { console.log('[tenonrail] 原轮出口核对延后: ' + error.message); }
  return sendIdentifiedPackage(localZip, identity, env, { sourceRoot: frozen, netCtx });
}

async function inspectDeployedPackage(identity, options) {
  const env = loadSiteReadbackEnv();
  return triggerUnpack(env, options, identity, 'inspect_deploy');
}

const PUBLIC = { uploadDeployFast, identifyPackage, inspectDeployedPackage, sendRetainedPackage, ensureSiteTransfer, uploadPrivatePackage };
module.exports = PUBLIC;

/* 2026-12-03 产生端自检：反证脚本通过 transfer.xxx 调用的函数，必须在 PUBLIC 里。
   以前导出清单手写、反证引用另一处——漏一个就到发版 qa_local 才炸（uploadPrivatePackage 实证）。
   现在把'引用⊆导出'做成产出端自检，漏导出当场可见，不靠发版兜。 */
function checkExports() {
  const fsx = require('fs'), pathx = require('path');
  const proof = pathx.join(__dirname, '..', 'docs', 'wip', '_int', '_net-retry-counterproof.cjs');
  let used = [];
  try {
    const src = fsx.readFileSync(proof, 'utf8');
    const re = /transfer\.([A-Za-z_$][\w$]*)/g;
    let m;
    while ((m = re.exec(src))) if (used.indexOf(m[1]) < 0) used.push(m[1]);
  } catch (e) { return { ok: true, why: '反证脚本不在场，跳过', used: used }; }
  const missing = used.filter(function (k) { return typeof PUBLIC[k] !== 'function'; });
  return { ok: missing.length === 0, used: used, missing: missing };
}
if (require.main === module && process.argv.indexOf('--check-exports') >= 0) {
  const r = checkExports();
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
module.exports.checkExports = checkExports;
