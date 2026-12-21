# player-cut-cue-stale

预言：点 A 再点 B，声已是 B 时，原生字幕不得仍是 A，也不得 `didRepush=1` 后仍空槽。

错法：

- 晚到取色再走空题 `plug.updateTrack`（`lateColorUpdateTrack`）
- `forceRepush` 同步记成功不等推完（`syncDidRepush`）
- `coverOnly` 曲 id 已变仍保留上一首 cue 表（`coverOnlyKeepPrev`）
- 用迷你 `titleNow` 冒充页已换（`titleNowAsPage`）
