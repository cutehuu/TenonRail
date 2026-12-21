# 字幕解析器单一主人

SRT 只留 `parseSrt` 一份函数体。`nativeParseSrt` 转调，不删名字。进页 skip 只认 `cuesFromTrack` 的 `timed`。

方案：`docs/鲁班锁-字幕解析器单一主人实施方案.md`。未开刀。
