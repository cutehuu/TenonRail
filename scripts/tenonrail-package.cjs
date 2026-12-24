#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const WORKFLOW = 'takeover-status';
const ENTRY = 'tenonrail-takeover.cjs';
const ENTRY_SOURCE = path.join(__dirname, 'tenonrail-takeover.cjs');
const DRAFT = 'tenonrail-draft.cjs';
const NATIVE = [DRAFT, 'tenonrail-readiness.cjs', 'tenonrail-deliver-receipt.cjs', 'tenonrail-draft-freeze-state.cjs',
  'tenonrail-project-git.cjs', 'tenonrail-ship-frozen-source.cjs'];
const REPLAY_MODULES = [...NATIVE, 'tenonrail-knife-machine.cjs', 'tenonrail-draft-check.cjs'];
const PROFILE_MODULES = [...REPLAY_MODULES, 'tenonrail-project-imaging.cjs', 'tenonrail-machine-memory.cjs', 'tenonrail-live-root.cjs'];
/* 2026-12-06：接管即完整造影，入口新增 tenonrail-project-capture.cjs，它又要 tenonrail-machine-books.cjs。
   老 v5 包不含这两件，故升 v6 单独带齐；v1-v5 仍按各自清单验签，旧包体检与回滚不受影响。 */
const CAPTURE_MODULES = [...PROFILE_MODULES, 'tenonrail-project-capture.cjs', 'tenonrail-machine-books.cjs'];
const USAGE = [
  'skill-issuer-init --create-local',
  'skill-issuer-info',
  'skill-issue <skill-source> <new-package-dir> --manifest-sha256=<approved-sha256>',
  'skill-stage <skill-source> <new-unsigned-dir>',
  'skill-build <skill-source> <new-package-dir> <private-key.pem>',
  'skill-preview|skill-health <skill-dir>',
  'skill-deploy <skill-source> <signed-skill-dir> <host-skill-dir> --dry-run|--apply',
  'skill-install|skill-rollback <signed-skill-dir> <host-skill-dir> --dry-run|--apply',
  'skill-uninstall|skill-recover <host-skill-dir> --dry-run|--apply',
  'build <version> <new-package-dir> <private-key.pem>',
  'preview <package-dir> <trusted-public-key.pem>',
  'install <package-dir> <installation-dir> <trusted-public-key.pem> <project-registry.json>',
  'health <installation-dir> <trusted-public-key.pem> <project-registry.json>',
  'rollback <version> <installation-dir> <trusted-public-key.pem> <project-registry.json>',
  'run <installation-dir> <trusted-public-key.pem> <project-registry.json> [takeover arguments]',
];

function versionOf(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(value) || value.length > 48) {
    throw Error('版本必须为三个数字段，例如 0.1.0');
  }
  return value;
}

