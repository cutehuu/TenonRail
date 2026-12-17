<?php
/**
 * 茶座行为表限速回填 / 清理（§4.5）
 *
 *   php scripts/backfill-chazuo-behavior-daily.php --sleep-ms=300 --batch=400 --phase=ab
 *   php scripts/backfill-chazuo-behavior-daily.php --phase=s
 *
 * phase s：离线重建发现榜/信息流快照
 * phase a：删 7 天前的非 duration_commit
 * phase b：按日写入 chazuo_behavior_daily（30 天以前）；默认随后按日删已核对的明细
 * phase g：批量删超过 72 小时的游客行（user_id=0）
 * phase status：只打印表规模，不改数据
 * --purge=0：只汇总不删明细
 *
 * 禁止在个人中心请求里跑。本机 3306 不通时用 scripts/backfill-chazuo-behavior-daily.cjs SSH。
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "cli only\n");
    exit(1);
}

set_time_limit(0);
ini_set('memory_limit', '256M');

$opts = [
    'sleep-ms' => 300,
    'batch' => 400,
    'phase' => 'abs',
    'purge' => true,
    'db' => '',
    'max-days' => 0,
];
foreach (array_slice($argv, 1) as $arg) {
    if ($arg === '--purge') {
        $opts['purge'] = true;
        continue;
    }
    if (preg_match('/^--([a-z0-9-]+)=(.*)$/', $arg, $m)) {
        $key = $m[1];
        if ($key === 'purge') {
            $opts['purge'] = ($m[2] === '1' || $m[2] === 'true');
        } elseif (isset($opts[$key])) {
            $opts[$key] = is_int($opts[$key]) || $key === 'sleep-ms' || $key === 'batch' || $key === 'max-days'
                ? (int) $m[2]
                : $m[2];
        }
    }
}

$dbPath = $opts['db'] !== ''
    ? $opts['db']
    : (is_file('/www/wwwroot/example.com/your-project/api/db_connect.php')
        ? '/www/wwwroot/example.com/your-project/api/db_connect.php'
        : dirname(__DIR__) . '/api/db_connect.php');

$pdo = require $dbPath;
if (!$pdo instanceof PDO) {
    fwrite(STDERR, "no pdo\n");
    exit(1);
}

$inc = dirname(__DIR__) . '/includes/sdy_chazuo_behavior.php';
if (is_file($inc)) {
    require_once $inc;
    sdy_chazuo_behavior_ensure($pdo);
} else {
    $pdo->exec("CREATE TABLE IF NOT EXISTS chazuo_behavior_daily (
        user_id INT NOT NULL,
        stat_date DATE NOT NULL,
        listening_seconds INT NOT NULL DEFAULT 0,
        browse_beats INT NOT NULL DEFAULT 0,
        user_nickname VARCHAR(255) NOT NULL DEFAULT '',
        PRIMARY KEY (user_id, stat_date),
        INDEX idx_date (stat_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}
$siteRoot = dirname(dirname($dbPath));
$snapInc = $siteRoot . '/includes/sdy_discover_snap.php';
if (!is_file($snapInc)) {
    $snapInc = dirname(__DIR__) . '/includes/sdy_discover_snap.php';
}
if (is_file($snapInc)) {
    require_once $snapInc;
}
if (!function_exists('sdy_discover_maybe_rebuild_snaps')) {
    fwrite(STDERR, "missing discover snap include\n");
    exit(1);
}

$sleepUs = max(0, (int) $opts['sleep-ms']) * 1000;
$batch = max(50, (int) $opts['batch']);
$phase = strtolower((string) $opts['phase']);
$maxDays = max(0, (int) $opts['max-days']);

function sdy_bf_log(string $msg): void
{
    $line = '[' . date('H:i:s') . '] ' . $msg . "\n";
    fwrite(STDOUT, $line);
}

function sdy_bf_status(PDO $pdo): void
{
    $t = $pdo->query("SHOW TABLE STATUS LIKE 'chazuo_behavior'")->fetch(PDO::FETCH_ASSOC) ?: [];
    $d = $pdo->query("SHOW TABLE STATUS LIKE 'chazuo_behavior_daily'")->fetch(PDO::FETCH_ASSOC) ?: [];
    $mb = static function ($row) {
        return round(((int) ($row['Data_length'] ?? 0) + (int) ($row['Index_length'] ?? 0)) / 1048576, 1);
    };
    sdy_bf_log('chazuo_behavior rows~' . ($t['Rows'] ?? '?') . ' data_mb~' . $mb($t));
    sdy_bf_log('chazuo_behavior_daily rows~' . ($d['Rows'] ?? '?') . ' data_mb~' . $mb($d)
        . ' min=' . (string) $pdo->query('SELECT MIN(stat_date) FROM chazuo_behavior_daily')->fetchColumn()
        . ' max=' . (string) $pdo->query('SELECT MAX(stat_date) FROM chazuo_behavior_daily')->fetchColumn());
    $keep = date('Y-m-d', strtotime('-30 days'));
    $old = $pdo->query(
        "SELECT MIN(event_time) AS min_t, COUNT(*) AS n
         FROM chazuo_behavior
         WHERE event_type='duration_commit' AND user_id>0
           AND event_time < " . $pdo->quote($keep . ' 00:00:00')
    )->fetch(PDO::FETCH_ASSOC) ?: [];
    sdy_bf_log('login duration_commit older than ' . $keep . ' min=' . (string) ($old['min_t'] ?? '') . ' n=' . (string) ($old['n'] ?? '0'));
    $guest = $pdo->query(
        "SELECT MIN(event_time) AS min_t, COUNT(*) AS n
         FROM chazuo_behavior
         WHERE user_id=0 AND event_time < DATE_SUB(NOW(), INTERVAL 72 HOUR)"
    )->fetch(PDO::FETCH_ASSOC) ?: [];
    sdy_bf_log('guest older than 72h min=' . (string) ($guest['min_t'] ?? '') . ' n=' . (string) ($guest['n'] ?? '0'));
}

function sdy_bf_phase_g(PDO $pdo, int $batch, int $sleepUs): void
{
    $cut = date('Y-m-d H:i:s', strtotime('-72 hours'));
    sdy_bf_log("phase G: drop user_id=0 before {$cut}, batch={$batch}");
    $deleted = 0;
    $stmt = $pdo->prepare(
        'DELETE FROM chazuo_behavior WHERE user_id = 0 AND event_time < :cut LIMIT ' . (int) $batch
    );
    while (true) {
        $stmt->execute([':cut' => $cut]);
        $n = $stmt->rowCount();
        $deleted += $n;
        if ($n > 0 && ($deleted % (max(1, $batch * 5)) === 0 || $n < $batch)) {
            sdy_bf_log("  guest: deleted {$deleted}");
        }
        if ($n < $batch) {
            break;
        }
        sdy_bf_sleep($sleepUs);
    }
    sdy_bf_log("phase G done {$deleted}");
}

function sdy_bf_sleep(int $sleepUs): void
{
    if ($sleepUs > 0) {
        usleep($sleepUs);
    }
}

function sdy_bf_phase_a(PDO $pdo, int $batch, int $sleepUs): void
{
    $cut = date('Y-m-d 00:00:00', strtotime('-7 days'));
    $types = ['visit', 'play', 'pause', 'seek', 'heartbeat', 'ratechange', 'volumechange', 'ended', 'search'];
    sdy_bf_log("phase A: drop non-duration_commit before {$cut}, batch={$batch}");
    foreach ($types as $type) {
        $deleted = 0;
        $stmt = $pdo->prepare(
            'DELETE FROM chazuo_behavior WHERE event_type = :t AND event_time < :cut LIMIT ' . (int) $batch
        );
        while (true) {
            $stmt->execute([':t' => $type, ':cut' => $cut]);
            $n = $stmt->rowCount();
            $deleted += $n;
            if ($n > 0 && ($deleted % (max(1, $batch * 5)) === 0 || $n < $batch)) {
                sdy_bf_log("  {$type}: deleted {$deleted}");
            }
            if ($n < $batch) {
                break;
            }
            sdy_bf_sleep($sleepUs);
        }
        if ($deleted > 0) {
            sdy_bf_log("  {$type}: done {$deleted}");
        }
    }
    sdy_bf_log('phase A done');
}

function sdy_bf_upsert_day(PDO $pdo, string $day): int
{
    $start = $day . ' 00:00:00';
    $end = date('Y-m-d 00:00:00', strtotime($day . ' +1 day'));
    sdy_chazuo_daily_upsert_day($pdo, $day);
    return 0;
}

function sdy_bf_verify_day(PDO $pdo, string $day): bool
{
    $start = $day . ' 00:00:00';
    $end = date('Y-m-d 00:00:00', strtotime($day . ' +1 day'));
    $raw = (int) $pdo->query(
        "SELECT COALESCE(SUM(LEAST(15, slot_sec)), 0)
         FROM (
            SELECT user_id, FLOOR(UNIX_TIMESTAMP(event_time) / 15) AS slot,
                   SUM(COALESCE(duration_seconds, 0)) AS slot_sec
            FROM chazuo_behavior
            WHERE event_type='duration_commit' AND user_id>0
              AND event_time >= " . $pdo->quote($start) . ' AND event_time < ' . $pdo->quote($end) . '
              AND COALESCE(duration_seconds, 0) > 0
            GROUP BY user_id, slot
         ) sdy_bf_slots"
    )->fetchColumn();
    $daily = (int) $pdo->query(
        'SELECT COALESCE(SUM(listening_seconds),0) FROM chazuo_behavior_daily WHERE stat_date = ' . $pdo->quote($day)
    )->fetchColumn();
    return $raw === $daily;
}

function sdy_bf_phase_b(PDO $pdo, int $sleepUs, int $maxDays, bool $purge, int $batch): void
{
    $keepFrom = date('Y-m-d', strtotime('-30 days'));
    $min = $pdo->query(
        "SELECT MIN(event_time) FROM chazuo_behavior
         WHERE event_type='duration_commit' AND user_id>0 AND event_time < " . $pdo->quote($keepFrom . ' 00:00:00')
    )->fetchColumn();
    if (!$min) {
        sdy_bf_log("phase B: no duration_commit before {$keepFrom}");
        return;
    }
    $day = substr((string) $min, 0, 10);
    sdy_bf_log("phase B: daily from {$day} to < {$keepFrom}");
    $n = 0;
    while ($day < $keepFrom) {
        $rows = sdy_bf_upsert_day($pdo, $day);
        $n++;
        sdy_bf_log("  {$day} upsert~{$rows}");
        if ($purge && sdy_bf_verify_day($pdo, $day)) {
            $start = $day . ' 00:00:00';
            $end = date('Y-m-d 00:00:00', strtotime($day . ' +1 day'));
            $del = 0;
            $stmt = $pdo->prepare(
                "DELETE FROM chazuo_behavior
                 WHERE event_type='duration_commit' AND user_id>0
                   AND event_time >= :s AND event_time < :e
                 LIMIT " . (int) $batch
            );
            while (true) {
                $stmt->execute([':s' => $start, ':e' => $end]);
                $c = $stmt->rowCount();
                $del += $c;
                if ($c < $batch) {
                    break;
                }
                sdy_bf_sleep($sleepUs);
            }
            sdy_bf_log("  {$day} purged {$del}");
        } elseif ($purge) {
            sdy_bf_log("  {$day} verify mismatch, skip purge");
        }
        if ($maxDays > 0 && $n >= $maxDays) {
            sdy_bf_log("phase B stop after {$maxDays} days (resume later)");
            return;
        }
        $day = date('Y-m-d', strtotime($day . ' +1 day'));
        sdy_bf_sleep($sleepUs);
    }
    sdy_bf_log('phase B done');
}

sdy_bf_log('start phase=' . $phase . ' sleep-ms=' . (int) $opts['sleep-ms'] . ' purge=' . ($opts['purge'] ? '1' : '0'));
if ($phase === 'status') {
    sdy_bf_status($pdo);
    exit(0);
}
$doA = in_array($phase, ['a', 'ab', 'abs', 'all'], true);
$doB = in_array($phase, ['b', 'ab', 'abs', 'bg', 'all'], true);
$doG = in_array($phase, ['g', 'ag', 'bg', 'all'], true);
$doS = in_array($phase, ['s', 'abs', 'snap', 'all'], true);
if ($doA) {
    sdy_bf_phase_a($pdo, $batch, $sleepUs);
}
if ($doB) {
    sdy_bf_phase_b($pdo, $sleepUs, $maxDays, $opts['purge'], $batch);
}
if ($doG) {
    sdy_bf_phase_g($pdo, $batch, $sleepUs);
}
if ($doS) {
    sdy_bf_log('phase S: discover snaps');
    sdy_discover_maybe_rebuild_snaps($pdo);
    $dimInc = $siteRoot . '/includes/sdy_discover_rank_dim_backfill.php';
    if (is_file($dimInc)) {
        require_once $dimInc;
        sdy_discover_rank_dim_hydrate_snap($pdo);
    }
    $snap = sdy_discover_snap_read($pdo, 'ranks');
    $works = is_array($snap['works'] ?? null) ? $snap['works'] : [];
    sdy_bf_log('phase S done works=' . count($works));
}
sdy_bf_log('all done');
