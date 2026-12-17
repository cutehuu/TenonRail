#!/usr/bin/env node
/**
 * 鲁班锁 · HTTP/2 + Brotli 运维工单 前置只读探测（对应工单 §三）
 *
 * 照 db-migrate-* 的既有 SSH 通道，但**只读**：跑 nginx -V、grep http_v2/brotli、看 listen 指令、列站点 vhost。
 * 不改任何配置、不 reload、不写库。把工单 §三 的判读自动化：告诉我们走「只改配置(刀A)」还是「需编译 brotli 模块(刀B)」。
 *
 *   node scripts/tenonrail-nginx-probe.cjs
 *
 * 凭据只在服务器（§㉓），本机不落。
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

const LIVE_CONF = '/www/server/panel/vhost/nginx/' + TENONRAIL_HOST + '.conf';

const remote = [
  'echo "###SEC1"',
  'NGX=$(ls -1 /www/server/nginx/sbin/nginx /usr/sbin/nginx 2>/dev/null | head -1)',
  'echo "NGINX_BIN=$NGX"',
  '[ -n "$NGX" ] && "$NGX" -V 2>&1 | head -4',
  'echo "###SEC2"',
  '[ -n "$NGX" ] && "$NGX" -V 2>&1 | tr " " "\\n" | grep -iE "http_v2|brotli" || true',
  'echo "###SEC3"',
  'grep -E "^[[:space:]]*listen" ' + LIVE_CONF + ' 2>/dev/null || echo "(活 conf 无 listen 或不存在)"',
  'echo "###SEC4"',
  'grep -iE "brotli|http2|^[[:space:]]*listen[[:space:]]+443" ' + LIVE_CONF + ' 2>/dev/null | head -20 || true',
  'echo "###SEC5"',
  'grep -rniE "^[[:space:]]*gzip[[:space:]]|brotli_types" /www/server/nginx/conf/nginx.conf 2>/dev/null | head -10 || true',
  'echo "###DONE"',
].join('\n');

const conn = new Client();
conn
  .on('ready', () => {
    conn.exec(remote, (err, stream) => {
      if (err) { console.error(err.message); process.exit(1); }
      let out = '';
      stream.on('data', (d) => { out += d.toString(); });
      stream.stderr.on('data', (d) => { out += d.toString(); });
      stream.on('close', (code, signal) => {
        const status = require('./lib/tenonrail-exit-codes.cjs').childExit(code, signal);
        if (status !== 0) {
          console.error('远端命令未成功退出', {code,signal});
          conn.end();
          return process.exit(status);
        }
        const sec = (a, b) => {
          const i = out.indexOf(a);
          const j = out.indexOf(b);
          return i < 0 ? '' : out.slice(i + a.length, j < 0 ? out.length : j);
        };
        const s2 = sec('###SEC2', '###SEC3');
        const s3 = sec('###SEC3', '###SEC4');
        const s4 = sec('###SEC4', '###SEC5');
        console.log(out);
        const hasH2 = /http_v2/i.test(s2);
        const hasBr = /brotli/i.test(s2);
        const liveListenH2 = /listen[^#\n]*443[^#\n]*http2/i.test(s3 + s4);
        const liveHttp2OnDirective = /^\s*http2\s+on\s*;/im.test(s3 + s4);
        const liveH2 = liveListenH2 || liveHttp2OnDirective;
        const liveHasQuic = /\bquic\b/i.test(s3 + s4);
        const liveHasBrDirective = /brotli\s+on|brotli_types|brotli_comp_level/i.test(s4);
        console.log('--- 判读（只读探测，只看真实配置段，非标签）---');
        console.log('  nginx 编译含 http_v2：' + (hasH2 ? '是' : '否'));
        console.log('  nginx 编译含 brotli：' + (hasBr ? '是' : '否'));
        console.log('  活 conf HTTP/2 生效（listen http2 或 http2 on;）：' + (liveH2 ? '是' : '否'));
        console.log('  活 conf 含 quic（HTTP/3）监听：' + (liveHasQuic ? '是' : '否'));
        console.log('  活 conf 含 brotli 指令：' + (liveHasBrDirective ? '是' : '否'));
        console.log('  → HTTP/2：' + (liveH2 ? '已启（工单 §一 的 HTTP/1.1 属旧快照，刀A 无需再动）' : (hasH2 ? '模块在但未启 → 只加 http2 on;（刀A）' : '需重编含 http_v2')));
        console.log('  → Brotli：' + (hasBr ? (liveHasBrDirective ? '已配' : '模块在，只差配置') : '未编译 → 需装/编译 ngx_brotli(刀B B1/B2) 再配'));
        conn.end();
        process.exit(status);
      });
    });
  })
  .on('error', (e) => { console.error(e.message); process.exit(1); })
  .connect({
    host: env.XIMU_SSH_HOST || env.TENONRAIL_SSH_HOST,
    port: Number(env.XIMU_SSH_PORT || env.TENONRAIL_SSH_PORT || 22),
    username: env.XIMU_SSH_USER || env.TENONRAIL_SSH_USER,
    privateKey: (function () {
      const keyPath = env.XIMU_SSH_KEY || env.TENONRAIL_SSH_KEY || 'C:/Users/Administrator/.ssh/sdy_root_ed25519_20261024';
      return fs.existsSync(keyPath) ? fs.readFileSync(keyPath) : undefined;
    })(),
    readyTimeout: 30000,
  });
