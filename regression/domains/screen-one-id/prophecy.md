# screen-one-id

预言：点下一首之后，歌名、字幕、波形都是这一首的作品 id。引擎还停在上一首时，不许把字推回去。

错法：

- 把 `_loadWantId` 写成引擎 id
- `blankOtherCue(player, eng, eng, null)`
- 切曲窗仍要求 `eng === tid` 才推字幕