function digest(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function keyAt(file, kind) {
  const data = fs.readFileSync(file);
  const key = kind === 'private' ? crypto.createPrivateKey(data) : crypto.createPublicKey(data);
  if (key.asymmetricKeyType !== 'ed25519') throw Error('发行密钥须为 Ed25519');
  return key;
}

function verified(dir, publicKey) {
  const document = fs.readFileSync(path.join(dir, 'manifest.json'));
  const signature = fs.readFileSync(path.join(dir, 'manifest.sig'));
  if (!crypto.verify(null, document, publicKey, signature)) throw Error('包签名无效');
  const manifest = JSON.parse(document);
  if (!['tenonrail-package.v1','tenonrail-package.v2','tenonrail-package.v3','tenonrail-package.v4','tenonrail-package.v5','tenonrail-package.v6'].includes(manifest.schema) || manifest.workflow !== WORKFLOW
      || manifest.entry !== ENTRY || manifest.minimumNodeMajor !== 18) throw Error('此执行器不支持该包');
  if (+process.versions.node.split('.')[0] < manifest.minimumNodeMajor) throw Error('Node 18 或更新版本才可运行');
  versionOf(manifest.version);
  const payload = fs.readFileSync(path.join(dir, ENTRY));
  if (digest(payload) !== manifest.sha256) throw Error('包文件摘要不符');
  const modules = new Map();
  const expected = manifest.schema === 'tenonrail-package.v6' ? CAPTURE_MODULES : manifest.schema === 'tenonrail-package.v5' ? PROFILE_MODULES : manifest.schema === 'tenonrail-package.v4' ? REPLAY_MODULES : manifest.schema === 'tenonrail-package.v3' ? NATIVE : manifest.schema === 'tenonrail-package.v2' ? [DRAFT] : [];
  for (const name of expected) {
    const bytes = fs.readFileSync(path.join(dir,name));
    if (digest(bytes) !== manifest.files?.[name]) throw Error('模块摘要不符：' + name);
    modules.set(name,bytes);
  }
  return { manifest, document, signature, payload, modules };
}

function publishDirectory(target, writeFiles) {
  if (fs.existsSync(target)) throw Error('目标已存在：' + target);
  const candidate = fs.mkdtempSync(path.join(path.dirname(target), '.tenonrail-'));
  try {
    writeFiles(candidate);
    fs.renameSync(candidate, target);
  } finally {
    if (fs.existsSync(candidate)) {
      for (const name of [ENTRY, ...CAPTURE_MODULES, 'manifest.json', 'manifest.sig']) {
        fs.rmSync(path.join(candidate, name), { force: true });
      }
      fs.rmdirSync(candidate);
    }
  }
}

function materialize(dir, bundle) {
  fs.writeFileSync(path.join(dir, ENTRY), bundle.payload);
  for (const [name,bytes] of bundle.modules) fs.writeFileSync(path.join(dir,name),bytes);
  fs.writeFileSync(path.join(dir, 'manifest.json'), bundle.document);
  fs.writeFileSync(path.join(dir, 'manifest.sig'), bundle.signature);
}

function build(version, target, privateKey) {
  const payload = fs.readFileSync(ENTRY_SOURCE);
  const modules = new Map(CAPTURE_MODULES.map(name => [name,fs.readFileSync(path.join(__dirname,'lib',name))]));
  const manifest = { schema: 'tenonrail-package.v6', files: Object.fromEntries(Array.from(modules, ([name,bytes]) => [name,digest(bytes)])), workflow: WORKFLOW, version: versionOf(version),
    entry: ENTRY, minimumNodeMajor: 18, sha256: digest(payload) };
  const document = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  const signature = crypto.sign(null, document, privateKey);
  publishDirectory(target, candidate => materialize(candidate, { payload, document, signature, modules }));
  return manifest;
}

function launch(dir, registry, args, stdio, version = '', env = process.env) {
  // 安装器已经点名登记表。新旧入口都必须使用该文件，避免继承其他工作区的项目。
  const childEnv = { ...env, TENONRAIL_PROJECTS_FILE: path.resolve(registry), TENONRAIL_PACKAGE_VERSION: version };
  childEnv.TENONRAIL_PROJECTS_FILE = childEnv.TENONRAIL_PROJECTS_FILE;
  const child = spawnSync(process.execPath, [path.join(dir, ENTRY), ...args], {
    env: childEnv, stdio, windowsHide: true,
  });
  if (child.error) throw child.error;
  return child.status ?? 1;
}

function probe(dir, registry) {
  // 首次安装和旧包回退时，宿主写入站可能不存在。只给体检子进程分配独立工作区。
  const station = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-probe-'));
  const work = path.join(station, 'work-temp');
  try {
    fs.mkdirSync(work);
    const env = { ...process.env, TENONRAIL_STATION: station };
    if (launch(dir, registry, ['--self-check'], 'pipe', '', env) !== 0)
      throw Error('安装包与项目登记表体检未通过');
  } finally {
    // 仅回收本次创建的空目录，保留异常写入供排查。
    if (fs.existsSync(work) && !fs.readdirSync(work).length) fs.rmdirSync(work);
    if (!fs.readdirSync(station).length) fs.rmdirSync(station);
  }
}

function activate(root, version) {
  const candidate = path.join(root, '.active-' + crypto.randomUUID());
  try {
    fs.writeFileSync(candidate, version + '\n', { flag: 'wx' });
    fs.renameSync(candidate, path.join(root, 'active-version'));
  } finally {
    fs.rmSync(candidate, { force: true });
  }
}

function installedVersion(root, version) {
  return path.join(root, 'releases', versionOf(version));
}

function installedBundle(root, version, key) {
  const dir = installedVersion(root, version);
  const manifest = verified(dir, key).manifest;
  if (manifest.version !== version) throw Error('已安装目录与签名中的版本不符');
  return { dir, manifest };
}

function install(source, root, key, registry) {
  const bundle = verified(source, key);
  const version = bundle.manifest.version;
  const target = installedVersion(root, version);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target)) {
    const current = verified(target, key);
    if (!current.document.equals(bundle.document)) throw Error('该版本已存在，内容不同');
    probe(target, registry);
  } else {
    publishDirectory(target, candidate => {
      materialize(candidate, bundle);
      probe(candidate, registry);
    });
  }
  activate(root, version);
  return bundle.manifest;
}

