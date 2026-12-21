#!/usr/bin/env node
/**
 * SSH 到站点机跑热路径表结构迁移。
 *
 *   node scripts/migrate-hot-path-schema.cjs
 */
'use strict';
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();

const fs = require('fs');
const path = require('path');
const { Client } = require(path.join('E:/songduke/scripts/.deploy-tools/node_modules', 'ssh2'));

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

const localPhp = path.join(__dirname, 'migrate-hot-path-schema.php');
if (!fs.existsSync(localPhp)) {
    console.error('missing ' + localPhp);
    process.exit(1);
}

const remotePhp = '/tmp/tenonrail-hot-path-migrate.php';
const conn = new Client();

conn
    .on('ready', () => {
        conn.sftp((err, sftp) => {
            if (err) {
                console.error(err.message);
                conn.end();
                process.exit(1);
            }
            sftp.fastPut(localPhp, remotePhp, (putErr) => {
                if (putErr) {
                    console.error(putErr.message);
                    conn.end();
                    process.exit(1);
                }
                const cmd = `
set -e
PHPBIN=$(ls -1 /www/server/php/*/bin/php 2>/dev/null | tail -1)
if [ -z "$PHPBIN" ]; then PHPBIN=php; fi
"$PHPBIN" ${remotePhp} --db=${require('./lib/tenonrail-project-config.cjs').get(undefined,"server.deployPath")}/api/db_connect.php
`.trim();
                conn.exec(cmd, (execErr, stream) => {
                    if (execErr) {
                        console.error(execErr.message);
                        conn.end();
                        process.exit(1);
                    }
                    stream.on('data', (d) => process.stdout.write(d));
                    stream.stderr.on('data', (d) => process.stderr.write(d));
                    stream.on('close', (code, signal) => {
                      const status = require('./lib/tenonrail-exit-codes.cjs').childExit(code, signal);
                      if (status !== 0) {
                        console.error('远端命令未成功退出', {code,signal});
                        conn.end();
                        return process.exit(status);
                      }
                        conn.end();
                        process.exit(status);
                    });
                });
            });
        });
    })
    .on('error', (e) => {
        console.error(e.message);
        process.exit(1);
    })
    .connect({
        host: env.XIMU_SSH_HOST || env.SDY_SSH_HOST,
        port: Number(env.XIMU_SSH_PORT || env.SDY_SSH_PORT || 22),
        username: env.XIMU_SSH_USER || env.SDY_SSH_USER || 'root',
        privateKey: (function () {
            const keyPath = env.XIMU_SSH_KEY || env.SDY_SSH_KEY || require('node:path').join(require('node:os').homedir(), '.ssh/tenonrail_root_ed25519_20261024');
            return fs.existsSync(keyPath) ? fs.readFileSync(keyPath) : undefined;
        })(),
        readyTimeout: 30000,
        keepaliveInterval: 15000,
    });
