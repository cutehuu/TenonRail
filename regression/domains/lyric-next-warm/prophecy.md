# 歌词预热窗口 · 质检预言

## 预言

1. 每次切曲，目标曲的歌词请求走 `SdyPlayFirstLane.lyricFetch` 优先道；未走优先道即质检失败。
2. 切曲后下一次切曲前，队列下一首的歌词已进入 `lyricCache` 或 `_tenonrailLyricsLoaded`；未进入即为冷启动残留。
3. `SdyFillTrackLyrics.run` 的同一 id 只发一次请求；网络日志按 id 计数应为 1。

## 反证

- 把 `SdyLyricNextPrefetch.run` 从切曲入口摘掉：目标曲冷字幕复现（fill 首个 loadedPush 晚于声音 >1s）。
- 把 `SdyPlayFirstLane.lyricFetch` 换回裸 `fetch`：切曲窗口内请求重新排队，冷路径 >1.5s。
