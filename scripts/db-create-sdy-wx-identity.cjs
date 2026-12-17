#!/usr/bin/env node
/**
 * 鲁班锁 · S5 建表 sdy_wx_identity（幂等 CREATE TABLE IF NOT EXISTS）
 *
 * 照 db-migrate-order-unique.cjs 的既有 SSH 通道：SSH 到站点机，用线上
 * api/db_connect.php 的 $pdo 跑 PHP（本机 3306 不通，凭据只在服务器，绝不落本地）。
 *
 * 默认 **dry-run**：只查表是否存在、账号能否建，不写库。
 *   node scripts/db-create-tenonrail-wx-identity.cjs            # 诊断（表在否 / 可建否）
 *   node scripts/db-create-tenonrail-wx-identity.cjs --apply    # 不存在才 CREATE
 *
 * DDL 取自 docs/参考/03-参考-鲁班锁-APP微信登录-S5建表DBA复核包-2026-11-14.md §3.1：
 *   - utf8mb4 / utf8mb4_general_ci，InnoDB
 *   - user_id INT(11) 有符号（与 users.id 对齐，禁 UNSIGNED）
 *   - 双唯一键 uk_user(user_id) / uk_wx(wx_key)，无外键
 *   - bound_at DATETIME NOT NULL（严格模式，插入须显式 NOW()）
 *
 * 红线：不动 users；应用账号有 CREATE、无 DROP（回滚需 DBA 高权限）；IF NOT EXISTS 幂等。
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

const apply = process.argv.indexOf('--apply') >= 0;

const env = Object.assign(
  {},
  loadEnv(path.join(require('./lib/tenonrail-paths.cjs').projectHome(), '_ximu-seed', 'deploy.local.env')),
  loadEnv(path.join(__dirname, 'deploy.local.env'))
);

const DDL = [
  'CREATE TABLE IF NOT EXISTS sdy_wx_identity (',
  '  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,',
  '  user_id       INT(11)      NOT NULL,',
  '  wx_key        VARCHAR(64)  NOT NULL,',
  '  app_openid    VARCHAR(64)  DEFAULT NULL,',
  '  unionid       VARCHAR(64)  DEFAULT NULL,',
  '  bound_at      DATETIME     NOT NULL,',
  '  PRIMARY KEY (id),',
  '  UNIQUE KEY uk_user (user_id),',
  '  UNIQUE KEY uk_wx   (wx_key)',
  ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci',
].join('\n');

const php = [
  '<?php',
  'declare(strict_types=1);',
  '$apply = ' + JSON.stringify(apply) + ';',
  '$ddl = ' + JSON.stringify(DDL) + ';',
  '$out = array("ok"=>false,"dryRun"=>!$apply,"exists"=>0,"created"=>0,"note"=>"","error"=>"");',
  'function done($o){ echo json_encode($o, JSON_UNESCAPED_UNICODE); exit; }',
  '$pdo = require "/www/wwwroot/' + TENONRAIL_HOST + '/your-project/api/db_connect.php";',
  'if (!$pdo instanceof PDO) { $out["error"]="db_connect 未返回 PDO"; done($out); }',
  'try {',
  '  $has = $pdo->query("SHOW TABLES LIKE \'sdy_wx_identity\'")->fetch();',
  '  $out["exists"] = $has ? 1 : 0;',
  '  if ($out["exists"]) {',
  '    $row = $pdo->query("SHOW CREATE TABLE sdy_wx_identity")->fetch(PDO::FETCH_NUM);',
  '    $sql = isset($row[1]) ? $row[1] : "";',
  '    $bad = array();',
  '    if (!preg_match("/UNIQUE KEY `uk_user` \\(`user_id`\\)/", $sql)) { $bad[]="缺 uk_user(user_id)"; }',
  '    if (!preg_match("/UNIQUE KEY `uk_wx`\\s+\\(`wx_key`\\)/", $sql)) { $bad[]="缺 uk_wx(wx_key)"; }',
  '    if (preg_match("/`user_id` int\\(11\\) unsigned/i", $sql)) { $bad[]="user_id 不该是 UNSIGNED"; }',
  '    if (!preg_match("/utf8mb4/", $sql)) { $bad[]="字符集不是 utf8mb4"; }',
  '    if (strpos($sql, "`bound_at` datetime NOT NULL") === false) { $bad[]="bound_at 不是 DATETIME NOT NULL"; }',
  '    $out["structure"] = $bad ? implode("；", $bad) : "列/唯一键/字符集均符合 DDL";',
  '    if ($bad) { $out["ok"]=false; $out["note"]="表存在但结构不符：".implode("；",$bad); done($out); }',
  '    $out["ok"]=true; $out["note"]="表已存在且结构校验通过（幂等跳过）"; done($out);',
  '  }',
  '  if (!$apply) { $out["ok"]=true; $out["note"]="dry-run：表不存在，可安全创建（加 --apply 执行）"; done($out); }',
  '  $pdo->exec($ddl);',
  '  $chk = $pdo->query("SHOW TABLES LIKE \'sdy_wx_identity\'")->fetch();',
  '  $out["created"]= $chk ? 1 : 0;',
  '  $out["ok"] = $chk ? true : false;',
  '  $out["note"]= $chk ? "已 CREATE TABLE sdy_wx_identity" : "CREATE 后仍查不到表";',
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
          console.error('[tenonrail-create] 远端未返回可解析 JSON：\n' + out);
          conn.end();
          process.exit(1);
          return;
        }
        console.log('[tenonrail-create] ' + (apply ? 'APPLY' : 'DRY-RUN'));
        console.log('  sdy_wx_identity 已存在：' + parsed.exists);
        console.log('  本次已创建：' + parsed.created);
        if (parsed.structure) console.log('  结构核验：' + parsed.structure);
        console.log('  结论：' + (parsed.ok ? 'OK' : 'NOT OK') + '  ' + (parsed.note || '') + (parsed.error ? '  错误：' + parsed.error : ''));
        if (parsed.error && /CREATE command denied|does not have|privilege/i.test(parsed.error)) {
          console.log('  [提示] App 库账号无 CREATE 权限：请在库面板（宝塔/phpMyAdmin）用特权账号手工执行该 DDL。');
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
      const keyPath = env.XIMU_SSH_KEY || env.TENONRAIL_SSH_KEY || 'C:/Users/Administrator/.ssh/sdy_root_ed25519_20261024';
      return fs.existsSync(keyPath) ? fs.readFileSync(keyPath) : undefined;
    })(),
    readyTimeout: 30000,
  });
