#!/usr/bin/env node
/**
 * 鲁班锁 · 刀 B 订单号 UNIQUE 索引迁移（收入保护第一刀附项）
 *
 * 照 query-crash-logs.cjs 的既有通道：SSH 到站点机，用线上 api/db_connect.php 的 $pdo 跑 PHP
 * （本机 3306 不通，凭据只在服务器，绝不落本地、绝不入库 §㉓）。
 *
 * 默认 **dry-run**：只读检查（orders 表在否 / idx_out_trade_no 索引在否 / 有无重复 out_trade_no），
 * 不写库。只有显式 `--apply` 才执行 ALTER 加唯一索引，且仍要求「无重复且索引缺失」才动。
 *
 *   node scripts/db-migrate-order-unique.cjs            # 只诊断，打印结论与建议 SQL
 *   node scripts/db-migrate-order-unique.cjs --apply    # 无重复且索引缺失时才 ALTER
 *
 * 去重不在本脚本内做（去重要动生产订单行，属主人手工核对范畴）：若报重复，先人工去重再 --apply。
 * 幂等：索引已存在 → ok 跳过；表不存在 → 报错退出。App 库账号若无 ALTER 权限 → 捕获错误回报，改回库面板手工做。
 */
'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();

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

const apply = process.argv.indexOf('--apply') >= 0;

const env = Object.assign(
  {},
  loadEnv(path.join(path.join(require('./lib/tenonrail-paths.cjs').projectHome(), '_ximu-seed', 'deploy.local.env'))),
  loadEnv(path.join(__dirname, 'deploy.local.env'))
);

const php = [
  '<?php',
  'declare(strict_types=1);',
  '$apply = ' + JSON.stringify(apply) + ';',
  '$out = array("ok"=>false,"dryRun"=>!$apply,"tableExists"=>0,"indexExists"=>0,"duplicates"=>0,"applied"=>0,"sample"=>array(),"note"=>"","error"=>"");',
  'function done($o){ echo json_encode($o, JSON_UNESCAPED_UNICODE); exit; }',
  '$pdo = require "' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.deployPath') + '/api/db_connect.php";',
  'if (!$pdo instanceof PDO) { $out["error"]="db_connect 未返回 PDO"; done($out); }',
  'try {',
  '  if ($pdo->query("SHOW TABLES LIKE \'orders\'")->fetch()) $out["tableExists"]=1; else { $out["error"]="orders 表不存在"; done($out); }',
  '  $ix = $pdo->query("SHOW INDEX FROM orders WHERE Key_name = \'idx_out_trade_no\'")->fetchAll(PDO::FETCH_ASSOC);',
  '  if (count($ix) > 0) $out["indexExists"]=1;',
  '  $d = $pdo->query("SELECT out_trade_no, COUNT(*) c FROM orders GROUP BY out_trade_no HAVING c > 1 ORDER BY c DESC LIMIT 50")->fetchAll(PDO::FETCH_ASSOC);',
  '  $out["duplicates"]=count($d);',
  '  foreach (array_slice($d,0,20) as $r) $out["sample"][] = array("out_trade_no"=>(string)($r["out_trade_no"]??"") , "c"=>(int)($r["c"]??0));',
  '  if ($out["indexExists"]) { $out["ok"]=true; $out["note"]="idx_out_trade_no 已存在，幂等跳过"; done($out); }',
  '  if ($out["duplicates"] > 0) { $out["error"]="存在重复 out_trade_no，须先人工去重再 --apply"; done($out); }',
  '  if (!$apply) { $out["ok"]=true; $out["note"]="dry-run：无重复且索引缺失，可安全 ALTER。加 --apply 执行"; done($out); }',
  '  $pdo->exec("ALTER TABLE orders ADD UNIQUE INDEX idx_out_trade_no (out_trade_no)");',
  '  $out["applied"]=1; $out["ok"]=true; $out["note"]="已加 UNIQUE idx_out_trade_no";',
  '  done($out);',
  '} catch (Throwable $e) {',
  '  $out["error"]=substr($e->getMessage(),0,300);',
  '  done($out);',
  '}',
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
        console.log('[tenonrail-migrate] ' + (apply ? 'APPLY' : 'DRY-RUN'));
        console.log('  orders 表存在：' + parsed.tableExists);
        console.log('  idx_out_trade_no 已存在：' + parsed.indexExists);
        console.log('  重复 out_trade_no 组数：' + parsed.duplicates);
        if (parsed.sample && parsed.sample.length) {
          console.log('  重复样例（≤20）：' + parsed.sample.map((s) => s.out_trade_no + '×' + s.c).join(', '));
        }
        console.log('  已应用 ALTER：' + parsed.applied);
        console.log('  结论：' + (parsed.ok ? 'OK' : 'NOT OK') + '  ' + (parsed.note || '') + (parsed.error ? '  错误：' + parsed.error : ''));
        if (parsed.error && /ALTER command denied|does not have|privilege/i.test(parsed.error)) {
          console.log('  [提示] App 库账号无 ALTER 权限：请在库面板（宝塔/phpMyAdmin）用特权账号手工执行该 ALTER。');
        }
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
