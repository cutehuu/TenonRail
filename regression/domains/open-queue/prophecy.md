# open-queue

连点时三处都只留最后一次：`enqueueSwitch` 不再追加 `applyMode`，`paintTrackLyrics` 结束时画最后一首，`release` 离开页时取消本 scope 的 `wait` 与 `fly`，不取消其它 scope 已发出的请求。揭页仍在模式之后。页已关不记 `blank`。

已开刀。套件锁方案原文与产品赋值。
