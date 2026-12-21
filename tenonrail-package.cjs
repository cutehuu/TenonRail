#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const WORKFLOW = 'takeover-status';
const ENTRY = 'tenonrail-takeover.cjs';
const ENTRY_SOURCE = path.join(__dirname, 'lib', ENTRY);
const DRAFT = 'tenonrail-draft.cjs';
const NATIVE = [DRAFT, 'tenonrail-readiness.cjs', 'tenonrail-deliver-receipt.cjs', 'tenonrail-draft-freeze-state.cjs',
  'tenonrail-project-git.cjs', 'tenonrail-ship-frozen-source.cjs'];
const REPLAY_MODULES = [...NATIVE, 'tenonrail-knife-machine.cjs', 'tenonrail-draft-check.cjs'];
const PROFILE_MODULES = [...REPLAY_MODULES, 'tenonrail-project-imaging.cjs', 'tenonrail-machine-memory.cjs', 'tenonrail-live-root.cjs'];
const USAGE = [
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
  if (!['tenonrail-package.v1','tenonrail-package.v2','tenonrail-package.v3','tenonrail-package.v4','tenonrail-package.v5'].includes(manifest.schema) || manifest.workflow !== WORKFLOW
      || manifest.entry !== ENTRY || manifest.minimumNodeMajor !== 18) throw Error('此执行器不支持该包');
  if (+process.versions.node.split('.')[0] < manifest.minimumNodeMajor) throw Error('Node 18 或更新版本才可运行');
  versionOf(manifest.version);
  const payload = fs.readFileSync(path.join(dir, ENTRY));
  if (digest(payload) !== manifest.sha256) throw Error('包文件摘要不符');
  const modules = new Map();
  const expected = manifest.schema === 'tenonrail-package.v5' ? PROFILE_MODULES : manifest.schema === 'tenonrail-package.v4' ? REPLAY_MODULES : manifest.schema === 'tenonrail-package.v3' ? NATIVE : manifest.schema === 'tenonrail-package.v2' ? [DRAFT] : [];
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
      for (const name of [ENTRY, ...PROFILE_MODULES, 'manifest.json', 'manifest.sig']) {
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
  const modules = new Map(PROFILE_MODULES.map(name => [name,fs.readFileSync(path.join(__dirname,'lib',name))]));
  const manifest = { schema: 'tenonrail-package.v5', files: Object.fromEntries(Array.from(modules, ([name,bytes]) => [name,digest(bytes)])), workflow: WORKFLOW, version: versionOf(version),
    entry: ENTRY, minimumNodeMajor: 18, sha256: digest(payload) };
  const document = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  const signature = crypto.sign(null, document, privateKey);
  publishDirectory(target, candidate => materialize(candidate, { payload, document, signature, modules }));
  return manifest;
}

function launch(dir, registry, args, stdio, version = '') {
  const child = spawnSync(process.execPath, [path.join(dir, ENTRY), ...args], {
    env: { ...process.env, TENONRAIL_PROJECTS_FILE: path.resolve(registry), TENONRAIL_PACKAGE_VERSION: version }, stdio, windowsHide: true,
  });
  if (child.error) throw child.error;
  return child.status ?? 1;
}

function probe(dir, registry) {
  if (launch(dir, registry, ['--self-check'], 'pipe') !== 0) throw Error('安装包与项目登记表体检未通过');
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

function main(argv) {
  const [action, first, second, third, fourth] = argv;
  if (!action || action === '--help') {
    for (const line of USAGE) console.log('node scripts/tenonrail-package.cjs ' + line);
    return 0;
  }
  let manifest;
  if (action === 'build' && argv.length === 4) {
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

try { process.exitCode = main(process.argv.slice(2)); }
catch (error) { console.error('[TenonRail] ' + error.message); process.exitCode = 2; }
