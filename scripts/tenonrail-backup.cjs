#!/usr/bin/env node
/**
 * 鲁班锁备份：git bundle + docs 归档 + 站点库 dump + 加密 + 上传服务器/OSS + 轮转。
 * 用法：node scripts/tenonrail-backup.cjs [--build] [--db-only] [--server] [--oss] [--all] [--keep 8]
 * 默认 --all；保留最近 keep 份（本地/服务器；OSS 按本地索引轮转）。
 * 密钥：~/.tenonrail-backup-key（不入库、不上传）。
 * 服务器：/root/songduke-backup/tenonrail（web 根之外）；OSS：backup/your-project/。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { execFileSync, spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const WORK_ROOT = require('node:path').join(require('node:os').homedir(), '.tenonrail-backup-work');
const KEY_FILE = require('node:path').join(require('node:os').homedir(), '.tenonrail-backup-key');
const DB_SIDECAR = require('node:path').join(require('node:os').homedir(), '.tenonrail-backup-db.json');
const OSS_INDEX = require('node:path').join(require('node:os').homedir(), '.tenonrail-backup-oss-index.json');
const REMOTE_DIR = process.env.TENONRAIL_BACKUP_REMOTE_DIR || 'backup/tenonrail'; // 公开版不内置服务器绝对路径
const { resolveMysql } = require('./tenonrail-db-drill.cjs');

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
}
function sha256(file) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(file));
  return h.digest('hex');
}
function key() {
  if (!fs.existsSync(KEY_FILE)) {
    const k = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(KEY_FILE, k + '\n', { mode: 0o600 });
    console.log('[backup] 已生成密钥：' + KEY_FILE + '（请复制到密码管理器；丢失则备份不可解）');
  }
  return KEY_FILE;
}
function tarBin() {
  const gitTar = 'C:/Program Files/Git/usr/bin/tar.exe';
  if (fs.existsSync(gitTar)) return gitTar;
  return 'tar';
}
function tarArgs(rest) {
  const bin = tarBin();
  if (/Git[\\/]usr[\\/]bin[\\/]tar/i.test(bin)) return ['--force-local'].concat(rest);
  return rest;
}
function run(cmd, args, opts) {
  execFileSync(cmd, args, Object.assign({ cwd: ROOT, stdio: 'inherit' }, opts || {}));
}
function loadDbSidecar() {
  if (!fs.existsSync(DB_SIDECAR)) {
    throw new Error('缺库备份凭据：' + DB_SIDECAR + '（host/port/user/password/dbname，不入库）');
  }
  const cfg = JSON.parse(fs.readFileSync(DB_SIDECAR, 'utf8'));
  const host = String(cfg.host || '');
  const port = String(cfg.port || '3306');
  const user = String(cfg.user || '');
  const password = String(cfg.password || '');
  const dbname = String(cfg.dbname || '');
  if (!host || !user || !password || !dbname) throw new Error('库备份凭据缺 host/user/password/dbname');
  return { host: host, port: port, user: user, password: password, dbname: dbname };
}
function dumpSiteSql(dest) {
  const cfg = loadDbSidecar();
  const found = resolveMysql('mysqldump', {});
  if (!found.bin) throw new Error('mysqldump 三档全空（TENONRAIL_MYSQL → .tools/mysql → PATH）');
  const env = Object.assign({}, process.env, { MYSQL_PWD: cfg.password });
  const args = ['-h', cfg.host, '-P', cfg.port, '-u', cfg.user, '--single-transaction', '--quick', cfg.dbname];
  const r = spawnSync(found.bin, args, { encoding: 'utf8', env: env, maxBuffer: 64 * 1024 * 1024 });
  if (!r || r.status !== 0) {
    throw new Error('mysqldump 失败 exit=' + String(r && r.status) + ' ' + String((r && r.stderr) || '').split(/\r?\n/)[0]);
  }
  const text = String(r.stdout || '');
  if (!/CREATE TABLE `yp`/.test(text) || !/CREATE TABLE `ypf`/.test(text)) {
    throw new Error('站点 dump 里没有 yp / ypf 两张表');
  }
  fs.writeFileSync(dest, text, 'utf8');
  fs.writeFileSync(dest + '.sha256', sha256(dest) + '  ' + path.basename(dest) + '\n');
  return { bytes: fs.statSync(dest).size, sum: sha256(dest), dbname: cfg.dbname, runtime: found.version };
}
function build() {
  const s = stamp();
  const work = path.join(WORK_ROOT, s);
  fs.mkdirSync(work, { recursive: true });
  const bundle = path.join(work, 'repo.bundle');
  const docsTar = path.join(work, 'docs.tar.gz');
  const dbSql = path.join(work, 'db.sql');
  const manifest = path.join(work, 'MANIFEST.txt');
  const payload = path.join(work, 'payload.tar');
  const enc = path.join(work, 'tenonrail-backup-' + s + '.tar.gpg');
  console.log('[backup] db.sql -> ' + dbSql);
  const dbMeta = dumpSiteSql(dbSql);
  console.log('[backup] git bundle --all -> ' + bundle);
  run('git', ['bundle', 'create', bundle, '--all']);
  console.log('[backup] docs.tar.gz -> ' + docsTar);
  run(tarBin(), tarArgs(['-czf', docsTar, 'docs']), { cwd: ROOT });
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
  fs.writeFileSync(manifest, [
    'time=' + new Date().toISOString(),
    'head=' + head,
    'repo=' + ROOT,
    'bundle.bytes=' + fs.statSync(bundle).size,
    'docs.tar.gz.bytes=' + fs.statSync(docsTar).size,
    'db.sql.bytes=' + dbMeta.bytes,
    'db.sql.sha256=' + dbMeta.sum,
    'db.runtime=' + dbMeta.runtime,
    'bundle.sha256=' + sha256(bundle),
    'docs.tar.gz.sha256=' + sha256(docsTar),
    '',
    '## git status --porcelain',
    status,
  ].join('\n'));
  run(tarBin(), tarArgs(['-cf', payload, '-C', work, 'repo.bundle', 'docs.tar.gz', 'db.sql', 'MANIFEST.txt']));
  console.log('[backup] encrypt -> ' + enc);
  run('gpg', ['--batch', '--yes', '--pinentry-mode', 'loopback', '--symmetric', '--cipher-algo', 'AES256', '--passphrase-file', key(), '--output', enc, payload]);
  const sum = sha256(enc);
  fs.writeFileSync(enc + '.sha256', sum + '  ' + path.basename(enc) + '\n');
  fs.rmSync(bundle, { force: true });
  fs.rmSync(docsTar, { force: true });
  fs.rmSync(dbSql, { force: true });
  fs.rmSync(dbSql + '.sha256', { force: true });
  fs.rmSync(payload, { force: true });
  fs.rmSync(manifest, { force: true });
  console.log('[backup] built ' + enc + ' ' + fs.statSync(enc).size + 'B sha256=' + sum);
  return { s: s, dir: work, file: enc, sum: sum };
}
async function uploadServer(item) {
  const sftp = require('./deploy-sftp.cjs');
  const name = path.basename(item.file);
  await sftp.withSftp(null, async (client) => {
    function mkdirp(dir) {
      const parts = String(dir).split('/').filter(Boolean);
      let cur = '';
      return parts.reduce((p, seg) => p.then(() => new Promise((resolve) => {
        cur += '/' + seg;
        client.mkdir(cur, () => resolve());
      })), Promise.resolve());
    }
    await mkdirp(REMOTE_DIR);
    await sftp.sftpPut(client, item.file, REMOTE_DIR + '/' + name);
    await sftp.sftpPut(client, item.file + '.sha256', REMOTE_DIR + '/' + name + '.sha256');
    await new Promise((resolve) => client.chmod(REMOTE_DIR + '/' + name, 0o600, () => resolve()));
    const st = await new Promise((resolve, reject) => client.stat(REMOTE_DIR + '/' + name, (e, v) => e ? reject(e) : resolve(v)));
    console.log('[backup] server ok ' + REMOTE_DIR + '/' + name + ' ' + st.size + 'B');
  });
}
async function uploadOss(item) {
  const oss = require('./upload-tenonrail-apk-oss.cjs');
  const cfg = oss.loadOssCfg();
  const name = path.basename(item.file);
  const key = 'backup/your-project/' + name;
  await oss.putFile(cfg, key, item.file, 'application/octet-stream');
  await oss.putFile(cfg, key + '.sha256', item.file + '.sha256', 'text/plain');
  const idx = fs.existsSync(OSS_INDEX) ? JSON.parse(fs.readFileSync(OSS_INDEX, 'utf8')) : { keys: [] };
  if (!Array.isArray(idx.keys)) idx.keys = [];
  if (idx.keys.indexOf(key) < 0) idx.keys.push(key);
  fs.writeFileSync(OSS_INDEX, JSON.stringify(idx, null, 2) + '\n');
  console.log('[backup] oss ok ' + key);
}
function pruneLocal(keep) {
  const dirs = fs.existsSync(WORK_ROOT)
    ? fs.readdirSync(WORK_ROOT).filter((d) => fs.existsSync(path.join(WORK_ROOT, d, 'tenonrail-backup-' + d + '.tar.gpg')))
    : [];
  dirs.sort();
  const old = dirs.slice(0, Math.max(0, dirs.length - keep));
  old.forEach((d) => { fs.rmSync(path.join(WORK_ROOT, d), { recursive: true, force: true }); console.log('[backup] local prune ' + d); });
  return dirs.length - old.length;
}
async function pruneServer(keep) {
  const sftp = require('./deploy-sftp.cjs');
  await sftp.withSftp(null, (client) => new Promise((resolve, reject) => {
    client.readdir(REMOTE_DIR, (err, list) => {
      if (err) { reject(err); return; }
      const names = (list || []).map((x) => x.filename).filter((n) => /^tenonrail-backup-.*\.tar\.gpg$/.test(n)).sort();
      const old = names.slice(0, Math.max(0, names.length - keep));
      if (!old.length) { resolve(); return; }
      Promise.all(old.map((n) => new Promise((res) => {
        client.unlink(REMOTE_DIR + '/' + n, () => client.unlink(REMOTE_DIR + '/' + n + '.sha256', () => res()));
      }))).then(() => { old.forEach((n) => console.log('[backup] server prune ' + n)); resolve(); });
    });
  }));
}
function ossDelete(cfg, key) {
  const oss = require('./upload-tenonrail-apk-oss.cjs');
  const date = oss.gmtNow();
  const stringToSign = 'DELETE\n\n\n' + date + '\n/' + cfg.bucket + '/' + key;
  const auth = 'OSS ' + cfg.id + ':' + crypto.createHmac('sha1', cfg.secret).update(stringToSign).digest('base64');
  const u = new URL(oss.publicUrl(cfg, key));
  return new Promise((resolve, reject) => {
    const req = https.request({ hostname: u.hostname, path: u.pathname, method: 'DELETE', timeout: 60000, headers: { Date: date, Authorization: auth } }, (res) => {
      res.resume();
      res.on('end', () => {
        if ([200, 204, 404].indexOf(res.statusCode) >= 0) resolve(res.statusCode);
        else reject(new Error('OSS DELETE HTTP ' + res.statusCode));
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('OSS DELETE timeout')); });
    req.end();
  });
}
async function pruneOss(keep) {
  if (!fs.existsSync(OSS_INDEX)) return;
  const idx = JSON.parse(fs.readFileSync(OSS_INDEX, 'utf8'));
  const keys = (idx.keys || []).slice().sort();
  const old = keys.slice(0, Math.max(0, keys.length - keep));
  if (!old.length) return;
  const oss = require('./upload-tenonrail-apk-oss.cjs');
  const cfg = oss.loadOssCfg();
  for (const k of old) {
    await ossDelete(cfg, k);
    await ossDelete(cfg, k + '.sha256');
    console.log('[backup] oss prune ' + k);
  }
  idx.keys = keys.slice(old.length);
  fs.writeFileSync(OSS_INDEX, JSON.stringify(idx, null, 2) + '\n');
}
(async function main() {
  const args = process.argv.slice(2);
  if (args.indexOf('--db-only') >= 0) {
    const dest = path.join(WORK_ROOT, 'db-only', 'db.sql');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const meta = dumpSiteSql(dest);
    console.log('[backup] db-only bytes=' + meta.bytes + ' sha256=' + meta.sum);
    process.exit(0);
  }
  const all = !args.length || args.indexOf('--all') >= 0;
  const doBuild = all || args.indexOf('--build') >= 0;
  const doServer = all || args.indexOf('--server') >= 0;
  const doOss = all || args.indexOf('--oss') >= 0;
  const ki = args.indexOf('--keep');
  const keep = Math.max(1, ki >= 0 ? parseInt(args[ki + 1], 10) || 8 : 8);
  const item = doBuild ? build() : null;
  if (!item) throw new Error('未构建；请用 --build/--all');
  let bad = 0;
  let serverOk = false;
  let ossOk = false;
  if (doServer) {
    try { await uploadServer(item); serverOk = true; } catch (e) { bad++; console.error('[backup] server FAIL ' + (e.message || e)); }
  }
  if (doOss) {
    try { await uploadOss(item); ossOk = true; } catch (e) { bad++; console.error('[backup] oss FAIL ' + (e.message || e)); }
  }
  if (serverOk) { try { await pruneServer(keep); } catch (e) { console.error('[backup] server prune FAIL ' + (e.message || e)); } }
  if (ossOk) { try { await pruneOss(keep); } catch (e) { console.error('[backup] oss prune FAIL ' + (e.message || e)); } }
  if (serverOk || ossOk) pruneLocal(keep);
  console.log('[backup] done file=' + item.file + ' sha256=' + item.sum + ' keep=' + keep + (bad ? ' FAIL=' + bad : ' both-ok'));
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('[backup] FAIL ' + (e.stack || e)); process.exit(1); });
