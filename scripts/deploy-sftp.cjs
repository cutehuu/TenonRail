/**
 * 站点上传通道（SFTP 主用）：FTP 21 已退为 fast 发版的应急回退，其余上传一律走这里。
 * 读取本项目的 TENONRAIL_DEPLOY_HOST/USER/KEY。仅私钥登录。
 */
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const path = require('path');
const { Client, utils } = require(path.join('<PROJECT_HOME>/scripts/.deploy-tools/node_modules', 'ssh2'));
const { loadDeployLocalEnv } = require('./deploy-local-env.cjs');
const projectConfig = require('./lib/tenonrail-project-config.cjs');

function siteIdentityError(reason) {
  const error = new Error('[站点部署身份] ' + reason);
  error.code = 'SITE_DEPLOY_IDENTITY';
  return error;
}

function loadSiteReadbackEnv() {
  let env;
  try {
    env = loadDeployLocalEnv();
  } catch (error) {
    throw siteIdentityError('受控账号无法读取鲁班锁部署配置');
  }
  if (!env.TENONRAIL_DEPLOY_UNPACK_TOKEN) throw siteIdentityError('缺少鲁班锁解包认证配置');
  siteRoot(env);
  const verifyBase = String(projectConfig.opt(undefined, 'server.verifyBase') || ('https://' + TENONRAIL_HOST + '/tenonrail')).replace(/\/+$/, '');
  if (env.TENONRAIL_VERIFY_BASE && env.TENONRAIL_VERIFY_BASE.replace(/\/+$/, '') !== verifyBase) {
    throw siteIdentityError('线上核验地址与项目登记不一致');
  }
  return env;
}

function assertSiteSftpIdentity(env) {
  const fields = ['TENONRAIL_DEPLOY_HOST', 'TENONRAIL_DEPLOY_USER', 'TENONRAIL_DEPLOY_KEY'];
  const missing = fields.filter(field => !env[field]);
  if (missing.length) throw siteIdentityError('缺少项目 SFTP 字段 ' + missing.join('、'));
  const port = env.TENONRAIL_DEPLOY_PORT || '22';
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw siteIdentityError('项目 SFTP 端口无效');
  }
  if (!path.isAbsolute(env.TENONRAIL_DEPLOY_KEY)) throw siteIdentityError('项目 SFTP 私钥引用须为绝对路径');
  const privateKey = readIdentityKey(env.TENONRAIL_DEPLOY_KEY);
  const parsed = utils.parseKey(privateKey);
  const key = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!key?.isPrivateKey?.()) {
    throw siteIdentityError('项目 SFTP 私钥格式不能用于当前服务认证');
  }
}

function readIdentityKey(file) {
  try { return fs.readFileSync(file); }
  catch (error) {
    const missing = error.code === 'ENOENT' || error.code === 'ENOTDIR';
    throw siteIdentityError(missing ? 'SFTP 私钥引用不存在' : '受控账号无法读取 SFTP 私钥');
  }
}

function loadSiteDeployEnv() {
  const env = loadSiteReadbackEnv();
  assertSiteSftpIdentity(env);
  return env;
}

function sshOpts(env = loadDeployLocalEnv()) {
  siteRoot(env);
  const {TENONRAIL_DEPLOY_HOST: host, TENONRAIL_DEPLOY_USER: username, TENONRAIL_DEPLOY_KEY: keyPath} = env;
  const port = Number(env.TENONRAIL_DEPLOY_PORT || 22);
  if (!host || !username || !keyPath || !path.isAbsolute(keyPath)) throw siteIdentityError('SFTP 缺少项目地址、用户或绝对私钥引用');
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw siteIdentityError('项目 SFTP 端口无效');
  const privateKey = readIdentityKey(keyPath);
  // 不可同时传 password：ssh2 先试密码后试公钥，root 为 prohibit-password，每次密码尝试都会记 Failed password 触发 fail2ban
  return { host, port, username, privateKey, readyTimeout: 20000 };
}

function siteRoot(env) {
  env = env || loadDeployLocalEnv();
  const expected = String(projectConfig.opt(undefined, 'server.deployPath') || ('/www/wwwroot/' + TENONRAIL_HOST + '/tenonrail')).replace(/\/+$/, '');
  const deploy = String(env.TENONRAIL_DEPLOY_PATH || expected).replace(/\/+$/, '');
  if (deploy !== expected) throw siteIdentityError('物理部署目录与项目登记不一致');
  const parent = deploy.replace(/\/tenonrail$/, '');
  return { deploy, parent: parent || ('/www/wwwroot/' + TENONRAIL_HOST) };
}

