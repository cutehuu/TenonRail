# player-lyric-yin-hint · 预言

过程架子（不算新产品域）。产品仍归 `player-web` / `player-native`。

方案：`docs/鲁班锁-播放页字幕维修实施方案.md`

## 预言

1. lite 不得 `innerHTML` 空画当无字幕。
2. 有 `srtN` 或正文时禁止 `status: 'hint'`。
3. 字幕 `updateTrack` 禁止绑死 `Promise.all([coverP, uiP])`。
4. 空文案原文：`无字幕，请手动滚屏`、`拆句还没好，先显示正文`。
5. 未开刀时套件锁方案原文；开刀后升 L2。

## 合格

`regression/local/player-lyric-yin-hint.cjs`
