## 情况

可见行仍先裸正文再改距出拼音，是 defer 那次轻量画已经把屏内画成无拼音。

## 改了什么

defer 时网页不画行；App lite 开页 cues 空。升起后再窗口画完整拼音/译文。屏内 fillVisible 一次补满，屏外仍一块一块。

## 验收

| # | 要求 | 现状 | 执行方案 | 问你 | 对照 |
|---|---|---|---|---|---|
| 1 | 可见行不要先裸正文再改距补拼音 | setTrack/lite 先画无拼音正文 | skipLitePaint；nativeLite cues 空；屏内 fillVisible 一次补满 | 否 | 过 |
| 2 | 开页后再拆句、升起后再画仍保留 | `setTrack` 仍 `scheduleLyricHeavy`；App 仍 `whenSheetIn` 再 `pushLyricHeavy` | 只去掉轻量裸正文，不删升起后再算后再画 | 否 | 过 |

自检：过（Q1 skipLitePaint 与 cues:[]，Q6 可见行第一次即当前开关）
对照：过

## 手测

1. 重装 1.4.427，开拼音译文，打开长篇。升起时歌词区可空，出字时屏内应已带拼音间距，不要先挤一行再撑开。
2. 屏外仍可一块一块补。
