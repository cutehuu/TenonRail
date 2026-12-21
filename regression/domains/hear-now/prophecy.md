# hear-now

出声维修：首页、排行榜、随机第一首、随机下一首、播放列表点选。页可以先开，出声必须引擎里已有该首。列表里已有的一首不准再走整页 `playWork`。

- 排行榜入口是 `playHomeWork`，不是推荐格子的 `playListedWork`。
- 随机第一首不在 `finishOpen` 的 `playAt` 前 `addNext`。首页 `pull` 在历史 `playAt` 的承诺 `barReady` 之后 `attachOne`。miss 后 `addNext` 当前曲再 seek 会绕过 prepare。
- 播放列表点选走 `onPlayQueue` → `playQueue`。已在 `player.queue` 的点选在 `fromHomePlay` 前 `playAt`，不带 `force: true`。列表开着时先 `shouldRefetchCatalog`。`playlist.window` 的 `ui-miss` 是窗位置，不是出声耗时。
- 首页空闲 `attachOne` 不得在迷你条正在播放时留下 JS 队列里没有的下一首。曲终 Exo 会 `MEDIA_ITEM_TRANSITION_REASON_AUTO`，`syncEngineIndex` 对不上标题。`seed` 不进 `barReady` 回调。
- `_advanceTo` 仍 `return played`。补队放在 `then` 里，并用 `_loadToken` 丢掉已经过期的那一次。`left >= 5` 那一枝才清 `_prefetchTried`。
- 列表短接只在 `player.queue[index]` 与点中 id 相同。不重拉时 `highlightQueue`。字幕仍走 `onTrackChange` 的 `fillTrackLyrics`。
- 点亮数字要改两处白：`content-app.css` 与随机页 `player-modes.css`。浅色底未点数字改为 `#000`。沉浸仍白。原生走 `actInk(on)`。网页听单钮保持 `hidden`。
- 空文案：没有可播的这一首。下一首还没进引擎。随机曲还没预装。列表里没有这一首。
- 未开刀只锁方案写了 `attachOne`、`barReady`、`shouldRefetchCatalog`、`actInk(on)`、绕过 prepare。标成已开刀后，套件读 `pull`、`finishOpen`、`playWork`、`fill`、`playQueue`、`onTrackChanged`、列表 `trackchange`、点亮数字、沉浸色和听单钮的真赋值。
