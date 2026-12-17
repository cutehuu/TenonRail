# player-cut-page-stale

预言：点 A 再点 B，引擎已是 B 时，页题/字幕不得仍属 A。

错法：

- 取色回写无 `trackId` 闸（`lateColorNoGate`）
- `paint-empty` 只推一次或不清 `lastNativeUiPushKey`（`oneShotRepush`）
- 用迷你 `titleNow` 冒充页已换（`titleNowAsPage`）
