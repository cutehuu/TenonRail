# 域 · 原生播放/通知栏

**id:** `player-native`

刀 B：`nativeWebSheetKind` 必须 `return` 每一个 `openNativeWebSheet(..., kind)` 的 kind（App 枝）。网页枝浮层仍靠 CSS z-index。
刀 D：`settleNativeSheetAccept` extra 含 vis / z / playerZ / sheetKind；缺失 vis=0 reason=sheet-missing；成功 reason=ok。
护照不算填满。

原生页优化（`docs/鲁班锁-原生页优化实施方案.md`）刀 A–D **已开**。

结构精炼（`docs/鲁班锁-原生页结构精炼实施方案.md`）刀 A–G **已开**。

问题闭环：刀 A–F 认指纹；G/H/J/K/L 已开；I/M **否决**。

无短板（`docs/鲁班锁-原生页无短板实施方案.md`）刀 A–E **已开**（查找缓存、跟读脉冲搬家、Probe 禁新壳、open/close 可单开、Page static 上限 412）。

巨石剥层（`docs/鲁班锁-原生页巨石剥层实施方案.md`）**已剥完**（刀 Z 冻结）。本文不准再加字母刀。F 随 Java（仍 312）。合格加 `native-page-peel.cjs`。

优秀架构（`docs/鲁班锁-原生页优秀架构实施方案.md`）**已收口**（刀 L 冻结本文）。核：reason/hidden、Plugin→Page.show/updateTrack/hide、Session.current()。不准再往本文加字母刀。合格加 `native-page-arch.cjs`。

真优秀（`docs/鲁班锁-原生页真优秀实施方案.md`）**已收口**。行数权宜仍在 `native-page-excellence.cjs`，归位方案刀 J 才会改成主人黑名单。合格仍 `native-page-excellence.cjs`。

jank 上限锁定现网 `p95 > 33 || maxG > 50 || over > 8`。刀 AH：引擎启停/Jump 保留，播放中 Choreographer 读 snapshot 刷 pulseClock，删除 500 轮询。

- `TenonRailNativePlayer.attach` 仍导出；`bindNativePlayer` 仍 `np.attach(`。
- `enterNativeSurface` / `leaveNativeSurface` / `concealWebPlayerPage`（`panel.hidden = true`）仍在主链。
- 源码禁止 `ViaPlugin`。
- `SdyNativePlayerPage` 仍有 `static void show` / `hide` / `pageView`。
- 引擎 `prepareSeq` 仍在；`ensure` UA 走 `SdyCrashLogStore.appUserAgent`。
- 封面下载 UA 走 `SdyCrashLogStore.appUserAgent`（刀 K 已开），与引擎同源。
- `bindChrome` 事件绑封面/图标；playing 时 `positionPulse` 500ms 只走时钟/seek/`highlight`（架构刀 C）。
- 合格：`regression/local/native-page-opt.cjs`、`native-page-refine.cjs`、`native-page-close.cjs` 均 `ok: true`。
- 空态：停在网页全屏播放页，不揭空原生层；揭 `#panel-player`（`hidden=false`）。
- 刀 AG：`openNativePlayerUi` 无 `plug.open` 报 `no-open-fn`；开完已关报 `closed-during-open`；Enter 旧四词 `not-native`/`no-plugin`/`no-track`/`open-failed` 不改字。

原生播放对标（`docs/鲁班锁-原生播放对标实施方案.md`）刀 A–D **已开**。合格加 `regression/local/player-native-parity.cjs`。`setMediaItems`+邻居预签、听书 standby 已删（视频 standby 仍在）、Exo 先 `SdyWorkAudioFile` workId 文件。

组件化（`docs/鲁班锁-原生页组件化实施方案.md`）**刀 A–G 已开**（Bg ALL、SdyChromePart ALL、零件 apply(Session)、JS 两张表）。合格加 `native-page-compose.cjs` + `code-quality-arch.cjs`。人未写发版则不上线。

原生播放性能（`docs/鲁班锁-原生播放性能实施方案.md`）刀 A–F **已开**。合格加 `regression/local/player-native-perf.cjs`。LoadControl+WakeMode、禁 replaceMediaItem、PCM 仅 overlay 水墨、时钟 100ms、回前台不误暂停、听书 standby、`SdyPlayQueue` 在 queueLive 假时切曲。

切曲无缝（`docs/鲁班锁-切曲无缝实施方案.md`）**未开刀**。过程架子 `player-cut-seamless/`；合格 `player-cut-seamless.cjs`。主刀页内 seek；副刀进度 0；否决听书双 Exo。
