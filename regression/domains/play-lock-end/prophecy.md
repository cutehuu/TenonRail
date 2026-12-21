# 域架子 · 灭屏连播收尾

**本目录:** 方案质检，不是第 30 个产品域。产品路径仍归 `player-native` / `random-page`。

合格时（开刀后）：

- `MediaPlaybackService.onEnded`：`last` 且引擎无下一项则收尾，不把 `!queueLive()` 当唯一入口。
- `PlayerCore._onTrackEnded`：`javaNext=1` 不再 `_advanceTo`。
- 随机早切 `prefetchKind` depth 0；自然结束才 `addNext`。
- 不加大 LoadControl；仍 `AUDIO_CONTENT_TYPE_SPEECH`。
- `get_audio.php` 仍在 `DEPLOY_FILES`。
