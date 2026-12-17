# player-lyric-scroll · 预言

过程架子（不算新产品域）。产品仍归 `player-web` / `player-native`。

方案：`docs/鲁班锁-进页立刻跟进度滚动实施方案.md`

## 预言

1. `fillTrackLyrics` 不得只写在 `playAt().then` 之后。
2. `prefetchSplit` 不得把第一次本机出句只放在拆句 GET miss 之后。
3. 歌词合并不抄 `duration`。
4. `fillTrackLyrics` 不得用 80 字 `yuanwen` + 标题注音 + `yinduiyi` skip；只认 `parseSrt(track.srt)`。不得把 `1 AS has_srt` 当已有时间轴。
5. 随机 `afterPlay` 与点播同一套 fill。
6. 空文案原文：`无字幕，请手动滚屏`。
7. 未开刀时套件锁方案原文；开刀后升 L2 `!/`。

## 合格

`regression/local/player-lyric-scroll.cjs`
