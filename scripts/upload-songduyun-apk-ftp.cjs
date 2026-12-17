#!/usr/bin/env node
/**
 * 鲁班锁 · SFTP 上传 APK 到站点根目录（与 index.php 同级）
 *
 * 本地文件名：鲁班锁.apk
 * 远程文件名：tenonrail.apk（纯 ASCII，避免 URL 编码不一致）
 *
 * 主路径：tenonrail/tenonrail.apk → https://songdu.yun/tenonrail.apk
 * 兼容：站点根 tenonrail.apk → https://<server.host>/tenonrail.apk
 */

const fs = require('fs');
const path = require('path');
const { loadDeployLocalEnv, applyToProcessEnv, repoRoot } = require('./deploy-local-env.cjs');
const { putFiles, remoteForFtpRel, remoteForSiteApk, remoteForBrandApk, sshExec } = require('./deploy-sftp.cjs');

const APK_LOCAL_NAME = '鲁班锁.apk';
const APK_REMOTE_NAME = 'tenonrail.apk';
/* --apk=<路径>：仓库根那份被别的进程占着（Windows EBUSY）时，直接传 dist/ 同一个实物。
   不管传哪一份，PUT 前都按**包内**版号核一次（2026-11-19 事故：文件名写 698、实物是 696）。 */
const apkArg = (process.argv.find(function (a) { return a.indexOf('--apk=') === 0; }) || '').slice(6).replace(/^"|"$/g, '');
const localApk = apkArg ? path.resolve(repoRoot, apkArg) : path.join(repoRoot, APK_LOCAL_NAME);

// The optional name lives next to the verified, versioned site artifact.
// Never re-upload over the existing alias or ask SFTP to change its owner/group.
async function publishChineseAlias(env, versioned, expected, exec=sshExec) {
  const target=remoteForFtpRel(env,APK_LOCAL_NAME);
  if (!Number.isSafeInteger(expected?.code) || expected.code<=0 ||
      versioned!==remoteForFtpRel(env,'tenonrail-'+expected.code+'.apk')) throw Error('中文名来源与版本化实体不一致');
  const result=await publishSiteApk(env,versioned,target,expected,{replace:true,publicMode:true},exec);
  const check=['set -eu',matchesApk('matches',expected),'target='+quoteRemote(target),
    'matches "$target"', 'test -r "$target"', 'test "$(stat -c %a -- "$target")" = 644',
    'printf "verified\\n"'].join('\n');
  if ((await exec(env,check)).trim()!=='verified') throw Error('中文名 APK 缺摘要及可读性凭据');
  return result;
}

