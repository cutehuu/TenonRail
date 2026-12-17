<?php
declare(strict_types=1);
require_once '/www/wwwroot/example.com/your-project/includes/tenonrail_crash_log.php';
$pdo = require '/www/wwwroot/example.com/your-project/api/db_connect.php';
if (!$pdo instanceof PDO) {
    fwrite(STDERR, "no pdo\n");
    exit(1);
}
$desk = sdy_crash_log_issue_desk($pdo, '');
$open = [];
$ship = 0;
foreach (($desk['rows'] ?? []) as $r) {
    if (!is_array($r)) {
        continue;
    }
    if (($r['status'] ?? '') === 'shipped') {
        $ship++;
        continue;
    }
    $open[] = $r;
}
$since = '2026-09-16 20:07:00';
$need = [
    'lyric-font.face', 'apk-gate.purge', 'player-sheet.home-lift', 'apk-gate.resolve',
    'follow-read.lock', 'follow-read.glyph', 'follow-read.fab', 'follow-read.ask',
    'follow-read.nav', 'follow-read.arm', 'follow-read.play', 'native-ui.splash',
];
$likes = [];
foreach ($need as $p) {
    $likes[] = 'message LIKE ' . $pdo->quote('[accept] ' . $p . '%');
}
$sql = 'SELECT created_at, user_id, message, extra, app_version, ota_revision
        FROM sdy_crash_logs
        WHERE created_at >= ' . $pdo->quote($since) . '
          AND source = \'accept\'
          AND (' . implode(' OR ', $likes) . ')
        ORDER BY id DESC LIMIT 400';
$fresh = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
$bag = [];
foreach ($fresh as $row) {
    $msg = (string) $row['message'];
    $probe = preg_match('/^\[accept\]\s+(\S+)/', $msg, $m) ? $m[1] : $msg;
    $ex = sdy_crash_log_parse_extra((string) $row['extra']);
    $reason = (string) ($ex['reason'] ?? '');
    $key = $probe . '|' . $reason . '|' . (string) $row['ota_revision'];
    if (!isset($bag[$key])) {
        $bag[$key] = [
            'probe' => $probe,
            'reason' => $reason === '' ? '空' : $reason,
            'ota' => (string) $row['ota_revision'],
            'apk' => (string) $row['app_version'],
            'n' => 0,
            'users' => [],
            'last' => $row['created_at'],
            'href' => (string) ($ex['href'] ?? ''),
        ];
    }
    $bag[$key]['n']++;
    $uid = (int) $row['user_id'];
    if ($uid > 0) {
        $bag[$key]['users'][$uid] = 1;
    }
}
foreach ($bag as &$b) {
    $b['users'] = array_map('intval', array_keys($b['users']));
}
unset($b);
$sev = ['critical' => 0, 'high' => 0, 'mid' => 0, 'low' => 0];
$named = [];
foreach ($open as $r) {
    $s = (string) ($r['severity'] ?? 'low');
    if (!isset($sev[$s])) {
        $s = 'low';
    }
    $sev[$s]++;
    $title = (string) ($r['title'] ?? '');
    if (in_array($title, $need, true) || $title === 'lyric-font.face') {
        $named[] = [
            'sev' => $s,
            'title' => $title,
            'reason' => $r['reason'] ?? '',
            'n' => $r['n'] ?? 0,
            'n24' => $r['n24'] ?? 0,
            'user_n' => $r['user_n'] ?? 0,
            'last_at' => $r['last_at'] ?? '',
            'last_ota' => $r['last_ota'] ?? '',
        ];
    }
}
echo json_encode([
    'latest_ota_in_logs' => $desk['latest_ota'] ?? '',
    'open_n' => count($open),
    'shipped_n' => $ship,
    'alert_n' => (int) ($desk['alert_n'] ?? 0),
    'sev' => $sev,
    'named_open' => $named,
    'after_hot' => array_values($bag),
    'fresh_n' => count($fresh),
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
