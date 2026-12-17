# play-arm-sync

按下空闲 `plug.prepare` 成功后须写回 JS `_nativeReady` / `_nativeTrackId` / `_nativeUrl`（及 time/duration/buffered），点同曲走 `resumeSame`。

空文案：按下已 prepare 仍整首重开；就绪旗未写回；探针 prepMs 恒为 0

方案：`docs/鲁班锁-按下准备写回就绪旗实施方案.md`
