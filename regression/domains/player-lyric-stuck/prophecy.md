# player-lyric-stuck · 预言

过程架子（不算新产品域）。产品仍归 `player-web` / `player-native`。

方案：`docs/鲁班锁-播放页字幕卡住维修实施方案.md`

## 预言

1. lite 不得只 `return nativeCuesFromTrack(track);`。
2. `applySplitMissFallback` 禁止 extra `nCue` 只用接口 `j.cues`。
3. `paint-empty` 且 JS 有句须再全量 `pushNativePlayerUi`。
4. get_audio `fetchJson` 禁止把 lane `signal: options.signal,` 盖掉 12 秒 abort。
5. 空文案原文：`无法获取音频`。
6. 未开刀时套件锁方案原文；开刀后升 L2。

## 合格

`regression/local/player-lyric-stuck.cjs`
