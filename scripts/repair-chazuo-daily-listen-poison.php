<?php
/**
 * 修复 chazuo_behavior_daily 的毒数据：listening_seconds > 86400 的行
 * 夹到当日 online_seconds（没有再退 86400）。默认 dry-run，--apply 才写。
 * 用法：php scripts/repair-chazuo-daily-listen-poison.php [--apply] [--limit=N]
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "cli only\n");
    exit(1);
}

$apply = in_array('--apply', $argv, true);
$limit = 500;
$db = '';
foreach ($argv as $arg) {
    if (strpos($arg, '--limit=') === 0) {
        $limit = max(1, (int) substr($arg, 8));
    }
    if (strpos($arg, '--db=') === 0) {
        $db = (string) substr($arg, 5);
    }
}

$dbPath = $db !== ''
    ? $db
    : (is_file('/www/wwwroot/example.com/your-project/api/db_connect.php')
        ? '/www/wwwroot/example.com/your-project/api/db_connect.php'
        : dirname(__DIR__) . '/api/db_connect.php');
$pdo = require $dbPath;
if (!$pdo instanceof PDO) {
    fwrite(STDERR, "[repair] db not configured\n");
    exit(2);
}

$sel = $pdo->prepare(
    'SELECT user_id, stat_date, listening_seconds, online_seconds
     FROM chazuo_behavior_daily
     WHERE listening_seconds > 86400
     ORDER BY stat_date, user_id
     LIMIT :lim'
);
$sel->bindValue(':lim', $limit, PDO::PARAM_INT);
$sel->execute();
$rows = $sel->fetchAll(PDO::FETCH_ASSOC);

echo '[repair] hits=' . count($rows) . ' mode=' . ($apply ? 'apply' : 'dry-run') . "\n";
$n = 0;
foreach ($rows as $r) {
    $old = (int) $r['listening_seconds'];
    $online = (int) $r['online_seconds'];
    $cap = $online > 0 ? $online : 86400;
    $new = min($old, $cap);
    echo '[hit] user_id=' . (int) $r['user_id'] . ' stat_date=' . $r['stat_date']
        . ' old=' . $old . ' -> ' . $new . "\n";
    if ($apply) {
        @file_put_contents(
            '/www/wwwlogs/tenonrail-daily-repair.log',
            date('c') . ' user_id=' . (int) $r['user_id'] . ' stat_date=' . $r['stat_date']
                . ' old=' . $old . ' new=' . $new . "\n",
            FILE_APPEND
        );
        $up = $pdo->prepare(
            'UPDATE chazuo_behavior_daily
             SET listening_seconds = LEAST(listening_seconds, IF(online_seconds > 0, online_seconds, 86400))
             WHERE user_id = :uid AND stat_date = :d AND listening_seconds > 86400'
        );
        $up->execute([':uid' => (int) $r['user_id'], ':d' => $r['stat_date']]);
        $n += $up->rowCount();
    }
}
echo '[repair] updated=' . $n . "\n";
