# 过程架子 · 切曲无缝

**id:** `player-cut-seamless`（过程架子，不进 29 产品 id；产品仍归 `player-native`）

方案：`docs/鲁班锁-切曲无缝实施方案.md`（未开刀）。

主刀：页内 `prepareOrSkip` → `seekToTrack` → `SdyNativePlayerEngine.seekToMediaId`。  
副刀：切曲窗口进度不露旧秒。  
否决：恢复听书双 Exo standby。

合格：`regression/local/player-cut-seamless.cjs`。

空态：`邻居未预签仍整首 prepare`；`切曲窗口进度不露旧秒`；`旧壳无 seekToTrack 回 prepare`。