// 本机的 Skill 签发身份与机器发行私钥隔离。生成时不登记信任，不接受调用者传入的密钥路径。
// DPAPI 仅用于本机受控签发，验证任何包都不调用 PowerShell 或读取私钥。
function skillVault(mode,bytes){
  if(process.platform!=='win32'||!['create','open','probe'].includes(mode))throw Error('本机签发需要 Windows 用户保护');
  const program=[
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Security",
    "$mode='"+mode+"'",
    "$account=[Security.Principal.WindowsIdentity]::GetCurrent().User",
    "$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser",
    "$purpose=[Text.Encoding]::UTF8.GetBytes('TenonRail/Skill/Ed25519/v1')",
    "$folder=[Environment]::GetFolderPath('LocalApplicationData')",
    "if(-not [IO.Path]::IsPathRooted($folder)){throw 'no profile'}",
    "$parent=[IO.DirectoryInfo]::new($folder)",
    "while($parent){if($parent.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'link'};$parent=$parent.Parent}",
    "$homeKey=[IO.Path]::Combine($folder,'TenonRail-Skill-Issuer-1')",
    "$file=[IO.Path]::Combine($homeKey,'ed25519.dpapi')",
    "if($mode -ne 'open'){",
    "  $stream=[IO.MemoryStream]::new();[Console]::OpenStandardInput().CopyTo($stream);$plain=$stream.ToArray()",
    "  if($plain.Length -ne 48){throw 'unexpected key'}",
    "  $sealed=[Security.Cryptography.ProtectedData]::Protect($plain,$purpose,$scope)",
    "  if($mode -eq 'create'){",
    "    if(Test-Path -LiteralPath $homeKey){throw 'exists'}",
    "    $acl=[Security.AccessControl.DirectorySecurity]::new();$acl.SetAccessRuleProtection($true,$false);$acl.SetOwner($account)",
    "    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($account,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))",
    "    $null=[IO.Directory]::CreateDirectory($homeKey,$acl)",
    "    if(([IO.File]::GetAttributes($homeKey) -band [IO.FileAttributes]::ReparsePoint) -or -not (Get-Acl -LiteralPath $homeKey).AreAccessRulesProtected){throw 'unsafe directory'}",
    "    $out=[IO.File]::Open($file,'CreateNew','Write','None');try{$out.Write($sealed,0,$sealed.Length)}finally{$out.Dispose()}",
    "  }",
    "}",
    "if($mode -ne 'probe'){",
    "  foreach($name in @($homeKey,$file)){if([IO.File]::GetAttributes($name) -band [IO.FileAttributes]::ReparsePoint){throw 'link'}}",
    "  $acl=Get-Acl -LiteralPath $homeKey",
    "  if(-not $acl.AreAccessRulesProtected){throw 'unprotected directory'}",
    "  foreach($name in @($homeKey,$file)){foreach($rule in (Get-Acl -LiteralPath $name).GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){if($rule.IdentityReference.Value -ne $account.Value){throw 'unexpected identity'}}}",
    "  $sealed=[IO.File]::ReadAllBytes($file)",
    "}",
    "$raw=[Security.Cryptography.ProtectedData]::Unprotect($sealed,$purpose,$scope)",
    "try{if($raw.Length -ne 48){throw 'length'};[Console]::OpenStandardOutput().Write($raw,0,$raw.Length)}finally{[Array]::Clear($raw,0,$raw.Length)}"
  ].join('\n');
  const system='C:\\Windows';
  const p=spawnSync(system+'\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoLogo','-NonInteractive','-NoProfile','-Command',program],{
      env:{SystemRoot:system,WINDIR:system,PATH:system+'\\System32',PSModulePath:system+'\\System32\\WindowsPowerShell\\v1.0\\Modules'},
      cwd:system+'\\System32',windowsHide:true,timeout:25000,maxBuffer:16384,input:bytes||Buffer.alloc(0)});
  try{
    if(p.status!==0||p.stdout?.length!==48)throw Error('本机签发身份不可用，核对当前用户、密钥保护和目录权限，禁止覆盖重建');
    return crypto.createPrivateKey({key:p.stdout,type:'pkcs8',format:'der'});
  }finally{p.stdout?.fill(0);p.stderr?.fill(0);}
}
function initSkillIssuer(mode='create'){
  const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
  const der=privateKey.export({type:'pkcs8',format:'der'});
  try{
    const restored=skillVault(mode,der);
    if(!crypto.createPublicKey(restored).equals(publicKey))throw Error('签发身份回读不符');
    return issuerCard(publicKey);
  }finally{der.fill(0);}
}
function issuerCard(publicKey){
  const pem=publicKey.export({type:'spki',format:'pem'});
  return {purpose:'tenonrail-skill',algorithm:'Ed25519',publicKey:pem,sha256:digest(pem),trusted:false};
}

