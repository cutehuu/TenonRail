# 域 · 网页播放页

**id:** `player-web`

刀 B：网页枝 `#study-extras-overlay` z-index 2411 高于 `.panel-player.is-expanded` 140；资料失败 extra.reason 为 http/fetch。
相关资料 JS 在 `content/player-shell/fullPlayerStudyExtras.js`（`SdyFullPlayerStudyExtras.attach`）；`fullPlayerView` 只转调。
刀 D：`settlePlayerOverlay` 上报学习/分享/评论/队列 extra 含 vis / z / playerZ / sheetKind。资料仍走 `acceptStudyExtras`。
App 枝 sheet 枚举在 player-native。护照不算填满。
拆句云端：`api/lyric-split.php` 按 yp 正文哈希读写 `sdy_lyric_split`；空 id 为 hit 0。
