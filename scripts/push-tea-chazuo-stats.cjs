#!/usr/bin/env node
/**
 * 把茶座 user-stats / user-ranking 推到线上（删 30 天前明细前必须先改茶座读日表）。
 */
'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();

const fs = require('fs');
const path = require('path');
const { Client } = require(path.join('<PROJECT_HOME>/scripts/.deploy-tools/node_modules', 'ssh2'));

function loadEnv(abs) {
  const env = {};
  if (!fs.existsSync(abs)) return env;
  for (const line of fs.readFileSync(abs, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return env;
}

const env = Object.assign(
  {},
  loadEnv(path.join(path.join(require('./lib/tenonrail-paths.cjs').projectHome(), '_ximu-seed', 'deploy.local.env'))),
  loadEnv(path.join(__dirname, 'deploy.local.env'))
);

const files = [
  {
    local: path.join('<PROJECT_HOME>/api/user-stats.php'),
    remote: '/www/wwwroot/' + TENONRAIL_HOST + '/api/user-stats.php',
  },
  {
    local: path.join('<PROJECT_HOME>/api/user-ranking.php'),
    remote: '/www/wwwroot/' + TENONRAIL_HOST + '/api/user-ranking.php',
  },
];

const conn = new Client();
conn
  .on('ready', () => {
    conn.sftp((err, sftp) => {
      if (err) {
        console.error(err.message);
        conn.end();
        process.exit(1);
      }
      const put = (i) => {
        if (i >= files.length) {
          console.log('tea stats apis uploaded');
          conn.end();
          return;
        }
        const f = files[i];
        sftp.fastPut(f.local, f.remote, (putErr) => {
          if (putErr) {
            console.error(f.remote + ': ' + putErr.message);
            conn.end();
            process.exit(1);
          }
          console.log('ok ' + f.remote);
          put(i + 1);
        });
      };
      put(0);
    });
  })
  .on('error', (e) => {
    console.error(e.message);
    process.exit(1);
  })
  .connect({
    host: env.XIMU_SSH_HOST || env.TENONRAIL_SSH_HOST,
    port: Number(env.XIMU_SSH_PORT || env.TENONRAIL_SSH_PORT || 22),
    username: env.XIMU_SSH_USER || env.TENONRAIL_SSH_USER,
    privateKey: (function () {
      const keyPath = env.XIMU_SSH_KEY || env.TENONRAIL_SSH_KEY || 'C:/Users/Administrator/.ssh/sdy_root_ed25519_20261024';
      return fs.existsSync(keyPath) ? fs.readFileSync(keyPath) : undefined;
    })(),
    readyTimeout: 30000,
    keepaliveInterval: 15000,
  });
