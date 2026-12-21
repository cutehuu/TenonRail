# player-cut-ahead-repair · 预言

过程架子（不算新产品域）。产品仍归 `player-native` / `player-web`。

方案：`docs/鲁班锁-切曲前方缓冲维修实施方案.md`

## 预言

1. cut 失败行必须能量出 `aheadHit` / `itemN` / `ready`，禁止只有 reason=miss。
2. seek-wait 且 tid 已匹配时禁止立刻整首 prepare 冲掉 ahead。
3. prefetch `added` 必须对得上引擎真挂上（`engHas`）或显式 `eng-lag`。
4. 禁止把 AHEAD_DEPTH / MAX_AHEAD 调到 10 当维修。
5. 空文案原文：`没有可预取的下一首`、`下一首还没准备好`、`前方缓冲失败，点下一首可能要等`。
6. 未开刀时套件锁方案原文；开刀后升 L2（目标赋值 + 禁止错赋值）。

## 合格

`regression/local/player-cut-ahead-repair.cjs`
