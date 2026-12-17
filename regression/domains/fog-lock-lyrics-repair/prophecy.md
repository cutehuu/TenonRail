# fog-lock-lyrics-repair · 预言

过程架子（不算新产品域）。产品仍归 `player-native` / `player-web`。

方案：`docs/鲁班锁-云雾横屏锁屏字幕与工单维修实施方案.md`

## 预言

1. 云雾横屏锁屏：钮可藏，字幕不得随钮 GONE。无 `scrollVis`×lock 铁证时禁止改 `autoHideLockBtn` / `stackLyricsOnFog`。
2. `native-lock.lyrics` 必须带 `scrollVis`；禁止只查 `lockShown`。
3. 短进度 `progressInline=0` 才授权改短布局；禁止只改长/横。
4. `pyVisible=0` 且 `yiVisible=1` 只动拼音钮；禁止改译文 vis。
5. `fireReuse=1` 且 `fireLand=0` 禁止改横屏火枝。
6. 空文案原文：`锁屏后字幕还在，按钮可以藏`、`没有可预取的下一首`、`下一首还没准备好`。
7. 未开刀时套件锁方案原文；开刀后升 L2（目标赋值 + `!/` 禁止错赋值）。

## 合格

`regression/local/fog-lock-lyrics-repair.cjs`
