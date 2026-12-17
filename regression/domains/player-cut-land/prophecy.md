# player-cut-land

预言：切曲后声对、迷你标题对时，字幕与 PCM/水墨微型波形必须跟正在响的那一首。引擎已跳到第三首时不得用第二首包空等到超时仍留第一首字。包有句推完原生槽必须落地（`packLanded`）。A 闸与 10-03 五闸不得放宽。

错法：

- `engine-other` 被改成 `page-stale` 后不再进再推（`pageStaleSkipRepush`）
- `untilEngine` 超时裸 `emptyRepush` 留旧字（`emptyRepushKeepPrev`）
- 用过期 want 包装无关作品（`pushStaleWantPack`）
- `packCueN>0` 仍谎 `packLanded`（`liePackLanded`）
- `inkAtCue` 无视 `trackId`（`inkIgnoreTid`）
- 切曲窗仍要求 `eng === tid` 才推（`loadedPush` 退回双条件）
- 用 `native-skin` 探针结切曲案（`skinAsCutIron`）
