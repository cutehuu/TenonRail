# player-cut-repush-empty

预言：切曲再推后 `afterNatEmpty` 必须为 0；`pushCueN` 不得用 JS 包长度冒充原生槽；出声/时长跟 `ready`/`engHas`，禁止假 ready。

错法：

- `info2.pushCueN = lyricsPack.cues.length`（`pushCueNFromPack`）
- `didAwait=1` 后仍宣称 cut-ok 但槽空（`lieCutOk`）
- seek-wait 假 ready / 时长有数仍无声（`fakeReady`）
