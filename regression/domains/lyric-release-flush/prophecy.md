# lyric-release-flush

对齐后字幕补冲：切窗丢包记 `_lyricFlushPending`，`release` 后 `flushAfterAlign` 必冲已到包。

方案：`docs/鲁班锁-对齐后字幕补冲维修实施方案.md`  
套件：`regression/local/lyric-release-flush.cjs`

空文案：`对齐后字幕空` `整篇无字幕` `切窗错字`

承接收束：`lyric-display-slim` / `docs/鲁班锁-原生字幕展示收束实施方案.md`（切窗不推保持；本域只补对齐后冲）。
