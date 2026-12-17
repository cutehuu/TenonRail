# player-seq-prefetch · 预言

随机页顺序播卡住：人看见的「预拉 10 首」是 JS 队列 `Math.min(10`，不是引擎窗。引擎仍是 `AHEAD_DEPTH = 3` / `MAX_AHEAD = 3`。否决只改 depth。

补队 `setQueue` 之后必须再 `fillNative` / `fillWeb`。禁止补队后仍吃 `_prefetchTried` 不挂邻。

播放地址只走 `prefetchTrackUrl` → `get_audio.php`。禁止 `addNext` / `<audio>` 挂 `/yp/` 直链。

空文案：没有可预取的下一首；下一首还没准备好；音频需鉴权，请升级客户端。

方案 `docs/鲁班锁-随机顺序播切曲预拉实施方案.md`。套件 `regression/local/player-seq-prefetch.cjs`。

开工闸：窗深两端同号，只改一边仍红。不再单独禁止 `AHEAD_DEPTH = 10`。已开刀锁 `setQueue` 后 `fillNative`/`fillWeb`，禁止挂邻写进 `next`，禁止 `attachOne` / `addNext` 挂裸 `/yp/`。否决只改 depth。
