#!/usr/bin/env node
/**
 * 鲁班锁 · 刀 C：只读库，对照登记目录找出近窗无行的探针（silent）。
 * 不进 local 默认闸。热更后默认关：须 SDY_CHECK_SILENT_PROBES=1 且有 silent-mainline.json 才从 verify 抽主链。
 *
 *   node scripts/query-silent-probes.cjs --since=... --until=... --ota=1789754991
 *   node scripts/query-silent-probes.cjs --mainline --ota=... --fail
 * 没时间窗：近 2 小时。--fail 时 silent_n>0 才退出 1（默认只打印，不红）。
 * --mainline 只对照 silent-mainline.json。不加则仍对照全目录（禁止发版 --fail 全目录）。
 */
'use strict';
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();

const fs = require('fs');
const path = require('path');
const { Client } = require(path.join('E:/songduke/scripts/.deploy-tools/node_modules', 'ssh2'));

const TIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?$/;

function loadEnv(abs) {
  const env = {};
  if (!fs.existsSync(abs)) {
    return env;
  }
  for (const line of fs.readFileSync(abs, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) {
      env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return env;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function fmtLocal(d) {
  return (
    d.getFullYear() +
    '-' +
    pad(d.getMonth() + 1) +
    '-' +
    pad(d.getDate()) +
    ' ' +
    pad(d.getHours()) +
    ':' +
    pad(d.getMinutes()) +
    ':' +
    pad(d.getSeconds())
  );
}

function argVal(name) {
  const argv = process.argv.slice(2);
  const keys = [name, '--' + name];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      if (a === key && argv[i + 1] && argv[i + 1].indexOf('--') !== 0) {
        return String(argv[i + 1]).trim();
      }
      if (a.indexOf(key + '=') === 0) {
        return a.slice(key.length + 1).trim();
      }
    }
  }
  return '';
}

function hasFlag(name) {
  return process.argv.slice(2).indexOf('--' + name) >= 0 || process.argv.slice(2).indexOf(name) >= 0;
}

function mustTime(label, raw) {
  const s = String(raw || '').replace('T', ' ');
  if (!TIME_RE.test(s)) {
    throw new Error(label + ' 必须是 YYYY-MM-DD HH:MM 或 YYYY-MM-DD HH:MM:SS');
  }
  return s.length === 16 ? s + ':00' : s;
}

function loadCatalog() {
  const mainlineFlag = hasFlag('mainline');
  const catalogArg = argVal('catalog');
  if (mainlineFlag || catalogArg) {
    const abs = catalogArg
      ? path.resolve(catalogArg)
      : path.join(__dirname, '..', 'regression', 'local', 'silent-mainline.json');
    if (!fs.existsSync(abs)) {
      console.error('silent-mainline missing: ' + abs);
      process.exit(2);
    }
    const j = JSON.parse(fs.readFileSync(abs, 'utf8'));
    const seen = {};
    const probes = [];
    (Array.isArray(j.probes) ? j.probes : []).forEach((raw) => {
      const p = String(raw || '').trim();
      if (!p || seen[p] || p.indexOf('chazuo.') === 0) {
        return;
      }
      seen[p] = 1;
      probes.push(p);
    });
    return probes;
  }
  const abs = path.join(__dirname, '..', 'regression', 'local', 'accept-node-probes.json');
  const j = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const seen = {};
  const probes = [];
  (j.nodes || []).forEach((n) => {
    const p = String(n.probe || '').trim();
    if (!p || seen[p] || p.indexOf('chazuo.') === 0) {
      return;
    }
    seen[p] = 1;
    probes.push(p);
  });
  return probes;
}

const now = new Date();
const since = mustTime('since', argVal('since') || fmtLocal(new Date(now.getTime() - 2 * 3600 * 1000)));
const until = mustTime('until', argVal('until') || fmtLocal(now));
const ota = argVal('ota').replace(/[^0-9A-Za-z._-]/g, '');
const wantFail = hasFlag('fail');
const catalog = loadCatalog();

const env = Object.assign(
  {},
  loadEnv(path.join(path.join(require('./lib/tenonrail-paths.cjs').projectHome(), '_ximu-seed', 'deploy.local.env'))),
  loadEnv(path.join(__dirname, 'deploy.local.env'))
);

const php = [
  '<?php',
  'declare(strict_types=1);',
  '$since = ' + JSON.stringify(since) + ';',
  '$until = ' + JSON.stringify(until) + ';',
  '$ota = ' + JSON.stringify(ota) + ';',
  '$pdo = require \'' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.deployPath') + '/api/db_connect.php\';',
  'if (!$pdo instanceof PDO) { fwrite(STDERR, "no pdo\\n"); exit(1); }',
  '$has = $pdo->query("SHOW TABLES LIKE \'tenonrail_crash_logs\'")->fetch();',
  'if (!$has) { echo json_encode([\'live\' => []]); exit; }',
  '$sql = "SELECT message FROM tenonrail_crash_logs WHERE source = \'accept\' AND created_at >= ? AND created_at <= ?" ;',
  '$params = [$since, $until];',
  'if ($ota !== \'\') { $sql .= \' AND ota_revision = ?\'; $params[] = $ota; }',
  '$stmt = $pdo->prepare($sql);',
  '$stmt->execute($params);',
  '$live = [];',
  'while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {',
  '    $msg = (string) ($row[\'message\'] ?? \'\');',
  '    if (!preg_match(\'/^\\[accept\\]\\s+(\\S+)/\', trim($msg), $m)) { continue; }',
  '    $probe = (string) $m[1];',
  '    if (strpos($probe, \'chazuo.\') === 0) { continue; }',
  '    $live[$probe] = 1;',
  '}',
  'echo json_encode([\'live\' => array_keys($live)], JSON_UNESCAPED_UNICODE);',
].join('\n');

const remote = [
  'set -e',
  'PHPBIN=$(ls -1 /www/server/php/*/bin/php 2>/dev/null | tail -1)',
  'if [ -z "$PHPBIN" ]; then PHPBIN=php; fi',
  '"$PHPBIN" <<\'PHP\'',
  php,
  'PHP',
].join('\n');

const conn = new Client();
conn
  .on('ready', () => {
    conn.exec(remote, (err, stream) => {
      if (err) {
        console.error(err.message);
        process.exit(1);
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
        if (status !== 0) {
          console.error('远端命令未成功退出', {code,signal});
          conn.end();
          return process.exit(status);
        }
        let live = [];
        try {
          const j = JSON.parse(out);
          live = Array.isArray(j.live) ? j.live.map(String) : [];
        } catch (eParse) {
          console.error('silent-probes parse fail: ' + String(eParse && eParse.message || eParse).slice(0, 200));
          conn.end();
          process.exit(1);
        }
        const liveSet = {};
        live.forEach((p) => {
          liveSet[p] = 1;
        });
        const silent = catalog.filter((p) => !liveSet[p]);
        const report = {
          since: since,
          until: until,
          ota: ota,
          catalog_n: catalog.length,
          live_n: live.length,
          silent_n: silent.length,
          silent: silent,
          empty: silent.length ? '登记探针近窗无行' : '本窗没有静默登记探针',
        };
        const dump = path.join(__dirname, '..', '.tmp-silent-probes.json');
        try {
          fs.writeFileSync(dump, JSON.stringify(report, null, 2));
        } catch (eDump) { /* ignore */ }
        process.stdout.write(
          JSON.stringify({
            dump: dump,
            catalog_n: report.catalog_n,
            live_n: report.live_n,
            silent_n: report.silent_n,
            silentHead: silent.slice(0, 40),
            empty: report.empty,
          }) + '\n'
        );
        conn.end();
        if (wantFail && silent.length > 0) {
          process.exit(1);
        }
        process.exit(status);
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
    username: env.XIMU_SSH_USER || env.SDY_SSH_USER,
    privateKey: (function () {
      const keyPath = env.XIMU_SSH_KEY || env.SDY_SSH_KEY || require('node:path').join(require('node:os').homedir(), '.ssh/tenonrail_root_ed25519_20261024');
      return fs.existsSync(keyPath) ? fs.readFileSync(keyPath) : undefined;
    })(),
    readyTimeout: 30000,
  });
