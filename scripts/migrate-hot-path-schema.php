<?php
/**
 * 热路径表结构迁移：一次建表、补列、建索引。
 *
 *   php scripts/migrate-hot-path-schema.php --db=/path/to/api/db_connect.php
 *
 * 只跑一次；不进网页请求。失败即非零退出，不带请求路径补建。
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "cli only\n");
    exit(1);
}

$dbPath = '';
foreach (array_slice($argv, 1) as $arg) {
    if (preg_match('/^--db=(.*)$/', $arg, $m)) {
        $dbPath = $m[1];
    }
}
if ($dbPath === '') {
    $dbPath = is_file('/www/wwwroot/example.com/your-project/api/db_connect.php')
        ? '/www/wwwroot/example.com/your-project/api/db_connect.php'
        : dirname(__DIR__) . '/api/db_connect.php';
}
$pdo = require $dbPath;
if (!$pdo instanceof PDO) {
    fwrite(STDERR, "no pdo\n");
    exit(1);
}

$errors = [];

function m_run(PDO $pdo, string $sql, string $label, array &$errors): void
{
    try {
        $pdo->exec($sql);
        echo "[OK] {$label}\n";
    } catch (Throwable $e) {
        $errors[] = $label . ': ' . $e->getMessage();
        echo "[FAIL] {$label}: " . $e->getMessage() . "\n";
    }
}

function m_column(PDO $pdo, string $table, string $column, string $ddl, array &$errors): void
{
    try {
        $st = $pdo->query('SHOW COLUMNS FROM `' . str_replace('`', '', $table) . '` LIKE ' . $pdo->quote($column));
        if ($st && $st->fetch()) {
            echo "[OK] {$table}.{$column}\n";
            return;
        }
        $pdo->exec('ALTER TABLE `' . str_replace('`', '', $table) . '` ADD COLUMN ' . $ddl);
        echo "[OK] {$table}.{$column} added\n";
    } catch (Throwable $e) {
        $errors[] = $table . '.' . $column . ': ' . $e->getMessage();
        echo "[FAIL] {$table}.{$column}: " . $e->getMessage() . "\n";
    }
}

function m_index(PDO $pdo, string $table, string $name, string $cols, array &$errors): void
{
    try {
        $st = $pdo->query('SHOW INDEX FROM `' . str_replace('`', '', $table) . '` WHERE Key_name = ' . $pdo->quote($name));
        if ($st && $st->fetch()) {
            echo "[OK] {$table}.{$name}\n";
            return;
        }
        $pdo->exec('CREATE INDEX `' . str_replace('`', '', $name) . '` ON `' . str_replace('`', '', $table) . '` ' . $cols);
        echo "[OK] {$table}.{$name} added\n";
    } catch (Throwable $e) {
        $errors[] = $table . '.' . $name . ': ' . $e->getMessage();
        echo "[FAIL] {$table}.{$name}: " . $e->getMessage() . "\n";
    }
}

m_run($pdo, "CREATE TABLE IF NOT EXISTS audio_listen_quota (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    identity_key VARCHAR(64) NOT NULL,
    listen_date DATE NOT NULL,
    used_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    video_used_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_identity_date (identity_key, listen_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'audio_listen_quota', $errors);
m_column($pdo, 'audio_listen_quota', 'video_used_seconds', '`video_used_seconds` INT UNSIGNED NOT NULL DEFAULT 0', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS chazuo_behavior (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT DEFAULT 0,
    user_nickname VARCHAR(255) DEFAULT '',
    event_type VARCHAR(50) NOT NULL,
    page_id INT NULL,
    title VARCHAR(255) DEFAULT '',
    position_seconds INT DEFAULT NULL,
    duration_seconds INT DEFAULT NULL,
    device VARCHAR(50) DEFAULT '',
    ip_address VARCHAR(100) DEFAULT '',
    user_agent VARCHAR(255) DEFAULT '',
    referrer TEXT,
    details JSON NULL,
    session_id VARCHAR(128) DEFAULT '',
    event_time DATETIME DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_page_time (page_id, event_time),
    INDEX idx_user_time (user_id, event_time),
    INDEX idx_event_page (event_type, page_id, event_time),
    INDEX idx_user_event_time (user_id, event_type, event_time),
    INDEX idx_event_time_user (event_type, event_time, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'chazuo_behavior', $errors);
m_index($pdo, 'chazuo_behavior', 'idx_user_event_time', '(user_id, event_type, event_time)', $errors);
m_index($pdo, 'chazuo_behavior', 'idx_event_time_user', '(event_type, event_time, user_id)', $errors);
m_index($pdo, 'chazuo_behavior', 'idx_visit_dedup', '(event_type, ip_address, page_id, event_time)', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS chazuo_behavior_daily (
    user_id INT NOT NULL,
    stat_date DATE NOT NULL,
    listening_seconds INT NOT NULL DEFAULT 0,
    browse_beats INT NOT NULL DEFAULT 0,
    user_nickname VARCHAR(255) NOT NULL DEFAULT '',
    online_seconds INT NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, stat_date),
    INDEX idx_date (stat_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'chazuo_behavior_daily', $errors);
m_column($pdo, 'chazuo_behavior_daily', 'online_seconds', '`online_seconds` INT NOT NULL DEFAULT 0', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS sdy_user_listen_pref (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    dim VARCHAR(16) NOT NULL,
    dim_key VARCHAR(64) NOT NULL,
    listen_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    work_hits INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_user_dim (user_id, dim, dim_key),
    KEY idx_user_dim_sec (user_id, dim, listen_seconds)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci", 'sdy_user_listen_pref', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS sdy_rank_work (
    work_id INT UNSIGNED NOT NULL,
    listen_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    like_count INT UNSIGNED NOT NULL DEFAULT 0,
    fav_count INT UNSIGNED NOT NULL DEFAULT 0,
    author_id INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (work_id),
    KEY idx_listen (listen_seconds),
    KEY idx_like (like_count),
    KEY idx_author (author_id),
    KEY idx_fav (fav_count)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'sdy_rank_work', $errors);
m_column($pdo, 'sdy_rank_work', 'fav_count', '`fav_count` INT UNSIGNED NOT NULL DEFAULT 0', $errors);
m_index($pdo, 'sdy_rank_work', 'idx_fav', '(fav_count)', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS sdy_rank_author (
    author_id INT UNSIGNED NOT NULL,
    listen_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (author_id),
    KEY idx_listen (listen_seconds)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'sdy_rank_author', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS sdy_rank_dim (
    dim VARCHAR(16) NOT NULL,
    dim_key VARCHAR(64) NOT NULL,
    listen_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (dim, dim_key),
    KEY idx_dim_sec (dim, listen_seconds)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'sdy_rank_dim', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS sdy_discover_snap (
    kind VARCHAR(32) NOT NULL,
    payload MEDIUMTEXT NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'sdy_discover_snap', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS sdy_discover_meta (
    k VARCHAR(64) NOT NULL,
    v VARCHAR(255) NOT NULL DEFAULT '',
    PRIMARY KEY (k)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'sdy_discover_meta', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS sdy_work_favs (
    work_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (work_id, user_id),
    KEY idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'sdy_work_favs', $errors);

m_column($pdo, 'sdy_moments', 'title', "`title` VARCHAR(100) NOT NULL DEFAULT '' AFTER `content`", $errors);
m_column($pdo, 'sdy_moments', 'square_share_id', '`square_share_id` INT UNSIGNED NOT NULL DEFAULT 0', $errors);
m_index($pdo, 'sdy_moments', 'idx_square_share', '(`square_share_id`)', $errors);

m_run($pdo, "CREATE TABLE IF NOT EXISTS sdy_follow_read (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id INT UNSIGNED NOT NULL,
    work_id INT UNSIGNED NOT NULL,
    oss_key VARCHAR(255) NOT NULL DEFAULT '',
    duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
    byte_size INT UNSIGNED NOT NULL DEFAULT 0,
    cue_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    status ENUM('recording','processing','ready','failed') NOT NULL DEFAULT 'recording',
    error_text VARCHAR(255) NOT NULL DEFAULT '',
    kind VARCHAR(16) NOT NULL DEFAULT 'follow',
    parent_id INT UNSIGNED NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    KEY idx_user_updated (user_id, updated_at),
    KEY idx_user_work (user_id, work_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'sdy_follow_read', $errors);
m_column($pdo, 'sdy_follow_read', 'kind', "`kind` VARCHAR(16) NOT NULL DEFAULT 'follow'", $errors);
m_column($pdo, 'sdy_follow_read', 'parent_id', '`parent_id` INT UNSIGNED NOT NULL DEFAULT 0', $errors);
try {
    $pdo->exec('ALTER TABLE `sdy_follow_read` DROP INDEX `uq_user_work`');
    echo "[OK] sdy_follow_read.uq_user_work dropped\n";
} catch (Throwable $e) {
    echo "[SKIP] sdy_follow_read.uq_user_work: " . $e->getMessage() . "\n";
}

m_run($pdo, "CREATE TABLE IF NOT EXISTS sdy_square_share (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id INT UNSIGNED NOT NULL,
    work_id INT UNSIGNED NOT NULL,
    take_id INT UNSIGNED NOT NULL,
    status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
    reject_reason VARCHAR(255) NOT NULL DEFAULT '',
    moment_id INT UNSIGNED NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL,
    reviewed_at DATETIME NULL,
    reviewer_id INT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uq_take (take_id),
    KEY idx_status (status, created_at),
    KEY idx_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4", 'sdy_square_share', $errors);

$siteRoot = dirname(dirname($dbPath));
$boot = $siteRoot . '/includes/sdy_chazuo_api_boot.php';
if (is_file($boot)) {
    try {
        require_once $boot;
        sdy_ensure_moments_tables($pdo);
        echo "[OK] moments tables\n";
    } catch (Throwable $e) {
        $errors[] = 'moments tables: ' . $e->getMessage();
        echo "[FAIL] moments tables: " . $e->getMessage() . "\n";
    }
} else {
    echo "[SKIP] moments tables: boot not found\n";
}

m_index($pdo, 'conversations', 'idx_user1', '(user1_id)', $errors);
m_index($pdo, 'conversations', 'idx_user2', '(user2_id)', $errors);
m_index($pdo, 'sdy_comment_notifications', 'idx_owner_read', '(moment_owner_id, is_read)', $errors);
m_index($pdo, 'sdy_like_notifications', 'idx_owner_read', '(moment_owner_id, is_read)', $errors);

if ($errors) {
    fwrite(STDERR, "migration failed: " . count($errors) . " error(s)\n");
    exit(1);
}
echo "migration done\n";
