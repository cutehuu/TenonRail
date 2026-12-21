<?php
declare(strict_types=1);
$pdo = require '/www/wwwroot/example.com/your-project/api/db_connect.php';
if (!$pdo instanceof PDO) {
    fwrite(STDERR, "no pdo\n");
    exit(1);
}
$need = [
    'lyric-font.face', 'apk-gate.purge', 'native-ui.splash', 'player-sheet.home-lift',
    'profile.work-stat', 'player-start.load', 'apk-gate.resolve', 'video.feed',
    'follow-read.list', 'follow-read.fab', 'follow-read.glyph', 'follow-read.lock',
    'follow-read.ask', 'apk.dm', 'video.cover', 'splash.gif', 'follow-read.rec',
    'follow-read.arm', 'follow-read.play', 'follow-read.nav',
];
$marks = [];
foreach ($need as $p) {
    $marks[] = $pdo->quote('[accept] ' . $p);
}
$in = implode(',', $marks);
$sql = 'SELECT created_at, user_id, source, message, extra, app_version, ota_revision
        FROM sdy_crash_logs
        WHERE created_at >= (NOW() - INTERVAL 7 DAY)
          AND (source = \'js\' OR (source = \'accept\' AND message IN (' . $in . ')))
        ORDER BY id DESC LIMIT 2500';
$rows = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
$bag = [];
foreach ($rows as $r) {
    $src = (string) $r['source'];
    $msg = (string) $r['message'];
    $probe = $src === 'js' ? 'js' : $msg;
    if (preg_match('/^\[accept\]\s+(\S+)/', $msg, $m)) {
        $probe = $m[1];
    }
    $ex = json_decode((string) $r['extra'], true);
    if (!is_array($ex)) {
        $ex = [];
    }
    $reason = (string) ($ex['reason'] ?? '');
    $key = $probe . '|' . $reason;
    if (!isset($bag[$key])) {
        $bag[$key] = [
            'probe' => $probe,
            'reason' => $reason,
            'n' => 0,
            'users' => [],
            'last' => $r['created_at'],
            'extra' => $ex,
            'ota' => $r['ota_revision'],
            'apk' => $r['app_version'],
            'msg' => $msg,
        ];
    }
    $bag[$key]['n']++;
    $uid = (int) $r['user_id'];
    if ($uid > 0) {
        $bag[$key]['users'][$uid] = 1;
    }
}
foreach ($bag as &$b) {
    $b['users'] = array_map('intval', array_keys($b['users']));
}
unset($b);
echo json_encode(['n' => count($rows), 'bag' => array_values($bag)], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
