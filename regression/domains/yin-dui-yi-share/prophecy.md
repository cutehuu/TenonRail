# 域 · 音对译拆句共用

**id:** `yin-dui-yi-share`

抽出 `SdyYinDuiYiSplit.splitAlignedSentences`；鲁班锁 `lyricsPanel` 转调；客栈 ypb / ypb-pc 复用同一文件；同表 `sdy_lyric_split`。
展示层（标题 ruby、正文 ruby、sentence-block）不进共用文件。
客栈输入 `yp.yuanwen`/`yp.yiwen`；hit 跳过 meta 标题 cue；text 实体解码后再 ruby；miss 后 POST；put 成功前不重传。
空文案：拆句加载失败。请先登录。暂无拆句。
