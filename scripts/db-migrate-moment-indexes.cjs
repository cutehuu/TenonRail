#!/usr/bin/env node
/**
 * 鲁班锁 · 刀 B 动态列表聚合索引迁移（后端性能突破第二刀附项）
 *
 * 照 db-migrate-order-unique.cjs 的既有通道：SSH 到站点机，用线上 api/db_connect.php 的 $pdo 跑 PHP
 * （本机 3306 不通，凭据只在服务器，绝不落本地、绝不入库 §㉓）。
 *
 * 默认 **dry-run**：只读诊断两张表目标索引在否（SHOW INDEX），不写库。
 * 只有显式 `--apply` 才执行 ALTER 加索引，且仅对「缺失」的那个动，已存在幂等跳过。
 *
 *   node scripts/db-migrate-moment-indexes.cjs            # 只诊断，打印结论与建议 SQL
 *   node scripts/db-migrate-moment-indexes.cjs --apply    # 缺失才 ALTER
 *
 * 非唯一索引，无需去重前置（不同于 order-unique）。App 库账号若无 ALTER 权限 → 捕获错误回报，改回库面板手工做。
 *
 * 目标索引（覆盖 query_list 三条相关子查询 + refresh_* 计数子查询）：
 *   tenonrail_moment_likes   idx_moment_user  (moment_id, user_id)  —— like_count 与 is_liked(带 user_id)
 *   tenonrail_moment_comments idx_moment_id   (moment_id)           —— comment_count
 */
'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();

const fs = require('fs');
const path = require('path');
const { Client } = require(path.join('E:/songduke/scripts/.deploy-tools/node_modules', 'ssh2'));

const TARGETS = [
  { table: 'tenonrail_moment_likes', index: 'idx_moment_user', cols: 'moment_id, user_id' },
  { table: 'tenonrail_moment_comments', index: 'idx_moment_id', cols: 'moment_id' },
];

function loadEnv(abs) {
  const env = {};
  if (!fs.existsSync(abs)) return env;
  for (const line of fs.readFileSync(abs, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return env;
}

const apply = process.argv.indexOf('--apply') >= 0;

const env = Object.assign(
  {},
  loadEnv(path.join(path.join(require('./lib/tenonrail-paths.cjs').projectHome(), '_ximu-seed', 'deploy.local.env'))),
  loadEnv(path.join(__dirname, 'deploy.local.env'))
);

function phpStr(s) { return JSON.stringify(String(s)); }

const targetsPhp = 'array(' + TARGETS.map((t) =>
  'array(' + [
    '"table"=>' + phpStr(t.table),
    '"index"=>' + phpStr(t.index),
    '"cols"=>' + phpStr(t.cols),
  ].join(',') + ')'
).join(',') + ')';

const php = [
  '<?php',
  'declare(strict_types=1);',
  '$apply = ' + JSON.stringify(apply) + ';',
  '$targets = ' + targetsPhp + ';',
  '$out = array("ok"=>true,"dryRun"=>!$apply,"error"=>"","items"=>array());',
  'function done($o){ echo json_encode($o, JSON_UNESCAPED_UNICODE); exit; }',
  '$pdo = require "' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.deployPath') + '/api/db_connect.php";',
  'if (!$pdo instanceof PDO) { $out["ok"]=false; $out["error"]="db_connect 未返回 PDO"; done($out); }',
  'foreach ($targets as $t) {',
  '  $item = array("table"=>$t["table"],"index"=>$t["index"],"cols"=>$t["cols"],"tableExists"=>0,"indexExists"=>0,"applied"=>0,"note"=>"","error"=>"");',
  '  try {',
  '    $te = $pdo->query("SHOW TABLES LIKE ".$pdo->quote($t["table"]))->fetch();',
  '    if (!$te) { $item["tableExists"]=0; $item["error"]="表不存在"; $out["ok"]=false; $out["items"][]=$item; continue; }',
  '    $item["tableExists"]=1;',
  '    $ix = $pdo->query("SHOW INDEX FROM ".$t["table"]." WHERE Key_name = ".$pdo->quote($t["index"]))->fetchAll(PDO::FETCH_ASSOC);',
  '    if (count($ix) > 0) { $item["indexExists"]=1; $item["note"]="已存在，幂等跳过"; $out["items"][]=$item; continue; }',
  '    if (!$apply) { $item["note"]="dry-run：索引缺失，可安全 ALTER。加 --apply 执行"; $out["items"][]=$item; continue; }',
  '    $pdo->exec("ALTER TABLE ".$t["table"]." ADD INDEX ".$t["index"]." (".$t["cols"].")");',
  '    $item["applied"]=1; $item["note"]="已加 ".$t["index"];',
  '    $out["items"][]=$item;',
  '  } catch (Throwable $e) {',
  '    $item["error"]=substr($e->getMessage(),0,300);',
  '    $out["ok"]=false;',
  '    $out["items"][]=$item;',
  '  }',
  '}',
  'done($out);',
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
      stream.on('data', (d) => { out += d.toString(); });
      stream.stderr.on('data', (d) => { out += d.toString(); });
      stream.on('close', (code, signal) => {
        const status = require('./lib/tenonrail-exit-codes.cjs').childExit(code, signal);
        if (status !== 0) {
          console.error('远端命令未成功退出', {code,signal});
          conn.end();
          return process.exit(status);
        }
        let parsed = null;
        try { parsed = JSON.parse(out); } catch (eParse) { parsed = null; }
        if (!parsed) {
          console.error('[tenonrail-migrate] 远端未返回可解析 JSON：\n' + out);
          conn.end();
          process.exit(1);
          return;
        }
        console.log('[tenonrail-migrate] 刀B 动态列表聚合索引 ' + (apply ? 'APPLY' : 'DRY-RUN'));
        (parsed.items || []).forEach((it) => {
          console.log('  ' + it.table + ' · ' + it.index + '(' + it.cols + ')');
          console.log('    表存在：' + it.tableExists + '  索引已存在：' + it.indexExists + '  已应用 ALTER：' + it.applied);
          if (it.note) console.log('    结论：' + it.note);
          if (it.error) {
            console.log('    错误：' + it.error);
            if (/ALTER command denied|does not have|privilege/i.test(it.error)) {
              console.log('    [提示] App 库账号无 ALTER 权限：请在库面板（宝塔/phpMyAdmin）用特权账号手工执行该 ALTER。');
            }
          }
        });
        console.log('  总结论：' + (parsed.ok ? 'OK' : 'NOT OK'));
        conn.end();
        process.exit(parsed.ok ? 0 : 1);
      });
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
      const keyPath = env.XIMU_SSH_KEY || env.TENONRAIL_SSH_KEY || require('node:path').join(require('node:os').homedir(), '.ssh/tenonrail_root_ed25519_20261024');
      return fs.existsSync(keyPath) ? fs.readFileSync(keyPath) : undefined;
    })(),
    readyTimeout: 30000,
  });
