<?php
/**
 * 重建 sdy_unrecorded_work（无录音作品排除表）。
 *
 *   php scripts/rebuild-unrecorded-works.php
 *   php scripts/rebuild-unrecorded-works.php --db=/path/db_connect.php --include=/path/work_audio.php
 *
 * 本机 3306 不通时用 scripts/rebuild-unrecorded-works.cjs SSH。
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "cli only\n");
    exit(1);
}

$opts = [
    'db' => '',
    'include' => '',
];
foreach (array_slice($argv, 1) as $arg) {
    if (preg_match('/^--(db|include)=(.*)$/', $arg, $m)) {
        $opts[$m[1]] = $m[2];
    }
}

$include = $opts['include'] !== ''
    ? $opts['include']
    : dirname(__DIR__) . '/includes/media/work_audio.php';
if (!is_file($include)) {
    fwrite(STDERR, "missing work_audio.php\n");
    exit(1);
}
require_once $include;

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

$ids = tenonrailUnrecordedWorkRebuild($pdo);
sort($ids);
echo json_encode(
    ['ok' => true, 'unrecorded' => count($ids), 'ids' => $ids],
    JSON_UNESCAPED_UNICODE
) . "\n";