function remoteForFtpRel(env, relPath) {
  const { deploy } = siteRoot(env);
  return deploy + '/' + String(relPath || '').replace(/^\/+/, '').replace(/\\/g, '/');
}

function remoteForSiteApk(env) {
  return siteRoot(env).parent + '/tenonrail.apk';
}

/** songdu.yun 站点根 = tenonrail 目录，包放这里才能 https://songdu.yun/tenonrail.apk */
function remoteForBrandApk(env) {
  return siteRoot(env).deploy + '/tenonrail.apk';
}

function sshExec(env, command) {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    conn
      .on('ready', () => {
        conn.exec(command, (err, stream) => {
          if (err) {
            conn.end();
            reject(err);
            return;
          }
          let out = '';
          stream.on('data', (d) => {
            out += d.toString();
          });
          stream.stderr.on('data', (d) => {
            out += d.toString();
          });
          stream.on('close', (code, signal) => {
            const status = require('./lib/tenonrail-exit-codes.cjs').childExit(code, signal);
            conn.end();
            if (status !== 0) {
              reject(new Error('ssh exit ' + status + ' ' + out));
              return;
            }
            resolve(out);
          });
        });
      })
      .on('error', reject)
      .connect(sshOpts(env));
  });
}

async function copySiteApkToBrand(env) {
  env = env || loadDeployLocalEnv();
  const src = remoteForSiteApk(env);
  const dst = remoteForBrandApk(env);
  // 远程路径来自部署配置，拼进 shell 前必须引用——复用本文件的 shellQuote（与其它命令一致），防命令拼接。
  const qSrc = shellQuote(src), qDst = shellQuote(dst);
  const out = await sshExec(env, 'cp -f ' + qSrc + ' ' + qDst + ' && ls -l ' + qSrc + ' ' + qDst);
  console.log('[tenonrail] apk copied to brand host\n' + String(out || '').trim());
  return out;
}

function withSftp(env, fn) {
  const opts = sshOpts(env);
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let opened = false;
    const timeout = setTimeout(() => {
      reject(new Error('SFTP 子系统连接超时'));
      conn.destroy();
    }, opts.readyTimeout * 2);
    function failed(error) {
      clearTimeout(timeout);
      reject(error);
    }
    conn
      .on('ready', () => {
        conn.sftp((err, sftp) => {
          if (err) {
            failed(err);
            conn.end();
            return;
          }
          opened = true;
          clearTimeout(timeout);
          Promise.resolve().then(() => fn(sftp, conn)).then(resolve, reject).finally(() => conn.end());
        });
      })
      .on('close', () => {
        if (!opened) failed(new Error('SFTP 子系统尚未连接便关闭'));
      })
      .on('error', failed);
    try { conn.connect(opts); }
    catch (error) { failed(error); }
  });
}

