<?php
declare(strict_types=1);
$pdo = require '/www/wwwroot/example.com/your-project/api/db_connect.php';
if (!$pdo instanceof PDO) {
    fwrite(STDERR, "no pdo\n");
    exit(1);
}
$sql = "SELECT source, message, extra, COUNT(*) n, MAX(created_at) last_at, MAX(app_version) apk, MAX(ota_revision) ota
        FROM sdy_crash_logs
        WHERE created_at >= (NOW() - INTERVAL 7 DAY)
          AND (
            message LIKE '[accept] lyric-font.face%'
            OR message LIKE '[accept] apk-gate.purge%'
            OR message LIKE '[accept] native-ui.splash%'
            OR message LIKE '[accept] player-sheet.home-lift%'
            OR message LIKE '[accept] profile.work-stat%'
            OR message LIKE '[accept] player-start.load%'
            OR message LIKE '[accept] apk-gate.resolve%'
            OR message LIKE '[accept] video.feed%'
            OR message LIKE '[accept] follow-read.%'
            OR message LIKE '[accept] apk.dm%'
            OR message LIKE '[accept] video.cover%'
            OR message LIKE '[accept] splash.gif%'
            OR message LIKE 'Uncaught SyntaxError%'
          )
        GROUP BY source, message, extra
        ORDER BY n DESC
        LIMIT 200";
$rows = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
echo json_encode(['n' => count($rows), 'rows' => $rows], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