function skillIssuer() {
  const file=path.resolve(__dirname,'..','issuer-public.pem');
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if (!stat || !stat.isFile() || stat.nlink!==1 || stat.isSymbolicLink())
    throw Error('本机缺少已核准的独立验签公钥，请修复完整的 TenonRail 安装');
  return keyAt(file,'public');
}

function main(argv) {
  const [action, first, second, third, fourth] = argv;
  if (!action || action === '--help') {
    for (const line of USAGE) console.log('node scripts/tenonrail-package.cjs ' + line);
    return 0;
  }
  let manifest;
  if (action === 'skill-issuer-init' && first==='--create-local'&&argv.length===2) {
    manifest=initSkillIssuer();
  } else if (action==='skill-issuer-info'&&argv.length===1) {
    const key=crypto.createPublicKey(skillVault('open'));
    const scope=require('./lib/tenonrail-skill-deploy.cjs').localScope(skillIssuer(),key);
    manifest={...issuerCard(key),trusted:!!scope,scope};
  } else if (action==='skill-issue'&&argv.length===4&&/^--manifest-sha256=[a-f0-9]{64}$/.test(third)) {
    const issuer=require('./lib/tenonrail-skill-deploy.cjs'),primary=skillIssuer();
    const signer=skillVault('open'),scope=issuer.localScope(primary,crypto.createPublicKey(signer));
    const expected=third.slice('--manifest-sha256='.length);
    if(!scope||scope.manifest!==expected)throw Error('本次清单未列入本机技能签发范围');
    manifest={...issuer.build(path.resolve(first),path.resolve(second),signer,{primary,expected}),scope};
  } else if (action === 'skill-stage' && argv.length === 3) {
    manifest = require('./lib/tenonrail-skill-deploy.cjs').build(path.resolve(first),path.resolve(second));
  } else if (action === 'skill-build' && argv.length === 4) {
    const trusted=skillIssuer();
    let signer;
    try { signer=keyAt(third,'private'); }
    catch { throw Error('发行端未提供有效的 Ed25519 签发能力'); }
    if (!trusted.equals(crypto.createPublicKey(signer))) throw Error('签发身份与原发行公钥不符，未产生签发物');
    manifest = require('./lib/tenonrail-skill-deploy.cjs').build(path.resolve(first),path.resolve(second),signer);
  } else if (action.startsWith('skill-')) {
    manifest=require('./lib/tenonrail-skill-deploy.cjs').dispatch(argv,skillIssuer());
  } else if (action === 'build' && argv.length === 4) {
    manifest = build(first, path.resolve(second), keyAt(third, 'private'));
  } else if (action === 'preview' && argv.length === 3) {
    manifest = verified(path.resolve(first), keyAt(second, 'public')).manifest;
  } else if (action === 'install' && argv.length === 5) {
    manifest = install(path.resolve(first), path.resolve(second), keyAt(third, 'public'), fourth);
  } else if (action === 'rollback' && argv.length === 5) {
    const root = path.resolve(second);
    const previous = installedBundle(root, first, keyAt(third, 'public'));
    probe(previous.dir, fourth);
    activate(root, first);
    manifest = previous.manifest;
  } else if ((action === 'health' && argv.length === 4) || (action === 'run' && argv.length >= 4)) {
    const root = path.resolve(first);
    const version = versionOf(fs.readFileSync(path.join(root, 'active-version'), 'utf8').trim());
    const installed = installedBundle(root, version, keyAt(second, 'public'));
    if (action === 'run') return launch(installed.dir, third, argv.slice(4), 'inherit', installed.manifest.version);
    probe(installed.dir, third);
    manifest = installed.manifest;
  } else {
    throw Error('参数不完整，使用 --help 查看用法');
  }
  console.log(JSON.stringify(manifest));
  return 0;
}

// The install test exercises every file signed by build(), including files
// reached only in the separate installed process.
module.exports.sourceFiles=Object.freeze(['scripts/tenonrail-package.cjs',
  'scripts/lib/tenonrail-skill-deploy.cjs','regression/manifests/tenonrail-skill-baselines.json','scripts/tenonrail-publish.cjs',
  'scripts/tenonrail-machine-pack.cjs',
  ...[ENTRY,...CAPTURE_MODULES].map(name=>'scripts/lib/'+name)]);
if (require.main===module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error('[TenonRail] ' + error.message); process.exitCode = 2; }
}