// 原轮补齐只允许原子创建缺失的站点文件。
const quoteRemote = text => "'" + String(text).replace(/'/g, "'\\''") + "'";

function matchesApk(name, expected) {
  if (!/^[a-f0-9]{64}$/.test(expected?.sha256 || '') ||
      !Number.isSafeInteger(expected?.bytes) || expected.bytes <= 0) throw Error('兼容 APK 缺本轮实物身份');
  return name + '() { test -f "$1" && test ! -L "$1" && test "$(wc -c < "$1")" -eq ' + expected.bytes +
    ' && test "$(sha256sum -- "$1" | cut -d\' \' -f1)" = ' + expected.sha256 + '; }';
}

function siteApkCopyCommand(source, target, expected, {replace=false, pendingDir='', previous, publicMode=false} = {}) {
  if (source === target) throw Error('站点 APK 目的地与来源重合');
  /* 2026-12-05：recovery 临时文件默认仍建在目标同目录（保 compatCopyCommand 原语义）。
     publishStagedApk 传入本轮 staging folder（受控账号有写权），避免站点根 mktemp 被拒。
     replace 分支用 mv -fT 落目标，跨目录同文件系统 rename 成立，不需硬链接同目录。 */
  const pending = path.posix.join(pendingDir || path.posix.dirname(target), '.tenonrail-apk-recovery.XXXXXXXX');
  return [
    'set -eu',
    'umask 077',
    'source=' + quoteRemote(source),
    'target=' + quoteRemote(target),
    matchesApk('matches', expected),
    ...(previous ? [matchesApk('matches_previous', previous)] : []),
    'if matches "$target"'+(publicMode?' && test "$(stat -c %a -- "$target")" = 644':'')+'; then printf "present\\n"; exit 0; fi',
    replace ? 'if [ -e "$target" ]; then test -f "$target"; fi' : 'test ! -e "$target"',
    'test ! -L "$target"',
    'matches "$source"',
    'tmp=$(mktemp -- ' + quoteRemote(pending) + ')',
    "trap 'rm -f -- \"$tmp\"' EXIT",
    'cp -- "$source" "$tmp"',
    'matches "$tmp"',
    'matches "$source"',
    'chmod 644 -- "$tmp"',
    // 硬链接在同一目录原子创建，目标已经出现时不覆盖。
    replace ? (previous ? 'matches_previous "$target"; ' : 'test ! -L "$target"; ')
      + 'mv -fT -- "$tmp" "$target"; printf "installed\\n"'
      : 'if ln -T -- "$tmp" "$target" 2>/dev/null; then printf "installed\\n"; elif matches "$target"; then printf "present\\n"; else exit 7; fi',
  ].join('\n');
}

function compatCopyCommand(env,expected,options) {
  return siteApkCopyCommand(remoteForBrandApk(env),remoteForSiteApk(env),expected,options);
}

/* ── 2026-12-06 B+ 稳定指针 ──────────────────────────────────────────
   stable pointer / immutable artifact：私有区写版本化文件 + 原子切符号链接。
   source = 本轮 staging 里已校验的 APK；link = 私有区稳定指针（tenonrail.apk）；
   versioned = 版本化实体（tenonrail-<code>.apk，不可变）。
   全程只写私有区（受控账号可写），绝不碰 Web 根（站根 URL 由 nginx alias 指向 link）。 */
function bplusPublishCommand(source, link, versioned, expected, previous) {
  if (!versioned || versioned === link) throw Error('B+ 版本化文件名与链接重合');
  if (!/\.apk$/.test(String(versioned)) || !/\.apk$/.test(String(link))) throw Error('B+ 目的地不是 .apk');
  if (previous && (!Number.isSafeInteger(previous.code) || previous.code <= 0 || previous.code >= expected.code)) {
    throw Error('B+ 旧指针版本无效');
  }
  const previousName = previous && 'tenonrail-' + previous.code + '.apk';
  return [
    'set -eu',
    'umask 077',
    'source=' + quoteRemote(source),
    'link=' + quoteRemote(link),
    'versioned=' + quoteRemote(versioned),
    matchesApk('matches', expected),
    ...(previous ? [matchesApk('matches_previous', previous)] : []),
    'case "$versioned" in */../*|*/.??*) exit 9;; esac',
    'matches "$source"',
    'chmod 644 -- "$source"',
    'if test ! -e "$versioned" && test ! -L "$versioned"; then ln -T -- "$source" "$versioned" || matches "$versioned"; fi',
    'matches "$versioned"',
    ...(previous ? [
      'if test "$(readlink -- "$link")" = "$(basename "$versioned")"; then printf "installed\\n"; exit 0; fi',
    ] : []),
    'tmp=$(mktemp -- "$(dirname "$versioned")/.tenonrail-link.XXXXXXXX")',
    "trap 'rm -f -- \"$tmp\"' EXIT",
    // mktemp 建出的是普通空文件；不删占位直接 ln -s 必报 File exists（2026-12-06 apk_upload 红）。
    'rm -f -- "$tmp"',                                // 名字占住后清掉占位文件，再建软链接
    'ln -s -- "$(basename "$versioned")" "$tmp"',    // 链接先建在临时名
    ...(previous ? [
      'test "$(readlink -- "$link")" = ' + quoteRemote(previousName),
      'matches_previous "$(dirname "$versioned")"/' + quoteRemote(previousName),
    ] : []),
    'mv -fT -- "$tmp" "$link"',                      // 原子切稳定指针（只写私有区）
    'printf "installed\\n"',
  ].join('\n');
}

async function publishBplus(env, local, expected, io = {sshExec, putFiles}, previous) {
  const deploy = remoteForBrandApk(env).replace(/\/tenonrail\.apk$/, '');
  if (!Number.isSafeInteger(expected.code) || expected.code <= 0) throw Error('B+ 缺本轮 versionCode');
  const link = deploy + '/' + APK_REMOTE_NAME;
  const versioned = deploy + '/tenonrail-' + expected.code + '.apk';
  const actual = await apkFileIdentity(local);
  if (!actual.bytes || actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256) {
    throw Error('B+ APK 与本轮记录不同');
  }
  /* 复用现有 staging：PUT 到私有区临时目录（受控账号可写），再在服务器内部落版本化+切链。 */
  const template = path.posix.join(deploy, '.tenonrail-apk-input.XXXXXXXX');
  const folder = String((await io.sshExec(env, 'umask 077; mktemp -d -- ' + quoteRemote(template))).trim());
  if (path.posix.dirname(folder) !== deploy || !/^\.tenonrail-apk-input\.[a-zA-Z0-9]{8}$/.test(path.posix.basename(folder))) {
    throw Error('B+ staging 目录不属于本轮私有区');
  }
  const source = path.posix.join(folder, 'app-release.apk');
  try {
    await io.putFiles(env, [{local, remote: source}]);
    const outcome = String((await io.sshExec(env, bplusPublishCommand(source, link, versioned, expected, previous))).trim()).split(/\r?\n/).pop();
    if (outcome !== 'installed') throw Error('B+ 稳定指针未落：' + outcome);
    return { link, versioned, outcome };
  } finally {
    try { await io.sshExec(env, 'rm -f -- ' + quoteRemote(source) + '; rmdir -- ' + quoteRemote(folder)); }
    catch (error) { console.warn('[tenonrail] B+ staging 待清理：' + error.message); }
  }
}

async function publishSiteApk(env,source,target,expected,options,exec = sshExec) {
  const outcome = (await exec(env,siteApkCopyCommand(source,target,expected,options))).trim();
  if (!['present','installed'].includes(outcome)) throw Error('站点没有确认兼容 APK');
  return outcome;
}

/* 本轮 staging folder 由 publishStagedApk 建立，受控账号有写权。
   把它作为 recovery 临时文件落点传下去，站点根 target 不再需要写权。 */
function withPendingDir(options, folder) {
  return Object.assign({}, options || {}, { pendingDir: folder });
}

async function copyCompatApk(env,expected,options) {
  return publishSiteApk(env,remoteForBrandApk(env),remoteForSiteApk(env),expected,options);
}

async function apkFileIdentity(local) {
  const hash = require('node:crypto').createHash('sha256');
  let bytes = 0;
  for await (const part of fs.createReadStream(local)) { hash.update(part); bytes += part.length; }
  return {bytes,sha256:hash.digest('hex')};
}

async function restoreFrozenApk(env, frozen, expected, destination, io) {
  const rel = expected.rel;
  if (typeof rel !== 'string' || !/^(?:app-release|鲁班锁-(?:官方|商店|应用宝|OPPO|VIVO|荣耀|华为|小米)-[0-9]+(?:\.[0-9]+)*)\.apk$/.test(rel)) {
    throw Error('冻结 APK 的原轮文件名不符');
  }
  return publishStagedApk(env,path.join(frozen,'dist',rel),expected,[destination],{},io).then(results=>results[0]);
}

async function publishStagedApk(env, local, expected, destinations, options = {}, io = {sshExec,putFiles}) {
  const actual = await apkFileIdentity(local);
  if (!actual.bytes || actual.bytes !== expected?.bytes || actual.sha256 !== expected?.sha256) {
    throw Error('冻结 APK 与本轮记录不同');
  }
  if (!destinations.length || new Set(destinations).size !== destinations.length) throw Error('站点包目的地为空或重复');
  const parent = path.posix.dirname(destinations[0]);
  const template = path.posix.join(parent,'.tenonrail-apk-input.XXXXXXXX');
  const folder = (await io.sshExec(env,'umask 077; mktemp -d -- '+quoteRemote(template))).trim();
  if (path.posix.dirname(folder) !== parent || !/^\.tenonrail-apk-input\.[a-zA-Z0-9]{8}$/.test(path.posix.basename(folder))) {
    throw Error('站点返回的 APK 临时目录不属于本轮目的地');
  }
  const source = path.posix.join(folder,'app-release.apk');
  try {
    await io.putFiles(env,[{local,remote:source}]);
    const results = [];
    const siteOptions = withPendingDir(options, folder);
    for (const target of destinations) {
      const previous = options.previousByDestination?.get(target);
      results.push(await publishSiteApk(env, source, target, expected, {...siteOptions, previous}, io.sshExec));
    }
    return results;
  } finally {
    try { await io.sshExec(env,'rm -f -- '+quoteRemote(source)+'; rmdir -- '+quoteRemote(folder)); }
    catch (error) { console.warn('[tenonrail] APK 临时目录待清理：'+error.message); }
  }
}

async function restoreRetainedSiteApk(frozen, request, key, grant) {
  const expected = request.targets.find(target => target.key === key);
  const scope = [key,String(request.code),expected?.sha256 || ''];
  require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact('scripts/upload-tenonrail-apk-ftp.cjs',frozen,
    {...process.env,...grant},scope);
  const env = applyToProcessEnv(loadDeployLocalEnv());
  if (key === 'site:compat') return copyCompatApk(env,expected);
  if (key === 'site:official') return restoreFrozenApk(env,frozen,{...expected,rel:'app-release.apk'},remoteForBrandApk(env));
  const platform = require('./upload-tenonrail-apk-oss.cjs').platformSiteApk(key);
  if (!platform) throw Error('站点 APK 目的地不在原轮可补齐范围');
  return restoreFrozenApk(env,frozen,expected,remoteForFtpRel(env,platform.file));
}

async function restoreRetainedSiteRelease(frozen, request, previous, grant, checkBaseline) {
  const official = request.targets.find(item => item.key === 'site:official');
  const oldOfficial = previous.get('site:official');
  const scope = ['site:release', String(request.code), official?.sha256 || '', oldOfficial?.sha256 || ''];
  require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact('scripts/upload-tenonrail-apk-ftp.cjs', frozen,
    {...process.env, ...grant}, scope);
  const env = loadDeployLocalEnv();
  const {platformSiteApk} = require('./upload-tenonrail-apk-oss.cjs');
  const groups = new Map();
  const previousByDestination = new Map();
  for (const item of request.targets) {
    const platform = platformSiteApk(item.key);
    if (!platform) continue;
    const prior = previous.get(item.key);
    if (!prior || !/^鲁班锁-(?:官方|商店|应用宝|OPPO|VIVO|荣耀|华为|小米)-[\d.]+\.apk$/.test(item.rel)) {
      throw Error('站点厂商包缺原轮身份或已验旧包：' + item.key);
    }
    const remote = remoteForFtpRel(env, platform.file);
    previousByDestination.set(remote, prior);
    const group = groups.get(item.sha256) || {item, destinations:[]};
    group.destinations.push(remote);
    groups.set(item.sha256, group);
  }
  for (const {item, destinations} of groups.values()) {
    await checkBaseline();
    await publishStagedApk(env, path.join(frozen, 'dist', item.rel), item, destinations,
      {replace:true, previousByDestination});
  }
  await checkBaseline();
  return publishBplus(env, path.join(frozen, 'dist', 'app-release.apk'), {...official, code:request.code},
    {sshExec, putFiles}, oldOfficial);
}

async function main() {
  require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact('scripts/upload-tenonrail-apk-ftp.cjs', path.resolve(__dirname, '..'));
  const env = applyToProcessEnv(loadDeployLocalEnv());
  if (!fs.existsSync(localApk)) {
    console.error('[tenonrail] 缺少 ' + localApk + ' — 请先 npm run ship:apk');
    process.exit(1);
  }
  const stat = fs.statSync(localApk);
  const real = require('./assert-shipped-apk.cjs').readApkBadging(localApk);
  const verSrcEarly = fs.readFileSync(path.join(repoRoot, 'includes', 'tenonrail_app_version.php'), 'utf8');
  const wantCode = parseInt((/'version_code'\s*=>\s*(\d+)/.exec(verSrcEarly) || [0, '0'])[1], 10) || 0;
  if (!wantCode || real.versionCode !== wantCode) {
    console.error('[tenonrail] 拒传：' + path.basename(localApk) + ' 包内 versionCode=' + real.versionCode +
      '（v' + real.versionName + '）≠ 目标 ' + wantCode + '。文件名写新版、装进去是旧版，红点永远消不掉。');
    process.exit(1);
  }
  console.log('[tenonrail] B+ 稳定指针：本地 ' + path.basename(localApk) + ' (包内 v' + real.versionName + ' / ' + real.versionCode + ')');
  console.log('[tenonrail] size: ' + (stat.size / 1024 / 1024).toFixed(2) + ' MB');

  const official = await apkFileIdentity(localApk);
  official.code = real.versionCode;
  const known = fs.readFileSync(path.join(repoRoot,'dist','app-release.apk.sha256'),'utf8').trim().split(/\s+/)[0];
  if (official.sha256 !== known || official.bytes !== stat.size) throw Error('官方 APK 与本轮边车不同');
  /* B+：brand URL 与站点根 URL 都指向私有区同一符号链接 → 版本化实体。
     发布只写私有区版本化文件 + 原子切链接，全程不碰 Web 根。 */
  const brandLink = await publishBplus(env, localApk, official);
  console.log('[tenonrail] B+ 版本化实体 ' + brandLink.versioned);
  console.log('[tenonrail] B+ 稳定指针 ' + brandLink.link + ' → https://songdu.yun/' + APK_REMOTE_NAME
    + ' + 站点根 alias（root 半需已就位）');

  console.log('[tenonrail] optional utf-8 remote name -> ' + remoteForFtpRel(env, APK_LOCAL_NAME));
  try {
    const outcome=await publishChineseAlias(env,brandLink.versioned,official);
    console.log('[tenonrail] 中文名 APK 已核对 '+outcome+' '+official.sha256+' '+official.bytes+' bytes');
  } catch (error) {
    console.warn('[WARN] 中文名备用 APK 未完成同版核对 '+require('./lib/tenonrail-redact.cjs').redact(error.message));
  }

  const verSrc = fs.readFileSync(path.join(repoRoot, 'includes', 'tenonrail_app_version.php'), 'utf8');
  const codeMatch = verSrc.match(/'version_code'\s*=>\s*(\d+)/);
  const code = codeMatch ? parseInt(codeMatch[1], 10) : 0;
  const storeLocal = path.join(repoRoot, 'dist', '鲁班锁-商店-' + code + '.apk');
  if (!code || !fs.existsSync(storeLocal)) {
    console.log('[tenonrail] store apk skipped — missing dist/鲁班锁-商店-' + code + '.apk');
    return;
  }
  const storeRemote = remoteForFtpRel(env, 'tenonrail-store.apk');

  /* 2026-11-19 刀 C（拍板 3、9）：七平台包逐个上传到 tenonrail/ 下，按 ASCII slug 命名
     （本地 dist 用中文名「鲁班锁-{平台}-{versionName}.apk」，服务器用 slug——中文 URL 在
     微信/部分浏览器里编码不一致，实测会 404）。下载页与 App 里的七颗钮直接指向这七个地址，
     少传一个那颗钮就是死链，所以缺包必须红，不许静默跳过。 */
  const nameMatch = verSrc.match(/'version_name'\s*=>\s*'([^']+)'/);
  const verName = nameMatch ? nameMatch[1] : '';
  const platforms = [
    ['官方', 'official'],
    ['应用宝', 'tencent'],
    ['OPPO', 'oppo'],
    ['VIVO', 'vivo'],
    ['荣耀', 'honor'],
    ['华为', 'huawei'],
    ['小米', 'xiaomi']
  ];
  /* 2026-11-19 主人指路：五个厂商包是同一个 generic 构建，内容逐字节相同——
     传五遍纯浪费 88MB 上传量。改成按内容哈希分组：每组只传第一份，
     组内其余在服务器上 cp（远端磁盘复制，不占带宽）。不重复的包照常单独传。
     复制完再逐个 HEAD 验，保证「省带宽」不等于「少一份实物」。 */
  const entries = [{label:'商店兼容',local:storeLocal,remote:storeRemote}].concat(platforms.map(([label,slug])=>({
    label, local:path.join(repoRoot,'dist','鲁班锁-'+label+'-'+verName+'.apk'),
    remote:remoteForFtpRel(env,'tenonrail-'+slug+'.apk'),
  })));
  const groups = new Map();
  for (const entry of entries) {
    const actual = await apkFileIdentity(entry.local);
    const sha = fs.readFileSync(entry.local+'.sha256','utf8').trim().split(/\s+/)[0];
    if (actual.sha256 !== sha) throw Error('站点 APK 与本轮边车不同：'+entry.label);
    const prior = groups.get(sha);
    if (prior) prior.destinations.push(entry.remote);
    else groups.set(sha,{local:entry.local,expected:actual,destinations:[entry.remote]});
  }
  for (const group of groups.values()) {
    await publishStagedApk(env,group.local,group.expected,group.destinations,{replace:true});
    console.log('[tenonrail] 站点 APK 已按本轮实物发布 '+group.destinations.join('、'));
  }
}

