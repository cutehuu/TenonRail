# player-ahead-buffer · 预言

过程架子（不算新产品域）。产品仍归 `player-native` / `player-web`。

方案：`docs/鲁班锁-切曲前方缓冲实施方案.md`

## 预言

1. 首期前方整曲窗（默认 depth/aheadDepth=3），禁止只改 depth=10 却仍走「每次 addNext 清成一首」。
2. 预取不得 pri2 / scope=play 灌车道；须 pri0 或 scope=prefetch。
3. 切曲后须能再次预取（清 `_prefetchTried` 或等价）。
4. 空文案原文：`没有可预取的下一首`、`下一首还没准备好`、`前方缓冲失败，点下一首可能要等`。
5. 否决乙：只加深 depth 不改引擎保留策略。
6. 未开刀时套件锁方案原文；开刀后升 L2（目标赋值 + 禁止错赋值）。

## 合格

`regression/local/player-ahead-buffer.cjs`