async function verifySiteSftpAccess(env = loadSiteDeployEnv(), connect = withSftp, exec = sshExec) {
  /* 2026-12-10（治根）：这里原来是裸 await connect()，站点不可达时 ssh2 在进程内无限等——
     实测发版入口挂死：无子进程、CPU≈0、无日志、不写 .deploy-state（两轮都卡在这）。
     探针必须有超时：超时按站点身份错误退出，让发版链快速停下并报清因，而不是静默挂住。 */
  const deploy = shellQuote(siteRoot(env).deploy);
  let timer = null;
  const timeout = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      const e = new Error('站点 SFTP 连接超时（20s）：网络不通或站点不可达');
      e.code = 'SITE_DEPLOY_IDENTITY';
      reject(e);
    }, 20000);
  });
  async function checkDirectory() {
    try {
      await exec(env, 'test -d ' + deploy + ' && test -x ' + deploy + ' && test -w ' + deploy
        + ' && test "$(realpath -- ' + deploy + ')" = ' + deploy);
    }
    catch (error) { throw siteIdentityError('部署账号无法写入项目站点目录 ' + siteRoot(env).deploy); }
  }
  try { await Promise.race([Promise.all([connect(env, () => undefined), checkDirectory()]), timeout]); }
  catch (error) {
    if (error.code === 'SITE_DEPLOY_IDENTITY') throw error;
    const authentication = error.level === 'client-authentication';
    throw siteIdentityError(authentication ? '站点未接受项目 SFTP 身份' : '站点 SFTP 只读连接失败');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function sftpPut(sftp, localFile, remoteAbs) {
  return new Promise((resolve, reject) => {
    sftp.fastPut(localFile, remoteAbs, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function sftpMkdirp(sftp, remoteDir, knownDirs) {
  const dirs = String(remoteDir || '/')
    .split('/')
    .filter(Boolean)
    .reduce((acc, seg) => acc.concat((acc.length ? acc[acc.length - 1] : '') + '/' + seg), []);
  const created = [];
  return dirs
    .reduce(
      (chain, dir) =>
        chain.then(() => {
          if (knownDirs && knownDirs.has(dir)) return null;
          return new Promise((resolve) => {
            sftp.mkdir(dir, (err) => {
              if (!err) created.push(dir);
              if (knownDirs) knownDirs.add(dir);
              resolve();
            });
          });
        }),
      Promise.resolve()
    )
    .then(() => created);
}

function sftpUnlink(sftp, remoteAbs) {
  return new Promise((resolve, reject) => {
    sftp.unlink(remoteAbs, (err) => (err ? reject(err) : resolve()));
  });
}

function sftpGet(sftp, remoteAbs, localFile) {
  return new Promise((resolve, reject) => {
    sftp.fastGet(remoteAbs, localFile, (err) => (err ? reject(err) : resolve()));
  });
}

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

const SECRET_FILE = /\.local\.(?:php|env)$/i;

/** SFTP 以 root 登录，新文件属主是 root；不改成 www 会让 FTP 账号（www）以后覆盖时报 553。
 *  `*.local.php|env` 是密钥配置，保持 640，不要放宽成全局可读。 */
async function chownWww(env, remoteAbsList) {
  const list = (remoteAbsList || []).filter(Boolean);
  if (!list.length) return;
  const secrets = list.filter((p) => SECRET_FILE.test(p));
  const normal = list.filter((p) => !SECRET_FILE.test(p));
  if (normal.length) {
    const args = normal.map(shellQuote).join(' ');
    await sshExec(env, 'chgrp www ' + args + ' && chmod 664 ' + args);
  }
  if (secrets.length) {
    const args = secrets.map(shellQuote).join(' ');
    await sshExec(env, 'chgrp www ' + args + ' && chmod 640 ' + args);
  }
}

async function putFiles(env, items) {
  env = env || loadDeployLocalEnv();
  const done = [];
  const newDirs = [];
  const knownDirs = new Set();
  await withSftp(env, async (sftp) => {
    for (const item of items) {
      if (!item || !item.local || !item.remote) continue;
      if (!fs.existsSync(item.local)) {
        throw new Error('SFTP 本地文件不存在: ' + item.local);
      }
      console.log('[tenonrail] sftp put -> ' + item.remote);
      const made = await sftpMkdirp(sftp, path.posix.dirname(item.remote), knownDirs);
      made.forEach((dir) => {
        if (newDirs.indexOf(dir) === -1) newDirs.push(dir);
      });
      await sftpPut(sftp, item.local, item.remote);
      done.push(item.remote);
    }
  });
  await chownWww(env, done);
  if (newDirs.length) {
    const args = newDirs.map(shellQuote).join(' ');
    await sshExec(env, 'chgrp www ' + args + ' && chmod 775 ' + args);
  }
}

async function deleteFiles(env, remotes) {
  env = env || loadDeployLocalEnv();
  await withSftp(env, async (sftp) => {
    for (const remote of remotes || []) {
      console.log('[tenonrail] sftp rm -> ' + remote);
      await sftpUnlink(sftp, remote);
    }
  });
}

async function getFile(env, remoteAbs, localFile) {
  env = env || loadDeployLocalEnv();
  fs.mkdirSync(path.dirname(localFile), { recursive: true });
  await withSftp(env, async (sftp) => {
    await sftpGet(sftp, remoteAbs, localFile);
  });
}

module.exports = {
  loadSiteReadbackEnv,
  loadSiteDeployEnv,
  assertSiteSftpIdentity,
  verifySiteSftpAccess,
  sshOpts,
  sshExec,
  siteRoot,
  remoteForFtpRel,
  remoteForSiteApk,
  remoteForBrandApk,
  copySiteApkToBrand,
  withSftp,
  sftpPut,
  putFiles,
  deleteFiles,
  getFile,
  chownWww,
};
