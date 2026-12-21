#!/usr/bin/env node
/**
 * 鲁班锁 · 查崩溃日志
 * SSH 到站点机，用线上 PHP 的 db_connect 查库（本机 3306 不通）。
 *
 * 人说看日志时必须带时间窗：改完/发版 → 人说话。
 *   node scripts/query-crash-logs.cjs --since=2026-09-12 15:18:51 --until=2026-09-12 15:23:00
 * 窗口左闭右开：SQL 用 created_at >= ? AND created_at < ?，右端 = until + 1 秒，打印时一并出。
 * --until 只写到分钟时上界补 :59（一整分钟都在窗内），--since 只写到分钟时补 :00。
 * 补秒后按本地时刻回读不等值就算非法（24:00／:99／13 月这类当场红，不当「窗内没病」）。
 * 可选过滤（AND 时间窗）：
 *   --probe=profile.ota-refresh  → message LIKE %探针名%（% _ \ 按 LIKE 转义，不再删字符）
 *   --source=accept
 *   --user=123
 *   --users=115,137
 *   --hours=6                   → 没写 --since 时，从 N 小时前到现在
 *   --from / --to               → --since / --until 别名
 *   --ota=1789796847            → ota_revision =
 *   --apk=1.4.8                 → app_version =
 *   --max-rows=3000             → 明细行上限（崩溃／验收各取 N 行），1..20000，超了报 truncated
 *   --count-only                → 只回聚合面（行数＋按天／按用户／按探针分布），明细取零行
 *   --id=64569,64570            → 按行 id 取明细（这一面不套时间窗，一次 ≤200 枚）
 *   --detail                    → 宽窗也强取明细（仍按 --max-rows 截）
 *   --isolated-dump=tenonrail-debug-XXXXXX → 仅供排障机的 withQuery 在独占临时目录取件，使用后清除
 * 窗宽超过 12 小时且没点名 --detail／--id ⇒ 自动只出聚合面，明细零行（内存上界在这条腿上）。
 * 没传参：从 2 小时前到现在，明细按 --max-rows 取（整窗真值看 windowCount，不看行数）。
 * --ota / --apk 空：不按版本滤。窗内 0 行打印：这个时间窗没有崩溃日志也没有验收事件
 * --source= 滤的是 source 列（上报壳，缺省 js），不是表名；崩溃／验收的表别在每行 log_table 上。
 * 点名 --probe= 时同时查 tenonrail_accept_events（accept 不进崩溃表）。
 * 取数失败（PHP Fatal／内存耗尽／输出不是 JSON）具名非零退出，不印成功横幅。
 * created_at / since / until 都是北京时间。禁止把北京时刻当 UTC 减 8 小时。
 * 查询 ORDER BY id DESC：先读最新 id，再往前。
 */
'use strict';
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SSH2_PATH = path.join('E:/songduke/scripts/.deploy-tools/node_modules', 'ssh2');

const TIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?$/;
const CLOCK_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const MAX_ROWS_DEFAULT = 3000;
const MAX_ROWS_UPPER = 20000;
const NARROW_SPAN_SECONDS = 12 * 3600;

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
      if (a === key && argv[i + 1]) {
        return String(argv[i + 1]).trim();
      }
      if (a.indexOf(key + '=') === 0) {
        return a.slice(key.length + 1).trim();
      }
    }
  }
  return '';
}

function normalizeTime(label, raw, side) {
  const s = String(raw || '').replace('T', ' ');
  if (!TIME_RE.test(s)) {
    throw new Error(label + ' 必须是 YYYY-MM-DD HH:MM 或 YYYY-MM-DD HH:MM:SS');
  }
  const full = s.length === 16 ? s + (side === 'end' ? ':59' : ':00') : s;
  const d = parseClock(full);
  if (!d || isNaN(d.getTime()) || fmtLocal(d) !== full) {
    throw new Error(label + ' 不是可表示的时刻：' + full + '（补秒后回读不等值）');
  }
  return full;
}

function mustTime(label, raw, side) {
  return normalizeTime(label, raw, side === 'end' ? 'end' : 'start');
}

function parseClock(s) {
  const m = CLOCK_RE.exec(String(s).replace('T', ' '));
  if (!m) {
    return null;
  }
  return new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6])
  );
}

function plusOneSecond(s) {
  const d = parseClock(s);
  if (!d) {
    throw new Error('plusOneSecond 需要 YYYY-MM-DD HH:MM:SS');
  }
  return fmtLocal(new Date(d.getTime() + 1000));
}

