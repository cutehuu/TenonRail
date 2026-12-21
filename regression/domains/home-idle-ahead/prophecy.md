# home-idle-ahead

闲时按序 `addNext` 第一屏（幻灯片 → 为你推荐 → 格子第一批，到 10 停）。有 `playingId` 不准 `prepare` 换表。有 `playback_url` 不再签。点播仍 `SdyPlayDirectFetch.run`。列表仍 `abortOnePrefetch`。

空文案：调度取消不写加载失败。
