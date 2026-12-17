# player-cut-window · 预言

过程架子（不算第 30 产品域）。产品仍归 `player-native` / `player-web`。

方案：`docs/鲁班锁-切曲无缝与列表窗实施方案.md`

## 预言

1. 随机 live 播中预签 depth≥1，禁止 early 时 depth0（`!/probe && probe\.early\) return \{ live: true, depth: 0/`）。
2. earlySeq 允许 live，禁止 `earlySeq = !pf.live` 独活。
3. seek-wait / miss 结算带 gapMs/heardMs；prepare 后可区分 didPrepare；禁止 accept 后既无 hitPrep 又无 gap。
4. 列表大体裁首屏 around ±10；开层后当前曲垂直居中；禁止仅 foreach 内 scrollIntoView 当完工。
5. 滚动方向每组 ≤20；禁止滚动追加 per_page=100。
6. works.php around 已部署；旧接口回退有空文案。
7. 禁止听书第二 Exo（prepareStandby / takeStandby）。
8. 套件源码未开刀也须 strongForbid≥6；开刀后产品 L2 绿才准发版。

## 合格

`regression/local/player-cut-window.cjs`