function windowPlan(sinceRaw, untilRaw, opts) {
  const o = opts || {};
  const ids = (o.ids || []).filter(function (s) {
    return /^\d+$/.test(String(s));
  });
  if (o.countOnly && o.forceDetail) {
    throw new Error('--count-only 与 --detail 冲突：一次只能要一种面');
  }
  const since = mustTime('since', sinceRaw, 'start');
  const until = mustTime('until', untilRaw, 'end');
  const spanSeconds = Math.round(
    (parseClock(until).getTime() - parseClock(since).getTime()) / 1000
  );
  const wide = spanSeconds > NARROW_SPAN_SECONDS;
  let mode = 'detail';
  if (ids.length > 0) {
    mode = 'by_id';
  } else if (o.countOnly || (wide && !o.forceDetail)) {
    mode = 'aggregate';
  }
  return {
    since: since,
    until: until,
    untilExclusive: plusOneSecond(until),
    spanSeconds: spanSeconds,
    reversed: mode === 'by_id' ? false : spanSeconds < 0,
    wide: wide,
    autoAggregate: mode === 'aggregate' && !o.countOnly,
    ids: ids,
    mode: mode,
  };
}

function parseIdList(raw) {
  const s = String(raw || '').trim();
  if (s === '') {
    return [];
  }
  const ids = s.split(/[,\s]+/).filter(function (x) {
    return x !== '';
  });
  ids.forEach(function (x) {
    if (!/^\d+$/.test(x)) {
      throw new Error('--id 只收逗号分隔的正整数（收到 ' + x + '）');
    }
  });
  if (ids.length > 200) {
    throw new Error('--id 一次最多 200 枚（收到 ' + ids.length + ' 枚）');
  }
  return ids;
}

function escapeLike(raw) {
  return String(raw || '').replace(/[\\%_]/g, '\\$&');
}

function hasFlag(name) {
  const flag = '--' + name;
  return process.argv.some(function (a) {
    return a === flag || a === flag + '=1';
  });
}

function intArg(name, def, lo, hi) {
  const raw = argVal(name);
  if (raw === '') {
    return def;
  }
  if (!/^\d+$/.test(raw) || Number(raw) < lo || Number(raw) > hi) {
    throw new Error('--' + name + ' 只收 ' + lo + '..' + hi + ' 的整数（收到 ' + raw + '）');
  }
  return Number(raw);
}

