# 短篇拆句一次

短篇 `nCue < 20` 不 idle、立刻 `repush` 仍 `saveSplit`。长篇先 20 立刻画再 idle 补 rest。`setTrack` 云拆句不 `scheduleLyricHeavy`。本机 apply 在 GET 前。

方案：`docs/鲁班锁-短篇拆句一次实施方案.md`。已开刀。
