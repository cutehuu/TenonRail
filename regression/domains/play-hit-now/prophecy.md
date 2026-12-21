# seek 命中立刻 play

未开刀。`finishSeekHit` 仍 `waitUntilNativeTrack(..., 400)` 再 `plug.play`。seek 命中后最多顿约 400ms。网页 `_loadHtml` 已立刻 `audio.play`。

开工后：命中枝立刻 `plug.play()`。`afterSeekHit` 的 3200/200 保持。不改 Java。出声仍不能早于解码。
