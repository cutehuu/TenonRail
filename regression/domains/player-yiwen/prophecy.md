# player-yiwen

**id:** `player-yiwen`

邻近：`player-lyrics`、行为表「播放模式、译文、拼音」

| 契约 | 说明 |
|---|---|
| 经典点译文 | 开闭须画出非空 `.translation` 或 toast「暂无译文」 |
| 显隐门 | 网页短布局与 App `canYi` 同一套对错 |
| 纯色样式 | 20px / 400·500 / line-height 1.5 |
| 钮高亮蓝 | 开着 `yiwenOn`/`pinyinOn` 原色；is-on 清滤镜；禁止 is-on 仍 `grayscale(100%) brightness(0%)` |
| 拼音/译文点击 | 各模式点了须开闭可见或 toast |
| 空文案 | `暂无译文` |
