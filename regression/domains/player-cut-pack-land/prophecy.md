# player-cut-pack-land

预言：包里已有这一首的句时，推完原生槽行数必须等于包长。错篇先记下槽里那一句属于哪一首。「音频加载超时」这句字保留，并带上在等的曲。

错法：

- 再推不等、或包非空仍把槽记成成功（`syncDidRepush`）
- 用迷你标题冒充屏上字幕已换（`titleNowAsPage`）
- 改掉 25 秒或改掉「音频加载超时」（`readyTimeoutMs`）
- 没有 HTTP 却写成已经超时中止（`authTimeoutFake`）
