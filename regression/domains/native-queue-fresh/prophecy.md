# 队列快照行过期时刻

原生自动接续读的是队列快照里的地址，行里没有过期时刻；长会话里地址过期后，接续只能退回 JS 重签。

快照每一行写 `expiresAt`（Unix 秒），切歌回填当前行时同帧刷新该行；判鲜仍在 Java 侧（下一壳）。`content/js/tenonrailStateWrite.js` 的 `playbackExpires` 是唯一写入口，`content/player-shell/tenonrailPlayerUtils.js` 只负责取值与调用。