/* B+ 自证：命令里绝不写 Web 根、版本化不可覆盖、指针原子切换。
   2026-12-06 产生端自证——不靠事后发版红才发现写错路径。 */
function selfCheck() {
  const checks = [];
  const ck = (n, ok) => checks.push([n, !!ok]);
  const exp = {bytes: 24000000, sha256: 'a'.repeat(64), code: 777};
  const cmd = bplusPublishCommand('/private/in/app-release.apk', '/private/tenonrail.apk', '/private/tenonrail-777.apk', exp);
  ck('B+ 不写 Web 根（无站点根路径）', !/\/(?:songduke\.com)\/tenonrail\.apk/.test(cmd) && !/remoteForSiteApk/.test(cmd));
  ck('B+ 版本化文件不可覆盖，重复发布仅认可同摘要',
    /ln -T -- "\$source" "\$versioned" \|\| matches "\$versioned"/.test(cmd) && !/cp .*"\$versioned"/.test(cmd));
  ck('B+ 原子切链接（mv -fT 到 link）', /mv -fT -- "\$tmp" "\$link"/.test(cmd));
  // 2026-12-06 盲区：六条全绿仍红在 ln -s 撞 mktemp 占位。锁住「先清占位再建链接」。
  ck('B+ mktemp 占位先清再建链（否则 ln -s 撞 File exists）', /\nrm -f -- "\$tmp"\nln -s -- /.test(cmd));
  ck('B+ 实体+摘要双核', /matches "\$versioned"/.test(cmd) && /sha256sum/.test(cmd));
  ck('B+ 目录穿越被拒', /exit 9/.test(cmd));
  const old = {bytes:24000001, sha256:'b'.repeat(64), code:776};
  const resumed = bplusPublishCommand('/private/in/app-release.apk', '/private/tenonrail.apk', '/private/tenonrail-777.apk', exp, old);
  ck('原轮续传切指针前核对旧指向及旧包字节',
    resumed.includes('test "$(readlink -- "$link")" = \'tenonrail-776.apk\'\nmatches_previous ')
    && resumed.indexOf('matches_previous "$(dirname "$versioned")"') < resumed.indexOf('mv -fT -- "$tmp" "$link"'));
  const vendor = siteApkCopyCommand('/private/in/app-release.apk', '/private/tenonrail-xiaomi.apk', exp, {replace:true, previous:old});
  ck('原轮续传仅在旧厂商包摘要仍一致时更新',
    vendor.includes(old.sha256) && vendor.includes('matches_previous "$target"; mv -fT -- "$tmp" "$target"'));
  let bad = false;
  try { bplusPublishCommand('a','b','b',exp); } catch (e) { bad = true; }
  ck('B+ 链接与实体重合被拒', bad);
  return {ok: checks.every(x => x[1]), checks};
}
if (require.main===module && process.argv.includes('--self-check')) {
  const r = selfCheck();
  r.checks.forEach(([n,ok]) => console.log((ok?'[OK] ':'[FAIL] ')+n));
  process.exit(r.ok ? 0 : 1);
}

module.exports = { publishChineseAlias, compatCopyCommand, siteApkCopyCommand, bplusPublishCommand, publishBplus, restoreRetainedSiteApk, restoreRetainedSiteRelease, restoreFrozenApk, publishStagedApk, selfCheck };

if (require.main === module) main().catch((e) => {
  console.error('[tenonrail] apk upload failed — ' + ((e && e.message) || e));
  process.exit(1);
});
