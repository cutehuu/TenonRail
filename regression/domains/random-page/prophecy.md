# 域 · 随机简页

path-map 含 id `random-page`。管底栏随机、pool/种子 snap、封面三档、轻 chrome 入口、连播 refill、百首窗口与喜欢/种子混抽。

合格时：

- `SdyRandomPage.play` 带 `n=100` 与窗口 `exclude`；`tenonrailRandomQueue.afterAdvance` exclude 用同一窗口。content-app 底栏只转调 `SdyRandomPage.play`。
- `sdy_random_mix_items`：先 pref 再 seed，id 去重；`pool.php` pref 非空不再单独 `exit`。
- `sdy_listen_pref_has_profile` 为作者/体裁/标签秒数合计 `>0`；`report_listen` 须 `seconds>0`。
- 随机态队列未从池补到新歌时，`playerCore.next` 不把 `i` 折成 0 来顶满 100。
- 换人错落（`docs/鲁班锁-随机播放换人错落实施方案.md`，已开）：`PlayerCore.next` 与 `_onTrackEnded` 分早切/播完；早切=`playedSec<45` 或 `playedPct<0.3` 则换 `zid`+`cid`；自然结束不强制换人；喜欢作者秒数前 20 加权、种子作者榜前十换人；10 个 `zid` 环；`sdy_random_mix_items` pref 不得灌满 limit；同批 cid/zid 帽；随机锁屏 `skipFromSnap` 须进 JS `next`；`nativePlaylist.prefetch` 随机不得 `index+1` 当邻居。
- enter 正门仍可出现在 player-native 路径表，验收以本域为准。
- `SdyRandomChromePart` 不引用 `R.id.sdy_native_player_title` / `_play` / `_transport` / `_progress_row`。
- `SdyVinyl.layout` 不含 `pinVinyl`。
- `SdyPlayerChrome.apply` 不含 KIND_ROWS 之后无条件 `applyRandom`。
- 随机控件在 `sdy_native_random_host`（id 前缀 `sdy_native_random_`）；与 `sdy_native_player_column` 互斥显隐。