function classifyQueryOutput(text) {
  const s = String(text || '');
  const trimmed = s.trim();
  if (/Fatal error|Allowed memory size|Uncaught \w*Exception|SQLSTATE\[\d+/.test(s)) {
    return { ok: false, kind: 'php_fatal', detail: trimmed.slice(0, 300) };
  }
  if (/^PHP (?:Parse|Syntax) error/m.test(s)) {
    return { ok: false, kind: 'php_parse', detail: trimmed.slice(0, 300) };
  }
  if (/\bno pdo\b/.test(s)) {
    return { ok: false, kind: 'no_pdo', detail: trimmed.slice(0, 300) };
  }
  let j = null;
  try {
    j = JSON.parse(trimmed);
  } catch (e) {
    return { ok: false, kind: 'unparsed', detail: String((e && e.message) || e).slice(0, 200) };
  }
  if (!j || typeof j !== 'object') {
    return { ok: false, kind: 'bad_shape', detail: '输出不是对象' };
  }
  if (j.table === false) {
    return { ok: false, kind: 'no_table', detail: '站点没有 tenonrail_crash_logs 表' };
  }
  if (!('windowCount' in j)) {
    return { ok: false, kind: 'bad_shape', detail: '输出 JSON 缺 windowCount 字段' };
  }
  return { ok: true, kind: 'ok', json: j };
}

// 自动排障使用调用方创建的独占目录，不读写共享 dump。普通命令也返回实际路径及摘要。
function storeQuery(text, isolated) {
  const sha256 = require('crypto').createHash('sha256').update(text).digest('hex');
  if (isolated) {
    if (!/^tenonrail-debug-[a-zA-Z0-9]{6}$/.test(isolated)) throw Error('排障取件目录名不合法');
    const dir = path.join(require('os').tmpdir(), isolated);
    if (!fs.lstatSync(dir).isDirectory()) throw Error('排障取件目录无效');
    const dump = path.join(dir, 'rows.json');
    fs.writeFileSync(dump, text, { flag: 'wx', mode: 0o600 });
    return { dump, sha256, dumpErr: '', ephemeral: true };
  }
  let dump = path.join(__dirname, '..', '.tmp-crash-logs.json');
  try { fs.writeFileSync(dump, text); }
  catch (e) {
    dump = path.join(require('os').tmpdir(), 'tenonrail-crash-logs.json');
    fs.writeFileSync(dump, text);
  }
  return { dump, sha256, dumpErr: '', ephemeral: false };
}

const now = new Date();
const hoursRaw = argVal('hours');
const sinceRaw = argVal('since') || argVal('from');
const untilRaw = argVal('until') || argVal('to');
const countOnly = hasFlag('count-only');
const forceDetail = hasFlag('detail');
const ids = parseIdList(argVal('id'));
const maxRows = intArg('max-rows', MAX_ROWS_DEFAULT, 1, MAX_ROWS_UPPER);
const plan = windowPlan(
  sinceRaw ||
    fmtLocal(
      new Date(
        now.getTime() -
          (hoursRaw && /^\d+(\.\d+)?$/.test(hoursRaw) ? Number(hoursRaw) : 2) * 3600 * 1000
      )
    ),
  untilRaw || fmtLocal(now),
  { countOnly: countOnly, forceDetail: forceDetail, ids: ids }
);
const since = plan.since;
const until = plan.until;
if (plan.reversed) {
  throw new Error('时间窗颠倒：since ' + since + ' 晚于 until ' + until);
}
const probe = argVal('probe').replace(/[\u0000-\u001f\u007f]/g, '');
const probeLike = escapeLike(probe);
const source = argVal('source').replace(/[^a-z0-9_-]/gi, '');
const userRaw = argVal('users') || argVal('user') || argVal('uid');
const userIds = String(userRaw || '')
  .split(/[,\s]+/)
  .filter(function (id) {
    return /^\d+$/.test(id);
  });
const ota = (argVal('ota') || argVal('rev')).replace(/[^0-9A-Za-z._-]/g, '');
const apk = (argVal('apk') || argVal('ver')).replace(/[^0-9A-Za-z._-]/g, '');

const php = [
  '<?php',
  'declare(strict_types=1);',
  '$since = ' + JSON.stringify(since) + ';',
  '$until = ' + JSON.stringify(until) + ';',
  '$probe = ' + JSON.stringify(probe) + ';',
  '$probeLike = ' + JSON.stringify(probeLike) + ';',
  '$source = ' + JSON.stringify(source) + ';',
  '$userIds = ' + JSON.stringify(userIds) + ';',
  '$ota = ' + JSON.stringify(ota) + ';',
  '$apk = ' + JSON.stringify(apk) + ';',
  '$untilX = ' + JSON.stringify(plan.untilExclusive) + ';',
  '$detailLimit = ' + (plan.mode === 'aggregate' ? 0 : maxRows) + ';',
  '$aggFull = ' + (plan.mode === 'aggregate' ? 'true' : 'false') + ';',
  '$idIn = ' + JSON.stringify(ids.join(',')) + ';',
  '$pdo = require \'' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.deployPath') + '/api/db_connect.php\';',
  'if (!$pdo instanceof PDO) {',
  '    fwrite(STDERR, "no pdo\\n");',
  '    exit(1);',
  '}',
  '$has = $pdo->query("SHOW TABLES LIKE \'tenonrail_crash_logs\'")->fetch();',
  'if (!$has) {',
  '    echo json_encode([\'table\' => false, \'items\' => []], JSON_UNESCAPED_UNICODE);',
  '    exit;',
  '}',
  '$cnt = (int) $pdo->query(\'SELECT COUNT(*) FROM tenonrail_crash_logs\')->fetchColumn();',
  '$where = $idIn !== \'\' ? \'1=1\' : \'created_at >= ? AND created_at < ?\';',
  '$params = $idIn !== \'\' ? [] : [$since, $untilX];',
  'if ($idIn !== \'\') { $where .= \' AND id IN (\' . $idIn . \')\'; }',
  'if ($probe !== \'\') {',
  '    $where .= \' AND message LIKE ?\';',
  '    $params[] = \'%\' . $probeLike . \'%\';',
  '}',
  'if ($source !== \'\') {',
  '    $where .= \' AND source = ?\';',
  '    $params[] = $source;',
  '}',
  'if (count($userIds) === 1) {',
  '    $where .= \' AND user_id = ?\';',
  '    $params[] = (int) $userIds[0];',
  '} elseif (count($userIds) > 1) {',
  '    $in = implode(\',\', array_fill(0, count($userIds), \'?\'));',
  '    $where .= \' AND user_id IN (\' . $in . \')\';',
  '    foreach ($userIds as $uid) { $params[] = (int) $uid; }',
  '}',
  'if ($ota !== \'\') {',
  '    $where .= \' AND ota_revision = ?\';',
  '    $params[] = $ota;',
  '}',
  'if ($apk !== \'\') {',
  '    $where .= \' AND app_version = ?\';',
  '    $params[] = $apk;',
  '}',
  '$win = $pdo->prepare(\'SELECT COUNT(*) FROM tenonrail_crash_logs WHERE \' . $where);',
  '$win->execute($params);',
  '$crashCount = (int) $win->fetchColumn();',
  '$windowCount = $crashCount;',
  '$acceptCount = 0;',
  '$truncated = false;',
  '$agg = [];',
  '$qDay = $pdo->prepare(\'SELECT DATE(created_at) AS day, COUNT(*) AS n FROM tenonrail_crash_logs WHERE \' . $where . \' GROUP BY day ORDER BY day DESC LIMIT 400\');',
  '$qDay->execute($params);',
  '$rowsDay = $qDay->fetchAll(PDO::FETCH_ASSOC);',
  'if (!is_array($rowsDay)) { $rowsDay = []; }',
  'foreach ($rowsDay as $rDay) { $agg[] = [\'log_table\' => \'crash\', \'day\' => (string) $rDay[\'day\'], \'n\' => (int) $rDay[\'n\']]; }',
  '$aggUser = [];',
  '$aggProbe = [];',
  'if ($aggFull) {',
  '    $qU = $pdo->prepare(\'SELECT user_id, COUNT(*) AS n FROM tenonrail_crash_logs WHERE \' . $where . \' GROUP BY user_id ORDER BY n DESC LIMIT 200\');',
  '    $qU->execute($params);',
  '    $rowsU = $qU->fetchAll(PDO::FETCH_ASSOC);',
  '    if (!is_array($rowsU)) { $rowsU = []; }',
  '    foreach ($rowsU as $rU) { $aggUser[] = [\'log_table\' => \'crash\', \'user_id\' => (int) $rU[\'user_id\'], \'n\' => (int) $rU[\'n\']]; }',
  '    $qP = $pdo->prepare("SELECT SUBSTRING_INDEX(message, \' \', -1) AS fp, COUNT(*) AS n FROM tenonrail_crash_logs WHERE " . $where . " GROUP BY fp ORDER BY n DESC LIMIT 200");',
  '    $qP->execute($params);',
  '    $rowsP = $qP->fetchAll(PDO::FETCH_ASSOC);',
  '    if (!is_array($rowsP)) { $rowsP = []; }',
  '    foreach ($rowsP as $rP) { $aggProbe[] = [\'log_table\' => \'crash\', \'fp\' => (string) $rP[\'fp\'], \'n\' => (int) $rP[\'n\']]; }',
  '}',
  '$sql = "SELECT id, created_at, user_id, source, level, message, "',
  '    . "IFNULL(extra,\'\') AS extra, "',
  '    . "LEFT(IFNULL(stack,\'\'), 400) AS stack, "',
  '    . "app_version, ota_revision, android_release, "',
  '    . "LEFT(device, 80) AS device, native_engine "',
  '    . "FROM tenonrail_crash_logs "',
  '    . "WHERE " . $where . " "',
  '    . "ORDER BY id DESC";',
  '$sql .= " LIMIT " . $detailLimit;',
  '$stmt = $pdo->prepare($sql);',
  '$stmt->execute($params);',
  '$items = $stmt->fetchAll(PDO::FETCH_ASSOC);',
  'if (!is_array($items)) { $items = []; }',
  'if ($detailLimit > 0 && $crashCount > count($items)) { $truncated = true; }',
  'foreach ($items as &$itC) { $itC[\'log_table\'] = \'crash\'; }',
  'unset($itC);',
  '$wantAcc = ($source === \'\' || $source === \'accept\' || $probe !== \'\');',
  '$hasAcc = $pdo->query("SHOW TABLES LIKE \'tenonrail_accept_events\'")->fetch();',
  'if ($wantAcc && $hasAcc) {',
  '    $aw = $idIn !== \'\' ? \'1=1\' : \'created_at >= ? AND created_at < ?\';',
  '    $ap = $idIn !== \'\' ? [] : [$since, $untilX];',
  '    if ($idIn !== \'\') { $aw .= \' AND id IN (\' . $idIn . \')\'; }',
  '    if ($probe !== \'\') { $aw .= \' AND message LIKE ?\'; $ap[] = \'%\' . $probeLike . \'%\'; }',
  '    if ($source === \'accept\') { $aw .= \' AND source = ?\'; $ap[] = \'accept\'; }',
    '    if (count($userIds) === 1) { $aw .= \' AND user_id = ?\'; $ap[] = (int) $userIds[0]; }',
    '    elseif (count($userIds) > 1) { $inA = implode(\',\', array_fill(0, count($userIds), \'?\')); $aw .= \' AND user_id IN (\' . $inA . \')\'; foreach ($userIds as $uidA) { $ap[] = (int) $uidA; } }',
  '    if ($ota !== \'\') { $aw .= \' AND ota_revision = ?\'; $ap[] = $ota; }',
  '    if ($apk !== \'\') { $aw .= \' AND app_version = ?\'; $ap[] = $apk; }',
  '    $winA = $pdo->prepare(\'SELECT COUNT(*) FROM tenonrail_accept_events WHERE \' . $aw);',
  '    $winA->execute($ap);',
  '    $acceptCount = (int) $winA->fetchColumn();',
  '    $windowCount += $acceptCount;',
  '    $qDayA = $pdo->prepare(\'SELECT DATE(created_at) AS day, COUNT(*) AS n FROM tenonrail_accept_events WHERE \' . $aw . \' GROUP BY day ORDER BY day DESC LIMIT 400\');',
  '    $qDayA->execute($ap);',
  '    $rowsDayA = $qDayA->fetchAll(PDO::FETCH_ASSOC);',
  '    if (!is_array($rowsDayA)) { $rowsDayA = []; }',
  '    foreach ($rowsDayA as $rDayA) { $agg[] = [\'log_table\' => \'accept\', \'day\' => (string) $rDayA[\'day\'], \'n\' => (int) $rDayA[\'n\']]; }',
  '    if ($aggFull) {',
  '        $qUA = $pdo->prepare(\'SELECT user_id, COUNT(*) AS n FROM tenonrail_accept_events WHERE \' . $aw . \' GROUP BY user_id ORDER BY n DESC LIMIT 200\');',
  '        $qUA->execute($ap);',
  '        $rowsUA = $qUA->fetchAll(PDO::FETCH_ASSOC);',
  '        if (!is_array($rowsUA)) { $rowsUA = []; }',
  '        foreach ($rowsUA as $rUA) { $aggUser[] = [\'log_table\' => \'accept\', \'user_id\' => (int) $rUA[\'user_id\'], \'n\' => (int) $rUA[\'n\']]; }',
  '        $qPA = $pdo->prepare("SELECT SUBSTRING_INDEX(message, \' \', -1) AS fp, COUNT(*) AS n FROM tenonrail_accept_events WHERE " . $aw . " GROUP BY fp ORDER BY n DESC LIMIT 200");',
  '        $qPA->execute($ap);',
  '        $rowsPA = $qPA->fetchAll(PDO::FETCH_ASSOC);',
  '        if (!is_array($rowsPA)) { $rowsPA = []; }',
  '        foreach ($rowsPA as $rPA) { $aggProbe[] = [\'log_table\' => \'accept\', \'fp\' => (string) $rPA[\'fp\'], \'n\' => (int) $rPA[\'n\']]; }',
  '    }',
  '    $sqlA = "SELECT id, created_at, user_id, source, level, message, "',
  '        . "IFNULL(extra,\'\') AS extra, "',
  '        . "LEFT(IFNULL(stack,\'\'), 400) AS stack, "',
  '        . "app_version, ota_revision, android_release, "',
  '        . "LEFT(device, 80) AS device, native_engine "',
  '        . "FROM tenonrail_accept_events WHERE " . $aw . " ORDER BY id DESC";',
  '    $sqlA .= " LIMIT " . $detailLimit;',
  '    $stA = $pdo->prepare($sqlA);',
  '    $stA->execute($ap);',
  '    $acc = $stA->fetchAll(PDO::FETCH_ASSOC);',
  '    if (!is_array($acc)) { $acc = []; }',
  '    if ($detailLimit > 0 && $acceptCount > count($acc)) { $truncated = true; }',
  '    foreach ($acc as &$itA) { $itA[\'log_table\'] = \'accept\'; }',
  '    unset($itA);',
  '    $items = array_merge($items, $acc);',
  '    usort($items, function ($a, $b) {',
  '        $ta = (string) ($a[\'created_at\'] ?? \'\');',
  '        $tb = (string) ($b[\'created_at\'] ?? \'\');',
  '        if ($ta === $tb) { return ((int) ($b[\'id\'] ?? 0)) - ((int) ($a[\'id\'] ?? 0)); }',
  '        return strcmp($tb, $ta);',
  '    });',
  '}',
  'foreach ($items as &$it) {',
  '    $uid = (int) ($it[\'user_id\'] ?? 0);',
  '    $t = (string) ($it[\'created_at\'] ?? \'\');',
  '    $ex = json_decode((string) ($it[\'extra\'] ?? \'\'), true);',
  '    if (!is_array($ex)) { $ex = []; }',
  '    $apkRaw = trim((string) ($it[\'app_version\'] ?? \'\'));',
  '    $otaRaw = trim((string) ($it[\'ota_revision\'] ?? \'\'));',
  '    $apkFill = $apkRaw;',
  '    $otaFill = $otaRaw;',
  '    $apkSrc = $apkRaw !== \'\' ? \'row\' : \'\';',
  '    $otaSrc = $otaRaw !== \'\' ? \'row\' : \'\';',
  '    if ($apkFill === \'\' && trim((string) ($ex[\'apk\'] ?? \'\')) !== \'\') { $apkFill = trim((string) $ex[\'apk\']); $apkSrc = \'extra\'; }',
  '    if ($apkFill === \'\' && trim((string) ($ex[\'local\'] ?? \'\')) !== \'\') { $apkFill = trim((string) $ex[\'local\']); $apkSrc = \'extra\'; }',
  '    if ($otaFill === \'\' && trim((string) ($ex[\'ota\'] ?? \'\')) !== \'\') { $otaFill = trim((string) $ex[\'ota\']); $otaSrc = \'extra\'; }',
  '    if ($otaFill === \'\' && trim((string) ($ex[\'rev\'] ?? \'\')) !== \'\' && (string) $ex[\'rev\'] !== \'0\') { $otaFill = trim((string) $ex[\'rev\']); $otaSrc = \'extra\'; }',
  '    if ($uid > 0 && $t !== \'\') {',
  '        if ($apkFill === \'\') {',
  '            $q = $pdo->prepare(\'SELECT app_version FROM tenonrail_crash_logs WHERE user_id = ? AND app_version <> \\\'\\\' AND created_at <= ? ORDER BY id DESC LIMIT 1\');',
  '            $q->execute([$uid, $t]);',
  '            $v = $q->fetchColumn();',
  '            if ($v) { $apkFill = (string) $v; $apkSrc = \'asof\'; }',
  '        }',
  '        if ($otaFill === \'\') {',
  '            $q = $pdo->prepare(\'SELECT ota_revision FROM tenonrail_crash_logs WHERE user_id = ? AND ota_revision <> \\\'\\\' AND created_at <= ? ORDER BY id DESC LIMIT 1\');',
  '            $q->execute([$uid, $t]);',
  '            $v = $q->fetchColumn();',
  '            if ($v) { $otaFill = (string) $v; $otaSrc = \'asof\'; }',
  '        }',
  '    }',
  '    $it[\'apk_raw\'] = $apkRaw;',
  '    $it[\'ota_raw\'] = $otaRaw;',
  '    $it[\'apk_asof\'] = $apkFill;',
  '    $it[\'ota_asof\'] = $otaFill;',
  '    $it[\'apk_src\'] = $apkSrc !== \'\' ? $apkSrc : \'empty\';',
  '    $it[\'ota_src\'] = $otaSrc !== \'\' ? $otaSrc : \'empty\';',
  '}',
  'unset($it);',
  '$aggCapped = (count($agg) >= 400 || count($aggUser) >= 200 || count($aggProbe) >= 200);',
  'echo json_encode(',
  '    [',
  '        \'table\' => true,',
  '        \'count\' => $cnt,',
  '        \'since\' => $since,',
  '        \'until\' => $until,',
  '        \'untilExclusive\' => $untilX,',
  '        \'mode\' => "' + plan.mode + '",',
  '        \'probe\' => $probe,',
  '        \'probeLike\' => $probeLike,',
  '        \'source\' => $source,',
  '        \'userIds\' => $userIds,',
  '        \'ota\' => $ota,',
  '        \'apk\' => $apk,',
  '        \'windowCount\' => $windowCount,',
  '        \'crashCount\' => $crashCount,',
  '        \'acceptCount\' => $acceptCount,',
  '        \'detailLimit\' => $detailLimit,',
  '        \'maxRows\' => ' + maxRows + ',',
  '        \'countOnly\' => ' + (countOnly ? 'true' : 'false') + ',',
  '        \'autoAggregate\' => ' + (plan.autoAggregate ? 'true' : 'false') + ',',
  '        \'ids\' => ' + JSON.stringify(ids) + ',',
  '        \'truncated\' => $truncated,',
  '        \'aggregate\' => $agg,',
  '        \'aggregateCapped\' => $aggCapped,',
  '        \'aggregateUser\' => $aggUser,',
  '        \'aggregateProbe\' => $aggProbe,',
  '        \'empty\' => $windowCount === 0 ? \'这个时间窗没有崩溃日志也没有验收事件\' : \'\',',
  '        \'items\' => $items,',
  '    ],',
  '    JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES',
  ');',
].join('\n');

const remote = [
  'set -e',
  'PHPBIN=$(ls -1 /www/server/php/*/bin/php 2>/dev/null | tail -1)',
  'if [ -z "$PHPBIN" ]; then PHPBIN=php; fi',
  '"$PHPBIN" <<\'PHP\'',
  php,
  'PHP',
].join('\n');

if (require.main === module) {
require('./lib/tenonrail-log-auto-query.cjs').assertProject();
const isolated = argVal('isolated-dump');
if (process.argv.some(a => a.startsWith('--isolated-dump')) && !/^tenonrail-debug-[a-zA-Z0-9]{6}$/.test(isolated)) {
  throw Error('独立排障取件仅接受当轮独占目录');
}
const env = Object.assign(
  {},
  loadEnv(path.join(path.join(require('./lib/tenonrail-paths.cjs').projectHome(), '_ximu-seed', 'deploy.local.env'))),
  loadEnv(path.join(__dirname, 'deploy.local.env'))
);

const { Client } = require(SSH2_PATH);
const conn = new Client();
conn
  .on('ready', () => {
    conn.exec(remote, (err, stream) => {
      if (err) {
        failNamed('ssh_exec', err.message);
        conn.end();
        process.exit(2);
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
        if (status !== 0) {
          failNamed('ssh_exit', 'code=' + code + ' signal=' + signal);
          conn.end();
          return process.exit(status);
        }
        const verdict = classifyQueryOutput(out);
        let meta = { bytes: Buffer.byteLength(out), ok: 0, kind: verdict.kind };
        if (verdict.ok) {
          try { Object.assign(meta, storeQuery(out, isolated)); }
          catch (err) {
            failNamed('dump_write', err.code || '取件失败');
            conn.end();
            return process.exit(2);
          }
          const j = verdict.json;
          meta.ok = 1;
          meta.mode = j.mode;
          meta.windowCount = j.windowCount;
          meta.crashCount = j.crashCount;
          meta.acceptCount = j.acceptCount;
          meta.items = Array.isArray(j.items) ? j.items.length : 0;
          meta.truncated = j.truncated === true ? 1 : 0;
          meta.aggDays = Array.isArray(j.aggregate) ? j.aggregate.length : 0;
          meta.aggUsers = Array.isArray(j.aggregateUser) ? j.aggregateUser.length : 0;
          meta.aggProbes = Array.isArray(j.aggregateProbe) ? j.aggregateProbe.length : 0;
          meta.since = j.since;
          meta.until = j.until;
          meta.untilExclusive = j.untilExclusive;
          meta.probe = j.probe;
          meta.source = j.source;
          meta.userIds = j.userIds;
          meta.ota = j.ota;
          meta.apk = j.apk;
          meta.empty = j.empty || '';
        } else {
          meta.detail = verdict.detail;
        }
        process.stdout.write(JSON.stringify(meta) + '\n');
        if (!verdict.ok) {
          failNamed(verdict.kind, verdict.detail);
          conn.end();
          process.exit(code > 0 ? code : 2);
          return;
        }
        process.stderr.write(
          '\n[sdy] 北京时间 窗=' +
            since +
            ' → ' +
            until +
            (plan.mode === 'by_id'
              ? '（按 id 取 ' + ids.join(',') + '，这一面不套时间窗）'
              : '（查询用 created_at < ' + plan.untilExclusive + '，右端整秒也在窗内）') +
            (probe ? ' probe=' + probe : '') +
            (source ? ' source=' + source : '') +
            (userIds.length ? ' user=' + userIds.join(',') : '') +
            (ota ? ' ota=' + ota : '') +
            (apk ? ' apk=' + apk : '') +
            (plan.mode === 'aggregate'
              ? '。面=聚合（行数＋按天／按用户／按探针分布，明细取零行）' +
                (plan.autoAggregate
                  ? '：窗宽 ' +
                    Math.round(plan.spanSeconds / 3600) +
                    ' 小时自动走聚合，要明细就加 --id 或收窄到 ' +
                    Math.round(NARROW_SPAN_SECONDS / 3600) +
                    ' 小时内或 --detail 强取'
                  : '：--count-only')
              : '') +
            (plan.mode === 'detail' && plan.wide
              ? '。面=明细（--detail 强取宽窗）'
              : '') +
            (meta.truncated
              ? '。明细已按 --max-rows=' + maxRows + ' 截到最新若干行，整窗真值看 windowCount；要整窗分布加 --count-only'
              : '') +
            '。dump 已按 id 新→旧。从最新 id 往前读。禁止把北京时间当 UTC 减 8 小时。仅报错/闪退排障才必须跑 node scripts/tenonrail-debug-settle.cjs；过不了不准回人。加功能对照不跑 settle。铁证当轮改那一层；无铁证按域补满该探针主链和支路层字段。\n'
        );
        if (Number(meta.windowCount) === 0) {
          process.stderr.write('这个时间窗没有崩溃日志也没有验收事件\n');
        }
        conn.end();
        const dump = meta.dump;
        const wantSettle = !isolated && (
          process.argv.indexOf('--debug') >= 0 || String(process.env.SDY_SETTLE || '') === '1');
        if (!wantSettle) {
          process.exit(status);
          return;
        }
        const settleJs = path.join(__dirname, 'tenonrail-debug-settle.cjs');
        const settleArgs = [settleJs, '--dump', dump];
        if (probe) settleArgs.push('--probe', probe);
        const st = spawnSync(process.execPath, settleArgs, {
          encoding: 'utf8',
          cwd: path.join(__dirname, '..'),
        });
        if (st.stdout) process.stdout.write(st.stdout);
        if (st.stderr) process.stderr.write(st.stderr);
        const settleCode = require('./lib/tenonrail-exit-codes.cjs').childExit(st.status, st.signal, st.error);
        process.exit(settleCode !== 0 ? settleCode : status);
      });
    });
  })
  .on('error', (e) => {
    failNamed('ssh_connect', (e && e.message) || String(e));
    process.exit(2);
  });

  conn.connect({
    host: env.XIMU_SSH_HOST || env.SDY_SSH_HOST,
    port: Number(env.XIMU_SSH_PORT || env.SDY_SSH_PORT || 22),
    username: env.XIMU_SSH_USER || env.SDY_SSH_USER,
    privateKey: (function () {
      const keyPath = env.XIMU_SSH_KEY || env.SDY_SSH_KEY || require('node:path').join(require('node:os').homedir(), '.ssh/tenonrail_root_ed25519_20261024');
      return fs.existsSync(keyPath) ? fs.readFileSync(keyPath) : undefined;
    })(),
    readyTimeout: 30000,
  });
}

function failNamed(kind, detail) {
  process.stderr.write(
    '\n[sdy] 取数失败（' +
      kind +
      '）：窗=' +
      since +
      ' → ' +
      until +
      '（created_at < ' +
      plan.untilExclusive +
      '）' +
      (probe ? ' probe=' + probe : '') +
      '。' +
      String(detail || '').slice(0, 300) +
      '\n这不算读数：没拿到行不等于「这个时间窗没有崩溃日志」。跨天窗口改用 --count-only，明细用 --max-rows 收口。\n'
  );
}

module.exports = {
  storeQuery: storeQuery,
  TIME_RE: TIME_RE,
  NARROW_SPAN_SECONDS: NARROW_SPAN_SECONDS,
  MAX_ROWS_DEFAULT: MAX_ROWS_DEFAULT,
  MAX_ROWS_UPPER: MAX_ROWS_UPPER,
  normalizeTime: normalizeTime,
  mustTime: mustTime,
  parseClock: parseClock,
  plusOneSecond: plusOneSecond,
  windowPlan: windowPlan,
  parseIdList: parseIdList,
  escapeLike: escapeLike,
  classifyQueryOutput: classifyQueryOutput,
  phpBody: php,
  remoteScript: remote,
};
