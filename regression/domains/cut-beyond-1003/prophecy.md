# 切曲超越 10-03 手感

未开刀。切窗 `holdLivePush` 仍拿旧 `player.track` 对正文；`retryWant` 仍等引擎 id。连点时要点曲已有句也不出，人看见顿、字幕跟正在响。

开工后：切窗 `holdLivePush` 拿 `_loadWantId` 对 `track`；`retryWant` 队列里有要点曲就 `loadedPush`。`onTrackChange` 的 `_cutPending` 不推保持。五闸与拆句 `sid !== tid` 保持。
